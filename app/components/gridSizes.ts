import type { RowBox, RowSpec, RowsLayout } from "@/lib/utils/photoRows";

/**
 * グリッドの `<picture>` に渡す `sizes`。
 *
 * **`GalleryGrid` とは別のファイルに置く。** あちらを `vi.mock` している画面の
 * テストが多く、モックは `default` しか用意しないので、同じモジュールから
 * 名前付き export を import すると**その画面のテストが丸ごと落ちる**
 * （実際48件落ちた。`cameraName.ts` を `exif.ts` から切り出したのと同じ理由）。
 */
/**
 * **`sizes` は「実際に描かれる幅」を申告する。** ずれるとブラウザが選ぶ候補が
 * 変わる——大きく申告すれば無駄に重い方を、小さく申告すればぼやける方を落とす。
 *
 * 以前は `GalleryGrid` が `"(max-width:640px) 50vw, (max-width:1024px) 33vw, 25vw"`
 * を**決め打ち**していたが、この部品は**幅の違う容器で使い回されている**
 * （ホーム/お気に入りは `max-w-5xl`・集約ページは `max-w-6xl`）。しかも
 * `25vw` は容器の上限を無視するので、画面が広いほど申告だけが伸びる。
 *
 * 実測（Chromium・トップページ）:
 *
 *     画面 1280px  申告 320px  実際 236px   → 256px の候補が一度も選ばれない
 *     画面 1536px  申告 384px  実際 236px
 *     ちょうど 640px 申告 320px 実際 193px  ← Tailwind の `sm:` は 640 **から**
 *                                             効くのに `max-width:640px` も 640 を含む
 *
 *     選ばれた候補（30枚・DPR1 のデスクトップ）  256w: 0件 / 512w: 30件
 *
 * DPR2 以上では 512 が正しい選択なので、ここが効くのは **DPR1 のデスクトップ**。
 * 箱が 236px なら 256px の候補で足りる（画素数で4倍・合成画像での実測で
 * webp 2.7倍 / avif 2.3倍のバイト）。
 *
 * ## 単位が2種類あるのは、基準が2つあるから（どちらも実測）
 *
 * **Tailwind v4 は全部 rem。** 出力された CSS を読むと
 * `@media (min-width:40rem)` ・ `--spacing:.25rem` ・ `--container-5xl:64rem`。
 * つまり利用者がブラウザの既定フォントを大きくすると、**折り返す幅も余白も
 * 容器の上限も一緒に伸びる**。
 *
 * **`sizes` の中の rem は「ブラウザの既定」で解ける**（条件も長さも）。
 * これは Tailwind のメディアクエリと同じ土俵なので、**rem で書けば追随する**。
 *
 * 以前は 640px 未満だけ px の行を先に置いていた——`app/globals.css` が電話の幅で
 * `html{font-size:14px}` を当てていて、余白が 14px・隙間が 3.5px で固定されていたため
 * （画面390px のセル 179.25px）。**2026-10-30（束 0a）にその規則を外した**ので、
 * 640px 未満も root は 16px＝rem の行がそのまま当たる。px の行は消した。
 *
 *     画面390px   余白16 / 隙間4  / セル (390 - 32 - 4) / 2 = 177
 *     画面1280px  余白32 / 隙間6  / セル (1024 - 64 - 18) / 4 = 235.5
 *
 * 境界は Tailwind の手前で切る（`39.99rem`）。`640px` と書くと 640 ちょうどで
 * 食い違う（`sm:` は 640 **から**効くのに `max-width:640px` も 640 を含む）。
 */

/** 「探す」と「みんなの写真」の、1023px までの箱（左右 16、640px から 24）と段。字の入る幅が要るので、スマホは2枚まで */
const TILE_BOXES: RowBox[] = [
    { upTo: "39.99rem", at: "sp", minus: 32 }, { upTo: "47.99rem", at: "sp", minus: 48 }, { upTo: "63.99rem", at: "md", minus: 48 },
];
const TILE_SP: RowSpec = { width: 358, gap: 12, height: 150, max: 2, minWidth: 100, maxHeight: 440, lead: true };
const TILE_MD: RowSpec = { width: 720, gap: 12, height: 210, max: 4, minWidth: 130, maxHeight: 420 };

/** 「探す」（`/search`）の段。箱は `PAGE_BOX`（1184・中身 1120） */
export const SEARCH_ROWS: RowsLayout = {
    sp: TILE_SP, md: TILE_MD, lg: { width: 1120, gap: 16, height: 230, max: 5, minWidth: 140, maxHeight: 360 },
    chunks: [60],
    boxes: [...TILE_BOXES, { upTo: "73.99rem", at: "lg", minus: 64 }, { at: "lg", px: 1120 }],
};

/** 観光スポットの頁の「みんなの写真」。1024px から左の列（中身 1120 − 右の列 400 − 間 40 ＝ 680） */
export const SPOT_ROWS: RowsLayout = {
    sp: TILE_SP, md: TILE_MD, lg: { width: 680, gap: 16, height: 190, max: 4, minWidth: 120, maxHeight: 320 },
    chunks: [60],
    boxes: [...TILE_BOXES, { upTo: "73.99rem", at: "lg", minus: 504 }, { at: "lg", px: 680 }],
};

/** 「探す」のおすすめの、1024px からの段（それまでは高さ 160 で横に送る・`DiscoverSections`） */
export const PICK_ROWS: RowsLayout = {
    sp: { width: 1120, gap: 12, height: 160, max: 8, maxHeight: 220 },
    lg: { width: 1120, gap: 12, height: 160, max: 8, maxHeight: 220 },
    chunks: [60],
    boxes: [{ upTo: "73.99rem", at: "lg", minus: 64 }, { at: "lg", px: 1120 }],
};

/** 「探す」の撮影地の札（3:2）。スマホは横に送る 156、PC は左の 2/3 に4列（間 12） */
export const SEARCH_PLACE_SIZES = "(max-width:63.99rem) 156px, (max-width:73.99rem) calc(16.67vw - 28px), 170px";
/**
 * ホームの写真の並び（`HomeMosaic`・2026-12-26 の板 Home）の箱。
 *
 * 639px まで 左右 16、640〜1023px は 640 の列（左右 24 を引いて 592）、1024px 以上は容器 1184（左右 32 を引いて 1120）。
 *
 *   大きい1枚  スマホは列いっぱい、PC は 1120 のうち 662
 *   小さい4枚  スマホは2列（間 12）、PC は右の 442 を2列（間 12）＝ 215
 *
 * 派生は AVIF の 960w まであるので、662px でも引き伸ばさない。Chromium で実測（`gridSizes.test.tsx`）
 */
export const MOSAIC_HERO_SIZES = [
    "(max-width:39.99rem) calc(100vw - 32px)",
    "(max-width:63.99rem) 592px",
    "(max-width:1183px) calc(60.77vw - 57px)",
    "662px",
].join(", ");

/** 小さい写真の段の箱（`HomeMosaic`・`HomeWeeklyPicks`）。PC は大きい1枚の右の列（1120 のうち 442） */
export const MOSAIC_PAIR_BOXES: RowBox[] = [
    { upTo: "39.99rem", at: "sp", minus: 32 }, { upTo: "63.99rem", at: "sp", px: 592 },
    { upTo: "73.99rem", at: "lg", vw: 0.40036, minus: 32 }, { at: "lg", px: 442 },
];

/** ログイン後のホームの写真の列（PC も1列 640 のまま・`HomeMosaic` の `layout="column"`） */
/** 大きい1枚が縦長のとき（PC は左 442・右 662 に入れ替える） */
export const MOSAIC_TALL_HERO_SIZES = [
    "(max-width:39.99rem) calc(100vw - 32px)",
    "(max-width:63.99rem) 592px",
    "(max-width:73.99rem) calc(40.04vw - 32px)",
    "442px",
].join(", ");
export const MOSAIC_WIDE_PAIR_BOXES: RowBox[] = [
    { upTo: "39.99rem", at: "sp", minus: 32 }, { upTo: "63.99rem", at: "sp", px: 592 },
    { upTo: "73.99rem", at: "lg", vw: 0.59964, minus: 48 }, { at: "lg", px: 662 },
];

export const COLUMN_HERO_SIZES = [
    "(max-width:39.99rem) calc(100vw - 32px)",
    "(max-width:63.99rem) 592px",
    "min(640px, calc(100vw - 448px))",
].join(", ");

/** 640 の列の箱（1088px からは 640 で頭打ち） */
export const COLUMN_BOXES: RowBox[] = [
    { upTo: "39.99rem", at: "sp", minus: 32 }, { upTo: "63.99rem", at: "sp", px: 592 }, { upTo: "67.99rem", at: "sp", minus: 448 }, { at: "sp", px: 640 },
];

/** 今週の5枚の小さい枠（大きい1枚のほか） */
export const WEEKLY_ROWS: RowsLayout = {
    sp: { width: 358, gap: 8, height: 100, max: 4, maxHeight: 240 }, lg: { width: 442, gap: 12, height: 150, max: 2, maxHeight: 330 },
    chunks: [60], boxes: MOSAIC_PAIR_BOXES,
};

/** フォロー中の投稿の写真（`FeedPost`）。スマホは画面の端から端まで、640px から列の幅いっぱい */
export const FEED_SIZES = [
    "(max-width:39.99rem) 100vw",
    "(max-width:63.99rem) 592px",
    "min(640px, calc(100vw - 448px))",
].join(", ");

/** ホームの詰めた並び（`HomePhotoGrid`・間 4）。最初の 12 枚（`HOME_GRID_FIRST`）で段を閉じ、続きは 60 枚ごと */
const DENSE_SP: RowSpec = { width: 358, gap: 4, height: 118, max: 4, maxHeight: 360 };
export const HOME_ROWS: RowsLayout = {
    sp: DENSE_SP, lg: { width: 1120, gap: 4, height: 170, max: 8, maxHeight: 300 },
    chunks: [12, 60],
    boxes: [...MOSAIC_PAIR_BOXES.slice(0, 2), { upTo: "73.99rem", at: "lg", minus: 64 }, { at: "lg", px: 1120 }],
};
/** 同じ並びをログイン後の 640 の列で */
export const HOME_COLUMN_ROWS: RowsLayout = { sp: DENSE_SP, chunks: [12, 60], boxes: COLUMN_BOXES };

/**
 * 撮影地の頁（`/location/*`・2026-12-26 の板 Collections_location）。
 *
 * いちばん上の写真: 1023px までは画面の端から端（2枚以上は次の写真を 36px のぞかせる）、
 * 1024px からは左の列（中身 1120 − 右の列 400 − 間 40 ＝ 680）。
 * ⚠️ **680 より広げない。** `Thumb` の派生は WebP が 512w、AVIF が 960w までで、広げるほど粗くなる
 */
export const SPOT_HERO_SIZES = "(max-width:63.99rem) calc(100vw - 40px), (max-width:73.99rem) calc(100vw - 504px), 680px";
export const SPOT_HERO_SINGLE_SIZES = "(max-width:63.99rem) 100vw, (max-width:73.99rem) calc(100vw - 504px), 680px";
/** 「この撮影地の写真」の帯の1枚（切らずに高さをそろえる・スマホ 148、PC 200。`frame` は写真の比） */
export const spotStripSizes = (frame: number) => `(max-width:63.99rem) ${Math.round(148 * frame)}px, ${Math.round(200 * frame)}px`;
/** 写真が2枚の頁は、半分ずつ並べる（すき間 12・PC は 680 の中） */
export const SPOT_PAIR_SIZES = "(max-width:39.99rem) calc(50vw - 22px), (max-width:63.99rem) calc(50vw - 30px), 334px";
/** 「近くの撮影地」の札（スマホ 200 の 3:2）と行（PC 56） */
export const SPOT_NEARBY_SIZES = "(max-width:63.99rem) 200px, 56px";

/**
 * **タグ、カテゴリ、カメラの頁の並び**（`PhotoColumns`・2026-12-26 の板 Collections_list）。
 * 1023px まで: 先頭の1枚は画面いっぱい、残りは2列（すき間 12、左右 16。640px から 24）。1024px から: 4列（すき間 20、中身 1120 まで）。
 * 写真が1枚だけの頁は、1024px から幅 680
 */
export const COLUMNS_LEAD_SIZES = "(max-width:63.99rem) 100vw, (max-width:73.99rem) calc(25vw - 31px), 265px";
export const COLUMNS_SIZES = "(max-width:39.99rem) calc(50vw - 22px), (max-width:63.99rem) calc(50vw - 30px), (max-width:73.99rem) calc(25vw - 31px), 265px";
export const COLUMNS_SINGLE_SIZES = "(max-width:63.99rem) 100vw, 680px";

/** 「ほかにこんな写真も」の小さい正方形の格子（`PhotoMiniGrid`）。スマホ3列、PC 6列、すき間 4 */
export const MINI_GRID_SIZES = "(max-width:39.99rem) calc(33.33vw - 13.4px), (max-width:63.99rem) calc(33.33vw - 18.7px), (max-width:73.99rem) calc(16.67vw - 14px), 183.4px";
