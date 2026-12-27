// lib/hooks/useHydrated.ts
//
// 画面が動き始めたか。書き出しの HTML と最初の描画では偽、そのあと真（水和の食い違いを起こさない）。

import { useSyncExternalStore } from "react";

const noSubscribe = () => () => {};

export function useHydrated(): boolean {
    return useSyncExternalStore(noSubscribe, () => true, () => false);
}
