"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { usePhotos } from "../../lib/hooks/usePhotos";
import { useLocale } from "../i18n/context";
import { ROUTES } from "../../lib/routes";
import { EmptyState, ErrorState, RetryButton } from "../components/StateViews";
import PhotoMap, { MAP_CAPSULE, photosWithCoords, type MapSelection } from "../components/PhotoMap";
import MapPhotoSheet from "./MapPhotoSheet";
import MapPinCard from "./MapPinCard";
import MapControls from "./MapControls";
import MapPhotoList from "./MapPhotoList";
import { collectionPath, slugify } from "../../lib/utils/collections";
import {
    MAP_FILTER_KEY, filterMapPhotos, filterMapSpots, mapCategories, parseMapFilterState, photosInBounds, sortByViewport,
    type MapBounds, type MapFilterState, type MapViewport,
} from "../../lib/utils/mapFilter";
import { useReturnState } from "../../lib/hooks/useReturnState";
import { useIsWide, WIDE_QUERY } from "../../lib/hooks/useIsWide";
import { useSavedSpots } from "../../lib/hooks/useSavedSpots";
import { useAuth } from "../auth/context";
import type { SpotPin } from "../../lib/data/spotLink";
import MapSpotSheet from "./MapSpotSheet";
import MapSpotList from "./MapSpotList";
import { useSpotPins } from "../../lib/hooks/useSpotPins";
import { useSpotSearchIndex } from "../../lib/hooks/useSpotSearchIndex";
import { searchSpotRows } from "../../lib/utils/spots";
import { PAGE_BOX } from "../components/spotListShape";
import { INLINE_BTN, INLINE_BTN_STYLE, INLINE_LINE } from "../components/buttonStyles";
import { MAP_HEIGHT, MapListTabs, MapRowBones, num, useMapTop, type ListTab, type MapListTab } from "./mapParts";
import { ListBulletIcon, MagnifyingGlassIcon, MapIcon, PhotoIcon } from "@heroicons/react/24/outline";

// 地図の部品は、画面の用意を待たずに読み始める（この頁は必ず地図を出す。鍵は地図を作るときに取る＝表示の回数は増えない）
if (typeof window !== "undefined") import("../../lib/map/createMapEngine").then((m) => m.engineDeps.warmUp()).catch(() => undefined);

/** 印が届くまで地図に渡す空の配列（毎回新しい配列を渡すと、描くたびに印を作り直す） */
const NO_PINS: readonly SpotPin[] = [];

/** 断りの字 */
const NOTE = { fontSize: "12px", lineHeight: "16px" } as const;
/** 「リストで見る」「地図で見る」の字 */
const SWITCH = { fontSize: "15px", lineHeight: "20px", touchAction: "manipulation" } as const;

/**
 * 撮影地マップ（/map）。位置情報を持つ公開写真を地図に載せる。
 *
 * 座標は約1km精度（アップロード側の `sanitizeCoords`）か、地名から引いた
 * おおよその位置（`geoApprox`）。どちらも「街」までしか分からない粒度で、
 * 地名（テキスト）として既に公開している以上の情報は出ない。
 *
 * ## 画面の組み方（板 Map_main）
 *
 * - **1024px 未満**は iOS の地図と同じく、地図が帯の下から画面の下まで。上に検索欄と種類の丸、下の真ん中に「リストで見る」を
 *   浮かせる。題は地図のすぐ上に小さく。リストは「地図で見る」で地図へ戻る。押したピンは下の札
 * - **1024px 以上**は、左に題、数、検索、絞り込み、一覧、右に地図（送っても留まる）。切り替えは出さない
 * - 一覧は「観光スポット」と「写真」のタブ。**両方のリンクを HTML に残し、見せる方だけ替える**（検索と読み上げの経路）
 */
export default function MapPageClient({ firstSpots, total: totalAtBuild }: {
    /** 一覧の最初の行（印のファイルが届くまで出す） */
    firstSpots: readonly SpotPin[];
    /** 地図に出せる観光スポットの数 */
    total: number;
}) {
    const { pins, failed: pinsFailed, retry: retryPins } = useSpotPins();
    const spots = pins ?? firstSpots;
    /** 全部の数。届いた印の数を先に使う（圏外の控えなど、HTML と印の版がずれても「N か所中 M か所」と言わない） */
    const total = pins ? pins.length : totalAtBuild;
    /** 印がまだ全部は届いていない（最初の行だけで「条件に合うものが無い」と言わない） */
    const pinsPending = !pins && total > 0;
    const { locale } = useLocale();
    const { photos, loaded, failed, retry } = usePhotos();
    const en = locale === "en";

    const geo = useMemo(() => photosWithCoords(photos.filter((p) => p.published !== false)), [photos]);
    const approxCount = useMemo(() => geo.filter((p) => p.geoApprox).length, [geo]);

    // 絞り込み。**どれも画面の中だけ**（URL には持たない——`/map` は
    // `#zoom/lat/lng` を読む側で、履歴には触らない約束がある）。
    // 1か所見て「戻る」で帰ってきたときだけ、控えから戻す（下の `useReturnState`・2026-12-21）
    const [query, setQuery] = useState("");
    const [category, setCategory] = useState("all");
    const [view, setView] = useState<MapFilterState["view"]>("map");
    const [tab, setTab] = useState<ListTab>("spots");
    /** 「このエリアを検索」で決めた範囲。`null` は指定なし */
    const [area, setArea] = useState<MapBounds | null>(null);
    /** 地図がいま見ている所（動き終わるたび・一覧を近い順に並べる） */
    const [viewport, setViewport] = useState<MapViewport | null>(null);

    /**
     * 「現在地」を使ったか。使ったら、見ている所と範囲は**控えない**——端末のだいたいの位置が
     * `sessionStorage` に残る（`mapView.ts` の `clearSavedView` と同じ判断）
     */
    const [located, setLocated] = useState(false);
    const onLocated = useCallback(() => setLocated(true), []);
    /**
     * 地図を作ってよいか。スマホで「リスト」のまま戻ったときは、地図の枠が隠れていて大きさが 0 なので、
     * 「地図で見る」を押すまで作らない（0 の枠で作ると広げ具合が狂い、その値が控えに書かれる。地図の表示も1回ぶん無駄になる）。
     * 端末を横にして PC の並びになったら、地図の枠が出るので作る
     */
    const wide = useIsWide();
    const [mapReady, setMapReady] = useState(true);
    if (!mapReady && (view === "map" || wide)) setMapReady(true);

    /** 地図を作れなかった（範囲を外すカプセルも出ないので、左の列の帯が代わる） */
    const [mapFailed, setMapFailed] = useState(false);

    /** 地図とリストを替える（スマホだけ）。押したボタンは消えるので、替わりに出たボタンへフォーカスを移す */
    const switchRef = useRef<HTMLButtonElement>(null);
    const switched = useRef(false);
    const show = (next: MapFilterState["view"]) => { switched.current = true; setView(next); };
    useEffect(() => {
        if (!switched.current) return;
        switched.current = false;
        window.scrollTo(0, 0);
        switchRef.current?.focus({ preventScroll: true });
    }, [view]);

    const restoreFilters = useCallback((raw: unknown) => {
        const saved = parseMapFilterState(raw);
        if (!saved) return;
        setQuery(saved.query);
        setCategory(saved.category);
        setArea(saved.area);
        setViewport(saved.viewport);
        setView(saved.view);
        setTab(saved.tab);
        // 最初の描画の `wide` はまだ false なので、ここで直に見る（PC で地図を作り直さない）
        const wideNow = typeof window.matchMedia === "function" && window.matchMedia(WIDE_QUERY).matches;
        if (saved.view === "list" && !wideNow) setMapReady(false);
    }, []);
    useReturnState(MAP_FILTER_KEY, {
        query, category, view, tab,
        area: located ? null : area,
        viewport: located ? null : viewport,
    } satisfies MapFilterState, restoreFilters);

    // チップは**いま地図に在るカテゴリだけ**（決め打ちで並べない）。
    // 数えるのは語と範囲で絞る前——絞るたびにチップが消えると、
    // 元に戻す手段が無くなる
    const categories = useMemo(() => mapCategories(geo), [geo]);

    const filtered = useMemo(
        () => photosInBounds(filterMapPhotos(geo, { query, category, locale }), area),
        [geo, query, category, locale, area],
    );

    // ピンを押すと画面下のシートに出す（以前は地図の中のポップアップ）。
    //
    // **持つのは ID と何枚目かだけ。** 写真の中身は毎回 `geo` から引く。
    // 押した瞬間の写真オブジェクトを抱えると、開いている間に一覧が
    // 更新されたとき（手元の断面を API の一覧が置き換える・編集・非公開）
    // 古い題や、もう地図に無い写真を出し続ける。ID から引き直せば、
    // 消えた写真はシートから落ち、全部消えればシートごと畳まれる
    // （描画のときに決めるので `setState` は要らない）
    const [selection, setSelection] = useState<{ ids: string[]; index: number } | null>(null);
    /**
     * 押した公式スポットのスラッグ。
     *
     * **写真の選択とは別に持ち、同時には出さない**——シートは画面の同じ場所に
     * 出るので、2枚重なると下が読めない。押した方を採り、もう片方を閉じる。
     */
    const [spotSlug, setSpotSlug] = useState<string | null>(null);
    /**
     * 公式スポットも**同じ語と範囲**で絞る（`filterMapSpots`。カテゴリは写真だけ）。以前は写真だけが
     * 絞られ、スポットの一覧とピンは全件のまま残っていた。**件数は写真と混ぜない**
     */
    // 名前の索引（読み・英語名・別名まで）。語が入ったときだけ取りに行く（「さがす」と共有）
    const { rows: spotIndex, pending: spotIndexPending } = useSpotSearchIndex(query);
    const indexMatches = useMemo(
        () => (spotIndex && query.trim() ? new Set(searchSpotRows(spotIndex, query).map((r) => r.s)) : null),
        [spotIndex, query],
    );
    // 一覧と件数に使う（選んでいるスポットは足さない＝絞り込みの結果そのもの）
    const shownSpots = useMemo(
        () => filterMapSpots(spots, { query, area, indexMatches }),
        [spots, query, area, indexMatches],
    );
    /**
     * 地図のピン。**選んでいるスポットは絞り込みで外れても残す**（ピンが消えてシートだけ
     * 残る、を作らない）。**含まれていれば同じ配列を返す**——配列が変わると地図は全部の
     * ピンを描き直し、押したピンのフォーカスが落ちる（選ぶたびに描き直さない）
     */
    const pinSpots = useMemo(() => {
        if (!spotSlug || shownSpots.some((s) => s.slug === spotSlug)) return shownSpots;
        const kept = spots.find((s) => s.slug === spotSlug);
        return kept ? [...shownSpots, kept] : shownSpots;
    }, [shownSpots, spotSlug, spots]);

    const onSelect = useCallback((s: MapSelection | null) => {
        setSelection(s ? { ids: s.photos.map((p) => p.id), index: s.index } : null);
        if (s) setSpotSlug(null);
    }, []);
    const onSelectSpot = useCallback((slug: string) => {
        setSpotSlug(slug);
        setSelection(null);
    }, []);
    /**
     * 行きたい場所（リストの旗と、観光スポットの札）。並べるこの頁が1回だけ引き、**リストか札を出すまでは引かない**
     * （地図を開いただけの人に通信を足さない）。引く前は「まだ分からない」にして、旗を押させない
     */
    const { isAuthenticated, loading: authLoading } = useAuth();
    const listShown = wide || view === "list";
    const [wishAsked, setWishAsked] = useState(false);
    if (!wishAsked && (listShown || spotSlug)) setWishAsked(true);
    const wishes = useSavedSpots(isAuthenticated && wishAsked, authLoading || !wishAsked);

    const closeSpot = useCallback(() => setSpotSlug(null), []);
    const closeSheet = useCallback(() => setSelection(null), []);
    const setIndex = useCallback((index: number) => {
        setSelection((s) => (s ? { ...s, index } : s));
    }, []);
    const sheetPhotos = useMemo(() => {
        if (!selection) return [];
        const byId = new Map(geo.map((p) => [p.id, p]));
        return selection.ids.map((id) => byId.get(id)).filter((p): p is NonNullable<typeof p> => !!p);
    }, [selection, geo]);
    const PinSheet = wide ? MapPhotoSheet : MapPinCard;
    const sheet = selection && sheetPhotos.length > 0 ? { photos: sheetPhotos, index: selection.index } : null;
    /**
     * 開いている公式スポット。**写真と同じく、スラッグから引き直す。**
     * 台帳から下りた（下書きに戻った・条件を満たさなくなった）スポットは
     * 次のビルドで `spots` から消えるので、シートも自然に畳まれる。
     */
    const spotSheet = useMemo(
        () => (spotSlug ? spots.find((sp) => sp.slug === spotSlug) ?? null : null),
        [spotSlug, spots],
    );

    /**
     * **一覧は、地図の見えている範囲の中を近い順**（2026-12-02 owner「あいうえお順ではなく」）。範囲の外は消さずに後ろへ
     * （`sortByViewport`）。地図のピンには並びは関係ないので、一覧にだけ使う（ピンの配列を変えると全部描き直しになる）
     */
    const listPhotos = useMemo(() => sortByViewport(filtered, (p) => p.coords, viewport), [filtered, viewport]);
    const listSpots = useMemo(() => sortByViewport(shownSpots, (s) => s, viewport), [shownSpots, viewport]);

    // シートに出す「同じ撮影地の別の写真」と「この場所の写真を見る」の行き先。
    // **撮影地の文字列が完全に同じものだけ**を同じ場所とみなす（集約ページの
    // 「緩い一致」はここでは使わない——「パリ」と「パリ, フランス」を寄せると、
    // 地図の上では別のピンの写真が「この場所」として並ぶ）
    const current = sheet ? sheet.photos[Math.min(Math.max(sheet.index, 0), sheet.photos.length - 1)] : null;
    const currentLocation = (current?.location ?? "").trim();
    const sameLocation = useMemo(() => {
        if (!currentLocation) return [];
        return geo.filter((p) => (p.location ?? "").trim() === currentLocation);
    }, [geo, currentLocation]);
    const related = useMemo(
        () => sameLocation.filter((p) => p.id !== current?.id),
        [sameLocation, current?.id],
    );
    // `/location/<スラッグ>` は**2枚から**索引に載る（`MIN_INDEXABLE_LOCATION`）が、
    // 1枚でもページ自体は在るので導線は出す
    const locationSlug = currentLocation ? slugify(currentLocation, "location") : "";
    const relatedHref = locationSlug ? collectionPath("location", locationSlug) : "";

    // **押しても一覧へ切り替えない**（切り替えると地図ごと消え、範囲を外すボタンにも届かなくなる）。絞るだけにする
    const onSearchArea = useCallback((b: MapBounds | null) => setArea(b), []);

    const { headRef, mapColRef, overlayRef } = useMapTop(`${view}${mapReady}`);

    const filtering = !!query.trim() || category !== "all" || !!area;
    const clearAll = useCallback(() => { setQuery(""); setCategory("all"); setArea(null); }, []);

    /** 写真をまだ1度も受け取っていない（「0枚」と言わない） */
    const photosPending = !loaded && geo.length === 0;
    const photosFailed = photosPending && failed;
    const hasSpots = total > 0;
    // 場所を1つも出せないとき。**写真が0枚でも、観光スポットがあれば地図は出す**
    const nothing = !hasSpots && geo.length === 0;
    const activeTab: ListTab = hasSpots ? tab : "photos";
    const L = en ? "en" : "ja";

    const noPhotosYet = (
        <EmptyState
            icon={PhotoIcon}
            title={en ? "No photos to show on the map yet" : "まだ地図に出せる写真がありません"}
            message={en
                ? "Post a photo with location data, or choose its place on the photo edit screen, and it appears here to within about 1 km."
                : "位置情報の付いた写真を投稿するか、\n写真の編集で「地図に出す位置」を選ぶと、\n約1km単位の位置で地図に載ります。"}
            action={{ label: en ? "Post a photo" : "写真を投稿する", href: ROUTES.UPLOAD }}
        />
    );
    const noMatch = (title: string, message: string) => (
        <EmptyState icon={MagnifyingGlassIcon} title={title} message={message} testId="map-no-match"
                    action={{ label: en ? "Clear all filters" : "条件をすべて外す", onClick: clearAll }} />
    );

    /** 数の行。絞っているときは「全部の中のいくつ」で言う（絞ったあとの数だけだと、サイト全体の数に読める） */
    const spotCount = !hasSpots ? "" : (pinsPending || shownSpots.length === total)
        ? (en ? `${num(total)} photo spots` : `観光スポット ${num(total)}か所`)
        : (en ? `${num(shownSpots.length)} of ${num(total)} photo spots` : `観光スポット ${num(total)}か所中 ${num(shownSpots.length)}か所`);
    const photoCount = photosFailed ? "" : photosPending
        ? (en ? "loading photos" : "写真を読み込んでいます")
        : filtered.length === geo.length
        ? (en ? `${num(geo.length)} photo${geo.length === 1 ? "" : "s"}` : `写真 ${num(geo.length)}枚`)
        : (en ? `${num(filtered.length)} of ${num(geo.length)} photos` : `写真 ${num(geo.length)}枚中 ${num(filtered.length)}枚`);
    const approxNote = en
        ? `Pins are placed to within about 1 km.${approxCount > 0 ? ` ${approxCount} photo${approxCount === 1 ? " is" : "s are"} placed from the place name.` : ""}`
        : `ピンの位置は、約1km単位のおおよその場所です。${approxCount > 0 ? `写真${approxCount}枚は、地名から決めた場所に置いています。` : ""}`;

    const tabs: MapListTab[] = [
        { key: "spots", label: en ? "Photo spots" : "観光スポット", count: !pinsPending ? shownSpots.length : filtering ? null : total },
        { key: "photos", label: en ? "Photos" : "写真", count: photosPending ? null : filtered.length },
    ];
    // スマホの地図の表示中は、地図を広く取るため題を小さく（地図のすぐ上の1段）
    const small = view === "map" && !(nothing && (loaded || failed));
    const h1 = (
        <h1 className={`m-0 font-serif font-bold text-white lg:text-[26px] lg:leading-[32px] ${small ? "text-[13px] leading-[18px]" : "text-[20px] leading-[26px] max-[359px]:text-[18px]"}`}>{en ? "Map" : "撮影地マップ"}</h1>
    );
    /** 絞った結果が1つも無い（スマホの地図では、地図の上で言って1回で外せるようにする） */
    const noneLeft = filtering && !pinsPending && !spotIndexPending && !photosPending && shownSpots.length === 0 && filtered.length === 0;
    const trouble = photosFailed || pinsFailed;
    // 範囲のカプセルの字。まだ届いていない物と読めなかった物の数は言わない
    const areaParts = [
        !photosPending && (en ? `${num(filtered.length)} photo${filtered.length === 1 ? "" : "s"}` : `写真${num(filtered.length)}枚`),
        hasSpots && !pinsPending && !spotIndexPending
            && (en ? `${num(shownSpots.length)} place${shownSpots.length === 1 ? "" : "s"}` : `${photosPending ? "観光スポット" : ""}${num(shownSpots.length)}か所`),
    ].filter(Boolean);
    const areaLabel = areaParts.length === 0 ? (en ? "Showing this area" : "この範囲だけを表示")
        : en ? `${areaParts.join(", ")} here` : `この範囲の${areaParts.join(" ")}`;

    // 地図にも一覧にも出せる物が無い（写真が読めなかった、位置の分かる写真がまだ無い）。地図は作らない
    if (nothing && (loaded || failed)) {
        return (
            <main className={`${PAGE_BOX} pt-[25px] pb-10 lg:pt-6`}>
                {h1}
                {failed && !loaded
                    ? <ErrorState locale={L} title={en ? "Couldn't load places" : "場所を読み込めませんでした"}
                                  safe={en ? "Check your connection and try again." : "通信を確かめて、もう一度お試しください。"} onRetry={retry} />
                    : noPhotosYet}
            </main>
        );
    }

    return (
        <main className={`${PAGE_BOX} pb-10 lg:pb-5 lg:pt-6 lg:grid lg:grid-cols-[360px_minmax(0,1fr)] lg:gap-x-6 lg:items-start ${
            view === "map" ? "max-lg:relative max-lg:pb-0 max-lg:[--map-overlay-top:60px]" : "max-lg:pb-24"}`}>
            <div className="min-w-0">
                {/* 題、数、検索、絞り込み。PC は数が題のすぐ下（板 Map_main）。スマホの地図は、題の下の物を地図の上に浮かせる */}
                <div ref={headRef} className="flex flex-col">
                    <div className={`flex items-center justify-between gap-3 lg:min-h-0 lg:pt-0 ${small ? "min-h-[28px]" : "pt-3"}`}>
                        {h1}
                        {small && <span className="text-text-3 lg:hidden" style={NOTE}>{en ? "Within about 1 km" : "位置は約1km単位"}</span>}
                    </div>
                    <div ref={overlayRef} className={`lg:contents ${
                        small ? "max-lg:absolute max-lg:inset-x-0 max-lg:top-[calc(var(--map-y,28px)_+_8px)] max-lg:z-30 px-4 sm:px-6" : "mt-2"}`}>
                    <div className="lg:order-2 lg:mt-4">
                        <MapControls
                            query={query}
                            onQueryChange={setQuery}
                            categories={categories}
                            category={category}
                            onCategoryChange={setCategory}
                            locale={locale}
                        />
                    </div>
                    {view === "list" && !filtering && (
                        <p className="m-0 mt-2 text-text-2 lg:hidden" style={NOTE} data-testid="map-approx-note">{approxNote}</p>
                    )}
                    <div className={`mt-2 lg:order-1 lg:mt-1 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-text-2 text-[12px] leading-[16px] lg:text-[13px] lg:leading-[18px] ${
                        // スマホの地図では数を見せない（読み上げには残す）。読めなかったときと、1つも残らなかったときだけ帯で言う
                        view === "map"
                            ? trouble || noneLeft
                                ? "max-lg:min-h-[44px] max-lg:px-3.5 max-lg:py-1.5 max-lg:rounded-xl max-lg:bg-surface-5 max-lg:ring-1 max-lg:ring-inset max-lg:ring-line-strong max-lg:text-white"
                                : "max-lg:sr-only"
                            // 一覧ではタブが数を言う。絞っているときと読めないときだけ、スマホの一覧でも出す
                            : !filtering && !trouble ? "max-lg:hidden" : ""}`}>
                        <p className="m-0 tabular-nums" data-testid="map-count" role="status">
                            {nothing
                                ? (en ? "Loading places" : "場所を読み込んでいます")
                                : [spotCount, photoCount].filter(Boolean).join(en ? ", " : "、")}
                            {pinsFailed && <span className="block">{en ? "Couldn't load the pins for photo spots" : "観光スポットの印を読み込めませんでした"}</span>}
                            {photosFailed && <span className="block">{en ? "Couldn't load photos" : "写真を読み込めませんでした"}</span>}
                        </p>
                        {trouble
                            ? <RetryButton onRetry={() => { if (photosFailed) retry(); if (pinsFailed) retryPins(); }} locale={L} inline testId="map-photos-retry" />
                            : view === "map" && noneLeft && (
                                <button type="button" onClick={clearAll} className={`${INLINE_BTN} ${INLINE_LINE} lg:hidden`}
                                        style={{ ...INLINE_BTN_STYLE, touchAction: "manipulation" }} data-testid="map-none-clear">
                                    {en ? "Clear filters" : "条件を外す"}
                                </button>
                            )}
                    </div>
                    {/* 範囲が効いているあいだは、地図の下のカプセルが数と × を出す。地図の見えないスマホのリストと、地図を作れなかったときは、ここで言う */}
                    {area && (view === "list" || mapFailed) && (
                        <div className={`mt-3 ${mapFailed ? "lg:order-3" : "lg:hidden"} flex items-center justify-between gap-3 min-h-[44px] rounded-xl bg-surface-2 pl-3.5 pr-1.5 ring-1 ring-inset ring-line text-white`}
                             style={{ fontSize: "13px", lineHeight: "18px" }} data-testid="map-area-note">
                            <span>{en ? "Showing only this area" : "この範囲だけを表示しています"}</span>
                            <button type="button" onClick={() => setArea(null)}
                                    className="flex-none min-h-[44px] px-2 font-semibold text-accent hover:text-accent-strong rounded focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent"
                                    style={{ touchAction: "manipulation" }} data-testid="map-area-clear">
                                {en ? "Clear area" : "範囲を外す"}
                            </button>
                        </div>
                    )}
                    </div>
                </div>

                {/* 押したピンの中身。スマホは画面の下に固定（`map-sheet`）、PC は検索と一覧の間の札。
                    **左の列の DOM に置く**（地図に重ねると、地図の操作のボタンを覆う）。写真と観光スポットを同時には出さない */}
                {spotSheet && <MapSpotSheet spot={spotSheet} onClose={closeSpot} locale={locale} saved={wishes} />}
                {sheet && (
                    <PinSheet
                        // 別のピンを押したら、開いていた写真の一覧は閉じた形から
                        key={selection!.ids.join()}
                        photos={sheet.photos}
                        index={sheet.index}
                        onIndexChange={setIndex}
                        onClose={closeSheet}
                        locale={locale}
                        related={related}
                        relatedTotal={sameLocation.length}
                        relatedHref={relatedHref}
                    />
                )}

                {/* 一覧。スマホでは「一覧」を選んだときだけ見せる（リンクは HTML に残す）。中だけで送る箱にはしない */}
                <div className={`mt-1.5 lg:mt-4 ${view === "list" ? "" : "hidden lg:block"}`} data-testid="map-lists">
                    {hasSpots && (
                        <MapListTabs tabs={tabs} active={activeTab} onChange={setTab} label={en ? "Which list" : "一覧の種類"} />
                    )}
                    {hasSpots && (
                        <section id="map-panel-spots" role="tabpanel" aria-labelledby="map-tab-spots" hidden={activeTab !== "spots"}>
                            <h2 className="sr-only">{en ? "Photo spots" : "観光スポット"}</h2>
                            {pinsFailed ? (
                                <ErrorState locale={L} title={en ? "Couldn't load all photo spots" : "観光スポットを全部は読み込めませんでした"}
                                            safe={en ? "Check your connection and try again." : "通信を確かめて、もう一度お試しください。"} onRetry={retryPins} />
                            ) : null}
                            {pinsFailed && filtering ? null : listSpots.length > 0 && !(pinsPending && filtering) ? (
                                <>
                                    {/* 並びの決まり（`sortByViewport`）。地図の見ている所が分かるまでは台帳の順なので言わず、場所だけ取る */}
                                    <p className="m-0 mt-2 min-h-[18px] text-text-2" style={{ fontSize: "13px", lineHeight: "18px" }} data-testid="map-spot-order">
                                        {viewport && (en ? "Places in view first, nearest to the center" : "見えている範囲を先に、中心から近い順")}
                                    </p>
                                    <MapSpotList spots={listSpots} pageKey={shownSpots} locale={locale} from={viewport?.center} saved={listShown ? wishes : undefined} />
                                </>
                            ) : spotIndexPending || pinsPending ? (
                                <div role="status" data-testid="map-spot-searching">
                                    <p className="m-0 py-3 text-text-2" style={{ fontSize: "13px", lineHeight: "18px" }}>{en ? "Searching photo spots" : "観光スポットを探しています"}</p>
                                    <MapRowBones n={3} round />
                                </div>
                            ) : noMatch(
                                en ? "No photo spots match" : "条件に合う観光スポットがありません",
                                en ? "Clearing the search or the area\nmakes them easier to find." : "検索の言葉か範囲を外すと、\n見つかりやすくなります。",
                            )}
                        </section>
                    )}
                    <section id="map-panel-photos" {...(hasSpots ? { role: "tabpanel", "aria-labelledby": "map-tab-photos" } : {})} hidden={activeTab !== "photos"}>
                        <h2 className="sr-only">{en ? "Photos" : "写真"}</h2>
                        {photosFailed
                            ? <ErrorState locale={L} title={en ? "Couldn't load photos" : "写真を読み込めませんでした"}
                                          safe={en ? "The photos haven't been removed." : "写真が消えたわけではありません。"} onRetry={retry} />
                            : photosPending
                            ? <div role="status" data-testid="map-photos-loading"><span className="sr-only">{en ? "Loading photos" : "写真を読み込んでいます"}</span><MapRowBones n={3} /></div>
                            : listPhotos.length > 0
                            ? <MapPhotoList photos={listPhotos} locale={locale} />
                            : filtering && geo.length > 0
                            ? noMatch(
                                en ? "No photos match" : "条件に合う写真がありません",
                                en ? "Clearing the search, category or area\nmakes them easier to find." : "検索の言葉、カテゴリ、範囲を外すと、\n見つかりやすくなります。",
                            )
                            : noPhotosYet}
                    </section>
                </div>
            </div>

            <div ref={mapColRef} className={`max-lg:[--map-top:calc(var(--header-h)_+_28px)] lg:sticky lg:top-[calc(var(--header-h)_+_24px)] min-w-0 ${view === "map" ? "" : "hidden lg:block"}`}>
                {nothing ? (
                    // 場所が届く前は、出来上がりと同じ大きさの枠だけ（地図は、出す物が分かってから作る）
                    <div className={`photo-map-frame flex items-center justify-center bg-surface-2 text-text-2 -mx-4 sm:-mx-6 lg:mx-0 lg:rounded-2xl ${MAP_HEIGHT}`}
                         style={{ fontSize: "13px" }} aria-busy="true">{en ? "Loading the map" : "地図を読み込んでいます"}</div>
                ) : mapReady && (
                    <PhotoMap
                        photos={filtered}
                        locale={locale}
                        onSelect={onSelect}
                        selectedId={current?.id ?? null}
                        onSearchArea={onSearchArea}
                        areaActive={!!area}
                        areaLabel={areaLabel}
                        bottomAction={view === "map" && (
                            <button ref={switchRef} type="button" onClick={() => show("list")} data-testid="map-view-list"
                                    className={`${MAP_CAPSULE} lg:hidden px-[18px]`} style={SWITCH}>
                                <ListBulletIcon aria-hidden="true" className="w-[16px] h-[16px]" />
                                {en ? "View as list" : "リストで見る"}
                            </button>
                        )}
                        sheetOpen={!!sheet || !!spotSheet}
                        spots={pins ? pinSpots : NO_PINS}
                        onSelectSpot={onSelectSpot}
                        selectedSpotSlug={spotSheet?.slug ?? null}
                        onViewportChange={setViewport}
                        onLocated={onLocated}
                        onFailedChange={setMapFailed}
                        bleed
                        className={MAP_HEIGHT}
                    />
                )}
                <p className="hidden lg:block m-0 mt-3 text-text-3" style={NOTE} data-testid="map-approx-note-wide">{approxNote}</p>
            </div>

            {view === "list" && (
                <button ref={switchRef} type="button" onClick={() => show("map")} data-testid="map-view-map"
                        className={`${MAP_CAPSULE} lg:hidden px-[18px] fixed z-30 left-1/2 -translate-x-1/2 bottom-[calc(var(--bottom-bar-h,84px)_+_var(--mini-player-h,0px)_+_12px)]`} style={SWITCH}>
                    <MapIcon aria-hidden="true" className="w-[16px] h-[16px]" />
                    {en ? "View on map" : "地図で見る"}
                </button>
            )}
        </main>
    );
}
