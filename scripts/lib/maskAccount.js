/**
 * ログに出す文から AWS のアカウント番号（12桁）を伏せる（2026-12-01）。
 *
 * journey.photo-web は公開のリポジトリで、Actions のログは誰でも読める。Maintenance の台本が関数の ARN
 * （`arn:aws:lambda:<region>:<アカウント番号>:function:<名前>`）をそのまま出すと、アカウント番号が見える。
 * `stack-status` と同じく、番号は出さない。ARN の形は残し、番号の所だけ `***` にする
 * （`arn:aws:lambda:ap-northeast-1:***:function:photo-gallery-api-prod-postConfirmation`）。
 * ARN の外に裸で出る12桁（エラーの文など）も伏せる。
 */

/** 12桁の数字（前後が数字でないもの）を伏せる（純関数） */
function maskAccount(text) {
    return String(text).replace(/(?<![0-9])[0-9]{12}(?![0-9])/g, "***");
}

/** console.log の代わり。引数を文にしてから伏せる */
function say(...args) {
    console.log(...args.map((a) => maskAccount(typeof a === "string" ? a : a instanceof Error ? a.stack ?? a.message : JSON.stringify(a))));
}

/** console.error の代わり */
function sayError(...args) {
    console.error(...args.map((a) => maskAccount(typeof a === "string" ? a : a instanceof Error ? a.stack ?? a.message : JSON.stringify(a))));
}

module.exports = { maskAccount, say, sayError };
