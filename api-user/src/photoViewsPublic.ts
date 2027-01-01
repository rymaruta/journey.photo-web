import type { APIGatewayProxyHandlerV2 } from "aws-lambda";
import { UpdateCommand } from "@aws-sdk/lib-dynamodb";
import { ddb, PHOTOS_TABLE } from "./dynamodb";
import { getRow } from "./getRow";
import { jsonError } from "./http";
import { isLivePhoto, isPhotoId, ownerIdOf } from "./photoRow";
import { isRestrictedRow } from "./sanitize";

/** 写真を見た人の数の行（`photoViews.ts`）。ログイン中の人も、していない人も、ここに足す */
export const viewsId = (photoId: string) => `views#${photoId}`;

export const addOne = (photoId: string) => ddb.send(new UpdateCommand({
    TableName: PHOTOS_TABLE,
    Key: { id: viewsId(photoId) },
    UpdateExpression: "ADD n :one",
    ExpressionAttributeValues: { ":one": 1 },
}));

/** 自分で頁を開く検索や共有の機械（人ではない）。送る側（`lib/utils/photoView.ts`）でも `navigator.webdriver` を見る */
const BOT = /(?<!cu)bot|crawl|spider|slurp|headless|lighthouse|preview|facebookexternalhit/i;

/**
 * ログインしていない人が見た数（2027-01-02 owner「iOSとWeb足した数、会員とかは関係なし」）。
 *
 * 誰かを示す物は受け取らず、残さない。同じ人を2回数えないのは、送る側の控え（端末とブラウザの中）だけ。
 * だから端末を替えた人や、あとでログインした人は、もう1人と数える。数えるのは公開の写真だけ
 */
export const handler: APIGatewayProxyHandlerV2 = async (event) => {
    const photoId = event.pathParameters?.id;
    try {
        if (isPhotoId(photoId) && !BOT.test(event.headers?.["user-agent"] || "bot")) {
            const photo = await getRow(photoId, {
                fields: "src, published, story, userId, uploadedBy, audience",
            });
            if (isLivePhoto(photo) && !isRestrictedRow(photo) && ownerIdOf(photo)) await addOne(photoId);
        }
        return { statusCode: 204 };
    } catch (e) {
        console.error("photoViews error:", e);
        return jsonError(500, "記録に失敗しました");
    }
};
