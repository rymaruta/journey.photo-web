import { describe, it, expect } from "vitest";
import { createRequire } from "node:module";
import { applyUpdate } from "../../api-user/src/__tests__/appleTestKit";
import * as profileRev from "../../api-user/src/profileRev";

const require = createRequire(import.meta.url);
const { parseTarget, describeRow, verifiedUpdate, BUMP_REV, BUMP_REV_VALUES } = require("../set-verified.js");

/**
 * 認証の印を運営が付ける道具の、書きにいく前の判定。
 * 通信する部分（DynamoDB）は試さない。
 */
describe("対象の指定", () => {
    it("@ユーザー名・ユーザー名・userId を見分ける", () => {
        expect(parseTarget("@rymaruta")).toEqual({ kind: "username", value: "rymaruta" });
        expect(parseTarget(" RyMaruta ")).toEqual({ kind: "username", value: "rymaruta" });
        expect(parseTarget("67d49a68-80f1-7083-b0e0-c767886ef868"))
            .toEqual({ kind: "userId", value: "67d49a68-80f1-7083-b0e0-c767886ef868" });
    });
    it("🔴 分からない形は null（書きにいかない）", () => {
        expect(parseTarget("")).toBeNull();
        expect(parseTarget(undefined)).toBeNull();
        expect(parseTarget("丸田竜平")).toBeNull();
        expect(parseTarget("username#rymaruta")).toBeNull();
        expect(parseTarget("ab")).toBeNull();
    });
});

describe("書いてよい行か", () => {
    it("生きている行だけ書く", () => {
        expect(describeRow({ userId: "u", displayName: "丸田 竜平" }).ok).toBe(true);
    });
    it("🔴 行が無い・退会済み（墓石）の行には書かない", () => {
        expect(describeRow(undefined).ok).toBe(false);
        expect(describeRow({ userId: "u", deletedAt: "2026-09-26T00:00:00Z" }).ok).toBe(false);
    });
});

// 札 journey.photo-ios#828: 印を付ける・外す更新も版（rev）を上げる。上げないと、同時のプロフィールの保存
// （読んだ版のまま行を置き直す `userProfile.ts`）が古い姿で上書きして、付けた印が黙って消える
describe("印の更新は版を上げる", () => {
    it("付ける・外すのどちらも rev を1つ上げる（rev の無い行は 0 から）", () => {
        const on = verifiedUpdate(true, "2026-12-04T00:00:00.000Z");
        expect(applyUpdate({ userId: "u", rev: 3 }, on.UpdateExpression, {}, on.ExpressionAttributeValues))
            .toMatchObject({ verified: true, updatedAt: "2026-12-04T00:00:00.000Z", rev: 4 });
        const off = verifiedUpdate(false, "2026-12-04T00:00:00.000Z");
        const row = applyUpdate({ userId: "u", verified: true }, off.UpdateExpression, {}, off.ExpressionAttributeValues);
        expect(row.verified).toBeUndefined();
        expect(row.rev).toBe(1);
    });

    it("写しは api-user/src/profileRev.ts と同じ（台本は TypeScript を読めない）", () => {
        expect(BUMP_REV).toBe(profileRev.BUMP_REV);
        expect(BUMP_REV_VALUES).toEqual(profileRev.BUMP_REV_VALUES);
    });
});
