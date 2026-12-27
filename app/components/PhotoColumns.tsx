"use client";

import React from "react";
import Link from "next/link";
import { HeartIcon } from "@heroicons/react/24/solid";
import { HeartIcon as HeartOutlineIcon, Square2StackIcon } from "@heroicons/react/24/outline";
import type { Photo, Locale } from "@/lib/data/photos";
import { ROUTES } from "@/lib/routes";
import { categoryLabel } from "@/lib/utils/collections";
import { photoAltText } from "@/lib/utils/photoAlt";
import { photoOwnTitle } from "@/lib/utils/photoTitle";
import { captionHeight, columnFrame, placeInColumns, titleLines, type ColumnSpot } from "@/lib/utils/photoColumns";
import { useFavorites } from "@/lib/hooks/useFavorites";
import { useGrowingCount } from "@/lib/hooks/useGrowingCount";
import { useLocalFavoritesShown } from "@/lib/hooks/useLocalFavoritesShown";
import { getLabels } from "../i18n/labels";
import { GRID_INITIAL_VISIBLE, GRID_STEP } from "./GalleryGrid";
import { COLUMNS_LEAD_SIZES, COLUMNS_SINGLE_SIZES, COLUMNS_SIZES } from "./gridSizes";
import { PhotoZoomSource } from "./PhotoZoom";
import Thumb from "./Thumb";

/** 1行に入る題の字数（スマホは幅 360 の2列、PC は幅 1024 の4列で足りる数） */
const PER_LINE_SP = 10;
const PER_LINE_PC = 14;

/** 題は、高さを取った行数までで切る（見積もりより長くても、下の写真に重ならない） */
const CLAMP_SP = ["", "line-clamp-1", "line-clamp-2"];
const CLAMP_PC = ["", "lg:line-clamp-1", "lg:line-clamp-2"];

type Item = { photo: Photo; title: string; category: string; author: string; likes: number; extra: number; frame: number; exact: boolean };

/**
 * **タグ、カテゴリ、カメラの頁の写真**（2026-12-26 の板 Collections_list）。写真は切り抜かず、字は全部写真の下に出す。
 *
 *   スマホ  先頭の1枚は端から端・角なし（題は明朝 22）、残りは2列（すき間 12 / 20）
 *   PC      4列（すき間 20 / 28）。写真が1枚だけなら左に幅 680
 *
 * 置き場所は `placeInColumns` が決め、`li` の余白（列の幅の何倍か ＋ px）で下げる。JS が動く前から同じ形で出る
 */
export default function PhotoColumns({ photos, locale, priorityCount = 3 }: { photos: Photo[]; locale: Locale; priorityCount?: number }) {
    const { visible, sentinelRef } = useGrowingCount(photos.length, GRID_INITIAL_VISIBLE, GRID_STEP, photos);
    const names = React.useMemo(() => getLabels(locale).category?.names ?? {}, [locale]);
    const single = photos.length === 1;

    const items = React.useMemo<Item[]>(() => photos.slice(0, visible).map((photo, i) => ({
        photo,
        title: photoOwnTitle(photo, locale),
        category: categoryLabel(photo.category, names),
        author: i === 0 ? (photo.displayName?.trim() ?? "") : "",
        likes: i === 0 ? (photo.likes ?? 0) : 0,
        // 壊れた要素（`src` の無い物）は数えない
        extra: Array.isArray(photo.extraImages) ? photo.extraImages.filter((x) => typeof x?.src === "string" && !!x.src).length : 0,
        ...columnFrame(photo),
    })), [photos, visible, locale, names]);

    const { sp, pc } = React.useMemo(() => {
        const boxes = (perLine: number, list: readonly Item[]) => list.map((x) => ({
            frame: x.frame,
            caption: captionHeight({ lines: titleLines(x.title, perLine), meta: !!x.category || x.extra > 0, credit: !!x.author || x.likes > 0 }),
        }));
        return {
            // 先頭の1枚は2列の上に置くので、数に入れない
            sp: placeInColumns(boxes(PER_LINE_SP, items.slice(1)), 2, 20, 173),
            pc: placeInColumns(boxes(PER_LINE_PC, items), 4, 28, 265),
        };
    }, [items]);

    return (
        <>
            <ul className={`m-0 p-0 grid grid-cols-2 items-start gap-x-3 gap-y-6 ${single ? "lg:max-w-[680px]" : "lg:grid-cols-4 lg:gap-x-5"}`}
                style={{ listStyle: "none" }} data-layout="columns" data-testid="photo-columns">
                {items.map((x, i) => (
                    <PhotoItem key={x.photo.id} item={x} lead={i === 0} single={single} locale={locale} priority={i < priorityCount}
                               sp={i === 0 ? null : sp[i - 1]} pc={pc[i]} />
                ))}
            </ul>
            {visible < photos.length && <div ref={sentinelRef} data-testid="gallery-sentinel" aria-hidden={true} style={{ height: 1 }} />}
        </>
    );
}

/** 小数を短くする（写真の数だけ HTML に載る） */
const short = (n: number) => Number(n.toFixed(4));

const PhotoItem = React.memo(function PhotoItem({ item, lead, single, locale, priority, sp, pc }: {
    item: Item; lead: boolean; single: boolean; locale: Locale; priority: boolean; sp: ColumnSpot | null; pc: ColumnSpot;
}) {
    const { photo, title, category, author, likes, extra, frame, exact } = item;
    const ja = locale !== "en";
    const { isFavorite } = useFavorites();
    // 未ログインと判定中は、端末の古いお気に入りで塗らない（`useLocalFavoritesShown`）
    const fav = useLocalFavoritesShown() && isFavorite(photo.id);
    const Heart = fav ? HeartIcon : HeartOutlineIcon;
    const name = [
        title || (ja ? "写真を開く" : "Open photo"),
        category,
        author,
        likes > 0 ? (ja ? `いいね ${likes}件` : `${likes} likes`) : "",
        extra > 0 ? (ja ? `${extra + 1}枚の投稿` : `${extra + 1} photos`) : "",
        fav && likes === 0 ? (ja ? "お気に入り" : "Favorite") : "",
    ].filter(Boolean).join(" ");
    const spLines = titleLines(title, PER_LINE_SP);
    const pcLines = titleLines(title, PER_LINE_PC);
    const vars = {
        "--pc": pc.col + 1, "--pr": short(pc.ratio), "--pp": `${pc.px}px`,
        ...(sp ? { "--sc": sp.col + 1, "--sr": short(sp.ratio), "--sp": `${sp.px}px` } : {}),
    } as React.CSSProperties;
    const small = "text-xs text-text-3";
    return (
        <li data-tile={lead ? "lead" : "cell"} style={vars}
            className={`m-0 min-w-0 p-0 ${lead
                ? `col-span-2 row-start-1 ${single ? "" : "lg:col-span-1 lg:col-start-(--pc)"}`
                : "row-start-2 col-start-(--sc) mt-[calc(var(--sr)*100%+var(--sp))] lg:row-start-1 lg:col-start-(--pc) lg:mt-[calc(var(--pr)*100%+var(--pp))]"}`}>
            <Link href={ROUTES.PHOTO(photo.id)} prefetch={false} aria-label={name} title={title || undefined} data-photo-id={photo.id}
                  className={`group block focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-bg ${lead ? "lg:rounded-xl" : "rounded-xl"}`}
                  style={{ touchAction: "manipulation", WebkitTapHighlightColor: "transparent" }}>
                {/* 高さは写真の比で先に取る（読み込んでも動かない）。大きさの分からない写真は 4:3 の中に全体を収める */}
                <span className={`relative block overflow-hidden ${lead ? "-mx-4 sm:-mx-6 lg:mx-0 lg:rounded-xl" : "rounded-xl"}`}
                      style={{ aspectRatio: String(short(frame)), backgroundColor: exact ? (photo.dominantColor ?? "var(--color-surface-4)") : "var(--color-surface)" }}>
                    <PhotoZoomSource photoId={photo.id}>
                        <Thumb photo={photo} alt={photoAltText(photo, locale)} priority={priority}
                               sizes={single ? COLUMNS_SINGLE_SIZES : lead ? COLUMNS_LEAD_SIZES : COLUMNS_SIZES}
                               cellAspect={exact ? frame : undefined} className={exact ? "" : "object-contain!"} />
                    </PhotoZoomSource>
                </span>
                {/* 字はリンクの名前（`aria-label`）が読むので、ここは読み上げない */}
                {(title || category || extra > 0 || author || likes > 0) && (
                    <span aria-hidden="true" className={`block ${lead ? `mt-3 ${single ? "" : "lg:mt-2"}` : "mt-2"}`} data-testid={lead ? "lead-caption" : undefined}>
                        {title && (lead
                            ? <span className={`block font-serif text-2xl font-bold text-white wrap-anywhere ${single ? "" : `lg:font-sans lg:text-base lg:font-semibold ${CLAMP_PC[pcLines]}`}`}>{title}</span>
                            : <span className={`text-base font-semibold text-white wrap-anywhere ${CLAMP_SP[spLines]} ${CLAMP_PC[pcLines]}`}>{title}</span>)}
                        {(category || extra > 0) && (
                            <span className={`mt-0.5 flex items-center justify-between gap-2 ${small}`}>
                                <span className="min-w-0 truncate">{category}</span>
                                <span className="flex flex-shrink-0 items-center gap-2">
                                    {extra > 0 && <span className="inline-flex items-center gap-1 tabular-nums"><Square2StackIcon className="h-3.5 w-3.5" />{extra + 1}</span>}
                                    {fav && likes === 0 && <HeartIcon className="h-3.5 w-3.5 text-white" />}
                                </span>
                            </span>
                        )}
                        {(author || likes > 0) && (
                            <span className={`mt-1 flex items-center justify-between gap-2 ${small}`}>
                                <span className="min-w-0 truncate">{author}</span>
                                {likes > 0 && <span className="inline-flex flex-shrink-0 items-center gap-1 tabular-nums"><Heart className={`h-3.5 w-3.5 ${fav ? "text-white" : ""}`} />{likes}</span>}
                            </span>
                        )}
                    </span>
                )}
            </Link>
        </li>
    );
});
