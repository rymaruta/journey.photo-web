/**
 * **プロフィールの行（users の `{ userId: <sub> }`）を部分更新するときは、版番号 `rev` を上げる**
 * （2026-12-04 判断・札 journey.photo-ios#828）。
 *
 * 行をまるごと置き直す側（`userProfile.ts` の保存・`badgeStore.ts`・`supporterStore.ts`）は、
 * 読んだ行の `rev` を条件にして置き直し、外れたら読み直して重ね直す。ところが部分更新が `rev` に
 * 触れないと、置き直す側は「読んだときから誰も書いていない」と読んで、**読んだ時点の古い姿で
 * 上書きする**——部分更新で書いた欄（外のアカウントの番号・解除の印など）が黙って消える。
 *
 * 部分更新の `UpdateExpression` の SET 節に `BUMP_REV` を足し、値に `BUMP_REV_VALUES` を混ぜる。
 * `rev` が無い古い行は 0 から数える（置き直す側の「`rev` が無い＝0」と同じ読み）。
 * 写しは `scripts/set-verified.js`（JavaScript の台本で、ここを読めない）。
 */
export const BUMP_REV = "rev = if_not_exists(rev, :revZero) + :revOne";
export const BUMP_REV_VALUES = { ":revZero": 0, ":revOne": 1 } as const;
