"use client";

import React, { useSyncExternalStore } from "react";
import Link from "next/link";
import { HeartIcon } from "@heroicons/react/24/outline";
import type { Photo, Locale } from "@/lib/data/photos";
import { photoHref } from "@/lib/utils/photoKind";
import { photoAltText } from "@/lib/utils/photoAlt";
import { usePlaceTable } from "@/lib/hooks/usePlaceTable";
import { relativeTime } from "@/lib/utils/relativeTime";
import { editorialRows, photoFrameAspect, shortPlace } from "@/lib/utils/editorialLayout";
import { columnFrame } from "@/lib/utils/photoColumns";
import { pairFrames, rowSizes } from "@/lib/utils/photoRows";
import Thumb from "./Thumb";
import { PhotoZoomSource } from "./PhotoZoom";
import { COLUMN_BOXES, COLUMN_HERO_SIZES, MOSAIC_HERO_SIZES, MOSAIC_PAIR_BOXES, MOSAIC_TALL_HERO_SIZES, MOSAIC_WIDE_PAIR_BOXES } from "./gridSizes";

/**
 * **ホームの写真のひと回り**（大きく1枚＋小さく4枚・2026-12-26 の板 Home）。
 *
 * - どの写真も切り抜かず全体。小さい4枚は2枚ずつの段で、高さをそろえて幅を写真の形で分ける（2026-12-28 owner）。**写真の上には何も重ねず**、撮影地、撮った人と日付、
 *   いいねの数、「はじめての投稿」、枚数は写真の下に出す（以前は暗い幕と丸で写真に重ねていた）
 * - スマホは大きい1枚の下に2段。PC は `layout="page"` なら左に大きい1枚、右に2段、`column`（640 の列）はスマホと同じ組み
 * - 押すと写真の頁。いいねは数を見せるだけ（写真ごとの状態をサーバーへ引くと、一覧を開くだけで N 往復になる）
 */
type Layout = "page" | "column";
type Props = {
    photos: Photo[];
    locale: Locale;
    layout?: Layout;
    /** 最初に読む枚数（`loading="eager"`）。`fetchPriority="high"` と先読みは先頭の1枚だけ */
    priorityCount?: number;
    /** **はじめての投稿**の写真の id（`firstPostPhotoIds`）。時刻で決まるので、印は載ったあとにだけ出す（静的 HTML に焼かない） */
    firstPostIds?: ReadonlySet<string>;
};

/** PC の左 662・右 442（間 16） */
export const MOSAIC_PAGE_GRID = "lg:grid-cols-[minmax(0,662fr)_minmax(0,442fr)] lg:grid-rows-[auto_1fr] lg:gap-x-4";
/** 先頭が縦長なら幅を入れ替える（左が下へ長く伸びて、右の下が空かないように） */
const MOSAIC_TALL_GRID = "lg:grid-cols-[minmax(0,442fr)_minmax(0,662fr)] lg:grid-rows-[auto_1fr] lg:gap-x-4";
/** 大きい1枚の枠。スマホの縦長（3:4）までは写真の形のまま、それより細長い写真だけ枠の中に収める */
const bigFrame = (photo: Photo) => photoFrameAspect(photo, 0.75);

type Cell = { style: React.CSSProperties; className: string; large: boolean; frame: number; exact: boolean; sizes: string };

/**
 * 1枚ごとの置き場所。**2枚の段は、同じ升に左と右から入れる**——写真1枚ごとに `<li>` のまま、幅を写真の形で分けられる。
 * `--r` はスマホの何段目か、`--p` は PC の何段目か（ひと回りで2段。大きい1枚は左で2段ぶん、2枚の段は右）
 */
function placeMosaic(photos: readonly Photo[], page: boolean, tall: boolean): Cell[] {
    const boxes = !page ? COLUMN_BOXES : tall ? MOSAIC_WIDE_PAIR_BOXES : MOSAIC_PAIR_BOXES;
    const heroSizes = !page ? COLUMN_HERO_SIZES : tall ? MOSAIC_TALL_HERO_SIZES : MOSAIC_HERO_SIZES;
    const base = "row-start-(--r) col-start-1";
    const pc = "lg:row-start-(--p)";
    return editorialRows(photos).flatMap((row, r): Cell[] => {
        const ring = Math.floor(r / 3) * 2 + 1;
        const first = r % 3 === 0;
        const p = first ? ring : ring + (r % 3) - 1;
        const vars = { "--r": r + 1, ...(page ? { "--p": p, ...(first ? { "--e": p + 2 } : {}) } : {}) };
        if (row.kind === "hero") {
            const { frame, exact } = bigFrame(row.item);
            // 端数の1枚は、PC でも右の列いっぱい
            const sizes = first ? heroSizes : rowSizes({ sp: { share: 1, px: 0 } }, boxes);
            return [{ style: vars as React.CSSProperties, large: true, frame, exact, sizes,
                      className: `${base} ${page ? `${pc} ${first ? "lg:row-end-(--e)" : "lg:col-start-2"}` : ""}` }];
        }
        const own = row.items.map((x) => columnFrame(x));
        const frames = pairFrames(own[0].frame, own[1].frame);
        const sum = frames[0] + frames[1];
        return frames.map((frame, i): Cell => {
            const share = Math.floor((frame / sum) * 10000) / 10000;
            const spot = { share, px: Math.ceil(share * 1200) / 100 };   // 間 12
            return {
                style: { ...vars, "--w": `calc(${Number((share * 100).toFixed(2))}% - ${spot.px}px)` } as React.CSSProperties,
                className: `${base} w-(--w) ${i === 1 ? "justify-self-end" : ""} ${page ? `${pc} lg:col-start-2` : ""}`,
                large: false, frame, exact: own[i].exact && frame === own[i].frame, sizes: rowSizes({ sp: spot }, boxes),
            };
        });
    });
}

export default function HomeMosaic({ photos, locale, layout = "page", priorityCount = 3, firstPostIds }: Props) {
    // **何番目か**で段を決める（id で引かない——同じ写真が2回入ったときに穴が空く）
    const page = layout === "page";
    const tall = photos.length > 1 && bigFrame(photos[0]).frame < 1;
    const cells = React.useMemo(() => placeMosaic(photos, page, tall), [photos, page, tall]);
    return (
        // **写真1枚ごとに `<li>`**。段ごとに作ると、一覧が1枚ずれただけで全部の写真が作り直される（読み込み途中の画像が一度消える）
        <ol className={`grid grid-cols-1 gap-y-5 m-0 p-0 ${page ? `lg:gap-y-4 ${tall ? MOSAIC_TALL_GRID : MOSAIC_PAGE_GRID}` : ""}`} style={{ listStyle: "none" }}>
            {photos.map((p, i) => (
                <li key={p.id} className={`m-0 p-0 min-w-0 ${cells[i].className}`} style={cells[i].style}>
                    <HomeTile photo={p} locale={locale} large={cells[i].large} frame={cells[i]} layout={layout}
                              priority={i < priorityCount} lcp={i === 0 && priorityCount > 0} firstPost={!!firstPostIds?.has(String(p.id))} />
                </li>
            ))}
        </ol>
    );
}

/** **サーバーでは描かない値**（「3日前」）のための札。静的書き出しに焼くと、翌日以降に水和が食い違う */
const subscribeNoop = () => () => {};
function useAfterHydration(): boolean {
    return useSyncExternalStore(subscribeNoop, () => true, () => false);
}

/** ホームの1枚。写真と、その下の撮影地、撮った人と時期、いいねの数 */
export function HomeTile({ photo, locale, large = false, frame: given, layout = "page", priority = false, lcp = false, firstPost = false }: {
    photo: Photo; locale: Locale; large?: boolean; priority?: boolean;
    /** 枠の比と `sizes`（並びが決める）。渡さなければ大きい1枚の形 */
    frame?: { frame: number; exact: boolean; sizes: string };
    layout?: Layout;
    /** その人の**はじめての投稿**か（72 時間だけ） */
    firstPost?: boolean;
    /** 先頭の1枚（LCP）。これだけ `fetchPriority="high"` と `<head>` の先読みを付ける */
    lcp?: boolean;
}) {
    usePlaceTable();
    const isJa = locale !== "en";
    const alt = photoAltText(photo, locale);
    const place = shortPlace(photo.location);
    const author = photo.displayName || (isJa ? "旅人" : "Traveler");
    const hydrated = useAfterHydration();
    const ago = hydrated && photo.createdAt ? relativeTime(photo.createdAt, isJa ? "ja" : "en") : "";
    const likes = photo.likes ?? 0;
    // **壊れた要素は数えない**（`src` の無い要素で「複数枚」と言わない）
    const extraCount = Array.isArray(photo.extraImages)
        ? photo.extraImages.filter((i) => typeof i?.src === "string" && !!i.src).length
        : 0;
    const { frame, exact, sizes } = given ?? { ...bigFrame(photo), sizes: layout === "page" ? MOSAIC_HERO_SIZES : COLUMN_HERO_SIZES };

    return (
        <Link
            href={photoHref(photo)}
            prefetch={false}
            // **読み上げの名前は中身から組む（`aria-label` を付けない）**——見えている字と名前が食い違わないように
            data-photo-id={photo.id}
            className="block rounded-xl text-white no-underline focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent"
            style={{ touchAction: "manipulation", WebkitTapHighlightColor: "transparent" }}
        >
            <span className="relative block overflow-hidden rounded-xl bg-surface-4"
                  style={{ aspectRatio: String(Number(frame.toFixed(4))), backgroundColor: photo.dominantColor }}>
                {/* 押すと、この場所から写真が広がって開く（`PhotoZoomSource`） */}
                <PhotoZoomSource photoId={photo.id}>
                    <Thumb photo={photo} alt={alt} sizes={sizes} cellAspect={exact ? frame : undefined} priority={priority}
                           className={exact ? "" : "object-contain!"}
                           // **high と先読みは先頭の1枚だけ**。2・3枚目は `eager` のまま（帯域を取り合わせない）
                           highPriority={lcp} preloadImage={lcp} />
                </PhotoZoomSource>
            </span>
            <span className={`block ${large ? "mt-3" : "mt-2"}`}>
                {/* 写真の説明（alt）が撮影地を含むなら、ここは読ませない（同じ地名を続けて二度読ませない） */}
                {place && (
                    <span aria-hidden={alt.includes(place) ? true : undefined}
                          className={`block font-serif font-bold wrap-anywhere ${large ? "text-[22px] leading-[28px]" : "text-[17px] leading-[24px]"}`}>
                        {place}
                    </span>
                )}
                {/* いいねの数は人の行の右（細い写真の下で、撮影地の幅を取らない） */}
                <span className="flex items-start justify-between gap-2" style={{ marginTop: place ? 2 : 0 }}>
                    <span className="block min-w-0 text-text-2 wrap-anywhere" style={{ fontSize: "12px", lineHeight: "16px" }}>
                        <span style={{ marginRight: 4 }}>{author}</span>
                        {ago && <>{" "}<span className="text-text-3 whitespace-nowrap">{ago}</span></>}
                        {extraCount > 0 && (
                            <span className="block text-text-3 tabular-nums" style={{ marginTop: 2 }}>{isJa ? `${extraCount + 1}枚の投稿` : `${extraCount + 1} photos`}</span>
                        )}
                        {firstPost && hydrated && (
                            <span data-testid="home-first-post" className="block text-accent" style={{ marginTop: 2 }}>{isJa ? "はじめての投稿" : "First post"}</span>
                        )}
                    </span>
                    {/* 0件は出さない。見える数は数字だけで、読み上げは「、いいね 3件」を**1つの文で**持つ（隣の字とつながらないように） */}
                    {likes > 0 && (
                        <span className="flex-shrink-0 inline-flex items-center gap-1 text-text-2">
                            <HeartIcon aria-hidden="true" style={{ width: 16, height: 16, strokeWidth: 1.6 }} />
                            <span aria-hidden="true" className="tabular-nums" style={{ fontSize: "12px", lineHeight: "16px" }}>{likes.toLocaleString()}</span>
                            <span className="sr-only">
                                {isJa ? `、いいね ${likes.toLocaleString()}件` : `, ${likes.toLocaleString()} ${likes === 1 ? "like" : "likes"}`}
                            </span>
                        </span>
                    )}
                </span>
            </span>
        </Link>
    );
}
