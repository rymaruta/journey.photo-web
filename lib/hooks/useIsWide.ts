import { useSyncExternalStore } from "react";

/** PC の幅（Tailwind の `lg` と同じ 64rem。ふつうは 1024px。px で書くと、ブラウザの標準の字の大きさを変えた人で CSS と境目がずれる） */
export const WIDE_QUERY = "(min-width: 64rem)";

function subscribe(fn: () => void): () => void {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return () => {};
    const mq = window.matchMedia(WIDE_QUERY);
    mq.addEventListener("change", fn);
    return () => mq.removeEventListener("change", fn);
}

function snapshot(): boolean {
    return typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia(WIDE_QUERY).matches;
}

/**
 * **PC の幅か**（1024px 以上）。描いたあとに読む（静的な HTML と最初の描画は false＝スマホの形）。
 * 幅が変わればついてくる。
 *
 * CSS（`hidden lg:block`）で隠すだけでは足りない所で使う:
 *  - 置き場所そのものが違う（お知らせの PC の板とスマホの全画面のシート・`NotificationsBell`）
 *  - 隠れていても描けば通信が走る部品（ホームの PC の右の柱・`MemberHome`。スマホで見えない柱がフォローの数と行きたい場所を引いていた）
 *
 * jsdom は `matchMedia` を持たないので、テストでは常に false ＝**スマホの形**（試験は `window.matchMedia` を差し替えて PC を見る）
 */
export function useIsWide(): boolean {
    return useSyncExternalStore(subscribe, snapshot, () => false);
}
