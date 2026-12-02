// lib/data/spotSampleSource.ts
//
// **作例の出どころの名前**（画面と台帳の両方で使う・2026-12-02 に `spotSamples.ts` から分けた）。
// 画面（クライアント）からも読むので、**台帳の JSON を import しない**（`spotSamples.ts` は台帳ごと読む）。
// 以前は画面（`SpotGuideClient` の `sampleSourceName`）と台帳（`sourceNameOf`）に同じ決まりが2つあった。

import type { SpotSampleSource } from "./spotSamples";

/** Commons の作例の出どころの名前（`source` を持たない1枚はこれ） */
export const COMMONS_SOURCE_NAME = "Wikimedia Commons";

/** 表示の形の1枚の出どころの名前（`source` が無ければ Wikimedia Commons） */
export function sourceNameOf(s: { source?: SpotSampleSource }): SpotSampleSource["name"] {
    return s.source?.name ?? COMMONS_SOURCE_NAME;
}
