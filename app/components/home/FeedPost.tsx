"use client";

import React from "react";
import Link from "next/link";
import { HeartIcon, ChatBubbleOvalLeftIcon, PaperAirplaneIcon } from "@heroicons/react/24/outline";
import { HeartIcon as HeartSolid } from "@heroicons/react/24/solid";
import type { Photo } from "@/lib/data/photos";
import { getLocalized, getLocalizedParagraphs } from "@/lib/data/photos";
import { ROUTES } from "@/lib/routes";
import { photoAltText } from "@/lib/utils/photoAlt";
import { usePlaceTable } from "@/lib/hooks/usePlaceTable";
import { relativeTime } from "@/lib/utils/relativeTime";
import { shortPlace } from "@/lib/utils/editorialLayout";
import { slugify } from "@/lib/utils/collections";
import { shareUrl } from "@/lib/utils/share";
import { siteConfig } from "@/lib/utils/seo";
import { usePhotoLikes } from "@/lib/hooks/usePhotoLikes";
import { useToast } from "@/lib/hooks/useToast";
import { useAuth } from "../../auth/context";
import type { SavedSpots } from "@/lib/hooks/useSavedSpots";
import SaveSpotButton from "../SaveSpotButton";
import Thumb from "../Thumb";
import { PhotoZoomSource } from "../PhotoZoom";

/** 写真の縦横の比は 4:5（縦長）〜 1.91:1（横長）に収める（インスタと同じ幅。高さは先に取り、読み込みのあとに飛ばない） */
export function feedAspect(photo: Pick<Photo, "width" | "height" | "aspectRatio">): number {
    const raw = photo.aspectRatio ?? (photo.width && photo.height ? photo.width / photo.height : 4 / 3);
    if (!Number.isFinite(raw) || raw <= 0) return 4 / 3;
    return Math.min(1.91, Math.max(0.8, raw));
}

/** コメントへ。静的な写真の頁があればコメントの節（`photo-comments-heading`）へ、無ければ写真を開く道（`/?photo=`） */
export function commentsHref(id: string): string {
    const href = ROUTES.PHOTO(id);
    return href.startsWith("/photo/") ? `${href}#photo-comments-heading` : href;
}

/** 写真の題か説明の1段目（無ければ空） */
function captionOf(photo: Photo, isJa: boolean): string {
    const loc = isJa ? "ja" : "en";
    return getLocalizedParagraphs(photo.description, loc)[0] ?? getLocalized(photo.title, loc);
}

const subscribeNoop = () => () => {};
/** 「2時間前」は描いたあとだけ（静的な HTML に焼かない・`HomeMosaic` と同じ） */
function useAfterHydration(): boolean {
    return React.useSyncExternalStore(subscribeNoop, () => true, () => false);
}

/**
 * **フォロー中の写真の1枚**（インスタのホームの1投稿・札 journey.photo-ios#796・2026-12-02 owner「ホームの案いいね！」）。
 *
 * 形は案の模型（`.p-post`）:
 *   撮った人の行（頭文字の丸 36・名前 14 の太字・場所 12・右に時刻）
 *   → 写真（幅いっぱい・比は 4:5〜1.91:1・押すと写真の頁）
 *   → 操作の行（いいね・コメント・送る　…　行きたい）
 *   → 「いいね N件」・名前と説明（2行まで）・「コメント N件をすべて見る」
 *
 * - **写真を開かずに返事ができる。** いいねはその場で付けて外せる（`usePhotoLikes`）。いいね済みかは、一覧が
 *   `GET /user/likes` で**1回で**引いた答え（`likedKnown`）を使い、写真ごとに聞きに行かない
 * - コメントは写真の頁のコメントの節へ（Web には一覧の中で打つ欄を置かない。打ちかけの文を失わない頁で打つ）
 * - **送るは写真へのリンクを送るだけ**（共有シート、無ければリンクのコピー）。他人の写真の画像を手にできる道
 *   （保存、ダウンロード、画像ファイルを渡す共有）は作らない（CLAUDE.md「他人の写真は、その人のもの」）
 * - 行きたいは写真の撮影地（`/location/<撮影地>`）を行きたい場所へ（真鍮の旗・`SaveSpotButton` の `icon`）。
 *   撮影地の無い写真には出さない。行きたい場所の一覧は並べる側が1回だけ引いて渡す（`spots`）
 *
 * 写真の上には字を重ねない（いいねの白いハートは写真の下の黒地）。真鍮は旗だけ（黒地の上の合図）
 */
export default function FeedPost({ photo, locale, likedKnown, spots, priority = false }: {
    photo: Photo;
    locale: "ja" | "en";
    /** いいね済みか（一覧が1回で引いた答え）。まだ分からない・引けなかったときは null */
    likedKnown: boolean | null;
    /** 行きたい場所（並べる側が1回だけ引いたもの） */
    spots: SavedSpots;
    /** 先頭の1枚（先に読む） */
    priority?: boolean;
}) {
    usePlaceTable();
    const isJa = locale !== "en";
    const { isAuthenticated, loading: authLoading } = useAuth();
    const { showToast } = useToast();
    const { liked, count, pending, toggle } = usePhotoLikes(photo.id, photo.likes ?? 0, isAuthenticated, authLoading, { knownLiked: likedKnown });
    // いいね済みなのに「0件」と出さない（一覧の数は前に引いた控えで、本人のいいねが入る前のことがある）
    const likeCount = liked ? Math.max(count, 1) : count;
    const hydrated = useAfterHydration();
    const name = photo.displayName || (isJa ? "旅人" : "Traveler");
    const place = (photo.location ?? "").trim();
    const ago = hydrated && photo.createdAt ? relativeTime(photo.createdAt, isJa ? "ja" : "en") : "";
    const caption = captionOf(photo, isJa);
    const comments = typeof photo.commentCount === "number" ? photo.commentCount : 0;
    const alt = photoAltText(photo, locale);
    const href = ROUTES.PHOTO(photo.id);
    const profile = photo.userId ? ROUTES.USER_PROFILE(photo.userId) : null;
    const locationSlug = photo.location ? slugify(photo.location.trim(), "location") : "";

    const onLike = async () => {
        const r = await toggle();
        if (!r.ok && !r.requiresAuth) showToast(r.message ?? (isJa ? "いいねできませんでした。もう一度お試しください。" : "Couldn't like this photo. Please try again."), "error");
    };
    const onSend = async () => {
        // 送るのは写真の頁へのリンクだけ（画像は渡さない）
        const url = `${siteConfig.url}${href}`;
        const result = await shareUrl(url, shortPlace(photo.location) || name, undefined, "photo");
        if (result === "copied") showToast(isJa ? "写真へのリンクをコピーしました" : "Link copied", "success");
        else if (result === "failed") showToast(isJa ? "リンクを送れませんでした。もう一度お試しください。" : "Couldn't share the link. Please try again.", "error");
    };

    const iconBtn = "inline-flex items-center justify-center rounded-full text-white hover:text-white/80 disabled:opacity-60 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent active:scale-95 transition";
    const iconBox = { minWidth: 44, minHeight: 44, touchAction: "manipulation" } as const;
    const icon = { width: 24, height: 24, strokeWidth: 1.8 } as const;

    return (
        <article className="border-b border-line pb-3" data-testid="feed-post" data-photo-id={photo.id}
                 aria-label={isJa ? `${name}の写真` : `Photo by ${name}`}>
            {/* 撮った人の行 */}
            <div className="flex items-center gap-2.5 px-4 sm:px-0" style={{ minHeight: 56 }}>
                <span aria-hidden="true" className="flex-shrink-0 inline-flex items-center justify-center rounded-full bg-surface-3 text-white font-semibold"
                      style={{ width: 36, height: 36, fontSize: "14px" }}>
                    {Array.from(name)[0]}
                </span>
                <span className="flex-1 min-w-0 flex flex-col">
                    {profile
                        ? <Link href={profile} prefetch={false} className="font-semibold text-white truncate hover:underline" style={{ fontSize: "14px", lineHeight: "20px" }}>{name}</Link>
                        : <span className="font-semibold text-white truncate" style={{ fontSize: "14px", lineHeight: "20px" }}>{name}</span>}
                    {place && <span className="text-text-3 truncate" style={{ fontSize: "12px", lineHeight: "16px" }}>{place}</span>}
                </span>
                {ago && <span className="flex-shrink-0 text-text-3" style={{ fontSize: "12px", lineHeight: "16px" }}>{ago}</span>}
            </div>

            {/* 写真（押すと写真の頁）。高さは比で先に取る */}
            <Link href={href} prefetch={false} data-photo-id={photo.id}
                  className="relative block overflow-hidden sm:rounded-sm focus:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent"
                  style={{ aspectRatio: String(feedAspect(photo)), backgroundColor: photo.dominantColor ?? "var(--color-surface)", touchAction: "manipulation" }}>
                {/* 押すと、ここから写真が広がって開く（`PhotoZoomSource`） */}
                <PhotoZoomSource photoId={photo.id}>
                    <Thumb photo={photo} alt={alt} sizes="(min-width: 1024px) 520px, 100vw" cellAspect={feedAspect(photo)}
                           priority={priority} highPriority={priority} />
                </PhotoZoomSource>
            </Link>

            {/* 操作の行（いいね・コメント・送る　…　行きたい） */}
            {/* 当たりは 44・隣の中心は 50 以上離す（人間工学の「必ず」3） */}
            <div className="flex items-center gap-1.5 px-2 sm:px-0 sm:-mx-2.5" style={{ minHeight: 48 }}>
                <button type="button" onClick={() => void onLike()} disabled={pending}
                        aria-pressed={liked} aria-label={isJa ? `いいね ${likeCount}件` : `Like, ${likeCount}`}
                        data-testid="feed-like" className={iconBtn} style={iconBox}>
                    {liked ? <HeartSolid aria-hidden="true" style={icon} /> : <HeartIcon aria-hidden="true" style={icon} />}
                </button>
                <Link href={commentsHref(photo.id)} prefetch={false} data-testid="feed-comment"
                      aria-label={isJa ? "コメント" : "Comment"} className={iconBtn} style={iconBox}>
                    <ChatBubbleOvalLeftIcon aria-hidden="true" style={icon} />
                </Link>
                <button type="button" onClick={() => void onSend()} data-testid="feed-send"
                        aria-label={isJa ? "写真へのリンクを送る" : "Send a link to this photo"} className={iconBtn} style={iconBox}>
                    <PaperAirplaneIcon aria-hidden="true" style={{ ...icon, transform: "rotate(-30deg) translateY(-1px)" }} />
                </button>
                <span className="flex-1" />
                {locationSlug && (
                    <SaveSpotButton slug={locationSlug} name={shortPlace(photo.location) || photo.location!.trim()}
                                    locale={isJa ? "ja" : "en"} variant="icon" spots={spots} />
                )}
            </div>

            {/* いいねの数・説明・コメント */}
            <div className="flex flex-col gap-1 px-4 sm:px-0">
                <p className="m-0 font-semibold text-white tabular-nums" style={{ fontSize: "14px", lineHeight: "20px" }}>
                    {isJa ? `いいね ${likeCount.toLocaleString()}件` : `${likeCount.toLocaleString()} ${likeCount === 1 ? "like" : "likes"}`}
                </p>
                {caption && (
                    <p className="m-0 text-white line-clamp-2 wrap-anywhere" style={{ fontSize: "14px", lineHeight: "20px" }}>
                        <span className="font-semibold mr-2">{name}</span>{caption}
                    </p>
                )}
                {comments > 0 && (
                    <Link href={commentsHref(photo.id)} prefetch={false} className="self-start inline-flex items-center text-text-3 hover:text-white"
                          style={{ minHeight: 44, fontSize: "13px", lineHeight: "18px" }}>
                        {isJa ? `コメント ${comments}件をすべて見る` : `View all ${comments} comments`}
                    </Link>
                )}
            </div>
        </article>
    );
}
