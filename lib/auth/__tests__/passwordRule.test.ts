import { describe, it, expect } from "vitest";
import { PASSWORD_RULE, passwordProblem } from "../passwordRule";

// 送る前に決まりを全部見る（板 Auth_changes 13）。プールの決まりは `scripts/provision-env.js`
describe("passwordProblem", () => {
    it.each([
        ["", "新しいパスワードを入れてください。"],
        ["Ab1!", "パスワードが短すぎます。"],
        ["abcdefgh", "英大文字、数字、記号が足りません。"],
        ["Password1", "記号が足りません。"],
        ["PASSWORD1!", "英小文字が足りません。"],
        // 全角の記号は Cognito が数えない
        ["Password1！", "記号が足りません。"],
        ["Password1!", null],
        ["Pass word1", null],
    ])("%s → %s", (password, expected) => expect(passwordProblem(password)).toBe(expected));

    it("決まりの文は、確かめる物を全部言う", () => {
        for (const w of ["8文字以上", "英大文字", "小文字", "数字", "記号"]) expect(PASSWORD_RULE).toContain(w);
    });
});
