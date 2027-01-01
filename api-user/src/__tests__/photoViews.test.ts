import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it, expect, vi, beforeEach } from "vitest";

/** 写真を見た人の数（2027-01-01）。手元の表1つで、見てよいかの判定（公開範囲、ブロック）は本物のまま通す */
type Row = Record<string, unknown>;
type Input = { TableName: string; Key: Row; Item: Row; UpdateExpression: string; ConditionExpression?: string };
const mockGone = vi.hoisted(() => vi.fn());
vi.mock("../liveCaller", () => ({ assertLiveCaller: mockGone }));
const mockSend = vi.hoisted(() => vi.fn());
vi.mock("../dynamodb", () => ({ ddb: { send: mockSend }, PHOTOS_TABLE: "photos-test", USERS_TABLE: "users-test" }));

const { handler, viewMarkId } = await import("../photoViews");
const { handler: publicHandler } = await import("../photoViewsPublic");
const { followMarkerId } = await import("../followCheck");
const { closeFriendsId } = await import("../closeFriends");

const OWNER = "owner-uid-0001", MIO = "mio-uid-00001", KEN = "ken-uid-00001";
const store = new Map<string, Row>();
let calls: string[] = [];
/** 次の数の書き込みを、この失敗にする */
let failAdd: string | null = null;
const fail = (name: string) => Object.assign(new Error(name), { name });

beforeEach(() => {
    store.clear();
    calls = [];
    failAdd = null;
    mockGone.mockReset().mockResolvedValue(null);
    mockSend.mockReset().mockImplementation(async (cmd: { constructor: { name: string }; input: Input }) => {
        const { Key, Item, UpdateExpression, ConditionExpression } = cmd.input;
        const name = cmd.constructor.name;
        calls.push(name);
        const id = String((Item ?? Key).id);
        if (name === "GetCommand") return { Item: store.get(id) };
        if (name === "PutCommand") {
            if (ConditionExpression === "attribute_not_exists(id)" && store.has(id)) throw fail("ConditionalCheckFailedException");
            store.set(id, Item);
            return {};
        }
        if (name === "DeleteCommand") { store.delete(id); return {}; }
        if (name === "UpdateCommand") {
            if (failAdd) throw fail(failAdd);
            expect(UpdateExpression).toBe("ADD n :one");
            store.set(id, { id, n: Number(store.get(id)?.n ?? 0) + 1 });
            return {};
        }
        throw new Error(`知らない命令 ${name}`);
    });
});

const put = (over: Row = {}) => store.set("p1", { id: "p1", src: "https://cdn/x.jpg", userId: OWNER, published: true, ...over });
async function call(routeKey: string, sub: string | undefined, id = "p1") {
    const event = { routeKey, requestContext: { authorizer: { jwt: { claims: { sub } } } }, pathParameters: { id } };
    return (handler as unknown as (e: unknown) => Promise<{ statusCode: number; headers?: Row; body?: string }>)(event);
}
const view = (sub?: string, id?: string) => call("POST /user/photos/{id}/view", sub, id);
const views = (sub?: string, id?: string) => call("GET /user/photos/{id}/views", sub, id);
const count = async () => JSON.parse((await views(OWNER)).body!).count;

describe("見たことを数える", () => {
    it("同じ人は何回見ても1人。別の人は足す。本文は返さない", async () => {
        put();
        for (const who of [MIO, MIO, KEN, MIO]) expect(await view(who)).toEqual({ statusCode: 204 });
        expect(await count()).toBe(2);
    });

    it("もう見た人は、1行を1回読むだけで終わる", async () => {
        put();
        await view(MIO);
        calls = [];
        await view(MIO);
        expect(calls).toEqual(["GetCommand"]);
        expect(mockGone).toHaveBeenCalledTimes(1);
    });

    it("同時に開いても1人（印の条件で2つ目を止める）", async () => {
        put();
        await Promise.all([view(MIO), view(MIO), view(MIO)]);
        expect(await count()).toBe(1);
    });

    it("写真の行は書き換えない。足す行に、見た人の id をそのまま書かない", async () => {
        put();
        const before = JSON.stringify(store.get("p1"));
        await view(MIO);
        expect(JSON.stringify(store.get("p1"))).toBe(before);
        const added = [...store.values()].filter((r) => r.id !== "p1");
        expect(added).toEqual([{ id: viewMarkId("p1", MIO) }, { id: "views#p1", n: 1 }]);
        expect(JSON.stringify(added)).not.toContain(MIO);
        // 作り方を変えると、もう見た人を二重に数える。表を全部読む所の費用に効くので短く
        expect(viewMarkId("p1", MIO)).toBe("view#49B2YpSDHRgJNtd5WgHY_K");
        // 別の写真、別の人では違う印
        expect(new Set([viewMarkId("p1", MIO), viewMarkId("p2", MIO), viewMarkId("p1", KEN)]).size).toBe(3);
    });

    it("日常の写真も数える", async () => {
        put({ kind: "daily" });
        await view(MIO);
        expect(await count()).toBe(1);
    });

    it("公開範囲を絞った写真は、見られる人だけ数える", async () => {
        put({ audience: "followers" });
        store.set(followMarkerId(OWNER, MIO), { id: "x" });
        await view(MIO);
        await view(KEN);
        expect(await count()).toBe(1);
        put({ audience: "closeFriends" });
        store.set(closeFriendsId(OWNER), { list: [KEN] });
        await view(KEN);
        expect(await count()).toBe(2);
    });

    it.each<[string, () => void, string]>([
        ["自分の写真", () => put(), OWNER],
        ["古い行（uploadedBy だけ）の自分の写真", () => put({ userId: undefined, uploadedBy: OWNER }), OWNER],
        ["無い写真", () => undefined, MIO],
        ["非公開の写真", () => put({ published: false }), MIO],
        ["ストーリー", () => put({ story: true }), MIO],
        ["画像の無い行", () => put({ src: undefined }), MIO],
        ["持ち主にブロックされている", () => { put(); store.set(`block#${OWNER}#${MIO}`, {}); }, MIO],
        ["持ち主をブロックしている", () => { put(); store.set(`block#${MIO}#${OWNER}`, {}); }, MIO],
    ])("%s は数えず、同じ 204", async (_, prepare, who) => {
        prepare();
        expect(await view(who)).toEqual({ statusCode: 204 });
        expect([...store.keys()].filter((k) => k.startsWith("view"))).toEqual([]);
    });

    it("写真でない行の id でも 204 で、何も読まない", async () => {
        expect(await view(MIO, "likes#x")).toEqual({ statusCode: 204 });
        expect(calls).toEqual([]);
    });

    it("ログインしていなければ 401、退会した人は 410 で数えない", async () => {
        put();
        expect((await view(undefined)).statusCode).toBe(401);
        mockGone.mockResolvedValue({ statusCode: 410 });
        expect((await view(MIO)).statusCode).toBe(410);
        expect(store.size).toBe(1);
    });

    it("数を書けなかったと言い切れる回は印を戻し、次に開いた時に数える", async () => {
        put();
        failAdd = "ThrottlingException";
        expect((await view(MIO)).statusCode).toBe(500);
        failAdd = null;
        await view(MIO);
        expect(await count()).toBe(1);
    });

    it("書けたか分からない回は印を残す（二重に数えない）", async () => {
        put();
        failAdd = "TimeoutError";
        expect((await view(MIO)).statusCode).toBe(500);
        expect(store.has(viewMarkId("p1", MIO))).toBe(true);
    });
});

describe("ログインしていない人", () => {
    const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X) Safari/604.1";
    const guest = (ua: string | undefined = IPHONE, id = "p1") =>
        (publicHandler as unknown as (e: unknown) => Promise<unknown>)({ headers: { "user-agent": ua }, pathParameters: { id } });

    it("公開の写真の数に足す。会員の数と合わせて1つの数。見た印は残さない", async () => {
        put();
        await view(MIO);
        expect(await guest()).toEqual({ statusCode: 204 });
        expect(await count()).toBe(2);
        expect([...store.keys()].sort()).toEqual(["p1", viewMarkId("p1", MIO), "views#p1"].sort());
    });

    it.each<[string, Row | null]>([
        ["公開範囲を絞った写真", { audience: "followers" }], ["非公開の写真", { published: false }],
        ["ストーリー", { story: true }], ["無い写真", null],
    ])("%s は数えず、同じ 204", async (_, row) => {
        if (row) put(row);
        expect(await guest()).toEqual({ statusCode: 204 });
        expect(store.has("views#p1")).toBe(false);
    });

    it("検索の機械と、写真でない行の id は数えず、表も読まない", async () => {
        put();
        await guest("Mozilla/5.0 (compatible; Googlebot/2.1)");
        await guest("");
        await guest(IPHONE, "views#p1");
        expect(calls).toEqual([]);
    });
});

describe("人数を読む", () => {
    it("持ち主だけに返す。まだ0人なら 0。共有の置き場に載せない", async () => {
        put();
        const res = await views(OWNER);
        expect(res.statusCode).toBe(200);
        expect(JSON.parse(res.body!)).toEqual({ count: 0 });
        expect(res.headers?.["Cache-Control"]).toBe("private, no-store");
    });

    it("持ち主でない、無い写真、ストーリー、形の違う id は、どれも同じ 404", async () => {
        put();
        const other = await views(MIO);
        expect(other.statusCode).toBe(404);
        expect(await views(OWNER, "none")).toEqual(other);
        expect(await views(OWNER, "views#p1")).toEqual(other);
        put({ story: true });
        expect(await views(OWNER)).toEqual(other);
        put();
        expect((await views(undefined)).statusCode).toBe(401);
    });
});

describe("置き場（serverless.comments.yml）", () => {
    const yml = readFileSync(join(__dirname, "../../serverless.comments.yml"), "utf8").replace(/^\s*#.*$/gm, "");
    const role = yml.split(/\n {4}PhotoViewsRole:\n/)[1] ?? "";

    it("自分だけの役を持ち、書けるのは見た印と数の行だけ", () => {
        expect(yml.split(/\n {2}photoViews:\n/)[1]).toMatch(/^ {4}handler: src\/photoViews\.handler\n {4}role: PhotoViewsRole\n/);
        expect([...role.matchAll(/^\s*- ([a-z]+:[A-Za-z]+)$/gm)].map((m) => m[1])).toEqual([
            "logs:CreateLogStream", "logs:PutLogEvents", "dynamodb:GetItem", "dynamodb:PutItem", "dynamodb:UpdateItem", "dynamodb:DeleteItem",
        ]);
        const write = role.split(/- Effect: Allow/).find((st) => st.includes("dynamodb:PutItem"))!;
        expect(write).toMatch(/LeadingKeys:\n\s+- view#\*\n\s+- views#\*\n/);
        expect(write).not.toContain("usersTable");
    });
    it("ログインしていない人の口: 読むのは1行、足せるのは数の行だけ。流量は3つの段すべてで絞る", () => {
        const pub = readFileSync(join(__dirname, "../../serverless.spot-wants.yml"), "utf8").replace(/^\s*#.*$/gm, "");
        const own = pub.split(/\n {4}PhotoViewsPublicRole:\n/)[1].split(/\n {4}\w+:\n/)[0];
        expect([...own.matchAll(/^\s*- (dynamodb:[A-Za-z]+)$/gm)].map((m) => m[1])).toEqual(["dynamodb:GetItem", "dynamodb:UpdateItem"]);
        expect(own).toMatch(/LeadingKeys:\n\s+- views#\*\n/);
        const api = readFileSync(join(__dirname, "../../serverless.yml"), "utf8");
        expect(api.match(/"POST \/photos\/\{id\}\/view":\n\s+ThrottlingRateLimit: 2\n\s+ThrottlingBurstLimit: 10\n/g)).toHaveLength(3);
    });
});
