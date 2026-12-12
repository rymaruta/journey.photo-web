import { describe, it, expect, vi, beforeEach } from "vitest";

// **コメントにいいね**（2026-12-12・`commentLikes.ts`）と、読む口が返すいいねの欄（`comments.ts` の `toClientComment`）。
// モックの組み方は `commentReply.test.ts` と同じ（退会の確かめ・ブロックは境界で差し替える）。
// DynamoDB は `comments#p1` の1行を手元に持ち、いいねの書き込み（添字の条件つき）を本物と同じ判定で当てる
vi.mock("../liveCaller", async (orig) => ({
    ...(await orig<typeof import("../liveCaller")>()),
    assertLiveCaller: async () => null,
}));

const mockDdbSend = vi.hoisted(() => vi.fn());
vi.mock("../dynamodb", () => ({
    ddb: { send: mockDdbSend },
    PHOTOS_TABLE: "photos-test",
    USER_INDEX: "userId-createdAt-index",
}));
vi.mock("../notify", () => ({
    pushNotification: vi.fn(),
    displayNameOf: () => undefined,
    DEFAULT_NAME: "名前未設定さん",
    deletedAmong: async () => ({ deleted: new Set<string>(), unread: new Set<string>() }),
    withUnreadAsDeleted: (r: { deleted: Set<string>; unread: Set<string> }) => new Set([...r.deleted, ...r.unread]),
    DELETED_USER_NAME: "退会したユーザー",
    scrubCommentNotifText: vi.fn(),
}));

const mockIsBlocked = vi.hoisted(() => vi.fn<(blocker: string, blocked: string) => Promise<boolean>>(async () => false));
vi.mock("../blockCheck", () => ({
    isBlocked: (a: string, b: string) => mockIsBlocked(a, b),
    blockMarkerId: (a: string, b: string) => `block#${a}#${b}`,
}));

const { likeComment, unlikeComment, COMMENT_LIKES_MAX } = await import("../commentLikes");
const { getComments, getCommentsAuthed } = await import("../comments");

type Result = { statusCode: number; headers?: Record<string, string>; body: string };
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const invoke = (h: unknown, e: unknown): Promise<Result> => (h as any)(e);
const body = (r: Result) => JSON.parse(r.body);

function ev(sub: string | undefined, params: Record<string, string> | undefined) {
    return { requestContext: { authorizer: { jwt: { claims: { sub } } } }, pathParameters: params };
}
const at = (commentId = "c-kenji") => ({ id: "p1", commentId });

type Item = { id: string; uid: string; name: string; text: string; t: string; likedBy?: string[] };
type Cmd = { constructor: { name: string }; input: Record<string, unknown> & { Key?: { id?: string } } };

/**
 * 写真 p1（持ち主 mika）とコメント欄（けんじ・そら）。
 * `beforeWrite` は書き込みの直前に1回だけ呼ぶ（同時に別の人がコメントを消した、などを差し込む）
 */
function world(opts: { photo?: Record<string, unknown>; items?: Item[]; beforeWrite?: (items: Item[]) => void } = {}) {
    const state = {
        items: opts.items ?? [
            { id: "c-kenji", uid: "kenji", name: "けんじ", text: "どこから撮りましたか？", t: "2026-12-01T00:00:00Z" },
            { id: "c-sora", uid: "sora", name: "そら", text: "きれい", t: "2026-12-01T01:00:00Z" },
        ],
        updates: 0,
    };
    let hook = opts.beforeWrite;
    mockDdbSend.mockImplementation(async (cmd: Cmd) => {
        const name = cmd.constructor.name;
        if (name === "GetCommand") {
            const id = String(cmd.input.Key?.id ?? "");
            if (id === "p1") return { Item: { id: "p1", src: "s", userId: "mika", ...opts.photo } };
            // 読んだ側が書き換えても手元の行に響かないよう、写しを返す
            if (id === "comments#p1") return { Item: { id, items: structuredClone(state.items) } };
            return {};
        }
        if (name !== "UpdateCommand") throw new Error(`想定外の呼び出し: ${name}`);
        state.updates++;
        if (hook) { const h = hook; hook = undefined; h(state.items); }
        const expr = String(cmd.input.UpdateExpression);
        const cond = String(cmd.input.ConditionExpression);
        const v = cmd.input.ExpressionAttributeValues as Record<string, unknown>;
        const i = Number(/#items\[(\d+)\]/.exec(expr)![1]);
        const fail = () => { throw Object.assign(new Error("条件に外れた"), { name: "ConditionalCheckFailedException" }); };
        // 本物の DynamoDB と同じく、添字の要素が今も同じコメントかを見る
        if (state.items[i]?.id !== v[":cid"]) fail();
        const el = state.items[i];
        if (expr.startsWith("SET")) {
            const likers = el.likedBy ?? [];
            if (cond.includes("NOT contains") && likers.includes(String(v[":uid"]))) fail();
            if (likers.length >= Number(v[":max"])) fail();
            el.likedBy = [...likers, ...(v[":me"] as string[])];
        } else {
            const j = Number(/#likedBy\[(\d+)\]/.exec(expr)![1]);
            if (el.likedBy?.[j] !== v[":uid"]) fail();
            el.likedBy!.splice(j, 1);
        }
        return {};
    });
    return state;
}

beforeEach(() => {
    mockDdbSend.mockReset();
    mockIsBlocked.mockReset().mockResolvedValue(false);
});

describe("POST /user/comments/{id}/{commentId}/like", () => {
    it("いいねを付け、何度押しても1回分（書き込みは1回だけ）", async () => {
        const state = world();
        const first = await invoke(likeComment, ev("ren", at()));
        expect(first.statusCode).toBe(200);
        expect(body(first)).toEqual({ liked: true, likeCount: 1 });
        expect(state.items[0].likedBy).toEqual(["ren"]);

        const again = await invoke(likeComment, ev("ren", at()));
        expect(body(again)).toEqual({ liked: true, likeCount: 1 });
        expect(state.items[0].likedBy).toEqual(["ren"]);
        expect(state.updates).toBe(1);
    });

    it("書き込む前に添字がずれたら、読み直して正しいコメントに付ける", async () => {
        // 押した人が読んだあと、けんじのコメントより前の1件が消えて、けんじのコメントが 0 番目になる
        const state = world({
            items: [
                { id: "c-old", uid: "yui", name: "ゆい", text: "1", t: "2026-11-30T00:00:00Z" },
                { id: "c-kenji", uid: "kenji", name: "けんじ", text: "2", t: "2026-12-01T00:00:00Z" },
                { id: "c-sora", uid: "sora", name: "そら", text: "3", t: "2026-12-01T01:00:00Z" },
            ],
            beforeWrite: (items) => { items.shift(); },
        });
        const res = await invoke(likeComment, ev("ren", at("c-kenji")));
        expect(res.statusCode).toBe(200);
        expect(state.updates).toBe(2);
        expect(state.items.find((c) => c.id === "c-kenji")!.likedBy).toEqual(["ren"]);
        // ずれた先のコメント（そら）には付いていない
        expect(state.items.find((c) => c.id === "c-sora")!.likedBy).toBeUndefined();
        // やり直しは強い読み
        const reads = mockDdbSend.mock.calls.map(([c]) => c as Cmd)
            .filter((c) => c.constructor.name === "GetCommand" && c.input.Key?.id === "comments#p1");
        expect(reads.map((c) => c.input.ConsistentRead)).toEqual([undefined, true]);
    });

    it("同時に同じ人が押していたら、二重に足さずに押し済みとして返す", async () => {
        const state = world({ beforeWrite: (items) => { items[0].likedBy = ["ren"]; } });
        const res = await invoke(likeComment, ev("ren", at()));
        expect(body(res)).toEqual({ liked: true, likeCount: 1 });
        expect(state.items[0].likedBy).toEqual(["ren"]);
    });

    it("コメントが無ければ 404（何も書かない）", async () => {
        const state = world();
        const res = await invoke(likeComment, ev("ren", at("c-none")));
        expect(res.statusCode).toBe(404);
        expect(body(res).error).toBe("コメントが見つかりません");
        expect(state.updates).toBe(0);
    });

    it("コメントを書いた人とブロックの関係があれば、どちらの向きでも 404（何も書かない）", async () => {
        for (const [blocker, blocked] of [["kenji", "ren"], ["ren", "kenji"]]) {
            const state = world();
            mockIsBlocked.mockReset().mockImplementation(async (a, b) => a === blocker && b === blocked);
            const res = await invoke(likeComment, ev("ren", at()));
            expect(res.statusCode, `${blocker} → ${blocked}`).toBe(404);
            expect(state.updates).toBe(0);
        }
    });

    it("写真の持ち主にブロックされていたら 404（`postComment` と同じ）", async () => {
        const state = world();
        mockIsBlocked.mockImplementation(async (a, b) => a === "mika" && b === "ren");
        const res = await invoke(likeComment, ev("ren", at()));
        expect(res.statusCode).toBe(404);
        expect(body(res).error).toBe("写真が見つかりません");
        expect(state.updates).toBe(0);
    });

    it("写真が見られない（フォロワーだけの写真で、フォローしていない・下書き・ストーリー）なら 404", async () => {
        for (const photo of [{ audience: "followers" }, { published: false }, { story: true }]) {
            const state = world({ photo });
            const res = await invoke(likeComment, ev("ren", at()));
            expect(res.statusCode, JSON.stringify(photo)).toBe(404);
            expect(state.updates).toBe(0);
        }
    });

    it("上限に届いたコメントには付けない（429）", async () => {
        const many = Array.from({ length: COMMENT_LIKES_MAX }, (_, n) => `u${n}`);
        const state = world({ items: [{ id: "c-kenji", uid: "kenji", name: "けんじ", text: "a", t: "t", likedBy: many }] });
        const res = await invoke(likeComment, ev("ren", at()));
        expect(res.statusCode).toBe(429);
        expect(state.updates).toBe(0);
    });

    it("形の違うコメントの id は 400", async () => {
        world();
        expect((await invoke(likeComment, ev("ren", at("a/b")))).statusCode).toBe(400);
        expect((await invoke(likeComment, ev(undefined, at()))).statusCode).toBe(400);
    });
});

describe("DELETE /user/comments/{id}/{commentId}/like", () => {
    it("自分のいいねだけを外し、何度押しても同じ", async () => {
        const state = world({
            items: [{ id: "c-kenji", uid: "kenji", name: "けんじ", text: "a", t: "t", likedBy: ["mika", "ren", "yui"] }],
        });
        const res = await invoke(unlikeComment, ev("ren", at()));
        expect(res.statusCode).toBe(200);
        expect(body(res)).toEqual({ liked: false, likeCount: 2 });
        expect(state.items[0].likedBy).toEqual(["mika", "yui"]);

        const again = await invoke(unlikeComment, ev("ren", at()));
        expect(body(again)).toEqual({ liked: false, likeCount: 2 });
        expect(state.updates).toBe(1);
    });

    it("一覧の中の位置がずれたら、読み直して自分の分を外す", async () => {
        const state = world({
            items: [{ id: "c-kenji", uid: "kenji", name: "けんじ", text: "a", t: "t", likedBy: ["mika", "ren"] }],
            // 外す直前に mika が外して、ren が 0 番目になる
            beforeWrite: (items) => { items[0].likedBy!.shift(); },
        });
        const res = await invoke(unlikeComment, ev("ren", at()));
        expect(res.statusCode).toBe(200);
        expect(state.items[0].likedBy).toEqual([]);
        expect(state.updates).toBe(2);
    });

    it("コメントが無ければ 404", async () => {
        world();
        expect((await invoke(unlikeComment, ev("ren", at("c-none")))).statusCode).toBe(404);
    });

    it("写真が公開範囲の外になっても自分のいいねは外せる。ただし数は返さず 404", async () => {
        const state = world({
            photo: { audience: "followers" },
            items: [{ id: "c-kenji", uid: "kenji", name: "けんじ", text: "a", t: "t", likedBy: ["ren"] }],
        });
        const res = await invoke(unlikeComment, ev("ren", at()));
        expect(res.statusCode).toBe(404);
        expect(body(res)).not.toHaveProperty("likeCount");
        expect(state.items[0].likedBy).toEqual([]);
    });
});

describe("コメント一覧のいいねの欄", () => {
    const items: Item[] = [
        { id: "c-kenji", uid: "kenji", name: "けんじ", text: "a", t: "2026-12-01T00:00:00Z", likedBy: ["mika", "ren"] },
        { id: "c-sora", uid: "sora", name: "そら", text: "b", t: "2026-12-01T01:00:00Z", likedBy: ["ren"] },
        { id: "c-yui", uid: "yui", name: "ゆい", text: "c", t: "2026-12-01T02:00:00Z" },
    ];

    it("認証つきの口: 数・自分が押したか・投稿した人が押したか。いいねした人の一覧は返さない", async () => {
        world({ items });
        const res = await invoke(getCommentsAuthed, ev("ren", { id: "p1" }));
        expect(res.statusCode).toBe(200);
        expect(res.body).not.toContain("\"likedBy\"");
        const got = body(res).items as Record<string, unknown>[];
        // 新しい順
        expect(got.map((c) => [c.id, c.likeCount, c.likedByMe, c.likedByOwner])).toEqual([
            ["c-yui", 0, false, false],
            ["c-sora", 1, true, false],
            ["c-kenji", 2, true, true],
        ]);
        expect(res.headers?.["Cache-Control"]).toBe("private, no-store");
    });

    it("未認証の口: 共有キャッシュに載るので、自分が押したかは必ず false。数と投稿した人の印は返す", async () => {
        world({ items });
        const res = await invoke(getComments, ev(undefined, { id: "p1" }));
        expect(res.statusCode).toBe(200);
        expect(res.body).not.toContain("\"likedBy\"");
        expect(res.body).not.toContain("ren");
        const got = body(res).items as Record<string, unknown>[];
        expect(got.map((c) => [c.id, c.likeCount, c.likedByMe, c.likedByOwner])).toEqual([
            ["c-yui", 0, false, false],
            ["c-sora", 1, false, false],
            ["c-kenji", 2, false, true],
        ]);
        expect(res.headers?.["Cache-Control"]).toMatch(/^public, s-maxage=/);
    });

    it("写真の持ち主は `uploadedBy` しか無い古い行でも見分ける", async () => {
        world({ items, photo: { userId: undefined, uploadedBy: "mika" } });
        const got = body(await invoke(getComments, ev(undefined, { id: "p1" }))).items as Record<string, unknown>[];
        expect(got.find((c) => c.id === "c-kenji")!.likedByOwner).toBe(true);
    });
});
