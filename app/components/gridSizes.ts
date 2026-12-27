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
export const GRID_SIZES_5XL = [
    "(max-width:39.99rem) calc(50vw - 1.125rem)",    // 2列 / root はブラウザ既定（余白1rem×2・隙間0.25rem）
    "(max-width:47.99rem) calc(33.33vw - 1.25rem)",  // 3列 / p-6（1.5rem×2）・隙間0.375rem×2
    "(max-width:63.99rem) calc(33.33vw - 1.583rem)", // 3列 / p-8（2rem×2）・隙間0.375rem×2
    "14.71875rem",                                   // 4列 / 容器 64rem で頭打ち: (64 - 4 - 1.125) / 4
].join(", ");

/**
 * 「探す」（`/search`）の写真の札（正方形・2026-12-26 の板 Search）。箱は `PAGE_BOX`（1184・中身 1120）:
 *
 *     幅                中身           列   隙間     1枚
 *     390               390-32=358     2    12       173
 *     640（sm）          640-48=592     2    12       290
 *     768（md）          768-48=720     3    12×2     232
 *     1024（lg）         1024-64=960    4    16×3     228
 *     1184 以上（頭打ち） 1120           4    16×3     268
 */
export const GRID_SIZES_SEARCH = [
    "(max-width:39.99rem) calc(50vw - 22px)",
    "(max-width:47.99rem) calc(50vw - 30px)",
    "(max-width:63.99rem) calc(33.33vw - 24px)",
    "(max-width:73.99rem) calc(25vw - 28px)",
    "268px",
].join(", ");

/**
 * 「さがす」の列数。**`GRID_SIZES_SEARCH` と必ず対で変える**（上の表がこの列数で計算されている）
 */
export const GRID_COLUMNS_SEARCH = "grid-cols-2 md:grid-cols-3 lg:grid-cols-4";

/** 「探す」の撮影地の札（3:2）。スマホは横に送る 156、PC は左の 2/3 に4列（間 12） */
export const SEARCH_PLACE_SIZES = "(max-width:63.99rem) 156px, (max-width:73.99rem) calc(16.67vw - 28px), 170px";
/** 「探す」のおすすめ（3:4）。スマホは横に送る 120、PC は8列（間 12） */
export const SEARCH_PICK_SIZES = "(max-width:63.99rem) 120px, (max-width:73.99rem) calc(12.5vw - 18.5px), 129.5px";

/** 集約ページ（`max-w-6xl` ＝ 72rem ＋ 左右の余白は `px-4` 固定） */
export const GRID_SIZES_6XL = [
    "(max-width:39.99rem) calc(50vw - 1.125rem)",
    "(max-width:63.99rem) calc(33.33vw - 0.9167rem)", // 3列 / px-4（1rem×2）・隙間0.375rem×2
    "(max-width:71.99rem) calc(25vw - 0.78125rem)",   // 4列 / (vw - 2rem - 1.125rem) / 4
    "17.21875rem",                                    // 容器 72rem で頭打ち: (72 - 2 - 1.125) / 4
].join(", ");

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

export const MOSAIC_PAIR_SIZES = [
    "(max-width:39.99rem) calc(50vw - 22px)",
    "(max-width:63.99rem) 290px",
    "(max-width:1183px) calc(19.62vw - 17px)",
    "215px",
].join(", ");

/** ログイン後のホームの写真の列（PC も1列 640 のまま・`HomeMosaic` の `layout="column"`） */
export const COLUMN_HERO_SIZES = [
    "(max-width:39.99rem) calc(100vw - 32px)",
    "(max-width:63.99rem) 592px",
    "min(640px, calc(100vw - 448px))",
].join(", ");

export const COLUMN_PAIR_SIZES = [
    "(max-width:39.99rem) calc(50vw - 22px)",
    "(max-width:63.99rem) 290px",
    "min(314px, calc(50vw - 230px))",
].join(", ");

/** フォロー中の投稿の写真（`FeedPost`）。スマホは画面の端から端まで、640px から列の幅いっぱい */
export const FEED_SIZES = [
    "(max-width:39.99rem) 100vw",
    "(max-width:63.99rem) 592px",
    "min(640px, calc(100vw - 448px))",
].join(", ");

/** ホームの詰めた格子（`HomePhotoGrid`・間 4・角 6）。スマホ3列、PC 6列 */
export const HOME_GRID_SIZES = [
    "(max-width:39.99rem) calc(33.33vw - 14px)",
    "(max-width:63.99rem) 195px",
    "(max-width:1183px) calc(16.67vw - 14px)",
    "183px",
].join(", ");

/** 同じ格子をログイン後の 640 の列で3列のまま出すとき */
export const HOME_GRID_COLUMN_SIZES = [
    "(max-width:39.99rem) calc(33.33vw - 14px)",
    "(max-width:63.99rem) 195px",
    "min(211px, calc(33.33vw - 152px))",
].join(", ");

/**
 * **保存した写真とお気に入りの並び**（`GalleryGrid` の `layout="editorial"`・iOS の `PhotoGrid`・板 12・2026-10-31 束 2）。
 *
 * iOS と同じく **大きく1枚（16:10）→ 2枚（1:1）→ 2枚**、隙間 10・端の余白 10（本文の 16 から `-mx-[6px]`）・角 18。
 * 768px 以上は4列で、大きい1枚を 2×2 に置く（PC の幅の決まり W3: 並べる数だけ増やす）。容器は `max-w-6xl`（72rem）＋`px-4`。
 *
 *   767px まで       大きい1枚 = 画面 − 20、2枚の段 = (画面 − 30) / 2
 *   768〜1151px      4列（容器 = 画面 − 32）: 1枚 = (画面 − 62) / 4、大きい1枚 = 2枚 + 10
 *   1152px 以上      容器 1120 で頭打ち: 1枚 272.5、大きい1枚 555
 *
 * 大きい1枚の 555px は派生の上限（512w）を少し超える。
 * Chromium で実測（`gridSizes.test.tsx` の `MEASURED_EDITORIAL_*`）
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
 * 撮影地の頁（`/location/*`・2026-12-26 の板 Collections_location）。
 *
 * いちばん上の写真: 1023px までは画面の端から端（2枚以上は次の写真を 36px のぞかせる）、
 * 1024px からは左の列（中身 1120 − 右の列 400 − 間 40 ＝ 680）。
 * ⚠️ **680 より広げない。** `Thumb` の派生は WebP が 512w、AVIF が 960w までで、広げるほど粗くなる
 */
export const SPOT_HERO_SIZES = "(max-width:63.99rem) calc(100vw - 40px), (max-width:73.99rem) calc(100vw - 504px), 680px";
export const SPOT_HERO_SINGLE_SIZES = "(max-width:63.99rem) 100vw, (max-width:73.99rem) calc(100vw - 504px), 680px";
/** 「この撮影地の写真」の帯の1枚（正方形・スマホ 148、PC 208） */
export const SPOT_STRIP_SIZES = "(max-width:63.99rem) 148px, 208px";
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
