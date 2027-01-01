import { createHash } from "node:crypto";
import type { APIGatewayProxyHandlerV2WithJWTAuthorizer } from "aws-lambda";
import { DeleteCommand, PutCommand, UpdateCommand } from "@aws-sdk/lib-dynamodb";
import { ddb, PHOTOS_TABLE } from "./dynamodb";
import { getRow } from "./getRow";
import { getUserId, json, jsonError, NO_STORE } from "./http";
import { isBlocked } from "./blockCheck";
import { assertLiveCaller } from "./liveCaller";
import { ownerIdOf } from "./photoRow";
import { isPhotoId, readVisiblePhoto } from "./photoVisibility";
import { definitelyNotApplied, wrote } from "./writeResult";

/**
 * 写真を見た人の数（2027-01-01 owner）。口の決まりは `docs/api-reference.md` の「写真を見た人の数」。
 *
 *   POST /user/photos/{id}/view   見たことを記録する（1人1回だけ数える）
 *   GET  /user/photos/{id}/views  人数（持ち主だけ）
 *
 * 行は2種類。写真の行には書かない（書くと索引にも書き込みが増え、写真の編集ともぶつかる）。
 *   - `view#<印>`      見た印。誰がどの写真を見たかを書かない（下の `viewMarkId`）。一覧にできないので、写真の削除や退会でも残る
 *   - `views#<写真ID>` 人数 `n`。写真と一緒に消す（`photoRows.ts`）
 *
 * 誰が見たかは、持ち主にも返さない。記録（ログ）にも書かない
 */
export const viewsId = (photoId: string) => `views#${photoId}`;

/**
 * 見た印の id。写真 id と利用者 id の SHA-256 の頭22字（base64url、132 ビット）。表を読んでも、誰の印かは出てこない。
 * 印は消えずに増え続け、表を全部読む所（サイトの作り直し、管理の一覧、行きたいの掃除）の費用に効くので短くする。
 * **出したあとは作り方を変えない**（変えると、もう見た人をもう1人と数える）。
 * 🔴 **匿名ではない。** 両方の id を知っていれば同じ計算で確かめられる。プライバシーポリシーの第5節にもそう書いてある
 */
export const viewMarkId = (photoId: string, uid: string) =>
    `view#${createHash("sha256").update(`${photoId}#${uid}`).digest("base64url").slice(0, 22)}`;

/**
 * 見たことを1人1回だけ数える。見られない写真、自分の写真、ブロックの間柄では何もしない。
 *
 * 印 → 数の順に書く（逆だと、印を書けなかった回に二重に数える）。1つの取引にはしない（書き込みの費用が倍になる）。
 * 数を書けたか分からない失敗では印を残す。1人少なくなることはあるが、多くはならない側に倒す
 */
async function countView(photoId: string, uid: string): Promise<void> {
    const photo = await readVisiblePhoto(photoId, uid);
    const owner = ownerIdOf(photo);
    if (!owner || owner === uid || await isBlocked(uid, owner)) return;

    const mark = { id: viewMarkId(photoId, uid) };
    if (!await wrote(ddb.send(new PutCommand({
        TableName: PHOTOS_TABLE, Item: mark, ConditionExpression: "attribute_not_exists(id)",
    })))) return;
    try {
        await ddb.send(new UpdateCommand({
            TableName: PHOTOS_TABLE,
            Key: { id: viewsId(photoId) },
            UpdateExpression: "ADD n :one",
            ExpressionAttributeValues: { ":one": 1 },
        }));
    } catch (e) {
        if (definitelyNotApplied(e)) {
            await ddb.send(new DeleteCommand({ TableName: PHOTOS_TABLE, Key: mark }))
                .catch((err) => console.error("photoViews: 見た印を戻せませんでした:", err));
        }
        throw e;
    }
}

/** 人数。持ち主でない、無い写真、ストーリーはどれも同じ 404 */
async function readViews(photoId: string, uid: string) {
    const photo = await getRow<{ userId?: unknown; uploadedBy?: unknown; src?: unknown; story?: unknown }>(photoId, {
        fields: "userId, uploadedBy, src, story",
    });
    if (!photo?.src || photo.story === true || ownerIdOf(photo) !== uid) return jsonError(404, "写真が見つかりません");
    const n = (await getRow<{ n?: unknown }>(viewsId(photoId), { fields: "n" }))?.n;
    return json(200, { count: typeof n === "number" && n > 0 ? n : 0 }, NO_STORE);
}

export const handler: APIGatewayProxyHandlerV2WithJWTAuthorizer = async (event) => {
    const uid = getUserId(event);
    if (!uid) return jsonError(401, "認証が必要です");
    const photoId = event.pathParameters?.id;
    const write = event.routeKey === "POST /user/photos/{id}/view";
    try {
        if (!write) return isPhotoId(photoId) ? await readViews(photoId, uid) : jsonError(404, "写真が見つかりません");
        // もう見た人は、印を1回読むだけで終わる（いちばん多い回）
        if (isPhotoId(photoId) && !await getRow(viewMarkId(photoId, uid))) {
            // 退会した本人（期限内のトークン）に書かせない（`liveCaller.ts`）
            const gone = await assertLiveCaller(uid);
            if (gone) return gone;
            await countView(photoId, uid);
        }
        // 数えたかどうかも、数えなかった理由も言わない
        return { statusCode: 204 };
    } catch (e) {
        console.error("photoViews error:", e);
        return jsonError(500, write ? "記録に失敗しました" : "取得に失敗しました");
    }
};
