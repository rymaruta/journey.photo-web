/**
 * どちらの描き手で描くかを決めて作る（`engine.ts`）。
 *
 *   1. トークンの口へ1回取りに行く（地図1つにつき1回＝Apple の地図の表示1回・`mapkitToken.ts`）。**同時に** MapKit JS を
 *      読み込み始める（`map` と `annotations` の部品だけ・`mapkitLoader.ts`。順番に待つと、そのぶん地図が遅れる。
 *      読み込むだけでは表示の回数は増えない）。今日の上限に届いているときは、どちらも取りに行かない
 *      （`/map` だけは HTML が部品を先に読む。上限の日は使わないぶんを1回落とすが、ふだんの日の速さを取った）
 *   2. 取れたら Apple の地図で描く
 *   3. 取れない（口が無い・上限・鍵が無い・時間切れ）／読み込めない／作れないときは、予備の地図（MapLibre）で描く
 *
 * 途中で Apple に断られたときの切り替えは画面（`PhotoMap`）が `createFallbackEngine` で行う（見ている所を保つ）。
 * どちらの描き手のコードも、**地図の要る画面に入ってから**読み込む（ここ自体も `PhotoMap` が動的に読み込む）。
 */

import type { EngineOptions, MapEngine } from "./engine";
import { initMapkit, loadMapkit } from "./mapkitLoader";
import { mapkitUsedUpToday, requestMapkitToken } from "./mapkitToken";

/** 試験で差し替える */
export const engineDeps = {
    requestToken: requestMapkitToken,
    /** 先に読み込み始める。失敗はここでは見ない（描くときに `mapkit` が読み直し、だめなら予備の地図） */
    warmUp: () => {
        if (mapkitUsedUpToday()) return;
        loadMapkit().catch(() => undefined);
        import("./mapkitEngine").catch(() => undefined);
    },
    mapkit: async (container: HTMLElement, opts: EngineOptions): Promise<MapEngine> => {
        const { createMapkitEngine } = await import("./mapkitEngine");
        const mk = await loadMapkit();
        initMapkit(mk, opts.locale);
        return createMapkitEngine(mk, container, opts);
    },
    maplibre: async (container: HTMLElement, opts: EngineOptions): Promise<MapEngine> => {
        const { createMaplibreEngine } = await import("./maplibreEngine");
        return createMaplibreEngine(container, opts);
    },
};

export async function createMapEngine(container: HTMLElement, opts: EngineOptions): Promise<MapEngine> {
    engineDeps.warmUp();
    const token = await engineDeps.requestToken();
    if (token) {
        try {
            return await engineDeps.mapkit(container, opts);
        } catch {
            // 読み込めない・作れない。作りかけの中身を消してから予備で描く
            container.replaceChildren();
        }
    }
    return engineDeps.maplibre(container, opts);
}

/** 予備の地図で描く（Apple に途中で断られたとき） */
export function createFallbackEngine(container: HTMLElement, opts: EngineOptions): Promise<MapEngine> {
    container.replaceChildren();
    return engineDeps.maplibre(container, opts);
}
