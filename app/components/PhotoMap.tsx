"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { isIOS, isIOSSafari } from "@/lib/utils/pwa";
import type { Photo } from "../../lib/data/photos";
import { ArrowPathIcon, InformationCircleIcon, XMarkIcon } from "@heroicons/react/24/outline";
import { ErrorState } from "./StateViews";
import { clusterPoints, boundsOf, project, unproject, type GeoPoint } from "../../lib/utils/mapClusters";
import type { SpotPin } from "../../lib/data/spotLink";
import {
    JAPAN_BOUNDS, MAP_MIN_ZOOM, MAP_MAX_ZOOM, chooseInitialView, readSavedView, saveView, clearSavedView,
} from "../../lib/utils/mapView";
import { expandBounds, isInBounds, type MapBounds, type MapViewport } from "../../lib/utils/mapFilter";
import { photoTitleFor } from "../../lib/utils/photoTitle";
import type { EngineEvents, EngineKind, InitialView, MapEngine, MarkerSpec } from "../../lib/map/engine";
import {
    CLUSTER_LABEL_PX, PIN_PX, SPOT_CLUSTER_PX, SPOT_PIN_HIT_PX,
    hereDot, markerShell, photoClusterBody, photoPinBody, showSpotPhoto, spotClusterBody, spotPinBody,
} from "./map/mapPins";

/** 既定の空配列。**毎回作らない**（作ると ref の更新が毎描画で走る） */
const EMPTY_SPOTS: readonly SpotPin[] = [];

/** 位置情報を持つ写真だけ（`coords` が有限の数であること） */
export type MapPhoto = Photo & { coords: { lat: number; lng: number } };
export function photosWithCoords(photos: readonly Photo[]): MapPhoto[] {
    return photos.filter((p): p is MapPhoto =>
        !!p.coords && Number.isFinite(p.coords.lat) && Number.isFinite(p.coords.lng));
}

/** ピンを押したときに親へ渡すもの。`null` は「閉じる」 */
export type MapSelection = { photos: MapPhoto[]; index: number };

type Point = GeoPoint & { photo: MapPhoto };

/** 控えた印の要素。`sig` は作ったときの元（写真・スポットの行など）。どれかが替われば作り直す */
type CachedMarker = { sig: readonly unknown[]; shell: HTMLElement; body?: HTMLElement };
const sameSig = (a: readonly unknown[], b: readonly unknown[]) => a.length === b.length && a.every((v, i) => v === b[i]);

/**
 * 印を立てる範囲＝見えている範囲を、上下左右に画面の半分ずつ広げたもの。少し動かしただけで縁の印が
 * 抜けて見えないように（動き終わるまでは描き直さない）。
 */
const DRAW_MARGIN = 0.5;
const drawArea = (b: MapBounds) => expandBounds(b, DRAW_MARGIN);
/** 観光スポットの写真を読む範囲。見えている範囲に、縁から頭だけ出るピンのぶんだけ足す */
const PHOTO_MARGIN = 0.05;

/**
 * 印の重なり順は 1〜4 の小さい数（現在地 4 ＞ 観光スポット 3 ＞ 写真 2 ＞ 観光スポットの束 1）。重なったときに残す順
 * （`priority`・Apple の地図だけ）は、写真が主役なので 写真 ＞ 観光スポット ＞ スポットの束（選んでいるもの・現在地は必ず出す）。**大きくしない**——
 * 地図の出所の表示（Apple のロゴ・OpenFreeMap の帯）より上に出ると、表示が印に隠れる（2026-12-02 に 390px で踏んだ）
 */
/** 写真の束の升（px）。**ピンの直径より大きく取る**——小さいと隣り合うピンの絵が重なって、下のピンが押せない */
const CELL_PX = 56;
/**
 * 公式スポットの束の升（px）。**束の丸（44px）の2倍**にする——束は升の中の重心に
 * 立つので、升が丸に近い大きさだと隣の升の束と重なる（44px で日本全体を見ると数字が重なって読めなかった。
 * 72px でも隣の升の束が端どうしで重なったので 88px にした・2026-12-02 の Playwright の絵）
 */
const SPOT_CELL_PX = 88;
/** 「現在地」で寄るズーム。写真の座標は約1km に丸めてあるので、これ以上寄せない */
const LOCATE_ZOOM = 12;
/** シートを開いた間に、押したピンの下端が来てよい上の限り（操作のボタンの段 8＋44 と、ピンの背 44） */
const PIN_TOP_CLEAR = 100;
/** ピンが全部入る範囲に合わせるときの余白（右上の操作のボタン 12＋44 に、端のピンが隠れない） */
const PINS_PADDING = 68;
/** 束を押して寄るときの余白 */
const FIT_PADDING = 48;

/** 地図に出せる緯度の端 */
const MAX_LAT = 85;

/** 地図の上に浮かせるカプセル（「このエリアを検索」「リストで見る」）。地図の絵が透けない地 */
export const MAP_CAPSULE = "inline-flex items-center gap-2 min-h-[44px] whitespace-nowrap rounded-full bg-surface-5 text-white font-semibold ring-1 ring-inset ring-line-strong hover:bg-surface-3 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent";

/** 頁が地図の上端に浮かせた物の高さ（`--map-overlay-top`・`useMapTop` が測る）。無ければ 0 */
const overlayTop = (el: HTMLElement | null) => (el ? Number.parseFloat(getComputedStyle(el).getPropertyValue("--map-overlay-top")) || 0 : 0);
/** 下で覆われている高さを枠に出す（出所の帯と、下の真ん中のボタンが読む） */
const publishInset = (el: HTMLElement | null, px: number) => el?.parentElement?.style.setProperty("--map-inset", `${Math.round(px)}px`);

/** 地図の言葉（同じ言葉を2か所に書かない） */
const words = (en: boolean) => ({
    region: en ? "Map of photos and photo spots" : "撮影地と観光スポットの地図",
    loading: en ? "Loading the map" : "地図を読み込んでいます",
    failed: en ? "Couldn't show the map" : "地図を表示できませんでした",
    check: en ? "Check your connection and try again." : "通信を確かめて、もう一度お試しください。",
    inList: en ? "The places that loaded are in the list." : "読み込めた場所は、リストで見られます。",
});

/**
 * 撮影地の地図（札 journey.photo-ios#798・2026-12-02 から Apple の地図）。
 *
 * ## 描き手は2つ（`lib/map/engine.ts`）
 *
 *   - **Apple の地図（MapKit JS）**: アプリの地図と同じ。トークンの口がトークンを出した日だけ
 *   - **予備の地図（MapLibre と OpenFreeMap）**: トークンが取れない・上限の日・MapKit JS が読めないとき。
 *     途中で Apple に断られたら、見ている所と広げ具合を保ったまま予備に替える
 *
 * **ピン・束・操作のボタン・シートは、どちらで描いても同じ。** ピンの中身はこの画面が組んだ DOM
 * （`./map/mapPins.ts`）をそのまま渡し、ボタンは地図の枠の外の素の `<button>`。
 *
 * 🔴 **地図はこの部品1つにつき1回だけ作る**（Apple の地図の表示1回＝トークン1回・課金されない守り）。
 * 写真・スポット・選び・言葉・シートの開け閉めが変わっても作り直さない（印だけ描き直す）。
 * 描き手のコード（MapKit JS・MapLibre）も、ここで地図を作るときに初めて読み込む。
 *
 * ## 束ね方
 *
 * `lib/utils/mapClusters.ts`（純関数）。ズームが変わるたびに束ね直す（移動では変えない）。
 *
 * ## 写真の中身は地図の中に描かない
 *
 * 押されたことだけを `onSelect` で親へ渡し、中身は画面下のシート（`app/map/MapPhotoSheet.tsx`）が描く。
 * 地図の中に描くと、高さが収まらない・画像が遅れて入るたびに測り直す・枚数に比例して重くなる（以前のポップアップで踏んだ）。
 */
export default function PhotoMap({
    photos, locale, onSelect, selectedId, onSearchArea, areaActive = false, sheetOpen = false, className = "",
    spots = EMPTY_SPOTS, onSelectSpot, selectedSpotSlug = null, initialFit = "japan", onViewportChange, onLocated,
    bleed = false, areaLabel, bottomAction, keepControls = false, onFailedChange, failedExtra,
}: {
    photos: readonly MapPhoto[];
    locale: "ja" | "en";
    /**
     * 公式の観光スポット（運営が台帳に書いたもの）。
     *
     * **写真の束（`clusterPoints`）には混ぜない。** 混ぜると束の数字が「N枚」と名乗ったまま写真でないものを数える。
     * 別の層として、**別の形のピン**で立てる——「ここに写真がある」と読ませない
     */
    spots?: readonly SpotPin[];
    /** 公式スポットのピンが押された */
    onSelectSpot?: (slug: string) => void;
    /** いま選ばれている公式スポット（そのピンを目立たせる） */
    selectedSpotSlug?: string | null;
    /** ピンが押された（`null` は地図の余白が押された＝閉じる） */
    onSelect?: (selection: MapSelection | null) => void;
    /** いま選ばれている写真（そのピンを大きく出す） */
    selectedId?: string | null;
    /** 「このエリアを検索」。`null` は指定の解除 */
    onSearchArea?: (bounds: MapBounds | null) => void;
    /** 範囲の指定が効いているか（ボタンが `areaLabel` と × に変わる） */
    areaActive?: boolean;
    /** 効いている間のボタンの字（「この範囲の写真3枚 12か所」） */
    areaLabel?: string;
    /** 地図の下の真ん中に置く操作（スマホの「リストで見る」）。シートが開いている間は、シートに場所を譲る */
    bottomAction?: React.ReactNode;
    /** 下の札が低い頁（行きたい場所の地図）。開いても操作のボタンを動かさない */
    keepControls?: boolean;
    /** 地図を作れなかった（`true`）、作り直している（`false`）。地図の中の操作が出ない間、頁が代わりを出す */
    onFailedChange?: (failed: boolean) => void;
    /** 地図を作れなかったとき、「もう一度読み込む」の下に置く物 */
    failedExtra?: React.ReactNode;
    /**
     * 押したピンのシートが開いているか。**開いている間、操作のボタンを地図の上端へ逃がす**（1024px 未満だけ）。
     * シートは画面の下に固定で出て地図の下を覆い、95% の不透明なので薄く透けて見えたまま押せない（`2922526f`）
     */
    sheetOpen?: boolean;
    /**
     * 頁の地図（`/map`・行きたい場所の地図）。1024px 未満は左右と下の端まで敷き、下のタブに覆われるぶん
     * Apple のロゴと「リーガル」を上げる（隠れると利用の決まりに反する）
     */
    bleed?: boolean;
    /** 外枠の見た目（高さなど）。既定はスマホの1画面ぶん */
    className?: string;
    /**
     * URL のハッシュも控えも無いときに、最初に合わせる範囲。
     * `japan`（既定・2026-12-02 owner「開いたときは世界全体ではなく日本全体に合わせる」）か、
     * `pins`（行きたい場所の地図。保存した場所が全部入る範囲）
     */
    initialFit?: "japan" | "pins";
    /** 動き終わるたびに、見ている所を親へ渡す（一覧を近い順に並べる・`sortByViewport`） */
    onViewportChange?: (viewport: MapViewport) => void;
    /** 「現在地」へ寄る直前に呼ぶ。親は、この位置と、このあとの見ている所と範囲を控えてはいけない（端末のだいたいの位置が残る） */
    onLocated?: (at: { lat: number; lng: number }) => void;
}) {
    const en = locale === "en";
    const t = words(en);
    const containerRef = useRef<HTMLDivElement>(null);
    /**
     * 描き手に渡す中の箱（外の箱 `photo-map-shell` は枠いっぱいに `absolute`）。**描き手には外の箱を渡さない**——
     * 地図の部品は自分の CSS で箱を `position: relative` にする（maplibre-gl.css の `.maplibregl-map`）。外の箱に付くと
     * 層の外の規則が Tailwind の `absolute inset-0` に勝って、地図の高さが 0 になった（Playwright で測った・2026-12-02）
     */
    const canvasRef = useRef<HTMLDivElement>(null);
    const engineRef = useRef<MapEngine | null>(null);
    /** 写真のピンと束の DOM（印の鍵 → 中身と、入っている写真）。選択が変わっても描き直さず、クラスだけ付け替える */
    const pinElsRef = useRef(new Map<string, { el: HTMLElement; ids: readonly string[] }>());
    /** 公式スポットのピンの DOM（スラッグ → 中身の要素）。写真のピンと同じ扱い */
    const spotElsRef = useRef(new Map<string, HTMLElement>());
    // 最新の値を effect の外から読む。**依存に入れない**——入れると親が作り直すたびに地図ごと建て直す
    const photosRef = useRef(photos);
    photosRef.current = photos;
    const spotsRef = useRef(spots);
    spotsRef.current = spots;
    const onSelectRef = useRef(onSelect);
    onSelectRef.current = onSelect;
    const onSelectSpotRef = useRef(onSelectSpot);
    onSelectSpotRef.current = onSelectSpot;
    const bleedRef = useRef(bleed);
    bleedRef.current = bleed;
    const selectedIdRef = useRef(selectedId);
    selectedIdRef.current = selectedId;
    const selectedSpotRef = useRef(selectedSpotSlug);
    selectedSpotRef.current = selectedSpotSlug;
    const onViewportRef = useRef(onViewportChange);
    onViewportRef.current = onViewportChange;
    const localeRef = useRef(locale);
    localeRef.current = locale;
    const enRef = useRef(en);
    enRef.current = en;
    const initialFitRef = useRef(initialFit);
    /** 写真0枚で地図を作った（あとから写真が届いたら一度だけ寄る・人が動かしたら取り消す）。`pins` のときだけ */
    const autoFitPendingRef = useRef(false);
    const areaActiveRef = useRef(areaActive);
    areaActiveRef.current = areaActive;
    /** 直前に選んでいたスポット（外したら束に戻すため描き直す） */
    const prevSelectedSpotRef = useRef<string | null>(null);
    /** 現在地。**state に置くだけで、保存も送信もしない** */
    const [here, setHere] = useState<{ lat: number; lng: number } | null>(null);
    const hereRef = useRef(here);
    hereRef.current = here;
    const [locating, setLocating] = useState(false);
    const [locateError, setLocateError] = useState("");
    /** 控えを書かない印。**「現在地」を一度でも使ったら立てる**（端末のだいたいの位置を sessionStorage に残さない） */
    const suppressSaveRef = useRef(false);
    /** どちらの描き手で描いているか（`null` は作っている途中） */
    const [engineKind, setEngineKind] = useState<EngineKind | null>(null);
    const [failed, setFailed] = useState(false);
    /** 作り直し（失敗したときの「もう一度」だけ）の合図 */
    const [attempt, setAttempt] = useState(0);
    /**
     * 人が地図を動かしたか。**「このエリアを検索」は動かしたあとだけ出す**（2026-12-02 owner）。
     * 開いたばかりの地図で押しても、見えている全部を選ぶだけで意味が無い
     */
    const [moved, setMoved] = useState(false);

    /**
     * 印の DOM の控え（鍵 → 作った要素と、作ったときの元）。**描き直しても同じ印なら同じ要素を渡す**——描き手は
     * 同じ要素の印を動かすだけにする（`MarkerSpec.key`）。毎回作り直すと、描くたびに全部の印を外して付け直す
     */
    const markerCacheRef = useRef(new Map<string, CachedMarker>());
    /** 押したときの動き（鍵 → 最新の関数）。控えた要素は作ったときの関数を抱えるので、押したらここを引く */
    const handlersRef = useRef(new Map<string, () => void>());

    /**
     * 印を描き直す（動き終わった・写真やスポットが増減した）。
     *
     * 🔴 **立てるのは、見えている範囲（＋上下左右に画面の半分）の印だけ**（2026-12-13 判断・ひゃん「マップ触ってたら画面固まって
     * タブも移動できなくなった」）。観光スポットは公開済みだけで 7,000件を越える。束ねる升は世界の座標なので、寄ると
     * 見えていない県のスポットまで1件ずつの印になり、寄るたびに数千の印の要素を作って地図に付け直していた（その間は
     * 画面が止まり、下のタブも押せない）。範囲で切るのは束ねたあと——升は世界の座標なので、切っても束の中身は変わらない
     */
    const draw = useCallback(() => {
        const engine = engineRef.current;
        if (!engine) return;
        const zoom = engine.getView().zoom;
        const area = drawArea(engine.getBounds());
        const near = (lat: number, lng: number) => isInBounds({ lat, lng }, area);
        const seen = expandBounds(engine.getBounds(), PHOTO_MARGIN);
        const en = enRef.current;
        const specs: MarkerSpec[] = [];
        pinElsRef.current.clear();
        spotElsRef.current.clear();
        const cache = markerCacheRef.current;
        const nextCache = new Map<string, CachedMarker>();
        const handlers = new Map<string, () => void>();
        handlersRef.current = handlers;
        /** 鍵の印の要素。同じ元（`sig` の各項が同じもの）で作った要素があれば、それを使う */
        const reuse = (key: string, sig: readonly unknown[], make: () => Omit<CachedMarker, "sig">): CachedMarker => {
            const had = cache.get(key);
            const got = had && sameSig(had.sig, sig) ? had : { sig, ...make() };
            nextCache.set(key, got);
            return got;
        };
        /** 押したときの動きを鍵に結ぶ。要素は控えから使い回すので、要素には「鍵の最新の動き」を引く関数を渡す */
        const on = (key: string, fn: () => void) => {
            handlers.set(key, fn);
            return () => handlersRef.current.get(key)?.();
        };
        const select = (sel: MapSelection) => onSelectRef.current?.(sel);
        const fitTo = (b: MapBounds) => {
            // 上に浮かせた検索欄のぶん、北を広げて合わせる（端のピンが欄の下に入らない）
            const h = containerRef.current?.clientHeight ?? 0;
            const north = h > 0 ? Math.min(MAX_LAT, b.north + (b.north - b.south) * (overlayTop(containerRef.current) / h)) : b.north;
            engineRef.current?.fitBounds({ ...b, north }, { padding: FIT_PADDING, maxZoom: MAP_MAX_ZOOM });
        };
        const canZoomIn = zoom < MAP_MAX_ZOOM - 0.01;
        const selectedId = selectedIdRef.current;

        const points: Point[] = photosRef.current.map((p) => ({ id: p.id, lat: p.coords.lat, lng: p.coords.lng, photo: p }));
        for (const c of clusterPoints(points, zoom, CELL_PX)) {
            if (!near(c.lat, c.lng)) continue;
            if (c.items.length === 1) {
                const { photo } = c.items[0];
                const key = `p:${photo.id}`;
                const selected = photo.id === selectedId;
                const activate = on(key, () => select({ photos: [photo], index: 0 }));
                const { shell, body } = reuse(key, [photo, selected], () => {
                    // 地図なので撮影地を主にする（`MapPhotoList` と同じ）。撮影地が無ければ写真ページと同じ題
                    const name = (photo.location ?? "").trim() || photoTitleFor(photo, en ? "en" : "ja").text;
                    const shell = markerShell("photo-map-pin-icon", name, { w: PIN_PX, h: PIN_PX }, activate);
                    const body = photoPinBody(photo);
                    shell.appendChild(body);
                    return { shell, body };
                });
                body!.classList.toggle("is-selected", selected);
                pinElsRef.current.set(key, { el: body!, ids: [photo.id] });
                specs.push({ key, lat: c.lat, lng: c.lng, el: shell, anchor: "bottom", z: 2, priority: selected ? "required" : "high", onActivate: activate });
                continue;
            }
            const n = c.items.length;
            const key = `c:${c.items[0].id}:${n}`;
            // **押したら、その束が収まる範囲まで一気に寄る**（「2段ずつ」だと 4km 離れた2枚を割るのに5回押した）。
            // 同じ升（約1km に丸めた同じ座標）の写真は**どこまで寄っても割れない**ので、束ごとシートに渡す（「1/5」で送る）
            const inner = boundsOf(c.items);
            const splittable = !!inner && (inner.north !== inner.south || inner.east !== inner.west) && canZoomIn;
            const activate = on(key, splittable
                ? () => fitTo(inner)
                : () => select({ photos: c.items.map((it) => it.photo), index: 0 }));
            const ids = c.items.map((it) => it.id);
            const selected = !!selectedId && ids.includes(selectedId);
            const { shell, body } = reuse(key, [c.items[0].photo], () => {
                const shell = markerShell("photo-map-cluster", en ? `${n} photos` : `写真 ${n}枚`, { w: PIN_PX, h: PIN_PX }, activate);
                shell.dataset.below = String(CLUSTER_LABEL_PX);
                const body = photoClusterBody(c.items[0].photo, n, en);
                shell.appendChild(body);
                return { shell, body: body.firstElementChild as HTMLElement };
            });
            body!.classList.toggle("is-selected", selected);
            pinElsRef.current.set(key, { el: body!, ids });
            specs.push({ key, lat: c.lat, lng: c.lng, el: shell, anchor: "center", z: 2, priority: selected ? "required" : "high", onActivate: activate });
        }

        /**
         * 公式の観光スポットのピン。**写真の束には混ぜない**（形も別）。
         * **広く見ているときはスポットどうしで束ねる**（台帳は公開済みだけで 7,000件を越える）。
         * 束は押すとその束が収まる範囲まで寄る。寄っても割れない束（同じ約1km の升）は、個別のピンのまま重ねて立てる。
         * **選んだスポットは束ねない**（束に入ると、どこを選んでいるか見失う）
         */
        const spotPin = (sp: SpotPin) => {
            const key = `s:${sp.slug}`;
            const selected = sp.slug === selectedSpotRef.current;
            const activate = on(key, () => onSelectSpotRef.current?.(sp.slug));
            // 選んだ印は下のクラスだけで替える（作り直すと、写真を読み直して一瞬消える）
            const { shell, body } = reuse(key, [sp], () => {
                // 確かめていない行は、そう名乗る
                const label = !sp.draft
                    ? (en ? `${sp.name} (photo spot)` : `${sp.name}（観光スポット）`)
                    : (en ? `${sp.name} (spot, draft)` : `${sp.name}（観光スポット、下書き）`);
                const shell = markerShell("spot-map-pin-icon", label, { w: SPOT_PIN_HIT_PX, h: SPOT_PIN_HIT_PX }, activate);
                const body = spotPinBody();
                shell.appendChild(body);
                return { shell, body };
            });
            body!.classList.toggle("is-selected", selected);
            // 範囲の外のピンは真鍮の丸のまま待たせ、範囲に入った描き直しで写真を入れる
            if (isInBounds(sp, seen)) showSpotPhoto(body!, sp);
            spotElsRef.current.set(sp.slug, body!);
            // **写真のピンより手前に置く**（同じ升に写真の束が在ると、下に隠れて押せない）
            specs.push({ key, lat: sp.lat, lng: sp.lng, el: shell, anchor: "bottom", z: 3, priority: selected ? "required" : "normal", onActivate: activate });
        };
        const selectedSpot = selectedSpotRef.current;
        const spotPoints = spotsRef.current
            .filter((sp) => sp.slug !== selectedSpot)
            .map((sp) => ({ id: sp.slug, lat: sp.lat, lng: sp.lng, spot: sp }));
        for (const c of clusterPoints(spotPoints, zoom, SPOT_CELL_PX)) {
            if (!near(c.lat, c.lng)) continue;
            const inner = c.items.length > 1 ? boundsOf(c.items) : null;
            const splittable = !!inner && (inner.north !== inner.south || inner.east !== inner.west) && canZoomIn;
            if (!splittable) {
                for (const it of c.items) spotPin(it.spot);
                continue;
            }
            const n = c.items.length;
            const key = `sc:${c.items[0].id}:${n}`;
            const activate = on(key, () => fitTo(inner));
            const { shell } = reuse(key, [], () => {
                const shell = markerShell("spot-map-cluster", en ? `${n} shooting spots` : `観光スポット ${n}か所`, { w: SPOT_CLUSTER_PX, h: SPOT_CLUSTER_PX }, activate);
                shell.appendChild(spotClusterBody(n));
                return { shell };
            });
            // **写真のピンより奥に置く**（写真が主役。束の丸は大きいので、上に置くと写真の束を覆う）
            specs.push({ key, lat: c.lat, lng: c.lng, el: shell, anchor: "center", z: 1, priority: "low", onActivate: activate });
        }
        // 選んだスポットは見えていなくても立てる（シートと地図の選びがずれない）
        const chosen = selectedSpot ? spotsRef.current.find((sp) => sp.slug === selectedSpot) : undefined;
        if (chosen) spotPin(chosen);

        // 現在地の点。**写真のピンとは別の形**（丸い点）にして、「ここに写真がある」と読ませない
        const h = hereRef.current;
        if (h) specs.push({ key: "here", lat: h.lat, lng: h.lng, el: reuse("here", [h], () => ({ shell: hereDot() })).shell, anchor: "center", z: 4, priority: "required" });

        markerCacheRef.current = nextCache;
        engine.setMarkers(specs);
    }, []);

    /**
     * 地図の下で覆われている高さを描き手へ伝える。**1024px 未満だけ**（PC はシートが左の列に出て、下のタブも無い）。
     * 覆うのは、開いているシート（`.map-sheet`）か、端まで敷いた地図（`bleed`）の下のタブ
     */
    const coveredHeight = useCallback((): number => {
        const frame = containerRef.current?.getBoundingClientRect();
        if (!frame || typeof window.matchMedia !== "function" || window.matchMedia("(min-width: 1024px)").matches) return 0;
        const bar = Number.parseFloat(document.documentElement.style.getPropertyValue("--bottom-bar-h")) || 0;
        const tab = bleedRef.current ? bar : 0;
        const sheet = document.querySelector(".map-sheet")?.getBoundingClientRect();
        const under = sheet && sheet.height > 0 ? frame.bottom - sheet.top : 0;
        // 見える所がほとんど残らない低い画面では、シートのぶんは数えない（狭すぎて地図が引きすぎになる）。
        // 横向きの行きたい場所の札は地図の左上に置くので、これも数えない（下で覆うのはタブだけ）
        return Math.max(tab, under > 0 && frame.height - under >= 96 ? under : 0);
    }, []);
    const applyInset = useCallback(() => {
        const px = coveredHeight();
        publishInset(containerRef.current, px);
        engineRef.current?.setBottomInset(px);
        return px;
    }, [coveredHeight]);

    const emitViewport = useCallback(() => {
        const engine = engineRef.current;
        if (!engine || !onViewportRef.current) return;
        const v = engine.getView();
        onViewportRef.current({ center: { lat: v.lat, lng: v.lng }, bounds: engine.getBounds() });
    }, []);

    /**
     * 地図を作る（この部品1つにつき1回。失敗して「もう一度」を押したときだけ作り直す）。
     * 依存は `attempt` だけ（`draw`・`emitViewport` は変わらない）——言葉・写真・選びの変化では作り直さない
     */
    useEffect(() => {
        const el = canvasRef.current;
        if (!el) return;
        let cancelled = false;
        // **「動きを減らす」設定を尊重する**（寄せ・ズーム・慣性を動かさない）
        const reduceMotion = typeof window.matchMedia === "function"
            && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

        // **最初に見せる場所。** 写真ページから飛んできた（URL のハッシュ）か、このタブで前に見ていた場所（控え）。
        // 無ければ日本全体（`/map`）か、全部のピンが収まる範囲（行きたい場所）
        const firstView = (): InitialView => {
            const chosen = chooseInitialView(window.location.hash, readSavedView());
            if (chosen) return { view: chosen };
            if (initialFitRef.current === "pins") {
                const b = boundsOf([
                    ...photosRef.current.map((p) => ({ id: p.id, lat: p.coords.lat, lng: p.coords.lng })),
                    ...spotsRef.current.map((s) => ({ id: s.slug, lat: s.lat, lng: s.lng })),
                ]);
                if (b) return { bounds: b, padding: PINS_PADDING, maxZoom: 12 };
                // **写真があとから届いたら、一度だけそこへ寄る**（人が動かしたら取り消す）
                autoFitPendingRef.current = true;
            }
            return { bounds: { ...JAPAN_BOUNDS }, padding: 8, maxZoom: 12 };
        };

        const events: EngineEvents = {
            onMoveEnd: () => {
                // 見えている所が変わったので、印を立て直す（範囲の外の印は立てない・`draw` の注記）
                draw();
                emitViewport();
                // 動かすたびに控える。URL は触らない（mapView.ts の冒頭）。**「現在地」を使ったあとは書かない**
                const engine = engineRef.current;
                if (!engine || suppressSaveRef.current) return;
                const v = engine.getView();
                saveView({ lat: v.lat, lng: v.lng, zoom: v.zoom }, window.location.hash);
            },
            onUserMoveStart: () => {
                autoFitPendingRef.current = false;
                setMoved(true);
            },
            onEmptyTap: () => onSelectRef.current?.(null),
            // 途中で Apple に断られた: 見ている所と広げ具合を保って、予備の地図で描き直す
            onFatal: () => {
                const engine = engineRef.current;
                if (!engine || engine.kind !== "mapkit") return;
                const view = engine.getView();
                engine.destroy();
                engineRef.current = null;
                setEngineKind(null);
                void build(true, { view });
            },
        };

        const build = async (fallback: boolean, initial: InitialView) => {
            try {
                const mod = await import("../../lib/map/createMapEngine");
                if (cancelled) return;
                const bottomInset = coveredHeight();
                publishInset(containerRef.current, bottomInset);
                const opts = { initial, locale: localeRef.current, reduceMotion, minZoom: MAP_MIN_ZOOM, maxZoom: MAP_MAX_ZOOM, bottomInset, events };
                const engine = fallback ? await mod.createFallbackEngine(el, opts) : await mod.createMapEngine(el, opts);
                if (cancelled) { engine.destroy(); return; }
                engineRef.current = engine;
                setEngineKind(engine.kind);
                draw();
                emitViewport();
            } catch {
                if (!cancelled) setFailed(true);
            }
        };
        setFailed(false);
        void build(false, firstView());

        const pinEls = pinElsRef.current;
        return () => {
            cancelled = true;
            pinEls.clear();
            engineRef.current?.destroy();
            engineRef.current = null;
        };
    }, [attempt, draw, emitViewport, coveredHeight]);

    // 言葉が変わったら地名だけ替える（地図は作り直さない）。印の読み上げの名前は、控えた要素を捨てて作り直す
    useEffect(() => {
        engineRef.current?.setLocale(locale);
        markerCacheRef.current.clear();
        draw();
    }, [locale, draw]);

    /**
     * **枠の大きさが変わったら地図に測り直させる。** この地図は「地図／リスト」の切り替えで `display: none` になる
     * 列の中に在る。隠れている間に画面が回ると 0x0 を掴んだままになるので、戻った瞬間（実寸の通知）に測り直す
     */
    useEffect(() => {
        const el = containerRef.current;
        if (!el || typeof ResizeObserver === "undefined") return;
        const ro = new ResizeObserver(() => {
            if (el.clientWidth === 0 || el.clientHeight === 0) return;
            engineRef.current?.resize();
            applyInset();
        });
        ro.observe(el);
        return () => ro.disconnect();
    }, [applyInset]);

    /**
     * シートが開いたら、覆われた高さを伝え、**押したピンが見える所に無ければ寄せる**（1024px 未満だけ）。
     * シートは写真が届くと高くなるので、大きさが変わるたびに見直す
     */
    const ready = engineKind !== null;
    useEffect(() => {
        if (!ready) return;
        const settle = () => {
            const inset = applyInset();
            const engine = engineRef.current;
            const box = containerRef.current;
            if (!engine || !box || !sheetOpen || window.matchMedia?.("(min-width: 1024px)").matches) return;
            const at = spotsRef.current.find((sp) => sp.slug === selectedSpotSlug) ?? photosRef.current.find((p) => p.id === selectedId)?.coords;
            if (!at) return;
            const v = engine.getView();
            const c = project(v.lat, v.lng, v.zoom);
            const q = project(at.lat, at.lng, v.zoom);
            const half = (box.clientHeight - inset) / 2;
            const x = box.clientWidth / 2 + q.x - c.x;
            const y = half + q.y - c.y;
            // 上は操作のボタンの段（52）とピンの背、下は余白
            const top = PIN_TOP_CLEAR + overlayTop(box);
            const bottom = box.clientHeight - inset - 16;
            if (x > 32 && x < box.clientWidth - 32 && y >= top && y <= bottom) return;
            const y2 = Math.max(Math.min(half + PIN_PX / 2, bottom), Math.min(top, bottom));
            const next = unproject(q.x, q.y - (y2 - half), v.zoom);
            engine.setView({ lat: next.lat, lng: next.lng, zoom: v.zoom });
        };
        settle();
        // いつも出ている札（`keepControls`）は、選ぶ前でも高さが変わる（「地図に置けない場所」の行、再生バー）
        const sheet = sheetOpen || keepControls ? document.querySelector(".map-sheet") : null;
        if (!sheet || typeof ResizeObserver === "undefined") return;
        const ro = new ResizeObserver(settle);
        // 札は下の余白だけが増えることがある（再生バー）ので、余白まで含めた大きさで見る
        ro.observe(sheet, { box: "border-box" });
        return () => ro.disconnect();
    }, [ready, sheetOpen, keepControls, selectedId, selectedSpotSlug, applyInset]);

    // 写真の配列が変わったら、地図を作り直さずにピンだけ描き直す
    useEffect(() => {
        const engine = engineRef.current;
        if (!engine) return;
        // 「このエリアを検索」で範囲を決めたら取り消す（解除したときに急に飛ばない）
        if (areaActiveRef.current) autoFitPendingRef.current = false;
        if (autoFitPendingRef.current && photos.length > 0) {
            autoFitPendingRef.current = false;
            const b = boundsOf(photos.map((p) => ({ id: p.id, lat: p.coords.lat, lng: p.coords.lng })));
            if (b) engine.fitBounds(b, { padding: PINS_PADDING, maxZoom: 12 });
        }
        draw();
    }, [photos, draw]);

    // 現在地が付いた／消えたときも、公式スポットが増減したときも描き直す（描き直しの入口を2つ作らない）
    useEffect(() => {
        draw();
    }, [here, spots, draw]);

    // **選ばれたピンは描き直さずにクラスだけ付け替える。** 描き直すと画像の要求がやり直しになり、押すたびにピンが一瞬消える
    useEffect(() => {
        for (const { el, ids } of pinElsRef.current.values()) el.classList.toggle("is-selected", !!selectedId && ids.includes(selectedId));
    }, [selectedId, photos]);

    // 公式スポットも同じ（描き直さずクラスだけ）。**ただし選んだスポットが束の中にいるときは描き直す**
    // ——束の中のスポットにはピンの要素が無い（選んだものは束から外して立てる＝`draw` の注記）
    useEffect(() => {
        const prev = prevSelectedSpotRef.current;
        prevSelectedSpotRef.current = selectedSpotSlug;
        // 描き直すのは2つのときだけ（描き直すと押したピンのフォーカスが落ちる）:
        //   - 束の中のスポットを選んだ（そのピンの要素がまだ無い）
        //   - 外した・替えた前のスポットが、**選んでいなければ束に入る**位置にいた
        const engine = engineRef.current;
        const prevBelongsInCluster = (): boolean => {
            if (!engine || !prev || prev === selectedSpotSlug) return false;
            const pts = spots
                .filter((sp) => sp.slug !== selectedSpotSlug)
                .map((sp) => ({ id: sp.slug, lat: sp.lat, lng: sp.lng }));
            const c = clusterPoints(pts, engine.getView().zoom, SPOT_CELL_PX).find((x) => x.items.some((it) => it.id === prev));
            return !!c && c.items.length > 1;
        };
        if ((selectedSpotSlug && !spotElsRef.current.has(selectedSpotSlug)) || prevBelongsInCluster()) {
            draw();
            return;
        }
        for (const [slug, el] of spotElsRef.current) el.classList.toggle("is-selected", slug === selectedSpotSlug);
    }, [selectedSpotSlug, spots, draw]);

    useEffect(() => { onFailedChange?.(failed); }, [failed, onFailedChange]);

    const zoomBy = useCallback((delta: 1 | -1) => {
        const engine = engineRef.current;
        if (!engine) return;
        setMoved(true);
        autoFitPendingRef.current = false;
        engine.zoomBy(delta);
    }, []);

    /**
     * 現在地へ寄る。**位置はどこにも送らず、どこにも保存しない。**
     * 使った瞬間に地図の控え（sessionStorage）も消し、以後書かない
     */
    const locate = useCallback(() => {
        const geo = typeof navigator !== "undefined" ? navigator.geolocation : undefined;
        if (!geo) {
            setLocateError(en ? "Location isn't available on this device." : "この端末では現在地を使えません。");
            return;
        }
        setLocateError("");
        setLocating(true);
        // **控えを消すのは、位置が実際に来たときだけ。** 押した時点で消すと、許可のダイアログで「ブロック」を
        // 押しただけで控えが消え、以後この画面は控えを書かなくなる
        geo.getCurrentPosition(
            (pos) => {
                setLocating(false);
                const { latitude, longitude } = pos.coords;
                if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return;
                // **動かす前に立てる**（動かした直後の「動き終わった」で現在地を控えに書かない）
                suppressSaveRef.current = true;
                clearSavedView();
                onLocated?.({ lat: latitude, lng: longitude });
                setHere({ lat: latitude, lng: longitude });
                setMoved(true);
                autoFitPendingRef.current = false;
                engineRef.current?.setView({ lat: latitude, lng: longitude, zoom: LOCATE_ZOOM });
            },
            (err) => {
                setLocating(false);
                // 断られた理由はおおむね分けない。**ただし iPhone / iPad で拒否されたときは、見直す場所を具体的に言う**（#32）
                const ua = navigator.userAgent;
                const touch = navigator.maxTouchPoints ?? 0;
                const denied = err?.code === 1 && isIOS(ua, touch);
                // Safari と、iOS の Chrome などでは設定の場所が違う。ホーム画面から起動したアプリは Safari 側
                const standalone = (navigator as unknown as { standalone?: boolean }).standalone === true;
                const deniedOnIOS = denied && (standalone || isIOSSafari(ua, touch));
                const deniedOnIOSOther = denied && !deniedOnIOS;
                setLocateError(deniedOnIOS
                    ? (en
                        ? "Location is turned off for this site. Open Settings → Privacy & Security → Location Services → Safari Websites and allow it."
                        : "位置情報が許可されていません。「設定」→「プライバシーとセキュリティ」→「位置情報サービス」→「Safari の Web サイト」で許可してください。")
                    : deniedOnIOSOther
                    ? (en
                        ? "Location is turned off for this browser. Open Settings → this browser's app (e.g. Chrome) → Location and allow it."
                        : "位置情報が許可されていません。「設定」→ このブラウザのアプリ（Chrome など）→「位置情報」で許可してください。")
                    : (en
                        ? "Couldn't get your location. Check the location permission in your browser."
                        : "現在地を取得できませんでした。ブラウザの位置情報の許可をご確認ください。"));
            },
            // **高精度は要らない。** 写真の座標は約1km に丸めてあるので、細かく測っても地図の上では同じ
            { enableHighAccuracy: false, timeout: 10000, maximumAge: 60000 },
        );
    }, [en, onLocated]);

    const searchArea = useCallback(() => {
        if (!onSearchArea) return;
        if (areaActive) { onSearchArea(null); setMoved(false); return; }
        const engine = engineRef.current;
        if (!engine) return;
        // 経度は ±180 に畳んである（`normalizeBounds`・描き手が返す）
        onSearchArea(engine.getBounds());
        // 次に動かすまで、もう一度は出さない（押した範囲が効いている間は「解除」として出る）
        setMoved(false);
    }, [onSearchArea, areaActive]);

    // 操作のボタン（iOS の `mapControls`）: 現在地は丸、＋と−は1本のカプセル。地図の絵が透けない地にして、どの絵の上でも読める
    const panel = "bg-surface-5 text-white ring-1 ring-inset ring-line-strong rounded-full";
    const ctrl = "flex items-center justify-center w-[44px] h-[44px] rounded-full text-white hover:bg-white/10 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent disabled:opacity-50";
    const showSearch = !!onSearchArea && ready && (areaActive || moved);
    const row = sheetOpen && !keepControls;
    const stroke = { fill: "none", stroke: "currentColor", strokeWidth: 1.6, strokeLinecap: "round" } as const;

    return (
        <div>
            {/* 現在地が取れなかったときの断り。**地図の上には重ねず、すぐ上の帯で言う**（直し方の道順まで読める幅を取る） */}
            {locateError && (
                <div role="status" className="mb-3 flex items-start gap-2.5 rounded-xl bg-accent-soft pl-4 pr-1 text-text-2" data-testid="map-locate-error">
                    <InformationCircleIcon aria-hidden="true" className="flex-none w-[20px] h-[20px] mt-3.5 text-accent" />
                    <p className="m-0 flex-1 min-w-0 py-3.5" style={{ fontSize: "13px", lineHeight: "20px" }}>{locateError}</p>
                    <button type="button" onClick={() => setLocateError("")} aria-label={en ? "Close this message" : "お知らせを閉じる"}
                            className="flex-none inline-flex items-center justify-center w-[44px] h-[44px] mt-0.5 rounded-full text-text-3 hover:text-white focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent">
                        <XMarkIcon aria-hidden="true" className="w-[16px] h-[16px]" />
                    </button>
                </div>
            )}
            <div
                // **`isolate` は外枠にも要る。** 操作のボタンの `z-[1001]` がページ全体の土俵に出て、`z-50` の固定ヘッダーを
                // 追い越さないよう、外枠でスタッキングコンテキストを作る（`2922526f`）
                className={`photo-map-frame relative isolate overflow-hidden ${
                    // `--map-inset` は描き手ができるまでの仮の値（下のタブのぶん）。できたら `applyInset` が測った値を書く
                    bleed
                        ? "max-lg:[--map-inset:var(--bottom-bar-h,84px)] -mx-4 sm:-mx-6 lg:mx-0 border-t border-line lg:border-t-0 lg:rounded-xl lg:ring-1 lg:ring-line"
                        : "w-full rounded-xl ring-1 ring-line"
                } ${className || "h-[70vh] min-h-[320px]"}`}
                data-map-engine={engineKind ?? "loading"}
            >
                <div
                    ref={containerRef}
                    role="region"
                    aria-label={t.region}
                    // **`isolate` を外さない。** 地図の中の重なり順（印・出所の帯）をここに閉じ込める
                    className="photo-map-shell isolate absolute inset-0"
                    data-testid="photo-map"
                >
                    <div ref={canvasRef} style={{ width: "100%", height: "100%" }} />
                </div>

                {/* 読み込み中と失敗は**地図の枠の中**（枠の大きさを変えない＝読み込みのあとで下が飛ばない） */}
                {!ready && !failed && (
                    <p role="status" className="pointer-events-none absolute inset-0 z-[1000] m-0 flex items-center justify-center text-text-2"
                       style={{ fontSize: "13px" }} data-testid="map-loading">
                        {t.loading}
                    </p>
                )}
                {failed && (
                    <div role="alert" className="absolute inset-0 z-[1000] flex overflow-y-auto bg-surface-2" data-testid="map-failed">
                        {/* 上に浮かせた欄と下のタブを除いた、見えている所の真ん中に置く。横向きの低い画面では印と余白を省く */}
                        <div className={`my-auto w-full flex flex-col items-center ${bleed ? "max-lg:pt-[var(--map-overlay-top,0px)] max-lg:pb-[calc(var(--bottom-bar-h,84px)_+_var(--mini-player-h,0px))]" : ""}`}>
                        <ErrorState className="max-lg:[@media(max-height:500px)_and_(orientation:landscape)]:py-1 max-lg:[@media(max-height:500px)_and_(orientation:landscape)]:gap-1 max-lg:[@media(max-height:500px)_and_(orientation:landscape)]:[&>svg]:hidden" locale={en ? "en" : "ja"} title={t.failed}
                                    message={bleed ? `${t.check}\n${t.inList}` : t.check}
                                    safe={bleed ? t.inList : undefined}
                                    onRetry={() => { setAttempt((n) => n + 1); }} />
                        {failedExtra}
                        </div>
                    </div>
                )}

                {/* 操作のボタン。**地図の容器の外**に置くので、地図のドラッグとホイールに触られない。
                    シートが開いている間は、1024px 未満だけ1段の横並びにする（縦積みのままだとシートの下に入る）。
                    横向きの低い画面では、いつも横並び（縦積みだと「−」が下のタブに入る） */}
                {!failed && (
                    <div
                        className={`absolute right-3 top-[calc(var(--map-overlay-top,0px)_+_12px)] z-[1001] flex gap-2 ${row ? "flex-row-reverse lg:flex-col" : "flex-col max-lg:[@media(max-height:500px)_and_(orientation:landscape)]:flex-row-reverse"}`}
                        data-testid="map-controls-stack"
                    >
                        <div className={panel}>
                            <button type="button" onClick={locate} disabled={locating || !ready}
                                    aria-label={en ? "Move to my location" : "現在地へ動かす"} className={ctrl} style={{ touchAction: "manipulation" }}
                                    data-testid="map-locate">
                                {/* 照準の印。現在地の「点」とは別の絵にする */}
                                <svg viewBox="0 0 24 24" aria-hidden="true" width="20" height="20" {...stroke}>
                                    <circle cx="12" cy="12" r="6" />
                                    <circle cx="12" cy="12" r="1.8" fill="currentColor" stroke="none" />
                                    <path d="M12 2.5V6M12 18v3.5M2.5 12H6M18 12h3.5" />
                                </svg>
                            </button>
                        </div>
                        <div className={`flex overflow-hidden ${panel} ${row ? "flex-row-reverse lg:flex-col" : "flex-col max-lg:[@media(max-height:500px)_and_(orientation:landscape)]:flex-row-reverse"}`}>
                            <button type="button" onClick={() => zoomBy(1)} disabled={!ready}
                                    aria-label={en ? "Zoom in on the map" : "地図を拡大する"} className={ctrl} style={{ touchAction: "manipulation" }}>
                                <svg viewBox="0 0 24 24" aria-hidden="true" width="20" height="20" {...stroke}><path d="M12 5v14M5 12h14" /></svg>
                            </button>
                            <span className={row ? "w-px my-[10px] self-stretch bg-line-strong lg:w-auto lg:h-px lg:my-0 lg:mx-[10px]" : "h-px mx-[10px] bg-line-strong max-lg:[@media(max-height:500px)_and_(orientation:landscape)]:w-px max-lg:[@media(max-height:500px)_and_(orientation:landscape)]:h-auto max-lg:[@media(max-height:500px)_and_(orientation:landscape)]:mx-0 max-lg:[@media(max-height:500px)_and_(orientation:landscape)]:my-[10px] max-lg:[@media(max-height:500px)_and_(orientation:landscape)]:self-stretch"} aria-hidden="true" />
                            <button type="button" onClick={() => zoomBy(-1)} disabled={!ready}
                                    aria-label={en ? "Zoom out of the map" : "地図を縮小する"} className={ctrl} style={{ touchAction: "manipulation" }}>
                                <svg viewBox="0 0 24 24" aria-hidden="true" width="20" height="20" {...stroke}><path d="M5 12h14" /></svg>
                            </button>
                        </div>
                    </div>
                )}

                {/* 下の真ん中: 「このエリアを検索」（**地図を動かしたあとだけ**。効いている間は件数と ×）と、頁が渡す操作。
                    予備の地図は下端に出所の帯があるので、そのぶん上げる（帯を隠さない）。開いたシートには場所を譲る */}
                {(showSearch || bottomAction) && (
                    <div className={`absolute left-1/2 -translate-x-1/2 z-[1001] flex flex-col items-center gap-2 ${engineKind === "maplibre"
                        ? "bottom-[calc(var(--map-inset,0px)_+_var(--mini-player-h,0px)_+_44px)]"
                        : "bottom-[calc(var(--map-inset,0px)_+_var(--mini-player-h,0px)_+_12px)]"} ${sheetOpen ? "max-lg:hidden" : ""}`}>
                        {showSearch && (
                            <button
                                type="button" onClick={searchArea}
                                aria-label={areaActive && areaLabel ? (en ? `${areaLabel}. Clear area` : `${areaLabel}。範囲を外す`) : undefined}
                                className={`${MAP_CAPSULE} px-4`}
                                style={{ fontSize: "13px", lineHeight: "18px", touchAction: "manipulation" }}
                                data-testid="map-search-area"
                            >
                                {!areaActive && <ArrowPathIcon aria-hidden="true" className="w-[16px] h-[16px]" />}
                                {areaActive ? (areaLabel ?? (en ? "Clear area" : "範囲を外す")) : (en ? "Search this area" : "このエリアを検索")}
                                {areaActive && <XMarkIcon aria-hidden="true" className="w-[16px] h-[16px]" />}
                            </button>
                        )}
                        {bottomAction}
                    </div>
                )}
            </div>
        </div>
    );
}
