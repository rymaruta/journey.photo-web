import { describe, it, expect } from "vitest";
import { getUserId, isAdmin, parseGroupsClaim, jsonError, JSON_HEADERS, json, NO_STORE, readJsonBody, BAD_REQUEST_MESSAGE, parseJsonObject, decodeBody } from "../http";

// api/src/auth.ts にあった写しは、2026-12-10 にこちらを読む形に替えた（1つにした）。
// あちらの試験（api/src/__tests__/auth.test.ts）も、同じ関数を通して同じ入力を当てている。
//
// parseGroupsClaim が要るのは、API Gateway (HTTP API) の JWT オーソライザーが
// 配列クレームを "[admin user]"（引用符なし・スペース区切り）という
// JSON として不正な文字列に変換して渡すため。JSON.parse だけでは読めない。

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const ev = (claims: Record<string, unknown>): any => ({
    requestContext: { authorizer: { jwt: { claims } } },
});

describe("parseGroupsClaim", () => {
    it("API Gateway HTTP API 形式 '[admin user]' を解釈できる", () => {
        expect(parseGroupsClaim("[admin user]")).toEqual(["admin", "user"]);
    });

    it("単一グループの '[admin]' を解釈できる", () => {
        expect(parseGroupsClaim("[admin]")).toEqual(["admin"]);
    });

    it("ブラケット内カンマ区切り '[admin,user]' も解釈できる", () => {
        expect(parseGroupsClaim("[admin,user]")).toEqual(["admin", "user"]);
    });

    it('正しい JSON 文字列 \'["admin","user"]\' も解釈できる', () => {
        expect(parseGroupsClaim('["admin","user"]')).toEqual(["admin", "user"]);
    });

    it("実際の配列はそのまま返す", () => {
        expect(parseGroupsClaim(["admin", "user"])).toEqual(["admin", "user"]);
    });

    it("カンマ区切り文字列を解釈できる", () => {
        expect(parseGroupsClaim("admin,user")).toEqual(["admin", "user"]);
    });

    it("未定義・null・空文字は空配列", () => {
        expect(parseGroupsClaim(undefined)).toEqual([]);
        expect(parseGroupsClaim(null)).toEqual([]);
        expect(parseGroupsClaim("")).toEqual([]);
    });
});

describe("isAdmin", () => {
    it("admin を含むときだけ true", () => {
        expect(isAdmin(ev({ "cognito:groups": "[admin user]" }))).toBe(true);
        expect(isAdmin(ev({ "cognito:groups": "[user]" }))).toBe(false);
        expect(isAdmin(ev({}))).toBe(false);
    });

    // 管理者の判定は api と api-user で1つ（`api/src/auth.ts` もこれを読む）。
    // **大文字小文字を区別し、前後の空白は削ってから比べる**（2026-12-10、表で固定）
    it.each([
        ["Admin"], ["ADMIN"], [["Admin"]], ["[Admin]"], ["administrator"], ["admin-x"], ["x,admin2"],
    ])("%j は管理者と見ない", (groups) => {
        expect(isAdmin(ev({ "cognito:groups": groups }))).toBe(false);
    });

    it.each([
        [" admin "], ["user, admin"], ["admin"], [["user", "admin"]], ['["admin"]'], ["[user admin]"], [" [user admin] "],
    ])("%j は管理者と見る", (groups) => {
        expect(isAdmin(ev({ "cognito:groups": groups }))).toBe(true);
    });

    it("紛らわしい名前を admin と誤認しない", () => {
        expect(isAdmin(ev({ "cognito:groups": "[administrator]" }))).toBe(false);
        expect(isAdmin(ev({ "cognito:groups": "[not-admin]" }))).toBe(false);
    });
});

describe("getUserId", () => {
    it("sub を返す", () => {
        expect(getUserId(ev({ sub: "u1" }))).toBe("u1");
    });

    it("sub が無ければ空文字（呼び出し側が弾けるように）", () => {
        // 各ハンドラはこれを見て 401 を返す。undefined や "undefined" を
        // 返すと、そのままキーの一部になって全員が同じ場所を共有する。
        expect(getUserId(ev({}))).toBe("");
    });
});

describe("jsonError", () => {
    it("状態コードと日本語の理由を JSON で返す", () => {
        const res = jsonError(404, "写真が見つかりません");
        expect(res.statusCode).toBe(404);
        expect(res.headers).toEqual(JSON_HEADERS);
        expect(JSON.parse(res.body)).toEqual({ error: "写真が見つかりません" });
    });
});

describe("json", () => {
    it("手で書いていた形と1文字も違わない（ヘッダーなし）", () => {
        const payload = { ok: true, items: [1, "二"], nested: { a: null } };
        expect(json(200, payload)).toStrictEqual({
            statusCode: 200,
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(payload),
        });
    });

    it("足すヘッダーは Content-Type のあとに並ぶ（手書きの `{ ...JSON_HEADERS, ... }` と同じ順）", () => {
        const res = json(200, { photoIds: [] }, NO_STORE);
        expect(res.headers).toStrictEqual({ ...JSON_HEADERS, "Cache-Control": "private, no-store" });
        expect(Object.keys(res.headers)).toEqual(["Content-Type", "Cache-Control"]);
        expect(res.body).toBe('{"photoIds":[]}');
    });

    it("CORS のヘッダーは足さない（API Gateway が付ける）", () => {
        const res = json(404, { error: "x" }, { "Cache-Control": "public, s-maxage=30" });
        expect(Object.keys(res.headers).some((k) => k.toLowerCase().startsWith("access-control-"))).toBe(false);
        expect(Object.keys(jsonError(400, "x").headers).some((k) => k.toLowerCase().startsWith("access-control-"))).toBe(false);
    });

    it("足すヘッダーで JSON_HEADERS を書き換えない", () => {
        json(200, {}, NO_STORE);
        expect(JSON_HEADERS).toStrictEqual({ "Content-Type": "application/json" });
    });
});

describe("readJsonBody", () => {
    it("JSON の本文を読む", () => {
        const r = readJsonBody<{ token?: unknown }>({ body: '{"token":"abc"}' });
        expect(r).toStrictEqual({ ok: true, body: { token: "abc" } });
    });

    it("本文が無い（undefined・null）ときは {} として読む", () => {
        expect(readJsonBody({})).toStrictEqual({ ok: true, body: {} });
        expect(readJsonBody({ body: null })).toStrictEqual({ ok: true, body: {} });
    });

    it.each(["", "{", "not json", '{"a":1,}', "{'a':1}"])("壊れた本文 %j は 400「不正なリクエスト」", (raw) => {
        const r = readJsonBody({ body: raw });
        expect(r.ok).toBe(false);
        if (r.ok) return;
        // 手で書いていた `jsonError(400, "不正なリクエスト")` と同じ応答
        expect(r.response).toStrictEqual(jsonError(400, BAD_REQUEST_MESSAGE));
        expect(r.response).toStrictEqual({
            statusCode: 400,
            headers: { "Content-Type": "application/json" },
            body: '{"error":"不正なリクエスト"}',
        });
    });

    it("中身の形は確かめない（JSON として読めれば通す。欄ごとの確かめは呼ぶ側）", () => {
        expect(readJsonBody({ body: "[1,2]" })).toStrictEqual({ ok: true, body: [1, 2] });
        expect(readJsonBody({ body: "null" })).toStrictEqual({ ok: true, body: null });
    });
});

describe("parseJsonObject", () => {
    it("オブジェクトの本文を読む。本文が無ければ {}", () => {
        expect(parseJsonObject('{"a":1}')).toStrictEqual({ a: 1 });
        expect(parseJsonObject(undefined)).toStrictEqual({});
        expect(parseJsonObject(null)).toStrictEqual({});
    });

    it.each(["", "{", "not json", "null", "[1,2]", "3", '"s"', "true"])("読めない、またはオブジェクトでない %j は null", (raw) => {
        expect(parseJsonObject(raw)).toBeNull();
    });
});

describe("decodeBody", () => {
    it("base64 のときだけ戻す", () => {
        const raw = '{"a":"日本"}';
        expect(decodeBody({ body: Buffer.from(raw, "utf8").toString("base64"), isBase64Encoded: true })).toBe(raw);
        expect(decodeBody({ body: raw })).toBe(raw);
        expect(decodeBody({ body: raw, isBase64Encoded: false })).toBe(raw);
    });

    it("本文が無い・空ならそのまま返す（読み方は呼ぶ側が決める）", () => {
        expect(decodeBody({})).toBeUndefined();
        expect(decodeBody({ body: null, isBase64Encoded: true })).toBeNull();
        expect(decodeBody({ body: "", isBase64Encoded: true })).toBe("");
    });
});
