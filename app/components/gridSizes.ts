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
 * 「さがす」（`/search`）のグリッド（2026-10-31 束 1 で作り直した）。
 *
 * 以前は ≥1024px で左に絞り込みの柱（248px）を置いた 2 カラム・3 列・4:3 だった。PC の幅の決まり W7
 * （柱をやめ、電話と同じ 1 列の順を中央に）と iOS の `SearchGrid`（縦 3:4・角 14・隙間 10・電話 2 列）に合わせた:
 *
 *     幅                容器           列   隙間      1セル
 *     390               390-32=358     2    10        174
 *     640（sm）          640-48=592     2    10        291
 *     768（md）          768-64=704     3    10×2      228
 *     1024（lg）         1024-64=960    4    10×3      232.5
 *     1152 以上（頭打ち） 1152-64=1088   4    10×3      264.5
 *
 * 容器の上限 72rem（1152px）は写真ページ・集約ページと同じ（ヘッダーとロゴの左端をずらしすぎない）。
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
 * **集約の頁（タグ・カテゴリ・機材）の並び**（`GalleryGrid` の `layout="editorial"`・iOS の `PhotoGrid`・板 12・2026-10-31 束 2）。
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
 * 撮影スポット詳細（`/location/*`）の代表画像（ヒーロー）。
 *
 * **640px 未満は左右いっぱい**（`-mx-4`）なので `100vw`。
 * **640px 以上は 640px で頭打ち**にして中央に置く。
 *
 * ⚠️ **箱を 640px で止めているのは、`Thumb` の派生が 512w までだから。**
 * 容器（`max-w-6xl` ＝ 72rem）いっぱいに広げると、PC で
 * **1120px の箱に 512px の絵**を引き伸ばすことになる（実測: Chromium
 * 1280px 幅で箱 1120px ＝ 2.2倍）。写真が主役のサイトで、いちばん大きく
 * 出す1枚がいちばん粗い、という形になる。
 *
 * 「画像は一覧と同じ `Thumb`（512px の派生まで）。押せば写真ページで
 * 原寸に近い方が出る」。ヒーローは**大きく見せる入口**であって原寸の
 * 置き場ではない。
 *
 * 派生をもっと大きい幅まで作るなら（`generate-thumbnails.js` の variants）、
 * ここと箱の上限を一緒に上げる。**片方だけ上げない**——申告だけ伸ばすと
 * 存在しない候補を求めて 512w に落ち、粗さは変わらないまま `sizes` だけが嘘になる。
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
