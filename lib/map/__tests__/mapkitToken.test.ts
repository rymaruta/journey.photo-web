import { describe, it, expect, beforeEach } from "vitest";
import { MAPKIT_FALLBACK_DAY_KEY, mapkitTokenDeps, requestMapkitToken, resetMapkitToken, tokenForMapkit } from "../mapkitToken";

/** Apple の地図のトークンを取りに行く（`GET /mapkit/token`）。取れなければ予備の地図（null） */
const NOW = 1_800_000_000_000;
let calls: string[] = [];
const respond = (status: number, body: unknown) => {
    mapkitTokenDeps.fetch = async (path) => { calls.push(path); return new Response(JSON.stringify(body), { status }); };
};

const mem = new Map<string, string>();
beforeEach(() => {
    calls = [];
    resetMapkitToken();
    mapkitTokenDeps.now = () => NOW;
    mem.clear();
    mapkitTokenDeps.storage = () => ({ getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => { mem.set(k, v); } }) as Storage;
});

describe("トークンを取りに行く", () => {
    it("出たらトークンを返す（1回＝サーバーの1日の数の1つ）", async () => {
        respond(200, { mapkit: true, token: "a.b.c", expiresAt: NOW + 1800_000 });
        expect(await requestMapkitToken()).toEqual({ token: "a.b.c", expiresAt: NOW + 1800_000 });
        expect(calls).toEqual(["/mapkit/token"]);
    });

    it("「予備の地図」の印・口が無い・失敗・時間切れ・期限切れは null（予備の地図で描く）", async () => {
        respond(200, { mapkit: false, reason: "daily_limit" });
        expect(await requestMapkitToken()).toBeNull();
        respond(404, { message: "Not Found" });
        expect(await requestMapkitToken()).toBeNull();
        respond(429, { message: "Too Many Requests" });
        expect(await requestMapkitToken()).toBeNull();
        mapkitTokenDeps.fetch = async () => { throw new Error("timeout"); };
        expect(await requestMapkitToken()).toBeNull();
        respond(200, { mapkit: true, token: "a.b.c", expiresAt: NOW + 10_000 });
        expect(await requestMapkitToken()).toBeNull();
        respond(200, { mapkit: true, token: 1, expiresAt: NOW + 1800_000 });
        expect(await requestMapkitToken()).toBeNull();
    });
});

describe("MapKit JS に渡す（期限まで使い回す）", () => {
    it("期限の内なら取りに行かない。切れたら取り直す（数が増える側に倒れる）", async () => {
        respond(200, { mapkit: true, token: "t1", expiresAt: NOW + 1800_000 });
        await requestMapkitToken();
        expect(await tokenForMapkit()).toBe("t1");
        expect(calls).toHaveLength(1);
        mapkitTokenDeps.now = () => NOW + 1800_000;
        respond(200, { mapkit: true, token: "t2", expiresAt: NOW + 3600_000 });
        expect(await tokenForMapkit()).toBe("t2");
        expect(calls).toHaveLength(2);
    });

    it("取り直せなければ null（地図は予備に替わる）", async () => {
        respond(200, { mapkit: false, reason: "daily_limit" });
        expect(await tokenForMapkit()).toBeNull();
    });
});

describe("上限に届いた日は取りに行かない（その日・日本時間のうち）", () => {
    it("「今日はもう上限」を受けたら日付を控え、その日のうちは口を呼ばずに予備の地図", async () => {
        respond(200, { mapkit: false, reason: "daily_limit" });
        expect(await requestMapkitToken()).toBeNull();
        expect(mem.get(MAPKIT_FALLBACK_DAY_KEY)).toBe(new Date(NOW + 9 * 3600_000).toISOString().slice(0, 10));
        respond(200, { mapkit: true, token: "t", expiresAt: NOW + 1800_000 });
        expect(await requestMapkitToken()).toBeNull();
        expect(calls).toHaveLength(1);
        // 日本時間の翌日になれば取りに行く
        mapkitTokenDeps.now = () => NOW + 86400_000;
        respond(200, { mapkit: true, token: "t", expiresAt: NOW + 86400_000 + 1800_000 });
        expect((await requestMapkitToken())?.token).toBe("t");
    });

    it("鍵がまだ無い・混んでいる・失敗は控えない（鍵を置いたらすぐ Apple の地図に替わる）", async () => {
        for (const body of [{ mapkit: false, reason: "not_configured" }, { mapkit: false, reason: "busy" }]) {
            respond(200, body);
            await requestMapkitToken();
        }
        respond(429, {});
        await requestMapkitToken();
        expect(mem.size).toBe(0);
    });

    it("控えが読めない・書けない環境でも落ちない（毎回取りに行くだけ）", async () => {
        mapkitTokenDeps.storage = () => ({ getItem: () => { throw new Error("denied"); }, setItem: () => { throw new Error("denied"); } }) as unknown as Storage;
        respond(200, { mapkit: false, reason: "daily_limit" });
        expect(await requestMapkitToken()).toBeNull();
        respond(200, { mapkit: true, token: "t", expiresAt: NOW + 1800_000 });
        expect((await requestMapkitToken())?.token).toBe("t");
    });
});
