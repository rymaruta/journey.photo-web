"use client";

import React, { useSyncExternalStore } from "react";
import Link from "next/link";
import { HeartIcon } from "@heroicons/react/24/outline";
import { HeartIcon as HeartSolidIcon } from "@heroicons/react/24/solid";
import type { Photo, Locale } from "@/lib/data/photos";
import { relativeTime } from "@/lib/utils/relativeTime";
import Thumb from "./Thumb";
import { PhotoZoomSource } from "./PhotoZoom";

const subscribeNoop = () => () => {};

/**
 * **写真の札**（`GalleryGrid` の1枚。観光スポットの頁の「みんなの写真」・2026-12-26 の板 Search）。切らない写真（2026-12-28 owner）の下に、明朝の題、載せた人と日付、
 * 分類と枚数、右にいいねの数。**写真の上には何も重ねない**（以前は題と分類が白い字で、枚数といいねの印が丸で乗っていた）。
 *
 * 形はホームの札（`HomeMosaic` の `HomeTile`）と同じ。違うのは、見出しが撮影地ではなく題なことと、分類を出すこと。
 * `captions` が偽なら写真だけ（「探す」・iOS の一覧と同じ）。同じ字は読み上げの名前に残す。
 * 読み上げの名前は中身から組む（`aria-label` を付けない）。題を写真の説明（alt）が含むなら、題は読ませない
 */
export default function PhotoCaptionTile({ photo, href, onOpen, title, alt, category, sizes, frame, exact, priority, liked, extraCount, captions = true, locale }: {
    photo: Photo; href: string; onOpen?: (e: React.MouseEvent) => void;
    title: string; alt: string; category: string; sizes: string; priority: boolean;
    /** 写真の枠の比（`columnFrame`）。`exact` でない写真は、枠の中に全体を収める */
    frame: number; exact: boolean;
    /** 見ている人がいいねしたか（ハートを塗る。ログインした人だけ） */
    liked: boolean;
    extraCount: number; captions?: boolean; locale: Locale;
}) {
    const isJa = locale !== "en";
    // 「3日前」は時刻で変わるので、静的 HTML には焼かない（翌日から水和が食い違う）
    const hydrated = useSyncExternalStore(subscribeNoop, () => true, () => false);
    const ago = hydrated && photo.createdAt ? relativeTime(photo.createdAt, isJa ? "ja" : "en") : "";
    const author = photo.displayName || (isJa ? "旅人" : "Traveler");
    const likes = photo.likes ?? 0;
    const Heart = liked ? HeartSolidIcon : HeartIcon;
    const small = { fontSize: "12px", lineHeight: "16px" } as const;
    return (
        <Link href={href} prefetch={false} onClick={onOpen} data-photo-id={photo.id}
              className={`block text-white no-underline focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent ${captions ? "rounded-xl" : "relative lg:rounded-xl focus-visible:z-10"}`}
              style={{ touchAction: "manipulation", WebkitTapHighlightColor: "transparent" }}>
            <span className={`relative block overflow-hidden ${captions ? "rounded-xl" : "lg:rounded-xl"}`} data-testid="tile-photo"
                  style={{ aspectRatio: String(Number(frame.toFixed(4))), backgroundColor: photo.dominantColor ?? "var(--color-surface-4)" }}>
                {/* 押すと、この場所から写真が広がって開く */}
                <PhotoZoomSource photoId={photo.id}>
                    <Thumb photo={photo} alt={alt} sizes={sizes} priority={priority} cellAspect={exact ? frame : undefined} className={exact ? "" : "object-contain!"} />
                </PhotoZoomSource>
            </span>
            <span className={captions ? "block mt-2" : "sr-only"}>
                {title && <span aria-hidden={alt.includes(title) ? true : undefined} className="block font-serif font-bold wrap-anywhere text-[17px] leading-[24px] mb-[2px]">{title}</span>}
                {/* いいねの数は人の行の右（細い写真の下で、題の幅を取らない） */}
                <span className="flex items-start justify-between gap-2">
                    <span className="block min-w-0">
                        <span className="block text-text-2 wrap-anywhere" style={small}>
                            <span style={{ marginRight: 4 }}>{author}</span>
                            {ago && <>{" "}<span className="text-text-3 whitespace-nowrap">{ago}</span></>}
                        </span>
                        {(category || extraCount > 0) && (
                            <span className="block text-text-3 tabular-nums mt-[2px]" style={small}>
                                {category}
                                {category && extraCount > 0 && " "}
                                {extraCount > 0 && <span className="whitespace-nowrap" style={category ? { marginLeft: 4 } : undefined}>{isJa ? `${extraCount + 1}枚の投稿` : `${extraCount + 1} photos`}</span>}
                            </span>
                        )}
                    </span>
                    {(likes > 0 || liked) && (
                        <span className="flex-none inline-flex items-center gap-1 text-text-2" data-testid="tile-likes" data-liked={liked || undefined}>
                            <Heart aria-hidden="true" style={{ width: 16, height: 16, strokeWidth: liked ? undefined : 1.6 }} />
                            {likes > 0 && <span aria-hidden="true" className="tabular-nums" style={small}>{likes.toLocaleString()}</span>}
                            <span className="sr-only">
                                {isJa
                                    ? `${likes > 0 ? `、いいね ${likes.toLocaleString()}件` : ""}${liked ? "、いいね済み" : ""}`
                                    : `${likes > 0 ? `, ${likes.toLocaleString()} ${likes === 1 ? "like" : "likes"}` : ""}${liked ? ", liked" : ""}`}
                            </span>
                        </span>
                    )}
                </span>
            </span>
        </Link>
    );
}
