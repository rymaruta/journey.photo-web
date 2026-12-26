import { describe, it, expect, vi, beforeEach } from "vitest";

// 退会の確かめは生きている本人として通す（墓石の 410 は `liveCallerGuard.test.ts` が見る）
vi.mock("../liveCaller", () => ({ assertLiveCaller: async () => null }));

/**
 * 管理画面の「AI の回数と金額」（`GET/PUT /user/admin/ai-config`、`aiConfig.ts`）。固定したいこと:
 *
 *  1. **管理者だけ**。ほかの人には 404 で、何も読まず何も書かない
 *  2. 🔴 範囲の外は保存しない（1人 100円まで、全体 500円まで、回数は1以上で「上限なし」は無い、1日 ≦ 月）
 *  3. 保存した値が、回数の上限（`limitOf`）と止め（`userMonthCap`・`globalMonthCap`）とスイッチに効く
 *  4. 保存された行が壊れていたら、その項目だけ既定に戻す（止めを外す側に倒さない）
 *  5. スイッチを切ると、サーバーの AI の回は取れない（端末の回は取れる）
 */
const store = vi.hoisted(() => new Map<string, Record<string, unknown>>());
const mockSend = vi.hoisted(() => vi.fn());
vi.mock("../dynamodb", () => ({ ddb: { send: mockSend }, PHOTOS_TABLE: "photos-test", USER_INDEX: "userId-createdAt-index" }));

const { handler } = await import("../adminAiConfig");
const cfg = await import("../aiConfig");
const { reserveUse } = await import("../aiQuota");
const { AI_LIMITS, USER_MONTH_COST_CAP, GLOBAL_MONTH_COST_CAP } = await import("../tripAiConfig");

const ADMIN = "11111111-aaaa-4bbb-8ccc-222222222222";
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const ev = (opts: { admin?: boolean; method?: "GET" | "PUT"; body?: unknown } = {}): any => ({
    routeKey: `${opts.method ?? "GET"} /user/admin/ai-config`,
    body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
    isBase64Encoded: false,
    requestContext: {
        authorizer: { jwt: { claims: { sub: ADMIN, "cognito:groups": opts.admin === false ? "[user]" : "[admin]" } } },
    },
});
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const call = async (e: any) => {
    const r = (await handler(e, {} as never, () => {})) as { statusCode: number; body: string };
    return { status: r.statusCode, body: JSON.parse(r.body) };
};
const good = () => ({
    limits: {
        ask: { free: { day: 10, month: 200 }, pro: { day: 40, month: 800 } },
        trip: { free: { day: 3, month: 20 }, pro: { day: 15, month: 200 } },
    },
    userCapYen: 60,
    globalCapYen: 300,
    serverAi: true,
});

beforeEach(() => {
    store.clear();
    cfg.resetAiConfigForTest();
    mockSend.mockReset();
    mockSend.mockImplementation(async (cmd: { constructor: { name: string }; input: Record<string, unknown> }) => {
        const name = cmd.constructor.name;
        const input = cmd.input as { Key?: { id: string }; Item?: Record<string, unknown> };
        if (name === "GetCommand") return { Item: store.get(input.Key!.id) };
        if (name === "PutCommand") { store.set(input.Item!.id as string, input.Item!); return {}; }
        if (name === "UpdateCommand") return { Attributes: {} };
        throw new Error(`unexpected ${name}`);
    });
});

describe("管理者だけ", () => {
    it("ほかの人には 404 で、何も読まず書かない", async () => {
        expect((await call(ev({ admin: false }))).status).toBe(404);
        expect((await call(ev({ admin: false, method: "PUT", body: good() }))).status).toBe(404);
        expect(mockSend).not.toHaveBeenCalled();
    });
});

describe("読む", () => {
    it("行が無ければ既定（tripAiConfig.ts の値）と、決められる範囲を返す", async () => {
        const r = await call(ev());
        expect(r.status).toBe(200);
        expect(r.body.config.limits.ask.free).toEqual(AI_LIMITS.ask.free);
        expect(r.body.config.limits.trip.pro).toEqual(AI_LIMITS.trip.pro);
        expect(r.body.config.userCapYen).toBe(USER_MONTH_COST_CAP / 1000);
        expect(r.body.config.globalCapYen).toBe(GLOBAL_MONTH_COST_CAP / 1000);
        expect(r.body.config.serverAi).toBe(true);
        expect(r.body.bounds).toMatchObject({ userCapMaxYen: 100, globalCapMaxYen: 500 });
    });
});

describe("書く", () => {
    it("正しい値は保存して、すぐ効く", async () => {
        const r = await call(ev({ method: "PUT", body: good() }));
        expect(r.status).toBe(200);
        expect(store.get("config#ai")).toMatchObject({ ...good(), updatedBy: ADMIN });
        expect(store.get("config#ai")).not.toHaveProperty("userId");
        expect(cfg.limitOf("ask", "free")).toEqual({ day: 10, month: 200 });
        expect(cfg.limitOf("ask", "admin")).toEqual({ day: 40, month: 800 });
        expect(cfg.userMonthCap()).toBe(60_000);
        expect(cfg.globalMonthCap()).toBe(300_000);
    });

    const bad: [string, (b: ReturnType<typeof good>) => void][] = [
        ["1人が100円を越える", (b) => { b.userCapYen = 101; }],
        ["全体が500円を越える", (b) => { b.globalCapYen = 501; }],
        ["金額が0円", (b) => { b.userCapYen = 0; }],
        ["金額が小数", (b) => { b.globalCapYen = 12.5; }],
        ["回数が0", (b) => { b.limits.ask.free.day = 0; }],
        ["回数が天井を越える（上限なしの代わり）", (b) => { b.limits.ask.pro.month = 1_000_000; }],
        ["1日が月より多い", (b) => { b.limits.trip.free = { day: 40, month: 30 }; }],
        ["回数が文字", (b) => { (b.limits.trip.pro as unknown as Record<string, unknown>).day = "20"; }],
        ["回数が null（上限なし）", (b) => { (b.limits.ask as unknown as Record<string, unknown>).pro = null; }],
        ["スイッチが無い", (b) => { delete (b as Partial<typeof b>).serverAi; }],
    ];
    it.each(bad)("%s は 400 で、何も保存しない", async (_name, mutate) => {
        const b = good();
        mutate(b);
        const r = await call(ev({ method: "PUT", body: b }));
        expect(r.status).toBe(400);
        expect(store.has("config#ai")).toBe(false);
        expect(cfg.userMonthCap()).toBe(USER_MONTH_COST_CAP);
    });
});

describe("写真から撮影地を探す上限（limits.photo・2026-12-26）", () => {
    const photo = { free: { day: 7, month: 70 }, pro: { day: 8, month: 80 } };
    it("既定は無料も Pro も 1日20枚、月100枚", async () => {
        const l = { day: 20, month: 100 };
        expect((await call(ev())).body.config.limits.photo).toEqual({ free: l, pro: l });
    });
    it("変えると効く。前の版のアプリが送ってこなくても、保存できて今の値が残る", async () => {
        const b = good();
        expect((await call(ev({ method: "PUT", body: { ...b, limits: { ...b.limits, photo } } }))).status).toBe(200);
        expect(cfg.limitOf("photo", "free")).toEqual({ day: 7, month: 70 });
        expect((await call(ev({ method: "PUT", body: b }))).status).toBe(200);
        expect(store.get("config#ai")).toMatchObject({ limits: { photo } });
        expect(cfg.limitOf("photo", "pro")).toEqual({ day: 8, month: 80 });
    });
    it("今の値を読めなければ 500 で、既定の値で上書きしない", async () => {
        store.set("config#ai", { id: "config#ai", ...good(), limits: { ...good().limits, photo } });
        const normal = mockSend.getMockImplementation()!;
        mockSend.mockImplementation(async (cmd: { constructor: { name: string } }) => {
            if (cmd.constructor.name === "GetCommand") throw new Error("down");
            return normal(cmd);
        });
        expect((await call(ev({ method: "PUT", body: good() }))).status).toBe(500);
        expect((await call(ev())).status).toBe(500);
        expect(store.get("config#ai")).toMatchObject({ limits: { photo } });
        // AI の口は、前の値で続ける
        await expect(cfg.loadAiConfig(1_000_000)).resolves.toBeDefined();
    });
    it("範囲の外は 400", async () => {
        const b = good();
        const r = await call(ev({ method: "PUT", body: { ...b, limits: { ...b.limits, photo: { ...photo, free: { day: 0, month: 5 } } } } }));
        expect(r.status).toBe(400);
        expect(store.has("config#ai")).toBe(false);
    });
});

describe("保存された行が壊れていたら", () => {
    it("その項目だけ既定に戻す", () => {
        const c = cfg.readStoredConfig({
            limits: { ask: { free: { day: 5, month: 50 }, pro: { day: 0, month: 10 } }, trip: "x" },
            userCapYen: 999, globalCapYen: 200, serverAi: "no",
        });
        expect(c.limits.ask.free).toEqual({ day: 5, month: 50 });
        expect(c.limits.ask.pro).toEqual(AI_LIMITS.ask.pro);
        expect(c.limits.trip.free).toEqual(AI_LIMITS.trip.free);
        expect(c.userCapYen).toBe(USER_MONTH_COST_CAP / 1000);
        expect(c.globalCapYen).toBe(200);
        expect(c.serverAi).toBe(true);
    });
});

describe("スイッチ", () => {
    it("切ると、サーバーの AI の回は取れず、端末の回は取れる", async () => {
        const off = { ...good(), serverAi: false };
        expect((await call(ev({ method: "PUT", body: off }))).status).toBe(200);
        const now = Date.parse("2026-12-21T03:00:00Z");
        const server = await reserveUse("u1", "pro", "ask", "server", now);
        expect(server).toMatchObject({ ok: false, reason: "global" });
        const device = await reserveUse("u1", "pro", "ask", "device", now);
        expect(device.ok).toBe(true);
    });

    it("AI の口は1分のあいだ同じ値を使い、そのあと読み直す", async () => {
        const t0 = 1_000_000;
        await cfg.loadAiConfig(t0);
        store.set("config#ai", { id: "config#ai", ...good(), serverAi: false });
        await cfg.loadAiConfig(t0 + cfg.CACHE_MS - 1);
        expect(cfg.serverAiOn()).toBe(true);
        await cfg.loadAiConfig(t0 + cfg.CACHE_MS);
        expect(cfg.serverAiOn()).toBe(false);
    });
});
