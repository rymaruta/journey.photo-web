// lib/utils/siteHistory.ts
//
// **このタブで、サイトの中を移ってきたか**（2026-12-21・最高の案「新しい案」7・ひゃんさん「まかせる」）。
//
// 写真の頁の戻る（‹）はいつもトップへ行っていた。観光スポットの頁の「みんなの写真」やプロフィールの格子から開いても、
// 来た頁へ戻れなかった（スマホの写真の頁はサイトの見出しを消しているので、頼れるのはこの ‹ だけ）。
// `history.back()` を無条件に使わないのは、検索や SNS から直接開いた回に**サイトの外**へ出るから（`SpotPageClient` の注記）。
// `history.length` も、外のサイトから来た回に 2 以上になるので使わない。
//
// そこで、頁の読み込みのあと**クライアントの中で道（pathname）が変わった回数**を数える（`SiteHistoryTracker` が呼ぶ）。
// 1回以上なら、ひとつ前の画面はこのサイトの頁なので `history.back()` してよい。頁を読み直したら数は 0 に戻る。

let lastPath: string | null = null;
let moves = 0;

/** 道が変わったときに呼ぶ（同じ道は数えない） */
export function noteSitePath(path: string): void {
    if (lastPath !== null && lastPath !== path) moves += 1;
    lastPath = path;
}

/** このタブの今の読み込みのあと、サイトの中を1回以上移ってきたか */
export function cameFromSite(): boolean {
    return moves > 0;
}

/** 試験だけ */
export function resetSiteHistoryForTest(): void {
    lastPath = null;
    moves = 0;
}
