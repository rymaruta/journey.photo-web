/**
 * グリッドの `<picture>` に渡す `sizes`。
 * `GalleryGrid` とは別のファイルに置く（あちらを `vi.mock` する試験は `default` しか用意しない）。
 */
/**
 * `sizes` は実際に描かれる幅を申告する（大きいと重い候補、小さいとぼやける候補が選ばれる）。
 * 容器の上限（5xl・6xl…）が頁ごとに違うので、容器ごとに持つ。
 * 単位は rem（Tailwind v4 の折り返す幅・余白・容器の上限も rem なので、利用者の既定の字の大きさに一緒に追随する）。
 *
 *     画面390px   余白16 / 隙間4  / セル (390 - 32 - 4) / 2 = 177
 *     画面1280px  余白32 / 隙間6  / セル (1024 - 64 - 18) / 4 = 235.5
 *
 * 境界は Tailwind の手前で切る（`39.99rem`。`sm:` は 640px から効き、`max-width:640px` は 640 を含む）。
 */
export const GRID_SIZES_5XL = [
    "(max-width:39.99rem) calc(50vw - 1.125rem)",    // 2列 / root はブラウザ既定（余白1rem×2・隙間0.25rem）
    "(max-width:47.99rem) calc(33.33vw - 1.25rem)",  // 3列 / p-6（1.5rem×2）・隙間0.375rem×2
    "(max-width:63.99rem) calc(33.33vw - 1.583rem)", // 3列 / p-8（2rem×2）・隙間0.375rem×2
    "14.71875rem",                                   // 4列 / 容器 64rem で頭打ち: (64 - 4 - 1.125) / 4
].join(", ");

/**
 * 「さがす」（`/search`）のグリッド。容器の上限 72rem・縦 3:4・隙間 10（iOS の `SearchGrid` と同じ）。
 *
 *     幅                容器           列   隙間      1セル
 *     390               390-32=358     2    10        174
 *     640（sm）          640-48=592     2    10        291
 *     768（md）          768-64=704     3    10×2      228
 *     1024（lg）         1024-64=960    4    10×3      232.5
 *     1152 以上（頭打ち） 1152-64=1088   4    10×3      264.5
 */
export const GRID_SIZES_SEARCH = [
    // 2026-10-31 束 1（S9・W7）: 左の絞り込みの柱をやめて 1 列の並びに。写真の札は iOS の `SearchGrid`
    // （縦 3:4・隙間 10）で、列は 電話 2 → 768 以上 3 → 1024 以上 4（W3。容器が 72rem で頭打ちなので 5 列は無い）
    "(max-width:39.99rem) calc(50vw - 21px)",        // 2列 / 余白16×2・隙間10
    "(max-width:47.99rem) calc(50vw - 29px)",        // 2列 / p-6（24×2）・隙間10
    "(max-width:63.99rem) calc(33.33vw - 28px)",     // 3列 / p-8（32×2）・隙間10×2
    "(max-width:71.99rem) calc(25vw - 23.5px)",      // 4列 / p-8・隙間10×3
    "264.5px",                                       // 4列 / 容器 1152 で頭打ち: (1152 - 64 - 30) / 4
].join(", ");

/**
 * 「さがす」の列数。**`GRID_SIZES_SEARCH` と必ず対で変える**（上の表がこの列数で計算されている）
 */
export const GRID_COLUMNS_SEARCH = "grid-cols-2 md:grid-cols-3 lg:grid-cols-4";

/**
 * ホームの「おすすめ」（`FeaturedSections`）のグリッド。1023px までは `GRID_SIZES_5XL` と同じで、
 * ≥1024px は容器が `max-w-6xl`（72rem）。容器を変えたらここも動かす。
 *
 *     幅                容器         1セル
 *     1024（lg）        1024-64=960   235.5
 *     1151              1151-64=1087  267.25
 *     1152 以上（頭打ち） 1152-64=1088  267.5
 */
export const GRID_SIZES_HOME_6XL = [
    "(max-width:39.99rem) calc(50vw - 1.125rem)",    // 2列
    "(max-width:47.99rem) calc(33.33vw - 1.25rem)",  // 3列 / p-6
    "(max-width:63.99rem) calc(33.33vw - 1.583rem)", // 3列 / p-8
    "(max-width:71.99rem) calc(25vw - 1.28125rem)",  // 4列 / p-8（4rem）＋ 隙間1.125rem を4で割る
    "16.71875rem",                                   // 4列 / 容器 72rem で頭打ち: (72 - 4 - 1.125) / 4
].join(", ");

/** 集約ページ（`max-w-6xl` ＝ 72rem ＋ 左右の余白は `px-4` 固定） */
export const GRID_SIZES_6XL = [
    "(max-width:39.99rem) calc(50vw - 1.125rem)",
    "(max-width:63.99rem) calc(33.33vw - 0.9167rem)", // 3列 / px-4（1rem×2）・隙間0.375rem×2
    "(max-width:71.99rem) calc(25vw - 0.78125rem)",   // 4列 / (vw - 2rem - 1.125rem) / 4
    "17.21875rem",                                    // 容器 72rem で頭打ち: (72 - 2 - 1.125) / 4
].join(", ");

/**
 * ホームの写真の並び（`HomeMosaic`）の2種類の箱。大きい1枚は箱いっぱい、2枚の段は箱の半分から 2px を引いた幅。
 * 607px までは画面の端から端まで、608〜639px は 608px で頭打ち、640〜1023px は 36rem、1024px 以上は 40rem。
 * 40rem より広げない（`Thumb` の派生は 512w まで。広げるなら `generate-thumbnails.js` の variants が先）。
 */
export const MOSAIC_HERO_SIZES = [
    "(max-width:607px) 100vw",
    "(max-width:639px) 608px",
    "(max-width:63.99rem) 36rem",
    "40rem",
].join(", ");

export const MOSAIC_PAIR_SIZES = [
    "(max-width:607px) calc(50vw - 2px)",
    "(max-width:639px) 302px",
    "(max-width:63.99rem) calc(18rem - 2px)",
    "calc(20rem - 2px)",
].join(", ");

/**
 * 集約の頁（タグ・カテゴリ・機材）の並び（`GalleryGrid` の `layout="editorial"`）。
 *
 *   767px まで       大きい1枚 = 画面 − 20、2枚の段 = (画面 − 30) / 2
 *   768〜1151px      4列（容器 = 画面 − 32）: 1枚 = (画面 − 62) / 4、大きい1枚 = 2枚 + 10
 *   1152px 以上      容器 1120 で頭打ち: 1枚 272.5、大きい1枚 555
 */
export const EDITORIAL_HERO_SIZES = [
    "(max-width:767px) calc(100vw - 20px)",
    "(max-width:1151px) calc(50vw - 21px)",
    "555px",
].join(", ");

export const EDITORIAL_PAIR_SIZES = [
    "(max-width:767px) calc(50vw - 15px)",
    "(max-width:1151px) calc(25vw - 15.5px)",
    "272.5px",
].join(", ");

/**
 * 撮影スポット詳細（`/location/*`）の代表画像。640px 未満は左右いっぱい、以上は 640px で頭打ち。
 * `Thumb` の派生が 512w までなので、それ以上は引き伸ばしになる。広げるなら派生と箱の上限を一緒に上げる。
 */
export const SPOT_HERO_SIZES = [
    "(max-width:639px) 100vw",
    "640px",
].join(", ");

/**
 * 「近くの撮影地」の札（iOS の `SpotDetailParts.nearbyCard`: 幅 180 の横に流す札・2026-10-31 束 2）。
 * 幅は画面によらず 180 なので式は持たない。以前は 2〜4列の格子だった
 */
export const SPOT_NEARBY_SIZES = "180px";

/**
 * 「この撮影地の写真」の帯の1枚（iOS の `SpotDetailView.spotPhotos`: 幅 118・3:4・角 12・横に流す・2026-10-31 束 2）
 */
export const SPOT_STRIP_SIZES = "118px";
