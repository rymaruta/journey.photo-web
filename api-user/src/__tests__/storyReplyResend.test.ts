import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * ストーリーの返信・リアクションの送り直し（2026-12-30・本文の `id`）。
 *
 * 返事だけ届かなかった回に同じ `id` で送り直しても、返信・知らせ・DM の写しが1つのままであることを、
 * **書いた物が残る手元の表**で見る（条件つきの追記も真似る。DM の写しは境界で差し替えて、呼ばれた回数を見る）
 */
type Row = Record<string, unknown>;
type Reply = { id: string; uid: string; t: string; text?: string; emoji?: string };
const store = vi.hoisted(() => new Map<string, Row>());
const mockSend = vi.hoisted(() => vi.fn());
vi.mock("../dynamodb", () => ({ ddb: { send: mockSend }, PHOTOS_TABLE: "photos-test", USER_INDEX: "userId-createdAt-index" }));
vi.mock("../liveCaller", async (orig) => ({
    ...(await orig<typeof import("../liveCaller")>()),
    assertLiveCaller: async () => null,
    readLiveCaller: async (uid: string) => ({ row: { userId: uid, displayName: "旅人" } }),
}));
const mockPush = vi.hoisted(() => vi.fn());
vi.mock("../notify", async (orig) => ({ ...(await orig<typeof import("../notify")>()), pushNotification: mockPush }));
const mockMirror = vi.hoisted(() => vi.fn());
vi.mock("../dm", async (orig) => ({ ...(await orig<typeof import("../dm")>()), mirrorStoryReplyToDm: mockMirror }));

const { postStoryReply, getStoryReplies, storyRepliesId, REPLIES_MAX } = await import("../storyReplies");

const OWNER = "11111111-1111-4111-8111-111111111111";
const ME = "22222222-2222-4222-8222-222222222222";
const OTHER = "33333333-3333-4333-8333-333333333333";
const CONV = `${OWNER}_${ME}`;
const DOC = storyRepliesId("story-1");
const KEY1 = "client-key-0001";
const ccf = () => Object.assign(new Error("cond"), { name: "ConditionalCheckFailedException" });
const clone = <T,>(v: T): T => (v === undefined ? v : JSON.parse(JSON.stringify(v)));

type Input = {
    Key: { id: string }; ConsistentRead?: boolean; UpdateExpression?: string; ConditionExpression?: string;
    ExpressionAttributeValues?: Record<string, unknown>;
};
function fake(name: string, i: Input) {
    const cur = store.get(i.Key.id);
    if (name === "GetCommand") return cur ? { Item: clone(cur) } : {};
    if (name === "UpdateCommand" && i.Key.id === DOC) {
        const v = i.ExpressionAttributeValues!;
        const items = (cur?.items ?? []) as Reply[];
        if (items.length !== v[":len"]) throw ccf();
        const tail = /#items\[(\d+)\]\.#rid = :last/.exec(i.ConditionExpression ?? "");
        if (tail && items[Number(tail[1])]?.id !== v[":last"]) throw ccf();
        store.set(DOC, { id: DOC, items: clone(v[":kept"] ?? [...items, ...(v[":new"] as Reply[])]) });
        return {};
    }
    if (name === "UpdateCommand" && /attribute_not_exists\(replyCount\)/.test(i.ConditionExpression ?? "") && cur?.replyCount !== undefined) throw ccf();
    if (name === "UpdateCommand") { store.set(i.Key.id, { ...cur, replyCount: i.ExpressionAttributeValues?.[":n"] }); return {}; }
    throw new Error(`知らない命令 ${name}`);
}

const dmItems = () => (store.get(`dm#${OWNER}#${ME}`)?.items ?? []) as Row[];
const replies = () => (store.get(DOC)?.items ?? []) as Reply[];
const calls = (name: string, id: string) => mockSend.mock.calls.map(([c]) => c).filter((c) => c.constructor.name === name && c.input.Key?.id === id);
type Res = { statusCode: number; body: string };
const post = async (sub: string, body: unknown) => {
    const r = await (postStoryReply as unknown as (e: unknown) => Promise<Res>)({
        requestContext: { authorizer: { jwt: { claims: { sub } } } }, pathParameters: { id: "story-1" }, body: JSON.stringify(body),
    });
    return { status: r.statusCode, body: JSON.parse(r.body) };
};

beforeEach(() => {
    store.clear();
    store.set("story-1", { id: "story-1", story: true, userId: OWNER, src: "s.jpg", expiresAt: new Date(Date.now() + 60_000).toISOString() });
    for (const u of [ME, OTHER]) store.set(`follow#${OWNER}#${u}`, { id: "f" });
    mockSend.mockReset().mockImplementation(async (c: { constructor: { name: string }; input: Input }) => fake(c.constructor.name, c.input));
    mockPush.mockReset().mockResolvedValue(undefined);
    // 写しは本物と同じく、会話の行に返信の id で1通入る（同じ id なら足さない）
    mockMirror.mockReset().mockImplementation(async (p: { from: string; text: string; replyId: string; storyId: string }) => {
        const row = store.get(`dm#${OWNER}#${ME}`) ?? { id: `dm#${OWNER}#${ME}`, lo: OWNER, hi: ME, initiator: ME, state: "inbox", reqCount: 0, updatedAt: "x", items: [] };
        if (!(row.items as Row[]).some((m) => m.id === p.replyId)) store.set(row.id as string, { ...row, items: [...(row.items as Row[]), { id: p.replyId, from: p.from, text: p.text, t: new Date().toISOString(), via: "story", storyId: p.storyId }] });
        return { mirrored: true, convId: CONV, delivered: "inbox" };
    });
});

describe("ストーリーの返信の送り直し（id）", () => {
    it("🔴 同じ id で2回送ると、返信・知らせ・写しは1つ。2回目は初めと同じ返事で、何も書かない", async () => {
        const first = await post(ME, { text: "きれい", id: KEY1 });
        expect(first).toMatchObject({ status: 200, body: { success: true, reply: { id: KEY1, uid: ME, text: "きれい" }, dm: { conversationId: CONV } } });
        const before = JSON.stringify([...store]);
        const again = await post(ME, { text: "きれい", id: KEY1 });
        expect(again).toEqual(first);
        // 要求の印（`rq`）は応答にも、投稿者の一覧にも出さない
        const list = await (getStoryReplies as unknown as (e: unknown) => Promise<Res>)({
            requestContext: { authorizer: { jwt: { claims: { sub: OWNER } } } }, pathParameters: { id: "story-1" },
        });
        expect(JSON.parse(list.body).items).toHaveLength(1);
        expect(first.body.reply.rq ?? JSON.parse(list.body).items[0].rq).toBeUndefined();
        expect(JSON.stringify([...store])).toBe(before);
        expect(replies()).toHaveLength(1);
        expect(mockPush).toHaveBeenCalledTimes(1);
        expect(dmItems()).toHaveLength(1);
    });

    it("🔴 リアクションも同じ（2回目も dm: null・reaction）", async () => {
        const first = await post(ME, { emoji: "😍", id: KEY1 });
        const again = await post(ME, { emoji: "😍", id: KEY1 });
        expect(again).toEqual(first);
        expect(again.body).toMatchObject({ dm: null, dmSkipped: "reaction" });
        expect(replies()).toHaveLength(1);
        expect(mockPush).toHaveBeenCalledTimes(1);
    });

    it("🔴 同時に2回届いても1つ", async () => {
        const [a, b] = await Promise.all([post(ME, { text: "きれい", id: KEY1 }), post(ME, { text: "きれい", id: KEY1 })]);
        expect([a.status, b.status]).toEqual([200, 200]);
        expect(a.body.reply).toEqual(b.body.reply);
        expect(replies()).toHaveLength(1);
        expect(mockPush).toHaveBeenCalledTimes(1);
        expect(dmItems()).toHaveLength(1);
        expect(store.get("story-1")!.replyCount).toBe(1);
    });

    it("🔴 上限（200件）で古い方を落とす回でも、同時の2回は1つ（長さが変わらないので最後の id も条件にする）", async () => {
        const old = Array.from({ length: REPLIES_MAX }, (_, n) => ({ id: `old-reply-${n}`, uid: `u${n}`, name: "x", text: "x", t: "2026-01-01T00:00:00.000Z" }));
        store.set(DOC, { id: DOC, items: old });
        await Promise.all([post(ME, { text: "きれい", id: KEY1 }), post(ME, { text: "きれい", id: KEY1 })]);
        expect(replies()).toHaveLength(REPLIES_MAX);
        expect(replies().filter((r) => r.uid === ME)).toHaveLength(1);
        expect(replies()[0].id, "古い返信を2件落とした").toBe("old-reply-1");
        expect(mockPush).toHaveBeenCalledTimes(1);
    });

    it("🔴 ほかの人の同じ id とぶつかったら、新しい id で足して知らせる", async () => {
        await post(OTHER, { text: "すごい", id: KEY1 });
        const r = await post(ME, { text: "きれい", id: KEY1 });
        expect(r.status).toBe(200);
        expect(r.body.reply).toMatchObject({ uid: ME, text: "きれい" });
        expect(r.body.reply.id).not.toBe(KEY1);
        expect(new Set(replies().map((x) => x.id)).size).toBe(2);
        expect(mockPush).toHaveBeenCalledTimes(2);
        expect(mockMirror.mock.calls[1][0].replyId).toBe(r.body.reply.id);
    });

    it("🔴 1人の上限（10件）ちょうどの1件の送り直しは 429 にしない。新しい返信は 429", async () => {
        for (let n = 0; n < 10; n++) expect((await post(ME, { text: "x", id: `client-key-10${n}0` })).status).toBe(200);
        expect((await post(ME, { text: "x", id: "client-key-1090" })).status).toBe(200);
        expect((await post(ME, { text: "x", id: "client-key-2000" })).status).toBe(429);
        expect(replies()).toHaveLength(10);
    });

    it("書けたのに応答だけ落ちて条件に外れた回は、二重にせず、知らせと写しは出す", async () => {
        let lost = false;
        mockSend.mockImplementation(async (c: { constructor: { name: string }; input: Input }) => {
            const res = fake(c.constructor.name, c.input);
            if (!lost && c.constructor.name === "UpdateCommand" && c.input.Key.id === DOC) { lost = true; throw ccf(); }
            return res;
        });
        expect((await post(ME, { text: "きれい", id: KEY1 })).status).toBe(200);
        expect(lost).toBe(true);
        expect(replies()).toHaveLength(1);
        expect(mockPush).toHaveBeenCalledTimes(1);
        expect(mockMirror).toHaveBeenCalledTimes(1);
    });

    it("🔴 初めの回で写しだけ落ちたら、送り直しで補う（返信と知らせは1つのまま）", async () => {
        mockMirror.mockResolvedValueOnce({ mirrored: false, code: "error" });
        expect((await post(ME, { text: "きれい", id: KEY1 })).body).toMatchObject({ dm: null, dmSkipped: "error" });
        const again = await post(ME, { text: "きれい", id: KEY1 });
        expect(again).toMatchObject({ status: 200, body: { reply: { id: KEY1 }, dm: { conversationId: CONV } } });
        expect(mockMirror.mock.calls[1][0]).toEqual(mockMirror.mock.calls[0][0]);
        expect(dmItems()).toHaveLength(1);
        expect(replies()).toHaveLength(1);
        expect(mockPush).toHaveBeenCalledTimes(1);
    });

    it("写せない理由があるときは、送り直しでも初めと同じ理由を返す", async () => {
        mockMirror.mockResolvedValue({ mirrored: false, code: "requestUrl" });
        const first = await post(ME, { text: "きれい", id: KEY1 });
        expect(await post(ME, { text: "きれい", id: KEY1 })).toEqual(first);
    });

    it("🔴 初めの回が追記の直後に止まって数が無いとき、送り直しで補う（無いと投稿者が返信を開けない）", async () => {
        await post(ME, { emoji: "😍", id: KEY1 });
        delete store.get("story-1")!.replyCount;
        await post(ME, { emoji: "😍", id: KEY1 });
        expect(store.get("story-1")!.replyCount).toBe(1);
        const writes = calls("UpdateCommand", "story-1").length;
        await post(ME, { emoji: "😍", id: KEY1 });
        expect(calls("UpdateCommand", "story-1"), "数が在るのに書いた").toHaveLength(writes);
    });

    it("id の無い回・形の違う id は今までどおり（2回送れば2つ・条件も読み方も同じ）", async () => {
        for (const extra of [{}, {}, { id: "short" }, { id: "bad#key#0001" }, { id: 12345678 }, { id: "x".repeat(65) }]) {
            const r = await post(ME, { text: "同じ文", ...extra });
            expect(r.body.reply.id).toMatch(/^[0-9a-f-]{36}$/);
        }
        expect(replies()).toHaveLength(6);
        expect(mockPush).toHaveBeenCalledTimes(6);
        expect(calls("GetCommand", DOC).map((c) => c.input.ConsistentRead)).toEqual(Array(6).fill(undefined));
        for (const c of calls("UpdateCommand", DOC)) expect(c.input.ConditionExpression).not.toContain("#rid");
    });
});
