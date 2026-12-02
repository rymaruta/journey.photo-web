/**
 * 見ている所（中心＋ズーム）と、見えている範囲（中心＋緯度経度の幅）の読み替え（純関数）。
 *
 * Apple の地図（MapKit JS）はズームの数を持たず、見える範囲（`CoordinateRegion`）で動かす。こちらの決まり
 * （束ね方・URL の `#z/緯度/経度`・控え）は **256px のタイルのズーム**なので、枠の大きさ（CSS px）を使って
 * Web メルカトルの上で読み替える。予備の MapLibre は 512px のタイルで、ズームが 1 小さい（`MAPLIBRE_ZOOM_OFFSET`）。
 */

import { project, unproject } from "../utils/mapClusters";
import type { MapBounds } from "../utils/mapFilter";
import type { MapView } from "../utils/mapView";

/** MapLibre のズーム ＝ こちらのズーム − 1（512px のタイル） */
export const MAPLIBRE_ZOOM_OFFSET = 1;

export type Region = { lat: number; lng: number; latDelta: number; lngDelta: number };
export type Size = { width: number; height: number };

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

/** 見ている所 → 見えている範囲（枠の大きさで決まる） */
export function regionForView(view: MapView, size: Size): Region {
    const c = project(view.lat, view.lng, view.zoom);
    const top = unproject(c.x, c.y - size.height / 2, view.zoom);
    const bottom = unproject(c.x, c.y + size.height / 2, view.zoom);
    const lngDelta = (360 * size.width) / (256 * 2 ** view.zoom);
    // 中心は Web メルカトルの真ん中（緯度の幅の真ん中ではない）。MapKit の `CoordinateRegion` も中心と幅で持つので、
    // 中心はそのまま渡し、幅は上下の差にする
    return { lat: view.lat, lng: view.lng, latDelta: Math.abs(top.lat - bottom.lat), lngDelta };
}

/** 見えている範囲 → 見ている所（ズームは横の幅から決める） */
export function viewForRegion(region: Region, size: Size): MapView {
    const width = Math.max(1, size.width);
    const lngDelta = region.lngDelta > 0 ? region.lngDelta : 360;
    const zoom = Math.log2((360 * width) / (256 * lngDelta));
    return { lat: region.lat, lng: region.lng, zoom };
}

/**
 * 範囲が枠（余白を引いた残り）に収まる見ている所。ズームは `minZoom`〜`maxZoom` に収める。
 * 日付変更線をまたぐ範囲（west > east）は東を 360 足して測る
 */
export function fitView(bounds: MapBounds, size: Size, opts: { padding: number; maxZoom: number; minZoom: number }): MapView {
    const east = bounds.east < bounds.west ? bounds.east + 360 : bounds.east;
    const a = project(bounds.north, bounds.west, 0);
    const b = project(bounds.south, east, 0);
    const w = Math.max(1, size.width - opts.padding * 2);
    const h = Math.max(1, size.height - opts.padding * 2);
    const dx = Math.max(1e-9, Math.abs(b.x - a.x));
    const dy = Math.max(1e-9, Math.abs(b.y - a.y));
    const zoom = clamp(Math.min(Math.log2(w / dx), Math.log2(h / dy)), opts.minZoom, opts.maxZoom);
    const mid = unproject((a.x + b.x) / 2, (a.y + b.y) / 2, 0);
    const lng = mid.lng > 180 ? mid.lng - 360 : mid.lng;
    return { lat: mid.lat, lng, zoom };
}
