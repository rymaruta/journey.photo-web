"use client";
import React from "react";
import Link from "next/link";
import { MapPinIcon, MusicalNoteIcon, PlayIcon, PauseIcon, ChevronRightIcon, ArrowTopRightOnSquareIcon } from "@heroicons/react/24/outline";
import { useMusic } from "../../music/MusicContext";
import type { Photo, Locale } from "@/lib/data/photos";
import { collectionPath, slugify } from "@/lib/utils/collections";
import { ROUTES, hasPhotoPage } from "../../../lib/routes";
import { CHIP_OFF, CHIP_HIT, CHIP_SIZE } from "../chipStyles";
import ExifSpecs, { buildExifSpecs } from "../ExifSpecs";
import UserAvatar from "../UserAvatar";

type Props = {
    photo: Photo;
    locale: Locale;
    titleText: string;
    paragraphs: string[];
    locationText: string;
    mapHref?: string;
    mapText: string;
    categoryDisplayMap: Record<string, string>;
    /** いいね、保存、共有（`ModalActions`） */
    actions: React.ReactNode;
};

const FOCUS = "focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent";
const CAP = { fontSize: "12px", lineHeight: "16px" } as const;
const FOOT = { fontSize: "13px", lineHeight: "18px" } as const;
const BODY = { fontSize: "15px", lineHeight: "22px" } as const;
/** スマホの1本の並びでの左右の余白。広い画面（640〜1023px）では読みやすい幅で止める */
const COL = "max-lg:px-4 max-lg:w-full max-lg:max-w-[672px] max-lg:mx-auto";

/**
 * 写真の下（PC は右）に出す言葉と操作。
 *
 * **DOM は1つで、並びだけを幅で変える。** スマホは1本の並び（題 → 説明 → 撮った人 → 操作 → 曲 → 撮影情報 →
 * くわしく見る）、PC は右の列に撮った人から、左の写真の下に「くわしく見る」と曲。
 * スマホでは2つの箱を `contents` で消して、中身を同じ並びに混ぜる
 */
export default function ModalCaption({
    photo, locale, titleText, paragraphs, locationText, mapHref, mapText, categoryDisplayMap, actions,
}: Props) {
    const en = locale === "en";
    const category = photo.category ?? "";
    const categoryLabel = categoryDisplayMap[category] ?? category;
    const built = hasPhotoPage(photo.id);
    // 「角島大橋, 山口県」の頭だけを白に寄せ、残りは一段下げる
    const [place, ...area] = locationText.split(/[,、，]/).map((s) => s.trim()).filter(Boolean);
    const comments = typeof photo.commentCount === "number" ? photo.commentCount : 0;
    const commentText = comments > 0 ? (en ? `${comments} ${comments === 1 ? "comment" : "comments"}` : `コメント ${comments}件`) : "";
    const handle = photo.displayName?.trim() ? (photo.uploaderUsername ?? "").trim().replace(/^@+/, "") : "";
    const rights = [
        photo.photographer ? (en ? `Photographer: ${photo.photographer}` : `撮影者: ${photo.photographer}`) : "",
        photo.license ? (en ? `License: ${photo.license}` : `ライセンス: ${photo.license}`) : "",
    ].filter(Boolean).join(en ? ", " : "、");
    const hasAuthor = !!(photo.userId && photo.displayName);

    return (
        <>
            <div className="max-lg:contents lg:col-start-2 lg:row-start-1 lg:row-span-2 lg:flex lg:flex-col lg:min-w-0" data-testid="gallery-modal-caption">
                <div className={`${COL} max-lg:order-1 max-lg:pt-3 ${hasAuthor ? "lg:mt-4" : "lg:pr-14"}`}>
                    {(titleText || categoryLabel) && (
                        <div className="flex items-start justify-between gap-3">
                            {titleText
                                ? <h2 id="modal-title" className="m-0 min-w-0 font-serif font-bold text-white break-words" style={{ fontSize: "26px", lineHeight: "32px" }}>{titleText}</h2>
                                : <span />}
                            {categoryLabel && (built
                                ? <Link href={collectionPath("category", slugify(category, "category"))} prefetch={false}
                                        aria-label={en ? `See photos in ${categoryLabel}` : `カテゴリ「${categoryLabel}」の写真を見る`}
                                        className={`flex-none inline-flex items-center justify-center rounded-full whitespace-nowrap no-underline -mt-0.5 ${CHIP_OFF} ${CHIP_HIT}`} style={CHIP_SIZE}>{categoryLabel}</Link>
                                // まだ頁の無い写真（ビルドの前の新着）は、分類の頁もまだ無いことがあるので字だけ
                                : <span className="flex-none mt-1.5 text-text-3" style={FOOT}>{categoryLabel}</span>)}
                        </div>
                    )}
                    {place && (
                        <div className="flex items-center justify-between gap-3 min-h-[44px]">
                            <p className="m-0 flex items-center gap-1.5 min-w-0 text-text-2" style={FOOT} title={locationText}>
                                <MapPinIcon aria-hidden="true" className="flex-none" style={{ width: 16, height: 16, strokeWidth: 1.6 }} />
                                <span className="min-w-0 break-words">{place}{area.length > 0 && <span className="text-text-3"> {area.join(" ")}</span>}</span>
                            </p>
                            {mapHref && (
                                <a href={mapHref} target="_blank" rel="noopener noreferrer"
                                   aria-label={en
                                       ? `${mapText}: ${place}${/google\./.test(mapHref) ? " (opens Google Maps)" : ""}`
                                       : `${place}を${mapText}${/google\./.test(mapHref) ? "（Google マップを開く）" : ""}`}
                                   className={`flex-none inline-flex items-center gap-1 min-h-[44px] font-semibold text-accent hover:text-accent-strong no-underline transition-colors rounded-md ${FOCUS}`}
                                   style={{ ...FOOT, touchAction: "manipulation" }}>
                                    {mapText}<ArrowTopRightOnSquareIcon aria-hidden="true" style={{ width: 16, height: 16, strokeWidth: 1.6 }} />
                                </a>
                            )}
                        </div>
                    )}
                    {/* 長い URL でも横へ流さない（`break-words`） */}
                    {paragraphs.length > 0 && (
                        <div className="mt-2 lg:mt-1 text-white/90 break-words" style={{ fontSize: "15px", lineHeight: "26px" }} role="note">
                            {paragraphs.map((line, i) => <p key={i} className={i === 0 ? "m-0" : "m-0 mt-2"}>{line}</p>)}
                        </div>
                    )}
                </div>

                {hasAuthor && (
                    <div className={`${COL} max-lg:order-2 max-lg:mt-4 lg:order-first lg:pr-14`}>
                        <Link href={ROUTES.USER_PROFILE(photo.userId!)} prefetch={false}
                              className={`flex items-center gap-3 min-h-[44px] w-fit max-w-full no-underline rounded-md ${FOCUS}`} style={{ touchAction: "manipulation" }}>
                            <UserAvatar userId={photo.userId!} name={photo.displayName!} className="w-10 h-10 flex-none" iconClassName="w-5 h-5" />
                            <span className="flex flex-col min-w-0">
                                {/* 表示名は長いことがある（サーバーは100文字まで通す）。折り返して横へ流さない */}
                                <span className="font-semibold text-white break-words" style={BODY}>{photo.displayName}</span>
                                {handle && <span className="text-text-3 truncate" style={CAP}>@{handle}</span>}
                            </span>
                        </Link>
                    </div>
                )}

                <div className={`${COL} max-lg:order-3 mt-5 lg:mt-4`}>{actions}</div>

                <div className={`${COL} max-lg:order-5 mt-8 lg:mt-5`}>
                    <ExifSpecs specs={buildExifSpecs(photo.exif, locale)} locale={locale} />
                    {rights && <p className="m-0 mt-3 text-text-3 break-words" style={CAP}>{rights}</p>}
                </div>
            </div>

            <div className="max-lg:contents lg:col-start-1 lg:row-start-2 lg:min-w-0 lg:mt-3" data-testid="gallery-modal-more">
                {/* 写真の頁へ。**まだ頁の無い写真（ビルドの前の新着）では出さない**——`ROUTES.PHOTO` が `/?photo=<id>`（いま開いて
                    いるこの画面）を返すので、押しても何も起きない。コメントの数だけは残す */}
                {built ? (
                    <div className={`${COL} max-lg:order-6 max-lg:mt-6`}>
                        <Link href={ROUTES.PHOTO(photo.id)} prefetch={false}
                              className={`flex items-center justify-between gap-3 min-h-[48px] border-t border-line text-white no-underline hover:text-white/80 ${FOCUS}`} style={{ touchAction: "manipulation" }}>
                            <span className="font-semibold" style={BODY}>{en ? "See this photo in full" : "この写真をくわしく見る"}</span>
                            <span className="flex items-center gap-1.5 text-text-2" style={FOOT}>
                                {commentText}<ChevronRightIcon aria-hidden="true" style={{ width: 16, height: 16, strokeWidth: 1.6 }} />
                            </span>
                        </Link>
                    </div>
                ) : commentText && (
                    <p className={`${COL} max-lg:order-6 m-0 mt-6 lg:mt-3 text-text-2`} style={FOOT}>{commentText}</p>
                )}
                <div className="max-lg:contents lg:flex lg:items-center lg:gap-6 lg:mt-2">
                    {photo.song && <ModalSong photo={photo} locale={locale} />}
                    <p className="m-0 flex-none max-lg:hidden text-text-3" style={CAP}>
                        {en ? <>Press ? on your keyboard<br />to see the controls.</> : <>キーボードの ? を押すと、<br />操作の手引きが出ます。</>}
                    </p>
                </div>
            </div>
        </>
    );
}

/** この写真の曲。画面を閉じても下の小さい再生の帯で流れ続ける */
function ModalSong({ photo, locale }: { photo: Photo; locale: Locale }) {
    const en = locale === "en";
    const music = useMusic();
    const song = photo.song!;
    const key = `photo:${photo.id}`;
    const playing = music.queueKey === key && music.playing;
    const Icon = playing ? PauseIcon : PlayIcon;
    return (
        <div className={`${COL} max-lg:order-4 max-lg:mt-4 lg:flex-1 lg:min-w-0`}>
            <div className="flex items-center gap-3 p-2 pl-3 rounded-2xl bg-surface ring-1 ring-inset ring-line">
                <span className="flex-none inline-flex items-center justify-center w-10 h-10 rounded-lg bg-surface-2 text-accent">
                    <MusicalNoteIcon aria-hidden="true" style={{ width: 20, height: 20, strokeWidth: 1.6 }} />
                </span>
                <div className="flex-1 min-w-0">
                    <p className="m-0 text-text-3" style={CAP}>{en ? "Music for this photo" : "この写真の曲"}</p>
                    <p className="m-0 truncate font-semibold text-white" style={FOOT}>
                        {song.title}{song.artist && <span className="ml-3 font-normal text-text-2">{song.artist}</span>}
                    </p>
                </div>
                <button type="button" onClick={() => music.play(key, [song], 0, en ? "Music for this photo" : "この写真の曲")}
                        aria-label={playing ? (en ? "Pause" : "一時停止する") : (en ? "Play" : "再生する")}
                        className={`flex-none inline-flex items-center justify-center w-[44px] h-[44px] rounded-full text-white hover:bg-white/10 ${FOCUS}`} style={{ touchAction: "manipulation" }}>
                    <Icon aria-hidden="true" style={{ width: 20, height: 20, strokeWidth: 1.6 }} />
                </button>
            </div>
        </div>
    );
}
