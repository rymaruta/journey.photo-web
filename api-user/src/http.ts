import type { APIGatewayProxyHandlerV2WithJWTAuthorizer } from "aws-lambda";

// 全ハンドラで共有する HTTP / 認証まわりのヘルパー

export const JSON_HEADERS = { "Content-Type": "application/json" };

export type AuthedEvent = Parameters<APIGatewayProxyHandlerV2WithJWTAuthorizer>[0];

/** JWT クレームから呼び出しユーザーの Cognito sub を取得する */
export function getUserId(event: AuthedEvent): string {
    return String(event.requestContext.authorizer.jwt.claims.sub ?? "");
}

/**
 * cognito:groups クレームをグループ名の配列に正規化する。
 * API Gateway (HTTP API) の JWT オーソライザーは配列クレームを
 * "[admin user]"（引用符なし・スペース区切り）という JSON として不正な
 * 文字列に変換して渡すため、JSON.parse だけでは読めない。
 */
export function parseGroupsClaim(groups: unknown): string[] {
    if (!groups) return [];
    if (Array.isArray(groups)) return groups.map(String);
    const str = String(groups).trim();
    if (str.startsWith("[")) {
        try {
            const parsed = JSON.parse(str) as unknown;
            if (Array.isArray(parsed)) return parsed.map(String);
        } catch { /* fall through */ }
        return str.replace(/^\[|\]$/g, "").split(/[\s,]+/).filter(Boolean);
    }
    return str.split(",").map((g) => g.trim()).filter(Boolean);
}

/** 呼び出しユーザーが admin グループに属しているか */
export function isAdmin(event: AuthedEvent): boolean {
    return parseGroupsClaim(event.requestContext.authorizer.jwt.claims["cognito:groups"]).includes("admin");
}

/**
 * JSON エラーレスポンスの短縮形。
 * `code` はアプリが見分けるための**変わらない英字の印**（`error` は画面に出す日本語で、変わりうる）。
 * `extra` は本文に足す欄（`error`・`code` は上書きしない）
 */
export function jsonError(statusCode: number, message: string, code?: string, extra?: Record<string, unknown>) {
    const body = code ? { ...extra, error: message, code } : { ...extra, error: message };
    return { statusCode, headers: JSON_HEADERS, body: JSON.stringify(body) };
}

/** 本人向けの答え（共有キャッシュに載せない）に足すヘッダー */
export const NO_STORE = { "Cache-Control": "private, no-store" } as const;

/** 端末にも途中の置き場にも残させない答え（トークン、取り消せる合図など）に足すヘッダー */
export const NO_STORE_ANYWHERE = { "Cache-Control": "no-store" } as const;

/** JSON の応答の形（`json`・`jsonError`・`readJsonBody` が返す） */
export type JsonResponse = { statusCode: number; headers: Record<string, string>; body: string };

/**
 * JSON の応答を作る。`headers` は `Content-Type` のあとに足す（`Cache-Control` など）。
 * CORS のヘッダーは API Gateway が付けるので、ここでは足さない
 */
export function json(statusCode: number, body: unknown, headers?: Record<string, string>): JsonResponse {
    return {
        statusCode,
        headers: headers ? { ...JSON_HEADERS, ...headers } : JSON_HEADERS,
        body: JSON.stringify(body),
    };
}

/** 本文が JSON として読めないときの文言（`readJsonBody` の 400） */
export const BAD_REQUEST_MESSAGE = "不正なリクエスト";

/**
 * リクエストの本文を JSON として読む。本文が無ければ `{}` として読む。
 * 読めなければ `{ ok: false, response }`（400「不正なリクエスト」）を返すので、呼ぶ側はそのまま返す。
 * 型は呼ぶ側の宣言（中身は確かめない。欄ごとに `typeof` で確かめること）
 *
 * **base64 は戻さない（`isBase64Encoded` を見ない）。読めなければ必ず 400。**
 * base64 を戻してから読む口（`spotWants.ts`）や、読めなくても 400 にしない口
 * （`trunk.ts` の `body()`、`purchases.ts` の `readBody()`）は、ここへ寄せると動きが変わる。
 * 寄せるときは引数か別の関数で、今の動きを変えない
 */
export function readJsonBody<T>(
    event: { body?: string | null },
): { ok: true; body: T } | { ok: false; response: JsonResponse } {
    try {
        return { ok: true, body: JSON.parse(event.body ?? "{}") as T };
    } catch {
        return { ok: false, response: jsonError(400, BAD_REQUEST_MESSAGE) };
    }
}

/**
 * 本文を JSON の**オブジェクト**として読む。本文が無ければ `{}`。
 * 読めない、またはオブジェクトでない（配列、null、数、文字列）ときは null（何を返すかは呼ぶ側が決める）
 */
export function parseJsonObject(raw: string | null | undefined): Record<string, unknown> | null {
    try {
        const v = JSON.parse(raw ?? "{}") as unknown;
        return typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
    } catch {
        return null;
    }
}

/**
 * 本文の文字列。API Gateway が base64 にして渡したとき（`isBase64Encoded`）だけ戻す。
 * 本文が無い・空なら、そのまま返す（読み方は呼ぶ側が決める）
 */
export function decodeBody(event: { body?: string | null; isBase64Encoded?: boolean }): string | null | undefined {
    return event.isBase64Encoded && event.body ? Buffer.from(event.body, "base64").toString("utf8") : event.body;
}
