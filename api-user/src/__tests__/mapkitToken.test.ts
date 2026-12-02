import { describe, it, expect, vi, beforeEach } from "vitest";
import { generateKeyPairSync, createPublicKey, verify } from "node:crypto";
import {
    getMapkitToken, issueMapkitToken, mapkitConfigFromEnv, mapkitJwt, mapkitKeyDeps, mapkitDayKey,
    resetMapkitCaches, takeIpSlot, APPLE_FREE_MAP_VIEWS_PER_DAY, MAX_DAILY_CAP, MAPKIT_KEEP_DAYS, type MapkitConfig,
} from "../mapkitToken";

const mockSend = vi.hoisted(() => vi.fn());
vi.mock("../dynamodb", () => ({ ddb: { send: mockSend }, PHOTOS_TABLE: "photos-test" }));

const { privateKey } = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
const PEM = privateKey.export({ format: "pem", type: "pkcs8" }).toString();
const PUB = createPublicKey(privateKey);

const ORIGIN = "https://journey-photo.com";
const cfg = (over: Partial<MapkitConfig> = {}): MapkitConfig => ({
    teamId: "5428GX5UM8", keyParam: "/k", keyIdParam: "/id", origins: [ORIGIN, "https://www.journey-photo.com"],
    dailyCap: 10_000, ttlSec: 1800, perIpPerMinute: 30, ...over,
});
/** 2026-12-02 12:00 JST */
const NOW = Date.UTC(2026, 11, 2, 3, 0, 0);

const ssm = vi.hoisted(() => ({ values: {} as Record<string, string | undefined>, calls: 0, fail: false }));
const ccf = () => Object.assign(new Error("cond"), { name: "ConditionalCheckFailedException" });
const inputs = () => mockSend.mock.calls.map((c) => (c[0] as { input: Record<string, any> }).input); // eslint-disable-line @typescript-eslint/no-explicit-any
const decode = (part: string) => JSON.parse(Buffer.from(part, "base64url").toString("utf8"));

beforeEach(() => {
    resetMapkitCaches();
    ssm.values = { "/k": PEM, "/id": "ABC123DEFG" };
    ssm.calls = 0;
    ssm.fail = false;
    mapkitKeyDeps.getParameters = async (names) => {
        ssm.calls++;
        if (ssm.fail) throw Object.assign(new Error("x"), { name: "AccessDeniedException" });
        return Object.fromEntries(names.map((n) => [n, ssm.values[n]]));
    };
    mockSend.mockReset().mockResolvedValue({ Attributes: { n: 5 } });
});

describe("トークンの形（JWT・ES256）", () => {
    it("頭は ES256・鍵の ID・JWT、中身はチームの ID・期限 30 分・origin・mapkit_js", () => {
        const { token, expiresAt } = mapkitJwt({ keyId: "ABC123DEFG", teamId: "5428GX5UM8", key: PEM, origin: ORIGIN, nowMs: NOW, ttlSec: 1800 });
        const [h, p, s] = token.split(".");
        expect(decode(h)).toEqual({ alg: "ES256", kid: "ABC123DEFG", typ: "JWT" });
        const body = decode(p);
        expect(body).toEqual({ iss: "5428GX5UM8", iat: NOW / 1000, exp: NOW / 1000 + 1800, origin: ORIGIN, scope: "mapkit_js" });
        expect(expiresAt).toBe((NOW / 1000 + 1800) * 1000);
        // R||S の生の形（64 バイト）で、公開鍵で確かめられる
        const sig = Buffer.from(s, "base64url");
        expect(sig.length).toBe(64);
        expect(verify("sha256", Buffer.from(`${h}.${p}`), { key: PUB, dsaEncoding: "ieee-p1363" }, sig)).toBe(true);
    });

    it("口が返すトークンの origin は、呼んだ頁の origin（許した値だけ）", async () => {
        const r = await issueMapkitToken({ origin: "https://www.journey-photo.com", ip: "198.51.100.1" }, cfg(), NOW);
        expect(r.mapkit).toBe(true);
        if (!r.mapkit) return;
        expect(decode(r.token.split(".")[1]).origin).toBe("https://www.journey-photo.com");
    });
});

describe("origin で限る", () => {
    it("許していない origin には出さない（数えない・鍵も読まない）", async () => {
        for (const origin of [undefined, "", "https://evil.example", "https://journey-photo.com.evil.example", "http://journey-photo.com"]) {
            const r = await issueMapkitToken({ origin, ip: "198.51.100.1" }, cfg(), NOW);
            expect(r).toEqual({ mapkit: false, reason: "origin" });
        }
        expect(mockSend).not.toHaveBeenCalled();
        expect(ssm.calls).toBe(0);
    });

    it("設定の origin は https の形だけを読む", () => {
        const c = mapkitConfigFromEnv({ MAPKIT_ALLOWED_ORIGINS: "https://journey-photo.com, *.evil.com ,http://x.com,https://d15fn3rcaiymu9.cloudfront.net" });
        expect(c.origins).toEqual(["https://journey-photo.com", "https://d15fn3rcaiymu9.cloudfront.net"]);
    });
});

describe("1日の上限（課金されない守り）", () => {
    it("1回につき、その日（日本時間）の行を1つ進める。上限は条件つきの1回の書き込み", async () => {
        const r = await issueMapkitToken({ origin: ORIGIN, ip: "198.51.100.1" }, cfg(), NOW);
        expect(r.mapkit).toBe(true);
        const [u] = inputs();
        expect(u.Key).toEqual({ id: mapkitDayKey("2026-12-02") });
        expect(u.UpdateExpression).toContain("ADD #n :one");
        expect(u.ConditionExpression).toBe("attribute_not_exists(#n) OR #n < :cap");
        expect(u.ExpressionAttributeValues[":cap"]).toBe(10_000);
    });

    it("日本時間の 0 時で日が替わる（UTC の 15 時）", async () => {
        await issueMapkitToken({ origin: ORIGIN }, cfg(), Date.UTC(2026, 11, 2, 15, 0, 0));
        expect(inputs()[0].Key).toEqual({ id: "mapkit#2026-12-03" });
    });

    it("上限に届いたら出さず、予備の地図の印を返す", async () => {
        mockSend.mockRejectedValueOnce(ccf());
        const r = await issueMapkitToken({ origin: ORIGIN, ip: "198.51.100.1" }, cfg(), NOW);
        expect(r).toEqual({ mapkit: false, reason: "daily_limit" });
    });

    it("上限の数は設定（環境変数）から読む。読めなければ出さない側に倒す", async () => {
        expect(mapkitConfigFromEnv({ MAPKIT_DAILY_TOKEN_CAP: "10000" }).dailyCap).toBe(10_000);
        expect(mapkitConfigFromEnv({}).dailyCap).toBe(0);
        expect(mapkitConfigFromEnv({ MAPKIT_DAILY_TOKEN_CAP: "abc" }).dailyCap).toBe(0);
        const r = await issueMapkitToken({ origin: ORIGIN }, cfg({ dailyCap: 0 }), NOW);
        expect(r).toEqual({ mapkit: false, reason: "daily_limit" });
        expect(mockSend).not.toHaveBeenCalled();
    });

    // 日本時間の日で数えるので、Apple の1日に2日がまたがると上限の2倍まで出しうる（確かめ役の指摘 A）
    it("設定を間違えても、2倍して無料の範囲（250,000）に収まる 125,000 で止める", () => {
        expect(mapkitConfigFromEnv({ MAPKIT_DAILY_TOKEN_CAP: "9999999" }).dailyCap).toBe(125_000);
        expect(mapkitConfigFromEnv({ MAPKIT_DAILY_TOKEN_CAP: "200000" }).dailyCap).toBe(125_000);
        expect(MAX_DAILY_CAP * 2).toBeLessThanOrEqual(APPLE_FREE_MAP_VIEWS_PER_DAY);
        expect(APPLE_FREE_MAP_VIEWS_PER_DAY).toBe(250_000);
    });

    it("上限に届いたら、その日のうちは表を読み書きしない（日が替われば数え直す）", async () => {
        mockSend.mockRejectedValueOnce(ccf());
        expect(await issueMapkitToken({ origin: ORIGIN }, cfg(), NOW)).toEqual({ mapkit: false, reason: "daily_limit" });
        expect(mockSend).toHaveBeenCalledTimes(1);
        for (let i = 0; i < 5; i++) {
            expect(await issueMapkitToken({ origin: ORIGIN }, cfg(), NOW + i * 60_000)).toEqual({ mapkit: false, reason: "daily_limit" });
        }
        expect(mockSend, "届いたあとも表を叩いている").toHaveBeenCalledTimes(1);
        const tomorrow = NOW + 86400_000;
        expect((await issueMapkitToken({ origin: ORIGIN }, cfg(), tomorrow)).mapkit).toBe(true);
        expect(inputs()[1].Key).toEqual({ id: "mapkit#2026-12-03" });
    });

    it("上限の 2倍（日の区切りがずれたときの最大）でも無料の範囲の 1 割に満たない（今の 10,000）", async () => {
        const { readFileSync } = await import("node:fs");
        const yml = readFileSync(new URL("../../serverless.mapkit.yml", import.meta.url), "utf8");
        const cap = Number(/mapkitDailyTokenCap: '(\d+)'/.exec(yml)?.[1]);
        expect(cap * 2).toBeLessThan(APPLE_FREE_MAP_VIEWS_PER_DAY / 10);
    });

    it("serverless.mapkit.yml の上限は 10,000（無料の 4%・2026-12-02 owner）", async () => {
        const { readFileSync } = await import("node:fs");
        const yml = readFileSync(new URL("../../serverless.mapkit.yml", import.meta.url), "utf8");
        expect(/mapkitDailyTokenCap: '(\d+)'/.exec(yml)?.[1]).toBe("10000");
        expect(/mapkitTokenTtlSec: '(\d+)'/.exec(yml)?.[1]).toBe("1800");
        expect(yml).toContain("MAPKIT_DAILY_TOKEN_CAP: ${param:mapkitDailyTokenCap}");
    });
});

describe("数える行の期限（TTL）", () => {
    it("行に ttl（数日後の秒）を付ける。初めて作ったときだけ入れる", async () => {
        await issueMapkitToken({ origin: ORIGIN }, cfg(), NOW);
        const u = inputs()[0];
        expect(u.UpdateExpression).toContain("SET #ttl = if_not_exists(#ttl, :ttl)");
        expect(u.ExpressionAttributeNames["#ttl"]).toBe("ttl");
        const ttl = u.ExpressionAttributeValues[":ttl"];
        expect(ttl).toBe(Math.floor((NOW + (MAPKIT_KEEP_DAYS + 1) * 86400_000) / 1000));
        expect(ttl - NOW / 1000).toBeLessThan(7 * 86400);
    });

    it("その日の最初の1回で、3 日前の行を消す（photos 表の TTL が無効の間の代わり）", async () => {
        mockSend.mockResolvedValueOnce({ Attributes: { n: 1 } }).mockResolvedValueOnce({});
        await issueMapkitToken({ origin: ORIGIN }, cfg(), NOW);
        expect(inputs()[1].Key).toEqual({ id: "mapkit#2026-11-29" });
    });

    it("2回目からは消さない。消せなくてもトークンは出す", async () => {
        await issueMapkitToken({ origin: ORIGIN }, cfg(), NOW);
        expect(inputs()).toHaveLength(1);
        mockSend.mockReset().mockResolvedValueOnce({ Attributes: { n: 1 } }).mockRejectedValueOnce(new Error("x"));
        const r = await issueMapkitToken({ origin: ORIGIN }, cfg(), NOW);
        expect(r.mapkit).toBe(true);
    });

    it("写真の行と見分けがつく（索引と一覧に載る欄を持たない）", async () => {
        await issueMapkitToken({ origin: ORIGIN }, cfg(), NOW);
        const u = JSON.stringify(inputs()[0]);
        for (const k of ["userId", "createdAt", "src", "publicFeed", "storyFeed", "expiresAt"]) expect(u).not.toContain(`"${k}"`);
    });
});

describe("鍵が無いときは予備の地図", () => {
    it("SSM に鍵が無ければ、数えずに予備の地図の印を返す", async () => {
        ssm.values = {};
        const r = await issueMapkitToken({ origin: ORIGIN }, cfg(), NOW);
        expect(r).toEqual({ mapkit: false, reason: "not_configured" });
        expect(mockSend).not.toHaveBeenCalled();
    });

    it("鍵の ID の形が違えば使わない", async () => {
        ssm.values["/id"] = "short";
        expect(await issueMapkitToken({ origin: ORIGIN }, cfg(), NOW)).toEqual({ mapkit: false, reason: "not_configured" });
    });

    it("SSM が読めなくても落ちず、名前だけ残す（鍵の中身はログに出さない）", async () => {
        ssm.fail = true;
        const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
        expect(await issueMapkitToken({ origin: ORIGIN }, cfg(), NOW)).toEqual({ mapkit: false, reason: "not_configured" });
        expect(warn.mock.calls.flat().join(" ")).not.toContain("PRIVATE KEY");
        warn.mockRestore();
    });

    it("鍵は関数の中で使い回す（5 分）。読めなかった回は 1 分で読み直す", async () => {
        await issueMapkitToken({ origin: ORIGIN }, cfg(), NOW);
        await issueMapkitToken({ origin: ORIGIN }, cfg(), NOW + 4 * 60_000);
        expect(ssm.calls).toBe(1);
        await issueMapkitToken({ origin: ORIGIN }, cfg(), NOW + 6 * 60_000);
        expect(ssm.calls).toBe(2);
        resetMapkitCaches();
        ssm.values = {};
        await issueMapkitToken({ origin: ORIGIN }, cfg(), NOW);
        ssm.values = { "/k": PEM, "/id": "ABC123DEFG" };
        expect((await issueMapkitToken({ origin: ORIGIN }, cfg(), NOW + 30_000)).mapkit).toBe(false);
        expect((await issueMapkitToken({ origin: ORIGIN }, cfg(), NOW + 61_000)).mapkit).toBe(true);
    });

    it("SSM の名前が設定に無ければ読まない", async () => {
        expect(await issueMapkitToken({ origin: ORIGIN }, cfg({ keyParam: "" }), NOW)).toEqual({ mapkit: false, reason: "not_configured" });
        expect(ssm.calls).toBe(0);
    });
});

describe("同じ回線からの数", () => {
    it("1 分に決めた数を越えたら、その回は予備の地図", async () => {
        const c = cfg({ perIpPerMinute: 3 });
        for (let i = 0; i < 3; i++) expect((await issueMapkitToken({ origin: ORIGIN, ip: "203.0.113.9" }, c, NOW)).mapkit).toBe(true);
        expect(await issueMapkitToken({ origin: ORIGIN, ip: "203.0.113.9" }, c, NOW)).toEqual({ mapkit: false, reason: "busy" });
        // 別の回線は取れる。1 分たてば取れる
        expect((await issueMapkitToken({ origin: ORIGIN, ip: "203.0.113.10" }, c, NOW)).mapkit).toBe(true);
        expect((await issueMapkitToken({ origin: ORIGIN, ip: "203.0.113.9" }, c, NOW + 60_000)).mapkit).toBe(true);
    });

    it("IPv6 は /64 で数える（アドレスを替えても越えられない）", () => {
        expect(takeIpSlot("2001:db8:1:2::1", 1, NOW)).toBe(true);
        expect(takeIpSlot("2001:db8:1:2::ffff", 1, NOW)).toBe(false);
    });
});

describe("口", () => {
    const event = (origin?: string) => ({ headers: origin ? { origin } : {}, requestContext: { http: { sourceIp: "198.51.100.1" } } });
    const env = { MAPKIT_TEAM_ID: "5428GX5UM8", MAPKIT_KEY_PARAM: "/k", MAPKIT_KEY_ID_PARAM: "/id", MAPKIT_ALLOWED_ORIGINS: ORIGIN,
        MAPKIT_DAILY_TOKEN_CAP: "10000", MAPKIT_TOKEN_TTL_SEC: "1800", MAPKIT_PER_IP_PER_MINUTE: "30" };

    it("200 と no-store で返す（間の置き場に残さない）", async () => {
        vi.stubEnv("MAPKIT_TEAM_ID", env.MAPKIT_TEAM_ID);
        for (const [k, v] of Object.entries(env)) vi.stubEnv(k, v);
        const r = await (getMapkitToken as any)(event(ORIGIN)); // eslint-disable-line @typescript-eslint/no-explicit-any
        expect(r.statusCode).toBe(200);
        expect(r.headers["Cache-Control"]).toBe("no-store");
        expect(JSON.parse(r.body).mapkit).toBe(true);
        vi.unstubAllEnvs();
    });

    it("表が落ちても 500 にせず予備の地図の印。トークンも鍵もログに出さない", async () => {
        for (const [k, v] of Object.entries(env)) vi.stubEnv(k, v);
        mockSend.mockRejectedValueOnce(Object.assign(new Error("boom"), { name: "InternalServerError" }));
        const err = vi.spyOn(console, "error").mockImplementation(() => {});
        const r = await (getMapkitToken as any)(event(ORIGIN)); // eslint-disable-line @typescript-eslint/no-explicit-any
        expect(JSON.parse(r.body)).toEqual({ mapkit: false, reason: "error" });
        expect(err.mock.calls.flat().join(" ")).toBe("mapkit: トークンを出せませんでした: InternalServerError");
        err.mockRestore();
        vi.unstubAllEnvs();
    });
});
