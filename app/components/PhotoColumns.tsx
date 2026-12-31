"use client";

import React from "react";
import Link from "next/link";
import { HeartIcon } from "@heroicons/react/24/solid";
import { HeartIcon as HeartOutlineIcon, Square2StackIcon } from "@heroicons/react/24/outline";
import type { Photo, Locale } from "@/lib/data/photos";
import { photoHref } from "@/lib/utils/photoKind";
import { categoryLabel } from "@/lib/utils/collections";
import { photoAltText } from "@/lib/utils/photoAlt";
import { usePlaceTable } from "@/lib/hooks/usePlaceTable";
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
/** 明朝 17 の題（`detail`） */
const PER_LINE_DETAIL_SP = 9;
const PER_LINE_DETAIL_PC = 13;

/** 題は、高さを取った行数までで切る（見積もりより長くても、下の写真に重ならない） */
const CLAMP_SP = ["", "line-clamp-1", "line-clamp-2"];
const CLAMP_PC = ["", "lg:line-clamp-1", "lg:line-clamp-2"];

type Item = { photo: Photo; title: string; category: string; author: string; likes: number; extra: number; frame: number; exact: boolean; place: string; spLines: number; pcLines: number };

/**
 * **タグ、カテゴリ、カメラの頁の写真**（2026-12-26 の板 Collections_list）。写真は切り抜かず、字は全部写真の下に出す。
 *
 *   スマホ  先頭の1枚は端から端・角なし（題は明朝 22）、残りは2列（すき間 12 / 20）
 *   PC      4列（すき間 20 / 28）。写真が1枚だけなら左に幅 680
 *
 * **`detail`**（保存した写真、いいねした写真・板 Saved_photos）は、どの写真にも字を全部出す: 題（明朝 17）、分類と撮影地、
 * 撮った人と「N枚の投稿」、いいねの数。覚えていない写真を、撮影地や撮った人でも見つけられるように
 *
 * 置き場所は `placeInColumns` が決め、`li` の余白（列の幅の何倍か ＋ px）で下げる。JS が動く前から同じ形で出る
 */
export default function PhotoColumns({ photos, locale, priorityCount = 3, detail = false }: { photos: Photo[]; locale: Locale; priorityCount?: number; detail?: boolean }) {
    const { visible, sentinelRef } = useGrowingCount(photos.length, GRID_INITIAL_VISIBLE, GRID_STEP, photos);
    const names = React.useMemo(() => getLabels(locale).category?.names ?? {}, [locale]);
    const single = photos.length === 1;

    const items = React.useMemo<Item[]>(() => photos.slice(0, visible).map((photo, i) => {
        const title = photoOwnTitle(photo, locale);
        const all = detail || i === 0;
        return {
            photo,
            title,
            spLines: titleLines(title, detail ? PER_LINE_DETAIL_SP : PER_LINE_SP),
            pcLines: titleLines(title, detail ? PER_LINE_DETAIL_PC : PER_LINE_PC),
            place: detail ? (photo.location?.trim() ?? "") : "",
            category: categoryLabel(photo.category, names),
            author: all ? (photo.displayName?.trim() ?? "") : "",
            likes: all ? (photo.likes ?? 0) : 0,
            // 壊れた要素（`src` の無い物）は数えない
            extra: Array.isArray(photo.extraImages) ? photo.extraImages.filter((x) => typeof x?.src === "string" && !!x.src).length : 0,
            ...columnFrame(photo),
        };
    }), [photos, visible, locale, names, detail]);

    const { sp, pc } = React.useMemo(() => {
        const boxes = (lines: "spLines" | "pcLines", list: readonly Item[]) => list.map((x) => ({
            frame: x.frame,
            caption: detail
                ? captionHeight({ lines: x[lines], meta: !!x.category || !!x.place, credit: !!x.author || x.extra > 0 || x.likes > 0, detail })
                : captionHeight({ lines: x[lines], meta: !!x.category || x.extra > 0, credit: !!x.author || x.likes > 0 }),
        }));
        return {
            // 先頭の1枚は2列の上に置くので、数に入れない
            sp: placeInColumns(boxes("spLines", items.slice(1)), 2, 20, 173),
            pc: placeInColumns(boxes("pcLines", items), 4, 28, 265),
        };
    }, [items, detail]);

    return (
        <>
            <ul className={`m-0 p-0 grid grid-cols-2 items-start gap-x-3 gap-y-6 ${single ? "lg:max-w-[680px]" : "lg:grid-cols-4 lg:gap-x-5"}`}
                style={{ listStyle: "none" }} data-layout="columns" data-testid="photo-columns">
                {items.map((x, i) => (
                    <PhotoItem key={x.photo.id} item={x} lead={i === 0} single={single} locale={locale} priority={i < priorityCount} detail={detail}
                               sp={i === 0 ? null : sp[i - 1]} pc={pc[i]} />
                ))}
            </ul>
            {visible < photos.length && <div ref={sentinelRef} data-testid="gallery-sentinel" aria-hidden={true} style={{ height: 1 }} />}
        </>
    );
}

/** 小数を短くする（写真の数だけ HTML に載る） */
const short = (n: number) => Number(n.toFixed(4));

const PhotoItem = React.memo(function PhotoItem({ item, lead, single, locale, priority, detail, sp, pc }: {
    item: Item; lead: boolean; single: boolean; locale: Locale; priority: boolean; detail: boolean; sp: ColumnSpot | null; pc: ColumnSpot;
}) {
    usePlaceTable();
    const { photo, title, category, author, likes, extra, frame, exact, place, spLines, pcLines } = item;
    const ja = locale !== "en";
    const { isFavorite } = useFavorites();
    // 未ログインと判定中は、端末の古いお気に入りで塗らない（`useLocalFavoritesShown`）
    const fav = useLocalFavoritesShown() && isFavorite(photo.id);
    const Heart = fav ? HeartIcon : HeartOutlineIcon;
    const likesName = likes > 0 ? (ja ? `いいね ${likes}件` : `${likes} likes`) : "";
    const extraName = extra > 0 ? (ja ? `${extra + 1}枚の投稿` : `${extra + 1} photos`) : "";
    const open = title || (ja ? "写真を開く" : "Open photo");
    const name = detail
        ? [open, category, place, author, extraName, likesName, fav ? (ja ? "いいね済み" : "Liked") : ""].filter(Boolean).join(ja ? "、" : ", ")
        : [open, category, author, likesName, extraName, fav && likes === 0 ? (ja ? "お気に入り" : "Favorite") : ""].filter(Boolean).join(" ");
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
            <Link href={photoHref(photo)} prefetch={false} aria-label={name} title={title || undefined} data-photo-id={photo.id}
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
                {detail ? (
                    <Detail item={item} lead={lead} single={single} fav={fav} place={place} extraName={extraName} />
                ) : (title || category || extra > 0 || author || likes > 0) && (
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

/** `detail` の字。行の高さは `captionHeight` と同じ（題 24、ほかの行は 4 ＋ 16）。長い撮影地と名前は1行で切る（全部はリンクの名前が読む） */
function Detail({ item: { title, category, author, likes, spLines, pcLines }, lead, single, fav, place, extraName }: {
    item: Item; lead: boolean; single: boolean; fav: boolean; place: string; extraName: string;
}) {
    const Heart = fav ? HeartIcon : HeartOutlineIcon;
    const row = "mt-1 flex items-center justify-between gap-2 text-text-3 text-[12px] leading-[16px]";
    const gap = (a: string, b: string) => (a && b ? `${a}　${b}` : a || b);
    return (
        <span aria-hidden="true" className={`block ${lead ? `mt-3 ${single ? "" : "lg:mt-2"}` : "mt-2"}`} data-testid={lead ? "lead-caption" : undefined}>
            {title && (lead
                ? <span className={`block font-serif font-bold text-white wrap-anywhere text-[22px] leading-[28px] ${single ? "" : `lg:text-[17px] lg:leading-[24px] ${CLAMP_PC[pcLines]}`}`}>{title}</span>
                : <span className={`block font-serif font-bold text-white wrap-anywhere text-[17px] leading-[24px] ${CLAMP_SP[spLines]} ${CLAMP_PC[pcLines]}`}>{title}</span>)}
            {(category || place) && <span className={row}><span className="min-w-0 truncate">{gap(category, place)}</span></span>}
            {(author || extraName || likes > 0 || fav) && (
                <span className={`${row} tabular-nums`}>
                    <span className="min-w-0 truncate">{gap(author, extraName)}</span>
                    {/* いいね済みは白い塗り。0件の数は出さない */}
                    {(likes > 0 || fav) && <span className={`inline-flex flex-none items-center gap-1 ${fav ? "text-white" : ""}`}><Heart className="h-3.5 w-3.5" />{likes > 0 && likes}</span>}
                </span>
            )}
        </span>
    );
}
