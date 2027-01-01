import type { APIGatewayProxyHandlerV2 } from "aws-lambda";
import { createHmac, hkdfSync, timingSafeEqual, type KeyObject } from "node:crypto";
import { isBlocked } from "./blockCheck";
import { isDaily } from "./dailyKind";
import { getPhotoById } from "./ddb-photos";
import { PHOTOS_TABLE } from "./dynamodb";
import { getUserId, json, jsonError, NO_STORE_ANYWHERE, parseJsonObject, type AuthedEvent } from "./http";
import { assertLiveCaller } from "./liveCaller";
import { loadKey, mapkitConfigFromEnv, takeIpSlot } from "./mapkitToken";
import { isLivePhoto, ownerIdOf } from "./photoRow";
import { isRestrictedRow } from "./sanitize";
import { errName } from "./writeResult";

/**
 * 旅の一冊のリンクの印（2027-01-01 owner「旅の一冊は本人だけのもの。本人が送ったものだけ、リンクで人が開ける」）。
 *
 *   POST /user/trip-link { photoId }   本人が送るとき。印 `{ seal }` を返す
 *   GET  /trip-link?id=&p=&t=          開く人。通れば `{ ok: true }`、だめなら 404
 *   GET  /user/trip-link?id=&p=&t=     同じ（ログイン中。ブロックの間柄なら 404）
 *
 * 印は（本人の uid、写真の id）の HMAC で、どこにも保存しない。だから1つずつ取り消すことはできず、
 * 写真を非公開にする・消す・日常へ移すと開けなくなる。
 *
 * 鍵は増やさず、SSM にある Apple の地図の鍵から HKDF で別の鍵を作る。使い道の名前と表の名前（環境）を混ぜるので、
 * 地図のトークンとも、もう片方の環境とも混ざらない。🔴 **地図の鍵を入れ替えると、前に送ったリンクは全部開けなくなる**
 */

/** 同じ回線（IPv6 は /64）から1分に受ける数。温まった関数ごとの目安 */
export const PER_IP_PER_MINUTE = 60;

const text = (v: unknown) => (typeof v === "string" && v.length <= 128 ? v : "");

export function sealOf(key: KeyObject, userId: string, photoId: string): string {
    // 鍵の数（d）から作る。PEM の書き方（改行など）が違っても同じ印になる
    const secret = Buffer.from(key.export({ format: "jwk" }).d!, "base64url");
    const sub = hkdfSync("sha256", secret, "", `journey-photo/trip-link/v1/${PHOTOS_TABLE}`, 32);
    return createHmac("sha256", Buffer.from(sub)).update(JSON.stringify([userId, photoId])).digest("base64url");
}

function sameSeal(a: string, b: string): boolean {
    const [x, y] = [Buffer.from(a), Buffer.from(b)];
    return x.length === y.length && timingSafeEqual(x, y);
}

/** その人の、全体に公開した旅の写真か（下書き、公開範囲を絞った物、ストーリー、日常は違う） */
async function isPublicTripPhoto(photoId: string, owner: string): Promise<boolean> {
    const row = await getPhotoById(photoId);
    return isLivePhoto(row) && !isRestrictedRow(row as { audience?: unknown }) && !isDaily(row) && ownerIdOf(row) === owner;
}

const reply = (body: unknown) => json(200, body, NO_STORE_ANYWHERE);
/** 断る答えは1つ。印が違うのか、写真が無いのか、ブロックなのかを教えない */
const none = () => {
    const res = jsonError(404, "この一冊は見られません");
    return { ...res, headers: { ...res.headers, ...NO_STORE_ANYWHERE } };
};

export const handler: APIGatewayProxyHandlerV2 = async (event) => {
    const isPublic = event.routeKey === "GET /trip-link";
    const me = isPublic ? "" : getUserId(event as unknown as AuthedEvent);
    if (!isPublic && !me) return jsonError(401, "認証が必要です");
    if (!takeIpSlot(event.requestContext.http.sourceIp, PER_IP_PER_MINUTE, Date.now())) {
        return jsonError(429, "しばらく待ってから、もう一度お試しください");
    }
    try {
        const key = (await loadKey(mapkitConfigFromEnv(), Date.now()))?.key;
        if (!key) return jsonError(503, "いまは確かめられません。もう一度お試しください");

        if (event.routeKey === "POST /user/trip-link") {
            const gone = await assertLiveCaller(me);
            if (gone) return gone;
            const photoId = text(parseJsonObject(event.body)?.photoId);
            if (!(await isPublicTripPhoto(photoId, me))) return none();
            return reply({ seal: sealOf(key, me, photoId) });
        }

        const q = event.queryStringParameters ?? {};
        const [owner, photoId] = [text(q.id), text(q.p)];
        // 印を先に見る。印の無い人の問い合わせでは表を読まない
        if (!sameSeal(text(q.t), sealOf(key, owner, photoId))) return none();
        if (!(await isPublicTripPhoto(photoId, owner))) return none();
        if (me && (await Promise.all([isBlocked(owner, me), isBlocked(me, owner)])).some(Boolean)) return none();
        return reply({ ok: true });
    } catch (e) {
        console.error("tripLink error:", errName(e));
        return jsonError(500, "いまは確かめられません。もう一度お試しください");
    }
};
