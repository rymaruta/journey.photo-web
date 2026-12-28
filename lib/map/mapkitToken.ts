/**
 * Apple の地図（MapKit JS）のトークンを取りに行く（口は `GET /mapkit/token`・`api-user/src/mapkitToken.ts`）。
 *
 * 2026-12-02 判断（**トークンの数 ≥ 地図の表示の数**）: 地図を1つ作るたびに `requestMapkitToken` を1回呼ぶ
 * （サーバーはその回を1日の数に足す）。同じ頁の中では地図を作り直さないので、表示1回につき1回。
 * 期限までは同じトークンを使い回し（`tokenForMapkit`）、切れたときに MapKit JS が取り直すぶんは、数が増える側に倒れる。
 *
 * 取れなければ `null`（口が無い・上限に届いた・鍵が無い・時間切れ・通信の失敗のどれでも）。画面は予備の地図で描く。
 * 🔴 トークンは画面にも控え（localStorage など）にも残さない。この読み込みの間だけ持つ
 *
 * 2026-12-02 判断（確かめ役の指摘・上限に届いたあと）: 口が「今日はもう上限」（`daily_limit`）と答えたら、その日（日本時間）の
 * うちは**取りに行かず**すぐ予備の地図にする。控えるのはその日付だけ（localStorage・`MAPKIT_FALLBACK_DAY_KEY`）。
 * 届いたあとに開くたびに口と関数を動かさない。ほかの答え（鍵がまだ無い・混んでいる・時間切れ）は控えない——
 * 鍵を置いたあとすぐ Apple の地図に替わるように。控えが読めない・書けない環境では、毎回取りに行くだけ
 */

import { userPublicFetch } from "../utils/api";

export type MapkitToken = { token: string; expiresAt: number };

/** 待つのは 4 秒まで（それより遅ければ予備の地図で描き始める） */
export const MAPKIT_TOKEN_TIMEOUT_MS = 4000;
/** 期限のこれだけ前に切れたものとみなす（取り直しが間に合うように） */
const EXPIRY_MARGIN_MS = 60_000;

let current: MapkitToken | null = null;

/** 上限に届いた日の控えの鍵（値は日本時間の `YYYY-MM-DD`） */
export const MAPKIT_FALLBACK_DAY_KEY = "mapkit:fallback-day";
/** 日本時間の日付（サーバーの数え方と同じ区切り） */
export const jstDay = (ms: number) => new Date(ms + 9 * 3600_000).toISOString().slice(0, 10);

/** `/map` の HTML が先に頼んだ鍵の返事（`mapBoot.ts`）の置き場。1回使ったら消す */
export const MAPKIT_BOOT_TOKEN = "__journeyPhotoMapkitToken";
/**
 * 先に頼んだ返事を引き取る。**使えない返事（通信の失敗・もう期限切れ）は null**＝いま頼み直す
 * （一覧のまま長く開いていて、あとから地図を出したとき）。本文まで含めて 4 秒で打ち切る
 */
async function takeBootResponse(): Promise<Response | null> {
    if (typeof window === "undefined") return null;
    const w = window as unknown as Record<string, Promise<Response> | undefined>;
    const early = w[MAPKIT_BOOT_TOKEN];
    delete w[MAPKIT_BOOT_TOKEN];
    if (!early) return null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const read = early.then(async (res) => {
        const text = await res.text();
        const expiresAt = res.ok ? (JSON.parse(text) as { expiresAt?: unknown })?.expiresAt : undefined;
        if (typeof expiresAt === "number" && expiresAt - EXPIRY_MARGIN_MS <= mapkitTokenDeps.now()) return null;
        return new Response(text, { status: res.status });
    }).catch(() => null);
    const late = new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error("mapkit-token-timeout")), MAPKIT_TOKEN_TIMEOUT_MS);
    });
    return Promise.race([read, late]).finally(() => clearTimeout(timer));
}

/** 試験で差し替える */
export const mapkitTokenDeps = {
    fetch: (path: string, init: RequestInit & { timeoutMs?: number }) => userPublicFetch(path, init),
    boot: takeBootResponse,
    now: () => Date.now(),
    storage: (): Storage | null => {
        try {
            return typeof localStorage !== "undefined" ? localStorage : null;
        } catch {
            return null;
        }
    },
};

function readFallbackDay(): string {
    try {
        return mapkitTokenDeps.storage()?.getItem(MAPKIT_FALLBACK_DAY_KEY) ?? "";
    } catch {
        return "";
    }
}
function writeFallbackDay(day: string): void {
    try {
        mapkitTokenDeps.storage()?.setItem(MAPKIT_FALLBACK_DAY_KEY, day);
    } catch {
        /* 書けない環境。次も取りに行くだけ */
    }
}

/** 今日は上限に届いていて、Apple の地図を使わない日か */
export const mapkitUsedUpToday = () => readFallbackDay() === jstDay(mapkitTokenDeps.now());

/** 口へ取りに行く（1回＝サーバーの1日の数の1つ） */
export async function requestMapkitToken(): Promise<MapkitToken | null> {
    if (mapkitUsedUpToday()) return null;
    try {
        const res = (await mapkitTokenDeps.boot()) ?? (await mapkitTokenDeps.fetch("/mapkit/token", {
            method: "GET", cache: "no-store", credentials: "omit", timeoutMs: MAPKIT_TOKEN_TIMEOUT_MS,
        }));
        if (!res.ok) return null;
        const body = (await res.json()) as { mapkit?: unknown; reason?: unknown; token?: unknown; expiresAt?: unknown };
        if (body?.mapkit === false && body.reason === "daily_limit") writeFallbackDay(jstDay(mapkitTokenDeps.now()));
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
