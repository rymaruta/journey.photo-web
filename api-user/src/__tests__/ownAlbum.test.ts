import { describe, it, expect, vi, beforeEach } from "vitest";

// 持ち主が、招待リンクが無くても自分のアルバムの中を見る口（`GET /albums/{id}`・2026-12-27・札 journey.photo-ios#1099）。
// 行を1つの表に置き、口を通して返る写真で確かめる
const rows = vi.hoisted(() => new Map<string, Record<string, unknown>>());
const sent = vi.hoisted(() => [] as { name: string; input: Record<string, unknown> }[]);
vi.mock("../dynamodb", () => ({
    ddb: {
        send: async (cmd: { constructor: { name: string }; input: Record<string, unknown> }) => {
            sent.push({ name: cmd.constructor.name, input: cmd.input });
            if (cmd.constructor.name === "BatchGetCommand") {
                const asked = (cmd.input.RequestItems as Record<string, { Keys: { id: string }[] }>)["photos-test"].Keys;
                return { Responses: { "photos-test": asked.map((k) => rows.get(k.id)).filter(Boolean) } };
            }
            return { Item: rows.get((cmd.input.Key as { id: string }).id) };
        },
    },
    PHOTOS_TABLE: "photos-test",
    USER_INDEX: "userId-createdAt-index",
}));

const { getOwnAlbum } = await import("../albums");
const { GROUP_ALBUM_PAGE } = await import("../groupAlbum");

const ME = "11111111-1111-4111-8111-111111111111";
const FRIEND = "22222222-2222-4222-8222-222222222222";
const ALBUM = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";

type Result = { statusCode: number; body: string; headers?: Record<string, string> };
const open = async (sub: string | undefined, id: string = ALBUM, before?: string) => {
    const r = await (getOwnAlbum as unknown as (e: unknown) => Promise<Result>)({
        requestContext: { authorizer: { jwt: { claims: sub ? { sub } : {} } } },
        pathParameters: { id },
        ...(before ? { queryStringParameters: { before } } : {}),
    });
    return { status: r.statusCode, headers: r.headers, body: JSON.parse(r.body) };
};
const ids = (r: { body: { photos: { id: string }[] } }) => r.body.photos.map((p) => p.id);
const photo = (id: string, extra: Record<string, unknown> = {}) =>
    rows.set(id, { id, src: `https://cdn/${id}.jpg`, userId: FRIEND, published: true, ...extra });
const album = (extra: Record<string, unknown> = {}) =>
    rows.set(`album#${ALBUM}`, { id: `album#${ALBUM}`, ownerId: ME, title: "夏の能登", createdAt: "2026-08-03", memberIds: [ME, FRIEND], ...extra });

beforeEach(() => { rows.clear(); sent.length = 0; });

describe("getOwnAlbum（持ち主が中を見る）", () => {
    it("招待リンクが無くても、新しい順に返す。共有の控えに残さない", async () => {
        album({ photoIds: ["p1", "p2"] });
        photo("p1"); photo("p2", { userId: ME });
        const r = await open(ME);
        expect(r.status).toBe(200);
        expect(r.body.album).toStrictEqual({ id: ALBUM, title: "夏の能登", createdAt: "2026-08-03", memberCount: 2 });
        expect(ids(r)).toEqual(["p2", "p1"]);
        expect(r.body.next).toBeNull();
        expect(r.headers?.["Cache-Control"]).toBe("private, no-store");
    });

    it("未認証は 401", async () => {
        album();
        expect((await open(undefined)).status).toBe(401);
        expect(sent).toHaveLength(0);
    });

    it("持ち主でない・無い・グループの写真・形の違う id は、同じ 404", async () => {
        album();
        const others = await open(FRIEND);   // 参加者でも、この口は持ち主だけ
        rows.clear();
        const missing = await open(ME);
        album({ groupId: "g1" });
        const group = await open(ME);
        const odd = await open(ME, "x#y");
        for (const r of [others, missing, group, odd]) {
            expect(r.status).toBe(404);
            expect(r.body).toStrictEqual(missing.body);
        }
    });

    it("見る人に見せてよい写真だけ（下書き・ストーリー・公開範囲・ブロック・消された写真を落とす）", async () => {
        album({ photoIds: ["ok", "draft", "story", "close", "fol", "blocked", "gone", "mine"], inviteToken: "t" });
        photo("ok"); photo("draft", { published: false }); photo("story", { story: true });
        photo("close", { audience: "closeFriends" }); photo("fol", { audience: "followers" });
        photo("blocked", { userId: "blocked-user" });
        photo("mine", { userId: ME, audience: "closeFriends" });
        rows.set(`blocks#${ME}`, { blockedIds: ["blocked-user"] });
        expect(ids(await open(ME))).toEqual(["mine", "ok"]);
    });

    it("参加者の一覧に載り損ねた人の写真も返す（抜ける口が無いので、一覧で絞らない）", async () => {
        album({ photoIds: ["p1"], memberIds: [ME] });
        photo("p1");
        expect(ids(await open(ME))).toEqual(["p1"]);
    });

    it("表示に要る欄だけ。原本・鍵・位置・内部の印・招待のトークンは返さない", async () => {
        album({ photoIds: ["p1"], inviteToken: "secret-token", inviteExpiresAt: "2027-01-01" });
        photo("p1", {
            title: "岬", thumbSrc: "https://cdn/t.jpg", width: 4, height: 3, createdAt: "2026-08-03",
            srcOriginal: "https://cdn/original.jpg", key: "uploads/x.jpg", lat: 37.1, lng: 137.2, albumId: ALBUM, publicFeed: "1",
        });
        const r = await open(ME);
        expect(r.body.photos).toStrictEqual([{
            id: "p1", src: "https://cdn/p1.jpg", thumbSrc: "https://cdn/t.jpg", width: 4, height: 3, userId: FRIEND, title: "岬", createdAt: "2026-08-03",
        }]);
        expect(JSON.stringify(r.body)).not.toContain("secret-token");
    });

    it("1頁を超えたら next を返し、before で続きが重ならずに読める", async () => {
        const all = Array.from({ length: GROUP_ALBUM_PAGE + 3 }, (_, i) => `n${i}`);
        album({ photoIds: all });
        for (const id of all) photo(id);
        const first = await open(ME);
        expect(first.body.photos).toHaveLength(GROUP_ALBUM_PAGE);
        const second = await open(ME, ALBUM, first.body.next);
        expect(ids(second)).toEqual(["n2", "n1", "n0"]);
        expect(second.body.next).toBeNull();
    });

    it("写真がまだ無くても 200（空）。読むだけで、何も書かない", async () => {
        album();
        const r = await open(ME);
        expect(r.status).toBe(200);
        expect(r.body.photos).toEqual([]);
        expect(sent.filter((c) => !["GetCommand", "BatchGetCommand"].includes(c.name))).toEqual([]);
        // 足した直後に開くので、アルバムの行は強整合で読む
        expect(sent.find((c) => (c.input.Key as { id: string })?.id === `album#${ALBUM}`)?.input.ConsistentRead).toBe(true);
    });
});
