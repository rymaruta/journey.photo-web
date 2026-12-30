import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

// 退会の確かめは生きている本人として通す（墓石の 410 は `liveCallerGuard.test.ts` が見る）
vi.mock("../liveCaller", () => ({ assertLiveCaller: async () => null }));
// 管理画面で変えた AI の設定（`config#ai`）の読み込みは `adminAiConfig.test.ts` が見る。ここでは既定のまま（表を読みに行かせない）
vi.mock("../aiConfig", async (orig) => ({ ...(await orig<typeof import("../aiConfig")>()), loadAiConfig: async () => undefined }));

/**
 * 管理画面の「AI の使用量」（`GET /user/admin/ai-usage`）。固定したいこと:
 *
 *  1. **管理者だけ**。ほかの人には 404（口があることも見せない）。何も読まない
 *  2. 返すのは全体の月と日の数字だけ。利用者の識別子、名前、メール、文は、行に入っていても返さない
 *  3. 行が無い月は 0 ではなく `null`、記録の無い日は `days` に出さない
 *  4. 上限と見積もりは `tripAiConfig.ts` の定数から（写しを持たない）
 *  5. `people=1` のときだけ表を Scan し、人数と回数の合計だけを返す。読む量の上限を越えたら数字を出さない
 *  6. 読むだけ（書く命令を1つも送らない）
 */
const store = vi.hoisted(() => new Map<string, Record<string, unknown>>());
const mockSend = vi.hoisted(() => vi.fn());
vi.mock("../dynamodb", () => ({ ddb: { send: mockSend }, PHOTOS_TABLE: "photos-test", USER_INDEX: "userId-createdAt-index" }));

const { handler, monthUsageOf, countPeople, limitsNow, PEOPLE_MAX_PAGES } = await import("../adminAiUsage");
const { GLOBAL_MONTH_COST_CAP, USER_MONTH_COST_CAP, reserveCost } = await import("../tripAiConfig");
const { jstPreviousMonth, datesOfMonth } = await import("../tripAiKeys");

const ADMIN = "11111111-aaaa-4bbb-8ccc-222222222222";
const EMAIL = "someone@example.com";
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const ev = (opts: { admin?: boolean; uid?: string | null; query?: Record<string, string> } = {}): any => ({
    routeKey: "GET /user/admin/ai-usage",
    queryStringParameters: opts.query,
    requestContext: {
        authorizer: {
            jwt: {
                claims: {
                    ...(opts.uid === null ? {} : { sub: opts.uid ?? ADMIN }),
                    "cognito:groups": opts.admin === false ? "[user]" : "[admin]",
                    email: EMAIL,
                },
            },
        },
    },
    isBase64Encoded: false,
});
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const call = async (e: any) => {
    const r = (await handler(e, {} as never, () => {})) as { statusCode: number; body: string };
    return { status: r.statusCode, raw: r.body, body: JSON.parse(r.body) };
};

/** 2026-12-18 12:00 日本時間 */
const NOW = Date.parse("2026-12-18T03:00:00Z");
const sent = () => mockSend.mock.calls.map((c) => (c[0] as { constructor: { name: string } }).constructor.name);

let scanPages: Record<string, unknown>[][] = [];
beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    store.clear();
    scanPages = [];
    mockSend.mockReset();
    mockSend.mockImplementation(async (cmd: { constructor: { name: string }; input: Record<string, unknown> }) => {
        if (cmd.constructor.name === "BatchGetCommand") {
            const keys = (cmd.input as { RequestItems: Record<string, { Keys: { id: string }[] }> }).RequestItems["photos-test"].Keys;
            return { Responses: { "photos-test": keys.map((k) => store.get(k.id)).filter(Boolean) } };
        }
        if (cmd.constructor.name === "ScanCommand") {
            const start = (cmd.input as { ExclusiveStartKey?: { n: number } }).ExclusiveStartKey?.n ?? 0;
            const items = scanPages[start] ?? [];
            return { Items: items, LastEvaluatedKey: start + 1 < scanPages.length ? { n: start + 1 } : undefined };
        }
        throw new Error(`想定外の命令 ${cmd.constructor.name}`);
    });
});
afterEach(() => vi.useRealTimers());

describe("管理者だけ", () => {
    it("管理者でなければ 404 で、表を何も読まない", async () => {
        const r = await call(ev({ admin: false }));
        expect(r.status).toBe(404);
        expect(r.body.code).toBe("notFound");
        expect(mockSend).not.toHaveBeenCalled();
    });
    it("ログインしていなければ 401 で、表を何も読まない", async () => {
        const r = await call(ev({ uid: null }));
        expect(r.status).toBe(401);
        expect(mockSend).not.toHaveBeenCalled();
    });
    it("`people=1` を付けても、管理者でなければ Scan しない", async () => {
        const r = await call(ev({ admin: false, query: { people: "1" } }));
        expect(r.status).toBe(404);
        expect(mockSend).not.toHaveBeenCalled();
    });
});

describe("形", () => {
    beforeEach(() => {
        store.set("aiuse#all#2026-12", { id: "aiuse#all#2026-12", costMilliYen: 142_000, updatedAt: "x" });
        store.set("aiuse#all#2026-12-17", { id: "aiuse#all#2026-12-17", costMilliYen: 9_000, calls: 700 });
        store.set("aiuse#all#2026-12-18", { id: "aiuse#all#2026-12-18", costMilliYen: 11_500, calls: 1204 });
        store.set("aiuse#all#2026-11", { id: "aiuse#all#2026-11", costMilliYen: 300_250 });
    });

    it("今月と先月の全体、上限、日ごとの推移を返す（既定では people は null）", async () => {
        const r = await call(ev());
        expect(r.status).toBe(200);
        expect(r.body.limits).toEqual({ globalMonthCapYen: GLOBAL_MONTH_COST_CAP / 1000, userMonthCapYen: USER_MONTH_COST_CAP / 1000 });
        expect(r.body.limits).toEqual(limitsNow());
        expect(r.body.thisMonth).toEqual({
            month: "2026-12", costYen: 142, capYen: 400, usedRatio: 0.355, calls: 1904,
            days: [{ date: "2026-12-17", calls: 700, costYen: 9 }, { date: "2026-12-18", calls: 1204, costYen: 11.5 }],
        });
        expect(r.body.lastMonth).toMatchObject({ month: "2026-11", costYen: 300.25, usedRatio: 0.7506, calls: null, days: [] });
        expect(r.body.people).toBeNull();
        expect(typeof r.body.generatedAt).toBe("string");
        expect(sent()).toEqual(["BatchGetCommand"]);
    });

    it("利用者の識別子・メール・文は、行に入っていても返さない", async () => {
        store.set("aiuse#all#2026-12", {
            id: "aiuse#all#2026-12", costMilliYen: 1000, userId: ADMIN, email: EMAIL, prompt: "京都の秋の旅程", output: "答えの文", updatedBy: ADMIN,
        });
        store.set("aiuse#all#2026-12-18", { id: "aiuse#all#2026-12-18", costMilliYen: 1, calls: 1, userId: ADMIN, text: "入力の文" });
        const r = await call(ev({ query: { people: "1" } }));
        expect(r.status).toBe(200);
        expect(r.raw).not.toContain(ADMIN);
        expect(r.raw).not.toContain(EMAIL);
        expect(r.raw).not.toContain("京都");
        expect(r.raw).not.toContain("答えの文");
        expect(r.raw).not.toContain("入力の文");
        expect(r.raw).not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/);
        expect(r.raw).not.toContain("aiuse#");
    });

    it("読むだけ（書く命令を送らない）", async () => {
        await call(ev({ query: { people: "1" } }));
        expect(sent().every((n) => n === "BatchGetCommand" || n === "ScanCommand")).toBe(true);
    });
});

describe("行が無いとき（0 と「データなし」を分ける）", () => {
    it("行が1つも無い月は null、日の記録は空の配列", async () => {
        const r = await call(ev());
        expect(r.body.thisMonth).toBeNull();
        expect(r.body.lastMonth).toBeNull();
    });
    it("月の行は有って日の記録が無いとき、calls は 0 ではなく null", async () => {
        store.set("aiuse#all#2026-12", { id: "aiuse#all#2026-12", costMilliYen: 0 });
        const r = await call(ev());
        expect(r.body.thisMonth).toMatchObject({ costYen: 0, usedRatio: 0, calls: null, days: [] });
    });
    it("日の記録だけ有って月の行が無いとき、金額と割合は null（0 にしない）", () => {
        const rows = new Map([["aiuse#all#2026-12-03", { id: "aiuse#all#2026-12-03", costMilliYen: 5000, calls: 4 }]]);
        expect(monthUsageOf("2026-12", rows)).toMatchObject({ costYen: null, usedRatio: null, calls: 4, days: [{ date: "2026-12-03", calls: 4, costYen: 5 }] });
    });
    it("上限を越えた月は割合が 1 を越えて出る（切り捨てない）", () => {
        const rows = new Map([["aiuse#all#2026-12", { id: "aiuse#all#2026-12", costMilliYen: GLOBAL_MONTH_COST_CAP + 4000 }]]);
        expect(monthUsageOf("2026-12", rows)?.usedRatio).toBe(1.01);
    });
});

describe("月の数え方", () => {
    it("先月は年をまたぐ", () => {
        expect(jstPreviousMonth(Date.parse("2027-01-15T00:00:00Z"))).toBe("2026-12");
        expect(jstPreviousMonth(Date.parse("2026-12-18T03:00:00Z"))).toBe("2026-11");
        // 日本時間では 2027-01-01 00:30 でも、UTC ではまだ 12-31
        expect(jstPreviousMonth(Date.parse("2026-12-31T15:30:00Z"))).toBe("2026-12");
    });
    it("月の日付の数（うるう年も）", () => {
        expect(datesOfMonth("2028-02")).toHaveLength(29);
        expect(datesOfMonth("2026-11")).toHaveLength(30);
        expect(datesOfMonth("2026-12")[30]).toBe("2026-12-31");
    });
});

describe("people=1（利用者の行を数える）", () => {
    const cap = USER_MONTH_COST_CAP;
    const room = cap - Math.min(reserveCost("trip"), reserveCost("ask"));

    it("人数と回数の合計と、1人の止めに届いた人数だけを返す。全体の行と日の行は数えない", async () => {
        scanPages = [[
            { count: 3, ask: 10, photo: 7, costMilliYen: 20_000 },
            { count: 0, ask: 5, costMilliYen: cap },
            { ask: 2, costMilliYen: room + 1 },
            { count: 1, costMilliYen: room },
        ]];
        const r = await call(ev({ query: { people: "1" } }));
        expect(r.body.people).toEqual({ available: true, usersWithUse: 4, usersAtCostCap: 2, byKind: { trip: { calls: 4 }, ask: { calls: 17 }, photo: { calls: 7 } } });
        const scan = mockSend.mock.calls.map((c) => c[0]).find((c) => c.constructor.name === "ScanCommand").input;
        // 全体の行（月と日）を外し、今月の行だけを読む
        expect(scan.FilterExpression).toContain("NOT begins_with(id, :all)");
        expect(scan.ExpressionAttributeValues).toMatchObject({ ":p": "aiuse#", ":all": "aiuse#all#", ":m": "#2026-12" });
        // 利用者の識別子（id）は読まない
        expect(scan.ProjectionExpression).not.toMatch(/\bid\b/);
    });

    it("誰も使っていなければ 0 人（available は true）", async () => {
        scanPages = [[]];
        const r = await call(ev({ query: { people: "1" } }));
        expect(r.body.people).toEqual({ available: true, usersWithUse: 0, usersAtCostCap: 0, byKind: { trip: { calls: 0 }, ask: { calls: 0 }, photo: { calls: 0 } } });
    });

    it("読む量の上限（ページ数）を越えたら、数字を出さず available: false", async () => {
        scanPages = Array.from({ length: PEOPLE_MAX_PAGES + 5 }, () => [{ count: 1, costMilliYen: 1 }]);
        const r = await call(ev({ query: { people: "1" } }));
        expect(r.status).toBe(200);
        expect(r.body.people).toEqual({ available: false, usersWithUse: null, usersAtCostCap: null, byKind: null });
        // 全体の数字は people が読めなくても返る
        expect(r.body).toHaveProperty("thisMonth");
    });

    it("時間の上限を越えたら、数字を出さない", async () => {
        scanPages = [[{ count: 1 }], [{ count: 1 }]];
        const p = await countPeople("2026-12", Date.now() - 60_000);
        expect(p.available).toBe(false);
    });

    it("`people` が 1 以外なら Scan しない", async () => {
        await call(ev({ query: { people: "0" } }));
        expect(sent()).toEqual(["BatchGetCommand"]);
    });
});

describe("失敗", () => {
    it("読めなければ 500（中身は出さない）", async () => {
        mockSend.mockReset().mockRejectedValue(new Error("boom " + ADMIN));
        const r = await call(ev());
        expect(r.status).toBe(500);
        expect(r.raw).not.toContain(ADMIN);
    });
});
