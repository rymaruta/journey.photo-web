// lib/data/descriptionTrial.ts
//
// **検索の説明文（meta description）の小さな実験**（2026-12-22・札 #987）。
//
// 順位は上の方なのに押されていない5ページだけ、説明の頭をここの文に替える。ほかの頁の決まりは変えない。
// 頭に置くのは、台帳（`content/spots.json`）の撮り方のこつ（`compositionTips`）にあることだけ。
// 言い換えの元は試験（`descriptionTrial.test.ts`）が台帳と突き合わせる。日付で古くなることは書かない。
//
// 使うのは `spotPageDescription`（観光スポットの頁）と `themeDescription`（テーマの頁）の2か所。
// **やめるとき**: このファイルと試験を消し、その2か所の `descriptionTrialHead` の分岐を消す

/** 「・」を含む外国の名前。文の中の区切りと見分けるため、名前だけを分けて書く（`wordingRules.test.tsx` の表に載せた名前） */
const MOUNT_AUGUSTUS = "マウント・オーガスタス";
const SKELLIG_MICHAEL = "シュケリッグ・ヴィヒル";

/** 頁の道 → 説明の頭（1〜2文・句点で終える） */
export const DESCRIPTION_TRIAL: Readonly<Record<string, string>> = {
    "/spots/mount-augustus": `オーストラリアの${MOUNT_AUGUSTUS}。朝日や夕日で赤く染まる岩を、離れた展望地から望遠で撮ります。`,
    "/spots/theme/old-townscapes/it": "アルベロベッロは円錐形の屋根が重なって見える角度で、ポジターノは浜の端から崖の家並みを縦に重ねて撮ります。",
    "/spots/theme/islands/ie": `${SKELLIG_MICHAEL}は島へ向かう船の上から二つの峰を、アラン諸島は高いところから石垣の格子模様を撮ります。`,
    "/spots/theme/islands/us": "アルカトラズ島はフェリーの甲板から島と灯台を正面に、チャネル諸島は崖の上の道から入り江を見下ろして撮ります。",
    "/spots/theme/mountains/us": "ハーフドームはヨセミテ渓谷の側から半球を割ったような形を、デビルスタワーは朝夕の斜光で縦の陰影を撮ります。",
};

/** 実験の頁なら説明の頭。ほかの頁は undefined（今までの決まりのまま） */
export function descriptionTrialHead(path: string): string | undefined {
    return Object.hasOwn(DESCRIPTION_TRIAL, path) ? DESCRIPTION_TRIAL[path] : undefined;
}
