"use client";

import { useSyncExternalStore } from "react";
import { todayIn } from "@/lib/utils/sunTimes";
import { TODAY_TIME_ZONE } from "@/lib/utils/todayLight";

/** タブを開いたまま日が替わっても、戻ってきたときに見直す */
const subscribe = (fn: () => void) => {
    document.addEventListener("visibilitychange", fn);
    window.addEventListener("focus", fn);
    return () => { document.removeEventListener("visibilitychange", fn); window.removeEventListener("focus", fn); };
};

/**
 * 開いた端末の、日本の今日の日付。
 * 🔴 **書き出しの HTML と水和の最初の描画では null**——日付を焼くと、次の再ビルドまで昨日を今日として見せる
 */
export function useTodayYmd(): string | null {
    return useSyncExternalStore(subscribe, () => todayIn(TODAY_TIME_ZONE), () => null);
}
