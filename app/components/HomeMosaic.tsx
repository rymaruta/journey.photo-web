"use client";

import React, { useSyncExternalStore } from "react";
import Link from "next/link";
import { HeartIcon } from "@heroicons/react/24/outline";
import type { Photo, Locale } from "@/lib/data/photos";
import { ROUTES } from "@/lib/routes";
import { photoAltText } from "@/lib/utils/photoAlt";
import { relativeTime } from "@/lib/utils/relativeTime";
import { editorialLargeIndexes, photoFrameAspect, shortPlace } from "@/lib/utils/editorialLayout";
import Thumb from "./Thumb";
import { PhotoZoomSource } from "./PhotoZoom";
import { COLUMN_HERO_SIZES, COLUMN_PAIR_SIZES, MOSAIC_HERO_SIZES, MOSAIC_PAIR_SIZES } from "./gridSizes";

/**
 * **ホームの写真のひと回り**（大きく1枚＋小さく4枚・2026-12-26 の板 Home）。
 *
 * - 大きい1枚は切り抜かず全体、小さい4枚は正方形。**写真の上には何も重ねず**、撮影地、撮った人と日付、
 *   いいねの数、「はじめての投稿」、枚数は写真の下に出す（以前は暗い幕と丸で写真に重ねていた）
 * - スマホは大きい1枚の下に2列。PC は `layout="page"` なら左に大きい1枚、右に 2×2、`column`（640 の列）はスマホと同じ組み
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

/** PC の左 662・右 215×2（間 16 と 12）。列の間は 12 なので、大きい1枚の右に 4 を足して 16 にする */
export const MOSAIC_PAGE_GRID = "lg:grid-cols-[minmax(0,666fr)_minmax(0,215fr)_minmax(0,215fr)] lg:grid-rows-[auto_1fr]";
export const MOSAIC_PAGE_BIG = "lg:col-span-1 lg:row-span-2 lg:pr-1";

export default function HomeMosaic({ photos, locale, layout = "page", priorityCount = 3, firstPostIds }: Props) {
    // 大きい段かどうかを**何番目か**で引く。端数の1枚は、スマホでは列いっぱいに出す（半分だけ写真がある段を作らない）
    const large = React.useMemo(() => editorialLargeIndexes(photos), [photos]);
    const page = layout === "page";
    return (
        // **写真1枚ごとに `<li>`**。段ごとに作ると、一覧が1枚ずれただけで全部の写真が作り直される（読み込み途中の画像が一度消える）
        <ol className={`grid grid-cols-2 gap-x-3 gap-y-5 m-0 p-0 ${page ? `lg:gap-y-4 ${MOSAIC_PAGE_GRID}` : ""}`} style={{ listStyle: "none" }}>
            {photos.map((p, i) => (
                <li key={p.id} className={`m-0 p-0 min-w-0 ${large.has(i) ? "col-span-2" : ""} ${page && large.has(i) ? (i === 0 ? MOSAIC_PAGE_BIG : "lg:col-span-1") : ""}`}>
                    <HomeTile photo={p} locale={locale} large={large.has(i)} squareOnWide={page && i > 0} layout={layout}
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
export function HomeTile({ photo, locale, large = false, squareOnWide = false, layout = "page", priority = false, lcp = false, firstPost = false }: {
    photo: Photo; locale: Locale; large?: boolean; priority?: boolean;
    /** スマホでは大きく出すが、PC では小さい札の列に入る（端数の1枚） */
    squareOnWide?: boolean;
    layout?: Layout;
    /** その人の**はじめての投稿**か（72 時間だけ） */
    firstPost?: boolean;
    /** 先頭の1枚（LCP）。これだけ `fetchPriority="high"` と `<head>` の先読みを付ける */
    lcp?: boolean;
}) {
    const isJa = locale !== "en";
    const alt = photoAltText(photo, locale);
    const place = shortPlace(photo.location);
    const author = photo.displayName || (isJa ? "旅人" : "Traveler");
    const hydrated = useAfterHydration();
    const ago = hydrated && photo.createdAt ? relativeTime(photo.createdAt, isJa ? "ja" : "en") : "";
    const likes = photo.likes ?? 0;
    // 持ち主が選んだ見せたい位置（`CropFramePicker`）。正方形に切る札で効く
    const objectPosition = photo.focalPoint
        ? `${Math.round(photo.focalPoint.x * 100)}% ${Math.round(photo.focalPoint.y * 100)}%`
        : undefined;
    // **壊れた要素は数えない**（`src` の無い要素で「複数枚」と言わない）
    const extraCount = Array.isArray(photo.extraImages)
        ? photo.extraImages.filter((i) => typeof i?.src === "string" && !!i.src).length
        : 0;
    const frame = large ? photoFrameAspect(photo).frame : 1;
    const [heroSizes, pairSizes] = layout === "page" ? [MOSAIC_HERO_SIZES, MOSAIC_PAIR_SIZES] : [COLUMN_HERO_SIZES, COLUMN_PAIR_SIZES];

    return (
        <Link
            href={ROUTES.PHOTO(photo.id)}
            prefetch={false}
            // **読み上げの名前は中身から組む（`aria-label` を付けない）**——見えている字と名前が食い違わないように
            data-photo-id={photo.id}
            className="block rounded-xl text-white no-underline focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent"
            style={{ touchAction: "manipulation", WebkitTapHighlightColor: "transparent" }}
        >
            <span className={`relative block overflow-hidden rounded-xl bg-surface-4 aspect-[var(--frame)] ${squareOnWide ? "lg:aspect-square" : ""}`}
                  style={{ "--frame": frame, backgroundColor: photo.dominantColor } as React.CSSProperties}>
                {/* 押すと、この場所から写真が広がって開く（`PhotoZoomSource`） */}
                <PhotoZoomSource photoId={photo.id}>
                    <Thumb photo={photo} alt={alt} sizes={large ? heroSizes : pairSizes} cellAspect={frame} priority={priority} objectPosition={objectPosition}
                           className={large ? `!object-contain ${squareOnWide ? "lg:!object-cover" : ""}` : ""}
                           // **high と先読みは先頭の1枚だけ**。2・3枚目は `eager` のまま（帯域を取り合わせない）
                           highPriority={lcp} preloadImage={lcp} />
                </PhotoZoomSource>
            </span>
            <span className={`flex items-start justify-between gap-3 ${large ? "mt-3" : "mt-2"}`}>
                <span className="min-w-0">
                    {/* 写真の説明（alt）が撮影地を含むなら、ここは読ませない（同じ地名を続けて二度読ませない） */}
                    {place && (
                        <span aria-hidden={alt.includes(place) ? true : undefined}
                              className={`block font-serif font-bold wrap-anywhere ${large ? "text-[22px] leading-[28px]" : "text-[17px] leading-[24px]"}`}>
                            {place}
                        </span>
                    )}
                    <span className="block text-text-2 wrap-anywhere" style={{ fontSize: "12px", lineHeight: "16px", marginTop: place ? 2 : 0 }}>
                        <span style={{ marginRight: 4 }}>{author}</span>
                        {ago && <>{" "}<span className="text-text-3 whitespace-nowrap">{ago}</span></>}
                        {extraCount > 0 && (
                            <span className="block text-text-3 tabular-nums" style={{ marginTop: 2 }}>{isJa ? `${extraCount + 1}枚の投稿` : `${extraCount + 1} photos`}</span>
                        )}
                        {firstPost && hydrated && (
                            <span data-testid="home-first-post" className="block text-accent" style={{ marginTop: 2 }}>{isJa ? "はじめての投稿" : "First post"}</span>
                        )}
                    </span>
                </span>
                {/* 0件は出さない。見える数は数字だけで、読み上げは「、いいね 3件」を**1つの文で**持つ（隣の字とつながらないように） */}
                {likes > 0 && (
                    <span className={`flex-shrink-0 inline-flex items-center gap-1 ${place ? "pt-1" : ""} text-text-2`}>
                        <HeartIcon aria-hidden="true" style={{ width: 16, height: 16, strokeWidth: 1.6 }} />
                        <span aria-hidden="true" className="tabular-nums" style={{ fontSize: "12px", lineHeight: "16px" }}>{likes.toLocaleString()}</span>
                        <span className="sr-only">
                            {isJa ? `、いいね ${likes.toLocaleString()}件` : `, ${likes.toLocaleString()} ${likes === 1 ? "like" : "likes"}`}
                        </span>
                    </span>
                )}
            </span>
        </Link>
    );
}
