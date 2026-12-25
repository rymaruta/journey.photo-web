import type { APIGatewayProxyHandlerV2WithJWTAuthorizer } from "aws-lambda";
import { GetCommand } from "@aws-sdk/lib-dynamodb";
import { ddb, PHOTOS_TABLE } from "./dynamodb";
import { getUserId, jsonError, json, NO_STORE } from "./http";
import { updateUserList, readUserList } from "./userList";
import { lookupListIdentity, deletedAmong } from "./notify";
import { hiddenUserIds } from "./blockCheck";
import { isUserId } from "./userId";

// 「この写真にいいねした人」の一覧（2026-12-19 アプリの板「最高の案」の案5・journey.photo-ios）。
//
// **いいねの印（`like#<写真ID>#<人>`）だけでは一覧を作れない。** このテーブルにソートキーは無いので、
// 前方一致で列挙できず、全表 Scan しか手が無い（`likes.ts` の `likes#<uid>` と同じ事情）。
// だから写真ごとに1行（`likers#<写真ID>`、新しい順の人の id のリスト＋`rev`）を持つ。
// 新しい表も GSI も足さない。書き方は `userList.ts`（`following#`・`followers#`・`likes#` と同じ規則）。
//
// - **この行の `uid` は写真の id**（人ではない）。`updateUserList` が必ず書く欄なので、行の主＝写真を入れる。
//   `uid` で行を絞る処理は無い（2026-12-19 に grep で確かめた）
// - **この行を始める前のいいねは入っていない。** 印からは引けない（全表 Scan が要る）ので、
//   一覧は「この仕組みを入れたあとに押されたいいね」から。数（写真の `likes`）との差は画面が「ほか N人」と言う
// - 読めるのは**写真の持ち主だけ**（`getPhotoLikers`）。他人には存在も言わない（404）

export const likersId = (photoId: string) => `likers#${photoId}`;

/** 一覧に残す上限。溢れるのは古い方（いいね済みかどうかは印が決めるので、溢れても判定は変わらない） */
const LIKERS_MAX = 1000;
/** 1回に返す人数（名前を1人ずつ引くので、フォロー一覧の `FOLLOWING_PAGE` と同じ 50） */
export const LIKERS_PAGE = 50;

/**
 * 一覧を書き換える。**失敗しても、いいねそのものは失敗させない**（`likes.ts` の `noteLiked` と同じ判断）。
 * いいねの本体は印と数と通知で、この行は持ち主が見る表示用の索引
 */
export async function noteLiker(photoId: string, userId: string, add: boolean): Promise<void> {
    try {
        await updateUserList(likersId(photoId), photoId, LIKERS_MAX, (list) => {
            if (add) {
                if (list.includes(userId)) return null;
                list.unshift(userId);
                return list;
            }
            const next = list.filter((x) => x !== userId);
            return next.length === list.length ? null : next;
        });
    } catch (e) {
        console.warn(`likers#${photoId} の一覧を更新できませんでした（いいね自体は成功）:`, e);
    }
}

/** `?offset=` を読む。数でない・負・大きすぎる値は 0 に倒す */
export function readOffset(raw: string | undefined): number {
    if (!raw || !/^\d{1,4}$/.test(raw)) return 0;
    const n = Number(raw);
    return n < LIKERS_MAX ? n : 0;
}

/**
 * GET /user/photos/{id}/likers — 自分の写真にいいねした人（新しい順・50人ずつ・`?offset=`）。
 *
 * 応答はフォロー一覧（`getUserFollowers`）と同じ形: `{ users: [{ id, name?, username? } | { id, deleted: true }],
 * total, listed }`。`total` は写真のいいねの数（`likes`）、`listed` は一覧に入っている人数（ブロックを落としたあと）。
 * 画面は `total - listed` を「この一覧を始める前のいいね」として扱う。
 *
 * - **持ち主でなければ 404**（写真が無い、ストーリー、他人の写真を区別しない）。持ち主は `userId ?? uploadedBy`
 * - 持ち主がブロックした人、持ち主をブロックした人は出さない（`hiddenUserIds`。読めなければ落とさずに出す——
 *   持ち主本人にしか見えない一覧なので、フォロー一覧と同じ倒し方）
 * - 退会した人は名前ではなく印（`deleted: true`。フォロー一覧と同じ）
 */
export const getPhotoLikers: APIGatewayProxyHandlerV2WithJWTAuthorizer = async (event) => {
    const me = getUserId(event);
    const photoId = event.pathParameters?.id;
    if (!me || !photoId || photoId.length > 128 || photoId.includes("#")) return jsonError(400, "不正なリクエスト");
    try {
        const got = await ddb.send(new GetCommand({
            TableName: PHOTOS_TABLE,
            Key: { id: photoId },
            ProjectionExpression: "userId, uploadedBy, src, story, likes",
        }));
        const photo = got.Item as { userId?: unknown; uploadedBy?: unknown; src?: unknown; story?: unknown; likes?: unknown } | undefined;
        const owner = photo?.userId ?? photo?.uploadedBy;
        if (!photo?.src || photo.story === true || typeof owner !== "string" || owner !== me) {
            return jsonError(404, "写真が見つかりません");
        }
        const [list, hidden] = await Promise.all([
            readUserList(likersId(photoId), isUserId, `likers#${photoId}`),
            hiddenUserIds(me).catch((e: unknown) => {
                console.error("getPhotoLikers: ブロック一覧を読めませんでした:", e);
                return new Set<string>();
            }),
        ]);
        // 自分のいいねは一覧に出さない（自分の写真に自分で押した回）
        const visible = list.filter((id) => id !== me && !hidden.has(id));
        const offset = readOffset(event.queryStringParameters?.offset);
        const page = visible.slice(offset, offset + LIKERS_PAGE);
        const gone = page.length > 0 ? (await deletedAmong(page)).deleted : new Set<string>();
        const users = await Promise.all(page.map(async (id) => {
            if (gone.has(id)) return { id, deleted: true };
            return { id, ...(await lookupListIdentity(id)) };
        }));
        // 数（`likes`）からは、一覧から落とした分（自分・ブロックの関係）も引く。引かないと画面の
        // 「ほか N人」に、出さないと決めた人が混ざる
        const likes = typeof photo.likes === "number" && photo.likes > 0 ? photo.likes : 0;
        const total = Math.max(likes - (list.length - visible.length), visible.length);
        return json(200, { users, total, listed: visible.length }, NO_STORE);
    } catch (e) {
        console.error("getPhotoLikers error:", e);
        return jsonError(500, "取得に失敗しました");
    }
};
