/**
 * **パスワードの決まりを、送る前に全部見る**（板 Auth_changes 13）。
 * プールの決まりは `scripts/provision-env.js`（8文字、英大文字、小文字、数字、記号）。以前は長さしか見ておらず、
 * 送ってから断られていた。記号は Cognito が数える物だけ（全角の記号は入らない）
 */

/** Cognito が記号と数える文字（先頭と末尾を除く空白も数えるが、案内はしない） */
const SYMBOL = /[\^$*.[\]{}()?"!@#%&/\\,><':;|_~`=+\-]/;

/** 決まりを1つずつ（iOS `PasswordRule`）。`ja` と `en` は印の横の字、`short` は「〜が足りません」に入れる名前 */
const RULES = [
    { key: "length", ja: "8文字以上", en: "8+ characters", short: "", ok: (p: string) => p.length >= 8 },
    { key: "upper", ja: "英大文字", en: "Uppercase", short: "英大文字", ok: (p: string) => /[A-Z]/.test(p) },
    { key: "lower", ja: "英小文字", en: "Lowercase", short: "英小文字", ok: (p: string) => /[a-z]/.test(p) },
    { key: "digit", ja: "数字", en: "Number", short: "数字", ok: (p: string) => /[0-9]/.test(p) },
    { key: "symbol", ja: "記号（!@#$% など）", en: "Symbol (!@#$% etc.)", short: "記号", ok: (p: string) => SYMBOL.test(p) || /\S \S/.test(p) },
] as const;

/** 決まりの一覧と、満たしているか（打つたびに印を付ける） */
export function passwordChecks(password: string) {
    return RULES.map(({ key, ja, en, ok }) => ({ key, ja, en, met: ok(password) }));
}

/** 足りない物の文。足りていれば null */
export function passwordProblem(password: string): string | null {
    if (!password) return "新しいパスワードを入れてください。";
    if (password.length < 8) return "パスワードが短すぎます。";
    const missing = RULES.filter((r) => !r.ok(password)).map((r) => r.short);
    return missing.length ? `${missing.join("、")}が足りません。` : null;
}
