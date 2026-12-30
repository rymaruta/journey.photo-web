"use client";

import React from "react";
import Link from "next/link";
import dynamic from "next/dynamic";
import { ChevronRightIcon, MapIcon, MapPinIcon } from "@heroicons/react/24/outline";
import { runPhotoZoom } from "@/lib/utils/photoZoom";
import type { Photo } from "@/lib/data/photos";
import type { SpotLink as GuideLink } from "@/lib/data/spotLink";
import { periodMonths, type SpotCoords, type SpotFacts } from "@/lib/utils/spot";
import { leadingAreas, placeListParts } from "@/lib/utils/placeParts";
import { photoOwnTitle } from "@/lib/utils/photoTitle";
import { ROUTES } from "../../lib/routes";
import { useViewerHistory } from "../../lib/hooks/useViewerHistory";
import { collectionIndexCopy, collectionIndexPath, collectionPath, slugify } from "../../lib/utils/collections";
import { formatMapHash, PHOTO_LINK_ZOOM } from "../../lib/utils/mapView";
import { photoAltText } from "../../lib/utils/photoAlt";
import { usePlaceTable } from "../../lib/hooks/usePlaceTable";
import { useLocale } from "../i18n/context";
import { BTN_LINE } from "./buttonStyles";
import { CHIP_HIT, CHIP_OFF, CHIP_ROW, CHIP_SIZE } from "./chipStyles";
import { COLLECTION_EYEBROW, COLLECTION_INDEX_EN } from "./collectionShape";
import { SPOT_NEARBY_SIZES, SPOT_PAIR_SIZES, spotStripSizes } from "./gridSizes";
import PhotoMiniGrid from "./PhotoMiniGrid";
import { PhotoZoomSource } from "./PhotoZoom";
import { CARD } from "./rowStyles";
import SaveSpotButton from "./SaveSpotButton";
import SectionHead from "./SectionHead";
import ShareMenu from "./ShareMenu";
import SpotLinkRow from "./SpotLinkRow";
import { breakable, Crumbs, HeadCount } from "./SpotList";
import SpotPhotoCarousel, { openInPlace } from "./SpotPhotoCarousel";
import { SPOT_H1, SPOT_MAIN } from "./spotListShape";
import Thumb from "./Thumb";
import { columnFrame } from "@/lib/utils/photoColumns";

/**
 * **ビューアは後ろへ回す**（レビューの指摘6）。
 *
 * 静的 import だと、**写真を1枚も開かない訪問者にも**`/location/*` の
 * 全ページでビューア一式（送り・スワイプ・いいね・保存・共有・
 * キーボード補助）の JS が配られる。開いたときに取りに行けばよい。
 *
 * `ssr: false` にするのは、ビューアが `window` と `document` を前提に
 * するため（静的書き出しの HTML には最初から出さない ＝ 開くまで
 * 存在しない、が正しい姿）。
 */
/**
 * 帯の絵を一度に読む枚数（格子の `GRID_INITIAL_VISIBLE`／`GRID_STEP` と同じ 60）。
 * `GalleryGrid` から読まないのは、試験が `GalleryGrid` ごと差し替えるため（数だけのために部品を読み込まない）
 */
const STRIP_INITIAL = 60;
const STRIP_STEP = 60;

const GalleryModal = dynamic(() => import("./GalleryModal"), { ssr: false });

type SpotLink = { label: string; count: number; path: string };
/** 周辺のスポット。`cover` はそのスポットの1枚（無ければ `null`） */
type NearbyLink = SpotLink & { km: number; approx: boolean; cover: Photo | null };

type Props = {
    slug: string;
    name: string;
    /** そのページの canonical（共有するURL）。**画面側で組み立てない** */
    canonicalUrl: string;
    /**
     * ふりがな（モック③）と概要（モック⑤）。**人が書いたぶんだけ**
     * （`content/spot-master.json`）。無ければ `null` で、**枠ごと出さない**。
     *
     * 🔴 **`heading` や `description` に混ぜない。** 混ぜると `<title>` と
     * `<meta name=description>` が動く＝検索結果の見え方が変わる
     * （`docs/spot-master.md` の4節）。ここは本文にだけ出す。
     */
    reading: string | null;
    summary: string | null;
    heading: string;
    description: string;
    photos: Photo[];
    nearbyPhotos: Photo[];
    facts: SpotFacts;
    coords: SpotCoords | null;
    broader: SpotLink[];
    narrower: SpotLink[];
    nearby: NearbyLink[];
    related: SpotLink[];
    /**
     * この撮影地の写真が**`spotId` で紐付いている**公式撮影地ガイド（重複なし・最大3件）。
     * 名前が似ているだけでは入らない（サーバーの `SpotPage` が `spotLinkForPhoto` で解く）
     */
    guides?: GuideLink[];
};

/** 頁の中の区画の間（スマホ 40、PC 64） */
const GAP = "mt-10 lg:mt-16";
const FOCUS = "focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent";
/** 右の列の札（PC だけ札の面。スマホは区画のまま） */
const SIDE_CARD = "lg:rounded-2xl lg:bg-surface lg:p-5 lg:ring-1 lg:ring-inset lg:ring-line";

/**
 * **撮影地の頁**（2026-12-26 の板 Collections_location）。
 *
 *     写真（端から端／左の列）→ パンくず → 眉、題、主の操作（行きたい場所に入れる）、地図と共有、概要
 *     この撮影地の写真（帯）→ この撮影地について（説明、数、カメラ、タグ、中にある撮影地）
 *     この撮影地にある観光スポット → 近くの撮影地 → ほかにこんな写真も → ほかの撮影地
 *
 * 守ること:
 *  - **クチコミと評価は置かない**（投稿する口も、荒れたものを裁く仕組みも持っていない）
 *  - **紹介文を作らない**。出すのは写真から数えた結果と、人が書いた概要（`summary`）だけ
 *  - **節を隠さない**（`hidden` やタブにしない）。検索に載っている頁なので、中身は最初の HTML に全部出す
 *  - 広い撮影地（`broader`）は渡された物だけ。国名を当てに行かない
 */
export default function SpotPageClient({
    slug, name, canonicalUrl, reading, summary, heading, description,
    photos, nearbyPhotos, facts, coords, broader, narrower, nearby, related, guides = [],
}: Props) {
    usePlaceTable();
    const { locale } = useLocale();
    const en = locale === "en";

    /**
     * その場で開いている写真の位置（押すとその場で拡大する）。
     *
     * **`GalleryModal` を使い回す。2つ目のビューアは作らない**（PM の指示）。
     * 送り・スワイプ・キーボード・フォーカスの閉じ込め・いいね・保存は
     * 全部あちらが持っている。
     *
     * **URL は変えない。** ホームの `?photo=` は「静的ページの無い新着写真を
     * 見せる」ための仕掛けで、こちらの写真は**全部 `/photo/<id>` を持っている**
     * ——深いリンクはその URL が既に担っているので、同じことを2通りで
     * できるようにしない。
     */
    /**
     * 撮影地マップ（`/map`）へ、**このスポットに寄せて**飛ぶためのハッシュ。
     *
     * 写真ページ（`PhotoPageClient`）が同じ形で作っているのと**同じ関数**
     * （`formatMapHash`）。座標が無ければ空文字が返るので、そのまま
     * 「寄せずに開く」側へ倒れる——**`formatMapHash` 自身が非有限を弾く**
     * （`clampView` が `null` を返す）ので、ここで数の検査を写さない。
     *
     * ズームは `PHOTO_LINK_ZOOM`（12）。**座標は約1km に丸めてある**ので、
     * これ以上寄せてもピンの位置に意味が無い、という既にある判断に乗る。
     */
    const mapHash = coords ? formatMapHash({ lat: coords.lat, lng: coords.lng, zoom: PHOTO_LINK_ZOOM }) : "";
    const mapHref = `${ROUTES.MAP}${mapHash}`;

    const [openIndex, setOpenIndex] = React.useState<number | null>(null);
    // 開く・閉じるは写真を開く動きで包む（`runPhotoZoom`・ホームの窓と同じ。2026-12-02）
    const openPhotoId = openIndex === null ? undefined : photos[openIndex]?.id;
    const openPhotoIdRef = React.useRef(openPhotoId);
    React.useEffect(() => { openPhotoIdRef.current = openPhotoId; }, [openPhotoId]);
    const closeViewer = React.useCallback(() => {
        const id = openPhotoIdRef.current;
        if (id) runPhotoZoom(id, "close", () => setOpenIndex(null));
        else setOpenIndex(null);
    }, []);
    /**
     * **端末の「戻る」でビューアを閉じる**（履歴を1件積む）。
     *
     * 積まないと、戻るで**ページごと離脱する**——`/location/*` は検索の
     * 着地点なので、そこで押すと**サイトの外**へ出る。その場で拡大する形に
     * した回（③）の取りこぼしで、2026-09-22 のレビューで発覚した。
     */
    useViewerHistory(openIndex !== null, closeViewer);
    const openById = React.useCallback((photoId: string) => {
        const i = photos.findIndex((p) => p.id === photoId);
        // **見つからなければ `false` を返す。** `GalleryGrid` はこの戻り値で
        // 「遷移を止めるか」を決めるので、開けないのに止めると**タップが
        // 無反応**になる（写真ページへ行く方が、何も起きないよりずっと良い）
        if (i < 0) return false;
        runPhotoZoom(photoId, "open", () => setOpenIndex(i));
        return true;
    }, [photos]);

    /**
     * **帯の絵は最初の 60 枚だけ読む**（`STRIP_INITIAL`・2026-10-31 束 2 の確かめ）。
     * リンク（`<a href="/photo/<id>">`）は全部の写真ぶん最初から出す——検索に載る頁の内部リンクを減らさない。
     * 絵の無い札が帯の右の端に近づいたら（帯の中で 800px 手前）、次の 60 枚の絵を読む。
     * 監視できない環境では全部読む（読まない方に倒すと、その環境では 61 枚目から絵が出ない）
     */
    const [stripShown, setStripShown] = React.useState(STRIP_INITIAL);
    const stripMoreRef = React.useRef<HTMLLIElement>(null);
    React.useEffect(() => {
        if (stripShown >= photos.length) return;
        if (typeof IntersectionObserver === "undefined") { setStripShown(photos.length); return; }
        const el = stripMoreRef.current;
        if (!el) return;
        const io = new IntersectionObserver((entries) => {
            if (entries.some((e) => e.isIntersecting)) setStripShown((v) => Math.min(v + STRIP_STEP, photos.length));
        }, { root: el.parentElement, rootMargin: "0px 800px" });
        io.observe(el);
        return () => io.disconnect();
    }, [stripShown, photos.length]);

    /**
     * 題の先頭の地域（「山口県 長門市」）を小さい行に分け、広い撮影地へのリンクにする。
     * **h1 の文は変えない**（間は元の空白のまま）。題に出てこない広い撮影地だけ、題の下にピンの行で出す
     */
    const { areas, rest } = heading.startsWith(name) ? leadingAreas(name) : { areas: [], rest: "" };
    const areaLinks = areas.map((a, i) => ({
        name: a,
        link: broader.find((b) => b.label === a || b.label === areas.slice(0, i + 1).join(" ")),
    }));
    const outside = broader.filter((b) => !areaLinks.some((a) => a.link === b));
    const strip = photos.length > 1;
    const side = guides.length > 0 || nearby.length > 0;
    const factItems = [
        { label: en ? "Photos" : "写真", value: `${facts.photoCount}${en ? "" : "枚"}` },
        ...(facts.photographerCount > 0 ? [{ label: en ? "Photographers" : "撮った人", value: `${facts.photographerCount}${en ? "" : "人"}` }] : []),
        // **撮影日を持つ写真だけから。** 投稿日は使わない（撮影時期として出すと嘘になる）
        ...[periodMonths(facts.period, locale)].filter((v): v is string => !!v).map((value) => ({ label: en ? "Taken" : "撮影時期", value })),
    ];

    return (
        <main className={SPOT_MAIN}>
            <div className="flex flex-col lg:grid lg:grid-cols-[minmax(0,1fr)_400px] lg:items-start lg:gap-x-10">
                <div className="lg:col-span-2 lg:mb-3">
                    <Crumbs items={[
                        { href: "/", name: "ホーム", nameEn: "Home" },
                        { href: collectionIndexPath("location"), name: collectionIndexCopy("location", 0).breadcrumb, nameEn: COLLECTION_INDEX_EN.location! },
                    ]} />
                </div>
                {photos.length > 0 && (
                    // スマホは写真がいちばん上（パンくずはその下）
                    <div className="order-first min-w-0 lg:order-none">
                        <SpotPhotoCarousel photos={photos} locale={locale} onOpen={openById} />
                    </div>
                )}

                <div className={`flex min-w-0 flex-col ${photos.length > 0 ? "" : "lg:col-span-2"}`}>
                    <p aria-hidden="true" className="m-0 mt-1 eyebrow text-accent lg:mt-0">{COLLECTION_EYEBROW.location[en ? "en" : "ja"]}</p>
                    <h1 className={`${SPOT_H1} mt-2 lg:mt-3 wrap-anywhere`}>
                        {areaLinks.length > 0
                            ? <>
                                <span className="block font-sans text-base font-normal text-text-2">
                                    {areaLinks.map((a, i) => (
                                        <React.Fragment key={i}>
                                            {i > 0 && " "}
                                            {a.link
                                                ? <Link href={a.link.path} prefetch={false} title={a.link.label}
                                                        className={`relative rounded text-accent underline-offset-4 hover:underline before:absolute before:-inset-x-1 before:-inset-y-[13px] before:content-[''] ${FOCUS}`}>{a.name}</Link>
                                                : a.name}
                                        </React.Fragment>
                                    ))}
                                </span>
                                {" "}
                                <span className="block">{breakable(rest)}{heading.slice(name.length)}</span>
                            </>
                            : heading}
                    </h1>
                    {/* ふりがな。**書かれていなければ行ごと出さない**（地名の読みは当てると外れる） */}
                    {reading && <p data-testid="spot-reading" className="m-0 mt-1 text-sm text-text-2">{reading}</p>}

                    {outside.length > 0 && (
                        <p className="m-0 mt-2 flex flex-wrap items-center gap-x-3 text-base text-text-2" data-testid="spot-place-line">
                            <MapPinIcon className="h-5 w-5 shrink-0" aria-hidden />
                            <span className="sr-only">{en ? "Part of" : "この撮影地を含む広い撮影地"}</span>
                            {outside.map((b) => (
                                <Link key={b.path} href={b.path} prefetch={false}
                                      className={`inline-flex min-h-11 items-center rounded text-accent underline-offset-4 hover:underline ${FOCUS}`}>{b.label}</Link>
                            ))}
                        </p>
                    )}

                    {/* **人が書いたものだけ**（`content/spot-master.json`）。書かれていなければ枠ごと出ない。
                        スマホは操作の下、PC は題のすぐ下 */}
                    {summary && <p data-testid="spot-summary" className="order-last m-0 mt-5 text-lg/7 text-white whitespace-pre-line lg:order-none lg:mt-4">{summary}</p>}

                    <div className="mt-5 lg:mt-6" data-testid="spot-actions">
                        <SaveSpotButton slug={slug} name={name} locale={locale} variant="primary" tone="white" />
                        <div className={`mt-2 grid gap-2 ${coords ? "grid-cols-2" : ""}`}>
                            {coords && (
                                <Link href={mapHref} prefetch={false}
                                      className={`${BTN_LINE} inline-flex items-center justify-center gap-2 whitespace-nowrap hover:bg-white/5 active:scale-[0.98] transition ${FOCUS} focus-visible:ring-offset-2 focus-visible:ring-offset-bg`}
                                      style={{ touchAction: "manipulation" }}>
                                    <MapIcon className="h-5 w-5 flex-shrink-0" aria-hidden />
                                    {en ? "View on map" : "地図で見る"}
                                </Link>
                            )}
                            <ShareMenu url={canonicalUrl} title={heading} text={description} contentType="spot" locale={locale} />
                        </div>
                        {/* 位置は約1km に丸めた値。**地名から引いた位置（`geoApprox`）は、そう断る** */}
                        <p className="m-0 mt-3 text-center text-xs text-text-3">
                            {!coords
                                ? (en ? "This place doesn't have a map position yet." : "この撮影地は、まだ地図に出せる位置がありません。")
                                : coords.approx
                                    ? (en ? "An approximate position, looked up from the place name." : "地名から引いた、おおよその位置です。")
                                    : (en ? "The map position is approximate (about 1 km)." : "地図の位置はおおよそです（約1km）。")}
                        </p>
                        {!coords && (
                            <p className="m-0 text-center">
                                <Link href={mapHref} prefetch={false} className={`inline-flex min-h-11 items-center gap-1 rounded text-sm text-accent hover:text-white ${FOCUS}`}>
                                    {en ? "Open the map" : "撮影地マップを開く"}
                                    <ChevronRightIcon className="h-4 w-4" aria-hidden />
                                </Link>
                            </p>
                        )}
                    </div>
                    <Facts items={factItems} className="mt-6 max-lg:hidden" testId="spot-facts-pc" />
                </div>
            </div>

            {/* **この撮影地の写真**。全部の写真へのリンクをここに持つ（検索に載る頁の内部リンク）。
                1枚の頁は、上の大きい写真がその1枚なので出さない。2枚なら切り抜かずに半分ずつ */}
            {strip && (
                <section aria-labelledby="spot-photos-heading" className={GAP}>
                    <SectionHead id="spot-photos-heading" className="mb-4" eyebrow={en ? "PHOTOS" : "写真"}
                                 title={<>{en ? "Photos here" : "この撮影地の写真"}<HeadCount>{photos.length}{en ? "" : "枚"}</HeadCount></>} />
                    <ul className={photos.length === 2
                        ? "m-0 grid grid-cols-2 items-start gap-3 p-0 lg:max-w-[680px]"
                        : "relative -mx-4 flex gap-3 overflow-x-auto no-scrollbar snap-x scroll-px-4 px-4 py-1 -my-1 sm:-mx-6 sm:px-6 sm:scroll-px-6 lg:mx-0 lg:gap-5 lg:px-0 lg:scroll-px-0"}
                        style={{ listStyle: "none" }} data-testid="spot-photo-strip">
                        {photos.map((p, i) => {
                            const title = photoOwnTitle(p, locale);
                            const by = p.displayName?.trim();
                            const pair = photos.length === 2;
                            const { frame, exact } = columnFrame(p);
                            const ratio = Number(frame.toFixed(4));
                            return (
                                // 3枚からは高さをそろえた帯（スマホ 148、PC 200）。幅は写真の形で、切らない
                                <li key={p.id} className={`m-0 min-w-0 p-0 ${pair ? "" : "w-[calc(148px*var(--f))] flex-shrink-0 snap-start lg:w-[calc(200px*var(--f))]"}`}
                                    style={pair ? undefined : { "--f": ratio } as React.CSSProperties}
                                    ref={i === stripShown ? stripMoreRef : undefined}>
                                    <Link href={ROUTES.PHOTO(p.id)} prefetch={false} data-photo-id={p.id}
                                          onClick={(e) => openInPlace(e, () => openById(p.id))}
                                          className={`block ${pair ? "rounded-xl" : "rounded-md"} ${FOCUS}`} style={{ touchAction: "manipulation" }}>
                                        <span className={`relative block overflow-hidden ${pair ? "rounded-xl" : "rounded-md"}`}
                                              style={{ aspectRatio: String(ratio), backgroundColor: p.dominantColor ?? "var(--color-surface)" }}>
                                            {i < stripShown
                                                ? <PhotoZoomSource photoId={p.id}>
                                                    <Thumb photo={p} alt={photoAltText(p, locale)} sizes={pair ? SPOT_PAIR_SIZES : spotStripSizes(ratio)}
                                                           cellAspect={exact ? frame : undefined} className={exact ? "" : "object-contain!"} />
                                                </PhotoZoomSource>
                                                // まだ絵を読まない札。リンクの名前だけ持たせる
                                                : <span className="sr-only">{photoAltText(p, locale)}</span>}
                                        </span>
                                        {title && <span className="mt-2 block truncate text-sm font-semibold text-white" aria-hidden="true">{title}</span>}
                                        {by && <span className={`block truncate text-xs text-text-3 ${title ? "" : "mt-2"}`}>{by}</span>}
                                    </Link>
                                </li>
                            );
                        })}
                    </ul>
                </section>
            )}

            <div className={`${GAP} ${side ? "lg:grid lg:grid-cols-[minmax(0,1fr)_400px] lg:items-start lg:gap-x-10" : ""}`}>
                <section aria-labelledby="spot-about-heading" className="min-w-0">
                    <SectionHead id="spot-about-heading" className="mb-4" eyebrow={en ? "ABOUT" : "撮影地の情報"} title={en ? "About this place" : "この撮影地について"} />
                    {/* 頁ごとの説明（meta description と同じ文）。1回だけ出す */}
                    <p className="m-0 text-base/[26px] text-[#e6e6e6]">{description}</p>
                    <Facts items={factItems} className="mt-4 lg:hidden" testId="spot-facts" />
                    {facts.cameras.length > 0 && (
                        <Chips heading={en ? "Cameras used here" : "ここで使われたカメラ"} className="mt-6 lg:mt-8"
                               // **`collectionPath` は正規化しない。** 生の機種名を渡すと、実体の無い URL（404）になる
                               items={facts.cameras.map((c) => ({ label: c.name, count: c.count, path: collectionPath("camera", slugify(c.name, "camera")) }))} />
                    )}
                    {facts.tags.length > 0 && (
                        <Chips heading={en ? "Tags on these photos" : "この撮影地の写真に付いたタグ"}
                               items={facts.tags.map((t) => ({ label: `#${t.label}`, count: t.count, path: collectionPath("tag", t.slug) }))} />
                    )}
                    {narrower.length > 0 && (
                        <Chips heading={en ? "Places within" : "中にある撮影地"} items={narrower.map((x) => placeChip(x, name))} />
                    )}
                </section>

                {side && (
                    <div className="flex min-w-0 flex-col lg:gap-5">
                        {/* 写真が `spotId` で結び付いた観光スポットだけ（名前が似ているだけでは入らない） */}
                        {guides.length > 0 && (
                            <section aria-labelledby="spot-guides-heading" className={`${GAP} lg:mt-0! ${SIDE_CARD}`}>
                                <SectionHead id="spot-guides-heading" className="mb-2" eyebrow={en ? "GO" : "行く"} title={en ? "Photo spots here" : "この撮影地にある観光スポット"} />
                                <ul className="m-0 p-0" style={{ listStyle: "none" }}>
                                    {guides.map((g) => <SpotLinkRow key={g.slug} spot={g} locale={locale} />)}
                                </ul>
                            </section>
                        )}
                        {/* 距離の近い順。スマホは横に流す札、PC は行 */}
                        {nearby.length > 0 && (
                            <section aria-labelledby="spot-nearby-heading" className={`${GAP} lg:mt-0! ${SIDE_CARD}`}>
                                <SectionHead id="spot-nearby-heading" className="mb-4 lg:mb-2" eyebrow={en ? "NEARBY" : "近く"} title={en ? "Nearby places" : "近くの撮影地"} />
                                <ul className="relative -mx-4 flex gap-3 overflow-x-auto no-scrollbar snap-x scroll-px-4 px-4 py-1 -my-1 sm:-mx-6 sm:px-6 sm:scroll-px-6 lg:m-0 lg:block lg:overflow-visible lg:p-0"
                                    style={{ listStyle: "none" }} data-testid="spot-nearby">
                                    {nearby.map((x) => <NearbyItem key={x.path} place={x} locale={locale} />)}
                                </ul>
                            </section>
                        )}
                    </div>
                )}
            </div>

            {/* 写真が少ない頁にだけ（`SpotPage` が選ぶ） */}
            {nearbyPhotos.length > 0 && (
                <section aria-labelledby="spot-more-photos" className={GAP}>
                    <SectionHead id="spot-more-photos" className="mb-4" eyebrow={en ? "MORE PHOTOS" : "みんなの写真"} title={en ? "You might also like" : "ほかにこんな写真も"} />
                    <PhotoMiniGrid photos={nearbyPhotos} locale={locale} />
                </section>
            )}

            {/* ほかの撮影地の頁への相互リンク */}
            {related.length > 0 && (
                <section aria-labelledby="spot-related-heading" className={GAP}>
                    <SectionHead id="spot-related-heading" className="mb-4" eyebrow={en ? "ELSEWHERE" : "ほかの場所"} title={en ? "More places" : "ほかの撮影地"} />
                    <ChipList items={related.map((x) => placeChip(x))} />
                </section>
            )}

            {/* **その場で拡大**（`GalleryModal` を使い回す）。端では折り返す */}
            {openIndex !== null && photos[openIndex] && (
                <GalleryModal
                    photos={photos}
                    currentIndex={openIndex}
                    onClose={closeViewer}
                    onNext={() => setOpenIndex((i) => (i === null ? null : (i + 1) % photos.length))}
                    onPrev={() => setOpenIndex((i) => (i === null ? null : (i - 1 + photos.length) % photos.length))}
                    locale={locale}
                />
            )}
        </main>
    );
}

/** 数の札。**値のある物だけ**を1枚の中に線で区切って並べる */
function Facts({ items, className, testId }: { items: Array<{ label: string; value: string }>; className: string; testId: string }) {
    const cols = items.length > 2 ? "grid-cols-[1fr_1fr_2.1fr]" : items.length === 2 ? "grid-cols-2" : "";
    return (
        <dl className={`m-0 grid ${cols} ${CARD} divide-x divide-line ${className}`} data-testid={testId}>
            {items.map((x) => (
                <div key={x.label} className="min-w-0 px-4 py-3.5">
                    <dt className="text-xs text-text-3">{x.label}</dt>
                    {/* 年をまたぐ時期は「〜」の後ろで折る */}
                    <dd className="m-0 mt-0.5 text-lg font-semibold text-white tabular-nums">{x.value.split("〜").map((t, i, all) => <span key={t} className="inline-block">{t}{i < all.length - 1 && "〜"}</span>)}</dd>
                </div>
            ))}
        </dl>
    );
}

/** 近くの撮影地の1つ。スマホは幅 200 の札（写真 3:2 の下に名前と距離）、PC は 56 の写真の行 */
function NearbyItem({ place, locale }: { place: NearbyLink; locale: "ja" | "en" }) {
    const en = locale === "en";
    const { title, context } = placeListParts(place.label);
    // **距離の粒度を偽らない。** 元の座標が約1km に丸めてあるので小数第1位まで。推定の位置には「約」を付ける
    const km = `${place.approx ? (en ? "~" : "約") : ""}${place.km < 10 ? place.km.toFixed(1) : Math.round(place.km)}km`;
    return (
        <li className="m-0 w-[200px] flex-shrink-0 snap-start p-0 lg:w-auto lg:border-t lg:border-line">
            <Link href={place.path} prefetch={false} title={place.label}
                  className={`flex h-full flex-col rounded-xl text-white hover:text-white/80 transition-colors lg:min-h-[72px] lg:flex-row lg:items-center lg:gap-3 lg:rounded lg:py-2 ${FOCUS}`}
                  style={{ touchAction: "manipulation" }}>
                {/* 絵が無ければ枠ごと出さない（持っていない絵の代わりを見せない） */}
                {place.cover && (
                    <span className="relative mb-2.5 block aspect-[3/2] w-full flex-shrink-0 overflow-hidden rounded-xl bg-surface-4 lg:mb-0 lg:aspect-square lg:w-14 lg:rounded-lg">
                        <Thumb photo={place.cover} alt={photoAltText(place.cover, locale)} sizes={SPOT_NEARBY_SIZES} />
                    </span>
                )}
                <span className="min-w-0 lg:flex-1">
                    <span className="block font-serif text-lg font-bold wrap-anywhere [word-break:auto-phrase]">{breakable(title)}</span>
                    {context && <span className="mt-0.5 block text-xs text-text-3 max-lg:hidden">{context}</span>}
                </span>
                <span className="flex-shrink-0 text-sm text-text-2 tabular-nums">
                    {km}<span className="ml-3">{en ? `${place.count} photo${place.count === 1 ? "" : "s"}` : `${place.count}枚`}</span>
                </span>
                <ChevronRightIcon className="h-4 w-4 flex-shrink-0 text-text-3 max-lg:hidden" aria-hidden />
            </Link>
        </li>
    );
}

type Chip = { label: string; sub?: string; count: number; path: string; full?: string };

/** 撮影地のチップ。名前と地域に分ける（住所のように長い名前でも1行に収まる）。`within` は今の頁の名前（繰り返さない） */
function placeChip(x: SpotLink, within = ""): Chip {
    const { title, context } = placeListParts(x.label);
    const here = within.split(/[\s　]+/);
    return { label: title, sub: context.split(" ").filter((t) => !here.includes(t)).join(" "), count: x.count, path: x.path, full: x.label };
}

function ChipList({ items }: { items: Chip[] }) {
    return (
        <ul className={CHIP_ROW} style={{ listStyle: "none" }}>
            {items.map((i) => (
                <li key={i.path} className="m-0 max-w-full p-0">
                    <Link href={i.path} prefetch={false} title={i.full}
                          className={`${CHIP_HIT} inline-flex max-w-full flex-wrap items-center gap-x-1.5 rounded-full transition-colors ${CHIP_OFF}`}
                          style={{ ...CHIP_SIZE, touchAction: "manipulation" }}>
                        <span className="min-w-0 wrap-anywhere">{i.label}</span>
                        {i.sub && <span className="text-xs text-text-3">{i.sub}</span>}
                        <span className="text-xs text-white/60 tabular-nums">{i.count}</span>
                    </Link>
                </li>
            ))}
        </ul>
    );
}

/** 区画の中の小見出し（明朝 17）とチップ */
function Chips({ heading, items, className = "mt-6" }: { heading: string; items: Chip[]; className?: string }) {
    return (
        <section className={className}>
            <h3 className="m-0 mb-3 font-serif text-lg font-bold text-white">{heading}</h3>
            <ChipList items={items} />
        </section>
    );
}
