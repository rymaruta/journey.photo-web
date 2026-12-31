"use client";

import { useEffect, useSyncExternalStore } from "react";
import { installPlaceTable, placeTableInstalled, placeTableMissing } from "../utils/placeParts";
import { log } from "../utils/log";

const listeners = new Set<() => void>();
let loading: Promise<void> | null = null;

function subscribe(cb: () => void): () => void {
    listeners.add(cb);
    return () => { listeners.delete(cb); };
}

function loadPlaceTable(): void {
    loading ??= import("../utils/placeName")
        .then((m) => {
            installPlaceTable(m.OVERSEAS_AREAS, m.OVERSEAS_AREAS_IN_CONTEXT);
            for (const l of listeners) l();
        })
        .catch((e) => {
            // 読めなければ控えの答えのまま（地域の名前が短く出ないことがあるだけ）。次に描いたときにまた試す
            log.warn("地名の表を読めませんでした:", e);
            loading = null;
        });
}

/**
 * **撮影地の言葉（`placeParts`・`metaPlace`・`photoAltText`）を描画で使う部品が呼ぶ**（2026-12-30）。
 *
 * ブラウザは、ビルドのときの写真に出てくる言葉の答えだけを持つ（`placeParts.ts` の頭の注記）。
 * 描いてみて控えに無い言葉があったら、海外の地名の表を後から読み、届いたら描き直す。
 * 返すのは「表が届いたか」（`useMemo` の中で使うときに、依存に入れる）。
 */
export function usePlaceTable(): boolean {
    const installed = useSyncExternalStore(subscribe, placeTableInstalled, () => false);
    // 依存は書かない: 描くたびに、その回で足りない言葉があったかを見る（印を1つ読むだけ）
    useEffect(() => {
        if (placeTableMissing()) loadPlaceTable();
    });
    return installed;
}
