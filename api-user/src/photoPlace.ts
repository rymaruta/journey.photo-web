/**
 * 写真から撮影地の候補を返す口（ログインの口。別のスタック `serverless.trip-ai.yml`）。owner 承認 2026-12-26
 * （「アップロードされた画像を読み取って撮影地の候補をだして埋めてくれるような機能」「無料ユーザーでも使える機能にしたい」）。
 *
 *     POST /user/photo-place
 *     { "image": base64 の JPEG（EXIF を落とした物、長い辺 1024 まで、700KB まで）, "lang": "ja" | "en", "client"?: 読まない }
 *     → 200 { candidates: [{ name, nameEn, area, country, confidence: "high"|"mid" }], remaining: { day, month } }
 *           候補は自信の順に8つまで。分からなければ空。AI が答えられなかった回も空
 *     → 400 { code: "bad_request" | "bad_image" }  → 429 { code: "limit", reason: "day"|"month"|"userCost"|"global", quota }
 *     → 401・410（退会）は `tripAi.ts` と同じ
 *
 * - 上限は 1日20枚、月100枚（無料も Pro も同じ・同日 owner「１日マックス20枚月100枚がいい」）。無料の人も使える
 * - 額の止め（1人と全体）はほかの AI と同じ財布（`aiQuota.ts`）。呼ぶ前に多めに取り、呼んだあとで実際の量に直す
 * - **AI を呼んだ回は、答えが空でも、AI が落ちても1枚と数える。** 1枚の写真に AI は1回だけの決まりで、戻すと、AI が必ず
 *   落ちる画像を送り続けて上限をすり抜けられる。落ちた回は使った量が分からないので、先に取った額をそのまま残す
 * - 🔴 写真も答えも残さない。表に書くのは数と額だけ、記録に出すのも数だけ。例外は種類の名前だけを出す（文は出さない。中身が混じりうる）
 * - 🔴 位置、題、説明、名前は受け取らない（`image` と `lang` のほかの欄は読まない）
 */

import type { APIGatewayProxyHandlerV2WithJWTAuthorizer } from "aws-lambda";
import { BedrockRuntimeClient, ConverseCommand } from "@aws-sdk/client-bedrock-runtime";
import { decodeBody, getUserId, isAdmin, json, jsonError, NO_STORE_ANYWHERE, parseJsonObject } from "./http";
import { readLiveCaller } from "./liveCaller";
import { isPro } from "./badgeKeys";
import { limitReached, reserveUse, settleUse, viewOf } from "./aiQuota";
import { loadAiConfig } from "./aiConfig";
import { PHOTO_PLACE_MAX_BYTES, PHOTO_PLACE_TIMEOUT_MS, TRIP_AI_REGION, estimateCost, type TripAiTier } from "./tripAiConfig";
import { decodeImage } from "./photoPlaceJpeg";
import { photoPlaceRequest, readPlaces, replyText, type PlaceCandidate, type PlaceLang } from "./photoPlaceAi";

// 送り直さない（1枚に1回。送り直しは費用が見えないまま増える）
const bedrock = new BedrockRuntimeClient({ region: TRIP_AI_REGION, maxAttempts: 1 });

/** 本文の長さの上限（base64 は 4/3 倍。ほかの欄の分の余裕を足す） */
const BODY_MAX = Math.ceil((PHOTO_PLACE_MAX_BYTES * 4) / 3) + 2048;

const isLang = (v: unknown): v is PlaceLang => v === "ja" || v === "en";

export const handler: APIGatewayProxyHandlerV2WithJWTAuthorizer = async (event) => {
    const userId = getUserId(event);
    if (!userId) return jsonError(401, "認証が必要です");
    const live = await readLiveCaller(userId, ["supporter"]);
    if ("gone" in live) return live.gone;

    const text = decodeBody(event);
    const body = typeof text === "string" && text.length <= BODY_MAX ? parseJsonObject(text) : null;
    if (!body || !isLang(body.lang)) return jsonError(400, "形が正しくありません", "bad_request");
    const image = decodeImage(body.image);
    if (!image) return jsonError(400, "この写真は読めませんでした", "bad_image");

    const now = Date.now();
    try {
        await loadAiConfig(now);
        const tier: TripAiTier = isAdmin(event) ? "admin" : isPro(live.row, now) ? "pro" : "free";
        const got = await reserveUse(userId, tier, "photo", "server", now);
        const quota = viewOf(tier, "photo", got.row, 0, now);
        if (!got.ok) return limitReached(got.reason, quota);

        let candidates: PlaceCandidate[] = [];
        let spent = got.cost;
        const log: Record<string, unknown> = { photoPlace: true, tier };
        try {
            const res = await bedrock.send(new ConverseCommand(photoPlaceRequest(image.bytes, body.lang)), {
                abortSignal: AbortSignal.timeout(PHOTO_PLACE_TIMEOUT_MS),
            });
            candidates = readPlaces(replyText(res), body.lang);
            const { inputTokens, outputTokens } = res.usage ?? {};
            // 使った量が返らなければ、先に取った額のまま
            if (inputTokens) spent = estimateCost(inputTokens, outputTokens ?? 0);
            Object.assign(log, { in: inputTokens ?? null, out: outputTokens ?? null });
        } catch (e) {
            log.failed = (e as Error)?.name ?? "unknown";
        }
        console.log(JSON.stringify({ ...log, cost: spent, ms: Date.now() - now, candidates: candidates.length }));
        await settleUse(userId, now, got.cost, spent);
        return json(200, { candidates, remaining: { day: quota.day.remaining, month: quota.month.remaining } }, NO_STORE_ANYWHERE);
    } catch (e) {
        console.error("photoPlace: 失敗しました", (e as Error)?.name);
        return jsonError(500, "うまくいきませんでした。もう一度お試しください");
    }
};
