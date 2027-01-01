import { beforeEach, describe, expect, it, vi } from "vitest";
import { createPrivateKey, generateKeyPairSync } from "node:crypto";
import { mapkitKeyDeps, resetMapkitCaches } from "../mapkitToken";
import { handler, PER_IP_PER_MINUTE, sealOf } from "../tripLink";

/** 旅の一冊のリンクの印。本人が自分の公開の旅の写真にだけ作れて、その組にだけ通る */
const send = vi.hoisted(() => vi.fn());
const table = vi.hoisted(() => ({ name: "photos-test" }));
vi.hoisted(() => { process.env.USERS_TABLE = "users-test"; });
vi.mock("../dynamodb", () => ({ ddb: { send }, get PHOTOS_TABLE() { return table.name; }, USER_INDEX: "x" }));

const newPem = () => generateKeyPairSync("ec", { namedCurve: "prime256v1" }).privateKey.export({ format: "pem", type: "pkcs8" }).toString();
const PEM = newPem();
const OWNER = "11111111-1111-4111-8111-111111111111";
const OTHER = "22222222-2222-4222-8222-222222222222";
const photo = (over: object = {}) => ({ id: "p1", src: "https://cdn/1.jpg", userId: OWNER, published: true, ...over });

let rows: Record<string, unknown>;
let pem: string;

type Res = { statusCode: number; headers: Record<string, string>; body: string };
async function call(routeKey: string, { me = "", body, q, ip = "198.51.100.7" }: { me?: string; body?: string; q?: Record<string, string>; ip?: string } = {}) {
    const res = await (handler as unknown as (e: unknown) => Promise<Res>)({
        routeKey, body, queryStringParameters: q,
        requestContext: { http: { sourceIp: ip }, ...(me ? { authorizer: { jwt: { claims: { sub: me } } } } : { authorizer: { jwt: { claims: {} } } }) },
    });
    return { status: res.statusCode, body: JSON.parse(res.body), raw: res };
}
const issue = (me: string, photoId: unknown) => call("POST /user/trip-link", { me, body: JSON.stringify({ photoId }) });
const open = (q: Record<string, string>, me = "") => call(me ? "GET /user/trip-link" : "GET /trip-link", { me, q });
const good = async () => ({ id: OWNER, p: "p1", t: (await issue(OWNER, "p1")).body.seal as string });

beforeEach(() => {
    resetMapkitCaches();
    process.env.MAPKIT_KEY_PARAM = "/k";
    process.env.MAPKIT_KEY_ID_PARAM = "/id";
    pem = PEM;
    table.name = "photos-test";
    mapkitKeyDeps.getParameters = async () => ({ "/k": pem, "/id": "ABC123DEFG" });
    rows = { p1: photo(), p2: photo({ id: "p2" }) };
    send.mockReset().mockImplementation(async (c: { input: { Key: { id?: string; userId?: string } } }) => ({ Item: rows[c.input.Key.id ?? `user:${c.input.Key.userId}`] }));
});

describe("印を作る（本人が送るとき）", () => {
    it("自分の公開の旅の写真に印を返し、その印で誰でも開ける。答えは控えさせない", async () => {
        const res = await issue(OWNER, "p1");
        expect(res.status).toBe(200);
        expect(res.body.seal).toMatch(/^[A-Za-z0-9_-]{43}$/);
        expect(res.raw.headers["Cache-Control"]).toBe("no-store");
        const q = { id: OWNER, p: "p1", t: res.body.seal };
        expect(await open(q)).toMatchObject({ status: 200, body: { ok: true } });
        expect((await open(q, OTHER)).status).toBe(200);
    });

    it.each([
        ["人の写真", { userId: OTHER }], ["下書き・非公開", { published: false }], ["フォロワーだけ", { audience: "followers" }],
        ["日常", { kind: "daily" }], ["ストーリー", { story: true }], ["画像の無い行", { src: undefined }],
    ])("%s には作らず、送った後にそうなったら開けない", async (_name, over) => {
        const q = await good();
        rows.p1 = photo(over);
        const [made, opened] = [await issue(OWNER, "p1"), await open(q)];
        expect([made.status, opened.status]).toEqual([404, 404]);
        expect(made.body).toEqual(opened.body);
    });

    it.each([["無い写真", "none"], ["写真でない行", "blocks#x"], ["空", ""], ["文字でない", { a: 1 }], ["長すぎる", "x".repeat(129)]])("%s は 404", async (_n, id) => {
        rows["blocks#x"] = photo();
        expect((await issue(OWNER, id)).status).toBe(404);
    });

    it("退会した人の残ったトークンでは作れない", async () => {
        rows[`user:${OWNER}`] = { userId: OWNER, deletedAt: "2026-12-31T00:00:00.000Z" };
        expect((await issue(OWNER, "p1")).status).toBe(410);
    });

    it("ログインが無ければ 401", async () => {
        expect((await issue("", "p1")).status).toBe(401);
        expect((await call("GET /user/trip-link", { q: await good() })).status).toBe(401);
    });
});

describe("印を確かめる（開くとき）", () => {
    it("印が違う・無い・ほかの写真や人の印は、無い写真と同じ答え。表は読まない", async () => {
        const q = await good();
        send.mockClear();
        const bad = [
            { ...q, t: "" }, { id: OWNER, p: "p1" }, { ...q, t: q.t.slice(0, -1) }, { ...q, t: "A".repeat(43) }, { ...q, t: `${q.t}A` },
            { ...q, p: "p2" }, { ...q, id: OTHER }, { ...q, t: "あ".repeat(43) }, {},
        ];
        const answers = [];
        for (const b of bad) answers.push((await open(b as Record<string, string>)).raw);
        expect(send).not.toHaveBeenCalled();
        delete rows.p1;
        const gone = (await open(q)).raw;
        expect(gone.statusCode).toBe(404);
        for (const a of answers) expect(a).toEqual(gone);
    });

    it("ログイン中は、どちらの向きのブロックでも同じ 404", async () => {
        const q = await good();
        for (const key of [`block#${OWNER}#${OTHER}`, `block#${OTHER}#${OWNER}`]) {
            rows[key] = { id: key };
            expect((await open(q, OTHER)).status, key).toBe(404);
            delete rows[key];
        }
        expect((await open(q, OTHER)).status).toBe(200);
    });

    it("読めなかったら 500（見られないとは言わない）", async () => {
        const q = await good();
        const log = vi.spyOn(console, "error").mockImplementation(() => {});
        send.mockRejectedValue(new Error("down"));
        expect((await open(q)).status).toBe(500);
        log.mockRestore();
    });

    it("同じ回線からの回数を越えたら 429（鍵も表も読まない）", async () => {
        for (let i = 0; i < PER_IP_PER_MINUTE; i++) expect((await open({})).status).toBe(404);
        send.mockClear();
        expect((await open({})).status).toBe(429);
        expect((await call("GET /trip-link", { ip: "203.0.113.9" })).status).toBe(404);
        expect(send).not.toHaveBeenCalled();
    });
});

describe("鍵", () => {
    it("鍵が無ければ、作るのも確かめるのも 503", async () => {
        const q = await good();
        resetMapkitCaches();
        pem = "";
        expect([(await issue(OWNER, "p1")).status, (await open(q)).status]).toEqual([503, 503]);
    });

    it("鍵か環境（表）が違えば別の印。鍵の書き方が違うだけなら同じ印", () => {
        const key = createPrivateKey(PEM);
        const seal = sealOf(key, OWNER, "p1");
        const sec1 = key.export({ format: "pem", type: "sec1" }).toString();
        expect(sealOf(createPrivateKey(sec1), OWNER, "p1")).toBe(seal);
        expect(sealOf(createPrivateKey(newPem()), OWNER, "p1")).not.toBe(seal);
        table.name = "other-table";
        expect(sealOf(key, OWNER, "p1")).not.toBe(seal);
    });

    it("人と写真の区切りをずらしても同じ印にならない", () => {
        const key = createPrivateKey(PEM);
        expect(sealOf(key, "ab", "c")).not.toBe(sealOf(key, "a", "bc"));
    });
});
