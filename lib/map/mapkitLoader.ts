/**
 * Apple の地図（MapKit JS）を読み込む。**地図の要る画面に入って、今日の上限に届いていないときだけ**（`createMapEngine.ts`）。
 *
 * ## 呼び出し（service calls）を 0 回にする（2026-12-02 owner「無料の範囲のみ」）
 *
 * 読み込む部品は **`map` と `annotations` だけ**。検索・住所を引く・道順・周りの店（Search・Geocoder・Directions・
 * PointsOfInterestSearch など）は `services` の部品にあり、**読み込まないので呼べない**（`mapkit.Search` などが無い）。
 * `user-location`（Apple の現在地の印）も読まない——現在地はブラウザの位置情報で取り、印も自前で描く。
 * 試験（`lib/map/__tests__/noServiceCalls.test.ts`）が、この一覧と、呼び出しの機能を呼ぶコードが無いことを守る。
 *
 * 読み込みは頁ごとに1回（2回目からは同じ約束を返す）。`mapkit.init` も1回だけ。
 */

import { tokenForMapkit } from "./mapkitToken";

/** Apple の自動で新しくなる URL（版 5 の中で後方互換） */
export const MAPKIT_SCRIPT_URL = "https://cdn.apple-mapkit.com/mk/5.x.x/mapkit.core.js";
/** 読み込む部品。🔴 `services`・`full-map`・`user-location`・`look-around` を足さない */
export const MAPKIT_LIBRARIES = ["map", "annotations"] as const;
/** これより遅ければ予備の地図で描く */
export const MAPKIT_LOAD_TIMEOUT_MS = 10_000;

/* eslint-disable @typescript-eslint/no-explicit-any */
/** 使う所だけの形（型の包みは足さない） */
export type MapkitGlobal = {
    init(opts: { authorizationCallback: (done: (token: string) => void) => void; language?: string }): void;
    language: string;
    addEventListener(type: string, fn: (e: any) => void): void;
    removeEventListener(type: string, fn: (e: any) => void): void;
    Map: any;
    Padding: any;
    Coordinate: any;
    CoordinateSpan: any;
    CoordinateRegion: any;
    Annotation: any;
    FeatureVisibility: { Hidden: string; Visible: string; Adaptive: string };
    PointOfInterestFilter?: { excludingAllCategories: unknown };
};
/* eslint-enable @typescript-eslint/no-explicit-any */

let loading: Promise<MapkitGlobal> | null = null;
let initialized = false;
/** 途中で Apple に断られたときに知らせる先（いま描いている地図） */
const fatalListeners = new Set<() => void>();

export const MAPKIT_CALLBACK = "__journeyPhotoMapkitReady";

/** 試験で差し替える */
export const mapkitLoaderDeps = {
    doc: () => (typeof document !== "undefined" ? document : null),
    win: () => (typeof window !== "undefined" ? (window as unknown as Record<string, unknown>) : null),
};

/**
 * 使う部品がそろったか。🔴 **MapKit JS は、部品が届く前に `mapkit.Map` を見るだけで例外を出す**（5.81.72 で確かめた・2026-12-28）。
 * `/map` は先に読み始めるので、ここは届く途中にも通る
 */
function hasLibraries(mk: MapkitGlobal | undefined): mk is MapkitGlobal {
    try {
        return !!mk && typeof mk.init === "function" && typeof mk.Map === "function" && typeof mk.Annotation === "function";
    } catch {
        return false;
    }
}

/** 読み込む（頁ごとに1回）。読めなければ失敗の約束（予備の地図で描く） */
export function loadMapkit(): Promise<MapkitGlobal> {
    if (loading) return loading;
    loading = new Promise<MapkitGlobal>((resolve, reject) => {
        const doc = mapkitLoaderDeps.doc();
        const win = mapkitLoaderDeps.win();
        if (!doc || !win) { reject(new Error("no-dom")); return; }
        const ready = win.mapkit as MapkitGlobal | undefined;
        if (hasLibraries(ready)) { resolve(ready); return; }
        let script: HTMLScriptElement | null = null;
        // だめだった script は外す（残すと、次の地図が「もう読み始めている」と思って待ち続ける）
        const fail = (why: string) => { clearTimeout(timer); script?.remove(); reject(new Error(why)); };
        const timer = setTimeout(() => fail("mapkit-timeout"), MAPKIT_LOAD_TIMEOUT_MS);
        win[MAPKIT_CALLBACK] = () => {
            clearTimeout(timer);
            const mk = win.mapkit as MapkitGlobal | undefined;
            if (hasLibraries(mk)) resolve(mk);
            else fail("mapkit-missing");
        };
        // `/map` の HTML が先に読み始めていれば（`mapBoot.ts`）、それを待つ。もう失敗していたら（自分で外れるので）読み直す
        script = doc.querySelector<HTMLScriptElement>(`script[data-callback="${MAPKIT_CALLBACK}"]`);
        if (script) { script.addEventListener("error", () => fail("mapkit-load-error"), { once: true }); return; }
        const s = script = doc.createElement("script");
        s.src = MAPKIT_SCRIPT_URL;
        s.async = true;
        s.crossOrigin = "anonymous";
        s.dataset.libraries = MAPKIT_LIBRARIES.join(",");
        s.dataset.callback = MAPKIT_CALLBACK;
        s.addEventListener("error", () => fail("mapkit-load-error"), { once: true });
        doc.head.appendChild(s);
    });
    // 失敗したら次の地図でもう一度読めるようにする（同じ頁の中で地図は作り直さないので、次の頁の話）
    loading.catch(() => { loading = null; });
    return loading;
}

/**
 * `mapkit.init`（1回だけ）。トークンは `tokenForMapkit`（期限の内なら手元のもの）。
 * Apple に断られた（`error` の知らせ: 期限切れで取り直せない・上限・形の違い）ら、いま描いている地図へ知らせ、
 * 画面は予備の地図に替える
 */
export function initMapkit(mk: MapkitGlobal, locale: "ja" | "en"): void {
    if (initialized) { mk.language = locale; return; }
    initialized = true;
    mk.addEventListener("error", () => { for (const fn of [...fatalListeners]) fn(); });
    mk.init({
        language: locale,
        authorizationCallback: (done) => {
            void tokenForMapkit().then((t) => {
                if (t) done(t);
                else for (const fn of [...fatalListeners]) fn();
            });
        },
    });
}

/** いま描いている地図が、途中で断られたことを受け取る（戻り値で外す） */
export function onMapkitFatal(fn: () => void): () => void {
    fatalListeners.add(fn);
    return () => { fatalListeners.delete(fn); };
}

/** 試験から */
export function resetMapkitLoader(): void {
    loading = null;
    initialized = false;
    fatalListeners.clear();
    const win = mapkitLoaderDeps.win();
    if (win) delete win[MAPKIT_CALLBACK];
}
