import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

/**
 * 通報の日の索引（`reportDay.ts`・`report.ts` の `saveReport`）。固定したいこと:
 *
 *  1. 初めての通報で、`reportday#<日本時間の日付>` に写しが1件足される（種類、理由、通報された物の id、時刻、補足）
 *  2. **通報した人の識別子は写さない**。索引に入る欄は決めた5つだけ
 *  3. 90 日後の `ttl`、1日の上限（満杯なら条件で断られ、通報は成功のまま）
 *  4. 押し直し（同じ行の上書き）では足さない
 *  5. 索引が書けなくても通報は成功し、メールの知らせも送る。メールが落ちても索引は書く
 */
vi.mock("../liveCaller", async (orig) => ({
    ...(await orig<typeof import("../liveCaller")>()),
    assertLiveCaller: async () => null,
    readLiveCaller: async () => ({ row: undefined }),
}));

const db = vi.hoisted(() => new Map<string, Record<string, unknown>>());
const mockDdbSend = vi.hoisted(() => vi.fn());
vi.mock("../dynamodb", () => ({ ddb: { send: mockDdbSend }, PHOTOS_TABLE: "photos-test", USER_INDEX: "userId-createdAt-index" }));

const { reportPhoto, saveReport } = await import("../report");
const { recordReportDay, reportDayKey, REPORT_DAY_MAX, REPORT_DAY_KEEP_DAYS, REPORT_DAY_NOTE_MAX } = await import("../reportDay");
const { reportNoticeDeps } = await import("../reportNotice");

const ME = "11111111-2222-4333-8444-555555555555";
const OWNER = "99999999-8888-4777-8666-555555555555";
/** 2026-12-18 日本時間 0:30（UTC ではまだ前日。日付は日本時間で決まる） */
const NOW = Date.parse("2026-12-17T15:30:00Z");
type Cmd = { constructor: { name: string }; input: Record<string, unknown> };
const names = () => mockDdbSend.mock.calls.map((c) => (c[0] as Cmd).constructor.name);
const updates = () => mockDdbSend.mock.calls.map((c) => c[0] as Cmd).filter((c) => c.constructor.name === "UpdateCommand");
const sendMail = vi.fn();
const original = { ...reportNoticeDeps };

beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    db.clear();
    mockDdbSend.mockReset();
    sendMail.mockReset();
    sendMail.mockResolvedValue(undefined);
    reportNoticeDeps.send = sendMail;
    reportNoticeDeps.to = () => "ops@example.test";
    reportNoticeDeps.from = () => "noreply@example.test";
    mockDdbSend.mockImplementation(async (cmd: Cmd) => {
        const n = cmd.constructor.name;
        if (n === "GetCommand") {
            const key = (cmd.input.Key as { id: string }).id;
            return { Item: db.get(key) };
        }
        if (n === "PutCommand") {
            const item = cmd.input.Item as Record<string, unknown>;
            const old = db.get(String(item.id));
            db.set(String(item.id), item);
            return { Attributes: old };
        }
        if (n === "UpdateCommand") return {};
        throw new Error(`想定外の命令 ${n}`);
    });
});
afterEach(() => {
    vi.useRealTimers();
    Object.assign(reportNoticeDeps, original);
});

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const reportIt = (body: unknown, photo = "p1") => (reportPhoto as any)({
    requestContext: { authorizer: { jwt: { claims: { sub: ME } } } },
    pathParameters: { id: photo },
    body: JSON.stringify(body),
}) as Promise<{ statusCode: number; body: string }>;

describe("初めての通報で索引に足す", () => {
    beforeEach(() => { db.set("p1", { id: "p1", src: "https://cdn/x.webp", userId: OWNER }); });

    it("日本時間の日の行に、決めた欄だけの写しを1件足す。通報した人の識別子は入らない", async () => {
        const r = await reportIt({ reason: "spam", note: "広告です" });
        expect(r.statusCode).toBe(200);
        const [u] = updates();
        expect(u.input.Key).toEqual({ id: "reportday#2026-12-18" });
        const v = u.input.ExpressionAttributeValues as Record<string, unknown>;
        expect(v[":one"]).toEqual([{ kind: "photo", reason: "spam", targetId: "p1", createdAt: "2026-12-17T15:30:00.000Z", note: "広告です" }]);
        expect(v[":ttl"]).toBe(Math.floor(NOW / 1000) + 90 * 86_400);
        expect(JSON.stringify(u.input)).not.toContain(ME);
        expect(JSON.stringify(u.input)).not.toContain(OWNER);
        // 写真の行（持ち主）も写さない
        expect(u.input.TableName).toBe("photos-test");
    });
    it("押し直し（同じ行の上書き）では足さず、メールも送らない", async () => {
        await reportIt({ reason: "spam" });
        mockDdbSend.mockClear();
        sendMail.mockClear();
        const r = await reportIt({ reason: "other" });
        expect(r.statusCode).toBe(200);
        expect(updates()).toHaveLength(0);
        expect(sendMail).not.toHaveBeenCalled();
    });
    it("索引が書けなくても通報は成功し、メールは送る", async () => {
        mockDdbSend.mockImplementation(async (cmd: Cmd) => {
            const n = cmd.constructor.name;
            if (n === "GetCommand") return { Item: db.get((cmd.input.Key as { id: string }).id) };
            if (n === "PutCommand") return { Attributes: undefined };
            throw Object.assign(new Error("arn:aws:dynamodb:ap-northeast-1:123456789012:table/x"), { name: "ProvisionedThroughputExceededException" });
        });
        const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
        const r = await reportIt({ reason: "spam" });
        expect(r.statusCode).toBe(200);
        expect(sendMail).toHaveBeenCalledTimes(1);
        // ログには名前だけ（エラーの文にある ARN・アカウント番号は出さない）
        expect(JSON.stringify(warn.mock.calls)).toContain("ProvisionedThroughputExceededException");
        expect(JSON.stringify(warn.mock.calls)).not.toContain("123456789012");
        warn.mockRestore();
    });
    it("メールが落ちても、索引は書いてある", async () => {
        sendMail.mockRejectedValue(new Error("ses down"));
        vi.spyOn(console, "warn").mockImplementation(() => {});
        const r = await reportIt({ reason: "spam" });
        expect(r.statusCode).toBe(200);
        expect(updates()).toHaveLength(1);
    });
    it("索引はメールの宛先が無い環境でも書く（運営はアプリで読む）", async () => {
        reportNoticeDeps.to = () => "";
        await reportIt({ reason: "spam" });
        expect(updates()).toHaveLength(1);
        expect(sendMail).not.toHaveBeenCalled();
    });
});

describe("recordReportDay", () => {
    it("書く式: 件数の上限を条件に、末尾へ足す。補足は 200 字まで", async () => {
        const ok = await recordReportDay({ kind: "dm", reason: "harassment", targetId: OWNER, note: "あ".repeat(REPORT_DAY_NOTE_MAX + 20) }, NOW);
        expect(ok).toBe(true);
        const [u] = updates();
        expect(u.input.ConditionExpression).toBe("attribute_not_exists(#i) OR size(#i) < :max");
        expect((u.input.ExpressionAttributeValues as Record<string, unknown>)[":max"]).toBe(REPORT_DAY_MAX);
        expect(String(u.input.UpdateExpression)).toContain("list_append(if_not_exists(#i, :empty), :one)");
        const item = ((u.input.ExpressionAttributeValues as Record<string, unknown>)[":one"] as { note: string }[])[0];
        expect(item.note).toHaveLength(REPORT_DAY_NOTE_MAX);
        expect(REPORT_DAY_KEEP_DAYS).toBe(90);
        expect(reportDayKey("2026-12-18")).toBe("reportday#2026-12-18");
    });
    it("補足は字の単位で切る（絵文字の途中で切って壊れた字を残さない）", async () => {
        await recordReportDay({ kind: "dm", reason: "spam", targetId: OWNER, note: "あ".repeat(REPORT_DAY_NOTE_MAX - 1) + "😀😀" }, NOW);
        const item = (((updates()[0].input.ExpressionAttributeValues as Record<string, unknown>)[":one"]) as { note: string }[])[0];
        expect(item.note).toBe("あ".repeat(REPORT_DAY_NOTE_MAX - 1) + "😀");
        expect(Array.from(item.note)).toHaveLength(REPORT_DAY_NOTE_MAX);
        expect(item.note).not.toMatch(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])/);
    });
    it("補足が無ければ `note` の欄ごと持たない", async () => {
        await recordReportDay({ kind: "user", reason: "spam", targetId: OWNER, note: "" }, NOW);
        const item = (((updates()[0].input.ExpressionAttributeValues as Record<string, unknown>)[":one"]) as Record<string, unknown>[])[0];
        expect("note" in item).toBe(false);
    });
    it("満杯（条件で断られた）なら false。投げず、警告は種類だけ", async () => {
        mockDdbSend.mockRejectedValue(Object.assign(new Error("cond"), { name: "ConditionalCheckFailedException" }));
        const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
        await expect(recordReportDay({ kind: "photo", reason: "spam", targetId: "p1" }, NOW)).resolves.toBe(false);
        expect(JSON.stringify(warn.mock.calls)).toContain("report_day_full");
        warn.mockRestore();
    });
});

describe("saveReport の呼び出し", () => {
    it("初めてなら通報の行を書いてから索引（Put → Update の順）", async () => {
        await saveReport({ id: "report#x#y", reason: "spam", reporterId: ME }, { kind: "group", targetId: "g1" });
        expect(names()).toEqual(["PutCommand", "UpdateCommand"]);
    });
});
