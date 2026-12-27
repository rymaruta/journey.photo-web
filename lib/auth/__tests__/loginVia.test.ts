import { describe, it, expect } from "vitest";
import { LOGIN_VIAS, parseLoginVia, loginReason, LOGIN_REASON_GENERIC_JA, SIGNUP_BENEFIT_JA } from "../loginVia";
import { loginWithNext } from "../../routes";

// 2026-11-09: ログイン画面の「理由と得られるもの」。`via` は URL から来る＝許可リストだけを画面の文に変える
describe("loginVia（許可リスト）", () => {
    it("許可した値だけ通す", () => {
        for (const v of LOGIN_VIAS) expect(parseLoginVia(v)).toBe(v);
        for (const bad of ["", "evil", "WISH", "wish ", "<script>", "__proto__", "constructor", null, undefined]) {
            expect(parseLoginVia(bad as string | null | undefined), String(bad)).toBeNull();
        }
    });

    it("via ごとに専用の1〜2行がある（汎用とは別の文）", () => {
        const seen = new Set<string>();
        for (const v of LOGIN_VIAS) {
            const { need, get } = loginReason(v);
            expect(get, v).toMatch(/^ログインすると、.+。$/);
            // 言い方を1つにそろえる（「必要です」と「要ります」が混ざっていた）
            expect(need, v).toMatch(/には?ログインが要ります$/);
            seen.add(need!);
        }
        expect(seen.size, "文が重なっている").toBe(LOGIN_VIAS.length);
        expect(loginReason("wish")).toEqual({ need: "行きたい場所の保存にはログインが要ります", get: "ログインすると、あとで見返せます。" });
        // 長いと 390px で帯が3行を超え、ログインの欄を下へ押し出す
        for (const v of LOGIN_VIAS) expect(loginReason(v).need!.length, v).toBeLessThanOrEqual(22);
        expect(LOGIN_VIAS, "使い手の無い via を許可していない").not.toContain("theme");
    });

    it("ログインと登録の画面の文は中黒「・」で区切らない（「、」で並べる・2026-11-25 owner の写真）", () => {
        for (const t of [LOGIN_REASON_GENERIC_JA, SIGNUP_BENEFIT_JA, ...LOGIN_VIAS.flatMap((v) => [loginReason(v).need!, loginReason(v).get])]) {
            expect(t, t).not.toMatch(/[・·]/);
        }
    });

    it("無い・許可外の via は汎用の1行（URL の文字列を画面に流さない）", () => {
        expect(loginReason(null)).toEqual({ need: null, get: "ログインすると、いいね、コメント、投稿ができます。" });
        const evil = "<img src=x onerror=alert(1)>";
        expect(loginReason(evil)).toEqual({ need: null, get: LOGIN_REASON_GENERIC_JA });
        expect(JSON.stringify(loginReason(evil))).not.toContain("img");
    });

    it("loginWithNext は許可リストの via だけ付ける（next も引き継ぐ）", () => {
        expect(loginWithNext("/photo/p1", "like")).toBe("/login?next=%2Fphoto%2Fp1&via=like");
        // 撮影スポットを払う画面の挟む札・足元（2026-11-11）
        expect(loginWithNext("/swipe", "swipe")).toBe("/login?next=%2Fswipe&via=swipe");
        expect(loginWithNext(null, "follow")).toBe("/login?via=follow");
        expect(loginWithNext("/photo/p1", "wish")).toBe("/login?next=%2Fphoto%2Fp1&via=wish");
        // 型を破って任意の文字列を渡しても付けない
        expect(loginWithNext("/photo/p1", "evil" as never)).toBe("/login?next=%2Fphoto%2Fp1");
    });
});
