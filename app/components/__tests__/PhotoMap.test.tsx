import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor, fireEvent, act } from "@testing-library/react";
import type { Photo } from "@/lib/data/photos";
import { JAPAN_BOUNDS, MAP_MAX_ZOOM } from "@/lib/utils/mapView";
import type { EngineOptions, MapEngine, MarkerSpec } from "@/lib/map/engine";

// 地図そのもの（Apple の地図・予備の MapLibre）は jsdom では描けないので、描き手（`lib/map/engine.ts` の決まり）を
// 偽物に差し替え、**画面が描き手に何を渡しているか**を見る（札 journey.photo-ios#798）。
// 描き手の中身は `lib/map/__tests__/` が別に見る。
type Fake = MapEngine & { opts: EngineOptions; markers: MarkerSpec[]; calls: string[]; view: { lat: number; lng: number; zoom: number } };
const state = vi.hoisted(() => ({
    engines: [] as unknown[],
    created: 0,
    fallbacks: 0,
    failNext: false,
    lastFit: null as unknown,
    // 偽の地図が見ている範囲。既定は日本全体（偽の地図の既定の見え方＝日本全体に合わせた所と同じ）
    bounds: { south: 24, west: 122, north: 46, east: 154 },
}));
const engine = () => state.engines[state.engines.length - 1] as Fake;
const markers = () => engine().markers;
const byLabel = (label: string) => markers().find((m) => m.el.getAttribute("aria-label") === label);

vi.mock("@/lib/map/createMapEngine", () => {
    const make = (kind: "mapkit" | "maplibre", opts: EngineOptions): Fake => {
        const init = opts.initial;
        const view = "view" in init ? { ...init.view } : { lat: 36, lng: 138, zoom: 5 };
        const e: Fake = {
            kind, opts, markers: [], calls: [], view,
            getView: () => ({ ...e.view }),
            getBounds: () => ({ ...state.bounds }),
            setView: (v) => { e.calls.push(`setView ${v.lat},${v.lng},${v.zoom}`); e.view = { ...v }; opts.events.onMoveEnd(); },
            fitBounds: (b, o) => { state.lastFit = { b, o }; e.calls.push("fitBounds"); },
            zoomBy: (d) => { e.calls.push(`zoomBy ${d}`); e.view.zoom += d; },
            setMarkers: (list) => { e.markers = [...list]; },
            setLocale: (l) => { e.calls.push(`setLocale ${l}`); },
            resize: () => {},
            setBottomInset: () => {},
            destroy: () => { e.calls.push("destroy"); },
        };
        state.engines.push(e);
        return e;
    };
    return {
        createMapEngine: async (_el: HTMLElement, opts: EngineOptions) => {
            state.created++;
            if (state.failNext) { state.failNext = false; throw new Error("no webgl"); }
            return make("mapkit", opts);
        },
        createFallbackEngine: async (_el: HTMLElement, opts: EngineOptions) => {
            state.fallbacks++;
            return make("maplibre", opts);
        },
    };
});

const PhotoMap = (await import("../PhotoMap")).default;

type MapPhoto = Photo & { coords: { lat: number; lng: number } };
const photo = (id: string, extra: Partial<Photo> = {}): MapPhoto => ({
    id, src: `https://cdn/${id}.jpg`, userId: "u1", title: { ja: `写真${id}` },
    location: "山中湖", coords: { lat: 35.42, lng: 138.88 }, published: true,
    createdAt: "2026-01-01T00:00:00.000Z", ...extra,
} as MapPhoto);
const SPOT = { slug: "takaya-jinja", name: "高屋神社", region: "香川県 観音寺市", lat: 34.1, lng: 133.6 };

const ready = async () => { await waitFor(() => expect(screen.getByTestId("photo-map").parentElement?.dataset.mapEngine).not.toBe("loading")); };
const draw = async (photos: MapPhoto[], props: Partial<React.ComponentProps<typeof PhotoMap>> = {}) => {
    const r = render(<PhotoMap photos={photos} locale="ja" {...props} />);
    await ready();
    return r;
};
const press = (m: MarkerSpec | undefined) => act(() => { m?.onActivate?.(); });

function setReducedMotion(reduce: boolean) {
    Object.defineProperty(window, "matchMedia", {
        configurable: true, writable: true,
        value: (q: string) => ({ matches: reduce && q.includes("reduced-motion"), media: q, addEventListener: () => {}, removeEventListener: () => {} }),
    });
}

beforeEach(() => {
    state.engines.length = 0; state.created = 0; state.fallbacks = 0; state.failNext = false; state.lastFit = null;
    state.bounds = { south: 24, west: 122, north: 46, east: 154 };
    setReducedMotion(false);
    window.location.hash = "";
    sessionStorage.clear();
});

describe("見る場所", () => {
    it("ハッシュも控えも無ければ、日本全体に合わせる（世界全体ではない・2026-12-02 owner）", async () => {
        await draw([photo("a", { coords: { lat: 48.8, lng: 2.3 } })]);
        const init = engine().opts.initial;
        expect("bounds" in init && init.bounds).toEqual({ ...JAPAN_BOUNDS });
    });

    it("人のページ・行きたい場所（pins）は、ピンが全部入る範囲に合わせる", async () => {
        await draw([photo("a", { coords: { lat: 48.8, lng: 2.3 } }), photo("b")], { initialFit: "pins" });
        const init = engine().opts.initial;
        expect("bounds" in init && init.bounds).toEqual({ south: 35.42, west: 2.3, north: 48.8, east: 138.88 });
    });

    it("URL の #z/lat/lng があればそこを見せる（写真ページからの導線）", async () => {
        window.location.hash = "#9/35.42/138.88";
        await draw([photo("a")]);
        expect(engine().opts.initial).toEqual({ view: { zoom: 9, lat: 35.42, lng: 138.88 } });
    });

    it("このタブで前に見ていた場所があれば、そこから始める", async () => {
        sessionStorage.setItem("photo-map:view", JSON.stringify({ lat: 43.06, lng: 141.35, zoom: 7, hash: "" }));
        await draw([photo("a")]);
        expect(engine().opts.initial).toEqual({ view: { lat: 43.06, lng: 141.35, zoom: 7 } });
    });

    it("動き終わるたびに、見ている場所を控え、親へ渡す", async () => {
        const onViewportChange = vi.fn();
        await draw([photo("a")], { onViewportChange });
        engine().view = { lat: 34.7, lng: 135.5, zoom: 8 };
        act(() => engine().opts.events.onMoveEnd());
        expect(JSON.parse(sessionStorage.getItem("photo-map:view")!)).toMatchObject({ lat: 34.7, lng: 135.5, zoom: 8 });
        expect(onViewportChange).toHaveBeenLastCalledWith({ center: { lat: 34.7, lng: 135.5 }, bounds: state.bounds });
    });

    it("ズームの範囲と「動きを減らす」設定を描き手に渡す", async () => {
        setReducedMotion(true);
        await draw([photo("a")]);
        expect(engine().opts).toMatchObject({ minZoom: 2, maxZoom: MAP_MAX_ZOOM, reduceMotion: true, locale: "ja" });
    });
});

describe("地図は1つの頁で作り直さない（Apple の地図の表示＝トークンを増やさない）", () => {
    it("写真・スポット・選び・言葉・シート・範囲が変わっても、地図は1回だけ作る", async () => {
        const { rerender } = await draw([photo("a")]);
        rerender(<PhotoMap photos={[photo("a"), photo("b", { coords: { lat: 34, lng: 135 } })]} locale="ja" />);
        rerender(<PhotoMap photos={[photo("a")]} locale="ja" spots={[SPOT]} selectedSpotSlug="takaya-jinja" />);
        rerender(<PhotoMap photos={[photo("a")]} locale="en" selectedId="a" sheetOpen areaActive onSearchArea={() => {}} />);
        rerender(<PhotoMap photos={[]} locale="ja" className="h-[300px]" onSelect={() => {}} />);
        expect(state.created).toBe(1);
        expect(state.engines).toHaveLength(1);
        expect(engine().calls).not.toContain("destroy");
    });

    it("言葉を替えたら、地名だけ替える（作り直さない）", async () => {
        const { rerender } = await draw([photo("a")]);
        rerender(<PhotoMap photos={[photo("a")]} locale="en" />);
        expect(engine().calls).toContain("setLocale en");
        expect(state.created).toBe(1);
    });

    it("閉じたら地図を片付ける", async () => {
        const { unmount } = await draw([photo("a")]);
        unmount();
        expect(engine().calls).toContain("destroy");
    });
});

describe("予備の地図に戻る", () => {
    it("途中で Apple に断られたら、見ている所と広げ具合を保って予備の地図で描き直す", async () => {
        await draw([photo("a"), photo("b", { coords: { lat: 34, lng: 135 } })]);
        const first = engine();
        expect(first.kind).toBe("mapkit");
        first.view = { lat: 34.9, lng: 135.7, zoom: 11 };
        act(() => first.opts.events.onFatal());
        await waitFor(() => expect(state.fallbacks).toBe(1));
        await ready();
        expect(first.calls).toContain("destroy");
        expect(engine().kind).toBe("maplibre");
        expect(engine().opts.initial).toEqual({ view: { lat: 34.9, lng: 135.7, zoom: 11 } });
        // 同じ印を描き直す（どちらでも同じ部品・同じ操作）
        expect(markers().length).toBeGreaterThan(0);
        expect(screen.getByTestId("photo-map").parentElement?.dataset.mapEngine).toBe("maplibre");
    });

    it("予備の地図で描いているときに断りが来ても、作り直さない", async () => {
        await draw([photo("a")]);
        act(() => engine().opts.events.onFatal());
        await waitFor(() => expect(state.fallbacks).toBe(1));
        await ready();
        act(() => engine().opts.events.onFatal());
        expect(state.fallbacks).toBe(1);
    });

    it("どちらでも描けなければ、枠の中に、何が起きたかと読み直すボタンを出す", async () => {
        state.failNext = true;
        render(<PhotoMap photos={[photo("a")]} locale="ja" />);
        const alert = await screen.findByTestId("map-failed");
        expect(alert.textContent).toContain("地図を表示できませんでした");
        fireEvent.click(screen.getByRole("button", { name: "もう一度読み込む" }));
        await ready();
        expect(state.created).toBe(2);
    });

    it("失敗は親へ知らせ、直ったら取り消す。失敗の箱は下のタブを避け、頁の物を下に置く", async () => {
        state.failNext = true;
        const onFailedChange = vi.fn();
        render(<PhotoMap photos={[photo("a")]} locale="ja" bleed onFailedChange={onFailedChange} failedExtra={<button type="button">置けない場所</button>} />);
        const alert = await screen.findByTestId("map-failed");
        expect(onFailedChange).toHaveBeenLastCalledWith(true);
        expect(alert.contains(screen.getByRole("button", { name: "置けない場所" }))).toBe(true);
        expect(alert.firstElementChild!.className).toContain("var(--bottom-bar-h");
        fireEvent.click(screen.getByRole("button", { name: "もう一度読み込む" }));
        await ready();
        expect(onFailedChange).toHaveBeenLastCalledWith(false);
    });

    it("作っている間は「地図を読み込んでいます」と言う（枠の大きさは変えない）", async () => {
        render(<PhotoMap photos={[photo("a")]} locale="ja" />);
        expect(screen.getByTestId("map-loading").textContent).toBe("地図を読み込んでいます");
        await ready();
        expect(screen.queryByTestId("map-loading")).toBeNull();
    });
});

describe("押されたピンを親へ渡す", () => {
    it("単独のピンを押すと、その1枚が渡る", async () => {
        const onSelect = vi.fn();
        await draw([photo("a")], { onSelect });
        press(byLabel("山中湖"));
        expect(onSelect).toHaveBeenCalledWith({ photos: [expect.objectContaining({ id: "a" })], index: 0 });
    });

    it("これ以上割れない束（同じ座標）は、枚数ぶんまとめて渡る", async () => {
        const onSelect = vi.fn();
        await draw([photo("a"), photo("b"), photo("c")], { onSelect });
        press(byLabel("写真 3枚"));
        expect(onSelect.mock.calls[0][0].photos.map((p: Photo) => p.id).sort()).toEqual(["a", "b", "c"]);
    });

    it("まだ割れる束は寄るだけで、シートには渡さない", async () => {
        const onSelect = vi.fn();
        await draw([photo("a"), photo("b", { coords: { lat: 35.43, lng: 138.89 } })], { onSelect });
        press(byLabel("写真 2枚"));
        expect(onSelect).not.toHaveBeenCalled();
        expect(state.lastFit).toMatchObject({ o: { padding: 48, maxZoom: MAP_MAX_ZOOM } });
    });

    it("上限まで寄っていたら、割れる束でもシートに渡す", async () => {
        window.location.hash = `#${MAP_MAX_ZOOM}/35.42/138.88`;
        const onSelect = vi.fn();
        await draw([photo("a"), photo("b", { coords: { lat: 35.420001, lng: 138.880001 } })], { onSelect });
        press(byLabel("写真 2枚"));
        expect(onSelect).toHaveBeenCalled();
    });

    it("地図の余白を押すと `null`（＝閉じる）が渡る", async () => {
        const onSelect = vi.fn();
        await draw([photo("a")], { onSelect });
        act(() => engine().opts.events.onEmptyTap());
        expect(onSelect).toHaveBeenCalledWith(null);
    });

    it("ピンは読み上げの名前を持ち、Tab で来られて Enter で押せる", async () => {
        const onSelect = vi.fn();
        await draw([photo("a"), photo("b"), photo("c")], { onSelect });
        const el = byLabel("写真 3枚")!.el;
        expect(el.getAttribute("role")).toBe("button");
        expect(el.tabIndex).toBe(0);
        fireEvent.keyDown(el, { key: "Enter" });
        expect(onSelect).toHaveBeenCalledTimes(1);
    });

    it("単独のピンには写真のサムネを入れる（幅と高さを px で書く）。座標は下端", async () => {
        await draw([photo("a", { thumbSm: "https://cdn/a-sm.jpg" })]);
        const m = byLabel("山中湖")!;
        const img = m.el.querySelector("img.photo-map-pin__img") as HTMLImageElement;
        expect(img.getAttribute("width")).toBe("44");
        expect(img.getAttribute("height")).toBe("44");
        expect(m.anchor).toBe("bottom");
        expect(m.el.style.width).toBe("44px");
    });

    it("サムネが無い写真でも描ける（縁のある四角だけ残す）", async () => {
        await draw([photo("a", { src: "", thumbSm: undefined, thumbSrc: undefined } as Partial<Photo>)]);
        expect(byLabel("山中湖")!.el.querySelector(".photo-map-pin")).toBeTruthy();
    });

    it("束に入れるのは枚数の札だけ（利用者の文を HTML に入れない）", async () => {
        await draw([photo("a", { location: "<img src=x onerror=alert(1)>" }), photo("b", { location: "<img src=x onerror=alert(1)>" })]);
        const m = markers().find((x) => x.el.classList.contains("photo-map-cluster"))!;
        expect(m.el.querySelector(".map-count-label")!.textContent).toBe("2枚");
        // 札は枠の下へ出る。Apple のロゴに重ねないための高さを描き手へ渡す
        expect(Number(m.el.dataset.below)).toBeGreaterThan(0);
        expect(m.el.innerHTML).not.toContain("onerror");
    });

    it("選ばれたピンは描き直さずにクラスだけ付け替える", async () => {
        // 画面は同じ配列を渡し続ける（写真が変わったときだけ描き直す）
        const list = [photo("a")];
        const { rerender } = await draw(list);
        const before = markers();
        rerender(<PhotoMap photos={list} locale="ja" selectedId="a" />);
        const pin = byLabel("山中湖")!.el.querySelector(".photo-map-pin")!;
        expect(pin.classList.contains("is-selected")).toBe(true);
        expect(markers()[0].el).toBe(before[0].el);
    });

    it("束の中の1枚を開いている間は、束に光の輪が付く", async () => {
        const list = [photo("a"), photo("b")];
        const { rerender } = await draw(list);
        const pin = () => byLabel("写真 2枚")!.el.querySelector(".photo-map-pin")!;
        expect(pin().classList.contains("is-selected")).toBe(false);
        rerender(<PhotoMap photos={list} locale="ja" selectedId="b" />);
        expect(pin().classList.contains("is-selected")).toBe(true);
    });

    it("`onSelect` を渡さなくても落ちない", async () => {
        await draw([photo("a")]);
        expect(() => press(byLabel("山中湖"))).not.toThrow();
    });
});

describe("地図のピンの名前: 題が無い写真", () => {
    const pinName = () => markers()[0].el.getAttribute("aria-label");
    it("{ ja: 無題, en: Untitled }・撮影地なし → 「写真」", async () => {
        await draw([photo("a", { title: { ja: "無題", en: "Untitled" }, location: "" })]);
        expect(pinName()).toBe("写真");
    });
    it("撮影地があれば撮影地", async () => {
        await draw([photo("a", { title: { ja: "無題" } })]);
        expect(pinName()).toBe("山中湖");
    });
    it("撮影地が無く題があれば題", async () => {
        await draw([photo("a", { location: "" })]);
        expect(pinName()).toBe("写真a");
    });
});

describe("操作のボタン", () => {
    it("＋ と − で地図を寄せ引きする", async () => {
        await draw([photo("a")]);
        fireEvent.click(screen.getByRole("button", { name: "地図を拡大する" }));
        fireEvent.click(screen.getByRole("button", { name: "地図を縮小する" }));
        expect(engine().calls.filter((c) => c.startsWith("zoomBy"))).toEqual(["zoomBy 1", "zoomBy -1"]);
    });

    it("「このエリアを検索」は、地図を動かしたあとだけ出す（2026-12-02 owner）", async () => {
        const onSearchArea = vi.fn();
        await draw([photo("a")], { onSearchArea });
        expect(screen.queryByTestId("map-search-area")).toBeNull();
        act(() => engine().opts.events.onUserMoveStart());
        const button = screen.getByTestId("map-search-area");
        expect(button.textContent).toBe("このエリアを検索");
        fireEvent.click(button);
        expect(onSearchArea).toHaveBeenCalledWith(state.bounds);
    });

    it("押したあとは、次に動かすまで出さない。範囲が効いている間は「範囲を外す」として出す", async () => {
        const onSearchArea = vi.fn();
        const { rerender } = await draw([photo("a")], { onSearchArea });
        act(() => engine().opts.events.onUserMoveStart());
        fireEvent.click(screen.getByTestId("map-search-area"));
        rerender(<PhotoMap photos={[photo("a")]} locale="ja" onSearchArea={onSearchArea} areaActive />);
        expect(screen.getByTestId("map-search-area").textContent).toBe("範囲を外す");
        rerender(<PhotoMap photos={[photo("a")]} locale="ja" onSearchArea={onSearchArea} areaActive areaLabel="この範囲の写真1枚" />);
        expect(screen.getByRole("button", { name: "この範囲の写真1枚。範囲を外す" }).textContent).toBe("この範囲の写真1枚");
        fireEvent.click(screen.getByTestId("map-search-area"));
        expect(onSearchArea).toHaveBeenLastCalledWith(null);
        rerender(<PhotoMap photos={[photo("a")]} locale="ja" onSearchArea={onSearchArea} />);
        expect(screen.queryByTestId("map-search-area")).toBeNull();
    });

    it("上から現在地、＋、− の順。下の真ん中に頁の操作を置き、札が開いたらスマホでは場所を譲る", async () => {
        const props = { bottomAction: <button type="button">リストで見る</button> };
        const { rerender } = await draw([photo("a")], props);
        const names = [...screen.getByTestId("map-controls-stack").querySelectorAll("button")].map((b) => b.getAttribute("aria-label"));
        expect(names).toEqual(["現在地へ動かす", "地図を拡大する", "地図を縮小する"]);
        const box = () => screen.getByRole("button", { name: "リストで見る" }).parentElement!.className;
        expect(box()).not.toContain("max-lg:hidden");
        rerender(<PhotoMap photos={[photo("a")]} locale="ja" {...props} sheetOpen />);
        expect(box()).toContain("max-lg:hidden");
        // 札が開くと横並び。下の札が低い頁（`keepControls`）では動かさない
        expect(screen.getByTestId("map-controls-stack").className).toContain("flex-row-reverse");
        rerender(<PhotoMap photos={[photo("a")]} locale="ja" {...props} sheetOpen keepControls />);
        const stack = screen.getByTestId("map-controls-stack").className.split(" ");
        expect(stack).not.toContain("flex-row-reverse");
        // 横向きの低い画面だけは、この頁でも横並び（縦積みだと「−」が下のタブに入る）
        expect(stack).toContain("max-lg:[@media(max-height:500px)_and_(orientation:landscape)]:flex-row-reverse");
    });

    it("いつも出ている札は、選ぶ前から大きさを見張り、伸びたら地図の下の余白を測り直す", async () => {
        const watched: { el: Element; cb: () => void; box?: string }[] = [];
        vi.stubGlobal("ResizeObserver", class {
            constructor(private cb: () => void) {}
            observe(el: Element, o?: { box?: string }) { watched.push({ el, cb: this.cb, box: o?.box }); }
            unobserve() {} disconnect() {}
        });
        try {
            render(<><PhotoMap photos={[photo("a")]} locale="ja" keepControls bleed /><div className="map-sheet" data-testid="card" /></>);
            await ready();
            const w = () => watched.find((x) => x.el === screen.getByTestId("card"));
            // 見張りは、用意できた印（`ready`）が画面に出たあとの副作用で始まる。遅い台では間が空くので待つ
            await waitFor(() => expect(w(), "札を見張っていない").toBeTruthy());
            // 再生バーのぶんは余白だけが増える
            expect(w()!.box).toBe("border-box");
            const set = vi.spyOn(engine(), "setBottomInset");
            act(() => w()!.cb());
            expect(set).toHaveBeenCalled();
        } finally { vi.unstubAllGlobals(); }
    });

    it("＋・− を押したのも「動かした」に数える", async () => {
        await draw([photo("a")], { onSearchArea: () => {} });
        fireEvent.click(screen.getByRole("button", { name: "地図を拡大する" }));
        expect(screen.getByTestId("map-search-area")).toBeTruthy();
    });

    it("親が受け取らないなら「このエリアを検索」は出さない", async () => {
        await draw([photo("a")]);
        act(() => engine().opts.events.onUserMoveStart());
        expect(screen.queryByTestId("map-search-area")).toBeNull();
    });

    it("ボタンは地図の枠の中に閉じ込める（外枠が isolate）", async () => {
        await draw([photo("a")]);
        const frame = screen.getByTestId("photo-map").parentElement!;
        expect(frame.className).toContain("isolate");
        expect(screen.getByTestId("photo-map").className).toContain("isolate");
    });
});

describe("現在地", () => {
    const stubGeolocation = (impl: Partial<Geolocation>) => {
        Object.defineProperty(navigator, "geolocation", { configurable: true, writable: true, value: impl as Geolocation });
    };

    it("押すと、その位置へ寄り、点を立てる（押せない点）", async () => {
        stubGeolocation({ getCurrentPosition: (ok) => ok({ coords: { latitude: 48.86, longitude: 2.35 } } as GeolocationPosition) });
        await draw([photo("a")]);
        fireEvent.click(screen.getByTestId("map-locate"));
        expect(engine().calls).toContain("setView 48.86,2.35,12");
        await waitFor(() => expect(markers().some((m) => m.key === "here")).toBe(true));
        expect(markers().find((m) => m.key === "here")!.onActivate).toBeUndefined();
    });

    it("位置が来たら控えを消し、以後は見ている場所を控えない", async () => {
        stubGeolocation({ getCurrentPosition: (ok) => ok({ coords: { latitude: 48.86, longitude: 2.35 } } as GeolocationPosition) });
        sessionStorage.setItem("photo-map:view", JSON.stringify({ lat: 1, lng: 2, zoom: 5, hash: "" }));
        const onLocated = vi.fn();
        await draw([photo("a")], { onLocated });
        fireEvent.click(screen.getByTestId("map-locate"));
        expect(onLocated, "親が、このあとの見ている所と範囲を控えてしまう").toHaveBeenCalledTimes(1);
        expect(sessionStorage.getItem("photo-map:view")).toBeNull();
        act(() => engine().opts.events.onMoveEnd());
        expect(sessionStorage.getItem("photo-map:view")).toBeNull();
    });

    it("断られたら、その旨を出す（読み上げにも届ける）", async () => {
        stubGeolocation({ getCurrentPosition: (_ok, err) => err?.({ code: 1 } as GeolocationPositionError) });
        await draw([photo("a")]);
        fireEvent.click(screen.getByTestId("map-locate"));
        const msg = await screen.findByText(/現在地を取得できませんでした/);
        expect(msg.closest("[role=status]")).toBeTruthy();
        // 地図のすぐ上に出し、地図に重ねない。閉じられる
        expect(document.querySelector(".photo-map-frame")!.contains(msg)).toBe(false);
        fireEvent.click(screen.getByRole("button", { name: "お知らせを閉じる" }));
        expect(screen.queryByText(/現在地を取得できませんでした/)).toBeNull();
    });
});

describe("公式の観光スポットのピン", () => {
    const label = "高屋神社（観光スポット）";

    it("写真が1枚も無くてもピンが立つ", async () => {
        await draw([], { spots: [SPOT] });
        expect(byLabel(label)).toBeTruthy();
    });

    it("写真の束には混ざらない（束の数字は写真の枚数のまま）", async () => {
        await draw([photo("a"), photo("b")], { spots: [{ ...SPOT, lat: 35.42, lng: 138.88 }] });
        expect(byLabel("写真 2枚")).toBeTruthy();
    });

    it("写真のピンとは別の形で描き、写真のピンより手前に置く", async () => {
        await draw([photo("a")], { spots: [SPOT] });
        const m = byLabel(label)!;
        expect(m.el.querySelector(".spot-map-pin")).toBeTruthy();
        expect(m.el.querySelector(".photo-map-pin")).toBeNull();
        expect(m.z).toBeGreaterThan(byLabel("山中湖")!.z);
        expect(m.el.style.width).toBe("44px");
        expect(m.anchor).toBe("bottom");
        expect(m.el.textContent, "ピンの中に文字を入れない").toBe("");
    });

    it("下書きのピンは読み上げに「下書き」を渡す", async () => {
        await draw([], { spots: [{ ...SPOT, draft: true }] });
        expect(byLabel("高屋神社（観光スポット、下書き）")).toBeTruthy();
    });

    it("押す・Enter でスラッグが親へ渡る", async () => {
        const onSelectSpot = vi.fn();
        await draw([], { spots: [SPOT], onSelectSpot });
        press(byLabel(label));
        fireEvent.keyDown(byLabel(label)!.el, { key: "Enter" });
        expect(onSelectSpot).toHaveBeenCalledTimes(2);
        expect(onSelectSpot).toHaveBeenCalledWith("takaya-jinja");
    });

    it("写真のある所は写真の丸（小さい版）。読めなければカメラへ。選んでも読み直さない", async () => {
        const spots = [{ ...SPOT, thumb: true as const }];
        const { rerender } = await draw([], { spots });
        const pin = () => byLabel(label)!.el.querySelector(".spot-map-pin")!;
        const img = pin().querySelector("img")!;
        expect(pin().classList.contains("has-photo")).toBe(true);
        expect(img.getAttribute("src")).toBe("/images/spots/thumb/takaya-jinja.jpg");
        expect(img.getAttribute("loading")).toBe("lazy");
        expect(img.getAttribute("alt")).toBe("");
        rerender(<PhotoMap photos={[]} locale="ja" spots={spots} selectedSpotSlug="takaya-jinja" />);
        expect(pin().classList.contains("is-selected")).toBe(true);
        expect(pin().querySelector("img")).toBe(img);
        fireEvent.error(img);
        expect(pin().querySelector("img")).toBeNull();
        expect(pin().classList.contains("has-photo")).toBe(false);
        expect(pin().querySelector("svg.spot-map-pin__icon")).toBeTruthy();
    });

    it("写真を読むのは見えている範囲のピンだけ。外のピンは真鍮の丸で待ち、入ったら同じ要素に写真が入る", async () => {
        const far = { ...SPOT, slug: "beside", name: "となりの場所", lng: 133.9, thumb: true as const };
        await draw([], { spots: [{ ...SPOT, thumb: true as const }, far] });
        // 新しく開いて寄った形にする（最初の広い見え方で読んだ分を持ち越さない）
        const at = (west: number, east: number) => {
            engine().view = { lat: 34.1, lng: (west + east) / 2, zoom: 12 };
            state.bounds = { south: 34.0, west, north: 34.2, east };
            act(() => engine().opts.events.onMoveEnd());
        };
        at(140, 140.4);
        at(133.4, 133.8);
        const beside = () => byLabel("となりの場所（観光スポット）")!.el;
        expect(byLabel(label)!.el.querySelector("img")).toBeTruthy();
        const waiting = beside();
        expect(waiting.querySelector("img"), "見えていないピンの写真を読んでいる").toBeNull();
        expect(waiting.querySelector("svg.spot-map-pin__icon")).toBeTruthy();
        at(133.6, 134.0);
        expect(beside()).toBe(waiting);
        expect(waiting.querySelector("img")!.getAttribute("src")).toBe("/images/spots/thumb/beside.jpg");
        expect(waiting.querySelector("svg")).toBeNull();
        // 読めなかった写真は、描き直すたびに取り直さない
        fireEvent.error(waiting.querySelector("img")!);
        at(133.61, 134.01);
        expect(beside().querySelector("img")).toBeNull();
        expect(beside().querySelector("svg.spot-map-pin__icon")).toBeTruthy();
    });

    it("写真の無い所は、真鍮の丸にカメラの印だけ", async () => {
        await draw([], { spots: [SPOT] });
        const pin = byLabel(label)!.el.querySelector(".spot-map-pin")!;
        expect(pin.querySelector("svg.spot-map-pin__icon")).toBeTruthy();
        expect(pin.querySelector("img")).toBeNull();
    });

    it("近いスポットは束ねる（写真の束とは別の形・写真より奥）", async () => {
        const near = { ...SPOT, slug: "near", name: "近くの場所", lat: 34.12, lng: 133.62 };
        await draw([photo("a")], { spots: [SPOT, near] });
        const c = byLabel("観光スポット 2か所")!;
        expect(c.el.classList.contains("spot-map-cluster")).toBe(true);
        expect(c.z).toBeLessThan(byLabel("山中湖")!.z);
        expect(byLabel(label)).toBeUndefined();
    });

    it("選んだスポットは束から外して立てる。外したら束に戻る", async () => {
        const near = { ...SPOT, slug: "near", name: "近くの場所", lat: 34.12, lng: 133.62 };
        const spots = [SPOT, near];
        const { rerender } = await draw([], { spots, selectedSpotSlug: "takaya-jinja" });
        expect(byLabel(label)!.el.querySelector(".is-selected")).toBeTruthy();
        rerender(<PhotoMap photos={[]} locale="ja" spots={spots} selectedSpotSlug={null} />);
        await waitFor(() => expect(byLabel("観光スポット 2か所")).toBeTruthy());
    });

    it("離れた単独のスポットを選び替えても、ピンを描き直さない（押したピンのフォーカスを落とさない）", async () => {
        const far = { ...SPOT, slug: "far", name: "遠くの場所", lat: 43.0, lng: 141.3 };
        const spots = [SPOT, far];
        const none: MapPhoto[] = [];
        const { rerender } = await draw(none, { spots, selectedSpotSlug: null });
        const before = markers();
        rerender(<PhotoMap photos={none} locale="ja" spots={spots} selectedSpotSlug="takaya-jinja" />);
        rerender(<PhotoMap photos={none} locale="ja" spots={spots} selectedSpotSlug="far" />);
        expect(markers()).toBe(before);
    });
});

describe("動き終わったら束ね直す", () => {
    it("寄ると束が割れる", async () => {
        await draw([photo("a"), photo("b", { coords: { lat: 35.5, lng: 138.95 } })]);
        expect(byLabel("写真 2枚")).toBeTruthy();
        engine().view.zoom = 14;
        state.bounds = { south: 35.3, west: 138.8, north: 35.6, east: 139.1 };
        act(() => engine().opts.events.onMoveEnd());
        expect(byLabel("写真 2枚")).toBeUndefined();
        expect(markers().filter((m) => m.el.classList.contains("photo-map-pin-icon"))).toHaveLength(2);
    });
});

// 2026-12-13 ひゃん「web版はマップ触ってたら画面固まってタブも移動できなくなった」。観光スポットは公開済みだけで 7,000件を越え、
// 寄ると見えていない県のスポットまで1件ずつの印になり、動き終わるたびに数千の印を作り直して地図に付け直していた
describe("印は見えている所の近くだけ立て、描き直しても同じ要素を使う（固まらない）", () => {
    /** 日本じゅうに散らばったスポット（升に入りきらないくらい離す） */
    const manySpots = (n: number) => Array.from({ length: n }, (_, i) => ({
        ...SPOT, slug: `s${i}`, name: `場所${i}`,
        lat: 31 + (i % 70) * 0.2, lng: 130 + Math.floor(i / 70) * 0.12,
    }));

    it("寄ると、範囲の外のスポットは印を立てない（全部で 7,000件でも、立てるのは近くの分だけ）", async () => {
        const spots = manySpots(7000);
        await draw([], { spots });
        engine().view = { lat: 35.0, lng: 135.5, zoom: 12 };
        state.bounds = { south: 34.9, west: 135.3, north: 35.1, east: 135.7 };
        act(() => engine().opts.events.onMoveEnd());
        const n = markers().length;
        expect(n).toBeGreaterThan(0);
        expect(n).toBeLessThan(100);
        // 立てた印は全部、見えている範囲を半分ずつ広げた所の中
        for (const m of markers()) {
            expect(m.lat).toBeGreaterThanOrEqual(34.8);
            expect(m.lat).toBeLessThanOrEqual(35.2);
            expect(m.lng).toBeGreaterThanOrEqual(135.1);
            expect(m.lng).toBeLessThanOrEqual(135.9);
        }
    });

    it("動かした先の印を立てる", async () => {
        const spots = [SPOT, { ...SPOT, slug: "far", name: "遠くの場所", lat: 43.0, lng: 141.3 }];
        await draw([], { spots });
        engine().view = { lat: 34.1, lng: 133.6, zoom: 12 };
        state.bounds = { south: 34.0, west: 133.4, north: 34.2, east: 133.8 };
        act(() => engine().opts.events.onMoveEnd());
        expect(byLabel("高屋神社（観光スポット）")).toBeTruthy();
        expect(byLabel("遠くの場所（観光スポット）")).toBeUndefined();
        engine().view = { lat: 43.0, lng: 141.3, zoom: 12 };
        state.bounds = { south: 42.9, west: 141.1, north: 43.1, east: 141.5 };
        act(() => engine().opts.events.onMoveEnd());
        expect(byLabel("遠くの場所（観光スポット）")).toBeTruthy();
        expect(byLabel("高屋神社（観光スポット）")).toBeUndefined();
    });

    it("選んだスポットは、見えている範囲の外でも立てる", async () => {
        const far = { ...SPOT, slug: "far", name: "遠くの場所", lat: 43.0, lng: 141.3 };
        await draw([], { spots: [SPOT, far], selectedSpotSlug: "far" });
        engine().view = { lat: 34.1, lng: 133.6, zoom: 12 };
        state.bounds = { south: 34.0, west: 133.4, north: 34.2, east: 133.8 };
        act(() => engine().opts.events.onMoveEnd());
        expect(byLabel("遠くの場所（観光スポット）")).toBeTruthy();
    });

    it("少し動かしただけなら、前と同じ印の要素を渡す（描き手は付け直さない）", async () => {
        await draw([photo("a"), photo("b", { coords: { lat: 35.0, lng: 135.5 } })], { spots: [SPOT] });
        const before = new Map(markers().map((m) => [m.key, m.el]));
        state.bounds = { south: 24.5, west: 122.5, north: 46.5, east: 154.5 };
        act(() => engine().opts.events.onMoveEnd());
        expect(markers().length).toBe(before.size);
        for (const m of markers()) expect(m.el).toBe(before.get(m.key));
    });

    it("使い回した印を押しても、いまの動きが走る", async () => {
        const onSelectSpot = vi.fn();
        const { rerender } = await draw([], { spots: [SPOT], onSelectSpot: () => {} });
        const el = byLabel("高屋神社（観光スポット）")!.el;
        rerender(<PhotoMap photos={[]} locale="ja" spots={[SPOT]} onSelectSpot={onSelectSpot} />);
        act(() => engine().opts.events.onMoveEnd());
        expect(byLabel("高屋神社（観光スポット）")!.el).toBe(el);
        fireEvent.keyDown(el, { key: "Enter" });
        expect(onSelectSpot).toHaveBeenCalledWith("takaya-jinja");
    });

    it("言葉を替えたら、印の名前も替わる（控えた要素を使わない）", async () => {
        const { rerender } = await draw([], { spots: [SPOT] });
        expect(byLabel("高屋神社（観光スポット）")).toBeTruthy();
        rerender(<PhotoMap photos={[]} locale="en" spots={[SPOT]} />);
        await waitFor(() => expect(byLabel("高屋神社 (photo spot)")).toBeTruthy());
    });
});
