import type { MouseEvent } from "react";

/**
 * 頁の中のリンク（目次・「出典」・大陸）を押したら、**行き先へフォーカスも移す**。
 * `<Link href="#…">` は画面を送るだけで、キーボードの人は次の Tab で押した所まで引き戻されていた（2026-12-26 実測）。
 * 送るのは Next に任せる（`preventScroll`）。新しいタブで開く押し方では何もしない
 */
export function focusTarget(e: MouseEvent<HTMLAnchorElement>) {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    const el = document.getElementById(decodeURIComponent(e.currentTarget.hash.slice(1)));
    if (!el) return;
    el.tabIndex = -1;
    el.focus({ preventScroll: true });
}
