/**
 * 人の頁とマイページの「数字の行」（投稿、フォロワー、フォロー中）の字（板 People_profile / Mypage_own・2026-12-26）。
 * 数 17/24 semibold の等幅数字が上、名前 12/16 text-3 が下、左寄せ、区切りの線なし、押せる高さ 44。
 *
 * **2つのファイルが同じ数字を持たないように、ここ1つから読む。** 数字の行は `app/users/UserProfileClient.tsx`
 * （投稿のセル）と `app/components/FollowButton.tsx`（フォロワー、フォロー中）に分かれていて、
 * 片方だけ直すと同じ行の中で字の大きさが割れる。
 */
export const STAT_NUMBER_CLASS = "block text-lg leading-6 font-semibold tabular-nums text-white";
export const STAT_LABEL_CLASS = "block text-xs text-text-3 whitespace-nowrap";
export const STAT_CELL_CLASS = "flex flex-col justify-center text-left min-h-[44px]";
/** 大きい数（人の頁の旅の記録の距離・iOS `JPTypeScale.figureLarge` 28） */
export const STAT_FIGURE_LARGE_PX = 28;
