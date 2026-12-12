import type { APIGatewayProxyHandlerV2WithJWTAuthorizer } from "aws-lambda";
import { GetCommand, UpdateCommand } from "@aws-sdk/lib-dynamodb";
import { ddb, PHOTOS_TABLE } from "./dynamodb";
import { getUserId, jsonError, json, NO_STORE } from "./http";
import { isBlocked } from "./blockCheck";
import { canViewPhoto } from "./restrictedFeed";
import { assertLiveCaller } from "./liveCaller";
import { COMMENT_ID_RE, ITEM_BUDGET_BYTES, commentsId, likersOf, readComments, type Comment } from "./comments";

// コメントにいいね（2026-12-12・インスタのように、写真のコメント1件ずつに付ける）。
//
// 🔴 **置き場は、今あるコメントの行の中。** `comments#<写真ID>` の `items[]` の要素に
// `likedBy`（いいねした人の id の list）を足した。既にある行の種類に新しい欄を足しただけで、
// 表・索引（GSI）・TTL は足していない。こうした理由:
//   - 一覧を読む口は今までどおり GetItem 1回。数と「自分が押したか」を、別の行を引かずに出せる
//   - コメントを消す（`deleteComment` の添字の REMOVE）・写真を消す（`comments#` ごと消す）と、
//     いいねも一緒に消える。掃除の役を新しく作らなくてよい
//   - 数（`likeCount`）は持たず、一覧の長さから出す。数と一覧が食い違うことが無い
//
// 書き方は `scrubCommentNotifText`（`notify.ts`）と同じ。読んだ添字の要素に1回の UpdateItem で書き、
// 「その添字が今も同じコメントであること」を条件に付ける。外れたら（同時に別のコメントが消えて
// 添字がずれた）読み直して、数回までやり直す。
//
// 一覧は string set ではなく list にした。DynamoDB の ADD・DELETE（set の足し引き）は
// 入れ子の場所には使えない。list なら `list_append` と `contains`（重ねて足さない条件）と
// 添字の REMOVE で、どれも1回の書き込みで済む。読む側も、JSON にそのまま直せる
// （set は JS の Set で返り、`JSON.stringify` が `{}` にしてしまう）。
//
// **知らせは送らない**（ベルを静かに保つ。種類も足さない・2026-12-12 判断）。
//
// 残るずれ（承知のうえ）:
//   - 退会した人の id は一覧に残り、数に入ったまま。人ごとの索引が無いので、退会で全部の写真を
//     探すには表を丸ごと読むことになる（コメント本文の写しと同じ扱い・`account.ts` の「v1 スコープ外」）。
//     読むたびに伏せるのも、一覧の人数ぶん users を引くので重い。画面へ返すのは数と2つの印だけで、
//     id も名前も出さないので、退会した人が誰かは漏れない
//   - コメントの輪が溢れて切り詰める回（`postComment`）は、読んだ一覧を丸ごと書き戻す。
//     その数ミリ秒の間に付いたいいねは消えることがある（溢れたときだけ・押し直せば付く）
//   - 1件のコメントの行（`comments#`）の大きさにいいねも入る。入らなくなったら新しいコメントは
//     古い方から落とす（今までの `overBudgetCount` の決まりのまま）。いいね自体も、入らない回は断る

/** 1件のコメントに付けられるいいねの上限（id 1つ 40 バイト前後なので、1件あたり最大 20KB ほど） */
export const COMMENT_LIKES_MAX = 500;
/** 添字がずれたときの読み直しの回数（`deleteComment` と同じ） */
const LIKE_RETRIES = 3;

type PhotoRow = {
    src?: unknown; published?: unknown; story?: unknown; userId?: unknown; uploadedBy?: unknown; audience?: unknown;
};

/** 写真を読む。下書き・ストーリー・不在は null（`commentsResponse` と同じ判定） */
async function readLivePhoto(photoId: string): Promise<PhotoRow | null> {
    const res = await ddb.send(new GetCommand({ TableName: PHOTOS_TABLE, Key: { id: photoId } }));
    const photo = res.Item as PhotoRow | undefined;
    if (!photo?.src || photo.published === false || photo.story === true) return null;
    return photo;
}

const ownerOf = (photo: PhotoRow): string | undefined => {
    const raw = photo.userId ?? photo.uploadedBy;
    return raw ? String(raw) : undefined;
};

/** 道の値を読む。形の違う値は null */
function readParams(event: Parameters<APIGatewayProxyHandlerV2WithJWTAuthorizer>[0]) {
    const uid = getUserId(event);
    const photoId = event.pathParameters?.id;
    const commentId = event.pathParameters?.commentId;
    if (!uid || !photoId || !commentId || !COMMENT_ID_RE.test(commentId)) return null;
    return { uid, photoId, commentId };
}

const isConditionFailed = (e: unknown) => (e as { name?: string }).name === "ConditionalCheckFailedException";
const backoff = (attempt: number) => new Promise((r) => setTimeout(r, 10 * 2 ** attempt + Math.random() * 10));

const sizeOf = (items: readonly Comment[]) => Buffer.byteLength(JSON.stringify(items), "utf8");

/**
 * POST /user/comments/{id}/{commentId}/like — コメントにいいね（認証必要・何度押しても同じ）。
 * 応答は `{ liked: true, likeCount }`。
 *
 * 断るとき（どれも 404。ブロックを「ブロックされています」と言うと相手の操作を教える）:
 *   - 写真が見られない（不在・下書き・ストーリー・公開範囲の外）
 *   - 写真の持ち主にブロックされている（`postComment` と同じ）
 *   - コメントが無い、またはコメントを書いた人とどちらかの向きでブロックの関係がある
 */
export const likeComment: APIGatewayProxyHandlerV2WithJWTAuthorizer = async (event) => {
    const p = readParams(event);
    if (!p) return jsonError(400, "不正なリクエスト");
    const { uid, photoId, commentId } = p;

    try {
        const photo = await readLivePhoto(photoId);
        if (!photo || !await canViewPhoto(photo, uid)) return jsonError(404, "写真が見つかりません");
        const owner = ownerOf(photo);
        if (owner && owner !== uid && await isBlocked(owner, uid)) return jsonError(404, "写真が見つかりません");

        // 退会した本人（期限内のトークン）に書かせない（`liveCaller.ts`）。ここより上は読むだけ
        const gone = await assertLiveCaller(uid);
        if (gone) return gone;

        let checkedAuthor = false;
        for (let attempt = 0; attempt <= LIKE_RETRIES; attempt++) {
            if (attempt > 0) await backoff(attempt - 1);
            const all = await readComments(photoId, attempt > 0);
            const index = all.findIndex((c) => c.id === commentId);
            if (index < 0) return jsonError(404, "コメントが見つかりません");
            const target = all[index];
            if (!checkedAuthor) {
                const author = typeof target.uid === "string" ? target.uid : "";
                if (author && author !== uid) {
                    const [a, b] = await Promise.all([isBlocked(author, uid), isBlocked(uid, author)]);
                    if (a || b) return jsonError(404, "コメントが見つかりません");
                }
                checkedAuthor = true;
            }
            const likers = likersOf(target);
            // 押し済みなら何もしない（何度押しても同じ）
            if (likers.includes(uid)) return json(200, { liked: true, likeCount: likers.length }, NO_STORE);
            if (likers.length >= COMMENT_LIKES_MAX) {
                return jsonError(429, "このコメントにはこれ以上いいねできません");
            }
            // 行が DynamoDB の上限（400KB）を超えると、その写真のコメントの書き込みが全部落ちる。
            // 入らない回は書かずに断る（`overBudgetCount` と同じ物差し）
            if (sizeOf(all) + Buffer.byteLength(JSON.stringify(uid), "utf8") + 1 > ITEM_BUDGET_BYTES) {
                return jsonError(429, "このコメントにはこれ以上いいねできません");
            }
            try {
                await ddb.send(new UpdateCommand({
                    TableName: PHOTOS_TABLE,
                    Key: { id: commentsId(photoId) },
                    UpdateExpression: `SET #items[${index}].#likedBy = list_append(if_not_exists(#items[${index}].#likedBy, :empty), :me)`,
                    // 添字が今も同じコメントで、まだ押していなくて、上限に届いていないときだけ足す
                    ConditionExpression:
                        `#items[${index}].id = :cid AND NOT contains(#items[${index}].#likedBy, :uid)`
                        + ` AND (attribute_not_exists(#items[${index}].#likedBy) OR size(#items[${index}].#likedBy) < :max)`,
                    ExpressionAttributeNames: { "#items": "items", "#likedBy": "likedBy" },
                    ExpressionAttributeValues: {
                        ":cid": commentId, ":uid": uid, ":me": [uid], ":empty": [], ":max": COMMENT_LIKES_MAX,
                    },
                }));
                return json(200, { liked: true, likeCount: likers.length + 1 }, NO_STORE);
            } catch (e) {
                if (!isConditionFailed(e)) throw e;
                // 添字がずれた・同時に押していた・上限に届いた。強い読みで読み直して見分ける
            }
        }
        return jsonError(409, "混み合っています。もう一度お試しください");
    } catch (e) {
        console.error("likeComment error:", e);
        return jsonError(500, "いいねに失敗しました");
    }
};

/**
 * DELETE /user/comments/{id}/{commentId}/like — コメントのいいねを外す（認証必要・何度押しても同じ）。
 * 応答は `{ liked: false, likeCount }`。
 *
 * **自分のいいねを外すことは、ブロックの関係があっても、写真が公開範囲の外になっても通す**
 * （写真のいいねを外す `unlikePhoto` と同じ考え。自分が付けた物を取り下げられないのは困る）。
 * ただし写真が見られない相手には、外したあとも数を返さず 404 にする（`unlikePhoto` と同じ）。
 * 写真が無い・下書き・ストーリー、コメントが無いときは 404
 */
export const unlikeComment: APIGatewayProxyHandlerV2WithJWTAuthorizer = async (event) => {
    const p = readParams(event);
    if (!p) return jsonError(400, "不正なリクエスト");
    const { uid, photoId, commentId } = p;

    try {
        const photo = await readLivePhoto(photoId);
        if (!photo) return jsonError(404, "写真が見つかりません");

        let likeCount: number | undefined;
        for (let attempt = 0; attempt <= LIKE_RETRIES && likeCount === undefined; attempt++) {
            if (attempt > 0) await backoff(attempt - 1);
            const all = await readComments(photoId, attempt > 0);
            const index = all.findIndex((c) => c.id === commentId);
            if (index < 0) return jsonError(404, "コメントが見つかりません");
            const likers = Array.isArray(all[index].likedBy) ? all[index].likedBy! : [];
            const at = likers.indexOf(uid);
            // 押していなければ何もしない（何度押しても同じ）
            if (at < 0) {
                likeCount = likersOf(all[index]).length;
                break;
            }
            try {
                await ddb.send(new UpdateCommand({
                    TableName: PHOTOS_TABLE,
                    Key: { id: commentsId(photoId) },
                    UpdateExpression: `REMOVE #items[${index}].#likedBy[${at}]`,
                    // 添字が今も同じコメントで、一覧の同じ場所が今も自分のときだけ外す
                    ConditionExpression: `#items[${index}].id = :cid AND #items[${index}].#likedBy[${at}] = :uid`,
                    ExpressionAttributeNames: { "#items": "items", "#likedBy": "likedBy" },
                    ExpressionAttributeValues: { ":cid": commentId, ":uid": uid },
                }));
                likeCount = Math.max(0, likersOf(all[index]).length - 1);
            } catch (e) {
                if (!isConditionFailed(e)) throw e;
                // 添字がずれた（同時に別のコメントやいいねが外れた）。読み直してやり直す
            }
        }
        if (likeCount === undefined) return jsonError(409, "混み合っています。もう一度お試しください");
        // 外せたあとで、数を見せてよい相手かを見る（公開範囲の外なら数を返さない）
        if (!await canViewPhoto(photo, uid)) return jsonError(404, "写真が見つかりません");
        return json(200, { liked: false, likeCount }, NO_STORE);
    } catch (e) {
        console.error("unlikeComment error:", e);
        return jsonError(500, "いいねの取り消しに失敗しました");
    }
};
