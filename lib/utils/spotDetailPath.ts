/**
 * 撮影スポット詳細（`/spots/<slug>`）のパスか。2026-11-09（入口の案C）。
 *
 * 詳細は説明文の下に自分のアプリの札（`placement=spot_detail`）を持つので、フッターの札（`banner`）は
 * この頁では出さない（同じ札が1頁に2枚並ばない）。
 *
 * `/spots/<名前>` で名前が下の予約語（`app/spots/` の下の道）でないものだけが詳細。
 * 予約語は `app/spots/` の中身と一致していること——見張りは `lib/utils/__tests__/spotDetailPath.test.ts`
 * （ディレクトリを読んで突き合わせる）。
 */
export const SPOTS_RESERVED_SEGMENTS = ["area", "city", "momiji", "sakura", "season", "snow", "theme"] as const;

export function isSpotDetailPath(pathname: string | null | undefined): boolean {
    if (!pathname) return false;
    const m = /^\/spots\/([^/]+)\/?$/.exec(pathname);
    return !!m && !(SPOTS_RESERVED_SEGMENTS as readonly string[]).includes(m[1]);
}

/**
 * 教科書の章（`/learn/<slug>`）のパスか。`/learn/<名前>` で名前が下の予約語（`app/learn/` の下の静的な道）でないもの。
 * 予約語は `app/learn/` の中身と一致していること——見張りは `lib/utils/__tests__/ownAppCardPages.test.ts`。
 */
export const LEARN_RESERVED_SEGMENTS = ["camera-basics", "camera-brands"] as const;

export function isLearnChapterPath(pathname: string | null | undefined): boolean {
    if (!pathname) return false;
    const m = /^\/learn\/([^/]+)\/?$/.exec(pathname);
    return !!m && !(LEARN_RESERVED_SEGMENTS as readonly string[]).includes(m[1]);
}

/**
 * このサイトに画面の無い使い方の頁（`/help/<slug>`）。題の下に「App Store で入手する」がある（2026-12-26 の板 Static 6）。
 * 足もとの札は全部の頁で読むので、台帳（`helpPages.ts`）を読み込まずに名前だけ持つ。食い違いは `ownAppCardPages.test.ts` が見る
 */
export const APP_ONLY_HELP_SLUGS = ["pass", "messages", "trunk"] as const;

/**
 * 本文に自分のアプリの札（`AppInstallCard`）を持つ頁か（2026-11-10 札 #515・承認の決まり
 * 「本文に札のある頁ではフッターの札を出さない」）。この頁ではフッターの札（`banner`）を出さない（同じ札が1頁に2枚並ばない）。
 *  - ホーム（`/`）は 2026-12-02（札 journey.photo-ios#796）から本文に札を持たない（ログインの前は「アプリで開く」のボタン）。フッターの札を出す
 *  - 撮影スポット詳細（`/spots/<slug>`・`spot_detail`）
 *  - 教科書の章は 2026-12-26（板 Learn 5）から本文に札を持たない。フッターの札を出し、押した数の区分（`article`）はそのまま使う
 *  - アプリだけの機能の使い方（`APP_ONLY_HELP_SLUGS`・ボタンは `HelpAppStore`・`help`）
 * **本文に札を足した頁はここにも足す。** 漏れは `lib/utils/__tests__/ownAppCardPages.test.ts` が
 * ソースの読み込みのつながり（`AppInstallCard` を描く部品 → それを読む page.tsx）を数えて見張る。
 */
export function pageHasOwnAppCard(pathname: string | null | undefined): boolean {
    if (isSpotDetailPath(pathname)) return true;
    const help = /^\/help\/([^/]+)\/?$/.exec(pathname ?? "");
    return !!help && (APP_ONLY_HELP_SLUGS as readonly string[]).includes(help[1]);
}
