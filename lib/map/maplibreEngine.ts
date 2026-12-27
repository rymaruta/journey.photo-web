/**
 * 予備の地図（MapLibre GL JS と OpenFreeMap）で描く（`engine.ts` の決まり・形は `darkStyle.ts`）。
 *
 * 鍵が届くまでの間と、Apple の地図の上限に届いた日に出る。どちらで描いても操作は同じ:
 *   - 1本の指で動かす・2本の指で広げる（回さない・傾けない）。ホイール・ダブルタップで寄る
 *   - 操作のボタン（＋・−・現在地）は画面の自前のもの。MapLibre の部品は出所の表示だけ
 *
 * MapLibre（約 270KB・gzip）は**この描き手を作るときだけ**読む（`createMapEngine.ts` が動的に読み込む）。
 *
 * 2026-12-02 判断: 版は 5 の系統（`^5`）。6 は描画の下働き（worker）を別のファイル（`new URL(…, import.meta.url)`）から
 * 読むが、Next の束ね方（Turbopack）ではその道が解けず「Worker failed to load」で地図が出なかった（Playwright で確かめた）。
 * 5 は下働きを同じファイルに持つ。6 に上げるのは、Next がその道を解けるようになったか、下働きのファイルを自前で
 * 配る仕組み（`setWorkerUrl`）を足したとき
 */

import { Map as MaplibreMap, Marker } from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import type { EngineOptions, MapEngine } from "./engine";
import { isOnMarker } from "./engine";
import { darkStyle, labelField, LABEL_LAYERS } from "./darkStyle";
import { MAPLIBRE_ZOOM_OFFSET } from "./viewMath";
import { normalizeBounds, type MapBounds } from "../utils/mapFilter";
import type { MapView } from "../utils/mapView";

/** 漢字・かなは端末の字で描く（字の画像を取りに行かない・日本語の字の形が端末と同じになる） */
const LOCAL_CJK_FONT = "'Hiragino Sans', 'Hiragino Kaku Gothic ProN', 'Noto Sans JP', 'Yu Gothic', sans-serif";

export function createMaplibreEngine(container: HTMLElement, opts: EngineOptions): MapEngine {
    const off = MAPLIBRE_ZOOM_OFFSET;
    const init = opts.initial;
    const map = new MaplibreMap({
        container,
        style: darkStyle(opts.locale),
        ...("view" in init
            ? { center: [init.view.lng, init.view.lat] as [number, number], zoom: init.view.zoom - off }
            : { bounds: [[init.bounds.west, init.bounds.south], [init.bounds.east, init.bounds.north]] as [[number, number], [number, number]],
                fitBoundsOptions: { padding: init.padding, maxZoom: init.maxZoom - off } }),
        minZoom: opts.minZoom - off,
        maxZoom: opts.maxZoom - off,
        // 回さない・傾けない（アプリの地図と同じ）
        dragRotate: false,
        pitchWithRotate: false,
        touchPitch: false,
        maxPitch: 0,
        // 出所の表示（OpenFreeMap・© OpenMapTiles・OpenStreetMap）は消さない。狭い画面では畳んだ形
        attributionControl: { compact: true },
        localIdeographFontFamily: LOCAL_CJK_FONT,
        fadeDuration: opts.reduceMotion ? 0 : 300,
        // 読み上げの名前は画面の外枠が持つ（`PhotoMap` の region）
    });
    map.touchZoomRotate.disableRotation();
    map.keyboard.disableRotation();

    // 出所の帯は CSS（`--map-inset`）で同じだけ上げる
    const setInset = (px: number) => map.setPadding({ top: 0, left: 0, right: 0, bottom: Math.max(0, Math.round(px)) });
    if (opts.bottomInset) {
        setInset(opts.bottomInset);
        // 範囲で開いたときは、覆いを引いた所にもう一度合わせる（余白だけ足すと上へずれる）
        if ("bounds" in init) {
            const b = init.bounds;
            map.fitBounds([[b.west, b.south], [b.east, b.north]], { padding: init.padding, maxZoom: init.maxZoom - off, animate: false });
        }
    }

    const markers = new Map<string, { m: Marker; el: HTMLElement }>();
    const animate = !opts.reduceMotion;

    map.on("movestart", (e) => { if ((e as { originalEvent?: unknown }).originalEvent) opts.events.onUserMoveStart(); });
    map.on("moveend", () => opts.events.onMoveEnd());
    map.on("click", (e) => { if (!isOnMarker(e.originalEvent?.target)) opts.events.onEmptyTap(); });

    const view = (): MapView => {
        const c = map.getCenter();
        return { lat: c.lat, lng: c.lng, zoom: map.getZoom() + off };
    };

    return {
        kind: "maplibre",
        getView: view,
        getBounds(): MapBounds {
            const b = map.getBounds();
            return normalizeBounds({ south: b.getSouth(), west: b.getWest(), north: b.getNorth(), east: b.getEast() });
        },
        setView(v) {
            map.jumpTo({ center: [v.lng, v.lat], zoom: v.zoom - off });
        },
        fitBounds(b, o) {
            const east = b.east < b.west ? b.east + 360 : b.east;
            map.fitBounds([[b.west, b.south], [east, b.north]], { padding: o.padding, maxZoom: o.maxZoom - off, animate });
        },
        zoomBy(delta) {
            if (delta > 0) map.zoomIn({ animate });
            else map.zoomOut({ animate });
        },
        setMarkers(list) {
            const next = new Set(list.map((s) => s.key));
            for (const [k, v] of markers) {
                if (!next.has(k)) { v.m.remove(); markers.delete(k); }
            }
            for (const spec of list) {
                const had = markers.get(spec.key);
                if (had && had.el === spec.el) {
                    had.m.setLngLat([spec.lng, spec.lat]);
                    continue;
                }
                had?.m.remove();
                spec.el.style.zIndex = String(spec.z);
                if (spec.onActivate) {
                    const fn = spec.onActivate;
                    spec.el.addEventListener("click", (ev) => { ev.stopPropagation(); fn(); });
                }
                const m = new Marker({ element: spec.el, anchor: spec.anchor }).setLngLat([spec.lng, spec.lat]).addTo(map);
                markers.set(spec.key, { m, el: spec.el });
            }
        },
        setLocale(locale) {
            const apply = () => {
                for (const id of LABEL_LAYERS) if (map.getLayer(id)) map.setLayoutProperty(id, "text-field", labelField(locale));
            };
            if (map.isStyleLoaded()) apply();
            else map.once("styledata", apply);
        },
        setBottomInset: setInset,
        resize() {
            map.resize();
        },
        destroy() {
            for (const v of markers.values()) v.m.remove();
            markers.clear();
            map.remove();
        },
    };
}
