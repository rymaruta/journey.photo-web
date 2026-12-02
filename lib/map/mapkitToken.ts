/**
 * Apple の地図（MapKit JS）のトークンを取りに行く（口は `GET /mapkit/token`・`api-user/src/mapkitToken.ts`）。
 *
 * 2026-12-02 判断（**トークンの数 ≥ 地図の表示の数**）: 地図を1つ作るたびに `requestMapkitToken` を1回呼ぶ
 * （サーバーはその回を1日の数に足す）。同じ頁の中では地図を作り直さないので、表示1回につき1回。
 * 期限までは同じトークンを使い回し（`tokenForMapkit`）、切れたときに MapKit JS が取り直すぶんは、数が増える側に倒れる。
 *
 * 取れなければ `null`（口が無い・上限に届いた・鍵が無い・時間切れ・通信の失敗のどれでも）。画面は予備の地図で描く。
 * 🔴 トークンは画面にも控え（localStorage など）にも残さない。この読み込みの間だけ持つ
 */

import { userPublicFetch } from "../utils/api";

export type MapkitToken = { token: string; expiresAt: number };

/** 待つのは 4 秒まで（それより遅ければ予備の地図で描き始める） */
export const MAPKIT_TOKEN_TIMEOUT_MS = 4000;
/** 期限のこれだけ前に切れたものとみなす（取り直しが間に合うように） */
const EXPIRY_MARGIN_MS = 60_000;

let current: MapkitToken | null = null;

/** 試験で差し替える */
export const mapkitTokenDeps = {
    fetch: (path: string, init: RequestInit & { timeoutMs?: number }) => userPublicFetch(path, init),
    now: () => Date.now(),
};

/** 口へ取りに行く（1回＝サーバーの1日の数の1つ） */
export async function requestMapkitToken(): Promise<MapkitToken | null> {
    try {
        const res = await mapkitTokenDeps.fetch("/mapkit/token", {
            method: "GET", cache: "no-store", credentials: "omit", timeoutMs: MAPKIT_TOKEN_TIMEOUT_MS,
        });
        if (!res.ok) return null;
        const body = (await res.json()) as { mapkit?: unknown; token?: unknown; expiresAt?: unknown };
        if (body?.mapkit !== true || typeof body.token !== "string" || typeof body.expiresAt !== "number") return null;
        if (body.expiresAt - EXPIRY_MARGIN_MS <= mapkitTokenDeps.now()) return null;
        current = { token: body.token, expiresAt: body.expiresAt };
        return current;
    } catch {
        return null;
    }
}

/** MapKit JS の `authorizationCallback` が使う。期限の内なら手元のもの、切れていれば取り直す */
export async function tokenForMapkit(): Promise<string | null> {
    if (current && current.expiresAt - EXPIRY_MARGIN_MS > mapkitTokenDeps.now()) return current.token;
    return (await requestMapkitToken())?.token ?? null;
}

/** 試験から */
export function resetMapkitToken(): void {
    current = null;
}
