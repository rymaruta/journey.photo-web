import { describe, it, expect, vi, beforeEach } from "vitest";

// 退会の確かめは生きている本人として通す（墓石の 410 は `liveCallerGuard.test.ts` が見る）
vi.mock("../liveCaller", () => ({ assertLiveCaller: async () => null }));

/**
 * Web のトップの大きな写真の設定（`sitehero#web`）。固定したいこと:
 *
 *  1. **管理者だけ**。ほかの人には 404（口があることも見せない）。何も読まず何も書かない
 *  2. 行が無ければ既定（夕暮れの棚田の固定）
 *  3. 「自分の写真」の自分は、送られた値ではなく変えた管理者
 *  4. 大きく出せない写真（非公開、気をつける写真、小さい、AVIF が無い、写真でない行）は固定できない
 *  5. 書いたらサイトの作り直しを頼む
 */
const store = vi.hoisted(() => new Map<string, Record<string, unknown>>());
const mockSend = vi.hoisted(() => vi.fn());
vi.mock("../dynamodb", () => ({
    ddb: { send: mockSend },
    PHOTOS_TABLE: "photos-test",
    USER_INDEX: "userId-createdAt-index",
}));
const mockListMyPhotos = vi.hoisted(() => vi.fn());
vi.mock("../ddb-photos", () => ({ listMyPhotos: mockListMyPhotos }));
const mockRebuild = vi.hoisted(() => vi.fn());
vi.mock("../rebuild", () => ({ requestSiteRebuild: mockRebuild }));

const { handler, readSetting, heroUsable, SITE_HERO_ID, DEFAULT_SITE_HERO } = await import("../siteHero");

const ADMIN = "admin-uid-1";
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const ev = (route: string, opts: { uid?: string; admin?: boolean; body?: unknown } = {}): any => ({
    routeKey: route,
    requestContext: {
        authorizer: {
            jwt: {
                claims: {
                    ...(opts.uid === undefined ? { sub: ADMIN } : opts.uid ? { sub: opts.uid } : {}),
                    ...(opts.admin === false ? { "cognito:groups": "[user]" } : { "cognito:groups": "[admin]" }),
                },
            },
        },
    },
    body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
    isBase64Encoded: false,
});
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const call = async (e: any) => {
    const r = (await handler(e, {} as never, () => {})) as { statusCode: number; body: string };
    return { status: r.statusCode, body: JSON.parse(r.body) };
};

const big = (id: string, over: Record<string, unknown> = {}) => ({
    id, userId: ADMIN, src: `https://cdn.example.com/${id}.webp`, srcAvif: `https://cdn.example.com/${id}.avif`,
    thumbSrc: `https://cdn.example.com/${id}-t.webp`, title: { ja: `題${id}` }, location: "京都", width: 2400, height: 1600, published: true, ...over,
});

beforeEach(() => {
    store.clear();
    mockSend.mockReset();
    mockSend.mockImplementation(async (cmd: { constructor: { name: string }; input: Record<string, unknown> }) => {
        const input = cmd.input as { Key?: { id: string }; Item?: Record<string, unknown> };
        if (cmd.constructor.name === "GetCommand") return { Item: store.get(input.Key!.id) };
        if (cmd.constructor.name === "PutCommand") { store.set(String(input.Item!.id), input.Item!); return {}; }
        throw new Error(`想定外の命令 ${cmd.constructor.name}`);
    });
    mockListMyPhotos.mockReset().mockResolvedValue([]);
    mockRebuild.mockReset().mockResolvedValue(true);
});

describe("管理者だけ", () => {
    it("ログインしていなければ 401", async () => {
        expect((await call(ev("GET /user/admin/site-hero", { uid: "" }))).status).toBe(401);
    });
    it.each(["GET", "PUT"])("管理者でなければ %s は 404 で、何も読み書きしない", async (m) => {
        const r = await call(ev(`${m} /user/admin/site-hero`, { admin: false, body: { mode: "random", scope: "all" } }));
        expect(r.status).toBe(404);
        expect(mockSend).not.toHaveBeenCalled();
        expect(mockListMyPhotos).not.toHaveBeenCalled();
        expect(mockRebuild).not.toHaveBeenCalled();
    });
});

describe("GET", () => {
    it("行が無ければ既定の固定を返し、選べる写真は大きく出せる自分の写真だけ", async () => {
        store.set(DEFAULT_SITE_HERO.mode === "fixed" ? DEFAULT_SITE_HERO.photoId : "", big("72825bee-906b-4a5c-857d-41fa4a51c8c8"));
        mockListMyPhotos.mockResolvedValue([big("a"), big("small", { width: 800, height: 600 }), big("hidden", { published: false }), big("s", { sensitive: true })]);
        const r = await call(ev("GET /user/admin/site-hero"));
        expect(r.status).toBe(200);
        expect(r.body.setting).toEqual(DEFAULT_SITE_HERO);
        expect(r.body.updatedAt).toBeNull();
        expect(r.body.choices.map((c: { id: string }) => c.id)).toEqual(["a"]);
        expect(r.body.choices[0]).toEqual({ id: "a", thumb: "https://cdn.example.com/a-t.webp", title: "題a", location: "京都", width: 2400, height: 1600 });
        expect(r.body.current?.id).toBe("72825bee-906b-4a5c-857d-41fa4a51c8c8");
    });
});

describe("PUT", () => {
    it("ランダムの「自分の写真」は、送られた ownerId ではなく変えた管理者を書く", async () => {
        const r = await call(ev("PUT /user/admin/site-hero", { body: { mode: "random", scope: "mine", ownerId: "someone-else" } }));
        expect(r.status).toBe(200);
        expect(store.get(SITE_HERO_ID)).toMatchObject({ mode: "random", scope: "mine", ownerId: ADMIN, updatedBy: ADMIN });
        expect(mockRebuild).toHaveBeenCalledTimes(1);
    });
    it("ランダムのほかの範囲は ownerId を持たない", async () => {
        await call(ev("PUT /user/admin/site-hero", { body: { mode: "random", scope: "season", ownerId: "x" } }));
        expect(store.get(SITE_HERO_ID)).not.toHaveProperty("ownerId");
    });
    it("大きく出せる写真なら固定できる", async () => {
        store.set("p1", big("p1"));
        const r = await call(ev("PUT /user/admin/site-hero", { body: { mode: "fixed", photoId: "p1" } }));
        expect(r.status).toBe(200);
        expect(store.get(SITE_HERO_ID)).toMatchObject({ mode: "fixed", photoId: "p1" });
    });
    it.each([
        ["無い写真", null],
        ["非公開", big("p1", { published: false })],
        ["気をつける写真", big("p1", { sensitive: true })],
        ["小さい", big("p1", { width: 1000, height: 700 })],
        ["AVIF が無い", big("p1", { srcAvif: undefined })],
        ["写真でない行", { id: "p1", mode: "x" }],
    ])("%s は固定できず、何も書かない", async (_n, row) => {
        if (row) store.set("p1", row as Record<string, unknown>);
        const r = await call(ev("PUT /user/admin/site-hero", { body: { mode: "fixed", photoId: "p1" } }));
        expect(r.status).toBe(400);
        expect(store.has(SITE_HERO_ID)).toBe(false);
        expect(mockRebuild).not.toHaveBeenCalled();
    });
    it.each([
        [{ mode: "random", scope: "everything" }],
        [{ mode: "fixed", photoId: "../etc" }],
        [{ mode: "sometimes" }],
        ["文字だけ"],
    ])("形の正しくない本文 %j は 400", async (body) => {
        expect((await call(ev("PUT /user/admin/site-hero", { body }))).status).toBe(400);
        expect(store.has(SITE_HERO_ID)).toBe(false);
    });
    it("作り直しの依頼に失敗しても、設定は保存して 200（rebuild: false）", async () => {
        mockRebuild.mockRejectedValue(new Error("boom"));
        const r = await call(ev("PUT /user/admin/site-hero", { body: { mode: "random", scope: "all" } }));
        expect(r.status).toBe(200);
        expect(r.body.rebuild).toBe(false);
        expect(store.get(SITE_HERO_ID)).toMatchObject({ mode: "random", scope: "all" });
    });
});

describe("readSetting と heroUsable", () => {
    it("「自分の写真」に ownerId が無ければ読めない", () => {
        expect(readSetting({ mode: "random", scope: "mine" })).toBeNull();
    });
    it("ストーリーや公開範囲を絞った写真は出さない", () => {
        expect(heroUsable(big("a", { story: true }))).toBe(false);
        expect(heroUsable(big("a", { audience: "close" }))).toBe(false);
        expect(heroUsable(big("a"))).toBe(true);
    });
});
