/**
 * 予備の地図（MapLibre）の暗い形（スタイル）。地図のデータは **OpenFreeMap**（https://openfreemap.org/ ）の
 * ベクターの地図（OpenMapTiles の形）。
 *
 * ## OpenFreeMap を選んだ理由（2026-12-02 owner「無料の範囲のみで絶対に課金されないように」）
 *
 *   - 鍵も登録も要らず、使った量に上限も請求も無い（公式の頁「no limits on the number of map views or requests」）。
 *     商用でも使ってよい。費用が出る業者（CARTO・Stadia・MapTiler・Mapbox・Google など）は無料の枠があっても使わない
 *   - 出典の表示は要る（© OpenMapTiles・Data from OpenStreetMap）。TileJSON の `attribution` を MapLibre が地図の隅に
 *     出すので、こちらでは消さない（`app/globals.css` は帯の色だけ暗くする）
 *   - 以前の `tile.openstreetmap.org` の画像は、OpenStreetMap の利用の決まりで、たくさん使うサイトには向かない。
 *     明るい画像を色で反転していたので濁って見えた
 *
 * ## 色（デザインの板「マップ」の模型の色・黒地に合わせて落ち着かせる）
 *
 *   陸 #1c1c1e・水 #1d2b3c・緑地 #26392b・道 #2c2c2e〜#48484a・境 #48484a・地名 #d1d1d6（大きい都市 #f2f2f7）・
 *   水の名前 #7d9cc0・縁取り #1c1c1e。**真鍮は使わない**（真鍮はピンと件数の印だけ）。
 *
 * 地名は日本語（`name:ja`）を先に出す。英語の表示のときは `name:en`。漢字・かなは端末の字で描く
 * （MapLibre の `localIdeographFontFamily`・`maplibreEngine.ts`）ので、字の画像は英数字の分だけ取りに行く。
 */

import type { StyleSpecification, ExpressionSpecification } from "maplibre-gl";

export const OPENFREEMAP_TILEJSON = "https://tiles.openfreemap.org/planet";
export const OPENFREEMAP_GLYPHS = "https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf";

export const MAP_COLORS = {
    land: "#1c1c1e",
    water: "#1d2b3c",
    park: "#26392b",
    wood: "#212a23",
    residential: "#202022",
    building: "#262628",
    roadMinor: "#2c2c2e",
    roadMajor: "#3a3a3c",
    motorway: "#48484a",
    rail: "#333335",
    boundary: "#48484a",
    label: "#d1d1d6",
    labelMajor: "#f2f2f7",
    labelMinor: "#a1a1a6",
    waterLabel: "#7d9cc0",
    halo: "#1c1c1e",
} as const;

/** 地名の言葉。日本語は `name:ja` → `name`、英語は `name:en` → `name_en` → `name` */
export function labelField(locale: "ja" | "en"): ExpressionSpecification {
    return locale === "en"
        ? ["coalesce", ["get", "name:en"], ["get", "name_en"], ["get", "name"]]
        : ["coalesce", ["get", "name:ja"], ["get", "name"]];
}

/** 地名を出す層（言葉を替えるときに `text-field` を差し替える） */
export const LABEL_LAYERS = ["water_name", "place_minor", "place_town", "place_city", "place_country"] as const;

const poly: ExpressionSpecification = ["match", ["geometry-type"], ["MultiPolygon", "Polygon"], true, false];
const line: ExpressionSpecification = ["match", ["geometry-type"], ["LineString", "MultiLineString"], true, false];
const point: ExpressionSpecification = ["match", ["geometry-type"], ["MultiPoint", "Point"], true, false];
const FONT = ["Noto Sans Regular"];
const FONT_BOLD = ["Noto Sans Bold"];

export function darkStyle(locale: "ja" | "en"): StyleSpecification {
    const text = labelField(locale);
    const c = MAP_COLORS;
    const halo = { "text-halo-color": c.halo, "text-halo-width": 1.4, "text-halo-blur": 0.2 };
    return {
        version: 8,
        name: "journey-photo-dark",
        glyphs: OPENFREEMAP_GLYPHS,
        sources: { openmaptiles: { type: "vector", url: OPENFREEMAP_TILEJSON } },
        layers: [
            { id: "background", type: "background", paint: { "background-color": c.land } },
            { id: "landuse_residential", type: "fill", source: "openmaptiles", "source-layer": "landuse", maxzoom: 12,
                filter: ["all", poly, ["==", ["get", "class"], "residential"]], paint: { "fill-color": c.residential } },
            { id: "landcover_wood", type: "fill", source: "openmaptiles", "source-layer": "landcover", minzoom: 8,
                filter: ["all", poly, ["==", ["get", "class"], "wood"]], paint: { "fill-color": c.wood, "fill-opacity": 0.8 } },
            { id: "landuse_park", type: "fill", source: "openmaptiles", "source-layer": "park",
                filter: poly, paint: { "fill-color": c.park, "fill-opacity": 0.9 } },
            { id: "water", type: "fill", source: "openmaptiles", "source-layer": "water",
                filter: ["all", poly, ["!=", ["get", "brunnel"], "tunnel"]], paint: { "fill-color": c.water } },
            { id: "waterway", type: "line", source: "openmaptiles", "source-layer": "waterway", minzoom: 8,
                filter: line, paint: { "line-color": c.water, "line-width": ["interpolate", ["linear"], ["zoom"], 8, 0.5, 14, 2] } },
            { id: "building", type: "fill", source: "openmaptiles", "source-layer": "building", minzoom: 14,
                paint: { "fill-color": c.building } },
            { id: "road_minor", type: "line", source: "openmaptiles", "source-layer": "transportation", minzoom: 11,
                filter: ["all", line, ["match", ["get", "class"], ["minor", "service"], true, false]],
                layout: { "line-cap": "round", "line-join": "round" },
                paint: { "line-color": c.roadMinor, "line-width": ["interpolate", ["exponential", 1.5], ["zoom"], 11, 0.5, 18, 10] } },
            { id: "road_major", type: "line", source: "openmaptiles", "source-layer": "transportation", minzoom: 7,
                filter: ["all", line, ["match", ["get", "class"], ["primary", "secondary", "tertiary", "trunk"], true, false]],
                layout: { "line-cap": "round", "line-join": "round" },
                paint: { "line-color": c.roadMajor, "line-width": ["interpolate", ["exponential", 1.5], ["zoom"], 7, 0.5, 18, 16] } },
            { id: "road_motorway", type: "line", source: "openmaptiles", "source-layer": "transportation", minzoom: 5,
                filter: ["all", line, ["==", ["get", "class"], "motorway"]],
                layout: { "line-cap": "round", "line-join": "round" },
                paint: { "line-color": c.motorway, "line-width": ["interpolate", ["exponential", 1.5], ["zoom"], 5, 0.6, 18, 18] } },
            { id: "railway", type: "line", source: "openmaptiles", "source-layer": "transportation", minzoom: 10,
                filter: ["all", line, ["==", ["get", "class"], "rail"]],
                paint: { "line-color": c.rail, "line-width": ["interpolate", ["linear"], ["zoom"], 10, 0.5, 16, 2] } },
            { id: "boundary_state", type: "line", source: "openmaptiles", "source-layer": "boundary", minzoom: 5,
                filter: ["all", ["==", ["get", "admin_level"], 4], ["!=", ["get", "maritime"], 1]],
                paint: { "line-color": c.boundary, "line-width": 0.6, "line-dasharray": [2, 2], "line-opacity": 0.7 } },
            { id: "boundary_country", type: "line", source: "openmaptiles", "source-layer": "boundary",
                filter: ["all", ["==", ["get", "admin_level"], 2], ["!=", ["get", "maritime"], 1]],
                paint: { "line-color": c.boundary, "line-width": ["interpolate", ["linear"], ["zoom"], 2, 0.6, 10, 1.5] } },
            { id: "water_name", type: "symbol", source: "openmaptiles", "source-layer": "water_name",
                filter: point,
                layout: { "text-field": text, "text-font": FONT, "text-size": 12, "text-max-width": 8 },
                paint: { "text-color": c.waterLabel, ...halo } },
            { id: "place_minor", type: "symbol", source: "openmaptiles", "source-layer": "place", minzoom: 11,
                filter: ["all", point, ["match", ["get", "class"], ["village", "suburb", "quarter", "neighbourhood"], true, false]],
                layout: { "text-field": text, "text-font": FONT, "text-size": 11, "text-max-width": 8 },
                paint: { "text-color": c.labelMinor, ...halo } },
            { id: "place_town", type: "symbol", source: "openmaptiles", "source-layer": "place", minzoom: 8,
                filter: ["all", point, ["==", ["get", "class"], "town"]],
                layout: { "text-field": text, "text-font": FONT, "text-size": ["interpolate", ["linear"], ["zoom"], 8, 11, 14, 14], "text-max-width": 8 },
                paint: { "text-color": c.label, ...halo } },
            { id: "place_city", type: "symbol", source: "openmaptiles", "source-layer": "place", minzoom: 4,
                filter: ["all", point, ["==", ["get", "class"], "city"]],
                layout: {
                    "text-field": text, "text-font": FONT_BOLD, "text-max-width": 8,
                    "text-size": ["interpolate", ["linear"], ["zoom"], 4, ["case", ["<=", ["get", "rank"], 3], 13, 11], 12, 17],
                },
                paint: { "text-color": c.labelMajor, ...halo } },
            { id: "place_country", type: "symbol", source: "openmaptiles", "source-layer": "place", maxzoom: 6,
                filter: ["all", point, ["==", ["get", "class"], "country"]],
                layout: { "text-field": text, "text-font": FONT_BOLD, "text-size": 13, "text-max-width": 8, "text-transform": "none" },
                paint: { "text-color": c.labelMinor, ...halo } },
        ],
    };
}
