"use client";

import React, { useSyncExternalStore } from "react";
import Link from "next/link";
import { HeartIcon } from "@heroicons/react/24/outline";
import type { Photo, Locale } from "@/lib/data/photos";
import { photoHref } from "@/lib/utils/photoKind";
import { photoAltText } from "@/lib/utils/photoAlt";
import { usePlaceTable } from "@/lib/hooks/usePlaceTable";
import { relativeTime } from "@/lib/utils/relativeTime";
import { shortPlace } from "@/lib/utils/editorialLayout";
import { ROW_ITEM, ROW_LIST, type RowsLayout } from "@/lib/utils/photoRows";
import { HOME_ROWS } from "./gridSizes";
import { MultiMark, ROW_BLEED, ROW_LINK, RowPhoto, useRowCells, type RowCell } from "./PhotoRows";

/**
 * **ホームの写真の並び**（おすすめ、新着、日常、今週の5枚）。切らずに高さをそろえた段を、スマホでは端から端まで組む。
 *
 * - **写真の上に字を重ねない。** 撮影地、撮った人と時期、いいねの数、「はじめての投稿」は写真の下。写真に乗るのは複数枚の印だけ
 * - いいねは数を見せるだけで、押すと写真の頁が開く（写真ごとの状態をサーバーへ引くと、一覧を開くだけで N 往復になる）
 * - 「…」（通報、ブロック）は写真の頁にある
 */
type Props = {
    photos: readonly Photo[];
    locale: Locale;
    /** 段の組み方（既定はどの段も2〜3枚） */
    rows?: RowsLayout;
    /** 最初に読む枚数（`loading="eager"`）。既定は最初の段の3枚。`fetchPriority="high"` と先読みは先頭の1枚だけ */
    priorityCount?: number;
    /** **はじめての投稿**の写真の id（`firstPostPhotoIds`・iOS の `HomeFeedTile.isFirstPost`・札 journey.photo-ios#537 案1）。
     *  時刻で決まるので、印は載ったあとにだけ出す（静的 HTML に焼かない） */
    firstPostIds?: ReadonlySet<string>;
};

export default function HomeMosaic({ photos, locale, rows = HOME_ROWS, priorityCount = 3, firstPostIds }: Props) {
    const cells = useRowCells(photos, rows);
    return (
        // **写真1枚ごとに `<li>`**。段ごとに作ると、一覧が1枚ずれただけで全部の写真が作り直される（読み込み途中の画像が一度消える）
        <ol className={`m-0 p-0 list-none ${ROW_LIST} ${ROW_BLEED} gap-y-4!`}>
            {photos.map((p, i) => (
                <li key={p.id} className={ROW_ITEM} style={cells[i].style}>
                    <HomeTile photo={p} locale={locale} cell={cells[i]} priority={i < priorityCount} lcp={i === 0 && priorityCount > 0}
                              firstPost={!!firstPostIds?.has(String(p.id))} />
                </li>
            ))}
        </ol>
    );
}

/**
 * **サーバーでは描かない値**（「3日前」）のための札。静的書き出しはビルド時に文字列を
 * 焼くので、そのまま出すとビルドの翌日以降に水和が食い違う（`Thumb` と同じ理由）
 */
const subscribeNoop = () => () => {};
function useAfterHydration(): boolean {
    return useSyncExternalStore(subscribeNoop, () => true, () => false);
}

/** ホームの1枚。写真と、その下の撮影地、撮った人と時期、いいねの数 */
function HomeTile({ photo, locale, cell, priority, lcp, firstPost }: {
    photo: Photo; locale: Locale; cell: RowCell; priority: boolean;
    /** その人の**はじめての投稿**か（72 時間だけ） */
    firstPost: boolean;
    /** 先頭の1枚。これだけ `fetchPriority="high"` と `<head>` の先読みを付ける */
    lcp: boolean;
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

    return (
        <Link
            href={photoHref(photo)}
            prefetch={false}
            // **読み上げの名前は中身から組む（`aria-label` を付けない）**——見えている字と名前が食い違わないように（label-content-name-mismatch）
            data-photo-id={photo.id}
            className={`${ROW_LINK} text-white no-underline`}
            style={{ touchAction: "manipulation", WebkitTapHighlightColor: "transparent" }}
        >
            {/* **high と先読みは先頭の1枚だけ**。2・3枚目は `eager` のまま（帯域を取り合わせない） */}
            <RowPhoto photo={photo} alt={alt} cell={cell} priority={priority} highPriority={lcp} preloadImage={lcp}>
                {extraCount > 0 && <MultiMark />}
            </RowPhoto>
            {/* どの行も1行で切る（段の中で高さがそろい、載ったあとに時期や印が出ても下が動かない） */}
            <span className="block px-2 pt-1.5" style={{ fontSize: "12px", lineHeight: "16px" }}>
                {/* 写真の説明（alt）が撮影地を含むなら、ここは読ませない（同じ地名を続けて二度読ませない） */}
                {place && (
                    <span aria-hidden={alt.includes(place) ? true : undefined}
                          className="block truncate font-serif font-bold" style={{ fontSize: "15px", lineHeight: "20px" }}>{place}</span>
                )}
                <span className="flex items-center gap-2 text-text-2">
                    {/* 名前と時期は「·」で区切らない（owner の好み・2026-11-12）。狭い札で入らない語は、途中で切らずに2行目へ送って隠す */}
                    <span className="flex h-4 min-w-0 flex-1 flex-wrap gap-x-2 overflow-hidden">
                        {firstPost && hydrated && <><span data-testid="home-first-post" className="whitespace-nowrap text-accent">{isJa ? "はじめての投稿" : "First post"}</span>{" "}</>}
                        <span className="max-w-full truncate">{author}</span>
                        {ago && <>{" "}<span className="whitespace-nowrap text-text-3">{ago}</span></>}
                    </span>
                    {extraCount > 0 && <span className="sr-only">{isJa ? "、複数枚の投稿" : ", Multiple photos"}</span>}
                    {/* 0件は出さない。見える数は数字だけで、読み上げは「、いいね 3件」を**1つの文で**持つ
                        （区切りを文の外に書くと、名前の計算の実装によって隣の字とつながる） */}
                    {likes > 0 && (
                        <span className="inline-flex flex-none items-center gap-1">
                            <HeartIcon aria-hidden="true" style={{ width: 14, height: 14, strokeWidth: 2 }} />
                            <span aria-hidden="true" className="tabular-nums">{likes.toLocaleString()}</span>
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
