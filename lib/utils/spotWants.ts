// lib/utils/spotWants.ts
//
// **みんなの「行きたい」**（2026-11-11・撮影スポットを払うの②・サーバーは `api-user/src/spotWants.ts`）。
//
// ## 送る
//
// 右へ払った「行きたい」と、撮影スポットの頁の「行きたい」を、**端末ごとのでたらめな ID** と一緒に
// `POST /spots/wants` へ送る。名前・メール・利用者の ID は送らない（ログイン中も端末の ID だけ）。
// まとめて送る: 端末に貯めて5件ごと、頁を離れるとき（`pagehide`）に残りを送る。ひとつ戻した札は、
// まだ送っていなければ外す（送ったあとは、その月の数に入ったまま——月1回の数なので戻しても数え直さない）。
//
// ## 読む
//
// 毎日1回の集計が置く `/app/data/spot-wants.json`（今月の数が10以上の撮影スポットだけ・多い順・順位）。
// 無い・読めないときは何も出さない（数が無いことを「0」と言わない）。
//
// 端末の控えの読み書きは必ず try/catch（読めなければ送らないだけ）。

import React from "react";
import { userPublicFetch } from "./api";
import { spotSavedKey, SPOT_KEY_PREFIX } from "./savedSpotKey";

export const SPOT_WANTS_URL = "/app/data/spot-wants.json";
export const WANT_DEVICE_KEY = "jp-want-device";
export const WANT_QUEUE_KEY = "jp-want-queue";
/** 何件たまったら送るか */
export const WANT_BATCH = 5;
/** 1回に送る上限（サーバーの `MAX_PER_REQUEST`） */
export const WANT_SEND_MAX = 10;
const QUEUE_MAX = 40;

/** `rank` は日本の撮影スポットだけ（海外は数だけ・2026-11-11 判断） */
export type SpotWant = { slug: string; name: string; nameEn?: string; n: number; rank?: number };
export type SpotWantsFile = { month: string; updatedAt: string; spots: SpotWant[] };

export function parseSpotWants(raw: unknown): SpotWantsFile | null {
    if (!raw || typeof raw !== "object") return null;
    const o = raw as Record<string, unknown>;
    if (typeof o.month !== "string" || !Array.isArray(o.spots)) return null;
    const spots: SpotWant[] = [];
    for (const r of o.spots) {
        const x = r as Record<string, unknown>;
        if (!x || typeof x.slug !== "string" || typeof x.n !== "number") continue;
        // 10未満は配られない決まり。紛れ込んでも出さない
        if (x.n < 10) continue;
        spots.push({
            slug: x.slug, name: typeof x.name === "string" && x.name ? x.name : x.slug,
            ...(typeof x.nameEn === "string" && x.nameEn ? { nameEn: x.nameEn } : {}), n: x.n,
            ...(typeof x.rank === "number" ? { rank: x.rank } : {}),
        });
    }
    return { month: o.month, updatedAt: typeof o.updatedAt === "string" ? o.updatedAt : "", spots };
}

let cache: Promise<SpotWantsFile | null> | null = null;
/**
 * 読み終えた答え（`file` が null なら「無い・読めない」）。`undefined` は「まだ」。
 * 2026-12-21 判断: 「まだ」と「無い」を分ける。頁の行が届いてから入ると本文が押し下がるので、
 * 「まだ」の間は場所を取り、「無い」と分かったら畳む（`app/components/SpotWants.tsx`）
 */
let settled: { file: SpotWantsFile | null } | undefined;
const listeners = new Set<() => void>();
let generation = 0;

/** 今月の数（頁のあいだで1回だけ読む） */
export function loadSpotWants(): Promise<SpotWantsFile | null> {
    cache ??= (async () => {
        const mine = ++generation;
        let file: SpotWantsFile | null = null;
        try {
            const res = await fetch(SPOT_WANTS_URL);
            if (res.ok) file = parseSpotWants(await res.json());
        } catch {
            file = null;
        }
        // 読んでいる間に控えを捨てた（試験）なら、古い答えを残さない
        if (mine === generation) {
            settled = { file };
            listeners.forEach((l) => l());
        }
        return file;
    })();
    return cache;
}

/** 試験用 */
export function resetSpotWantsCache(): void {
    cache = null;
    settled = undefined;
    generation++;
}

function subscribeSpotWants(onChange: () => void): () => void {
    listeners.add(onChange);
    void loadSpotWants();
    return () => { listeners.delete(onChange); };
}

/**
 * `pending`: まだ読み終えていない。`file`: 読み終えた答え（無い・読めないときは null）。
 * 静的な HTML と水和の間はいつも「まだ」（`getServerSnapshot`）。頁の中で移ったあとは、読み終えた答えをすぐ出す
 */
export function useSpotWantsState(): { pending: boolean; file: SpotWantsFile | null } {
    const snap = React.useSyncExternalStore(subscribeSpotWants, () => settled, () => undefined);
    return snap ? { pending: false, file: snap.file } : { pending: true, file: null };
}

/** 「1,284」 */
export const wantCount = (n: number, en: boolean) => n.toLocaleString(en ? "en-US" : "ja-JP");

// ─────────────────────────────────────────────────────────────
// 送る
// ─────────────────────────────────────────────────────────────

function storage(): Storage | null {
    try {
        return typeof window === "undefined" ? null : window.localStorage;
    } catch {
        return null;
    }
}

/** 端末のでたらめな ID（無ければ作る）。作れない・残せないなら null（送らない） */
export function wantDeviceId(): string | null {
    try {
        const s = storage();
        if (!s) return null;
        const have = s.getItem(WANT_DEVICE_KEY);
        if (have && /^[A-Za-z0-9_-]{16,64}$/.test(have)) return have;
        const id = (globalThis.crypto?.randomUUID?.() ?? "").replace(/-/g, "");
        if (id.length < 16) return null;
        s.setItem(WANT_DEVICE_KEY, id);
        return id;
    } catch {
        return null;
    }
}

export function readWantQueue(): string[] {
    try {
        const list = JSON.parse(storage()?.getItem(WANT_QUEUE_KEY) ?? "[]");
        return Array.isArray(list) ? list.filter((v): v is string => typeof v === "string" && v.startsWith(SPOT_KEY_PREFIX)) : [];
    } catch {
        return [];
    }
}

function writeWantQueue(keys: readonly string[]): void {
    try {
        const s = storage();
        if (!s) return;
        if (keys.length === 0) s.removeItem(WANT_QUEUE_KEY);
        else s.setItem(WANT_QUEUE_KEY, JSON.stringify(keys.slice(-QUEUE_MAX)));
    } catch {
        // 残せなければ送らないだけ
    }
}

/** 送る（貯まっているぶんを最大 `WANT_SEND_MAX` 件ずつ）。`leaving` は頁を離れるとき（待たない送り方） */
export async function flushSpotWants(leaving = false): Promise<void> {
    const device = wantDeviceId();
    let queue = readWantQueue();
    if (!device || queue.length === 0) return;
    while (queue.length > 0) {
        const batch = queue.slice(0, WANT_SEND_MAX);
        const body = JSON.stringify({ device, slugs: batch });
        // 本文は text/plain で送る（頁を離れるときの keepalive で、事前の問い合わせを挟まない）
        const init = { method: "POST", headers: { "Content-Type": "text/plain" }, body, keepalive: true } as const;
        if (leaving) {
            void userPublicFetch("/spots/wants", init).catch(() => undefined);
        } else {
            try {
                const res = await userPublicFetch("/spots/wants", init);
                if (!res.ok) return;
            } catch {
                return;
            }
        }
        const sent = new Set(batch);
        queue = readWantQueue().filter((k) => !sent.has(k));
        writeWantQueue(queue);
        if (leaving) return;
    }
}

/** 「行きたい」を1つ貯める。`WANT_BATCH` 件たまったら送る */
export function queueSpotWant(slug: string): void {
    const key = spotSavedKey(slug);
    const queue = readWantQueue();
    if (queue.includes(key)) return;
    writeWantQueue([...queue, key]);
    if (queue.length + 1 >= WANT_BATCH) void flushSpotWants();
}

/** まだ送っていなければ外す（ひとつ戻した） */
export function unqueueSpotWant(slug: string): void {
    const key = spotSavedKey(slug);
    writeWantQueue(readWantQueue().filter((k) => k !== key));
}

/** 頁を離れるときに残りを送る（払う画面・撮影スポットの頁が付ける） */
export function useFlushSpotWantsOnLeave(): void {
    React.useEffect(() => {
        const onHide = () => { void flushSpotWants(true); };
        const onVisibility = () => { if (document.visibilityState === "hidden") onHide(); };
        window.addEventListener("pagehide", onHide);
        document.addEventListener("visibilitychange", onVisibility);
        return () => {
            window.removeEventListener("pagehide", onHide);
            document.removeEventListener("visibilitychange", onVisibility);
            // 頁の中で移る（Next のリンク）ときも送る
            void flushSpotWants(true);
        };
    }, []);
}
