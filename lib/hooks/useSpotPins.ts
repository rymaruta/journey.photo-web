"use client";

import { useCallback, useEffect, useState } from "react";
import type { SpotPin } from "../data/spotLink";
import { MAP_PINS_URL, unpackPins } from "../utils/mapPins";

/** 成功した結果だけを控える（頁の間で1回）。失敗は控えない */
let cache: Promise<SpotPin[] | null> | null = null;

/** 試験用（控えを捨てる） */
export function resetSpotPins() { cache = null; }

function loadSpotPins(): Promise<SpotPin[] | null> {
    cache ??= fetch(MAP_PINS_URL, { priority: "low" })
        .then((res) => (res.ok ? res.json() : null))
        .then(unpackPins)
        .catch(() => null)
        .then((pins) => {
            if (!pins) cache = null;
            return pins;
        });
    return cache;
}

/**
 * 地図に立てる観光スポットの全部（`/app/data/map-pins.json`）。届くまで `pins` は null。
 * `enabled` が偽の間は取りに行かない（ログインしていない人の「行きたい場所の地図」など）
 */
export function useSpotPins(enabled = true): { pins: readonly SpotPin[] | null; failed: boolean; retry: () => void } {
    const [pins, setPins] = useState<readonly SpotPin[] | null>(null);
    const [failed, setFailed] = useState(false);
    const [attempt, setAttempt] = useState(0);
    useEffect(() => {
        if (!enabled) return;
        let alive = true;
        void loadSpotPins().then((p) => {
            if (!alive) return;
            if (p) setPins(p); else setFailed(true);
        });
        return () => { alive = false; };
    }, [enabled, attempt]);
    const retry = useCallback(() => { setFailed(false); setAttempt((n) => n + 1); }, []);
    return { pins, failed, retry };
}
