/**
 * **パスワードの決まりを、送る前に全部見る**（板 Auth_changes 13）。
 * プールの決まりは `scripts/provision-env.js`（8文字、英大文字、小文字、数字、記号）。以前は長さしか見ておらず、
 * 送ってから断られていた。記号は Cognito が数える物だけ（全角の記号は入らない）
 */
export const PASSWORD_RULE = "8文字以上で、英大文字、小文字、数字、記号（!@#$% など）を、それぞれ1文字以上入れてください。";

/** Cognito が記号と数える文字（先頭と末尾を除く空白も数えるが、案内はしない） */
const SYMBOL = /[\^$*.[\]{}()?"!@#%&/\\,><':;|_~`=+\-]/;

/** 足りない物の文。足りていれば null */
export function passwordProblem(password: string): string | null {
    if (!password) return "新しいパスワードを入れてください。";
    if (password.length < 8) return "パスワードが短すぎます。";
    const missing = [
        !/[A-Z]/.test(password) && "英大文字",
        !/[a-z]/.test(password) && "英小文字",
        !/[0-9]/.test(password) && "数字",
        !SYMBOL.test(password) && !/\S \S/.test(password) && "記号",
    ].filter(Boolean);
    return missing.length ? `${missing.join("、")}が足りません。` : null;
}
