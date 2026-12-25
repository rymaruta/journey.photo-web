import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * 写真の「一緒に行った人」（`companions.ts`・2026-12-21・最高の案 21h）。
 *
 * 固定したいこと:
 *  1. **相手が認めるまで、名前は持ち主と相手の2人にだけ見える**（ほかの人には出さない）
 *  2. 付けられるのは持ち主だけ。相手はおたがいにフォローしている人だけ（ブロック、退会は通さない）。5人まで
 *  3. 付けたら相手の確認待ちに入り、知らせが届く。外したら確認待ちからも消える
 *  4. 認めると名前が出る。断る、外れると一覧から消える
 */
const store = vi.hoisted(() => new Map<string, Record<string, unknown>>());
const mockDdbSend = vi.hoisted(() => vi.fn());
vi.mock("../dynamodb", () => ({ ddb: { send: mockDdbSend }, PHOTOS_TABLE: "photos-test" }));
const mockMutual = vi.hoisted(() => vi.fn(async (_a: string, _b: string) => true));
vi.mock("../groups", () => ({ isMutualFollow: (a: string, b: string) => mockMutual(a, b) }));
const mockBlocked = vi.hoisted(() => vi.fn(async (_a: string, _b: string) => false));
const mockHidden = vi.hoisted(() => vi.fn(async (_uid: string) => new Set<string>()));
vi.mock("../blockCheck", () => ({
    isBlocked: (a: string, b: string) => mockBlocked(a, b),
    hiddenUserIds: (uid: string) => mockHidden(uid),
}));
const deleted = vi.hoisted(() => new Set<string>());
vi.mock("../dm", () => ({
    peerInfos: async (ids: readonly string[]) => new Map(ids.map((id) => [id, deleted.has(id)
        ? { name: "退会したユーザー", deleted: true as const }
        : { name: `name-${id.slice(0, 4)}` }])),
}));
const mockVisible = vi.hoisted(() => vi.fn(async (photoId: string, _viewer: string) =>
    photoId === "gone" ? null : { id: photoId, src: "https://x/p.jpg", title: "朝の竹林" }));
vi.mock("../photoVisibility", async (orig) => ({
    ...(await orig<typeof import("../photoVisibility")>()),
    readVisiblePhoto: (photoId: string, viewer: string) => mockVisible(photoId, viewer),
}));
const mockSend = vi.hoisted(() => vi.fn(async () => ({ sent: 1, invalid: [] as string[] })));
vi.mock("../apns", () => ({ apnsConfigured: () => true, sendPush: (...a: unknown[]) => mockSend(...(a as [])) }));
vi.mock("../devices", () => ({ deviceTokens: async () => ["t".repeat(64)], forgetTokens: async () => undefined }));
vi.mock("../liveCaller", () => ({ assertLiveCaller: async () => null }));

const { handler, visibleCompanions, readUidList, COMPANIONS_MAX } = await import("../companions");

const OWNER = "11111111-1111-4111-8111-111111111111";
const MIKA = "22222222-2222-4222-8222-222222222222";
const KEN = "33333333-3333-4333-8333-333333333333";
const OTHER = "44444444-4444-4444-8444-444444444444";

type AnyEvent = Parameters<typeof handler>[0];
const ev = (sub: string, routeKey: string, id = "p1", body?: unknown) => ({
    routeKey,
    pathParameters: { id },
    body: body === undefined ? undefined : JSON.stringify(body),
    requestContext: { authorizer: { jwt: { claims: { sub } } }, http: { method: routeKey.split(" ")[0] } },
}) as unknown as AnyEvent;
const run = async (e: AnyEvent) => {
    const r = (await handler(e, {} as never, () => undefined)) as { statusCode: number; body: string };
    return { status: r.statusCode, body: JSON.parse(r.body) as Record<string, unknown> };
};

/** 置き場の模型（GetItem、PutItem、DeleteItem、BatchGetItem。条件は版だけ見る） */
type Input = {
    Key?: { id: string };
    Item?: { id: string } & Record<string, unknown>;
    ConditionExpression?: string;
    ExpressionAttributeValues?: Record<string, unknown>;
    RequestItems?: Record<string, { Keys: { id: string }[] }>;
};
const conflict = () => Object.assign(new Error("c"), { name: "ConditionalCheckFailedException" });
function serve() {
    mockDdbSend.mockImplementation(async (cmd: { constructor: { name: string }; input: Input }) => {
        const name = cmd.constructor.name;
        const input = cmd.input;
        if (name === "GetCommand") return { Item: store.get(input.Key!.id) };
        if (name === "BatchGetCommand") {
            const keys = input.RequestItems!["photos-test"].Keys;
            return { Responses: { "photos-test": keys.map((k) => store.get(k.id)).filter(Boolean) } };
        }
        if (name === "PutCommand") {
            const item = input.Item!;
            const prev = store.get(item.id);
            const want = input.ExpressionAttributeValues?.[":rev"];
            if (input.ConditionExpression?.includes("attribute_not_exists(id)") && prev) throw conflict();
            if (want !== undefined && prev?.rev !== want) throw conflict();
            store.set(item.id, item);
            return {};
        }
        if (name === "DeleteCommand") { store.delete(input.Key!.id); return {}; }
        throw new Error(`知らない命令 ${name}`);
    });
}

beforeEach(() => {
    store.clear();
    deleted.clear();
    store.set("p1", { id: "p1", src: "https://x/p.jpg", userId: OWNER });
    mockMutual.mockReset().mockResolvedValue(true);
    mockBlocked.mockReset().mockResolvedValue(false);
    mockHidden.mockReset().mockResolvedValue(new Set());
    mockSend.mockClear();
    mockVisible.mockClear();
    serve();
});

describe("見える範囲", () => {
    const items = [
        { uid: MIKA, status: "pending" as const, at: "" },
        { uid: KEN, status: "accepted" as const, at: "" },
    ];
    it("持ち主には全部、付けられた本人には認めた人と自分、ほかの人には認めた人だけ", () => {
        expect(visibleCompanions(items, OWNER, OWNER).map((c) => c.uid)).toEqual([MIKA, KEN]);
        expect(visibleCompanions(items, MIKA, OWNER).map((c) => c.uid)).toEqual([MIKA, KEN]);
        expect(visibleCompanions(items, OTHER, OWNER).map((c) => c.uid), "確認待ちの名前がほかの人に見えている").toEqual([KEN]);
    });

    it("本文の一覧は、自分と重なりを落とし、形の違う値と多すぎる人数を断る", () => {
        expect(readUidList({ uids: [MIKA, MIKA, OWNER, KEN] }, OWNER)).toEqual([MIKA, KEN]);
        expect(readUidList({ uids: ["../x"] }, OWNER)).toBeNull();
        expect(readUidList({ uids: "x" }, OWNER)).toBeNull();
        const many = Array.from({ length: COMPANIONS_MAX + 1 }, (_, i) => `${String(i).padStart(8, "5")}-5555-4555-8555-555555555555`);
        expect(readUidList({ uids: many }, OWNER)).toBeNull();
    });
});

describe("付ける", () => {
    it("持ち主だけが付けられる", async () => {
        const r = await run(ev(OTHER, "PUT /user/photos/{id}/companions", "p1", { uids: [MIKA] }));
        expect(r.status).toBe(404);
        expect(store.has("companions#p1")).toBe(false);
    });

    it("付けたら確認待ちになり、相手の確認待ちに入って知らせが届く", async () => {
        const r = await run(ev(OWNER, "PUT /user/photos/{id}/companions", "p1", { uids: [MIKA] }));
        expect(r.status).toBe(200);
        expect(r.body.companions).toEqual([{ uid: MIKA, name: expect.any(String), status: "pending" }]);
        expect((store.get(`companionreq#${MIKA}`)?.items as { photoId: string }[]).map((x) => x.photoId)).toEqual(["p1"]);
        expect(mockSend).toHaveBeenCalledTimes(1);
        const msg = (mockSend.mock.calls[0] as unknown[])[1] as { data: Record<string, string> };
        expect(msg.data).toEqual({ type: "companion", photoId: "p1" });
    });

    it("おたがいにフォローでない人、ブロックの間柄の人、退会した人は付けない（数だけ返す）", async () => {
        mockMutual.mockImplementation(async (_a, b) => b !== KEN);
        mockBlocked.mockImplementation(async (a, b) => a === OTHER || b === OTHER);
        deleted.add(MIKA);
        const r = await run(ev(OWNER, "PUT /user/photos/{id}/companions", "p1", { uids: [MIKA, KEN, OTHER] }));
        expect(r.status).toBe(200);
        expect(r.body.companions).toEqual([]);
        expect(r.body.notAdded).toBe(3);
        expect(mockSend).not.toHaveBeenCalled();
    });

    it("外したら、相手の確認待ちからも消える", async () => {
        await run(ev(OWNER, "PUT /user/photos/{id}/companions", "p1", { uids: [MIKA] }));
        await run(ev(OWNER, "PUT /user/photos/{id}/companions", "p1", { uids: [] }));
        expect(store.has("companions#p1")).toBe(false);
        expect(store.has(`companionreq#${MIKA}`)).toBe(false);
    });
});

describe("認める、断る", () => {
    beforeEach(async () => {
        await run(ev(OWNER, "PUT /user/photos/{id}/companions", "p1", { uids: [MIKA] }));
    });

    it("認めるまでは、ほかの人の一覧に名前が出ない。認めたら出る", async () => {
        const before = await run(ev(OTHER, "GET /user/photos/{id}/companions"));
        expect(before.body.companions).toEqual([]);
        const mine = await run(ev(MIKA, "GET /user/photos/{id}/companions"));
        expect(mine.body.mine).toBe("pending");

        const ok = await run(ev(MIKA, "POST /user/photos/{id}/companions/answer", "p1", { accept: true }));
        expect(ok.body.status).toBe("accepted");
        const after = await run(ev(OTHER, "GET /user/photos/{id}/companions"));
        expect((after.body.companions as { uid: string }[]).map((c) => c.uid)).toEqual([MIKA]);
        expect(store.has(`companionreq#${MIKA}`), "認めたのに確認待ちに残っている").toBe(false);
    });

    it("断ると一覧から消える。付けられていない人は答えられない", async () => {
        expect((await run(ev(KEN, "POST /user/photos/{id}/companions/answer", "p1", { accept: true }))).status).toBe(404);
        const no = await run(ev(MIKA, "POST /user/photos/{id}/companions/answer", "p1", { accept: false }));
        expect(no.body.status).toBe("removed");
        expect(store.has("companions#p1")).toBe(false);
    });

    it("確認待ちの一覧に、写真と付けた人が出る。読む人がブロックした人の写真は出さない", async () => {
        const r = await run(ev(MIKA, "GET /user/companions/requests"));
        expect(r.body.requests).toEqual([expect.objectContaining({ photoId: "p1", owner: expect.objectContaining({ uid: OWNER }), title: "朝の竹林" })]);
        mockHidden.mockResolvedValue(new Set([OWNER]));
        expect((await run(ev(MIKA, "GET /user/companions/requests"))).body.requests).toEqual([]);
    });

    it("見えない写真は、ほかの人には読めない", async () => {
        mockVisible.mockResolvedValueOnce(null);
        expect((await run(ev(OTHER, "GET /user/photos/{id}/companions"))).status).toBe(404);
    });
});

/**
 * 付けたあとに投稿者とブロックの間柄になっても、行には名前が残る。
 * 読む人（`OTHER`）はどちらともブロックの間柄でないので、読む人の側の確かめだけでは落ちない
 */
describe("投稿者とブロックの間柄になった人", () => {
    beforeEach(() => {
        store.set("companions#p1", {
            id: "companions#p1", photoId: "p1", ownerId: OWNER, rev: 1, updatedAt: "",
            items: [{ uid: MIKA, status: "accepted", at: "" }, { uid: KEN, status: "accepted", at: "" }],
        });
    });
    const namesFor = async (viewer: string) => {
        const r = await run(ev(viewer, "GET /user/photos/{id}/companions"));
        expect(r.status).toBe(200);
        return (r.body.companions as { uid: string }[]).map((c) => c.uid);
    };

    it("ほかの人の一覧に名前を出さない", async () => {
        mockHidden.mockImplementation(async (uid) => (uid === OWNER ? new Set([MIKA]) : new Set()));
        expect(await namesFor(OTHER), "ブロックのあとも名前が残っている").toEqual([KEN]);
    });

    it("投稿者のブロックを読めなければ、名前を伏せる（自分の名前だけは残す）", async () => {
        mockHidden.mockImplementation(async (uid) => {
            if (uid === OWNER) throw new Error("throttled");
            return new Set();
        });
        expect(await namesFor(OTHER), "確かめられないのに出している").toEqual([]);
        expect(await namesFor(KEN)).toEqual([KEN]);
    });

    it("ブロックが無ければ、今までどおり全員出る", async () => {
        expect(await namesFor(OTHER)).toEqual([MIKA, KEN]);
    });

    it("ほかの人に見せる名前が無ければ、投稿者のブロックは読まない", async () => {
        store.set("companions#p1", { ...store.get("companions#p1")!, items: [{ uid: MIKA, status: "pending", at: "" }] });
        await namesFor(OTHER);
        await namesFor(MIKA);
        expect(mockHidden.mock.calls.map((c) => c[0]), "要らない読みが増えている").not.toContain(OWNER);
    });
});
