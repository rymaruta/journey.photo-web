"use client";

import React from "react";
import Link from "next/link";
import {
    ArrowTopRightOnSquareIcon, ChevronRightIcon, MapPinIcon, MusicalNoteIcon, PauseIcon, PlayIcon,
} from "@heroicons/react/24/outline";
import { useMusic } from "../../music/MusicContext";
import type { Photo, Locale } from "@/lib/data/photos";
import { ROUTES, hasPhotoPage } from "../../../lib/routes";
import { collectionPath, slugify } from "../../../lib/utils/collections";
import { placeNameAndRegion } from "../../../lib/utils/metaPlace";
import { usePlaceTable } from "../../../lib/hooks/usePlaceTable";
import ExifSpecs from "../ExifSpecs";
import UserAvatar from "../UserAvatar";
import { CARD } from "../rowStyles";
import { CHIP_HIT, CHIP_OFF, CHIP_SIZE } from "../chipStyles";

const FOCUS = "focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent";

/** 撮った人（顔 40・名前 15・@名 12）。値が無ければ出さない */
export function ModalAuthor({ photo }: { photo: Photo }) {
    if (!photo.userId || !photo.displayName) return null;
    return (
        <Link href={ROUTES.USER_PROFILE(photo.userId)} prefetch={false}
              className={`group flex min-h-[44px] min-w-0 flex-1 items-center gap-3 rounded-md no-underline ${FOCUS}`} style={{ touchAction: "manipulation" }}>
            <UserAvatar userId={photo.userId} name={photo.displayName} className="h-10 w-10 flex-shrink-0" />
            <span className="flex min-w-0 flex-col">
                <span className="line-clamp-2 break-words text-base font-semibold text-white group-hover:text-white/80 transition-colors">{photo.displayName}</span>
                {photo.uploaderUsername && <span className="truncate text-xs text-text-3">@{photo.uploaderUsername}</span>}
            </span>
        </Link>
    );
}

/** 「この写真の曲」。押すとミニプレイヤーで鳴り、閉じても流れ続ける */
export function ModalSong({ photo, locale }: { photo: Photo; locale: Locale }) {
    const music = useMusic();
    const song = photo.song;
    if (!song) return null;
    const en = locale === "en";
    const label = en ? "Song for this photo" : "この写真の曲";
    const queue = `photo:${photo.id}`;
    const playing = music.queueKey === queue && music.playing;
    return (
        <div className={`flex min-w-0 flex-1 items-center gap-3 py-2 pl-3 pr-2 ${CARD}`} data-testid="modal-song">
            <span className="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-lg bg-surface-2 text-accent">
                <MusicalNoteIcon aria-hidden="true" className="h-5 w-5" />
            </span>
            <div className="min-w-0 flex-1">
                <p className="m-0 text-xs text-text-3">{label}</p>
                <p className="m-0 flex gap-3 text-sm text-text-2">
                    <span className="truncate font-semibold text-white">{song.title}</span>
                    {song.artist && <span className="truncate">{song.artist}</span>}
                </p>
            </div>
            <button type="button" onClick={() => music.play(queue, [song], 0, label)}
                    aria-label={playing ? (en ? "Pause" : "一時停止する") : (en ? "Play" : "再生する")}
                    className={`inline-flex h-11 w-11 flex-shrink-0 items-center justify-center rounded-full text-white hover:bg-white/10 transition-colors ${FOCUS}`}>
                {playing ? <PauseIcon aria-hidden="true" className="h-5 w-5" /> : <PlayIcon aria-hidden="true" className="h-5 w-5" />}
            </button>
        </div>
    );
}

/**
 * 「この写真をくわしく見る」の行。**まだ頁の無い写真（公開してから作り直しが終わるまで）では、行き先を出さない**
 * ——`ROUTES.PHOTO` は `/?photo=<id>` に落ちるが、それはいま開いているこの画面なので、押しても何も起きない。
 * コメントの数だけは残す
 */
export function ModalMoreLink({ photo, locale }: { photo: Photo; locale: Locale }) {
    const en = locale === "en";
    const n = photo.commentCount ?? 0;
    const comments = n > 0 && (en ? <>{n} comments</> : <>コメント {n}件</>);
    if (!hasPhotoPage(photo.id)) return comments ? <p className="m-0 border-t border-line pt-3 text-sm text-text-2 tabular-nums">{comments}</p> : null;
    return (
        <Link href={ROUTES.PHOTO(photo.id)} prefetch={false}
              className={`flex min-h-[48px] items-center justify-between gap-3 border-t border-line text-white no-underline hover:text-white/80 transition-colors ${FOCUS} focus-visible:ring-inset`} style={{ touchAction: "manipulation" }}>
            <span className="text-base font-semibold">{en ? "See this photo in detail" : "この写真をくわしく見る"}</span>
            <span className="flex items-center gap-1.5 text-sm text-text-2 tabular-nums">
                {comments && <span>{comments}</span>}
                <ChevronRightIcon aria-hidden="true" className="h-4 w-4" />
            </span>
        </Link>
    );
}

type Props = {
    photo: Photo;
    locale: Locale;
    /** 見える題。空なら題を出さない */
    titleText: string;
    paragraphs: string[];
    locationText: string;
    mapHref?: string;
    /** 開く先の地図の名前（読み上げの名前に入れる） */
    mapProvider?: "google" | "osm";
    mapText: string;
    categoryDisplayMap: Record<string, string>;
    /** いいね、保存、共有（`ModalActions`） */
    actions?: React.ReactNode;
    /** PC の形。撮った人・曲・くわしく見るは、呼ぶ側が別の場所に置く */
    wide?: boolean;
};

/** 写真のモーダルの文章の側（板 Home_modal_pc の右の列・Home_modal_sp の写真の下） */
export default function ModalCaption({
    photo, locale, titleText, paragraphs, locationText, mapHref, mapProvider = "google", mapText,
    categoryDisplayMap, actions, wide = false,
}: Props) {
    usePlaceTable();
    const en = locale === "en";
    const category = categoryDisplayMap[photo.category ?? ""] ?? (photo.category ?? "");
    const place = placeNameAndRegion(locationText);
    const mapName = mapProvider === "osm" ? "OpenStreetMap" : (en ? "Google Maps" : "Google マップ");
    const chip = `${CHIP_HIT} inline-flex flex-shrink-0 items-center rounded-full no-underline ${CHIP_OFF} transition-colors`;
    const credit = [
        photo.photographer && (en ? `Photographer: ${photo.photographer}` : `撮影者: ${photo.photographer}`),
        photo.license && (en ? `License: ${photo.license}` : `ライセンス: ${photo.license}`),
    ].filter(Boolean).join(en ? ", " : "、");
    const hasAuthor = !!(photo.userId && photo.displayName);

    return (
        <div data-testid="modal-caption">
            {(titleText || category) && (
                <div className="flex items-start justify-between gap-3">
                    {titleText && <h2 className="m-0 min-w-0 font-serif text-3xl font-bold text-white break-words">{titleText}</h2>}
                    {/* 分類の一覧はサイトを作り直したときに出来る。まだ頁の無い写真では行き先が無いことがあるので、字だけにする */}
                    {category && (hasPhotoPage(photo.id) ? (
                        <Link href={collectionPath("category", slugify(photo.category!, "category"))} prefetch={false}
                              aria-label={en ? `See ${category} photos` : `カテゴリ「${category}」の写真を見る`}
                              className={`${chip} -mt-0.5`} style={{ ...CHIP_SIZE, touchAction: "manipulation" }}>
                            {category}
                        </Link>
                    ) : <span className="mt-1 flex-shrink-0 text-sm text-text-2">{category}</span>)}
                </div>
            )}

            {place.name && (
                <div className="flex min-h-[44px] items-center justify-between gap-3">
                    <p className="m-0 flex min-w-0 items-start gap-1.5 text-sm text-text-2">
                        <MapPinIcon aria-hidden="true" className="mt-px h-4 w-4 flex-shrink-0" />
                        <span className="flex min-w-0 flex-wrap gap-x-[6px]">
                            <span className="min-w-0 break-words">{place.name}</span>
                            {place.region && <span className="text-text-3">{place.region}</span>}
                        </span>
                    </p>
                    {mapHref && (
                        <a href={mapHref} target="_blank" rel="noopener noreferrer"
                           aria-label={en ? `${mapText}: ${place.name} (opens ${mapName})` : `${place.name}を${mapText}（${mapName} を開く）`}
                           className={`inline-flex min-h-[44px] flex-shrink-0 items-center gap-1 text-sm font-semibold text-accent no-underline hover:text-accent-strong transition-colors rounded-sm ${FOCUS}`}>
                            {mapText}
                            <ArrowTopRightOnSquareIcon aria-hidden="true" className="h-4 w-4" />
                        </a>
                    )}
                </div>
            )}

            {paragraphs.length > 0 && (
                <div className="mt-2 lg:mt-1 flex flex-col gap-3 break-words text-base text-[#e6e6e6]" role="note" style={{ lineHeight: "26px" }}>
                    {paragraphs.map((line, i) => <p key={i} className="m-0">{line}</p>)}
                </div>
            )}

            {!wide && hasAuthor && <div className="mt-4 flex"><ModalAuthor photo={photo} /></div>}

            {actions && <div className="mt-5 lg:mt-4">{actions}</div>}

            {!wide && photo.song && <div className="mt-4 flex"><ModalSong photo={photo} locale={locale} /></div>}

            {/* 撮影情報。**機種名はリンクにしない**——頁がまだ無い写真もここに出るので、機材の一覧も無いことがある */}
            <div className="mt-8 empty:hidden lg:mt-5"><ExifSpecs exif={photo.exif} locale={locale} /></div>

            {/* 撮影者とライセンス（写真の出どころ。値があれば必ず出す） */}
            {credit && <p className="m-0 mt-3 text-xs text-text-3 break-words" data-testid="modal-credit">{credit}</p>}

            {!wide && <div className="mt-6 empty:hidden"><ModalMoreLink photo={photo} locale={locale} /></div>}
        </div>
    );
}
