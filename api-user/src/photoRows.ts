/**
 * **写真（とストーリー）1件にぶら下がる行の鍵。** 消す口は全部これを使う（2026-12-30）:
 * 本人の削除（`photoUpdate.ts`）・退会（`account.ts`）・管理者の削除（`api/src/ddb-photos.ts`）。
 *
 * それぞれが鍵を書き並べていたので、足した種類（同行者 `companions#`・票 `storyvotes#`）が管理者の削除にだけ
 * 入っておらず、消した写真に「誰と行ったか」が残り続けた。どの行も写真の行からしか辿れないので、
 * **写真の行より先に消す**（逆だと、落ちた回に押し直す手がかりが無くなる）。
 *
 * - `comments#` コメント（本文と投稿者）
 * - `likers#` いいねした人の一覧
 * - `companions#` 一緒に行った人
 * - `views#` 見た人の数（`photoViews.ts`。見た印 `view#…` は一覧にできないので残る）
 * - `storyreplies#`・`storyvotes#` ストーリーの返信と票。写真には付かないが分けない
 *   （種類の判定が1か所ずれただけで本文が置き去りになる。無い行を消しても害は無い）
 *
 * 🔴 **消すと戻せない。** 足す・外すときは `photoRows.test.ts` の一覧も直す。
 * 鍵だけを持つ（DynamoDB は触らない）——管理APIは別の束ねで、つなぎ先を自分で持つため
 */
export const photoSideRowIds = (id: string): string[] => [
    `comments#${id}`, `likers#${id}`, `companions#${id}`, `views#${id}`, `storyreplies#${id}`, `storyvotes#${id}`,
];
