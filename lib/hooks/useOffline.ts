"use client";

import { useSyncExternalStore } from "react";

const subscribe = (fn: () => void) => {
    window.addEventListener("online", fn);
    window.addEventListener("offline", fn);
    return () => { window.removeEventListener("online", fn); window.removeEventListener("offline", fn); };
};

/**
 * 端末が圏外と言っているか。描いたあとだけ読む（静的な HTML と最初の描画は「つながっている」）。
 * つながっているのに届かないとき（ホテルの Wi-Fi など）は false のまま——「電波が届いていません」とは言わない
 */
export function useOffline(): boolean {
    return useSyncExternalStore(subscribe, () => navigator.onLine === false, () => false);
}
