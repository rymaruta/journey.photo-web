import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

/**
 * 通報を運営の窓口へメールで知らせる（札 journey.photo-ios#850・`reportNotice.ts` と `report.ts` の `saveReport`）。
 * 写真・人・ストーリーの返信・ストーリーの答えの4つの口を、本物の口のまま通して確かめる:
 *  - 本文に、写真や本文・補足・プロフィールの中身と、メールアドレスが入らない
 *  - 同じ人が同じ相手を何度押しても、メールは1通だけ（行の上書きと合わせる）
 *  - 送るのに失敗しても、通報は成功（200）
 *  - 宛先か送り元が無い環境は送らない
 */

// 退会の確かめ（`liveCaller.ts`）は生きている本人として通す（`report.test.ts` と同じ）
vi.mock("../liveCaller", async (orig) => ({
    ...(await orig<typeof import("../liveCaller")>()),
    assertLiveCaller: async () => null,
    readLiveCaller: async () => ({ row: undefined }),
}));

/** 表の代わり（id → 行）。PutCommand の `ReturnValues: ALL_OLD` は前の行を返す（DynamoDB と同じ） */
const db = vi.hoisted(() => new Map<string, Record<string, unknown>>());
const mockDdbSend = vi.hoisted(() => vi.fn());
vi.mock("../dynamodb", () => ({ ddb: { send: mockDdbSend }, PHOTOS_TABLE: "photos-test", USER_INDEX: "userId-createdAt-index" }));

const { reportPhoto, reportUser, reportId, reportUserKey } = await import("../report");
const { reportStoryReply, reportReplyKey, storyRepliesId } = await import("../storyReplies");
const { reportStoryAnswer, reportAnswerId } = await import("../storyAnswers");
const { storyVotesId } = await import("../storyVotes");
const { reportNoticeDeps, reportNoticeEmail } = await import("../reportNotice");
import type { EmailMessage } from "../mail";

type Result = { statusCode: number; body: string };
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const invoke = (h: unknown, e: unknown): Promise<Result> => (h as any)(e);
const ev = (sub: string, pathParameters: Record<string, string>, body: unknown) => ({
    requestContext: { authorizer: { jwt: { claims: { sub, email: "reporter@example.test" } } } },
    pathParameters,
    body: JSON.stringify(body),
});

const ME = "11111111-2222-4333-8444-555555555555";
const OTHER = "99999999-8888-4777-8666-555555555555";
const STORY = "story-1";
const FUTURE = new Date(Date.now() + 3600_000).toISOString();
/** 利用者が書いた中身（どれもメールに出てはいけない） */
const SECRET = {
    src: "https://cdn.example.test/uploads/secret-photo.webp",
    note: "補足の秘密の文",
    replyText: "返信の秘密の本文",
    answerText: "答えの秘密の本文",
    bio: "自己紹介の秘密",
    name: "秘密の名前",
    question: "質問の秘密",
};

const TO = "ops-inbox@example.test";
const FROM = "no-reply@example.test";
let sent: { from: string; msg: EmailMessage }[] = [];
const orig = { ...reportNoticeDeps };

beforeEach(() => {
    db.clear();
    sent = [];
    db.set("p1", { id: "p1", src: SECRET.src, userId: OTHER });
    db.set(STORY, { id: STORY, story: true, userId: ME, expiresAt: FUTURE, texts: [{ kind: "question", prompt: SECRET.question }] });
    db.set(storyRepliesId(STORY), { items: [{ id: "r1", uid: OTHER, name: SECRET.name, text: SECRET.replyText, t: "2026-01-01T00:00:00.000Z" }] });
    db.set(storyVotesId(STORY), { answers: [{ id: "a1", uid: OTHER, name: SECRET.name, text: SECRET.answerText, t: "2026-01-01T00:00:00.000Z" }] });
    mockDdbSend.mockReset().mockImplementation(async (cmd: { constructor: { name: string }; input: Record<string, any> }) => { // eslint-disable-line @typescript-eslint/no-explicit-any
        const { input } = cmd;
        if (cmd.constructor.name === "GetCommand") {
            if (input.Key?.userId === OTHER) return { Item: { userId: OTHER, displayName: SECRET.name, username: "secret_user", bio: SECRET.bio } };
            const row = db.get(String(input.Key?.id ?? ""));
            return row ? { Item: row } : {};
        }
        if (cmd.constructor.name === "PutCommand") {
            const old = db.get(input.Item.id);
            db.set(input.Item.id, input.Item);
            return input.ReturnValues === "ALL_OLD" && old ? { Attributes: old } : {};
        }
        return {};
    });
    reportNoticeDeps.to = () => TO;
    reportNoticeDeps.from = () => FROM;
    reportNoticeDeps.send = async (from, msg) => { sent.push({ from, msg }); };
});
afterEach(() => { Object.assign(reportNoticeDeps, orig); vi.restoreAllMocks(); });

const body = { reason: "harassment", note: SECRET.note };
/** 4つの口（種類・呼び方・できる行の名前・相手の id） */
const CASES = [
    { kind: "写真", call: () => invoke(reportPhoto, ev(ME, { id: "p1" }, body)), key: () => reportId("p1", ME), target: "p1" },
    { kind: "人（プロフィール）", call: () => invoke(reportUser, ev(ME, { id: OTHER }, body)), key: () => reportUserKey(OTHER, ME), target: OTHER },
    { kind: "ストーリーの返信", call: () => invoke(reportStoryReply, ev(ME, { id: STORY, replyId: "r1" }, body)), key: () => reportReplyKey(STORY, "r1", ME), target: OTHER },
    { kind: "ストーリーの質問の答え", call: () => invoke(reportStoryAnswer, ev(ME, { id: STORY, answerId: "a1" }, body)), key: () => reportAnswerId(STORY, "a1", ME), target: OTHER },
];

describe("通報を受けたら運営の窓口へメールで知らせる", () => {
    for (const c of CASES) {
        describe(c.kind, () => {
            it("1通送る。本文は種類・理由・相手の id・通報の行の名前だけ", async () => {
                const r = await c.call();
                expect(r.statusCode).toBe(200);
                expect(sent).toHaveLength(1);
                const { from, msg } = sent[0];
                expect(msg.to).toBe(TO);
                expect(from).toBe(`"journey.photo" <${FROM}>`);
                expect(msg.subject).toBe(`通報を受けました（${c.kind}）`);
                expect(msg.text).toContain(`種類: ${c.kind}`);
                expect(msg.text).toContain("理由: harassment");
                expect(msg.text).toContain(`相手の id: ${c.target}`);
                expect(msg.text).toContain(`通報の行: ${c.key()}`);
                expect(msg.html).toBeUndefined();
            });

            it("本文に、写真や本文の中身とメールアドレスが入らない", async () => {
                await c.call();
                const all = `${sent[0].msg.subject}\n${sent[0].msg.text}`;
                for (const s of Object.values(SECRET)) expect(all, s).not.toContain(s);
                expect(all).not.toContain("secret_user");
                // 通報した人のメール（トークンの email）も、宛先も、ほかのどのアドレスも入らない
                expect(all).not.toMatch(/@/);
                // 行には中身を残している（運営は行で読む）
                expect(db.get(c.key())).toMatchObject({ note: SECRET.note });
            });

            it("送れたときのログは種類だけ。宛先・送り元・id・行の名前を出さない", async () => {
                const log = vi.spyOn(console, "log").mockImplementation(() => {});
                await c.call();
                const logged = JSON.stringify(log.mock.calls);
                expect(logged).toContain("report_notice_email");
                for (const s of [TO, FROM, c.target, c.key()]) expect(logged, s).not.toContain(s);
                expect(logged).not.toMatch(/@/);
            });

            it("同じ人が同じ相手を何度押しても、メールは1通だけ（行は上書きで1件）", async () => {
                for (let i = 0; i < 3; i++) expect((await c.call()).statusCode).toBe(200);
                expect(sent).toHaveLength(1);
                expect([...db.keys()].filter((k) => k.startsWith("report#"))).toEqual([c.key()]);
            });

            it("送るのに失敗しても、通報は成功（200）。ログには失敗の名前だけ", async () => {
                const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
                reportNoticeDeps.send = async () => {
                    throw Object.assign(new Error(`User arn:aws:ses:ap-northeast-1:123456789012:identity/x is not authorized ${TO}`), { name: "AccessDeniedException" });
                };
                const r = await c.call();
                expect(r.statusCode).toBe(200);
                expect(JSON.parse(r.body)).toEqual({ success: true });
                expect(db.has(c.key())).toBe(true);
                const logged = JSON.stringify(warn.mock.calls);
                expect(logged).toContain("AccessDeniedException");
                expect(logged).not.toContain("123456789012");
                expect(logged).not.toContain(TO);
            });
        });
    }

    it("宛先か送り元が無い環境（staging など）は送らない。通報は成功", async () => {
        reportNoticeDeps.to = () => "";
        expect((await CASES[0].call()).statusCode).toBe(200);
        reportNoticeDeps.to = () => TO;
        reportNoticeDeps.from = () => "";
        expect((await CASES[1].call()).statusCode).toBe(200);
        expect(sent).toHaveLength(0);
    });

    it("別の人が同じ相手を通報したら、その分も知らせる（行が別）", async () => {
        await CASES[0].call();
        await invoke(reportPhoto, ev("22222222-3333-4444-8555-666666666666", { id: "p1" }, body));
        expect(sent).toHaveLength(2);
    });

    it("宛先と送り元は環境変数から読む（コードに書かない）", () => {
        Object.assign(reportNoticeDeps, orig);
        vi.stubEnv("REPORT_NOTICE_TO", ` ${TO} `);
        vi.stubEnv("REPORT_NOTICE_FROM", FROM);
        expect(reportNoticeDeps.to()).toBe(TO);
        expect(reportNoticeDeps.from()).toBe(FROM);
        vi.unstubAllEnvs();
    });

    it("メールの文は決まった語と id だけで組む", () => {
        const m = reportNoticeEmail({ kind: "photo", reason: "spam", targetId: "p9", reportKey: "report#p9#u" }, TO);
        expect(m.text.split("\n").filter(Boolean)).toEqual([
            "アプリで通報を受けました。", "種類: 写真", "理由: spam", "相手の id: p9", "通報の行: report#p9#u", "中身は表の通報の行で確かめてください。",
        ]);
    });
});
