/**
 * サイトの CSS（名前の変わらない `/styles/site.css`・`scripts/build-site-css.js`）の版を比べる小さな道具（2026-11-29 判断）。
 *
 * CSS の名前を固定したので、**開いたままのタブは、頁を切り替えても CSS を読み直さない**
 * （前は CSS が変わると名前もビルドIDも変わり、Next が頁を丸ごと読み直していた）。
 * そのままだと、デプロイのあとに切り替えた先の頁で、新しく足した class が古い CSS に無くて崩れる。
 * そこで頁を切り替えたときに「読み込んである CSS の版の印」と「配っている CSS の版の印」を比べ、
 * 違えば新しい CSS を足す（`app/components/SiteCssRefresh.tsx`）。
 */

export const SITE_CSS_PATH = "/styles/site.css";
/** CSS の末尾に入る版の印（`scripts/build-site-css.js` の `VERSION_PROPERTY` と同じ） */
export const SITE_CSS_VERSION_PROPERTY = "--jp-site-css";
/** 確かめる間隔の下限。頁を切り替えるたびに配信元へ聞かない（CloudFront の要求の料金を増やさない） */
export const SITE_CSS_CHECK_INTERVAL_MS = 60_000;

/** CSS の文から版の印を取り出す。無ければ null */
export function siteCssVersionOf(cssText: string): string | null {
    const m = cssText.match(/--jp-site-css:\s*"([0-9a-f]{8,64})"/);
    return m ? m[1] : null;
}

/** 読み込んである CSS の版（`:root` の変数）。印が無い（開発中・CSS が届いていない）なら null */
export function appliedSiteCssVersion(doc: Document): string | null {
    const view = doc.defaultView;
    if (!view) return null;
    const raw = view.getComputedStyle(doc.documentElement).getPropertyValue(SITE_CSS_VERSION_PROPERTY).trim();
    const m = raw.match(/^"?([0-9a-f]{8,64})"?$/);
    return m ? m[1] : null;
}

/** 前に確かめてから十分たったか */
export function shouldCheckSiteCss(lastCheckedAt: number, now: number): boolean {
    return lastCheckedAt === 0 || now - lastCheckedAt >= SITE_CSS_CHECK_INTERVAL_MS || now < lastCheckedAt;
}

/**
 * 新しい版の CSS を足す。前に足したもの（この道具が足した印付きの `<link>`）は、新しいのが読み終わってから外す。
 * **元の `<link>`（React が描いたもの）は外さない。** 古い規則が残っても、同じ層の中では後から読んだ新しい規則が勝つ。
 * 外すと、古い頁の部品にしか無い class が、新しい CSS が届くまでの間に崩れる。
 */
export function appendSiteCss(doc: Document, version: string): HTMLLinkElement {
    const same = doc.querySelector<HTMLLinkElement>(`link[data-site-css-refresh="${version}"]`);
    if (same) return same; // 同じ版をもう足した（読み込み中を含む）
    const previous = Array.from(doc.querySelectorAll<HTMLLinkElement>("link[data-site-css-refresh]"));
    const link = doc.createElement("link");
    link.rel = "stylesheet";
    // `?v=` はブラウザの控えを別にするためだけ（CloudFront はクエリを見ずに同じファイルを返す）
    link.href = `${SITE_CSS_PATH}?v=${version}`;
    link.setAttribute("data-site-css-refresh", version);
    link.addEventListener("load", () => { for (const p of previous) p.remove(); }, { once: true });
    doc.head.appendChild(link);
    return link;
}
