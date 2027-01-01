"use client";

import { usablePhotoRows } from "../../lib/utils/apiRows";
import { sanitizeProfile } from "../../lib/utils/profileShape";
import React, { useEffect, useLayoutEffect, useState, useMemo, useCallback, useRef } from "react";
import Thumb from "../components/Thumb";
import { MultiMark, ROW_BLEED, useRowCells, type RowCell } from "../components/PhotoRows";
import { PROFILE_ROWS } from "../components/gridSizes";
import { ROW_ITEM, ROW_LIST } from "../../lib/utils/photoRows";
import { PhotoZoomSource } from "../components/PhotoZoom";
import Link from "next/link";
import { ChevronLeftIcon, EllipsisHorizontalIcon, GlobeAltIcon, EyeSlashIcon, LinkIcon, PencilSquareIcon, PlusIcon, PhotoIcon as PhotoStackIcon, ChatBubbleOvalLeftIcon, MusicalNoteIcon, ChevronDownIcon, QrCodeIcon, NoSymbolIcon, TrashIcon, BookmarkIcon } from "@heroicons/react/24/outline";
import { arrangedForProfile } from "../../lib/utils/photoOrder";
import { parseMusicEmbed, musicServiceLabel } from "../../lib/utils/music";
import { swipeDirection, stepInList } from "../../lib/utils/swipe";
import { nextTabIndex } from "../../lib/utils/tabKeys";
import { routeCoordinates, connectKm, countriesInOrder, firstYear } from "../../lib/utils/travelRoute";
import TravelRecord from "./TravelRecord";
import { TripShelfList, ProfileTripsLine } from "./TripShelf";
import { profileTripPhotos, shelfTrips } from "../../lib/utils/tripBook";
import { hapticTap } from "../../lib/utils/haptics";
import MusicCard from "../components/MusicCard";
import FollowButton, { FollowAction } from "../components/FollowButton";
import { HeartIcon, StarIcon, UserGroupIcon, LockClosedIcon } from "@heroicons/react/24/solid";
import { StarIcon as StarIconOutline } from "@heroicons/react/24/outline";
import { useLocale } from "../i18n/context";
import { useToast } from "../../lib/hooks/useToast";
import type { Photo } from "@/lib/data/photos";
import { fallbackPhotoTitle } from "@/lib/utils/photoTitle";
import { photoAltText } from "@/lib/utils/photoAlt";
import { usePlaceTable } from "@/lib/hooks/usePlaceTable";
import { HIT_44, HIT_44_AREA } from "../components/chipStyles";
import { log } from "../../lib/utils/log";
// **公開ページ**（サイトマップに載る）なので、未ログインの訪問者にも描かれる。
// 薄い入口から引いて、端末に痕跡が無ければ認証 SDK を読み込まない
import { getCurrentSession } from "../../lib/auth/session";
import { noteFollowSevered } from "../../lib/hooks/useFollow";
import { copyToClipboard, shareToTwitter, shareToLine } from "../../lib/utils/share";
import { publicFetch, userFetch, userPublicFetch, readApiError, sessionErrorMessage } from "../../lib/utils/api";
import { useEscapeKey } from "../../lib/hooks/useEscapeKey";
import { useFocusTrap } from "../../lib/hooks/useFocusTrap";
import { ROUTES } from "../../lib/routes";
import { toastWithStaticPage } from "../../lib/utils/staticPage";
import UserAvatar from "../components/UserAvatar";
import { EmptyState, LoadingState, STATE_RETRY_CLASS } from "../components/StateViews";
import ProfileCover, { COVER_HEADER_PAD, CoverFrame, coverIsMissing, profileCoverUrl } from "../components/ProfileCover";
import ProfileHandleLine from "../components/ProfileHandleLine";
import { STAT_NUMBER_PX, STAT_LABEL_PX, STAT_NUMBER_CLASS, STAT_LABEL_CLASS, STAT_CELL_CLASS } from "../components/statCellStyle";
import PostSheet from "../components/PostSheet";
import dynamic from "next/dynamic";
import DeleteConfirmModal from "../components/DeleteConfirmModal";
import HighlightsRow from "../components/stories/HighlightsRow";
import PHOTOS_JSON from "../data/photos.json";
import VerifiedBadge from "../components/VerifiedBadge";
import EarlyMemberMark from "../components/EarlyMemberMark";
import { ProMark, NameBadge, MedalsButton } from "../components/ProfileNameMarks";
import type { BadgeKey, BadgeMap, ProMarkStyle } from "../../lib/data/badges";
import { readAudience } from "../../lib/utils/audience";
import { isDaily, photoHref, popularForProfile } from "../../lib/utils/photoKind";
import { fetchDailyOf, NO_DAILY } from "../../lib/utils/dailyFeed";
import { TAB_ON, TAB_OFF, TAB_BASE } from "../components/tabStyles";
import { useReturnState } from "../../lib/hooks/useReturnState";
import ProfileColorRing from "../components/ProfileColorRing";
import { GLASS_BTN, GLASS_ICON_STYLE } from "../components/buttonStyles";
import { UGC_LINK_REL } from "@/lib/utils/linkRel";

type SongEntry = {
    title: string;
    artist?: string;
    artwork?: string;
    previewUrl: string;
    trackUrl?: string;
    /** 「好きな部分」＝試聴の中で鳴らし始める位置（秒・1〜29）。無ければ頭から */
    startSec?: number;
    /** フル尺で聴く YouTube の動画の ID と流し始め（秒）。マイページの曲だけ（2026-12-16 owner） */
    youtubeId?: string;
    youtubeStart?: number;
};

type UserProfile = {
    userId: string;
    username?: string;
    displayName?: string;
    bio?: string;
    website?: string;
    songUrl?: string;
    songStart?: number;
    songEnd?: number;
    songTitle?: string;
    songArtist?: string;
    songArtwork?: string;
    songPreviewUrl?: string;
    songTrackUrl?: string;
    songs?: SongEntry[];
    tripTitles?: Record<string, string>;
    tripCovers?: Record<string, string>;
    tripSongs?: Record<string, SongEntry>;
    themeColor?: string;
    statusText?: string;
    /** 居住地（公開プロフィールに載る・`ProfileHandleLine`） */
    homeLocation?: string;
    pinnedPhotoIds?: string[];
    /** 認証済みの印。立てられるのは運営だけ（`scripts/set-verified.js`） */
    verified?: boolean;
    /** 手に入れたメダル（サーバーが数える・`api-user/src/badges.ts`） */
    badges?: BadgeMap;
    /** 名前の横に出すメダル。持っている鍵だけ（`sanitizeProfile` が落とす） */
    displayBadge?: BadgeKey;
    /** Pro（サポーター）か。Web では何も売らない——立っている人に印を出すだけ */
    pro?: boolean;
    proMarkStyle?: ProMarkStyle;
    /**
     * 特別な乗車券の券面を見せてよいか（いま Pro か。印を外しても変わらない・サーバーの
     * `toPublicProfile` の注記）。Web は使わない——iOS のすれちがいの券面の判定用
     */
    passFace?: boolean;
    /** 初期メンバーの印を名前の横に出すか（サーバーが決めた結果。`EarlyMemberMark`） */
    earlyMark?: boolean;
};


// 地図は window 依存のため SSG では読み込まない

/**
 * ストーリーの一覧。**遅延読み込みにする**（重い部品で、訪問者には描かない）。
 * 読み込みが済む前に選んだファイルは `storyHandoff` が預かる
 */
const StoriesBar = dynamic(() => import("../components/stories/StoriesBar"), { ssr: false });

/**
 * 札の並び（2026-12-31 owner）。**中身の無い札は出さない**。本棚（旅の一冊の棚）は本人だけで、いつも出す。
 * 旅の写真が無く日常だけの人は、「投稿」にそのまま日常を並べる
 */
const TAB_LABELS = {
    posts: { ja: "投稿", en: "Posts" },
    daily: { ja: "日常", en: "Daily" },
    popular: { ja: "人気", en: "Popular" },
    trips: { ja: "本棚", en: "Bookshelf" },
} as const;
type TabKey = keyof typeof TAB_LABELS;
const ALL_TABS = Object.keys(TAB_LABELS) as TabKey[];
/** 開いている札の控えの鍵（同じタブの中だけ・`useReturnState`） */
const PROFILE_TAB_KEY = "profile:tab";

const PROFILE_PRIORITY_THUMBS = 3;

/**
 * 写真タイルの読み上げ用の名前。
 * 🔴 **`alt` 任せにしない**——サムネの読み込みが落ちると `<img>` ごと差し替わり、リンクの名前が消える。
 * いいねの数も名前に入れる（ホバーの帯は `aria-hidden`）
 */
export function photoCardLabel(title: string, likeCount: number, locale: string): string {
    const en = locale === "en";
    const base = title ? (en ? `Open ${title}` : `${title} を開く`) : (en ? "Open photo" : "写真を開く");
    if (!(likeCount > 0)) return base;
    return en ? `${base} (${likeCount} likes)` : `${base}（いいね ${likeCount}）`;
}

/** 段の中の札は、写真のリンクの焦点の輪を枠の外に出す（枠の中だと写真の下に隠れる） */
const CELL_FOCUS = "has-[>a:first-child:focus-visible]:z-10 has-[>a:first-child:focus-visible]:ring-2 has-[>a:first-child:focus-visible]:ring-accent";

/** テストから直に描く（`__tests__/photoCardTitle.test.tsx`） */
export function PhotoCard({ photo, locale, isOwner, onTogglePublish, pinned = false, onTogglePin, coverSelected = false, onSetCover, priority = false, onDelete, cell, lead = false, showLikes = true }: {
    photo: Photo;
    locale: string;
    isOwner: boolean;
    onTogglePublish?: (id: string, published: boolean) => void;
    pinned?: boolean;
    onTogglePin?: (id: string, pin: boolean) => void;
    coverSelected?: boolean;
    onSetCover?: (id: string) => void;
    priority?: boolean;
    /** **消す本人にだけ渡す。** 取り消せない操作なので、共有の `DeleteConfirmModal` を必ず挟む */
    onDelete?: (photo: Photo) => void;
    /** 切らずに高さをそろえた段の中の幅と枠（投稿、日常）。無ければ 4:5 の枠に敷き詰める（人気） */
    cell?: RowCell;
    /** 2段2列の大きい1枚（「人気」の1枚目） */
    lead?: boolean;
    /** いいねの数を出すか（「人気」では出さない・2026-12-31 owner） */
    showLikes?: boolean;
}) {
    usePlaceTable();
    // 旧い「無題」は題として扱わない（空なら `photoCardLabel` が「写真を開く」に落とす）
    // 2026-12-21 判断: alt と名前は写真の頁と同じ `photoAltText`（題（撮影地）→ 撮影地 → 「写真」）。題の無い写真でも
    // 撮影地があれば名前に出す。何も無いときの決まり文句（「写真」）だけは名前に入れず「写真を開く」に任せる
    const loc = locale === "en" ? "en" : "ja";
    const altText = photoAltText(photo, loc);
    const title = altText === fallbackPhotoTitle(undefined, loc) ? "" : altText;
    const isHidden = photo.published === false;
    // **公開範囲を絞った写真の印**（持ち主の一覧にだけ来る）。絞った写真はウェブサイトに
    // 載らないので、印が無いと「なぜトップに無いのか」が分からない
    const audience = readAudience((photo as { audience?: unknown }).audience);
    const audienceLabel = audience === "followers"
        ? (locale === "en" ? "Followers" : "フォロワーのみ")
        : audience === "closeFriends"
            ? (locale === "en" ? "Close friends" : "親しい友達")
            : null;

    const likeCount = showLikes && typeof photo.likes === "number" && photo.likes > 0 ? photo.likes : 0;
    // 複数枚の印。**壊れた要素は数えない**（「1/3」と出して開くと2枚、を作らない）
    const extraCount = Array.isArray(photo.extraImages)
        ? photo.extraImages.filter((i) => typeof i?.src === "string" && !!i.src).length
        : 0;

    return (
        <div className={`relative overflow-hidden group ${cell ? `${ROW_ITEM} ${CELL_FOCUS}` : lead ? "col-span-2 row-span-2" : ""}`}
             style={cell ? { ...cell.style, aspectRatio: String(Number(cell.frame.toFixed(4))) } : { paddingTop: "125%" }}>
            {/* **先読みしない。** 一覧で何本も出るリンクなので、画面に入るたびに
                行き先の RSC の控え（`no-cache` 配信）を落とし直す。理由と実測は
                `app/components/GalleryGrid.tsx` のカードのコメントに書いた */}
            <Link
                href={photoHref(photo)}
                prefetch={false}
                /** 🔴 名前を `alt` 任せにしない（`photoCardLabel`） */
                aria-label={`${photoCardLabel(title, likeCount, locale)}${audienceLabel ? (locale === "en" ? ` (${audienceLabel})` : `（${audienceLabel}）`) : ""}`}
                className={`absolute inset-0 overflow-hidden bg-surface focus:outline-none focus-visible:ring-2 focus-visible:ring-white/40 ${isHidden ? "opacity-40" : ""}`}
                style={photo.dominantColor ? { backgroundColor: photo.dominantColor } : undefined}
            >
                {/* Thumb が AVIF/256・blur-up・エラー表示まで内包する。押すと、この場所から写真が広がって開く */}
                <PhotoZoomSource photoId={photo.id}>
                    <Thumb
                        photo={photo}
                        alt={altText}
                        sizes={cell?.sizes ?? (lead ? "(max-width:1024px) 66vw, 600px" : "(max-width:640px) 33vw, (max-width:1024px) 33vw, 340px")}
                        cellAspect={cell?.exact ? cell.frame : undefined}
                        priority={priority}
                        className={`transition-transform duration-300 group-hover:scale-[1.04] ${cell && !cell.exact ? "object-contain!" : ""}`}
                    />
                </PhotoZoomSource>
                {/* 持ち主の一覧は右上に「非公開にする」があるので、縦の真ん中に置く */}
                {extraCount > 0 && <MultiMark className={isOwner ? "top-1/2 -mt-[9px]" : undefined} />}
                {/* **絵だけの小さな丸で、削除ボタンの上に積む**（四隅は持ち主のボタンで埋まっている）。
                    星は使わない——ピン留めのボタンと見分けられない。親しい友達は鍵、フォロワーのみは人 */}
                {audienceLabel && (
                    <span className="absolute left-1.5 inline-flex items-center justify-center rounded-full bg-black/60 backdrop-blur-sm text-white pointer-events-none"
                          style={{ top: "50%", marginTop: -11, width: 22, height: 22 }}
                          title={audienceLabel}
                          aria-hidden="true">
                        {audience === "closeFriends"
                            ? <LockClosedIcon className="w-3.5 h-3.5" />
                            : <UserGroupIcon className="w-3.5 h-3.5" />}
                    </span>
                )}
                {/* ホバー: いいね数オーバーレイ。
                    **読み上げからは外す**（`aria-hidden`）——この数は上の
                    `aria-label` に入れてあるので、外さないと二重に読まれる。
                    そもそもホバーでしか見えない飾りで、すぐ上の複数枚の印も
                    同じ理由で外してある */}
                {likeCount > 0 && (
                    <div aria-hidden="true" className="absolute inset-0 flex items-center justify-center gap-1.5 bg-black/40 opacity-0 group-hover:opacity-100 transition-opacity">
                        <HeartIcon className="w-5 h-5 text-white" />
                        <span className="text-white font-semibold text-sm tabular-nums">{likeCount}</span>
                    </div>
                )}
            </Link>

            {/* 2026-12-21 判断: 四隅の持ち主の道具（ピン、公開、カバーか編集、削除）は、見た目の丸（約28px）のまま
                押せる所だけ 44（`HIT_44_AREA`。もう absolute で置いてあるので relative は足さない）。タイルの端では少し切れる */}
            {/* ピン留め: オーナーはトグル、訪問者にはバッジ */}
            {isOwner && onTogglePin ? (
                <button
                    onClick={(e) => { e.preventDefault(); onTogglePin(photo.id, !pinned); }}
                    className={`absolute top-1.5 left-1.5 p-1.5 rounded-full transition-colors z-10 ${HIT_44_AREA} ${
                        pinned
                            ? "bg-primary text-ink"
                            : OWNER_CHIP_IDLE
                    }`}
                    title={pinned ? (locale === "en" ? "Unpin" : "ピン留め解除") : (locale === "en" ? "Pin to top" : "先頭にピン留め")}
                    // `title` はタッチでは読めない（ツールチップが出ない）
                    aria-label={pinned ? (locale === "en" ? "Unpin" : "ピン留め解除") : (locale === "en" ? "Pin to top" : "先頭にピン留め")}
                >
                    {pinned ? <StarIcon className="w-4 h-4" /> : <StarIconOutline className="w-4 h-4" />}
                </button>
            ) : pinned ? (
                <span className="absolute top-1.5 left-1.5 p-1 rounded-full bg-black/50 text-white z-10 pointer-events-none">
                    <StarIcon className="w-3.5 h-3.5" />
                </span>
            ) : null}

            {/* 自分のプロフィール: 公開/非公開トグル */}
            {isOwner && (
                <button
                    // **`isHidden` をそのまま渡す**（`publish` の意味で）。
                    // `!isHidden` だと「いまの状態を送り直す」ことになり、
                    // 公開中の写真の「非公開にする」で `published: true` が飛んで
                    // 何も変わらないまま「公開しました」と出ていた（実測）
                    onClick={(e) => { e.preventDefault(); onTogglePublish?.(photo.id, isHidden); }}
                    className={`absolute top-1.5 right-1.5 p-1.5 rounded-full transition-colors z-10 ${HIT_44_AREA} ${
                        isHidden
                            ? "bg-black/80 text-white/80 hover:bg-black"
                            : OWNER_CHIP_IDLE
                    }`}
                    title={isHidden ? (locale === "en" ? "Show" : "公開する") : (locale === "en" ? "Hide" : "非公開にする")}
                    aria-label={isHidden ? (locale === "en" ? "Show" : "公開する") : (locale === "en" ? "Hide" : "非公開にする")}
                >
                    <EyeSlashIcon className="w-4 h-4" />
                </button>
            )}

            {/* 旅アルバムのカバー選択（オーナーのみ・右下） */}
            {isOwner && onSetCover && (
                <button
                    onClick={(e) => { e.preventDefault(); onSetCover(photo.id); }}
                    className={`absolute bottom-1.5 right-1.5 p-1.5 rounded-full transition-colors z-10 ${HIT_44_AREA} ${
                        coverSelected
                            ? "bg-primary text-ink"
                            : OWNER_CHIP_IDLE
                    }`}
                    aria-label={coverSelected
                        ? (locale === "en" ? "Cover (tap to reset)" : "カバー中（タップで自動に戻す）")
                        : (locale === "en" ? "Use as cover" : "この写真をカバーにする")}
                    title={coverSelected
                        ? (locale === "en" ? "Cover (tap to reset)" : "カバー中（タップで自動に戻す）")
                        : (locale === "en" ? "Use as cover" : "この写真をカバーにする")}
                >
                    <PhotoStackIcon className="w-4 h-4" />
                </button>
            )}

            {/* 編集（オーナーのみ・右下）。`isOwner` だけで出す（投稿と年表のどちらの格子にも付く）。
                カバー選択中は右下が埋まっているので出さない。
                **削除の隣に置かない**——取り消せない操作の隣だと、誤タップの行き先が変わる */}
            {isOwner && !onSetCover && (
                <Link
                    href={ROUTES.EDIT(photo.id)}
                    // 一覧で何本も出るリンク。行き先の控えを落とし直さない
                    // （カードのリンクと同じ理由）
                    prefetch={false}
                    className={`absolute bottom-1.5 right-1.5 p-1.5 rounded-full transition-colors z-10 ${HIT_44_AREA} ${OWNER_CHIP_IDLE}`}
                    aria-label={locale === "en" ? "Edit this photo" : "この写真を編集"}
                    title={locale === "en" ? "Edit this photo" : "この写真を編集"}
                >
                    <PencilSquareIcon className="w-4 h-4" />
                </Link>
            )}

            {/* 削除（オーナーのみ・左下）。**押しただけでは消えない**——確認シートを挟む */}
            {isOwner && onDelete && (
                <button
                    onClick={(e) => { e.preventDefault(); onDelete(photo); }}
                    className={`absolute bottom-1.5 left-1.5 p-1.5 rounded-full transition-colors z-10 hover:text-danger ${HIT_44_AREA} ${OWNER_CHIP_IDLE}`}
                    aria-label={locale === "en" ? "Delete this photo" : "この写真を削除"}
                    title={locale === "en" ? "Delete this photo" : "この写真を削除"}
                >
                    <TrashIcon className="w-4 h-4" />
                </button>
            )}

            {/* 非公開バッジ。四隅は持ち主のボタンなので真ん中に置く（段の細い札では、下の段に並べると編集のボタンに重なる） */}
            {isOwner && isHidden && (
                <div className="absolute top-1/2 left-1/2 -translate-1/2 whitespace-nowrap px-1.5 py-0.5 bg-black/80 rounded text-xs text-white/70 pointer-events-none">
                    {locale === "en" ? "Hidden" : "非公開"}
                </div>
            )}
        </div>
    );
}

/**
 * オーナー専用の小さなボタンの未選択時の見た目。**`hover:` だけだとタッチ端末では永久に透明**
 * （見えないボタンが写真の上に乗る）ので、指で触る端末では最初から薄く見せる
 */
const OWNER_CHIP_IDLE =
    "bg-black/0 text-white/0 hover:bg-black/60 hover:text-white/80"
    + " [@media(hover:none)]:bg-black/45 [@media(hover:none)]:text-white/70";

// 旅アルバムのカード。カバー写真 + タイトル + 期間/枚数/距離。タップで写真を展開。
// オーナーは展開時に旅の名前を編集できる（カスタム名はプロフィールに保存され全員に見える）。
// /users/<id>（静的生成・OGP付き）と /users?id=<id>（新規ユーザー向けフォールバック）の
// 両方から使われる。
/**
 * @param initialBio ビルド時に分かっている自己紹介（`/users/<id>` の静的生成だけが渡す）。JS が走る前の本文に出す
 * @param initialUsername 同じくユーザー名（`@` 無し）。「<ユーザー名> journey photo」で探されたときに当たるように
 * @param initialWebsite 同じくサイトの URL。あとから1行増えると、写真の一覧が下がる
 */
export default function UserProfileClient({ userId, initialBio, initialUsername, initialWebsite }: { userId: string; initialBio?: string; initialUsername?: string; initialWebsite?: string }) {
    const { locale } = useLocale();
    const { showToast } = useToast();

    // ビルド時 JSON から同期的に初期表示（API 待ちなし）。
    // userId が変わるケースは呼び出し側の key={userId} でコンポーネントごと作り直す。
    const [photos, setPhotos] = useState<Photo[]>(
        () => (PHOTOS_JSON as Photo[]).filter(p => p.userId === userId),
    );
    const [userProfile, setUserProfile] = useState<UserProfile | null>(null);
    const [isOwner, setIsOwner] = useState(false);
    const [viewerAuthed, setViewerAuthed] = useState(false);
    // 取得の失敗を無言にしない（SW-b9）。プロフィール（名前・自己紹介・
    // BGM・ピン留め）が黙って出ないと「未設定の人」に見え、オーナーの
    // 一覧が黙って公開分だけになると、非公開が消えたと誤解して目の
    // アイコンを押し直し**本当に再公開してしまう**（下のコメント参照）。
    const [loadError, setLoadError] = useState<"profile" | "ownPhotos" | "photos" | null>(null);
    // **「まだ来ていない」と「0枚」を分ける**——ビルド後に登録した人は必ず `[]` から始まるので、
    // 写真があるのに「まだ写真がありません。」が一瞬出る
    const [photosResolved, setPhotosResolved] = useState(false);
    /** 日常の写真（`photos` は旅だけ。旅の記録、本棚、人気はそちらから作る）。`null` はまだ分からない */
    const [dailyPhotos, setDailyPhotos] = useState<Photo[] | null>(null);
    const [dailyCursor, setDailyCursor] = useState<string | null>(null);
    const [reloadKey, setReloadKey] = useState(0);

    // ピン留めの保存に付ける通し番号（応答の追い越しを捨てる）。
    // **ピン専用。** 他の項目の保存にも使うなら番号を分けること——分けないと、保存できていない値が画面に残る
    const pinSeqRef = useRef(0);

    /**
     * 本人の行（`GET /user/profile`）からピンを採る。オーナーのときだけ呼ぶ。
     * 公開プロフィールは見えない写真の ID を落として返すので、そのまま使うと、星が消えたのに枠は埋まったままになる。
     *
     * **保存が挟まったら捨てて（`pinSeqRef`）、取り直す**（`saveProfilePatch` の失敗経路から呼び直す）。
     * 引けなかったときは公開ぶんのまま
     */
    const loadOwnPins = useCallback((signal?: AbortSignal, authoritative = false) => {
        const pinSeq = pinSeqRef.current;
        void userFetch("/user/profile", signal ? { signal } : undefined)
            .then((res) => (res.ok ? res.json().catch(() => null) : null))
            .then((mineProfile: { userId?: unknown; pinnedPhotoIds?: unknown } | null) => {
                if (signal?.aborted || pinSeq !== pinSeqRef.current) return;
                const raw = mineProfile?.pinnedPhotoIds;
                if (!Array.isArray(raw)) {
                    // **キーが無い＝サーバーは0枚。** 読み込み時は触らない（応答が想定外だったときに星を全部消す方が痛い）。
                    // 失敗の後始末（`authoritative`）では下ろす——見込みで付けた星を、ほかに下ろす人がいない。
                    // `userId` が無い 200 は profile ではない
                    if (!authoritative || typeof mineProfile?.userId !== "string") return;
                }
                const ownPins = (Array.isArray(raw) ? raw : []).filter((x): x is string => typeof x === "string");
                // 公開プロフィールが読めていないときは触らない（その状態では
                // この画面は保存そのものを断るので、星だけ戻しても押せない）
                setUserProfile((p) => (p ? { ...p, pinnedPhotoIds: ownPins } : p));
            })
            .catch(() => {});
    }, []);

    useEffect(() => {
        const controller = new AbortController();
        // この回でプロフィールを取れたか（catch で「どこが落ちたか」を分ける）
        let profileLoaded = false;
        const load = async () => {
            try {
                // **セッションの判定をプロフィール取得と運命共同体にしない。** `Promise.all` だと、プロフィールの失敗で
                // 未ログイン扱いになり、フォローとブロックが消える
                const [profileSettled, sessionSettled] = await Promise.allSettled([
                    userPublicFetch(`/profile/${encodeURIComponent(userId)}`, { signal: controller.signal }),
                    getCurrentSession(),
                ]);
                // 中断（画面を離れた・userId が変わった）は何もしない。
                // `throw` をやめたぶん、ここで見ないと `AbortError` が
                // 「取得に失敗」として画面に出る
                if (controller.signal.aborted) return;
                const sessionResult = sessionSettled.status === "fulfilled" ? sessionSettled.value : null;
                // **セッションの結果は、プロフィールの失敗より先に反映する。**
                if (sessionResult) setViewerAuthed(true);
                if (sessionResult && (sessionResult.getIdToken().payload["sub"] as string | undefined) === userId) {
                    setIsOwner(true);
                }
                // **プロフィールが取れなくても、写真の一覧は取りに行く**——ビルド時の一覧（全件公開の姿）に
                // オーナーの操作が載り、誤って再公開させる
                if (profileSettled.status === "rejected") {
                    log.error("user profile fetch error:", profileSettled.reason);
                }
                const profileRes = profileSettled.status === "fulfilled" ? profileSettled.value : null;
                const prof = profileRes?.ok
                    ? sanitizeProfile<UserProfile>(await profileRes.json(), `GET /profile/<id>`)
                    : null;
                if (prof) {
                    setUserProfile(prof);
                    profileLoaded = true;
                } else {
                    // 名前・自己紹介・BGM・ピン留めが黙って全部出ない状態を
                    // 「未設定」と見分けられるようにする
                    setLoadError("profile");
                }
                const isCurrentUserOwner = !!sessionResult &&
                    (sessionResult.getIdToken().payload["sub"] as string | undefined) === userId;

                // 自分のプロフィールは認証済みの一覧を「正」にする。ビルド時の一覧を混ぜない
                // （非公開・削除した写真が「公開中」の姿で復活する）
                if (isCurrentUserOwner) {
                    // 自分のピンは自分の行から採る（`loadOwnPins`）。**一覧をこれに待たせない**
                    loadOwnPins(controller.signal);
                    const mineRes = await userFetch("/user/photos?kind=all", { signal: controller.signal });
                    if (mineRes.ok) {
                        // **読めない行は落としてから入れる**（1件の巻き添えで
                        // ページ全体が `ErrorBoundary` のカードにならないように）
                        const mine = usablePhotoRows<Photo>(await mineRes.json(), "GET /user/photos");
                        if (mine) {
                            setPhotos(mine.filter((p) => !isDaily(p)));
                            setDailyPhotos(mine.filter(isDaily));
                            setPhotosResolved(true);
                            return; // 公開一覧は見ない（下書き・非公開まで含む正）
                        }
                    }
                    // **公開一覧で代用しない・一覧そのものを出さない。** 非公開の写真が消えたように、または公開中のように見えて、
                    // 目のアイコンから本当に再公開させてしまう。失敗は失敗と伝える
                    log.warn("自分の写真一覧を取得できませんでした");
                    setPhotos([]);
                    setDailyPhotos([]);
                    setLoadError("ownPhotos");
                    // 失敗も「分かった」に数える。分からないままにすると、
                    // 上の警告バーだけが出てタブの中身が永久に無言になる
                    setPhotosResolved(true);
                    return;
                }

                // 人の日常。**一覧をこれに待たせない**。読めなければ札を出さない
                void fetchDailyOf(userId, !!sessionResult, null, controller.signal)
                    .catch((e) => { log.warn("日常の写真を取得できませんでした", e); return NO_DAILY; })
                    .then((page) => {
                        if (controller.signal.aborted) return;
                        setDailyPhotos(page.items);
                        setDailyCursor(page.nextCursor);
                    });

                // API から最新の写真を取得。ビルドを待たずに足あと・地名へ反映される。
                const photosRes = await publicFetch(`/photos?userId=${encodeURIComponent(userId)}`, {
                    signal: controller.signal,
                    cache: "no-store",
                });
                if (photosRes.ok) {
                    const data = usablePhotoRows<Photo>(await photosRes.json(), "GET /photos?userId=");
                    if (data) {
                        // **空配列もそのまま採る**——全部非公開にした・全部消したときの正解が空。捨てると、隠した写真が
                        // ビルド時のまま訪問者に出続ける。取得に失敗したときはここに来ない
                        setPhotos(data);
                    }
                    setPhotosResolved(true);
                } else {
                    // ビルド時の一覧を持たない人には「静的のまま」は空なので、読めなかったことを言う
                    log.warn("公開の写真一覧を取得できませんでした", { status: photosRes.status });
                    setLoadError((prev) => prev ?? "photos");
                    setPhotosResolved(true);
                }
            } catch (e) {
                if ((e as { name?: string }).name !== "AbortError") {
                    log.error("user profile fetch error:", e);
                    // **どこで落ちたかを取り違えない。** catch は3つの取得
                    // （プロフィール / 自分の一覧 / 公開一覧）で共有なので、
                    // 一律 "profile" にすると「プロフィールは出ているのに
                    // 読み込めませんでしたと出る」誤表示になる（レビュー指摘）。
                    // プロフィールが取れているなら、写真側の失敗として扱う。
                    setLoadError((prev) => prev ?? (profileLoaded ? "photos" : "profile"));
                    setPhotosResolved(true);
                    setDailyPhotos((prev) => prev ?? []);
                }
            }
        };
        setLoadError(null);
        setPhotosResolved(false);
        setDailyPhotos(null);
        setDailyCursor(null);
        void load();
        return () => controller.abort();
    }, [userId, reloadKey, loadOwnPins]);

    const displayName = useMemo(() => {
        if (userProfile?.displayName) return userProfile.displayName;
        return photos.find(p => p.displayName)?.displayName ?? null;
    }, [userProfile, photos]);

    const publishedPhotos = useMemo(
        () => photos.filter(p => p.published !== false),
        [photos]
    );

    // 表示対象の写真（オーナーは非公開含む）
    const visiblePhotos = isOwner ? photos : publishedPhotos;
    const daily = useMemo(() => (dailyPhotos ?? []).filter((p) => isOwner || p.published !== false), [dailyPhotos, isOwner]);
    const popular = useMemo(() => popularForProfile(photos), [photos]);
    /** 旅と日常の両方があるときだけ札を分ける */
    const splitsDaily = visiblePhotos.length > 0 && daily.length > 0;
    const postCount = visiblePhotos.length + daily.length;
    // **本人と訪問者で「投稿 N」が違う。** 本人は下書き・非公開を含むので、
    // 同じページの OGP（公開ぶんで数える）とも食い違う。数を揃えると
    // 「下書きが数に入らない＝増えていない」に見えるので、**本人にだけ
    // 内訳を添えて**食い違いの理由が分かるようにする。
    const hiddenCount = isOwner ? [...photos, ...daily].filter((p) => p.published === false).length : 0;
    const [tab, setTab] = useState<TabKey>("posts");
    // 日常に投稿した直後は、その札を開いて見せる（投稿の画面が `#daily` を付けて送る）
    useLayoutEffect(() => { if (window.location.hash === "#daily") setTab("daily"); }, []);
    /**
     * **1件見て「戻る」で帰ってきたら、同じ札に戻す**（2026-12-21）。新しく開いたときは投稿の札から（`useReturnState`）
     */
    const restoreTab = useCallback((raw: unknown) => {
        const saved = raw as { userId?: unknown; tab?: unknown };
        if (saved.userId !== userId) return;
        const key = ALL_TABS.find((k) => k === saved.tab);
        if (key) setTab(key);
    }, [userId]);
    useReturnState(PROFILE_TAB_KEY, { userId, tab }, restoreTab);
    // 札の並び（本人と人、中身の有無で違う）。スワイプの callback が古い並びを掴まないよう ref でも持つ
    const tabOrder = ALL_TABS.filter((k) => k === "posts" || (k === "daily" && splitsDaily)
        || (k === "popular" && popular.length > 0) || (k === "trips" && isOwner));
    // 開いていた札の中身がまだ分からない間は骨組みを出し（投稿の格子を一瞬出してから替えない）、
    // 揃ってもその札が無ければ（ログアウトした、日常が無くなった）投稿の札へ
    const tabWaits = !tabOrder.includes(tab);
    if (tabWaits && photosResolved && dailyPhotos) setTab("posts");
    const tabOrderRef = useRef(tabOrder);
    tabOrderRef.current = tabOrder;
    const hasTabs = tabOrder.length > 1;
    const [shareOpen, setShareOpen] = useState(false);
    // カバー写真が出せたか（出せたときだけ見出しを帯の下端へ重ねる・`ProfileCover`）
    const [hasCover, setHasCover] = useState(false);
    // カバーが**無いと確かめられたか**（読み込み中・分からないときは false）。本人にだけ額縁を出す（#304・板 52）。
    // 2026-10-18 見直し: 絵を読めなかっただけ（圏外など）では出さない——HEAD が 404 を返したときだけ（`coverIsMissing`）
    const [coverMissing, setCoverMissing] = useState(false);
    // 絵を読めなかった（無い・圏外のどちらか）。本人と分かってから HEAD で確かめる（人のページでは聞かない）
    const [coverFailed, setCoverFailed] = useState(false);
    useEffect(() => {
        if (!isOwner || !coverFailed) { setCoverMissing(false); return; }
        let alive = true;
        void coverIsMissing(profileCoverUrl(userId)).then((missing) => { if (alive) setCoverMissing(missing); });
        return () => { alive = false; };
    }, [isOwner, coverFailed, userId]);
    const showCoverFrame = isOwner && coverMissing;
    /** 「投稿する」の2択（`PostSheet`）。「＋」と同じシートを開く */
    const [postOpen, setPostOpen] = useState(false);
    const postBtnRef = useRef<HTMLButtonElement | null>(null);
    const closePost = useCallback(() => setPostOpen(false), []);
    /** ブロック中か。開いたときに `GET /user/blocks` で合わせ、この画面で押した分も足す */
    const [blocked, setBlocked] = useState(false);
    const [blocking, setBlocking] = useState(false);
    // 開いたときの一覧が、この画面で押した解除よりあとから着地して
    // 「ブロック中」に戻さないための番号
    const blockLookup = useRef(0);
    // プロフィールQRコード（対面共有用）
    const [qrOpen, setQrOpen] = useState(false);

    // 共有メニューも同じ。閉じる手段が `fixed inset-0` の**マウス専用
    // オーバーレイ**しか無く、QR だけ直して隣を直していなかった。
    useEscapeKey(shareOpen, () => setShareOpen(false));

    /** この人からの反応を受け取らない。**効いたときだけ画面を変える** */
    // **以前ブロックした相手を開き直しても、フォローを出さない。**
    // `blocked` をこの画面で押した分だけにしていたので、開き直すと
    // ボタンが戻り、押すとサーバーが必ず 400 を返していた。
    // 取れない回は今までどおり出す（押せば 400 で分かる）。失敗で
    // 全員のボタンを隠すと、ブロックしていない相手までフォローできなくなる。
    useEffect(() => {
        if (!viewerAuthed || isOwner || !userId) return;
        const seq = ++blockLookup.current;
        let cancelled = false;
        void userFetch("/user/blocks")
            .then((res) => (res.ok ? res.json().catch(() => null) : null))
            .then((body: { blockedIds?: unknown } | null) => {
                if (cancelled || seq !== blockLookup.current) return;
                const ids = body?.blockedIds;
                if (Array.isArray(ids) && ids.some((id) => id === userId)) setBlocked(true);
            })
            .catch(() => { /* 取れなければボタンは出したまま */ });
        return () => { cancelled = true; };
    }, [viewerAuthed, isOwner, userId]);

    const toggleBlock = useCallback(async () => {
        if (!userId || blocking) return;
        // 飛んでいる一覧が、今から押す結果を上書きしない
        blockLookup.current += 1;
        setBlocking(true);
        const next = !blocked;
        try {
            const res = await userFetch(`/users/${encodeURIComponent(userId)}/block`, {
                method: next ? "POST" : "DELETE",
            });
            if (res.ok) {
                setBlocked(next);
                // 共有しているフォロー中の一覧と数も直す（ブロックは両向きのフォローを切る）。
                // **`resetFollowingCache()` は撃たない**——ログアウト用で、数のピルが消えたまま戻らない。
                // 解除では撃たない（フォローは戻らない）
                if (next) noteFollowSevered(userId);
                // **状態を断定しない。** `blocked` はこの画面で押した結果しか
                // 持たない（開き直すと戻る）ので、既にブロック済みの相手に
                // 押しても `blockUser` は冪等に 200 を返す。「ブロック
                // しました」「外れました」と言い切ると、何も変わっていない
                // のに変わったように読める（2回目は外れていない）
                showToast(next
                    ? (locale === "en"
                        ? "This user is blocked. They can't reply, comment, or follow you, and follows in both directions are removed. You can unblock from Settings."
                        // 解除の場所まで言う（行き先は設定）
                        : "この人をブロック中です。返信、コメント、フォローができなくなり、お互いのフォローは外れます。解除は設定の「ブロックした人」からできます。")
                    : (locale === "en" ? "Unblocked." : "ブロックを解除しました。"), "success");
            } else {
                showToast(await readApiError(res, locale === "en" ? "Couldn't do that." : "できませんでした"), "error");
            }
        } catch {
            showToast(locale === "en" ? "Couldn't do that." : "できませんでした", "error");
        } finally {
            setBlocking(false);
        }
    }, [userId, blocked, blocking, locale, showToast]);

    // Escape で閉じる。共有メニューから開くので、押した瞬間にその
    // ボタン自体がアンマウントされ、フォーカスは body に落ちる。
    // 閉じる手段が「ページ最後尾の閉じるボタンまで Tab で辿る」しか
    // 無かった（aria-modal と言いながら背後が全部たどれる）。
    useEscapeKey(qrOpen, () => setQrOpen(false));
    // 共有メニューから開くので、押した瞬間に起動元がアンマウントされて
    // フォーカスが body に落ちる。中へ入れて、閉じたら戻す
    const qrRef = useRef<HTMLDivElement | null>(null);
    // **戻り先を明示する。** 上のコメントのとおり、開く時点で起動元
    // （メニュー項目）は既に消えていて `activeElement` は body。
    // 渡さないと閉じたあと body に落ちたまま＝次の Tab がページ先頭から。
    // 問題は書いてあったのに、渡すのを忘れていた。
    const shareBtnRef = useRef<HTMLButtonElement | null>(null);
    useFocusTrap(qrOpen, qrRef, shareBtnRef);
    const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);
    const [mvOpen, setMvOpen] = useState(false);


    /** タブのキーボード操作（WAI-ARIA）。タブストップは tablist 全体で1つ。計算は `lib/utils/tabKeys.ts` */
    const onTabKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>) => {
        const to = nextTabIndex(e.key, tabOrder.indexOf(tab), tabOrder.length);
        if (to === null) return;
        e.preventDefault();          // 矢印での横スクロールを起こさない
        const next = tabOrder[to];
        setTab(next);
        // 選んだタブへフォーカスも移す（roving tabindex なので移さないと
        // 次の Tab が一覧を飛ばす）
        document.getElementById(`profile-tab-${next}`)?.focus();
    };

    // タブを横スワイプで切り替え（投稿 ⇄ 年表）。
    // Pointer Events で PC(マウス)・スマホ(タッチ)・ペンを一本化。
    // touch-action: pan-y を併用し、縦スクロールは残しつつ横ジェスチャを JS が拾う。
    const swipeStartRef = useRef<{ x: number; y: number } | null>(null);
    const swallowClickRef = useRef(false);
    const onTabPointerDown = useCallback((e: React.PointerEvent) => {
        swipeStartRef.current = { x: e.clientX, y: e.clientY };
        // **新しい指が触れたら、前回の「食う札」は捨てる**——タブが切り替わると押していたセルが消えて click が来ず、
        // 札が残って次の正当なタップが飲まれる
        swallowClickRef.current = false;
    }, []);
    // **スワイプの直後に来る click を1回だけ食う**（格子の上で横スワイプすると、写真ページへ飛んでしまう）
    const onTabPointerUp = useCallback((e: React.PointerEvent) => {
        const s = swipeStartRef.current;
        swipeStartRef.current = null;
        if (!s) return;
        const dir = swipeDirection(e.clientX - s.x, e.clientY - s.y);
        if (dir !== 0) {
            hapticTap(8);
            swallowClickRef.current = true;
            setTab((cur) => stepInList(tabOrderRef.current, cur, dir));
        }
    }, []);
    /** スワイプで切り替えた直後の click を止める（捕捉フェーズで拾う） */
    const onTabClickCapture = useCallback((e: React.MouseEvent) => {
        if (!swallowClickRef.current) return;
        swallowClickRef.current = false;
        e.preventDefault();
        e.stopPropagation();
    }, []);


    // 旅アルバム: 撮影日の間隔で自動グルーピング

    // プロフィール項目の部分更新。変更する項目だけ送る。
    // `patch` は画面に即反映する見込みの値。`wire` を渡すとそちらを送る
    // （ピン留めのように「配列まるごと」ではなく増減で送りたい場合）。
    const saveProfilePatch = useCallback(async (
        patch: Partial<UserProfile>,
        successMsg: string,
        wire?: Record<string, unknown>,
    ) => {
        // 読み込めていない状態では、楽観的更新の巻き戻し先が無く、
        // 画面と保存内容が食い違ったままになるため保存しない。
        if (!userProfile) {
            showToast(locale === "en"
                ? "Could not load your profile. Please reload and try again."
                : "プロフィールを読み込めていません。再読み込みしてからお試しください。", "error");
            return;
        }
        const prev = userProfile;
        const failMsg = locale === "en" ? "Failed to save" : "保存に失敗しました";
        // **応答の追い越しを捨てる。** ピン留めは連打できるので、先に投げた
        // 要求の応答が後から届く。サーバーは「その要求が書いた時点の姿」を
        // 返すので、そのまま取り込むと**後から届いた古い一覧で新しい一覧を
        // 上書きする**（p1→p2 と押して p1 の応答が遅れると p2 の星が消える。
        // サーバーには2枚あるのに画面は1枚）。最後に投げた分だけを採る。
        const seq = ++pinSeqRef.current;
        /** この保存が**まだ最後の1本か**。追い越された保存は、巻き戻しも取り直しもしない（あとから押した分を消す） */
        const isLatest = () => seq === pinSeqRef.current;
        const adoptPins = (list: unknown) => {
            if (seq !== pinSeqRef.current) return;
            const pins = Array.isArray(list)
                ? list.filter((x): x is string => typeof x === "string")
                : [];
            setUserProfile((p) => (p ? { ...p, pinnedPhotoIds: pins } : p));
        };
        // 楽観的更新
        setUserProfile((p) => (p ? { ...p, ...patch } : ({ userId, ...patch } as UserProfile)));
        try {
            // PUT は部分更新なので、変更する項目だけ送れば足りる。
            // 以前は全置換だったため全項目を送り返す必要があり、
            // 公開プロフィールAPIが返さなくなった項目が消える事故を起こした。
            const res = await userFetch("/user/profile", {
                method: "PUT",
                body: JSON.stringify(wire ?? patch),
            });
            if (!res.ok) {
                // サーバーの理由をそのまま出す（409「ピン留めは3枚までです」など）。
                // throw しないのは、通信断の Error（英語の生文言）と混ざるため
                if (isLatest()) setUserProfile(prev ?? null);
                // **断られた回こそ同期する。** 上限で断るとき、サーバーは
                // 今の一覧を添えてくる。取り込まないと、手元が古いタブは
                // 「星が1つも無いのに3枚までと言われる」まま何度でも同じ
                // ことを繰り返す。本文は clone から読む（readApiError が
                // 同じ res を読むので二度読みにしない）。
                const detail = typeof res.clone === "function"
                    ? await res.clone().json().catch(() => null) as { pinnedPhotoIds?: unknown } | null
                    : null;
                if (detail && Array.isArray(detail.pinnedPhotoIds)) adoptPins(detail.pinnedPhotoIds);
                // **番号を進めたまま失敗しない。** 読み込み時の後追い
                // （loadOwnPins）は、この保存が入口で進めた番号のせいで
                // 捨てられている。ここで取り直さないと、公開ぶんのピンで
                // 固定されたまま——非公開にした写真の星が無く、外せない。
                // 一覧が添えられていた回（上の adoptPins）は済んでいる。
                else if (isLatest() && "pinnedPhotoIds" in patch) loadOwnPins(undefined, true);
                showToast(await readApiError(res, failMsg), "error");
                return;
            }
            // サーバーが返す保存後の姿でピン留めを揃える。増減で送っている
            // ので、他の端末が先に足した分もここで手元に入る（見込みの値の
            // ままだと、次の操作がまたその1枚を知らないまま送られる）。
            const saved = await res.json().catch(() => null) as { pinnedPhotoIds?: unknown } | null;
            if (saved && "pinnedPhotoIds" in patch) adoptPins(saved.pinnedPhotoIds);
            showToast(successMsg, "success");
        } catch (e) {
            if (isLatest()) {
                setUserProfile(prev ?? null);
                // 上と同じ（捨てられた後追いを取り直す）。ここも失敗すれば
                // 公開ぶんのまま——星が少なく出るだけで、何も壊さない
                if ("pinnedPhotoIds" in patch) loadOwnPins(undefined, true);
            }
            // トークン不在（userFetch が投げる）は「保存に失敗しました」では
            // 直らない。別のタブでログアウトした人・セッションが切れた人は、
            // 何をすればいいか分からないまま押し直すことになる。
            // PhotoPageClient の MV 保存と同じ見分け方。
            showToast(sessionErrorMessage(e) ?? failMsg, "error");
        }
    }, [userProfile, userId, locale, showToast, loadOwnPins]);

    // 旅のカスタム名（オーナーが編集可能・プロフィールに保存され全員に見える）



    // 旅アルバムのカバー写真（同じ写真をもう一度選ぶと自動に戻る）



    // 旅アルバムのBGM（1旅1曲）。null で解除



    // ピン留め（投稿タブ先頭に固定・最大3枚・全員に見える）
    /** 画面に出す自己紹介。**届いたら控えは使わない**——`??` で繋ぐと、消した自己紹介が次のビルドまで残る */
    const shownBio = userProfile ? userProfile.bio : initialBio;
    /** 画面に出すユーザー名。自己紹介と同じく「届くまでの間だけ控え」（消した人に古い名前を残さない） */
    const shownUsername = userProfile ? userProfile.username : initialUsername;
    const shownWebsite = userProfile ? userProfile.website : initialWebsite;

    const pinnedPhotoIds = useMemo(() => userProfile?.pinnedPhotoIds ?? [], [userProfile?.pinnedPhotoIds]);
    const togglePin = useCallback(async (photoId: string, pin: boolean) => {
        const cur = userProfile?.pinnedPhotoIds ?? [];
        // **上限の判定はサーバーに任せる。** ここで `cur.length >= 3` を
        // 見ていたが、`cur` はページを開いたときの配列なので、別の端末で
        // 解除したあとのタブは「手元3枚・サーバー2枚」になり、**要求すら
        // 投げずに断る**——投げないので実態を知る機会が永久に来ない。
        // サーバーは 409 に今の一覧を添えて返すので、押せば必ず収束する。
        const next = pin ? [...cur, photoId] : cur.filter((id) => id !== photoId);
        await saveProfilePatch(
            { pinnedPhotoIds: next },
            pin
                ? (locale === "en" ? "Pinned to top ⭐" : "先頭にピン留めしました ⭐")
                : (locale === "en" ? "Unpinned" : "ピン留めを解除しました"),
            // **配列ではなく増減を送る。** この画面はプロフィールを開いた
            // ときに1回読むだけなので、PC のタブを開いたままスマホで
            // ピン留めすると、次に PC でピン留めしたときスマホの分が
            // 消えていた（サーバーは新しい rev を普通に書けるため、
            // 競合として検出されない）。
            { pinPhotoId: photoId, pin },
        );
    }, [userProfile?.pinnedPhotoIds, saveProfilePatch, locale]);

    // 札ごとの写真。投稿と日常はピン留めが先頭、続いて本人が並べた順。人気はいいねの多い順のまま
    const tripGrid = useMemo(() => arrangedForProfile(visiblePhotos, pinnedPhotoIds), [visiblePhotos, pinnedPhotoIds]);
    const dailyGrid = useMemo(() => arrangedForProfile(daily, pinnedPhotoIds), [daily, pinnedPhotoIds]);
    const gridPhotos = tab === "popular" ? popular : tab === "daily" || visiblePhotos.length === 0 ? dailyGrid : tripGrid;
    const rowCells = useRowCells(gridPhotos, PROFILE_ROWS);
    const [loadingMoreDaily, setLoadingMoreDaily] = useState(false);
    const loadMoreDaily = useCallback(async () => {
        if (!dailyCursor || loadingMoreDaily) return;
        setLoadingMoreDaily(true);
        try {
            const page = await fetchDailyOf(userId, true, dailyCursor);
            setDailyPhotos((prev) => {
                const have = new Set((prev ?? []).map((p) => p.id));
                return [...(prev ?? []), ...page.items.filter((p) => !have.has(p.id))];
            });
            setDailyCursor(page.nextCursor);
        } catch (e) {
            showToast(sessionErrorMessage(e) ?? (locale === "en" ? "Couldn't load more. Please try again." : "続きを読み込めませんでした。もう一度お試しください"), "error");
        } finally {
            setLoadingMoreDaily(false);
        }
    }, [userId, dailyCursor, loadingMoreDaily, locale, showToast]);

    // 旅の記録（案 H1「星図」）: 旅した距離、その線、訪れた国と地域。
    // **距離と線は同じ写真・同じ順**（`routeCoordinates`・`compareOldest`）。日時を読めない写真は入れない。
    //
    // 本人は自分の写真すべて。人のページは数だけで、**その人の公開写真だけ**から作り、**ブロックの関係なら何も作らない**
    const tripPhotos = useMemo(
        () => profileTripPhotos(publishedPhotos, !isOwner && blocked),
        [publishedPhotos, isOwner, blocked],
    );
    const travelSource = isOwner ? visiblePhotos : tripPhotos;
    const travel = useMemo(() => {
        const coordinates = routeCoordinates(travelSource);
        return {
            coordinates,
            distanceKm: connectKm(coordinates),
            geoCount: coordinates.length,
            countries: countriesInOrder(travelSource),
            firstYear: firstYear(travelSource),
        };
    }, [travelSource]);

    // 旅の一冊の棚（iOS の `TripBook.shelfTrips`）。**本人のページでも公開写真だけ**——
    // 一冊のページ（`/users/trip`）は誰が開いても公開写真から作るので、本人の棚にだけ
    // 非公開の一冊が並ぶと、押した先で「見つかりません」になる
    const trips = useMemo(() => (isOwner ? shelfTrips(tripPhotos) : []), [isOwner, tripPhotos]);


    // テーマソング: 保存された URL を埋め込みプレイヤーに変換（好きな部分の開始・終了つき）
    const songEmbed = useMemo(
        () => (userProfile?.songUrl ? parseMusicEmbed(userProfile.songUrl, userProfile.songStart, userProfile.songEnd) : null),
        [userProfile?.songUrl, userProfile?.songStart, userProfile?.songEnd],
    );

    // 共有には常に正規URL（静的生成済みなら /users/<id>）を使う
    const shareUrl = useMemo(() => {
        const path = ROUTES.USER_PROFILE(userId);
        return typeof window !== "undefined" ? `${window.location.origin}${path}` : path;
    }, [userId]);

    // **同じ写真の切り替えを重ねない。** 向きが直るまでこのボタンは何も
    // 変えなかったので踏めなかったが、効くようになった今は「非公開→公開」を
    // 続けて押すと応答の入れ替わりで画面とサーバーがずれる（ピン留めで
    // 同じ型を踏んで `pinSeqRef` を置いたのと同じ話）
    const togglingRef = useRef<Set<string>>(new Set());
    // **一覧から消せるようにする。** サーバーの `DELETE /photos/{id}` も
    // 共有の確認シートも前からあるが、プロフィールの一覧には削除が無く、
    // 写真を1枚ずつ開いて `/user/edit` まで行く必要があった。
    const [photoToDelete, setPhotoToDelete] = useState<Photo | null>(null);
    const [deletingPhoto, setDeletingPhoto] = useState(false);

    const handleDeletePhoto = useCallback(async () => {
        const target = photoToDelete;
        if (!target || deletingPhoto) return;
        setDeletingPhoto(true);
        try {
            const res = await userFetch(`/photos/${encodeURIComponent(target.id)}`, { method: "DELETE" });
            if (!res.ok) {
                // サーバーは理由を返す（「画像の削除を完了できませんでした」など）。
                // 押し直せば続きから消えるので、そう読める文言のまま出す
                // （`/user/edit` の削除と同じ扱い）。シートは開いたままにして、
                // その場でもう一度押せるようにする
                showToast(await readApiError(res, locale === "en" ? "Failed to delete" : "削除に失敗しました"), "error");
                return;
            }
            setPhotos((prev) => prev.filter((p) => p.id !== target.id));
            setDailyPhotos((prev) => prev?.filter((p) => p.id !== target.id) ?? null);
            // **留めの一覧からも落とす。** サーバーは `removePinnedPhoto` で
            // 外しているが、こちらの控えに残ると「留めた写真」の枠が
            // 消えた写真を指したままになる
            setUserProfile((p) => (p && Array.isArray(p.pinnedPhotoIds)
                ? { ...p, pinnedPhotoIds: p.pinnedPhotoIds.filter((id) => id !== target.id) }
                : p));
            setPhotoToDelete(null);
            // 消しても静的ページが残ることがある（`lib/utils/staticPage.ts`）
            toastWithStaticPage(showToast,
                locale === "en" ? "Photo deleted" : "写真を削除しました",
                await res.json().catch(() => null), locale !== "en");
        } catch (e) {
            showToast(sessionErrorMessage(e)
                ?? (locale === "en" ? "Failed to delete" : "削除に失敗しました"), "error");
        } finally {
            // **必ず下ろす。** 立ったまま残ると、その写真だけ二度と消せなくなる
            setDeletingPhoto(false);
        }
    }, [photoToDelete, deletingPhoto, showToast, locale]);

    const handleTogglePublish = useCallback(async (photoId: string, publish: boolean) => {
        if (togglingRef.current.has(photoId)) return;
        togglingRef.current.add(photoId);
        try {
            const res = await userFetch(`/photos/${photoId}`, {
                method: "PUT",
                body: JSON.stringify({ published: publish }),
            });
            if (res.ok) {
                const flip = (p: Photo) => (p.id === photoId ? { ...p, published: publish } : p);
                setPhotos((prev) => prev.map(flip));
                setDailyPhotos((prev) => prev?.map(flip) ?? null);
                // 非公開にしても静的ページが残ることがある（`lib/utils/staticPage.ts`）
                toastWithStaticPage(showToast,
                    publish
                        ? (locale === "en" ? "Photo is now public" : "写真を公開しました")
                        : (locale === "en" ? "Photo is now hidden" : "写真を非公開にしました"),
                    await res.json().catch(() => null), locale !== "en");
            } else {
                // 別タブで先に消していると 404「写真が見つかりません」が返る。
                // 「更新に失敗しました」に潰していたので、**何度押しても直らない
                // 操作を再試行し続ける**形だった
                showToast(await readApiError(res, locale === "en" ? "Failed to update" : "更新に失敗しました"), "error");
            }
        } catch (e) {
            showToast(sessionErrorMessage(e)
                ?? (locale === "en" ? "Failed to update" : "更新に失敗しました"), "error");
        } finally {
            // **必ず下ろす。** 失敗したまま札が残ると、その写真だけ
            // 二度と切り替えられなくなる（押しても無反応）
            togglingRef.current.delete(photoId);
        }
    }, [locale, showToast]);

    const handleShareProfile = useCallback(async () => {
        // copyToClipboard は投げずに真偽値を返す（他の画面は移行済みで、
        // ここだけ try/catch が残っていた）。catch は死んでいたので、
        // クリップボードに書けない環境でも「コピーしました」と出ていた。
        const copied = await copyToClipboard(shareUrl);
        showToast(
            copied
                ? (locale === "en" ? "Link copied!" : "リンクをコピーしました")
                : (locale === "en" ? "Failed to copy" : "コピーに失敗しました"),
            copied ? "success" : "error",
        );
    }, [locale, showToast, shareUrl]);

    return (
        // 2026-10-31 束 1 U1: スマホではサイトの見出しを外し、カバーを画面の上端から（iOS の人のページ・`globals.css`）
        <main className="min-h-screen text-white bg-bg" data-chromeless-phone="">
            {loadError && (
                // 取得の失敗を無言にしない。プロフィールが「未設定の人」に、
                // オーナーの一覧が「非公開が消えた」ように見える（SW-b9）
                // スマホは見出しを外したので、ホーム画面から起動したとき時計の帯のぶん下げる（束 1 の確かめの直し）
                <div className="max-w-5xl mx-auto px-4 sm:px-6 md:px-8 pt-[calc(12px+env(safe-area-inset-top,0px))] lg:pt-3" data-testid="profile-load-error">
                    <p className="text-xs text-danger bg-danger/10 ring-1 ring-danger/20 rounded-lg px-3 py-2">
                        {loadError === "ownPhotos"
                            ? (locale === "en"
                                ? "Couldn't load your photo list. Drafts and private photos are not shown. "
                                : "自分の写真一覧を読み込めませんでした。下書きと非公開の写真は表示されていません。")
                            : loadError === "photos"
                                ? (locale === "en"
                                    ? "Couldn't load the latest photos. "
                                    : "最新の写真を読み込めませんでした。")
                                : (locale === "en"
                                    ? "Couldn't load this profile. "
                                    : "プロフィールを読み込めませんでした。")}
                        {/* 2026-12-21 判断: 「もう一度」にそろえる。文の中の下線のボタンは、行の高さを変えずに押せる所だけ 44 */}
                        <button
                            onClick={() => setReloadKey((k) => k + 1)}
                            className={`underline text-white hover:text-white/80 ml-1 ${HIT_44}`}
                            style={{ touchAction: "manipulation" }}
                        >
                            {locale === "en" ? "Try again" : "もう一度"}
                        </button>
                    </p>
                </div>
            )}
            {/* ヒーロー: カバー写真を背景に、戻る/アバター/名前/統計/アクションを重ねる */}
            {/* **カバー写真を戻した**（2026-10-11 owner・板 05c・31・iOS と同じ）。
                2026-09-22 に一度やめた（当時の最終版モックに無かった）。設定していない人には
                帯を出さない（板 05d）——`ProfileCover` が出せたときだけ広げる */}
            <div className="relative">
                <ProfileCover userId={userId} onLoaded={(ok) => { setHasCover(ok); setCoverFailed(!ok); }} />
                {showCoverFrame && <CoverFrame href="/user/profile#cover-pick" locale={locale} />}
                {/* 束 1 W6: 顔・名前・数・旅の記録は中央 680 の列（PC でも横に広げない・字と部品は電話と同じ値） */}
                <div className="relative max-w-2xl lg:max-w-[680px] mx-auto px-4">
                    {/* 上部バー: 戻る（左）+ 共有（右）。どちらもカバー上のガラスボタンで
                        背景に関わらず視認性を確保し、左右対称でバランスを取る。 */}
                    {/* 束 1 U1: 見出しを外したので、ホーム画面から起動したときは時計の帯のぶん下げる（PC は見出しがあるので 0） */}
                    <div className="pt-[calc(12px+env(safe-area-inset-top,0px))] lg:pt-4 mb-2 flex items-center justify-between">
                        <Link
                            href="/"
                            prefetch={false}
                            aria-label={locale === "en" ? "Back to home" : "ホームへ"}
                            // 写真の上のガラスの丸（44・2026-10-30 束 0b C12）。以前は 36・黒40%
                            className={GLASS_BTN}
                        >
                            <ChevronLeftIcon aria-hidden="true" style={GLASS_ICON_STYLE} />
                        </Link>
                        <div className="flex items-center gap-2">
                        {/* 保存と行きたい場所（本人だけ・2026-12-31 owner）。札から外して、いつも同じ所のしおりへ */}
                        {isOwner && (
                            <Link href={ROUTES.SAVES} prefetch={false} className={GLASS_BTN} data-testid="profile-saves"
                                  aria-label={locale === "en" ? "Saved photos and places" : "保存と行きたい場所"}>
                                <BookmarkIcon aria-hidden="true" style={GLASS_ICON_STYLE} />
                            </Link>
                        )}
                        {/* 「…」（iOS の人のページの右上・束 1 U1）: 共有・QR・ブロックをまとめたメニュー。以前は共有の印 */}
                        <div className="relative">
                            <button
                                ref={shareBtnRef}
                                onClick={() => setShareOpen((v) => !v)}
                                aria-haspopup="menu"
                                aria-expanded={shareOpen}
                                className={`${GLASS_BTN} ${shareOpen ? "!bg-primary !text-ink" : ""}`}
                                title={locale === "en" ? "More" : "その他"}
                                aria-label={locale === "en" ? "Share and more" : "共有とその他の操作"}
                            >
                                <EllipsisHorizontalIcon aria-hidden="true" style={GLASS_ICON_STYLE} />
                            </button>

                            {shareOpen && (
                                <>
                                    <div className="fixed inset-0 z-40" onClick={() => setShareOpen(false)} aria-hidden="true" />
                                    <div role="menu" className="absolute right-0 top-full mt-2 z-50 w-48 rounded-2xl bg-surface-2/95 backdrop-blur-md ring-1 ring-line shadow-2xl overflow-hidden story-media-in">
                                        <button
                                            role="menuitem"
                                            onClick={() => { setShareOpen(false); void handleShareProfile(); }}
                                            className="w-full flex items-center gap-3 px-4 py-3 text-sm text-white/85 hover:bg-white/10 active:bg-white/15 transition text-left"
                                        >
                                            <LinkIcon className="w-[18px] h-[18px] text-white/50" />
                                            {locale === "en" ? "Copy link" : "リンクをコピー"}
                                        </button>
                                        <button
                                            role="menuitem"
                                            onClick={() => { setShareOpen(false); shareToTwitter(shareUrl, displayName ?? ""); }}
                                            className="w-full flex items-center gap-3 px-4 py-3 text-sm text-white/85 hover:bg-white/10 active:bg-white/15 transition text-left border-t border-white/5"
                                        >
                                            <svg className="w-[18px] h-[18px] text-white/50" fill="currentColor" viewBox="0 0 24 24"><path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z"/></svg>
                                            {locale === "en" ? "Share on X" : "Xで共有"}
                                        </button>
                                        <button
                                            role="menuitem"
                                            onClick={() => { setShareOpen(false); shareToLine(shareUrl, displayName ?? ""); }}
                                            className="w-full flex items-center gap-3 px-4 py-3 text-sm text-white/85 hover:bg-white/10 active:bg-white/15 transition text-left border-t border-white/5"
                                        >
                                            <ChatBubbleOvalLeftIcon className="w-[18px] h-[18px] text-emerald-400/80" />
                                            {locale === "en" ? "Share on LINE" : "LINEで共有"}
                                        </button>
                                        <button
                                            role="menuitem"
                                            onClick={() => {
                                                setShareOpen(false);
                                                setQrOpen(true);
                                                if (!qrDataUrl) {
                                                    void import("qrcode").then((QRCode) =>
                                                        QRCode.toDataURL(shareUrl, { width: 512, margin: 1 })
                                                            .then(setQrDataUrl)
                                                            .catch(() => { /* 生成失敗時はスピナーのまま */ }),
                                                    );
                                                }
                                            }}
                                            className="w-full flex items-center gap-3 px-4 py-3 text-sm text-white/85 hover:bg-white/10 active:bg-white/15 transition text-left border-t border-white/5"
                                        >
                                            <QrCodeIcon className="w-[18px] h-[18px] text-white/50" />
                                            {locale === "en" ? "QR code" : "QRコードを表示"}
                                        </button>
                                        {/* **他人のプロフィールにだけ出す。** ログインしていない人は
                                            口が断るので出さない。自分は自分をブロックできない */}
                                        {!isOwner && viewerAuthed && (
                                            <button
                                                role="menuitem"
                                                onClick={() => { setShareOpen(false); void toggleBlock(); }}
                                                disabled={blocking}
                                                className="w-full flex items-center gap-3 px-4 py-3 text-sm text-white/85 hover:bg-white/10 active:bg-white/15 transition text-left border-t border-white/5 disabled:opacity-50"
                                            >
                                                <NoSymbolIcon className="w-[18px] h-[18px] text-white/50 flex-shrink-0" />
                                                {blocked
                                                    ? (locale === "en" ? "Unblock" : "ブロックを解除")
                                                    : (locale === "en" ? "Block this user" : "この人をブロック")}
                                            </button>
                                        )}
                                        {/* **押す前に、戻せないことを言う**（ブロックは両向きのフォローを切り、解除しても戻らない） */}
                                        {!isOwner && viewerAuthed && !blocked && (
                                            <p className="px-4 pb-3 text-[12px] text-white/60 leading-relaxed border-t border-white/5 pt-2">
                                                {locale === "en"
                                                    ? "Blocking also removes follows in both directions. Unblocking does not restore them."
                                                    : "ブロックすると、お互いのフォローも外れます。解除しても戻りません。"}
                                            </p>
                                        )}
                                    </div>
                                </>
                            )}
                        </div>
                        </div>
                    </div>

                    {/* プロフィールヘッダー: アバターだけがカバーバンドの下端に重なり、
                        名前と一言はカバーの外（黒背景）に置く。カバー写真の柄と
                        文字が重なって読みにくくなるのを避けるため。 */}
                    {/* **PC は横に使う**（owner の指示書 2026-09-22:「PCでは
                        プロフィールヘッダーを横方向に活用し、写真一覧を複数カラムで」）。
                        スマホ（1024px 未満）は最終版モックのまま縦に積む */}
                    <div
                        className={`pb-5 ${hasCover || showCoverFrame ? COVER_HEADER_PAD : "pt-2"}`}
                        // カバーがあればアイコンを帯の下端に重ねる（iOS: 240 の帯に 44・PC は 320）。
                        // 上の戻る・「…」の列の下から数える（`COVER_HEADER_PAD`）
                    >
                        {/* 束 1 U2: 顔（88・黒 4 の縁）を左、フォロー（C8）を右に、下でそろえる（iOS の `header`）。
                            以前はフォローが名前の右にあった */}
                        <div className="flex items-end justify-between gap-3">
                        {/* アバター（黒 4px の縁）。その人が選んだ色を、写真の縁に直に 2px の一色の線で出す
                            （回さない・すき間なし＝「未見のストーリー」の輪と形を変える。`profileColorRing`）。本人には右下に「＋」 */}
                        <div className="relative w-fit rounded-full lg:flex-shrink-0">
                            <div className="rounded-full border-4 border-bg bg-bg" data-avatar-frame>
                                <div className="relative rounded-full">
                                    <UserAvatar userId={userId} name={displayName} username={shownUsername} className={hasCover || showCoverFrame ? "w-[88px] h-[88px]" : "w-[72px] h-[72px]"} iconClassName="w-11 h-11" />
                                    <ProfileColorRing themeColor={userProfile?.themeColor} />
                                </div>
                            </div>
                            {isOwner && (
                                <button
                                    ref={postBtnRef}
                                    type="button"
                                    onClick={() => setPostOpen(true)}
                                    aria-haspopup="dialog"
                                    aria-expanded={postOpen}
                                    aria-label={locale === "en" ? "Create" : "投稿する"}
                                    className="absolute -right-2 -bottom-2 inline-flex items-center justify-center rounded-full hover:brightness-110 active:scale-95 transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white/70"
                                    style={{ width: "44px", height: "44px", touchAction: "manipulation" }}
                                >
                                    <span className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-accent-fill text-ink ring-[3px] ring-bg"><PlusIcon aria-hidden="true" style={{ width: "16px", height: "16px" }} strokeWidth={2.5} /></span>
                                </button>
                            )}
                        </div>
                            {isOwner && (
                    <div className="flex min-w-0 flex-1 items-end gap-1.5 pl-2 pb-1 [&>*]:min-w-0" data-testid="profile-stats">
                        <div className={`${STAT_CELL_CLASS} min-w-0 min-h-11`}>
                            <span className={STAT_NUMBER_CLASS} style={{ fontSize: `${STAT_NUMBER_PX}px` }}>{photosResolved && dailyPhotos ? `${postCount}${dailyCursor ? "+" : ""}` : "…"}</span>
                            <span className={STAT_LABEL_CLASS} style={{ fontSize: `${STAT_LABEL_PX}px` }}>{locale === "en" ? "posts" : "投稿"}</span>
                            {photosResolved && hiddenCount > 0 && (
                                <span className="block text-white/50 mt-1" style={{ fontSize: "12px" }}>
                                    {locale === "en" ? `(${hiddenCount} private)` : `（うち非公開 ${hiddenCount}）`}
                                </span>
                            )}
                        </div>
                        <FollowButton
                            targetUserId={userId}
                            isOwner={isOwner}
                            isAuthenticated={viewerAuthed}
                            locale={locale as "ja" | "en"}
                            variant="stats"
                        />
                    </div>
                            )}
                            {/* **ブロック中は出さない**（サーバーは必ず断るので、押せる形で置くと失敗する操作へ誘う）。
                                `key` で張り直さない——張り直すと二重送信の番人（`busyRef`）が外れる */}
                            {!isOwner && !blocked && (
                                <div className="flex-shrink-0 pb-1" data-testid="profile-follow">
                                    <FollowAction
                                        targetUserId={userId}
                                        isOwner={isOwner}
                                        isAuthenticated={viewerAuthed}
                                        locale={locale as "ja" | "en"}
                                        // ログインの案内の板に「誰を」を出す（札 #664）
                                        targetName={displayName ?? undefined}
                                        targetHandle={shownUsername ?? undefined}
                                    />
                                </div>
                            )}
                        </div>

                        <div className="lg:flex-1 lg:min-w-0" data-testid="profile-header-main">
                        {/* 名前 + @ユーザー名 + フォローボタン（同じ行の右端）。
                            縦の場所を使わずに主要アクションを見せるため。名前は truncate し、
                            ボタン側は縮ませないので、長い名前でも崩れない。 */}
                        <div className="mt-3 mb-1 flex items-start gap-3">
                            <div className="min-w-0 flex-1">
                                {/* 束 1 U3: 名前は明朝 26（iOS `JPFont.screenTitle`）。以前はゴシック 24／30 */}
                                <h1 className="font-serif font-bold flex items-center gap-2 min-w-0 m-0" style={{ fontSize: "26px", lineHeight: 1.3 }}>
                                    {/* 名前だけを切り詰め、印は縮ませない（長い名前でも印が消えない） */}
                                    <span className="truncate">{displayName ?? (locale === "en" ? "Anonymous" : "ユーザー")}</span>
                                    <VerifiedBadge verified={userProfile?.verified} size={20} locale={locale} />
                                    {/* 並びは owner の決定: 名前 → 封印 → Pro の印 → 初期メンバーの印 → 選んだメダル */}
                                    <ProMark pro={userProfile?.pro} style={userProfile?.proMarkStyle} size={20} locale={locale === "en" ? "en" : "ja"} />
                                    <EarlyMemberMark shown={userProfile?.earlyMark} size={20} locale={locale} />
                                    <NameBadge
                                        badges={userProfile?.badges}
                                        displayBadge={userProfile?.displayBadge}
                                        ownerName={displayName ?? (locale === "en" ? "Anonymous" : "ユーザー")}
                                        locale={locale === "en" ? "en" : "ja"}
                                        manageHref={isOwner ? ROUTES.BADGES : undefined}
                                    />
                                </h1>
                                <ProfileHandleLine
                                    username={shownUsername}
                                    homeLocation={userProfile?.homeLocation}
                                    locale={locale === "en" ? "en" : "ja"}
                                    className="mt-0.5"
                                />
                            </div>
                            {isOwner && (
                                // モックはここに枠線の「プロフィールを編集」（投稿はアバターの＋へ）。
                                // 人のページのフォローは顔の行の右へ移した（束 1 U2）
                                <Link
                                    href={ROUTES.PROFILE_EDIT}
                                    aria-label={locale === "en" ? "Edit profile" : "プロフィールを編集"}
                                    prefetch={false}
                                    className="flex-shrink-0 inline-flex items-center justify-center rounded-full bg-transparent ring-1 ring-white/15 text-white hover:bg-white/10 font-semibold transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white/70"
                                    style={{ fontSize: "13px", lineHeight: "18px", padding: "8px 14px", touchAction: "manipulation", minHeight: "44px" }}
                                >
                                    {locale === "en" ? "Edit" : "編集"}
                                </Link>
                            )}
                        </div>

                        {/* 自己紹介: 名前のすぐ下。**`break-words` を落とさない**——長い URL でページ全体が横に流れる */}
                        {shownBio && (
                            // 束 1 U3: 本文 15・text-2・行送り 1.7（iOS の `about` の行・`lineSpacing(6)`）。以前は 14・白85%
                            <p className="text-text-2 whitespace-pre-wrap break-words mt-2 mb-1" style={{ fontSize: "15px", lineHeight: 1.7 }}>{shownBio}</p>
                        )}

                    {/* 数字の行（モック）: 投稿 ／ フォロワー ／ フォロー中。いいねの合計は出さない。「うち非公開」は本人だけ。
                        **届く前に「0投稿」と言い切らない** */}
                    {!isOwner && (
                    <div className="flex items-end gap-2 py-4 border-b border-line" data-testid="profile-stats">
                        <div className={`${STAT_CELL_CLASS} min-w-0 min-h-11`}>
                            <span className={STAT_NUMBER_CLASS} style={{ fontSize: `${STAT_NUMBER_PX}px` }}>{photosResolved ? postCount : "…"}</span>
                            <span className={STAT_LABEL_CLASS} style={{ fontSize: `${STAT_LABEL_PX}px` }}>{locale === "en" ? "posts" : "投稿"}</span>
                            {photosResolved && hiddenCount > 0 && (
                                <span className="block text-white/50 mt-1" style={{ fontSize: "12px" }}>
                                    {locale === "en" ? `(${hiddenCount} private)` : `（うち非公開 ${hiddenCount}）`}
                                </span>
                            )}
                        </div>
                        <FollowButton
                            targetUserId={userId}
                            isOwner={isOwner}
                            isAuthenticated={viewerAuthed}
                            locale={locale as "ja" | "en"}
                            variant="stats"
                        />
                    </div>
                    )}

                    {/* 旅の記録（iOS の `TravelRecordView` と同じ形）。
                        人のページには公開写真だけの**数**を出し、国の名前、道すじの線、地図へのリンクは本人だけ（`TravelRecord`）。
                        距離は2枚以上・1km 以上のときだけ。国・地域は撮影地に国名が書かれた写真だけを数える。
                        **読み込みを待たない**: ビルド時の写真から最初の HTML に出す（待つと、下の写真の一覧が約 104〜122px 下がる） */}
                    {(() => {
                        const showDistance = travel.geoCount >= 2 && travel.distanceKm >= 1;
                        if (!showDistance && travel.countries.length === 0) return null;
                        return (
                            <TravelRecord
                                distanceKm={showDistance ? travel.distanceKm : null}
                                countries={travel.countries}
                                coordinates={travel.coordinates}
                                firstYear={travel.firstYear}
                                href={isOwner ? ROUTES.MAP : undefined}
                                locale={locale}
                            />
                        );
                    })()}

                    {/* 旅の一冊（iOS の `ProfileTripsLine`）。**本人だけ**。いちばん新しい一冊の札と、
                        2冊以上なら「すべての旅 · N冊」（旅のタブへ）。一冊も無ければ節ごと出さない */}
                    {isOwner && photosResolved && trips.length > 0 && (
                        <ProfileTripsLine trips={trips} userId={userId} isJa={locale !== "en"} onShowAll={() => setTab("trips")} />
                    )}

                    {shownWebsite && (
                        <div className="flex flex-wrap gap-3">
                            {/^https?:\/\//.test(shownWebsite) && (
                                <a
                                    href={shownWebsite}
                                    target="_blank"
                                    rel={UGC_LINK_REL}
                                    className="inline-flex items-center gap-1.5 text-xs text-white/50 hover:text-white/80 transition-colors"
                                >
                                    <GlobeAltIcon className="w-3.5 h-3.5" />
                                    <span className="truncate max-w-[180px]">{shownWebsite.replace(/^https?:\/\//, "")}</span>
                                </a>
                            )}
                        </div>
                    )}

                    {/* マイBGM: プレイリスト（検索曲・最大5曲）優先、URL貼付は埋め込み */}
                    {(userProfile?.songs?.length || (userProfile?.songPreviewUrl && userProfile?.songTitle)) ? (
                        <div className="mt-4">
                            <MusicCard
                                queueKey={`bgm:${userId}`}
                                songs={userProfile.songs?.length
                                    ? userProfile.songs
                                    : [{
                                        title: userProfile.songTitle!,
                                        artist: userProfile.songArtist,
                                        artwork: userProfile.songArtwork,
                                        previewUrl: userProfile.songPreviewUrl!,
                                        trackUrl: userProfile.songTrackUrl,
                                    }]}
                                label={locale === "en" ? "My BGM" : "マイBGM"}
                                locale={locale}
                                // 札の行 64（束 1 U8・Web だけのマイ BGM を iOS の札の行の形で残す）
                                row
                            />
                        </div>
                    ) : songEmbed && (
                        <div className="mt-4 rounded-2xl bg-surface ring-1 ring-line overflow-hidden max-w-md">
                            <div className="flex items-center gap-1.5 px-3.5 py-2.5">
                                <MusicalNoteIcon className="w-3.5 h-3.5 text-accent" />
                                <span className="text-[11px] tracking-widest uppercase text-white/50">{locale === "en" ? "My BGM" : "マイBGM"}</span>
                                <span className="ml-auto text-[12px] text-white/50">{musicServiceLabel(songEmbed.service)}</span>
                                {/* MV(YouTube)は大きいので折りたたみ式 */}
                                {songEmbed.service === "youtube" && (
                                    <button
                                        onClick={() => setMvOpen((v) => !v)}
                                        aria-expanded={mvOpen}
                                        // 2026-12-21 判断: 行の高さを変えずに押せる所だけ 44（`HIT_44`）
                                        className={`inline-flex items-center gap-0.5 text-[12px] text-white/60 hover:text-white active:scale-95 transition ${HIT_44}`}
                                    >
                                        {mvOpen ? (locale === "en" ? "Hide" : "畳む") : (locale === "en" ? "Play MV" : "MVを開く")}
                                        <ChevronDownIcon className={`w-3.5 h-3.5 transition-transform ${mvOpen ? "rotate-180" : ""}`} />
                                    </button>
                                )}
                            </div>
                            {songEmbed.service === "youtube" ? (
                                mvOpen && (
                                    <div className="relative w-full" style={{ aspectRatio: "16 / 9" }}>
                                        <iframe
                                            src={songEmbed.embedUrl}
                                            title="マイBGM"
                                            className="absolute inset-0 w-full h-full"
                                            allow="encrypted-media; picture-in-picture; web-share"
                                            referrerPolicy="strict-origin-when-cross-origin"
                                            loading="lazy"
                                        />
                                    </div>
                                )
                            ) : (
                                <iframe
                                    src={songEmbed.embedUrl}
                                    title="マイBGM"
                                    className="w-full"
                                    style={{ height: songEmbed.height ?? 152 }}
                                    allow="encrypted-media; autoplay; clipboard-write"
                                    loading="lazy"
                                />
                            )}
                        </div>
                    )}


                    {/* **編集は名前の右の枠線ボタン、投稿はアバターの「＋」へ移した**
                        （最終版モック）。ここに在った2つ並びのボタン行は無くなった。
                        `postBtnRef` は `PostSheet` の戻り先として＋ボタンが持つ */}
                    {/* 2026-10-11 判断: 本人の「下書き →」〜「メダル →」と人の「メダル N →」は**右列の中**
                        （件数の下）に置く。右列の外に置いていたので、PC（lg の横並び）では3つ目の列として
                        カバーの帯の右上に浮いていた。スマホは縦に積むので並びは変わらない */}

                    {isOwner && (
                        <div className="mt-2 text-center">
                            <Link
                                href={ROUTES.DRAFTS}
                                prefetch={false}
                                className="inline-flex items-center justify-center px-3 py-1.5 text-sm text-white/60 hover:text-white transition-colors"
                                style={{ touchAction: "manipulation" }}
                            >
                                {locale === "en" ? "Drafts →" : "下書き →"}
                            </Link>
                            {/* ストーリーのアーカイブ（本人だけ）。輪はハイライトで、
                                アーカイブそのものは輪にしない——入口はここ */}
                            <Link
                                href={ROUTES.STORY_ARCHIVE}
                                prefetch={false}
                                className="inline-flex items-center justify-center px-3 py-1.5 text-sm text-white/60 hover:text-white transition-colors"
                                style={{ touchAction: "manipulation" }}
                            >
                                {locale === "en" ? "Archive →" : "アーカイブ →"}
                            </Link>
                            {/* 旅行プラン（本人だけ）。**他人のページには出さない**
                                ——中身は本人しか読めないので、押しても
                                「ログインしてください」にしかならない
                                （計画書 §11「本人のページだけ」） */}
                            <Link
                                href={ROUTES.TRIPS}
                                prefetch={false}
                                className="inline-flex items-center justify-center px-3 py-1.5 text-sm text-white/60 hover:text-white transition-colors"
                                style={{ touchAction: "manipulation" }}
                            >
                                {locale === "en" ? "Trips →" : "旅行プラン →"}
                            </Link>
                            {/* メダルの棚と名前の横の設定（本人だけ・2026-10-11） */}
                            <Link href={ROUTES.BADGES} prefetch={false} className="inline-flex items-center justify-center px-3 py-1.5 text-sm text-white/60 hover:text-white transition-colors" style={{ touchAction: "manipulation", minHeight: 44 }}>
                                {locale === "en" ? "Medals →" : "メダル →"}
                            </Link>
                        </div>
                    )}
                    {/* 人のページのメダルの入口は、写真の格子の上の右端（束 1 U9） */}
                    </div>{/* /PC の右列 */}

                    </div>
                </div>
            </div>

            {/* ストーリー（24時間で消える投稿）。**本人のページだけ**——出るのは
                自分とフォローしている人のぶんで、他人のページに置く筋が無い */}
            {isOwner && (
                <div className="max-w-5xl mx-auto px-4 sm:px-6 md:px-8 pb-2">
                    <StoriesBar />
                </div>
            )}

            {/* ハイライト（アーカイブから束ねた輪・⑦）。**誰のページにも、誰にでも出る**
                ——それがハイライトの役目（本人だけのアーカイブは輪にしない）。
                0件なら本人以外には何も描かない。本人には「新規」と鉛筆が付く */}
            <HighlightsRow
                userId={userId}
                displayName={displayName ?? (locale === "en" ? "Anonymous" : "ユーザー")}
                isOwner={isOwner}
                isAuthenticated={viewerAuthed}
                ownUserId={isOwner ? userId : null}
                locale={locale as "ja" | "en"}
            />

            {/* コンテンツ（黒背景）: 投稿・本人だけの札。束 1 W6: 写真の格子は中央 1200 */}
            <div className="max-w-[1200px] mx-auto px-4 sm:px-6 md:px-8">
                {/* タブバー。🔴 **`aria-pressed` ではなく本物のタブ**（`role="tab"` ＋ `aria-selected` ＋ 矢印キー）
                    ——押し直しても外れないので、`aria-pressed` だと嘘になる */}
                {/* 下線の札（v2 の板）: 選んでいる札は真鍮の字と下線 2px・下に髪線。
                    札が1つだけの間は並びごと出さない */}
                <div className={`flex items-end gap-[22px] mb-[2px] overflow-x-auto ${hasTabs ? "border-b border-line" : ""}`} style={{ scrollbarWidth: "none" }}>
                {hasTabs && <div
                    role="tablist"
                    aria-label={locale === "en" ? "Profile sections" : "プロフィールの表示"}
                    className="flex gap-[22px]"
                >
                    {tabOrder.map((key) => {
                        const active = tab === key;
                        return (
                            <button
                                key={key}
                                type="button"
                                role="tab"
                                id={`profile-tab-${key}`}
                                aria-selected={active}
                                aria-controls={`profile-panel-${key}`}
                                // roving tabindex（停止点は選択中の1つだけ）
                                tabIndex={active ? 0 : -1}
                                onClick={() => setTab(key)}
                                onKeyDown={onTabKeyDown}
                                data-profile-tab={key}
                                // 選んでいるタブは真鍮＋太字＋2px の下線（`tabStyles.ts`・iOS v2・ホームのタブと同じ定数）。
                                // 並びと寸法は v2 の板の下線の札（字だけ・高さ 44・15px）。以前はアイコン付きで
                                // その人のテーマ色の線を上辺に引いていた（白字のまま・`text-xs`）
                                className={`${TAB_BASE} ${active ? TAB_ON : TAB_OFF}`}
                                style={{ height: "44px", touchAction: "manipulation" }}
                            >
                                {TAB_LABELS[key][locale === "en" ? "en" : "ja"]}
                            </button>
                        );
                    })}
                </div>}
                {/* 人のページ: 持っているメダルの一覧（Web だけ・名前の横に選んでいない人にも入口）。右端の字のボタン（束 1 U9） */}
                {!isOwner && (
                    <span className="ml-auto flex-shrink-0">
                        <MedalsButton badges={userProfile?.badges} ownerName={displayName ?? (locale === "en" ? "Anonymous" : "ユーザー")} locale={locale === "en" ? "en" : "ja"} />
                    </span>
                )}
                </div>

                {/* タブ内容: 横スワイプでタブ切替 */}
                <div
                    data-testid="tab-swipe-area"
                    onPointerDown={onTabPointerDown}
                    onPointerUp={onTabPointerUp}
                    onClickCapture={onTabClickCapture}
                    onPointerCancel={() => { swipeStartRef.current = null; swallowClickRef.current = false; }}
                    style={{ touchAction: "pan-y" }}
                >
                {/* 写真の格子（投稿、日常、人気） */}
                {!tabWaits && tab !== "trips" && (
                    // **`role="tabpanel"` で包む。** タブが `aria-controls` で
                    // 指す先が無いと、支援技術が「どれの中身か」を辿れない
                    <div id={`profile-panel-${tab}`} {...(hasTabs ? { role: "tabpanel", "aria-labelledby": `profile-tab-${tab}` } : {})}>
                    {// 分かるまでは何も出さない。**待っている間に「無い」と
                    // 言わない**（言ってしまうと、写真がある人のページでも
                    // 空の案内が一瞬出る）
                    // 待っている間は格子と同じ形の灰の骨組み（0.3 秒より早く届けば何も出さない）。
                    // 空は共通の形（`StateViews`・iOS の `EmptyState`）
                    gridPhotos.length === 0 ? (photosResolved && dailyPhotos ? (
                        <EmptyState
                            className="py-16"
                            icon={<PhotoStackIcon className="w-7 h-7" />}
                            message={locale === "en" ? "No photos yet." : "まだ写真がありません。"}
                            action={isOwner ? { label: locale === "en" ? "Share your first photo" : "最初の写真を投稿", href: ROUTES.UPLOAD } : undefined}
                            testId="profile-posts-empty"
                        />
                    ) : <LoadingState kind="grid" locale={locale === "en" ? "en" : "ja"} testId="profile-posts-loading" />) : (
                        // **スマホ（640px 未満）は端から端まで**（iOS の格子と同じ・2026-10-21）。外枠の左右 16px を打ち消す。
                        // 投稿と日常は切らずに高さをそろえた段。人気だけは1枚目を大きく見せる 4:5 の格子のまま（3列、1024 以上 4列、1440 以上 5列）
                        <div className={`pb-8 ${tab === "popular" ? "grid grid-cols-3 lg:grid-cols-4 min-[1440px]:grid-cols-5 gap-[2px] -mx-4 sm:mx-0" : `${ROW_LIST} ${ROW_BLEED}`}`} data-testid="profile-grid">
                            {gridPhotos.map((photo, i) => (
                                <PhotoCard
                                    key={photo.id}
                                    cell={tab === "popular" ? undefined : rowCells[i]}
                                    lead={tab === "popular" && i === 0}
                                    showLikes={tab !== "popular"}
                                    priority={i < PROFILE_PRIORITY_THUMBS}
                                    onDelete={isOwner ? setPhotoToDelete : undefined}
                                    photo={photo}
                                    locale={locale}
                                    isOwner={isOwner}
                                    onTogglePublish={handleTogglePublish}
                                    pinned={pinnedPhotoIds.includes(photo.id)}
                                    onTogglePin={isOwner ? (id, pin) => void togglePin(id, pin) : undefined}
                                />
                            ))}
                        </div>
                    )
                    }
                    {dailyCursor && gridPhotos === dailyGrid && gridPhotos.length > 0 && (
                        <div className="flex justify-center pb-8">
                            <button type="button" onClick={() => void loadMoreDaily()} disabled={loadingMoreDaily} className={STATE_RETRY_CLASS} style={{ touchAction: "manipulation" }}>
                                {locale === "en" ? "Show more" : "さらに表示"}
                            </button>
                        </div>
                    )}
                    </div>
                )}

                {/* 旅の一冊の棚（公開写真から自動でまとまる）。本人だけ */}
                {isOwner && tab === "trips" && (
                    <div role="tabpanel" id="profile-panel-trips" aria-labelledby="profile-tab-trips" className="pt-4 pb-8" data-testid="profile-trips-panel">
                        {photosResolved
                            ? <TripShelfList trips={trips} userId={userId} isJa={locale !== "en"} />
                            : <LoadingState kind="rows" locale={locale === "en" ? "en" : "ja"} testId="profile-trips-loading" />}
                    </div>
                )}
                {tabWaits && <LoadingState kind="rows" locale={locale === "en" ? "en" : "ja"} testId="profile-tab-restoring" />}
                </div>
            </div>

            {/* 投稿する（写真／ストーリーの2択）。「＋」と同じ部品 */}
            {postOpen && <PostSheet onClose={closePost} locale={locale} restoreRef={postBtnRef} storyBarHere={() => isOwner} />}

            {/* プロフィールQRコード */}
            {qrOpen && (
                <div
                    ref={qrRef}
                    className="fixed inset-0 z-[60] flex items-center justify-center bg-black/70 backdrop-blur-sm px-6"
                    onClick={() => setQrOpen(false)}
                    role="dialog"
                    aria-modal="true"
                    aria-label={locale === "en" ? "Profile QR code" : "プロフィールQRコード"}
                >
                    <div
                        className="w-full max-w-[300px] rounded-3xl bg-white p-6 text-center shadow-2xl story-media-in"
                        onClick={(e) => e.stopPropagation()}
                    >
                        {qrDataUrl ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img src={qrDataUrl} // ダイアログ名（プロフィールQRコード）と直下の説明で足りるので、
                                // 画像そのものは飾り扱いにする（同じことを二度読ませない）
                                alt="" className="w-full rounded-xl" />
                        ) : (
                            <div className="aspect-square flex items-center justify-center">
                                <div className="w-8 h-8 border-2 border-black/20 border-t-black/60 rounded-full animate-spin" />
                            </div>
                        )}
                        <p className="mt-3 text-sm font-bold text-black truncate">
                            {displayName ?? (locale === "en" ? "Profile" : "プロフィール")}
                        </p>
                        <p className="mt-0.5 text-[12px] text-black/55">
                            {locale === "en" ? "Scan to open this profile" : "スキャンしてプロフィールを開く"}
                        </p>
                        <button
                            onClick={() => setQrOpen(false)}
                            className="mt-4 w-full py-2.5 rounded-full bg-black text-white text-sm font-semibold active:scale-[0.98] transition"
                        >
                            {locale === "en" ? "Close" : "閉じる"}
                        </button>
                    </div>
                </div>
            )}
            <DeleteConfirmModal
                photo={photoToDelete}
                isOpen={!!photoToDelete}
                onClose={() => setPhotoToDelete(null)}
                onConfirm={handleDeletePhoto}
                locale={locale as "ja" | "en"}
                deleting={deletingPhoto}
            />
        </main>
    );
}
