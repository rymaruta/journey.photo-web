/**
 * **Apple の地図（MapKit JS）のトークンの口**（札 journey.photo-ios#798・2026-12-02 owner「Web でも Apple の地図を使う」
 * 「無料の範囲のみで絶対に課金されないように制御したい」）。`GET /mapkit/token`・ログインしていない人にも出す。
 *
 * ## 無料の範囲と、こちらの上限
 *
 * Apple の無料の範囲は 1日に地図の表示（map views）250,000 回・呼び出し（service calls）25,000 回
 * （Apple Developer Program の登録ごと・https://developer.apple.com/maps/web/ ）。
 *
 *   - **呼び出しは 0 回にする。** Web は地図を描くだけで、検索・住所を引く機能を読み込まない
 *     （`lib/map/mapkitLoader.ts` は `services` の部品を読まない。試験で守る）
 *   - **地図の表示は、こちらで 1日 `MAPKIT_DAILY_TOKEN_CAP`（10,000・無料の 4%・2026-12-02 owner「上限今は1万とかでいいかも」）
 *     までにする。** 費用を小さく保つため。上げるのは owner が決める。届いたら、その日は
 *     トークンを出さず「予備の地図」の印を返す。Web はそれを見て予備の地図（MapLibre と OpenFreeMap）で描く
 *
 * 2026-12-02 判断（**日の区切りのずれ**・確かめ役の指摘 A）: こちらは**日本時間の日**で数える。Apple の「1日」の区切りが
 * どこか（UTC か、米国の時間か）は公開されていない。区切りがずれると、Apple の1日の中にこちらの2日がまたがり、
 * **最大で上限の2倍**まで出しうる。上限 10,000 なら最大 20,000 で、無料の範囲（250,000）の 8%。
 * 設定を間違えたときの最後の止め（`MAX_DAILY_CAP`）も、2倍しても無料の範囲に収まる 125,000（250,000 の半分）にしてある。
 * 上限に届いた日は、関数の中に「この日はもう上限」の印を持ち、表を読み書きしない（`exhaustedDate`）。
 * Web もその答えを受けたら、その日（日本時間）のうちは取りに来ない（`lib/map/mapkitToken.ts`）
 *
 * 2026-12-02 判断: **トークンの数 ≥ 地図の表示の数**にして数える。Web は地図を1つ作るたびに、ここへ1回取りに来る
 * （`lib/map/mapkitToken.ts`。同じ頁の中では作り直さないので、表示1回につき1回）。期限（30 分）までは同じトークンを
 * 使い回し、切れたときに MapKit JS が取り直すぶんは、さらに数が増える側に倒れる。こうすると数えた数が Apple の数え方
 * （地図を作った回数）より少なく出ることはない。
 *
 * ## 数える行（photos 表。表と GSI は増やさない・owner 承認 2026-12-02）
 *
 *     `mapkit#<日本時間の日付>`   n: その日に出したトークンの数 / ttl: 期限（秒） / updatedAt
 *
 * 2026-12-02 判断: 置き場は **photos 表**。回数の上限を数える前例（AI の回数 `aiQuota.ts` の `aiuse#…`、意見箱の
 * `feedbackday#…`、みんなの「行きたい」の `spotwant…`）が全部この表の1行で、IAM も「鍵の頭」で絞れる
 * （`serverless.mapkit.yml` の役は `mapkit#*` の行しか書けない）。users 表は人の行の表なので混ぜない。
 * 🔴 `userId`・`createdAt`・`src`・`publicFeed`・`storyFeed`・`expiresAt` を持たせない（公開の一覧・索引に紛れる）。
 *
 * 数え方は**1回の条件つきの書き込み**（`ADD n :1`・`n < 上限`）。同時に何本来ても上限を越えない。
 * 期限は `ttl`（3 日後）。🔴 photos 表の TTL はまだ有効にしていない（有効にするのは表の設定の変更で、owner が決める）。
 * それまでも行が溜まらないよう、その日の最初の1回で 3 日前の行を消す（1日1回の DeleteItem）。
 *
 * ## 守り
 *
 *   - `origin` で journey-photo.com（と staging の場所）に限る。トークンの `origin` にも同じ値を入れる（Apple が照らす）
 *   - 口の流量は**この口だけ秒 2・瞬間 5**（user API の段の `RouteSettings`・`serverless.yml`。既定は秒 20・瞬間 40）。
 *     越えた分は API Gateway が 429 で断り、関数も表も動かない（Web は予備の地図で描く）。さらに同じ回線
 *     （IPv6 は /64）から 1 分に `MAPKIT_PER_IP_PER_MINUTE` 回を越えたら、その回は予備の地図にする（関数の中の控え。
 *     温まった関数ごとの数なので目安。費用の守りは上の1日の上限が受け持つ）
 *   - 鍵は SSM（SecureString）から読み、関数の中で使い回す（読めたら 5 分・読めなかったら 1 分）。
 *     🔴 **鍵とトークンの中身はログに出さない。** 出すのは失敗の種類（`e.name`）だけ
 *   - 鍵が無い間（owner が Maintenance の `mapkit-key` を流す前）は「予備の地図」を返す。数えない
 */

import type { APIGatewayProxyHandlerV2, APIGatewayProxyStructuredResultV2 } from "aws-lambda";
import { DeleteCommand, UpdateCommand } from "@aws-sdk/lib-dynamodb";
import { GetParametersCommand, SSMClient } from "@aws-sdk/client-ssm";
import { createPrivateKey, type KeyObject } from "node:crypto";
import { ddb, PHOTOS_TABLE } from "./dynamodb";
import { JSON_HEADERS } from "./http";
import { signEs256Jwt } from "./es256Jwt";
import { ipBucket } from "./ipBucket";
import { jstDate } from "./tripAiKeys";

/** Apple の無料の範囲（1日の地図の表示） */
export const APPLE_FREE_MAP_VIEWS_PER_DAY = 250_000;
/**
 * 設定を間違えたときの最後の止め。**無料の範囲の半分**（日の区切りがずれると上限の2倍まで出しうる・冒頭の注記）。
 * 設定の上限（`MAPKIT_DAILY_TOKEN_CAP`）はこれより上にならない
 */
export const MAX_DAILY_CAP = APPLE_FREE_MAP_VIEWS_PER_DAY / 2;
/** 数える行と期限 */
export const mapkitDayKey = (date: string) => `mapkit#${date}`;
export const MAPKIT_KEEP_DAYS = 3;
const DAY_MS = 24 * 3600_000;

/** 予備の地図にする理由（Web は理由で分けない。記録と試験のため） */
export type FallbackReason = "origin" | "busy" | "not_configured" | "daily_limit" | "error";
export type TokenBody = { mapkit: true; token: string; expiresAt: number } | { mapkit: false; reason: FallbackReason };

type Env = Record<string, string | undefined>;

export type MapkitConfig = {
    teamId: string;
    keyParam: string;
    keyIdParam: string;
    origins: string[];
    dailyCap: number;
    ttlSec: number;
    perIpPerMinute: number;
};

const posInt = (v: string | undefined) => {
    const n = Number((v ?? "").trim());
    return Number.isInteger(n) && n > 0 ? n : 0;
};

/**
 * 設定を読む（値は `serverless.mapkit.yml` の環境変数。数をコードに書かない）。
 * 上限が読めなければ 0（＝出さない側に倒す）。`MAX_DAILY_CAP`（無料の範囲の半分）より上は、そこで止める
 */
export function mapkitConfigFromEnv(env: Env = process.env): MapkitConfig {
    return {
        teamId: (env.MAPKIT_TEAM_ID ?? "").trim(),
        keyParam: (env.MAPKIT_KEY_PARAM ?? "").trim(),
        keyIdParam: (env.MAPKIT_KEY_ID_PARAM ?? "").trim(),
        origins: (env.MAPKIT_ALLOWED_ORIGINS ?? "").split(",").map((s) => s.trim()).filter((s) => /^https:\/\/[a-z0-9.-]+$/.test(s)),
        dailyCap: Math.min(posInt(env.MAPKIT_DAILY_TOKEN_CAP), MAX_DAILY_CAP),
        ttlSec: posInt(env.MAPKIT_TOKEN_TTL_SEC),
        perIpPerMinute: posInt(env.MAPKIT_PER_IP_PER_MINUTE),
    };
}

/** 呼んだ頁の `origin` が許す一覧にあれば、その値（完全一致だけ。前方一致・末尾一致はしない） */
export function allowedOrigin(origin: string | undefined, origins: readonly string[]): string | null {
    const o = (origin ?? "").trim();
    return o && origins.includes(o) ? o : null;
}

/**
 * トークン（JWT・ES256）。形は Apple の「Creating and using tokens」:
 *   頭 { alg: ES256, kid: 鍵の ID, typ: JWT }
 *   中身 { iss: チームの ID, iat, exp, origin, scope: "mapkit_js" }
 * Maps ID は中身に入らない（鍵を作るときに Apple の側で鍵に結ぶ）
 */
export function mapkitJwt(p: { keyId: string; teamId: string; key: KeyObject | string; origin: string; nowMs: number; ttlSec: number }): { token: string; expiresAt: number } {
    const iat = Math.floor(p.nowMs / 1000);
    const exp = iat + p.ttlSec;
    const token = signEs256Jwt(
        { kid: p.keyId, typ: "JWT" },
        { iss: p.teamId, iat, exp, origin: p.origin, scope: "mapkit_js" },
        p.key,
    );
    return { token, expiresAt: exp * 1000 };
}

// ─────────────────────────────────────────────────────────────
// 鍵（SSM）
// ─────────────────────────────────────────────────────────────

/** SSM の読み手（試験で差し替える）。名前 → 値（無ければ undefined） */
export const mapkitKeyDeps: { getParameters: (names: string[]) => Promise<Record<string, string | undefined>> } = {
    getParameters: async (names) => {
        ssm ??= new SSMClient({ region: process.env.AWS_REGION ?? "ap-northeast-1" });
        const res = await ssm.send(new GetParametersCommand({ Names: names, WithDecryption: true }));
        return Object.fromEntries((res.Parameters ?? []).map((p) => [p.Name ?? "", p.Value]));
    },
};
let ssm: SSMClient | null = null;
type LoadedKey = { keyId: string; key: KeyObject };
let keyCache: { at: number; value: LoadedKey | null } | null = null;
const KEY_TTL_MS = 5 * 60_000;
const KEY_MISS_TTL_MS = 60_000;

export function resetMapkitCaches(): void {
    keyCache = null;
    ipWindows.clear();
    exhaustedDate = "";
}

/** 鍵の ID は Apple の 10 文字（英大文字と数字） */
const KEY_ID_RE = /^[A-Z0-9]{10}$/;

async function loadKey(cfg: MapkitConfig, now: number): Promise<LoadedKey | null> {
    if (!cfg.keyParam || !cfg.keyIdParam) return null;
    if (keyCache && now - keyCache.at < (keyCache.value ? KEY_TTL_MS : KEY_MISS_TTL_MS)) return keyCache.value;
    let value: LoadedKey | null = null;
    try {
        const got = await mapkitKeyDeps.getParameters([cfg.keyParam, cfg.keyIdParam]);
        const pem = (got[cfg.keyParam] ?? "").replace(/\\n/g, "\n").trim();
        const keyId = (got[cfg.keyIdParam] ?? "").trim();
        if (pem && KEY_ID_RE.test(keyId)) value = { keyId, key: createPrivateKey(pem) };
    } catch (e) {
        // 🔴 中身は出さない（種類だけ）
        console.warn("mapkit: 鍵（SSM）を読めませんでした:", (e as { name?: string })?.name);
    }
    keyCache = { at: now, value };
    return value;
}

// ─────────────────────────────────────────────────────────────
// 同じ回線からの数（関数の中の控え）
// ─────────────────────────────────────────────────────────────

const ipWindows = new Map<string, { start: number; n: number }>();
/** 控えが膨らみすぎたら捨てる（温まった関数の手元だけ。捨てても数え直しになるだけ） */
const IP_WINDOWS_MAX = 20_000;

/** その回線が今の 1 分でまだ取れるか（取れるなら数を1つ進める） */
export function takeIpSlot(ip: string, perMinute: number, now: number): boolean {
    if (!ip || perMinute <= 0) return true;
    const k = ipBucket(ip);
    const w = ipWindows.get(k);
    if (!w || now - w.start >= 60_000) {
        if (ipWindows.size >= IP_WINDOWS_MAX) ipWindows.clear();
        ipWindows.set(k, { start: now, n: 1 });
        return true;
    }
    if (w.n >= perMinute) return false;
    w.n += 1;
    return true;
}

// ─────────────────────────────────────────────────────────────
// 1日の数（photos 表の1行）
// ─────────────────────────────────────────────────────────────

const isCcf = (e: unknown) => (e as { name?: string } | null)?.name === "ConditionalCheckFailedException";

/** その日の数を1つ進める。上限に届いていれば false（数は進めない） */
/**
 * 上限に届いた日（日本時間）。温まった関数の中だけの印で、その日のうちは表を読み書きしない（届いたあとに来た分で
 * 書き込みの費用を増やさない）。日が替われば外れる。別の関数の実体は、それぞれ1回だけ表で届いたことを知る
 */
let exhaustedDate = "";

export async function takeDailyToken(now: number, cap: number): Promise<boolean> {
    if (cap <= 0) return false;
    const date = jstDate(now);
    if (exhaustedDate === date) return false;
    let n = 0;
    try {
        const res = await ddb.send(new UpdateCommand({
            TableName: PHOTOS_TABLE,
            Key: { id: mapkitDayKey(date) },
            UpdateExpression: "ADD #n :one SET #ttl = if_not_exists(#ttl, :ttl), updatedAt = :at",
            ConditionExpression: "attribute_not_exists(#n) OR #n < :cap",
            ExpressionAttributeNames: { "#n": "n", "#ttl": "ttl" },
            ExpressionAttributeValues: {
                ":one": 1, ":cap": cap, ":at": new Date(now).toISOString(),
                ":ttl": Math.floor((now + (MAPKIT_KEEP_DAYS + 1) * DAY_MS) / 1000),
            },
            ReturnValues: "UPDATED_NEW",
        }));
        n = Number((res.Attributes as { n?: unknown } | undefined)?.n ?? 0);
    } catch (e) {
        if (isCcf(e)) { exhaustedDate = date; return false; }
        throw e;
    }
    // その日の最初の1回で、古い行を消す（photos 表の TTL が有効になるまでの代わり）。失敗しても出すのは止めない
    if (n === 1) {
        try {
            await ddb.send(new DeleteCommand({ TableName: PHOTOS_TABLE, Key: { id: mapkitDayKey(jstDate(now - MAPKIT_KEEP_DAYS * DAY_MS)) } }));
        } catch (e) {
            console.warn("mapkit: 古い行を消せませんでした:", (e as { name?: string })?.name);
        }
    }
    return true;
}

// ─────────────────────────────────────────────────────────────
// 口
// ─────────────────────────────────────────────────────────────

const reply = (body: TokenBody): APIGatewayProxyStructuredResultV2 => ({
    statusCode: 200,
    // 🔴 間の置き場に残さない（トークンは頁ごと・数えるのは取りに来た回）
    headers: { ...JSON_HEADERS, "Cache-Control": "no-store" },
    body: JSON.stringify(body),
});

export async function issueMapkitToken(
    input: { origin?: string; ip?: string },
    cfg: MapkitConfig = mapkitConfigFromEnv(),
    now: number = Date.now(),
): Promise<TokenBody> {
    const origin = allowedOrigin(input.origin, cfg.origins);
    if (!origin) return { mapkit: false, reason: "origin" };
    if (!takeIpSlot(input.ip ?? "", cfg.perIpPerMinute, now)) return { mapkit: false, reason: "busy" };
    if (!cfg.teamId || cfg.ttlSec <= 0) return { mapkit: false, reason: "not_configured" };
    // 鍵が無ければ数えない（鍵を置く前に表へ書かない）
    const key = await loadKey(cfg, now);
    if (!key) return { mapkit: false, reason: "not_configured" };
    if (!(await takeDailyToken(now, cfg.dailyCap))) return { mapkit: false, reason: "daily_limit" };
    const { token, expiresAt } = mapkitJwt({ keyId: key.keyId, teamId: cfg.teamId, key: key.key, origin, nowMs: now, ttlSec: cfg.ttlSec });
    return { mapkit: true, token, expiresAt };
}

/** `GET /mapkit/token`（未認証で呼べる） */
export const getMapkitToken: APIGatewayProxyHandlerV2 = async (event) => {
    try {
        return reply(await issueMapkitToken({
            origin: event.headers?.origin ?? event.headers?.Origin,
            ip: event.requestContext?.http?.sourceIp ?? "",
        }));
    } catch (e) {
        console.error("mapkit: トークンを出せませんでした:", (e as { name?: string })?.name);
        return reply({ mapkit: false, reason: "error" });
    }
};
