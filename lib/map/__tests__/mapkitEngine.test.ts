import { describe, it, expect, beforeEach, vi } from "vitest";
import { createMapkitEngine } from "../mapkitEngine";
import { initMapkit, resetMapkitLoader, type MapkitGlobal } from "../mapkitLoader";
import type { EngineOptions, MarkerSpec } from "../engine";
import { mapkitTokenDeps, resetMapkitToken } from "../mapkitToken";

/* eslint-disable @typescript-eslint/no-explicit-any */
/** Apple の地図（MapKit JS）で描く。MapKit JS は偽物（形だけ）に差し替え、こちらが何を渡すかを見る */
type Ev = Record<string, Array<(e: any) => void>>;
let maps: any[] = [];
let mkEvents: Ev = {};
let initOpts: any = null;

function fakeMapkit(): MapkitGlobal {
    class Coordinate { constructor(public latitude: number, public longitude: number) {} }
    class CoordinateSpan { constructor(public latitudeDelta: number, public longitudeDelta: number) {} }
    class CoordinateRegion { constructor(public center: Coordinate, public span: CoordinateSpan) {} }
    class Annotation { constructor(public coordinate: Coordinate, public factory: () => HTMLElement, public options: any) {} }
    class FakeMap {
        events: Ev = {};
        annotations: any[] = [];
        selectedAnnotation: any = null;
        region: CoordinateRegion;
        destroyed = false;
        static ColorSchemes = { Dark: "dark", Light: "light" };
        constructor(public el: HTMLElement, public options: any) { this.region = options.region; maps.push(this); }
        addEventListener(t: string, fn: (e: any) => void) { (this.events[t] ||= []).push(fn); }
        removeEventListener(t: string, fn: (e: any) => void) { this.events[t] = (this.events[t] ?? []).filter((f) => f !== fn); }
        fire(t: string, e: any = {}) { for (const fn of this.events[t] ?? []) fn(e); }
        setRegionAnimated(r: CoordinateRegion) { this.fire("region-change-start"); this.region = r; this.fire("region-change-end"); }
        addAnnotations(list: any[]) { this.annotations.push(...list); }
        removeAnnotations(list: any[]) { this.annotations = this.annotations.filter((a) => !list.includes(a)); }
        removeAnnotation(a: any) { this.removeAnnotations([a]); }
        destroy() { this.destroyed = true; }
    }
    return {
        init: (o: any) => { initOpts = o; },
        language: "",
        addEventListener: (t: string, fn: (e: any) => void) => { (mkEvents[t] ||= []).push(fn); },
        removeEventListener: () => {},
        Map: FakeMap, Coordinate, CoordinateSpan, CoordinateRegion, Annotation,
        FeatureVisibility: { Hidden: "hidden", Visible: "visible", Adaptive: "adaptive" },
    };
}

const events = () => ({ onMoveEnd: vi.fn(), onZoomEnd: vi.fn(), onUserMoveStart: vi.fn(), onEmptyTap: vi.fn(), onFatal: vi.fn() });
const container = () => {
    const el = document.createElement("div");
    Object.defineProperty(el, "clientWidth", { value: 400 });
    Object.defineProperty(el, "clientHeight", { value: 600 });
    return el;
};
const opts = (over: Partial<EngineOptions> = {}): EngineOptions => ({
    initial: { view: { lat: 35.68, lng: 139.76, zoom: 10 } }, locale: "ja", reduceMotion: false, minZoom: 2, maxZoom: 18, events: events(), ...over,
});
const spec = (key: string, onActivate?: () => void): MarkerSpec => ({ key, lat: 35, lng: 139, el: document.createElement("div"), anchor: "bottom", z: 1, onActivate });

beforeEach(() => { maps = []; mkEvents = {}; initOpts = null; resetMapkitLoader(); resetMapkitToken(); });

describe("Apple の地図を作る", () => {
    it("地図は1回だけ作る。暗い表示・回さない・Apple の操作の部品は出さない（画面の自前のボタンを使う）", () => {
        createMapkitEngine(fakeMapkit(), container(), opts());
        expect(maps).toHaveLength(1);
        expect(maps[0].options).toMatchObject({
            colorScheme: "dark", isRotationEnabled: false, showsCompass: "hidden", showsZoomControl: false,
            showsMapTypeControl: false, showsUserLocationControl: false, showsUserLocation: false,
        });
    });

    it("見ている所は、ズーム（256px の物差し）と見える範囲を読み替えて行き来する", () => {
        const e = createMapkitEngine(fakeMapkit(), container(), opts());
        const v = e.getView();
        expect(v.lat).toBeCloseTo(35.68, 6);
        expect(v.zoom).toBeCloseTo(10, 6);
        e.zoomBy(1);
        expect(e.getView().zoom).toBeCloseTo(11, 6);
    });

    it("印を押すと、こちらの押した扱いにして、Apple の地図の選びをすぐ外す（続けて押せる）", () => {
        const e = createMapkitEngine(fakeMapkit(), container(), opts());
        const hit = vi.fn();
        e.setMarkers([spec("a", hit)]);
        const a = maps[0].annotations[0];
        expect(a.options).toMatchObject({ calloutEnabled: false, enabled: true, displayPriority: 1000 });
        maps[0].selectedAnnotation = a;
        maps[0].fire("select", { annotation: a });
        expect(hit).toHaveBeenCalledTimes(1);
        expect(maps[0].selectedAnnotation).toBeNull();
    });

    it("同じ鍵・同じ要素の印は作り直さない。消えた印は外す", () => {
        const e = createMapkitEngine(fakeMapkit(), container(), opts());
        const a = spec("a");
        e.setMarkers([a, spec("b")]);
        const first = maps[0].annotations[0];
        e.setMarkers([a]);
        expect(maps[0].annotations).toEqual([first]);
    });

    it("人が動かしたときだけ「動かし始めた」を知らせる（こちらが動かした回は知らせない）", () => {
        const o = opts();
        const e = createMapkitEngine(fakeMapkit(), container(), o);
        e.setView({ lat: 34, lng: 135, zoom: 8 });
        expect(o.events.onUserMoveStart).not.toHaveBeenCalled();
        maps[0].fire("region-change-start");
        expect(o.events.onUserMoveStart).toHaveBeenCalledTimes(1);
    });

    it("余白を押したら閉じる。印の上の押しは余白に数えない", () => {
        const o = opts();
        createMapkitEngine(fakeMapkit(), container(), o);
        const marker = document.createElement("div");
        marker.setAttribute("data-map-marker", "");
        maps[0].fire("single-tap", { domEvents: [{ target: marker }] });
        expect(o.events.onEmptyTap).not.toHaveBeenCalled();
        maps[0].fire("single-tap", { domEvents: [{ target: document.createElement("canvas") }] });
        expect(o.events.onEmptyTap).toHaveBeenCalledTimes(1);
    });

    it("途中で Apple に断られたら（error の知らせ）、画面に知らせる（予備の地図に替える）", () => {
        const mk = fakeMapkit();
        initMapkit(mk, "ja");
        const o = opts();
        const e = createMapkitEngine(mk, container(), o);
        for (const fn of mkEvents.error ?? []) fn({ status: "Unauthorized" });
        expect(o.events.onFatal).toHaveBeenCalledTimes(1);
        e.destroy();
        for (const fn of mkEvents.error ?? []) fn({ status: "Unauthorized" });
        expect(o.events.onFatal).toHaveBeenCalledTimes(1);
        expect(maps[0].destroyed).toBe(true);
    });

    it("init は1回だけ。トークンが取り直せなければ（上限の日）画面に知らせる", async () => {
        const mk = fakeMapkit();
        initMapkit(mk, "ja");
        initMapkit(mk, "en");
        expect(mk.language).toBe("en");
        const o = opts();
        createMapkitEngine(mk, container(), o);
        mapkitTokenDeps.fetch = async () => new Response(JSON.stringify({ mapkit: false, reason: "daily_limit" }));
        const done = vi.fn();
        initOpts.authorizationCallback(done);
        await vi.waitFor(() => expect(o.events.onFatal).toHaveBeenCalled());
        expect(done).not.toHaveBeenCalled();
        expect(initOpts.language).toBe("ja");
    });
});
