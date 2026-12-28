// lib/utils/spotThumbPath.ts（クライアントからも読める・fs を読まない）
//
// **撮影スポットの一覧の行（丸い印）に出す写真の小さい版の場所。**（2026-11-04）
//
// 小さい版は `/images/spots/thumb/<slug>.jpg`（`scripts/spot-thumbs.mjs` が作る・短い辺 240px）。
// 全 2,910 枚のファイル名はスポットの `slug` と同じなので、サーバーは「在るかどうか」の印（`thumb: true`）だけを
// 渡し、クライアントがこの関数で場所を組む——RSC ペイロードに 1 行ごとのパス（約 40 バイト × 数千行）を
// 載せない。印を付ける判断はサーバー側（`lib/data/spotThumbs.ts` の `hasSpotRowThumb`）で、
// 「ファイルの名前が slug と同じ」ことも確かめてから付ける。

/** `scripts/spot-thumbs.mjs` の置き場（`lib/data/spotThumbs.ts` の `SPOT_THUMB_DIR` と同じ） */
export const SPOT_ROW_THUMB_DIR = "/images/spots/thumb";

/** スポットの一覧の行に出す小さい版の場所 */
export function spotRowThumbPath(slug: string): string {
    return `${SPOT_ROW_THUMB_DIR}/${slug}.jpg`;
}

/** `scripts/spot-thumbs.mjs` の札用の版（短い辺 480px）の置き場。`CARD_DIR_NAME` と同じ */
export const SPOT_CARD_DIR = "/images/spots/card";
/** `/spots` の県と国の小さい札だけの版（短い辺 360px・`scripts/spot-tiles.ts`）の置き場 */
export const SPOT_TILE_DIR = "/images/spots/tile";
export const SPOT_TILE_SHORT = 360;
/** 2つの版の短い辺（`scripts/spot-thumbs.mjs` の `THUMB_SHORT_SIDE` と `CARD_SHORT_SIDE`） */
export const SPOT_THUMB_SHORT = 240;
export const SPOT_CARD_SHORT = 480;

/**
 * 札に出す写真の `srcset`（小さい版と札用の版）。小さい版の場所でなければ undefined（元の写真をそのまま出す）。
 *
 * 幅は**札を埋めるのに効く幅**で申告する。写真は `object-cover` で敷くので、縦長や正方形の札（`cell` ≤ 1）で
 * 効くのは高さ＝短い辺。横長の札でも、写真の横は短い辺の 4/3 倍（4:3 の写真）までしか当てにしない——
 * 1枚ずつの縦横比は札の側に無く、多めに申告すると足りない方を選んで引き伸ばす（`Thumb.tsx` の `thumbDescriptor` と同じ理由）
 *
 * `tile`＝間に小さい札だけの版も入れる（`scripts/spot-tiles.ts` が作る写真のときだけ渡す）
 */
export function spotCardSrcSet(src: string, cell: number, tile = false): string | undefined {
    const name = src.startsWith(`${SPOT_ROW_THUMB_DIR}/`) ? src.slice(SPOT_ROW_THUMB_DIR.length + 1) : "";
    if (!name) return undefined;
    const w = (short: number) => Math.round(short * Math.min(cell, 4 / 3));
    const avif = name.replace(/\.jpg$/, ".avif");
    return [
        `${src} ${w(SPOT_THUMB_SHORT)}w`,
        ...(tile ? [`${SPOT_TILE_DIR}/${avif} ${w(SPOT_TILE_SHORT)}w`] : []),
        `${SPOT_CARD_DIR}/${avif} ${w(SPOT_CARD_SHORT)}w`,
    ].join(", ");
}
