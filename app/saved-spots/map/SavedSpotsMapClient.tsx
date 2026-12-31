"use client";

import React from "react";
import Link from "next/link";
import { ChevronLeftIcon, MapIcon } from "@heroicons/react/24/outline";
import WantFlagIcon from "../../components/WantFlagIcon";
import { useAuth } from "../../auth/context";
import { useLocale } from "../../i18n/context";
import { usePhotos } from "../../../lib/hooks/usePhotos";
import { useSpotPins } from "../../../lib/hooks/useSpotPins";
import { useSavedSpots } from "../../../lib/hooks/useSavedSpots";
import { useIsWide } from "../../../lib/hooks/useIsWide";
import { ROUTES } from "../../../lib/routes";
import { signInAskActions } from "../../../lib/auth/signupBenefits";
import { parseSavedKey, dedupeSavedKeys } from "../../../lib/utils/savedSpotKey";
import { collectionPath, photosInCollection, slugify } from "../../../lib/utils/collections";
import { publicImageUrl } from "../../../lib/utils/seo";
import { distanceLabel, haversineKm } from "../../../lib/utils/journey";
import { spotRowThumbPath } from "../../../lib/utils/spotThumbPath";
import { useSavedSpotCards, type SavedPlaceCard } from "../../components/home/SavedSpotsShelf";
import SheetFrame, { SheetTitle } from "../../components/SheetFrame";
import PlaceName from "../../components/PlaceName";
import type { SpotPin } from "../../../lib/data/spotLink";
import PhotoMap, { photosWithCoords, type MapSelection } from "../../components/PhotoMap";
import { BTN_LINE } from "../../components/buttonStyles";
import { PAGE_BOX } from "../../components/spotListShape";
import { EmptyState, ErrorState, LoadingState } from "../../components/StateViews";
import MapPhotoSheet from "../../map/MapPhotoSheet";
import MapSpotSheet from "../../map/MapSpotSheet";
import MapSpotList from "../../map/MapSpotList";
import MapPhotoList from "../../map/MapPhotoList";
import SavedPinCard, { UnplacedButton, type SavedPick } from "./SavedPinCard";
import { MAP_HEIGHT, MapListTabs, useMapTop, type ListTab } from "../../map/mapParts";

const NO_PINS: readonly SpotPin[] = [];
const NO_KEYS: string[] = [];

/** 地図に置けない場所の名前。頁のある所は開ける */
function UnplacedList({ cards, en }: { cards: readonly SavedPlaceCard[]; en: boolean }) {
    return (
        <>
            <p className="m-0 mt-2 text-text-2" style={{ fontSize: "13px", lineHeight: "18px" }}>
                {en ? "These don't have a known location, so they aren't on the map." : "場所が分からないため、地図には出していません。"}
            </p>
            <ul className="list-none m-0 mt-2 p-0" data-testid="saved-map-unplaced-list">
                {cards.map((c) => {
                    const name = <span className="font-serif font-bold wrap-anywhere" style={{ fontSize: "17px", lineHeight: "24px" }}><PlaceName name={c.name} /></span>;
                    return (
                        <li key={c.key} className="border-b border-line">
                            {c.href
                                ? <Link href={c.href} prefetch={false} className="flex items-center min-h-[56px] py-2 text-white hover:text-white/80 rounded focus:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent">{name}</Link>
                                : <span className="flex items-center min-h-[56px] py-2 text-text-2">{name}</span>}
                        </li>
                    );
                })}
            </ul>
        </>
    );
}

/**
 * 行きたい場所を地図で見る（iOS `SavedSpotsMapView`・マイページの「地図で見る」の行き先）。
 *
 * 2026-11-04 判断（札 #478）: 地図の部品は `/map` のもの（`PhotoMap`・各シート）をそのまま使い、
 * **立てるのは保存したものだけ**にする——公式の撮影スポット（座標を持つもの）と、
 * 保存した撮影地の写真（位置情報のあるもの）。サーバーの口は増やさない（一覧は `useSavedSpots` が引く）。
 * 1024px 以上は左に一覧、右に地図、スマホは1段の頭のすぐ下から画面の下まで地図と、
 * いつも出ている下の札（`SavedPinCard`・一覧は「一覧に戻る」の先）。位置の分からない場所は、数と名前を別に出す。
 * 本人だけが見られる頁なので noindex（親の `layout.tsx`）。
 */
export default function SavedSpotsMapClient() {
    const { locale } = useLocale();
    const en = locale === "en";
    const L = en ? "en" : "ja";
    const { isAuthenticated, loading: authLoading } = useAuth();
    const { photos, loaded } = usePhotos();
    const { slugs, pending, failed: slugsFailed, retry: retrySlugs } = useSavedSpots(isAuthenticated, authLoading);
    const { pins: allPins, failed: pinsFailed, retry: retryPins } = useSpotPins(isAuthenticated);
    const spots = allPins ?? NO_PINS;

    const { spotSlugs, locationSlugs } = React.useMemo(() => {
        const spotSet = new Set<string>();
        const locSet: string[] = [];
        for (const key of dedupeSavedKeys(slugs)) {
            const parsed = parseSavedKey(key);
            if (parsed.kind === "spot") spotSet.add(parsed.slug);
            else locSet.push(parsed.slug);
        }
        return { spotSlugs: spotSet, locationSlugs: locSet };
    }, [slugs]);

    // 観光スポットを入れていない人は、印のファイルが読めなくても困らない
    const needsPins = spotSlugs.size > 0;
    const failed = slugsFailed || (needsPins && pinsFailed);
    const retry = () => { if (slugsFailed) retrySlugs(); if (pinsFailed) retryPins(); };

    // 並びは「行きたい場所」の一覧と同じ（入れた順・新しい順）
    const pins = React.useMemo(() => {
        const bySlug = new Map(spots.filter((s) => spotSlugs.has(s.slug)).map((s) => [s.slug, s]));
        return [...spotSlugs].map((slug) => bySlug.get(slug)).filter((s): s is SpotPin => !!s);
    }, [spots, spotSlugs]);
    const geo = React.useMemo(() => {
        if (locationSlugs.length === 0) return [];
        const byId = new Map<string, (typeof photos)[number]>();
        for (const slug of locationSlugs) {
            for (const p of photosInCollection(photos, "location", slug)) byId.set(p.id, p);
        }
        return photosWithCoords([...byId.values()]);
    }, [photos, locationSlugs]);

    /** 入れてあるのに地図に出せない場所（位置が無い、頁が今は無い）。写真か印が届くまでは数えない */
    const settled = (locationSlugs.length === 0 || loaded) && (!needsPins || !!allPins);
    const unplacedKeys = React.useMemo(() => {
        if (!settled) return NO_KEYS;
        const placed = new Set(pins.map((p) => p.slug));
        return dedupeSavedKeys(slugs).filter((key) => {
            const parsed = parseSavedKey(key);
            return parsed.kind === "spot" ? !placed.has(parsed.slug)
                : photosWithCoords(photosInCollection(photos, "location", parsed.slug)).length === 0;
        });
    }, [settled, slugs, pins, photos]);
    const unplaced = useSavedSpotCards(unplacedKeys, photos, L, Infinity);
    const [listOpen, setListOpen] = React.useState(false);
    /** 「現在地」を押した人にだけ、札で距離を言う。この画面の中だけで使い、どこにも控えない */
    const [here, setHere] = React.useState<{ lat: number; lng: number } | null>(null);
    const wide = useIsWide();
    /** 地図を作れなかった。押すピンが無いので札は出さず、「もう一度読み込む」を隠さない */
    const [mapFailed, setMapFailed] = React.useState(false);

    const [selection, setSelection] = React.useState<{ ids: string[]; index: number } | null>(null);
    const [spotSlug, setSpotSlug] = React.useState<string | null>(null);
    // スマホは同じピンをもう一度押すと札を戻す（PC の札は × で閉じる）
    const onSelect = React.useCallback((s: MapSelection | null) => {
        const ids = s?.photos.map((p) => p.id);
        setSelection((cur) => (!s || !ids || (!wide && cur?.ids.join() === ids.join()) ? null : { ids, index: s.index }));
        if (s) setSpotSlug(null);
    }, [wide]);
    const onSelectSpot = React.useCallback((slug: string) => {
        setSpotSlug((cur) => (!wide && cur === slug ? null : slug));
        setSelection(null);
    }, [wide]);
    const clear = React.useCallback(() => { setSpotSlug(null); setSelection(null); }, []);
    const sheetPhotos = React.useMemo(() => {
        if (!selection) return [];
        const byId = new Map(geo.map((p) => [p.id, p]));
        return selection.ids.map((id) => byId.get(id)).filter((p): p is NonNullable<typeof p> => !!p);
    }, [selection, geo]);
    const spotSheet = spotSlug ? pins.find((s) => s.slug === spotSlug) ?? null : null;

    const photo = selection ? sheetPhotos[Math.min(selection.index, sheetPhotos.length - 1)] ?? null : null;
    const pick = ((): SavedPick | null => {
        const away = (at: { lat: number; lng: number }) => (here ? distanceLabel(haversineKm(here, at), !en) : "");
        if (spotSheet) {
            return { key: spotSheet.slug, name: spotSheet.name, href: `${ROUTES.SPOTS}/${spotSheet.slug}`,
                     src: spotSheet.thumb ? spotRowThumbPath(spotSheet.slug) : undefined,
                     note: [away(spotSheet), spotSheet.region].filter(Boolean).join("　") };
        }
        if (!photo) return null;
        const place = (photo.location ?? "").trim();
        const n = sheetPhotos.length;
        return { key: photo.id, name: place || (en ? "No place name" : "場所の名前なし"),
                 // 1枚なら写真の頁、何枚かあれば撮影地の頁（この札は1つの行き先だけを持つ）
                 href: n > 1 && place ? collectionPath("location", slugify(place, "location")) : ROUTES.PHOTO(photo.id),
                 src: publicImageUrl(photo.thumbSm || photo.thumbSrc || photo.src),
                 note: [away(photo.coords), en ? `${n} photo${n === 1 ? "" : "s"}` : `写真${n}枚`].filter(Boolean).join("　") };
    })();

    const total = pins.length + geo.length;
    const hasSpots = pins.length > 0;
    const hasPhotos = geo.length > 0;
    const [tab, setTab] = React.useState<ListTab>("spots");
    // 片方しか無いときはタブを置かず、ある方の一覧だけを出す
    const activeTab: ListTab = hasSpots && hasPhotos ? tab : hasSpots ? "spots" : "photos";
    const { headRef, mapColRef } = useMapTop(String(total > 0));

    const head = (
        <div ref={headRef} className="max-lg:flex max-lg:items-center max-lg:justify-between max-lg:gap-3">
            <div className="flex flex-none items-center h-[48px] lg:h-[64px]">
                <Link href={ROUTES.SAVED_SPOTS} prefetch={false}
                      className="inline-flex items-center gap-1 lg:gap-1.5 -ml-1 min-h-[44px] pr-2 rounded text-white no-underline hover:text-white/80 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent"
                      style={{ fontSize: "15px", lineHeight: "20px", touchAction: "manipulation" }}>
                    <ChevronLeftIcon aria-hidden="true" className="shrink-0 w-[16px] h-[16px]" />
                    {en ? "Back to the list" : "一覧に戻る"}
                </Link>
            </div>
            <p aria-hidden="true" className="hidden lg:block m-0 eyebrow text-accent">{en ? "Want to go" : "行きたい場所"}</p>
            <h1 id="site-title" className="m-0 flex-1 max-lg:text-right lg:mt-2 font-serif font-bold text-white text-[17px] leading-[24px] lg:text-[26px] lg:leading-[32px]">
                {en ? "Want to go" : "行きたい場所"}<span className="max-lg:sr-only">{en ? ", on the map" : "を地図で"}</span>
            </h1>
            <p className="hidden lg:block m-0 mt-2 text-text-2 [word-break:auto-phrase]" style={{ fontSize: "13px", lineHeight: "18px" }}>
                {en ? "The photo spots and places you added, on one map." : "入れた観光スポットと撮影地を、ひとつの地図で。"}
            </p>
        </div>
    );

    const waiting = authLoading || pending || (isAuthenticated && needsPins && !allPins && !pinsFailed) || (slugs.length > 0 && !loaded && pins.length === 0);
    if (!waiting && isAuthenticated && !failed && total > 0) {
        const counts = [
            hasSpots && (en ? `${pins.length} photo spot${pins.length === 1 ? "" : "s"}` : `観光スポット ${pins.length}か所`),
            hasPhotos && (en ? `${geo.length} photo${geo.length === 1 ? "" : "s"}` : `写真 ${geo.length}枚`),
        ].filter(Boolean).join(en ? " and " : "と");
        return (
            <main className={`${PAGE_BOX} lg:pb-5 lg:grid lg:grid-cols-[360px_minmax(0,1fr)] lg:gap-x-6 lg:items-start`}>
                <div className="min-w-0">
                    {head}
                    {wide && spotSheet && <MapSpotSheet spot={spotSheet} onClose={() => setSpotSlug(null)} locale={L} />}
                    {wide && selection && sheetPhotos.length > 0 && (
                        <MapPhotoSheet
                            photos={sheetPhotos}
                            index={selection.index}
                            onIndexChange={(index) => setSelection((s) => (s ? { ...s, index } : s))}
                            onClose={() => setSelection(null)}
                            locale={L}
                        />
                    )}
                    <div className="hidden lg:block mt-4">
                        {unplaced.length > 0 && <UnplacedButton n={unplaced.length} onClick={() => setListOpen(true)} en={en} />}
                        {hasSpots && hasPhotos && (
                            <MapListTabs active={activeTab} onChange={setTab} label={en ? "Which list" : "一覧の種類"} tabs={[
                                { key: "spots", label: en ? "Photo spots" : "観光スポット", count: pins.length },
                                { key: "photos", label: en ? "Photos" : "写真", count: geo.length },
                            ]} />
                        )}
                        {hasSpots && (
                            <section id="map-panel-spots" {...(hasPhotos ? { role: "tabpanel", "aria-labelledby": "map-tab-spots" } : {})} hidden={activeTab !== "spots"}>
                                <h2 className="sr-only">{en ? "Photo spots" : "観光スポット"}</h2>
                                <MapSpotList spots={pins} pageKey={pins} locale={L} />
                            </section>
                        )}
                        {hasPhotos && (
                            <section id="map-panel-photos" {...(hasSpots ? { role: "tabpanel", "aria-labelledby": "map-tab-photos" } : {})} hidden={activeTab !== "photos"}>
                                <h2 className="sr-only">{en ? "Photos" : "写真"}</h2>
                                <MapPhotoList photos={geo} locale={L} />
                            </section>
                        )}
                    </div>
                </div>
                {/* 数の行は PC だけ見せる（スマホは地図を広く。読み上げには残す） */}
                <div ref={mapColRef} className="min-w-0 max-lg:relative max-lg:[--map-top:calc(var(--header-h)_+_48px)] lg:mt-6 flex flex-col lg:sticky lg:top-[calc(var(--header-h)_+_24px)]">
                    <p className="m-0 max-lg:sr-only lg:order-2 lg:mt-3 text-text-3 tabular-nums [word-break:auto-phrase]" style={{ fontSize: "12px", lineHeight: "16px" }} data-testid="saved-map-count">
                        {en ? `${counts} on the map` : `${counts}を地図に出しています`}
                    </p>
                    <PhotoMap
                        photos={geo}
                        locale={L}
                        onSelect={onSelect}
                        selectedId={photo?.id ?? null}
                        // スマホの札は低く、いつも出ているので、操作のボタンは動かさない
                        keepControls
                        onFailedChange={setMapFailed}
                        failedExtra={!wide && unplaced.length > 0 && <UnplacedButton n={unplaced.length} onClick={() => setListOpen(true)} en={en} />}
                        onLocated={setHere}
                        sheetOpen={!!photo || !!spotSheet}
                        spots={pins}
                        onSelectSpot={onSelectSpot}
                        selectedSpotSlug={spotSheet?.slug ?? null}
                        initialFit="pins"
                        bleed
                        className={MAP_HEIGHT}
                    />
                    {!mapFailed && <SavedPinCard pick={pick} unplaced={unplaced.length} onShowUnplaced={() => setListOpen(true)} onClear={clear} en={en} />}
                </div>
                {listOpen && (
                    <SheetFrame labelledBy="saved-unplaced-title" onClose={() => setListOpen(false)} testId="saved-map-unplaced-sheet">
                        <SheetTitle id="saved-unplaced-title">{en ? "Not on the map" : "地図に置けない場所"}</SheetTitle>
                        <UnplacedList cards={unplaced} en={en} />
                        <button type="button" onClick={() => setListOpen(false)} className={`mt-4 w-full ${BTN_LINE} text-white hover:bg-white/10 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent`}
                                style={{ touchAction: "manipulation" }}>{en ? "Close" : "閉じる"}</button>
                    </SheetFrame>
                )}
            </main>
        );
    }

    let body: React.ReactNode;
    if (!authLoading && !isAuthenticated) {
        body = <EmptyState
            icon={WantFlagIcon}
            title={en ? "Sign up to see them on a map" : "新規登録すると地図で見られます"}
            message={en
                ? "The photo spots and places you add to Want to go\nappear on one map.\nPlaces kept on this device are in the list."
                : "行きたい場所に入れた観光スポットと撮影地が、\nひとつの地図に並びます。\nこの端末に残した場所は、一覧で見られます。"}
            // 新規登録も並べる（札 journey.photo-ios#630、2026-11-15 判断で新規登録が主）
            {...signInAskActions(locale, ROUTES.SAVED_SPOTS)} />;
    } else if (waiting) {
        body = <LoadingState kind="places" locale={L} />;
    } else if (failed) {
        body = <ErrorState title={en ? "Couldn't load your saved spots" : "行きたい場所を読み込めませんでした"}
                           safe={en ? "The places you saved are still there." : "入れた場所は、そのまま残っています。"}
                           onRetry={retry} locale={L} />;
    } else if (slugs.length === 0) {
        body = <EmptyState
            icon={WantFlagIcon}
            title={en ? "No places yet" : "まだ行きたい場所がありません"}
            message={en ? "Tap “Want to go” on a spot's page to see it on this map." : "観光スポットのページで「行きたい」を押すと、\nこの地図に並びます。"}
            action={{ label: en ? "Find photo spots" : "観光スポットを探す", href: ROUTES.MAP }} />;
    } else {
        body = <><EmptyState
            icon={MapIcon}
            title={en ? "Nothing to show on the map" : "地図に出せる場所がありません"}
            message={en ? "Spots without a location can't be placed on the map.\nYou can always see them in the list." : "位置が分からない場所は、地図に出せません。\n一覧からは、いつでも見られます。"}
            action={{ label: en ? "Back to the list" : "一覧に戻る", href: ROUTES.SAVED_SPOTS }} />
            {unplaced.length > 0 && (
                <section aria-labelledby="saved-unplaced-title" className="mx-auto max-w-[560px]">
                    <h2 id="saved-unplaced-title" className="m-0 text-lg font-semibold text-white">{en ? "Not on the map" : "地図に置けない場所"}</h2>
                    <UnplacedList cards={unplaced} en={en} />
                </section>
            )}</>;
    }

    return (
        <main className={`${PAGE_BOX} min-h-screen pb-10`}>
            {head}
            {body}
        </main>
    );
}
