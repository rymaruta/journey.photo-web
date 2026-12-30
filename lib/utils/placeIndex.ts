// lib/utils/placeIndex.ts
// 写真の撮影地に出てくる言葉の、海外の表の答えの控えを作る（`app/data/place-index.json`・ビルドのときだけ）。
// 頁の側と同じ関数を実際に流して、引いた言葉だけを書く（切り分けの規則をここに写さない）。

import { metaPlace } from "./metaPlace";
import { leadingAreas, placeListParts, placeParts, recordPlaceLookups, type PlaceIndex } from "./placeParts";
import { OVERSEAS_AREAS, OVERSEAS_AREAS_IN_CONTEXT } from "./placeName";

export function buildPlaceIndex(photos: ReadonlyArray<{ location?: unknown }>): PlaceIndex {
    const tokens = recordPlaceLookups(OVERSEAS_AREAS, OVERSEAS_AREAS_IN_CONTEXT, () => {
        for (const p of photos) {
            if (typeof p.location !== "string") continue;
            metaPlace(p.location);
            placeParts(p.location);
            placeListParts(p.location);
            leadingAreas(p.location);
        }
    }).sort();
    const areas = new Set(OVERSEAS_AREAS);
    const context = new Set(OVERSEAS_AREAS_IN_CONTEXT);
    return {
        areas: tokens.filter((t) => areas.has(t)),
        contextAreas: tokens.filter((t) => !areas.has(t) && context.has(t)),
        others: tokens.filter((t) => !areas.has(t) && !context.has(t)),
    };
}
