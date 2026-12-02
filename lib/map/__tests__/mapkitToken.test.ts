import { describe, it, expect, beforeEach } from "vitest";
import { mapkitTokenDeps, requestMapkitToken, resetMapkitToken, tokenForMapkit } from "../mapkitToken";

/** Apple の地図のトークンを取りに行く（`GET /mapkit/token`）。取れなければ予備の地図（null） */
const NOW = 1_800_000_000_000;
let calls: string[] = [];
const respond = (status: number, body: unknown) => {
    mapkitTokenDeps.fetch = async (path) => { calls.push(path); return new Response(JSON.stringify(body), { status }); };
};

beforeEach(() => {
    calls = [];
    resetMapkitToken();
    mapkitTokenDeps.now = () => NOW;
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
