/**
 * いまの URL からクエリを1つ外す（履歴は積まない）。
 * **`history.state` は必ず引き継ぐ**——潰すと Next の内部の鍵が消え、「戻る」が読み直しに落ちる
 */
export function dropUrlParam(name: string): void {
    try {
        const url = new URL(window.location.href);
        url.searchParams.delete(name);
        window.history.replaceState(window.history.state, "", url.pathname + url.search + url.hash);
    } catch { /* 外せなくても画面は進める */ }
}
