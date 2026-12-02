import { describe, it, expect, beforeEach, vi } from "vitest";
import type { EngineOptions, MarkerSpec } from "../engine";

/* eslint-disable @typescript-eslint/no-explicit-any */
/** 予備の地図（MapLibre）で描く。MapLibre は WebGL が要るので偽物に差し替え、こちらが何を渡すかを見る */
const ml = vi.hoisted(() => ({ maps: [] as any[], markers: [] as any[] }));
vi.mock("maplibre-gl", () => {
    class FakeMap {
        events: Record<string, Array<(e: any) => void>> = {};
        zoom: number;
        center: { lat: number; lng: number };
        touchZoomRotate = { disableRotation: vi.fn() };
        keyboard = { disableRotation: vi.fn() };
        removed = false;
        layout: Record<string, unknown> = {};
        constructor(public options: any) {
            this.zoom = options.zoom ?? 4;
            this.center = options.center ? { lng: options.center[0], lat: options.center[1] } : { lat: 36, lng: 138 };
            ml.maps.push(this);
        }
        on(t: string, fn: (e: any) => void) { (this.events[t] ||= []).push(fn); return this; }
        once(t: string, fn: (e: any) => void) { return this.on(t, fn); }
        fire(t: string, e: any = {}) { for (const fn of this.events[t] ?? []) fn(e); }
        getZoom() { return this.zoom; }
        getCenter() { return this.center; }
        getBounds() { return { getSouth: () => 30, getWest: () => 170, getNorth: () => 40, getEast: () => 190 }; }
        jumpTo(o: any) { this.center = { lng: o.center[0], lat: o.center[1] }; this.zoom = o.zoom; }
        fitBounds = vi.fn();
        zoomIn = vi.fn();
        zoomOut = vi.fn();
        isStyleLoaded() { return true; }
        getLayer() { return {}; }
        setLayoutProperty(id: string, k: string, v: unknown) { this.layout[`${id}.${k}`] = v; }
        resize = vi.fn();
        remove() { this.removed = true; }
    }
    class Marker {
        lngLat: [number, number] = [0, 0];
        removed = false;
        constructor(public options: any) { ml.markers.push(this); }
        setLngLat(p: [number, number]) { this.lngLat = p; return this; }
        addTo() { return this; }
        remove() { this.removed = true; }
    }
    return { Map: FakeMap, Marker };
});
vi.mock("maplibre-gl/dist/maplibre-gl.css", () => ({}));

const { createMaplibreEngine } = await import("../maplibreEngine");

const events = () => ({ onMoveEnd: vi.fn(), onZoomEnd: vi.fn(), onUserMoveStart: vi.fn(), onEmptyTap: vi.fn(), onFatal: vi.fn() });
const opts = (over: Partial<EngineOptions> = {}): EngineOptions => ({
    initial: { view: { lat: 35.68, lng: 139.76, zoom: 10 } }, locale: "ja", reduceMotion: false, minZoom: 2, maxZoom: 18, events: events(), ...over,
});
const spec = (key: string, onActivate?: () => void): MarkerSpec => {
    const el = document.createElement("div");
    el.setAttribute("data-map-marker", "");
    return { key, lat: 35, lng: 139, el, anchor: "center", z: 7, priority: "high", onActivate };
};

beforeEach(() => { ml.maps.length = 0; ml.markers.length = 0; });

describe("予備の地図を作る", () => {
    it("OpenFreeMap の暗い形で、回さない・傾けない。出所の表示は出す（畳んだ形）", () => {
        createMaplibreEngine(document.createElement("div"), opts());
        const o = ml.maps[0].options;
        expect(o.style.sources.openmaptiles.url).toBe("https://tiles.openfreemap.org/planet");
        expect(o).toMatchObject({ dragRotate: false, pitchWithRotate: false, touchPitch: false, attributionControl: { compact: true } });
        expect(ml.maps[0].touchZoomRotate.disableRotation).toHaveBeenCalled();
    });

    it("ズームは MapLibre の 512px の物差しに読み替える（こちらの 10 → MapLibre の 9）", () => {
        const e = createMaplibreEngine(document.createElement("div"), opts());
        expect(ml.maps[0].options.zoom).toBe(9);
        expect(ml.maps[0].options).toMatchObject({ minZoom: 1, maxZoom: 17 });
        expect(e.getView().zoom).toBe(10);
        e.setView({ lat: 34, lng: 135, zoom: 12 });
        expect(ml.maps[0].zoom).toBe(11);
    });

    it("最初に範囲（日本全体）で開くときは、範囲と余白を渡す", () => {
        createMaplibreEngine(document.createElement("div"), opts({ initial: { bounds: { south: 24, west: 122.9, north: 45.6, east: 146 }, padding: 8, maxZoom: 12 } }));
        expect(ml.maps[0].options.bounds).toEqual([[122.9, 24], [146, 45.6]]);
        expect(ml.maps[0].options.fitBoundsOptions).toEqual({ padding: 8, maxZoom: 11 });
    });

    it("見えている範囲は経度を ±180 に畳んで返す", () => {
        const e = createMaplibreEngine(document.createElement("div"), opts());
        expect(e.getBounds()).toEqual({ south: 30, west: 170, north: 40, east: -170 });
    });

    it("印は DOM をそのまま渡す。押すと知らせ、地図の余白の押しには数えない", () => {
        const o = opts();
        const e = createMaplibreEngine(document.createElement("div"), o);
        const hit = vi.fn();
        const s = spec("a", hit);
        e.setMarkers([s]);
        expect(ml.markers[0].options).toEqual({ element: s.el, anchor: "center" });
        expect(s.el.style.zIndex).toBe("7");
        s.el.click();
        expect(hit).toHaveBeenCalledTimes(1);
        ml.maps[0].fire("click", { originalEvent: { target: s.el } });
        expect(o.events.onEmptyTap).not.toHaveBeenCalled();
        ml.maps[0].fire("click", { originalEvent: { target: document.createElement("canvas") } });
        expect(o.events.onEmptyTap).toHaveBeenCalledTimes(1);
    });

    it("同じ印は作り直さず、消えた印は外す", () => {
        const e = createMaplibreEngine(document.createElement("div"), opts());
        const a = spec("a");
        e.setMarkers([a, spec("b")]);
        e.setMarkers([a]);
        expect(ml.markers).toHaveLength(2);
        expect(ml.markers[1].removed).toBe(true);
        expect(ml.markers[0].removed).toBe(false);
    });

    it("人が動かしたときだけ「動かし始めた」。ズームが変わったら束ね直しを知らせる", () => {
        const o = opts();
        createMaplibreEngine(document.createElement("div"), o);
        ml.maps[0].fire("movestart", {});
        expect(o.events.onUserMoveStart).not.toHaveBeenCalled();
        ml.maps[0].fire("movestart", { originalEvent: {} });
        expect(o.events.onUserMoveStart).toHaveBeenCalledTimes(1);
        ml.maps[0].zoom = 12;
        ml.maps[0].fire("moveend");
        expect(o.events.onMoveEnd).toHaveBeenCalledTimes(1);
        expect(o.events.onZoomEnd).toHaveBeenCalledTimes(1);
    });

    it("「動きを減らす」設定なら寄せ・ズームを動かさない", () => {
        const e = createMaplibreEngine(document.createElement("div"), opts({ reduceMotion: true }));
        expect(ml.maps[0].options.fadeDuration).toBe(0);
        e.zoomBy(1);
        expect(ml.maps[0].zoomIn).toHaveBeenCalledWith({ animate: false });
        e.fitBounds({ south: 1, west: 2, north: 3, east: 4 }, { padding: 48, maxZoom: 18 });
        expect(ml.maps[0].fitBounds).toHaveBeenCalledWith([[2, 1], [4, 3]], { padding: 48, maxZoom: 17, animate: false });
    });

    it("言葉を替えたら地名の層だけ替える（作り直さない）", () => {
        const e = createMaplibreEngine(document.createElement("div"), opts());
        e.setLocale("en");
        expect(ml.maps).toHaveLength(1);
        expect(ml.maps[0].layout["place_city.text-field"]).toEqual(["coalesce", ["get", "name:en"], ["get", "name_en"], ["get", "name"]]);
    });
});
