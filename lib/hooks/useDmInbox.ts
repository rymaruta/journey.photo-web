import { useEffect, useSyncExternalStore } from "react";
import { userFetch } from "../utils/api";
import { log } from "../utils/log";

/**
 * **メッセージの受信箱の要約**（Web のヘッダーのふきだしと、PC のホームの右の柱・札 journey.photo-ios#796・2026-12-02）。
 *
 * 口は iOS が使っている `GET /dm`（`api-user/src/dm.ts` の `listInbox`）をそのまま読む。サーバーは変えていない。
 * Web にはまだ会話の画面が無い（段2で作る）ので、ここは「未読の会話の数」と「最近の会話2件の名前と抜粋」を出すだけ。
 *
 * - **数はバッジと同じ数**（`unread`＝未読のある会話の数。リクエストは数えない。iOS と同じ）
 * - **1つの頁で1回だけ引く。** ヘッダー（全頁）と PC の柱が別々に引かないよう、答えをこのモジュールで持つ
 * - 「まだ」「引けなかった」「0件」を混ぜない（引けなかったら数を出さない。0 と言い切らない）
 */
export type DmInboxItem = {
    id: string;
    name: string;
    excerpt: string;
    unread: number;
    lastMine: boolean;
};
export type DmInbox =
    | { status: "idle" | "pending" | "failed" }
    | { status: "ready"; unread: number; items: DmInboxItem[] };

const IDLE: DmInbox = { status: "idle" };
let state: { userId: string | null; value: DmInbox } = { userId: null, value: IDLE };
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());
const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };

/** 応答を画面の形へ。形が違えば null（画面ごと落とさない） */
export function parseDmInbox(data: unknown): { unread: number; items: DmInboxItem[] } | null {
    if (!data || typeof data !== "object") return null;
    const d = data as { unread?: unknown; items?: unknown };
    if (typeof d.unread !== "number" || !Number.isFinite(d.unread) || !Array.isArray(d.items)) return null;
    const items = d.items.flatMap((raw): DmInboxItem[] => {
        if (!raw || typeof raw !== "object") return [];
        const r = raw as Record<string, unknown>;
        // リクエスト（承認していない人から）は数えない・並べない（バッジと同じ）
        if (typeof r.id !== "string" || r.state === "request") return [];
        return [{
            id: r.id,
            name: typeof r.name === "string" && r.name.trim() ? r.name : "",
            excerpt: typeof r.excerpt === "string" ? r.excerpt : "",
            unread: typeof r.unread === "number" && r.unread > 0 ? r.unread : 0,
            lastMine: r.lastMine === true,
        }];
    });
    return { unread: Math.max(0, Math.floor(d.unread)), items };
}

async function load(userId: string) {
    state = { userId, value: { status: "pending" } };
    emit();
    try {
        const res = await userFetch("/dm");
        if (state.userId !== userId) return;
        const parsed = res.ok ? parseDmInbox(await res.json()) : null;
        state = { userId, value: parsed ? { status: "ready", ...parsed } : { status: "failed" } };
    } catch (e) {
        if (state.userId !== userId) return;
        log.warn("メッセージの受信箱を読めませんでした:", e);
        state = { userId, value: { status: "failed" } };
    }
    emit();
}

/** 試験が前の答えを捨てるための口 */
export function resetDmInbox() { state = { userId: null, value: IDLE }; }

/** もう一度引く（読めなかったときの「もう一度」）。引いている最中は重ねない */
export function retryDmInbox(userId: string | null | undefined): void {
    if (!userId || (state.userId === userId && state.value.status === "pending")) return;
    void load(userId);
}

/**
 * 受信箱の要約。**読めなかったあとは、次に部品が組まれたとき（頁を移って戻った・柱が出た）にもう一度引く**。
 * 読めた答え・引いている最中は使い回す（頁ごとに1回）。その場の「もう一度」は `retryDmInbox`
 */
export function useDmInbox(userId: string | null | undefined): DmInbox {
    useEffect(() => {
        if (!userId) return;
        if (state.userId === userId && (state.value.status === "ready" || state.value.status === "pending")) return;
        void load(userId);
    }, [userId]);
    const value = useSyncExternalStore(subscribe, () => state, () => null);
    if (!userId || !value || value.userId !== userId) return IDLE;
    return value.value;
}
