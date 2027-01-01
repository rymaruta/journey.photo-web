import type { RowBox, RowsLayout } from "@/lib/utils/photoRows";

/**
 * **写真を切らずに高さをそろえた段**（`lib/utils/photoRows.ts`）の組み方と、箱の幅。`<picture>` の `sizes` は
 * 箱の幅から1枚ずつ出す（`rowSizes`）。大きく申告すると重い候補、小さく申告するとぼやける候補が選ばれるので、
 * **頁の容器の幅を変えたら、ここの箱も一緒に変える**（実測との突き合わせは `gridSizes.test.tsx`）。
 *
 * 境界は Tailwind の手前で切る（`39.99rem`。`sm:` は 640px から効き、`max-width:640px` は 640 を含む）。
 */

/**
 * ホームの列。607px までは画面の端から端まで、608〜639px は 608px、640〜1023px は 576px、1024px からは 640px。
 * 640 より広げない（`Thumb` の派生は長辺 512 まで。広げるなら `generate-thumbnails.js` の variants が先）。
 * 列の幅がほとんど変わらないので、段の切り方はどの画面でも同じ
 */
export const HOME_ROWS: RowsLayout = {
    sp: { width: 390, gap: 4, height: 155, max: 3, minWidth: 100, maxHeight: 312 },
    chunks: [60],
    boxes: [{ upTo: "607px", at: "sp" }, { upTo: "39.99rem", at: "sp", px: 608 }, { upTo: "63.99rem", at: "sp", px: 576 }, { at: "sp", px: 640 }],
};
/** 今週の5枚。1枚目が横長なら、1枚で大きく出す */
export const PICK_ROWS: RowsLayout = { ...HOME_ROWS, sp: { ...HOME_ROWS.sp, lead: "always" } };

/** 頁いっぱいの一覧。スマホは1段2〜3枚、PC は3〜5枚ほど。`GalleryGrid` は 60 枚ずつ足すので、段もそこで閉じる */
const pageRows = (boxes: RowBox[]): RowsLayout => ({
    sp: HOME_ROWS.sp,
    md: { width: 720, gap: 4, height: 230, max: 5, minWidth: 120, maxHeight: 345 },
    lg: { width: 1088, gap: 4, height: 270, max: 6, minWidth: 140, maxHeight: 400 },
    chunks: [60],
    boxes: [{ upTo: "39.99rem", at: "sp" }, ...boxes],
});
/** 左右の余白が 640px から 24、768px から 32 の頁 */
const PADDED: RowBox[] = [{ upTo: "47.99rem", at: "sp", minus: 48 }, { upTo: "63.99rem", at: "md", minus: 64 }];

/** 「さがす」と観光スポットの「みんなの写真」（容器 72rem。中身 1088） */
export const SEARCH_ROWS = pageRows([...PADDED, { upTo: "71.99rem", at: "lg", minus: 64 }, { at: "lg", px: 1088 }]);
/** いいねした写真と保存した写真（容器 64rem。中身 960） */
export const SAVED_ROWS = pageRows([...PADDED, { at: "lg", px: 960 }]);
/** タグ、カテゴリ、カメラ、撮影地の頁（容器 72rem、余白はいつも 16。中身 1120） */
export const COLLECTION_ROWS = pageRows([
    { upTo: "47.99rem", at: "sp", minus: 32 }, { upTo: "63.99rem", at: "md", minus: 32 }, { upTo: "71.99rem", at: "lg", minus: 32 }, { at: "lg", px: 1120 },
]);
/** プロフィール（容器 1200px。中身 1136） */
export const PROFILE_ROWS = pageRows([...PADDED, { upTo: "1199px", at: "lg", minus: 64 }, { at: "lg", px: 1136 }]);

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
