/**
 * 写真の頁の **PC の2列の組み方**（板 Photo_detail の8・2026-12-26）。
 *
 * HTML の順（読み上げと Tab の順）はスマホの並び「写真と操作 → 題からの情報 → コメント → 撮影地と撮影情報 → カテゴリと曲」の
 * まま、PC では左に「写真と操作 → カテゴリと曲 → コメント」、右に「題からの情報 → 撮影地と撮影情報」を置く。左右で中身の順が
 * 入れ替わるので、grid の行を左右の節の境目で切る。境目の上下がどちらになるかは高さで変わり、組み方は3つ:
 *
 *   short   右の1段目が写真より低い（いちばん多い）
 *   middle  右の1段目が写真より高く、写真＋カテゴリと曲より低い（横に長い写真、長い説明）
 *   tall    右の1段目がそれより高い
 *
 * middle の3行目だけは CSS だけで決まらない（またぐ節が左右で食い違い、伸びる行が2つになって下に間が空く）。描いたあとに
 * 測った高さ（写真＋カテゴリと曲−題からの情報）を `--photo-extra-rest` で渡す。それまでは仮の値。
 *
 * どの組み方でも、行の高さは中身から決まり、左右が引き合って間が空くことが無い。違う組み方を選ぶと片方に間が空く。
 */
export type PhotoColumns = "short" | "middle" | "tall";

export function pickPhotoColumns(h: { photo: number; info: number; extra: number }): PhotoColumns {
    if (h.info <= h.photo) return "short";
    return h.info <= h.photo + h.extra ? "middle" : "tall";
}

/** 各節の行。クラスは Tailwind が拾えるように丸ごと書く。`minmax(min-content,0px)` は中身ちょうどで伸びない行 */
export const PHOTO_COLUMNS: Record<PhotoColumns, { grid: string; photo: string; info: string; comments: string; side: string; extra: string }> = {
    short: {
        grid: "lg:grid-rows-[minmax(min-content,0px)_auto_minmax(min-content,0px)_minmax(min-content,1fr)]",
        photo: "lg:row-start-1 lg:row-end-3", info: "lg:row-start-1 lg:row-end-2",
        extra: "lg:row-start-3 lg:row-end-4", comments: "lg:row-start-4 lg:row-end-5", side: "lg:row-start-2 lg:row-end-5",
    },
    middle: {
        grid: "lg:grid-rows-[minmax(min-content,0px)_auto_var(--photo-extra-rest,minmax(min-content,0.001fr))_minmax(min-content,1fr)]",
        photo: "lg:row-start-1 lg:row-end-2", info: "lg:row-start-1 lg:row-end-3",
        extra: "lg:row-start-2 lg:row-end-4", comments: "lg:row-start-4 lg:row-end-5", side: "lg:row-start-3 lg:row-end-5",
    },
    tall: {
        grid: "lg:grid-rows-[minmax(min-content,0px)_minmax(min-content,0px)_auto_minmax(min-content,1fr)]",
        photo: "lg:row-start-1 lg:row-end-2", info: "lg:row-start-1 lg:row-end-4",
        extra: "lg:row-start-2 lg:row-end-3", comments: "lg:row-start-3 lg:row-end-5", side: "lg:row-start-4 lg:row-end-5",
    },
};

/**
 * 静的な HTML に焼く組み方。実際の高さは描くまで分からないので、写真の形と字の数から見積もる
 * （描いたあとに `PhotoPageClient` が測って直す。見積もりが合っていれば何も動かない）。
 * 数は幅 1280 の板の寸法: 写真の列 720、文の列 360
 */
export function guessPhotoColumns(p: {
    width?: number; height?: number; title: string; paragraphs: string[];
    /** 題の下の場所の行の数（撮影地、観光スポット） */
    placeRows: number; hasAuthorMore: boolean; hasCredit: boolean; hasInspired: boolean; chips: number; hasSong: boolean;
}): PhotoColumns {
    const lines = (text: string, size: number) => Math.max(1, Math.ceil((text.length * size) / 360));
    // 写真の下の操作の段（52）まで
    const photo = (p.width && p.height ? Math.min(660, (720 * p.height) / p.width) : 480) + 52;
    const info = lines(p.title, 26) * 32 + (p.placeRows > 0 ? 4 + p.placeRows * 44 : 0)
        + (p.paragraphs.length > 0 ? 16 + p.paragraphs.reduce((sum, t) => sum + lines(t, 15) * 26, 0) + (p.paragraphs.length - 1) * 12 : 0)
        + (p.hasCredit ? 28 : 0) + 64 + (p.hasAuthorMore ? 194 : 0) + (p.hasInspired ? 90 : 0);
    const extra = (p.chips > 0 ? 68 + Math.ceil(p.chips / 7) * 46 : 0) + (p.hasSong ? 148 : 0);
    return pickPhotoColumns({ photo, info, extra });
}
