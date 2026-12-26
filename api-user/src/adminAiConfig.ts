import type { APIGatewayProxyHandlerV2WithJWTAuthorizer } from "aws-lambda";
import { PutCommand } from "@aws-sdk/lib-dynamodb";
import { ddb, PHOTOS_TABLE } from "./dynamodb";
import { BAD_REQUEST_MESSAGE, decodeBody, getUserId, isAdmin, json, jsonError, NO_STORE, parseJsonObject } from "./http";
import { assertLiveCaller } from "./liveCaller";
import {
    AI_CONFIG_ID, CACHE_MS, DAY_MAX, DEFAULT_AI_CONFIG, GLOBAL_CAP_MAX_YEN, MONTH_MAX, USER_CAP_MAX_YEN,
    loadAiConfig, parseAiConfig, setCurrentAiConfig, type AiConfig,
} from "./aiConfig";

/**
 * **管理画面の「AI の回数と金額」の口**（2026-12-21 ひゃんさん承認「まかせる」「進めていいよ」）。
 * 管理者（Cognito の `admin` の組。ひゃんさん1人）だけが読み書きできる。ほかの人には 404（口があることも見せない。`siteHero.ts` と同じ）。
 *
 *     GET /user/admin/ai-config   いまの設定と、決められる範囲と、既定の値
 *     PUT /user/admin/ai-config   設定を変える（全部の項目を送る。範囲の外が1つでもあれば 400 で何も変えない。
 *                                 写真の上限 `limits.photo` だけは、無ければ今の値を残す）
 *
 * 変えた値は、この Lambda ではすぐ、写真から撮影地を探す口（`photoPlace.ts`）では最大 `CACHE_MS`（1分）で効く。
 * 🔴 旅行プランと「AI に頼む」の口（`tripAi.ts`）には、いまは効いていない（`aiConfig.ts` の「どの口に効くか」）。
 * 持ち方と決められる範囲は `aiConfig.ts`。
 */

const bounds = {
    userCapMaxYen: USER_CAP_MAX_YEN,
    globalCapMaxYen: GLOBAL_CAP_MAX_YEN,
    dayMax: DAY_MAX,
    monthMax: MONTH_MAX,
    appliesWithinSeconds: CACHE_MS / 1000,
};

const view = (config: AiConfig) => ({ config, bounds, defaults: DEFAULT_AI_CONFIG });

export const handler: APIGatewayProxyHandlerV2WithJWTAuthorizer = async (event) => {
    const uid = getUserId(event);
    if (!uid) return jsonError(401, "認証が必要です");
    if (!isAdmin(event)) return jsonError(404, "見つかりません", "notFound");
    const gone = await assertLiveCaller(uid);
    if (gone) return gone;
    try {
        switch (event.routeKey) {
            case "GET /user/admin/ai-config": {
                const config = await loadAiConfig(Date.now(), true);
                return json(200, view(config), NO_STORE);
            }
            case "PUT /user/admin/ai-config": {
                const body = parseJsonObject(decodeBody(event));
                if (!body) return jsonError(400, BAD_REQUEST_MESSAGE, "bad_request");
                const parsed = parseAiConfig(body, await loadAiConfig(Date.now(), true));
                if (!parsed.ok) return jsonError(400, parsed.error, "out_of_range");
                const now = Date.now();
                await ddb.send(new PutCommand({
                    TableName: PHOTOS_TABLE,
                    Item: { id: AI_CONFIG_ID, ...parsed.config, updatedAt: new Date(now).toISOString(), updatedBy: uid },
                }));
                setCurrentAiConfig(parsed.config, now);
                return json(200, view(parsed.config), NO_STORE);
            }
            default:
                return jsonError(404, "見つかりません", "notFound");
        }
    } catch (e) {
        console.error("admin ai config failed:", e instanceof Error ? e.name : "unknown");
        return jsonError(500, "AI の設定を読み書きできませんでした");
    }
};
