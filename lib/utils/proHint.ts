/**
 * 前に Pro と読めた端末の印。設定の Pro の2行の場所を、読む前から取る（後から入ると下の行が動く）。
 * **見た目の場所取りだけに使う**。Pro かどうかは、いつもサーバーの答えで決める。ログアウトで消す
 */
const KEY = "settings.pro.v1";

export function readProHint(): boolean {
    try { return localStorage.getItem(KEY) === "1"; } catch { return false; }
}

export function writeProHint(pro: boolean): void {
    try { if (pro) localStorage.setItem(KEY, "1"); else localStorage.removeItem(KEY); } catch { /* 使えない環境では場所を取らないだけ */ }
}
