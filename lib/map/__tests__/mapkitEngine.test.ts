import { describe, it, expect, beforeEach, vi } from "vitest";
import { createMapkitEngine, LEGAL_ZONE } from "../mapkitEngine";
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
        static MapTypes = { Standard: "standard", MutedStandard: "mutedStandard" };
        colorScheme = "";
        /** 偽物の画面の座標: 経度 135 が左端（x=0）、1 度で 10px。緯度 30 が下端（y=600）、1 度で 10px 上へ */
        convertCoordinateToPointOnPage(c: Coordinate) { return { x: (c.longitude - 135) * 10, y: 600 - (c.latitude - 30) * 10 }; }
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
        Padding: class { constructor(public top: number, public right: number, public bottom: number, public left: number) {} },
        Map: FakeMap, Coordinate, CoordinateSpan, CoordinateRegion, Annotation,
        FeatureVisibility: { Hidden: "hidden", Visible: "visible", Adaptive: "adaptive" },
        PointOfInterestFilter: { excludingAllCategories: "no-poi" },
    };
}

const events = () => ({ onMoveEnd: vi.fn(), onUserMoveStart: vi.fn(), onEmptyTap: vi.fn(), onFatal: vi.fn() });
const container = () => {
    const el = document.createElement("div");
    Object.defineProperty(el, "clientWidth", { value: 400 });
    Object.defineProperty(el, "clientHeight", { value: 600 });
    return el;
};
const opts = (over: Partial<EngineOptions> = {}): EngineOptions => ({
    initial: { view: { lat: 35.68, lng: 139.76, zoom: 10 } }, locale: "ja", reduceMotion: false, minZoom: 2, maxZoom: 18, events: events(), ...over,
});
const spec = (key: string, onActivate?: () => void, at = { lat: 35, lng: 139 }): MarkerSpec => {
    const el = document.createElement("div");
    el.style.width = "44px";
    el.style.height = "44px";
    return { key, ...at, el, anchor: "bottom", z: 1, priority: "high", onActivate };
};

beforeEach(() => { maps = []; mkEvents = {}; initOpts = null; resetMapkitLoader(); resetMapkitToken(); });

describe("Apple の地図を作る", () => {
    it("地図は1回だけ作る。暗い表示・回さない・Apple の操作の部品は出さない（画面の自前のボタンを使う）", () => {
        createMapkitEngine(fakeMapkit(), container(), opts());
        expect(maps).toHaveLength(1);
        expect(maps[0].options).toMatchObject({
            colorScheme: "dark", mapType: "standard", pointOfInterestFilter: "no-poi",
            isRotationEnabled: false, showsCompass: "hidden", showsZoomControl: false,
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
        expect(a.options).toMatchObject({ calloutEnabled: false, enabled: true, displayPriority: 750, collisionMode: "circle" });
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

    // 本番の画面写真（2026-12-02）: 開いたときから「この範囲で探す」（当時は「このエリアを検索」）が出ていた。Apple の地図は作った直後にも
    // region-change-start を出すので、指・ホイール・キーの入力があったときだけ人の操作とみなす
    it("人が動かしたときだけ「動かし始めた」を知らせる（作った直後・こちらが動かした回は知らせない）", () => {
        const o = opts();
        const el = container();
        const e = createMapkitEngine(fakeMapkit(), el, o);
        maps[0].fire("region-change-start");
        maps[0].fire("region-change-end");
        e.setView({ lat: 34, lng: 135, zoom: 8 });
        e.fitBounds({ south: 30, west: 130, north: 40, east: 140 }, { padding: 8, maxZoom: 12 });
        expect(o.events.onUserMoveStart).not.toHaveBeenCalled();
        el.dispatchEvent(new Event("pointerdown"));
        maps[0].fire("region-change-start");
        expect(o.events.onUserMoveStart).toHaveBeenCalledTimes(1);
        window.dispatchEvent(new Event("pointerup"));
        el.dispatchEvent(new Event("wheel"));
        maps[0].fire("region-change-start");
        expect(o.events.onUserMoveStart).toHaveBeenCalledTimes(2);
    });

    it("重なったときに残す順を Apple の地図に渡す（写真 ＞ スポット ＞ スポットの束・必ず出すもの）", () => {
        const e = createMapkitEngine(fakeMapkit(), container(), opts());
        const mkSpec = (key: string, priority: MarkerSpec["priority"]) => ({ ...spec(key), priority });
        e.setMarkers([mkSpec("r", "required"), mkSpec("h", "high"), mkSpec("n", "normal"), mkSpec("l", "low")]);
        expect(maps[0].annotations.map((a: any) => a.options.displayPriority)).toEqual([1000, 750, 500, 250]);
    });

    // 本番の画面写真（2026-12-02・1280px）: 「リーガル」の上にピンの塊（観光スポットの束）が重なっていた。
    // Apple の `annotation.visible = false` は自前の要素の印には効かなかったので、要素そのものを隠す。
    // **開いた直後**（動き終わりの知らせが来る前）に入れた印でも隠れること
    it("Apple のロゴと「リーガル」の場所（左下）にかかる印は、開いた直後から隠す（要素そのものを隠す）", () => {
        const el = container();
        Object.defineProperty(el, "getBoundingClientRect", { value: () => ({ left: 0, top: 0, width: 400, height: 600, right: 400, bottom: 600 }) });
        const e = createMapkitEngine(fakeMapkit(), el, opts());
        // 左下（x=20・下端）にかかる束（真ん中が座標・36 の丸）と、写真のピン、離れた印
        const cluster = { ...spec("cluster", () => {}, { lat: 30.5, lng: 137 }), anchor: "center" as const };
        cluster.el.style.width = "36px";
        cluster.el.style.height = "36px";
        const onLegal = spec("legal", undefined, { lat: 30.1, lng: 137 });
        const away = spec("away", undefined, { lat: 50, lng: 150 });
        e.setMarkers([cluster, onLegal, away]);
        // 動き終わりの知らせが来る前（開いた直後）に、もう隠れている
        expect(cluster.el.style.visibility).toBe("hidden");
        expect(onLegal.el.style.visibility).toBe("hidden");
        expect(away.el.style.visibility).toBe("");
        // 動いて外れたら出す
        onLegal.lat = 40;
        maps[0].fire("region-change-end");
        expect(onLegal.el.style.visibility).toBe("");
        expect(cluster.el.style.visibility).toBe("hidden");
        expect(LEGAL_ZONE.width).toBeGreaterThanOrEqual(120);
    });

    // 下のタブと、押したピンのシートに覆われるぶん。Apple のロゴと「リーガル」は、いつも見える所に出す（利用の決まり）
    it("下の覆いを余白として渡し、ロゴにかかる印もその上で数える。見ている中心は変えない", () => {
        const el = container();
        Object.defineProperty(el, "getBoundingClientRect", { value: () => ({ left: 0, top: 0, width: 400, height: 600, right: 400, bottom: 600 }) });
        const e = createMapkitEngine(fakeMapkit(), el, opts({ bottomInset: 84 }));
        expect(maps[0].options.padding.bottom).toBe(84);
        expect(e.getView().zoom).toBeCloseTo(10, 6);
        // y=500 は、覆いが 84 なら（ロゴの帯は 516 より上）隠し、覆いが無ければ出す
        const pin = spec("pin", undefined, { lat: 40, lng: 137 });
        e.setMarkers([pin]);
        expect(pin.el.style.visibility).toBe("hidden");
        const center = { ...maps[0].region.center };
        e.setBottomInset(0);
        expect((maps[0] as any).padding.bottom).toBe(0);
        expect(maps[0].region.center).toEqual(center);
        expect(pin.el.style.visibility).toBe("");
    });

    it("写真の束は、下に出る枚数の札までロゴに重ねない", () => {
        const el = container();
        Object.defineProperty(el, "getBoundingClientRect", { value: () => ({ left: 0, top: 0, width: 400, height: 600, right: 400, bottom: 600 }) });
        const e = createMapkitEngine(fakeMapkit(), el, opts());
        const lat = 30 + (LEGAL_ZONE.height + 30) / 10;   // 印の下端は帯の 8px 上
        const bare = { ...spec("bare", undefined, { lat, lng: 137 }), anchor: "center" as const };
        const labeled = { ...spec("labeled", undefined, { lat, lng: 137 }), anchor: "center" as const };
        labeled.el.dataset.below = "22";
        e.setMarkers([bare, labeled]);
        expect(bare.el.style.visibility).toBe("");
        expect(labeled.el.style.visibility).toBe("hidden");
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

describe("印の位置と、最初の絵が描き終わるまでの印", () => {
    const boxed = () => {
        const el = container();
        Object.defineProperty(el, "getBoundingClientRect", { value: () => ({ left: 0, top: 0, width: 400, height: 600, right: 400, bottom: 600 }) });
        return el;
    };
    const copies = (el: HTMLElement) => [...(el.querySelector("[data-early-markers]")?.children ?? [])] as HTMLElement[];

    it("真ん中で指す印は、高さの半分だけ下げる（Apple の `anchorOffset` は正の値で上へ動く）", () => {
        const e = createMapkitEngine(fakeMapkit(), container(), opts());
        e.setMarkers([{ ...spec("c"), anchor: "center" as const }, spec("b")]);
        expect(maps[0].annotations.map((a: any) => a.options.anchorOffset.y)).toEqual([-22, 0]);
    });

    const layer = (el: HTMLElement) => el.querySelector<HTMLElement>("[data-early-markers]");
    const frame = () => new Promise<void>((r) => { requestAnimationFrame(() => requestAnimationFrame(() => r())); });
    const tapAt = (el: HTMLElement, x: number, y: number) => el.dispatchEvent(new MouseEvent("click", { clientX: x, clientY: y, bubbles: true }));

    it("絵を待たずに、写しを本物と同じ場所に出す。描き終わったら外れる", async () => {
        const el = boxed();
        const e = createMapkitEngine(fakeMapkit(), el, opts());
        // 偽物の座標: 経度 155 → x=200、緯度 60 → y=300
        e.setMarkers([{ ...spec("c", undefined, { lat: 60, lng: 155 }), anchor: "center" as const }]);
        await frame();
        const [c] = copies(el);
        expect([c.style.left, c.style.top]).toEqual(["178px", "278px"]);
        maps[0].fire("complete");
        await vi.waitFor(() => expect(layer(el)).toBeNull());
    });

    it("写しは指を受けず（動かす操作は地図へ届く）、押した所の印だけが1回動く。余白を押した扱いにもしない", async () => {
        const el = boxed();
        const o = opts();
        const e = createMapkitEngine(fakeMapkit(), el, o);
        const tap = vi.fn();
        e.setMarkers([{ ...spec("c", tap, { lat: 60, lng: 155 }), anchor: "center" as const }]);
        await frame();
        expect(copies(el)[0].style.pointerEvents).toBe("none");
        tapAt(el, 20, 20);
        expect(tap).not.toHaveBeenCalled();
        tapAt(el, 205, 305);
        maps[0].fire("single-tap", { domEvents: [{ target: document.createElement("canvas") }] });
        expect(tap).toHaveBeenCalledTimes(1);
        expect(o.events.onEmptyTap).not.toHaveBeenCalled();
    });

    it("動いている間は出さない。途中で印が届いても、止まるまで出さない", async () => {
        const el = boxed();
        const e = createMapkitEngine(fakeMapkit(), el, opts());
        e.setMarkers([spec("a", undefined, { lat: 60, lng: 155 })]);
        await frame();
        // 作った直後の「動き始めた」は、終わりの知らせが長く来ない。隠さない
        maps[0].fire("region-change-start");
        expect(layer(el)?.style.display).toBe("");
        el.dispatchEvent(new Event("pointerdown"));
        maps[0].fire("region-change-start");
        expect(layer(el)?.style.display).toBe("none");
        e.setMarkers([spec("a2", undefined, { lat: 60, lng: 150 })]);
        await frame();
        expect(layer(el)?.style.display).toBe("none");
        maps[0].fire("region-change-end");
        await frame();
        expect(layer(el)?.style.display).toBe("");
        expect(copies(el)).toHaveLength(1);
        e.destroy();
        expect(layer(el)).toBeNull();
    });

    it("「終わった」が来なくても、指が離れて地図が止まっていれば出し直す", async () => {
        const el = boxed();
        const e = createMapkitEngine(fakeMapkit(), el, opts());
        e.setMarkers([spec("a", undefined, { lat: 60, lng: 155 })]);
        await frame();
        el.dispatchEvent(new Event("pointerdown"));
        maps[0].fire("region-change-start");
        await new Promise((r) => setTimeout(r, 500));
        expect(layer(el)?.style.display).toBe("none");
        window.dispatchEvent(new Event("pointerup"));
        await vi.waitFor(() => expect(layer(el)?.style.display).toBe(""));
    });

    it("選んだ印の見た目（class）は写しにも移る。変わらない印の写しは使い回す", async () => {
        const el = boxed();
        const e = createMapkitEngine(fakeMapkit(), el, opts());
        const a = spec("a", undefined, { lat: 60, lng: 155 });
        const b = spec("b", undefined, { lat: 60, lng: 165 });
        a.el.appendChild(document.createElement("span"));
        e.setMarkers([a, b]);
        await frame();
        const before = copies(el);
        a.el.firstElementChild!.classList.add("is-selected");
        await vi.waitFor(() => expect(copies(el)[0].querySelector(".is-selected")).not.toBeNull());
        expect(copies(el)[1]).toBe(before[1]);
    });

    it("ロゴの場所には出さない。重なる印は残す順の高い方だけ（選んだ印と現在地は、重なっても両方出す）", async () => {
        const el = boxed();
        const e = createMapkitEngine(fakeMapkit(), el, opts());
        e.setMarkers([
            spec("logo", undefined, { lat: 31, lng: 137 }),
            { ...spec("low", undefined, { lat: 60, lng: 155 }), priority: "low" as const },
            { ...spec("top", undefined, { lat: 60, lng: 155.5 }), priority: "required" as const },
            { ...spec("here", undefined, { lat: 60, lng: 155.6 }), priority: "required" as const },
        ]);
        await frame();
        expect(copies(el).map((x) => x.style.left)).toEqual(["183px", "184px"]);
    });
});
