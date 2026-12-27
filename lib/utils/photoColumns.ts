import { photoFrameAspect } from "./editorialLayout";

/**
 * **高さの違う写真を、順に「その時いちばん短い列」の下へ置く**（2026-12-26 の板・タグ、カテゴリ、カメラの頁）。
 *
 * CSS の段組み（`columns`）は使わない——続きを足すと上の写真まで列を移る。ここは前から順に決めるので、
 * 60 枚を超えて足しても、もう置いた写真は動かない。HTML の順も並べ替えの順のまま（置き場所は CSS の余白で決める）。
 *
 * 高さは「列の幅 × 比 ＋ 字の高さ」。列の幅は画面で変わるので、比の和と px の和を分けて持ち、CSS の `calc()` で足す。
 */

/** 細長すぎる写真だけ、枠をこの比に収める（全体は切らずに中へ収める） */
const MIN_ASPECT = 0.5;
const MAX_ASPECT = 3;

export function columnFrame(photo: { width?: number; height?: number; aspectRatio?: number }): { frame: number; exact: boolean } {
    return photoFrameAspect(photo, MIN_ASPECT, MAX_ASPECT);
}

/** 題の行の高さ（15/22）。カテゴリの行は 2 ＋ 16、先頭だけの投稿者といいねの行は 4 ＋ 16、写真と字の間は 8 */
const TITLE_LINE = 22;
/** 明朝の題の並び（`detail`・保存した写真）: 題 17/24、分類と撮影地の行も 4 ＋ 16 */
const DETAIL_TITLE_LINE = 24;

/** 字の幅の目安（em）。日本語は 1、英数字は 0.56 */
function widthEm(text: string): number {
    let w = 0;
    for (const c of text) w += c.charCodeAt(0) < 0x300 ? 0.56 : 1;
    return w;
}

/** 題が何行になるか（最大2行）。`perLine` は1行に入る字数（少なめに見る＝足りないより余る方へ） */
export function titleLines(title: string, perLine: number): number {
    if (!title) return 0;
    return widthEm(title) > perLine ? 2 : 1;
}

/** 写真の下の字の高さ（px） */
export function captionHeight({ lines, meta, credit, detail = false }: { lines: number; meta: boolean; credit: boolean; detail?: boolean }): number {
    const h = lines * (detail ? DETAIL_TITLE_LINE : TITLE_LINE) + (meta ? (detail ? 20 : 18) : 0) + (credit ? 20 : 0);
    return h ? h + 8 : 0;
}

export type ColumnSpot = {
    /** 列（0 から） */
    col: number;
    /** 上の余白のうち、列の幅にかける分 */
    ratio: number;
    /** 上の余白のうち、px の分 */
    px: number;
};

/**
 * `refWidth` は「いちばん短い列」を比べるときの列の幅（その画面の代表の幅）。幅が少し違っても並びは変えない
 */
export function placeInColumns(
    items: readonly { frame: number; caption: number }[], columns: number, gap: number, refWidth: number,
): ColumnSpot[] {
    const cols = Array.from({ length: columns }, () => ({ ratio: 0, px: 0 }));
    return items.map(({ frame, caption }) => {
        let col = 0;
        for (let i = 1; i < columns; i++) {
            // 0.5px までの差は同じ高さとみなして左を選ぶ
            if (cols[i].ratio * refWidth + cols[i].px < cols[col].ratio * refWidth + cols[col].px - 0.5) col = i;
        }
        const spot = { col, ratio: cols[col].ratio, px: cols[col].px };
        cols[col].ratio += 1 / frame;
        cols[col].px += caption + gap;
        return spot;
    });
}
