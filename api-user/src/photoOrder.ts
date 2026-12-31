import type { APIGatewayProxyHandlerV2WithJWTAuthorizer } from "aws-lambda";
import { UpdateCommand } from "@aws-sdk/lib-dynamodb";
import { ddb, PHOTOS_TABLE } from "./dynamodb";
import { BAD_REQUEST_MESSAGE, getUserId, json, jsonError, NO_STORE, parseJsonObject } from "./http";
import { assertLiveCaller } from "./liveCaller";
import { isPhotoId } from "./photoVisibility";
import { isConditionFailed } from "./writeResult";

const MAX_ITEMS = 100;
const PARALLEL = 20;

/** `createdAt` と同じ形（ミリ秒つきの ISO）で、今より先でないこと。先の時刻は、あとの新しい投稿より前に居座る */
const isProfileAt = (v: unknown) =>
    typeof v === "string" && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(v)
    && !Number.isNaN(Date.parse(v)) && new Date(v).toISOString() === v && Date.parse(v) <= Date.now() + 60_000;
const isPostOrder = (v: unknown) => Number.isInteger(v) && (v as number) >= 0 && (v as number) <= 999;

/**
 * PUT /user/photos/order — 自分の写真の並び順（2026-12-30）。本文 `{ field, items: [{ id, value }] }`、応答 `{ saved }`。
 *
 * `profileAt` はプロフィールで `createdAt` の代わりに使う時刻、`postOrder` は同じ `groupId` の中の順。`null` で消す。
 * 値は写真の行に置く。順の一覧を別に持つと、見えない写真の id が他人に渡る。
 * `updatedAt` は変えない（編集の控えと再送の判定が動く）
 */
export const handler: APIGatewayProxyHandlerV2WithJWTAuthorizer = async (event) => {
    const me = getUserId(event);
    if (!me) return jsonError(401, "認証が必要です");
    const body = parseJsonObject(event.body);
    const field = body?.field;
    const items = body?.items as { id: string; value: unknown }[];
    const valid = field === "profileAt" ? isProfileAt : field === "postOrder" ? isPostOrder : null;
    if (!valid || !Array.isArray(items) || items.length === 0 || items.length > MAX_ITEMS
        || !items.every((i) => isPhotoId(i?.id) && (i.value === null || valid(i.value)))
        || new Set(items.map((i) => i.id)).size !== items.length) return jsonError(400, BAD_REQUEST_MESSAGE);

    const gone = await assertLiveCaller(me);
    if (gone) return gone;

    const save = async ({ id, value }: { id: string; value: unknown }): Promise<number> => {
        try {
            await ddb.send(new UpdateCommand({
                TableName: PHOTOS_TABLE,
                Key: { id },
                UpdateExpression: value === null ? "REMOVE #f" : "SET #f = :v",
                // 消えた写真の行を作り直さない。人の写真とストーリーには書かない
                ConditionExpression: "attribute_exists(src) AND attribute_not_exists(story)"
                    + " AND (userId = :u OR (attribute_not_exists(userId) AND uploadedBy = :u))",
                ExpressionAttributeNames: { "#f": field as string },
                ExpressionAttributeValues: { ":u": me, ...(value === null ? {} : { ":v": value }) },
            }));
            return 1;
        } catch (e) {
            if (isConditionFailed(e)) return 0;
            throw e;
        }
    };
    try {
        let saved = 0;
        for (let i = 0; i < items.length; i += PARALLEL) {
            for (const n of await Promise.all(items.slice(i, i + PARALLEL).map(save))) saved += n;
        }
        return json(200, { saved }, NO_STORE);
    } catch (e) {
        console.error("photoOrder error:", e);
        return jsonError(500, "並び順を保存できませんでした");
    }
};
