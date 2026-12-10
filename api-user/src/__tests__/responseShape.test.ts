import { describe, it, expect } from "vitest";
import { expectShape, shaped, JSON_ONLY, PROFILE_RULES } from "./fixtures/responseShape";

// 見張りの道具（`fixtures/responseShape.ts`）そのものを守る（2026-12-10）。
// 崩れて何でも通すようになると、包んだ試験が全部「見ているつもり」になる

const res = (statusCode: number, body: unknown, headers: Record<string, string> = JSON_ONLY) =>
    ({ statusCode, headers, body: JSON.stringify(body) });
const NO_STORE = { ...JSON_ONLY, "Cache-Control": "private, no-store" };
const RULES = { ok: NO_STORE, allowed: { content_rejected: ["matched"], "": ["pinnedPhotoIds"] } };

describe("expectShape: 良い形は通す", () => {
    it.each([
        ["成功（決めたヘッダー）", res(200, { ok: true }, NO_STORE)],
        ["201 も成功", res(201, { success: true }, NO_STORE)],
        ["失敗は { error } だけ", res(404, { error: "見つかりません" })],
        ["500 も同じ", res(500, { error: "失敗しました" })],
        ["決めた code と欄", res(400, { matched: ["x"], error: "だめ", code: "content_rejected" })],
        ["code なしで決めた欄", res(409, { error: "3枚まで", pinnedPhotoIds: ["a"] })],
    ])("%s", (_label, r) => {
        expect(expectShape(r, RULES)).toBe(r);
    });

    it("statusCode の無い値は見ない（そのまま返す）", () => {
        expect(expectShape(undefined)).toBeUndefined();
        expect(expectShape(null)).toBeNull();
    });

    it("規則が無ければ、成功のヘッダーは Content-Type だけ", () => {
        const r = res(200, {});
        expect(expectShape(r)).toBe(r);
    });
});

describe("expectShape: 悪い形は落とす", () => {
    it.each([
        ["成功のヘッダーが違う（Cache-Control が無い）", res(200, { ok: true })],
        ["成功のヘッダーが違う（余分）", res(200, { ok: true }, { ...NO_STORE, "X-Extra": "1" })],
        ["失敗のヘッダーが違う", res(404, { error: "x" }, NO_STORE)],
        ["error の無い 4xx", res(400, { message: "x" })],
        ["error が文字でない", res(400, { error: 1 })],
        ["知らない code", res(400, { error: "x", code: "unknown" })],
        ["決めた code に欄が足りない", res(400, { error: "x", code: "content_rejected" })],
        ["決めた code に余分な欄", res(400, { error: "x", code: "content_rejected", matched: [], more: 1 })],
        ["code なしの余分な欄", res(404, { error: "x", extra: 1 })],
        ["code が空の文字でも、欄が合わなければ落とす", res(409, { error: "x", code: "" })],
        ["本文が JSON でない", { statusCode: 500, headers: JSON_ONLY, body: "oops" }],
    ])("%s", (_label, r) => {
        expect(() => expectShape(r, RULES)).toThrow();
    });

    it("規則が無ければ、code を持つ失敗はすべて落とす", () => {
        expect(() => expectShape(res(400, { error: "x", code: "content_rejected", matched: [] }))).toThrow();
    });
});

describe("shaped", () => {
    it("口を包み、返った応答を照らして、そのまま返す", async () => {
        const good = res(404, { error: "x" });
        const h = shaped(async (a: number) => (a === 1 ? good : res(400, { error: "x", code: "nope" })), PROFILE_RULES);
        await expect(h(1)).resolves.toBe(good);
        await expect(h(2)).rejects.toThrow();
    });
});
