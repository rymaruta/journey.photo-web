import { describe, it, expect, vi, beforeEach } from "vitest";

// **コメントで人を呼ぶ**（@名前・2026-12-14 ひゃんさん採用・journey.photo-ios#901）。
// モックの組み方は `commentReply.test.ts` と同じ（退会の確かめ・表示名・ブロックは境界で差し替える）
const mockReadLive = vi.hoisted(() => vi.fn());
vi.mock("../liveCaller", async (orig) => ({
    ...(await orig<typeof import("../liveCaller")>()),
    assertLiveCaller: async () => null,
    readLiveCaller: (...a: unknown[]) => mockReadLive(...a),
}));

const mockDdbSend = vi.hoisted(() => vi.fn());
const mockPush = vi.hoisted(() => vi.fn());
vi.mock("../dynamodb", () => ({
    ddb: { send: mockDdbSend },
    PHOTOS_TABLE: "photos-test",
    USER_INDEX: "userId-createdAt-index",
}));
const mockDeletedIds = vi.hoisted(() => vi.fn<(ids?: unknown) => Promise<Set<string>>>(async () => new Set<string>()));
const NAMES = vi.hoisted(() => new Map<string, string>());
vi.mock("../notify", () => ({
    pushNotification: mockPush,
    displayNameOf: (r?: { displayName?: unknown }) =>
        (typeof r?.displayName === "string" && r.displayName.trim()) || undefined,
    DEFAULT_NAME: "名前未設定さん",
    deletedAmong: async (ids: unknown) => ({ deleted: await mockDeletedIds(ids), unread: new Set<string>() }),
    withUnreadAsDeleted: (r: { deleted: Set<string>; unread: Set<string> }) => new Set([...r.deleted, ...r.unread]),
    DELETED_USER_NAME: "退会したユーザー",
    scrubCommentNotifText: async () => undefined,
    lookupDisplayName: async (uid: string) => NAMES.get(uid) ?? "名前未設定さん",
}));

const mockIsBlocked = vi.hoisted(() => vi.fn(async (_blocker: string, _blocked: string) => false));
vi.mock("../blockCheck", () => ({
    isBlocked: (a: string, b: string) => mockIsBlocked(a, b),
    blockMarkerId: (a: string, b: string) => `block#${a}#${b}`,
}));

const { getComments, postComment } = await import("../comments");
const { parseMentionIds, COMMENT_MENTIONS_MAX } = await import("../commentMentions");

type Result = { statusCode: number; body: string };
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const invoke = (h: unknown, e: unknown): Promise<Result> => (h as any)(e);

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const MIKA = id(1);   // 写真の持ち主
const SORA = id(2);   // 書く人
const KENJI = id(3);  // もうコメントした人
const AOI = id(4);    // そらがフォローしている人
const RIN = id(5);    // 関係の無い人
NAMES.set(MIKA, "みか").set(SORA, "そら").set(KENJI, "けんじ").set(AOI, "あおい").set(RIN, "りん");

function ev(sub: string | undefined, params: Record<string, string> | undefined, body?: unknown) {
    return {
        requestContext: { authorizer: { jwt: { claims: { sub } } } },
        pathParameters: params,
        body: body === undefined ? undefined : JSON.stringify(body),
    };
}

type Cmd = { constructor: { name: string }; input: Record<string, unknown> & { Key?: { id?: string } } };

const kenjiComment = { id: "c-kenji", uid: KENJI, name: "けんじ", text: "どこから撮りましたか？", t: "2026-12-13T00:00:00Z" };

/** 写真 p1（持ち主 みか）とコメント欄。`follows` は「そらがフォローしている人」 */
function world(items: Record<string, unknown>[] = [kenjiComment], photoExtra: Record<string, unknown> = {},
    follows: string[] = [AOI]) {
    const writes: Cmd[] = [];
    mockDdbSend.mockImplementation((cmd: Cmd) => {
        if (cmd.constructor.name === "GetCommand") {
            const key = String(cmd.input.Key?.id ?? "");
            if (key === "p1") return Promise.resolve({ Item: { id: "p1", src: "s", thumbSrc: "t", userId: MIKA, location: "金沢", ...photoExtra } });
            if (follows.some((f) => key === `follow#${f}#${SORA}`)) return Promise.resolve({ Item: { id: key } });
            if (key === "comments#p1") return Promise.resolve({ Item: { items } });
            return Promise.resolve({});
        }
        writes.push(cmd);
        return Promise.resolve({ Attributes: { items: [...items, { id: "new" }] } });
    });
    return writes;
}

function appended(writes: Cmd[]): Record<string, unknown> {
    const w = writes.find((x) => String(x.input.UpdateExpression ?? "").includes("list_append"));
    const vals = w?.input.ExpressionAttributeValues as { ":new": Record<string, unknown>[] } | undefined;
    return vals![":new"][0];
}

const sentTypes = () => mockPush.mock.calls.map((c) => [c[0], c[1].type]);
const post = (body: Record<string, unknown>) => invoke(postComment, ev(SORA, { id: "p1" }, { text: "@あおい 見て", ...body }));

beforeEach(() => {
    mockDdbSend.mockReset();
    mockDeletedIds.mockReset().mockResolvedValue(new Set<string>());
    mockPush.mockReset().mockResolvedValue(undefined);
    mockIsBlocked.mockReset().mockResolvedValue(false);
    mockReadLive.mockReset().mockImplementation(async (uid: string) => ({ row: { userId: uid, displayName: NAMES.get(uid) } }));
});

describe("parseMentionIds", () => {
    it("無い・null は呼ばない。重なりは1つにする", () => {
        expect(parseMentionIds(undefined)).toEqual([]);
        expect(parseMentionIds(null)).toEqual([]);
        expect(parseMentionIds([AOI, AOI])).toEqual([AOI]);
    });
    it("形の違う値と、多すぎる人数は断る（null）", () => {
        expect(parseMentionIds("x")).toBeNull();
        expect(parseMentionIds(["not-a-user"])).toBeNull();
        expect(parseMentionIds([1])).toBeNull();
        expect(parseMentionIds(Array.from({ length: COMMENT_MENTIONS_MAX + 1 }, (_, i) => id(10 + i)))).toBeNull();
        expect(parseMentionIds(Array.from({ length: COMMENT_MENTIONS_MAX }, (_, i) => id(10 + i)))).toHaveLength(COMMENT_MENTIONS_MAX);
    });
});

describe("postComment: 人を呼ぶ", () => {
    it("フォローしている人を呼ぶと、行に名前（サーバーが引いたもの）を書き、その人に知らせる", async () => {
        const writes = world();
        const res = await post({ mentions: [AOI] });
        expect(res.statusCode).toBe(200);
        expect(appended(writes).mentions).toEqual([{ uid: AOI, name: "あおい" }]);
        expect(JSON.parse(res.body).comment.mentions).toEqual([{ uid: AOI, name: "あおい" }]);
        expect(sentTypes()).toEqual([[MIKA, "comment"], [AOI, "commentmention"]]);
        const notice = mockPush.mock.calls[1][1];
        expect(notice).toMatchObject({ photoId: "p1", byId: SORA, byName: "そら", photoSrc: "t", atLocation: "金沢" });
        expect(notice.commentId).toBe(appended(writes).id);
        // 本文の抜粋は載せない（消したときに掃除する相手を増やさない）
        expect(notice.text).toBeUndefined();
    });

    it("日常の写真では、行に残してある撮影地を持ち主にも呼んだ人にも送らない", async () => {
        world([kenjiComment], { kind: "daily" });
        expect((await post({ mentions: [AOI] })).statusCode).toBe(200);
        expect(sentTypes()).toEqual([[MIKA, "comment"], [AOI, "commentmention"]]);
        for (const [, notice] of mockPush.mock.calls) expect(notice).not.toHaveProperty("atLocation");
    });

    it("この写真にもうコメントした人は、フォローしていなくても呼べる", async () => {
        const writes = world(undefined, undefined, []);
        expect((await post({ text: "@けんじ 見て", mentions: [KENJI] })).statusCode).toBe(200);
        expect(appended(writes).mentions).toEqual([{ uid: KENJI, name: "けんじ" }]);
        expect(sentTypes()).toEqual([[MIKA, "comment"], [KENJI, "commentmention"]]);
    });

    it("関係の無い人は黙って落とす（本文は残し、知らせない）", async () => {
        const writes = world();
        expect((await post({ text: "@りん 見て", mentions: [RIN] })).statusCode).toBe(200);
        expect(appended(writes).mentions).toBeUndefined();
        expect(appended(writes).text).toBe("@りん 見て");
        expect(sentTypes()).toEqual([[MIKA, "comment"]]);
    });

    it("自分は呼べない", async () => {
        const writes = world();
        await post({ text: "@そら 見て", mentions: [SORA] });
        expect(appended(writes).mentions).toBeUndefined();
    });

    it("どちら向きのブロックでも呼べない", async () => {
        for (const [blocker, blocked] of [[AOI, SORA], [SORA, AOI]]) {
            const writes = world();
            mockPush.mockClear();
            mockIsBlocked.mockImplementation(async (a: string, b: string) => a === blocker && b === blocked);
            await post({ mentions: [AOI] });
            expect(appended(writes).mentions, `${blocker} → ${blocked}`).toBeUndefined();
            expect(sentTypes()).toEqual([[MIKA, "comment"]]);
        }
    });

    it("写真の持ち主とブロックし合っている人は、ほかの人も呼べない（どちら向きでも）", async () => {
        for (const [blocker, blocked] of [[MIKA, AOI], [AOI, MIKA]]) {
            const writes = world();
            mockPush.mockClear();
            mockIsBlocked.mockImplementation(async (a: string, b: string) => a === blocker && b === blocked);
            await post({ mentions: [AOI] });
            expect(appended(writes).mentions, `${blocker} → ${blocked}`).toBeUndefined();
            expect(sentTypes()).toEqual([[MIKA, "comment"]]);
        }
    });

    it("本文に @今の名前 が無い人は呼ばない（知らせだけ届けない）", async () => {
        const writes = world();
        await post({ text: "見て", mentions: [AOI] });
        expect(appended(writes).mentions).toBeUndefined();
        expect(sentTypes()).toEqual([[MIKA, "comment"]]);
        // 古い名前で呼んでいても届けない（画面で名前がリンクにならない）
        const writes2 = world();
        mockPush.mockClear();
        await post({ text: "@あお 見て", mentions: [AOI] });
        expect(appended(writes2).mentions).toBeUndefined();
    });

    it("同じ写真で同じ人がもう呼んだ相手には、もう知らせない（行には残す）", async () => {
        const earlier = { id: "c-sora", uid: SORA, name: "そら", text: "@あおい ここ", t: "2026-12-13T01:00:00Z", mentions: [{ uid: AOI, name: "あおい" }] };
        const writes = world([kenjiComment, earlier]);
        await post({ mentions: [AOI] });
        expect(appended(writes).mentions).toEqual([{ uid: AOI, name: "あおい" }]);
        expect(sentTypes()).toEqual([[MIKA, "comment"]]);
        // ほかの人が前に呼んでいても、自分が呼ぶのは初めてなら知らせる
        const byKenji = { ...earlier, id: "c-k2", uid: KENJI, name: "けんじ" };
        world([kenjiComment, byKenji]);
        mockPush.mockClear();
        await post({ mentions: [AOI] });
        expect(sentTypes()).toEqual([[MIKA, "comment"], [AOI, "commentmention"]]);
    });

    it("退会した人は呼べない", async () => {
        const writes = world();
        mockDeletedIds.mockImplementation(async (ids: unknown) => new Set([...(ids as Iterable<string>)].filter((x) => x === AOI)));
        await post({ mentions: [AOI] });
        expect(appended(writes).mentions).toBeUndefined();
    });

    it("範囲を絞った写真は、見られない人を呼べない（知らせと写真の絵を届けない）", async () => {
        // フォロワーだけの写真。そらは持ち主をフォローしているが、あおいはしていない
        const writes = world(undefined, { audience: "followers" }, [AOI, MIKA]);
        await post({ mentions: [AOI] });
        expect(appended(writes).mentions).toBeUndefined();
        expect(sentTypes().some(([, t]) => t === "commentmention")).toBe(false);
    });

    it("写真の持ち主を呼んでも、持ち主にはコメントの知らせ1つだけ（2つ届けない）", async () => {
        const writes = world();
        await post({ text: "@みか 見て", mentions: [MIKA] });
        expect(appended(writes).mentions).toEqual([{ uid: MIKA, name: "みか" }]);
        expect(sentTypes()).toEqual([[MIKA, "comment"]]);
    });

    it("返信の相手を呼んでも、相手には返信の知らせ1つだけ", async () => {
        world();
        await post({ text: "@けんじ 見て", mentions: [KENJI], replyTo: "c-kenji" });
        expect(sentTypes()).toEqual([[KENJI, "commentreply"], [MIKA, "comment"]]);
    });

    it("形の違う mentions は 400（黙ってふつうのコメントに化けさせない）", async () => {
        world();
        expect((await post({ mentions: "aoi" })).statusCode).toBe(400);
        expect((await post({ mentions: Array.from({ length: 6 }, (_, i) => id(20 + i)) })).statusCode).toBe(400);
    });
});

describe("getComments: 呼んだ人の名前", () => {
    it("退会した人の名前は伏せる（id は残す）", async () => {
        world([{ ...kenjiComment, mentions: [{ uid: AOI, name: "あおい" }, { uid: RIN, name: "りん" }] }]);
        mockDeletedIds.mockImplementation(async (ids: unknown) => new Set([...(ids as Iterable<string>)].filter((x) => x === RIN)));
        const res = await invoke(getComments, { pathParameters: { id: "p1" } });
        expect(res.statusCode).toBe(200);
        expect(JSON.parse(res.body).items[0].mentions).toEqual([
            { uid: AOI, name: "あおい" },
            { uid: RIN, name: "退会したユーザー", deleted: true },
        ]);
    });
});
