"use client";

import { toastDeleteFailed } from "../../lib/utils/deleteFailedToast";
import { usablePhotoRows } from "../../lib/utils/apiRows";
import { sanitizeProfile } from "../../lib/utils/profileShape";
import React, { useEffect, useLayoutEffect, useState, useMemo, useCallback, useRef } from "react";
import Link from "next/link";
import { BookmarkIcon, BriefcaseIcon, ChatBubbleOvalLeftIcon, ChevronDownIcon, ClockIcon, Cog6ToothIcon, GlobeAltIcon, LinkIcon, LockClosedIcon, NoSymbolIcon, PaperAirplaneIcon, PencilSquareIcon, PhotoIcon, QrCodeIcon, TrophyIcon } from "@heroicons/react/24/outline";
import { parseMusicEmbed, musicServiceLabel } from "../../lib/utils/music";
import { swipeDirection, stepInList } from "../../lib/utils/swipe";
import { routeCoordinates, connectKm, countriesInOrder, firstYear } from "../../lib/utils/travelRoute";
import { prefectureByName } from "../../lib/data/prefectures";
import { prefectureInText } from "../../lib/utils/photoPrefecture";
import ProfileTabs, { type ProfileTab } from "./ProfileTabs";
import TravelLine from "./TravelLine";
import { profileTripPhotos, shelfTrips } from "../../lib/utils/tripBook";
import { arrangedForProfile } from "../../lib/utils/photoOrder";
import { isDaily, popularForProfile } from "../../lib/utils/photoKind";
import { fetchDailyOf } from "../../lib/utils/dailyFeed";
import { hapticTap } from "../../lib/utils/haptics";
import MusicCard from "../components/MusicCard";
import FollowButton, { FollowAction } from "../components/FollowButton";
import { useLocale } from "../i18n/context";
import { useToast } from "../../lib/hooks/useToast";
import type { Photo } from "@/lib/data/photos";
import { log } from "../../lib/utils/log";
// **公開ページ**（サイトマップに載る）なので、未ログインの訪問者にも描かれる。
// 薄い入口から引いて、端末に痕跡が無ければ認証 SDK を読み込まない
import { getCurrentSession } from "../../lib/auth/session";
import { noteFollowSevered } from "../../lib/hooks/useFollow";
import { copyToClipboard, shareToTwitter, shareToLine } from "../../lib/utils/share";
import { publicFetch, userFetch, userPublicFetch, readApiError, sessionErrorMessage } from "../../lib/utils/api";
import { ROUTES } from "../../lib/routes";
import { toastWithStaticPage } from "../../lib/utils/staticPage";
import UserAvatar from "../components/UserAvatar";
import { MoreLink } from "../components/SectionHead";
import { EmptyState, LoadingState, STATE_RETRY_CLASS } from "../components/StateViews";
import OfflineBand from "../components/OfflineBand";
import ProfileQrSheet from "./ProfileQrSheet";
import { PhotoCard } from "./ProfilePhotoCard";
import BackRow from "../components/BackRow";
import MoreMenu, { type MoreMenuItem } from "../components/MoreMenu";
import ConfirmSheet from "../components/ConfirmSheet";
import { PAGE_BOX } from "../components/spotListShape";
import { toastFailed } from "../../lib/utils/failedToast";
import ProfileCover, { CoverFrame, coverIsMissing, profileCoverUrl } from "../components/ProfileCover";
import ProfileHandleLine from "../components/ProfileHandleLine";
import { STAT_NUMBER_CLASS, STAT_LABEL_CLASS, STAT_CELL_CLASS } from "../components/statCellStyle";
import dynamic from "next/dynamic";
import DeleteConfirmModal from "../components/DeleteConfirmModal";
import HighlightsRow from "../components/stories/HighlightsRow";
import PHOTOS_JSON from "../data/photos.json";
import VerifiedBadge from "../components/VerifiedBadge";
import EarlyMemberMark from "../components/EarlyMemberMark";
import { ProMark, NameBadge, MedalListDialog } from "../components/ProfileNameMarks";
import { ownedBadges, type BadgeKey, type BadgeMap, type ProMarkStyle } from "../../lib/data/badges";
import { useSignedImageRefetch } from "../../lib/hooks/useSignedImageRefetch";
import { useReturnState } from "../../lib/hooks/useReturnState";
import ProfileColorRing from "../components/ProfileColorRing";
import { INLINE_BTN, INLINE_BTN_STYLE, INLINE_LINE } from "../components/buttonStyles";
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

/**
 * ストーリーの一覧。**遅延読み込みにする**（重い部品で、訪問者には描かない）。
 * 読み込みが済む前に選んだファイルは `storyHandoff` が預かる
 */
const StoriesBar = dynamic(() => import("../components/stories/StoriesBar"), { ssr: false });
// 本棚は本人が札を開いたときだけ読む（公開のプロフィールの最初の JS に載せない）
const TripBookshelf = dynamic(() => import("./TripBookshelf"), { ssr: false });
const TravelRecord = dynamic(() => import("./TravelRecord"), { ssr: false });

/** 開いている札の控えの鍵（同じタブの中だけ・`useReturnState`） */
const PROFILE_TAB_KEY = "profile:tab";
/** 頭の右上の丸（しおり、設定） */
const TOP_ICON = "inline-flex h-11 w-11 items-center justify-center rounded-full text-white transition-colors hover:bg-white/10 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent";

/** 最初の行のぶんだけ先に読む（3列） */
const PROFILE_PRIORITY_THUMBS = 3;
/** ストーリーとハイライトの見出し。スマホは丸の並びだけで分かるので読み上げだけ、PC は眉で見せる */
const RINGS_HEADING = "sr-only lg:not-sr-only lg:mb-3 lg:eyebrow lg:eyebrow-line lg:text-accent";

/**
 * @param initialBio ビルド時に分かっている自己紹介（`/users/<id>` の静的生成だけが渡す）。
 *   **JS が走る前の本文に出すため**——実測でこのページの静的本文は**131文字**
 *   （見出しと `…` だけ）で、自己紹介は `<head>` の `description` と JSON-LD には
 *   出ているのに**本文には1文字も無かった**。索引に載るページで、しかも
 *   本人が書いた唯一の自己記述なので、ここに出す価値がいちばん高い。
 *   **`/users?id=` のクエリ版は渡さない**（あちらはビルド時に相手が決まらない）。
 * @param initialUsername ビルド時に分かっているユーザー名（`@` 無し。`/users/<id>` だけが渡す）。
 *   2026-11-11 判断（journey.photo-ios#525）: 「<ユーザー名> journey photo」で探されたときに
 *   当たるよう、**JS が走る前の本文に `@ユーザー名` を出す**。それまでは API を読んだあとにしか
 *   出ず、本番の最初の HTML に1回も無かった。扱いは `initialBio` と同じ「届くまでの控え」。
 * @param initialWebsite 同じくサイトの URL。あとから1行増えると、下の写真の一覧が下がる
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
    /**
     * 本人の一覧（`GET /user/photos`）を受け取れたか。旅の一行はこれで決める——ビルド時の公開分だけで数を出すと、
     * 届いたときに数と地図の色が変わる。**一度受け取ったら、取り直しの間も `ready` のまま**（骨組みへ戻さない）
     */
    const [ownList, setOwnList] = useState<"loading" | "failed" | "ready">("loading");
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
                            setOwnList("ready");
                            setPhotosResolved(true);
                            return; // 公開一覧は見ない（下書き・非公開まで含む正）
                        }
                    }
                    // **公開一覧で代用しない・一覧そのものを出さない。** 非公開の写真が消えたように、または公開中のように見えて、
                    // 目のアイコンから本当に再公開させてしまう。失敗は失敗と伝える
                    log.warn("自分の写真一覧を取得できませんでした");
                    setPhotos([]);
                    setDailyPhotos([]);
                    setOwnList("failed");
                    setLoadError("ownPhotos");
                    // 失敗も「分かった」に数える。分からないままにすると、
                    // 上の警告バーだけが出てタブの中身が永久に無言になる
                    setPhotosResolved(true);
                    return;
                }

                // 人の日常。**一覧をこれに待たせない**。読めなければ前の分を残し、上の帯で言う
                void fetchDailyOf(userId, !!sessionResult, null, controller.signal)
                    .then((page) => {
                        if (controller.signal.aborted) return;
                        setDailyPhotos(page.items);
                        setDailyCursor(page.nextCursor);
                    })
                    .catch((e) => {
                        if (controller.signal.aborted) return;
                        log.warn("日常の写真を取得できませんでした", e);
                        setDailyPhotos((prev) => prev ?? []);
                        setLoadError((prev) => prev ?? "photos");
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
                    // 前に受け取った一覧は残っているので、その数のまま
                    setOwnList((prev) => (prev === "ready" ? prev : "failed"));
                    setDailyPhotos((prev) => prev ?? []);
                    setPhotosResolved(true);
                }
            }
        };
        setLoadError(null);
        setPhotosResolved(false);
        void load();
        return () => controller.abort();
    }, [userId, reloadKey, loadOwnPins]);

    // **自分の一覧の絞った写真は期限つきの URL**（`/user/photos` が署名する・10〜15分）。
    // 開いたまま期限が過ぎて画像が割れたら、一覧を取り直して新しい URL をもらう
    // （2026-10-18 判断・札 #294）。人のページは、ログインしていれば絞った日常の写真が署名つきで届く
    const reloadSigned = useCallback(() => setReloadKey((k) => k + 1), []);
    useSignedImageRefetch(reloadSigned, isOwner || viewerAuthed);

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
    /** 人気（だれでも見られる旅の写真のうち、いいねの多い順）。数は画面に出さない */
    const popular = useMemo(() => popularForProfile(photos), [photos]);
    const postCount = visiblePhotos.length + daily.length;
    // **本人と訪問者で「投稿 N」が違う。** 本人は下書き・非公開を含むので、
    // 同じページの OGP（公開ぶんで数える）とも食い違う。数を揃えると
    // 「下書きが数に入らない＝増えていない」に見えるので、**本人にだけ
    // 内訳を添えて**食い違いの理由が分かるようにする。
    const hiddenCount = isOwner ? [...photos, ...daily].filter((p) => p.published === false).length : 0;
    const [tab, setTab] = useState<ProfileTab>("posts");
    // 日常に投稿した直後は、その札を開いて見せる（投稿の画面が `#daily` を付けて送る）
    useLayoutEffect(() => { if (window.location.hash === "#daily") setTab("daily"); }, []);
    /**
     * **1件見て「戻る」で帰ってきたら、同じ札に戻す**（2026-12-21）。新しく開いたときは投稿の札から（`useReturnState`）
     */
    const restoreTab = useCallback((raw: unknown) => {
        const saved = raw as { userId?: unknown; tab?: unknown };
        if (saved.userId !== userId) return;
        // `#daily` で開いてから投稿の札に替えた人もいるので、投稿も戻す
        if (saved.tab === "posts" || saved.tab === "daily" || saved.tab === "popular" || saved.tab === "shelf") setTab(saved.tab);
    }, [userId]);
    useReturnState(PROFILE_TAB_KEY, { userId, tab }, restoreTab);
    /** 札の並び。中身の無い札は出さない。日常は旅と両方あるときだけ分ける。本棚は本人だけ */
    const tabs: ProfileTab[] = ["posts", ...(visiblePhotos.length > 0 && daily.length > 0 ? ["daily" as const] : []), ...(popular.length > 0 ? ["popular" as const] : []), ...(isOwner ? ["shelf" as const] : [])];
    const tabsRef = useRef(tabs);
    tabsRef.current = tabs;
    const hasTabs = tabs.length > 1;
    // 戻った直後は、まだ本人かどうかも、いいねの数も届いていない。届くまで骨組みを出し
    // （投稿の格子を一瞬出してから替えない）、その札が無いと分かったら投稿の札へ
    const tabWaits = !tabs.includes(tab);
    if (tabWaits && photosResolved && dailyPhotos) setTab("posts");
    /** 札があるときだけ、中身に札との結びつきを付ける */
    const panel = (key: ProfileTab) => hasTabs ? { role: "tabpanel", id: `profile-panel-${key}`, "aria-labelledby": `profile-tab-${key}` } : {};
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
    /** カバーが出ているか（出ていれば、スマホで顔をその下の縁に重ねる） */
    const [coverShown, setCoverShown] = useState(false);
    /** ブロック中か。開いたときに `GET /user/blocks` で合わせ、この画面で押した分も足す */
    const [blocked, setBlocked] = useState(false);
    const [blocking, setBlocking] = useState(false);
    // 開いたときの一覧が、この画面で押した解除よりあとから着地して
    // 「ブロック中」に戻さないための番号
    const blockLookup = useRef(0);
    /** ブロックを確かめる窓（お互いのフォローが外れて戻らないので、押す前に言う） */
    const [blockAsk, setBlockAsk] = useState(false);
    // プロフィールQRコード（対面共有用）
    const [qrOpen, setQrOpen] = useState(false);
    const qrBtnRef = useRef<HTMLButtonElement | null>(null);
    /** 人の頁の「…」から開くメダルの一覧 */
    const [medalsOpen, setMedalsOpen] = useState(false);
    /** 「…」のボタン。メニュー、確かめる窓、メダルの一覧を閉じたら、ここへフォーカスを戻す */
    const moreBtnRef = useRef<HTMLButtonElement | null>(null);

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
        const failed = (why: string) => {
            if (why) showToast(why, "error");
            else toastFailed(showToast, next
                ? { ja: "ブロックできませんでした", en: "Couldn't block" }
                : { ja: "ブロックを解除できませんでした", en: "Couldn't unblock" }, locale);
        };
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
                const en = locale === "en";
                const who = displayName ? (en ? displayName : `${displayName}さん`) : (en ? "this user" : "この人");
                // 解除の場所（設定）まで言う。ここでしかブロックしない人は、戻せる所をほかで知れない
                showToast(next
                    ? (en ? `You blocked ${who}. You can unblock them from “Blocked users” in Settings.`
                        : `${who}をブロックしました。解除は、設定の「ブロックした人」からできます。`)
                    : (en ? "Unblocked" : "ブロックを解除しました"), "success", next ? 6000 : 3000);
            } else {
                failed(await readApiError(res, ""));
            }
        } catch {
            failed("");
        } finally {
            setBlocking(false);
            setBlockAsk(false);
        }
    }, [userId, blocked, blocking, displayName, locale, showToast]);

    const [mvOpen, setMvOpen] = useState(false);

    // タブを横スワイプで切り替え。
    // Pointer Events で PC(マウス)・スマホ(タッチ)・ペンを一本化。
    // touch-action: pan-y を併用し、縦スクロールは残しつつ横ジェスチャを JS が拾う。
    const swipeStartRef = useRef<{ x: number; y: number } | null>(null);
    const swallowClickRef = useRef(false);
    const onTabPointerDown = useCallback((e: React.PointerEvent) => {
        // 写真の「…」のシートは body の直下に出るが、出来事は React の親へ伝わる。ここの外の指は数えない
        if (!e.currentTarget.contains(e.target as Node)) { swipeStartRef.current = null; return; }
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
        if (dir !== 0 && tabsRef.current.length > 1) {
            hapticTap(8);
            swallowClickRef.current = true;
            setTab((cur) => stepInList(tabsRef.current, tabsRef.current.includes(cur) ? cur : "posts", dir));
        }
    }, []);
    /** スワイプで切り替えた直後の click を止める（捕捉フェーズで拾う） */
    const onTabClickCapture = useCallback((e: React.MouseEvent) => {
        if (!swallowClickRef.current) return;
        swallowClickRef.current = false;
        e.preventDefault();
        e.stopPropagation();
    }, []);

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

    // ピン留め（投稿タブ先頭に固定・最大3枚・全員に見える）
    /** 画面に出す自己紹介。**届いたら控えは使わない**——`??` で繋ぐと、消した自己紹介が次のビルドまで残る */
    const shownBio = userProfile ? userProfile.bio : initialBio;
    /** 画面に出すユーザー名。自己紹介と同じく「届くまでの間だけ控え」（消した人に古い名前を残さない） */
    const shownUsername = userProfile ? userProfile.username : initialUsername;
    const shownWebsite = userProfile ? userProfile.website : initialWebsite;

    const pinnedPhotoIds = useMemo(() => userProfile?.pinnedPhotoIds ?? [], [userProfile?.pinnedPhotoIds]);
    /** 左の列（PC で残る）の高さ。画面より高いときは、下の端まで見えてから止まるように `top` を引く */
    const asideRef = useRef<HTMLDivElement | null>(null);
    useEffect(() => {
        const el = asideRef.current;
        if (!el || typeof ResizeObserver === "undefined") return;
        const ro = new ResizeObserver(() => el.style.setProperty("--aside-h", `${el.offsetHeight}px`));
        ro.observe(el);
        return () => ro.disconnect();
    }, []);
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
                ? (locale === "en" ? "Pinned to top" : "先頭に固定しました")
                : (locale === "en" ? "Unpinned" : "固定をやめました"),
            // **配列ではなく増減を送る。** この画面はプロフィールを開いた
            // ときに1回読むだけなので、PC のタブを開いたままスマホで
            // ピン留めすると、次に PC でピン留めしたときスマホの分が
            // 消えていた（サーバーは新しい rev を普通に書けるため、
            // 競合として検出されない）。
            { pinPhotoId: photoId, pin },
        );
    }, [userProfile?.pinnedPhotoIds, saveProfilePatch, locale]);

    /** いま格子に並べる写真の元。旅が無く日常だけの人は、投稿の札にそのまま日常を並べる */
    const gridSource = tab === "daily" || visiblePhotos.length === 0 ? daily : visiblePhotos;
    // 投稿と日常の並び: 固定した写真が先頭、続いて本人が並べた順（並べていなければ新しい順）。iOS と同じく1つの格子に続ける
    const orderedPhotos = useMemo(() => arrangedForProfile(gridSource, pinnedPhotoIds), [gridSource, pinnedPhotoIds]);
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
    // **距離と線は同じ写真・同じ順**（`routeCoordinates`）。並べ方は年表と同じ規則
    // （`compareOldest`）——`Date.parse` で並べていた頃は、ゾーン無しの `T` 形式
    // （EXIF 由来の撮影日）がローカル時刻として読まれ、見えている距離が閲覧者の
    // タイムゾーンで変わりえた。**日時を読めない写真は入れない**（つなぐ順が決まらない
    // 写真を、いちばん古い場所として数えると1脚ぶん距離が増える）。
    //
    // 頭の下には1行だけ（`TravelLine`）。詳しい記録は本棚の札の中で、本人にだけ出す。
    // 人のページは**その人の公開写真だけ**から数え（`profileTripPhotos`）、**ブロックの関係なら
    // 何も作らない**。本人は自分の写真すべて。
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
            prefSlugs: [...new Set(travelSource.map((p) => prefectureByName(prefectureInText(p.location))?.slug))].filter((x): x is string => !!x),
        };
    }, [travelSource]);

    // 旅の一冊の棚（iOS の `TripBook.shelfTrips`）。**本人のページでも公開写真だけ**——
    // 一冊のページ（`/users/trip`）は誰が開いても公開写真から作るので、本人の棚にだけ
    // 非公開の一冊が並ぶと、押した先で「見つかりません」になる
    const trips = useMemo(() => (isOwner ? shelfTrips(tripPhotos) : []), [isOwner, tripPhotos]);
    const tabBarRef = useRef<HTMLDivElement | null>(null);
    /** 旅の一行から本棚を開く。押した行は離れた所にあるので、札へフォーカスを移し、見えにくければ上へ送る */
    const openShelf = useCallback(() => {
        setTab("shelf");
        requestAnimationFrame(() => {
            document.getElementById("profile-tab-shelf")?.focus({ preventScroll: true });
            const bar = tabBarRef.current;
            const box = bar?.getBoundingClientRect();
            // 72 は上の帯の高さ。画面の下の方にあるときも、開いた中身が見えないので送る
            if (!box || (box.top >= 72 && box.top <= window.innerHeight * 0.6)) return;
            // `auto` だと `html` の `scroll-behavior: smooth` に従うので、動きを減らす人には `instant` で言い切る
            const still = window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches;
            bar?.scrollIntoView?.({ block: "start", behavior: still ? "instant" : "smooth" });
        });
    }, []);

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
                toastDeleteFailed(showToast, locale === "en", await readApiError(res, ""));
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
            toastDeleteFailed(showToast, locale === "en", sessionErrorMessage(e));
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
        if (await copyToClipboard(shareUrl)) showToast(locale === "en" ? "Link copied" : "リンクをコピーしました", "success");
        else toastFailed(showToast, { ja: "リンクをコピーできませんでした", en: "Couldn't copy the link" }, locale);
    }, [locale, showToast, shareUrl]);

    const en = locale === "en";
    const lang = en ? "en" : "ja";
    const shownName = displayName ?? (en ? "Anonymous" : "ユーザー");

    // 「…」の中身（板 People_profile_sp_menu）。ブロックは、ログインした人がほかの人の頁を見ているときだけ
    // （口が断るので、ログイン前と本人には出さない）
    const medalCount = ownedBadges(userProfile?.badges).length;
    const menuItems: MoreMenuItem[] = [
        // 本人だけの置き場。中身は本人しか読めないので、人の頁には出さない
        ...(isOwner ? [
            { key: "drafts", icon: PencilSquareIcon, label: en ? "Drafts" : "下書きを見る", note: en ? "Photos before you publish them" : "公開する前の写真", href: ROUTES.DRAFTS },
            { key: "archive", icon: ClockIcon, label: en ? "Story archive" : "ストーリーのアーカイブを見る", note: en ? "Stories older than 24 hours" : "24時間を過ぎたストーリー", href: ROUTES.STORY_ARCHIVE },
            { key: "trips", icon: BriefcaseIcon, label: en ? "Trip plans" : "旅行プランを見る", href: ROUTES.TRIPS },
            { key: "medals", icon: TrophyIcon, label: en ? "Badges" : "バッジを見る", note: en ? "Choose one to show by your name" : "名前の横に飾る1つを選べます", href: ROUTES.BADGES },
        ] : medalCount > 0 ? [
            { key: "medals", icon: TrophyIcon, label: en ? `Medals (${medalCount})` : `メダルを見る（${medalCount}個）`, onSelect: () => setMedalsOpen(true) },
        ] : []),
        { key: "copy", icon: LinkIcon, label: en ? "Copy link" : "リンクをコピーする", onSelect: () => void handleShareProfile() },
        { key: "x", icon: PaperAirplaneIcon, external: true, label: en ? "Share on X" : "X で共有する", onSelect: () => shareToTwitter(shareUrl, displayName ?? "") },
        { key: "line", icon: ChatBubbleOvalLeftIcon, external: true, label: en ? "Share on LINE" : "LINE で共有する", onSelect: () => shareToLine(shareUrl, displayName ?? "") },
        ...(!isOwner && viewerAuthed ? [blocked
            ? { key: "unblock", icon: NoSymbolIcon, label: en ? "Unblock" : "ブロックを解除する", onSelect: () => void toggleBlock() }
            : {
                key: "block", icon: NoSymbolIcon, danger: true, label: en ? "Block this user" : "この人をブロックする",
                note: en ? "Follows in both directions are removed too" : "お互いのフォローも外れます", onSelect: () => setBlockAsk(true),
            }] : []),
    ];

    const errorBand = loadError && (
        // 取得の失敗を無言にしない。プロフィールが「未設定の人」に、オーナーの一覧が「非公開が消えた」ように見える。
        // 前に読めた分は下に出したまま、上に帯を置く
        <div className={isOwner ? "mb-3" : "pt-3"} data-testid="profile-load-error">
            <OfflineBand
                locale={lang}
                what={loadError === "ownPhotos" ? (en ? "your photo list" : "自分の写真の一覧を")
                    : loadError === "photos" ? (en ? "the latest photos" : "最新の写真を")
                        : (en ? "this profile" : "プロフィールを")}
                // 自分の一覧だけは、出ていない物があると言わないと「消えた」と読める
                note={loadError === "ownPhotos"
                    ? (en ? "Drafts and private photos aren't shown" : "下書きと非公開の写真は出ていません")
                    // 何も出ていないのに「出しています」と言わない（`/users?id=` は控えが無い）
                    : postCount === 0 ? (en ? "Check your connection and try again" : "通信を確かめて、もう一度お試しください")
                        : (en ? "Showing what loaded before" : "前に読めた分を出しています")}
                onRetry={() => setReloadKey((k) => k + 1)}
            />
        </div>
    );

    const showDistance = travel.geoCount >= 2 && travel.distanceKm >= 1;
    // 距離は2枚以上、1km 以上のときだけ（同じ町の中だけの数字は出さない）。国と地域は、撮影地に国名が
    // 書かれた写真だけを数える（`visitedCountries.ts`）
    const travelLine = (
        <TravelLine
            prefSlugs={isOwner ? travel.prefSlugs : undefined}
            distanceKm={showDistance ? travel.distanceKm : null}
            countryCount={travel.countries.length}
            isJa={!en}
            state={isOwner ? ownList : "ready"}
            retrying={!photosResolved}
            onOpen={isOwner ? openShelf : undefined}
            onRetry={() => setReloadKey((k) => k + 1)}
        />
    );

    const photoGrid = (list: Photo[], plain = false) => (
        <ul className="my-0 -mx-4 grid list-none grid-cols-3 gap-0.5 p-0 sm:-mx-6 lg:mx-0" data-testid="profile-grid">
            {list.map((photo, i) => (
                // 人気の1枚目だけ2段2列
                <li key={photo.id} className={plain && i === 0 ? "col-span-2 row-span-2" : "min-w-0"}>
                    <PhotoCard
                        photo={photo}
                        locale={locale}
                        priority={i < PROFILE_PRIORITY_THUMBS}
                        plain={plain ? (i === 0 ? "lead" : "cell") : undefined}
                        pinned={pinnedPhotoIds.includes(photo.id)}
                        own={isOwner && !plain ? {
                            onTogglePin: (id, pin) => void togglePin(id, pin),
                            onTogglePublish: (id, publish) => void handleTogglePublish(id, publish),
                            onDelete: setPhotoToDelete,
                        } : undefined}
                    />
                </li>
            ))}
        </ul>
    );

    return (
        <main className="min-h-screen bg-bg pb-10 text-white">
            <div className={PAGE_BOX}>
                {!isOwner && errorBand}
                <BackRow href="/" label={en ? "Back to Home" : "ホームに戻る"} className="-mr-3 sm:-mr-2.5" testId="profile-top-bar">
                    <div className="flex items-center">
                        {isOwner && (
                            <>
                                <Link href={ROUTES.SAVES} prefetch={false} data-testid="profile-saves" aria-label={en ? "Saved photos and places" : "保存と行きたい場所"} className={TOP_ICON}>
                                    <BookmarkIcon aria-hidden="true" className="h-6 w-6" />
                                </Link>
                                <Link href={ROUTES.SETTINGS} prefetch={false} aria-label={en ? "Settings" : "設定"} className={TOP_ICON}>
                                    <Cog6ToothIcon aria-hidden="true" className="h-6 w-6" />
                                </Link>
                            </>
                        )}
                        <MoreMenu
                            label={en ? "Share and more" : "共有とその他の操作"}
                            buttonRef={moreBtnRef}
                            buttonSize={44}
                            locale={lang}
                            items={menuItems}
                        />
                    </div>
                </BackRow>
                {isOwner && errorBand}

                {/* スマホは カバー → 人 → 写真 の縦。PC は左 340 に人、右にカバーと写真（板 People_profile_pc / Mypage_own_pc） */}
                <div className="lg:grid lg:grid-cols-[340px_minmax(0,1fr)] lg:grid-rows-[auto_1fr] lg:gap-x-10">
                    <div className="-mx-4 sm:-mx-6 lg:col-start-2 lg:row-start-1 lg:mx-0">
                        <ProfileCover userId={userId} onLoaded={(ok) => { setCoverFailed(!ok); setCoverShown(ok); }} />
                        {showCoverFrame && <div className="px-4 sm:px-6 lg:px-0"><CoverFrame href="/user/profile#cover-pick" locale={locale} /></div>}
                    </div>

                    <div
                        ref={asideRef}
                        // 人の頁だけ、PC で写真を見ている間も左に残す。自分の頁は中身が長いので一緒に流す
                        className={`lg:col-start-1 lg:row-span-2 lg:row-start-1 lg:self-start ${isOwner ? "" : "lg:sticky lg:top-[min(calc(var(--header-h)+24px),calc(100vh-var(--aside-h,0px)-24px))]"}`}
                        data-testid="profile-aside"
                    >
                        {/* iOS の頭と同じ順: 顔と数 → 名前と印 → @名と居住地 → フォロー → ウェブサイト → 自己紹介 */}
                        <div data-testid="profile-header-main">
                            <div className={`flex gap-4 lg:items-center ${coverShown ? "-mt-11 items-end lg:mt-0" : "items-center pt-3 lg:pt-0"}`}>
                                {/* 本人が選んだ色の細い輪は、顔の縁に直に描く（すき間のあるストーリーの輪と見分けるため・`profileColorRing`） */}
                                <div className={`relative w-fit flex-shrink-0 rounded-full ${coverShown ? "ring-4 ring-bg lg:ring-0" : ""}`} data-avatar-frame>
                                    <UserAvatar userId={userId} name={displayName} username={shownUsername}
                                                className={`lg:h-[88px] lg:w-[88px] ${coverShown ? "h-[88px] w-[88px]" : "h-[72px] w-[72px]"}`} iconClassName="h-11 w-11" />
                                    <ProfileColorRing themeColor={userProfile?.themeColor} />
                                </div>
                                {/* **届く前に「0投稿」と言い切らない**（ビルドのあとに登録した人の頁で起きていた） */}
                                <div className="grid min-w-0 flex-1 grid-cols-3 gap-2" data-testid="profile-stats">
                                    <div className={STAT_CELL_CLASS}>
                                        <span className={STAT_NUMBER_CLASS}>{photosResolved && dailyPhotos ? `${postCount.toLocaleString()}${dailyCursor ? "+" : ""}` : "…"}</span>
                                        <span className={STAT_LABEL_CLASS}>{en ? "posts" : "投稿"}</span>
                                    </div>
                                    <FollowButton targetUserId={userId} isAuthenticated={viewerAuthed} locale={lang} />
                                </div>
                            </div>
                            <div className="mt-2 flex min-h-[44px] items-center gap-1 lg:mt-4">
                                <h1 className="m-0 flex min-w-0 items-center gap-2 font-serif text-3xl font-bold text-white">
                                    {/* 長い名前は2行まで折り返す。印は縮ませない（長い名前でも印が消えない） */}
                                    <span className="line-clamp-2 min-w-0 leading-snug wrap-anywhere" data-testid="profile-name">{shownName}</span>
                                    <VerifiedBadge verified={userProfile?.verified} size={20} locale={locale} />
                                    {/* 並びは owner の決定: 名前 → 封印 → Pro の印 → 初期メンバーの印 → 選んだメダル */}
                                    <ProMark pro={userProfile?.pro} style={userProfile?.proMarkStyle} size={20} locale={lang} />
                                    <EarlyMemberMark shown={userProfile?.earlyMark} size={20} locale={locale} />
                                    <NameBadge
                                        badges={userProfile?.badges}
                                        displayBadge={userProfile?.displayBadge}
                                        ownerName={shownName}
                                        locale={lang}
                                        manageHref={isOwner && userProfile ? ROUTES.BADGES : undefined}
                                    />
                                </h1>
                                <button ref={qrBtnRef} type="button" onClick={() => setQrOpen(true)} aria-haspopup="dialog"
                                        aria-label={en ? "Show QR code" : "QRコードを表示する"}
                                        className="inline-flex h-11 w-11 flex-shrink-0 items-center justify-center rounded-full text-text-2 transition-colors hover:text-white focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent"
                                        style={{ touchAction: "manipulation" }}>
                                    <QrCodeIcon aria-hidden="true" className="h-5 w-5" />
                                </button>
                                {isOwner && (
                                    <Link href={ROUTES.PROFILE_EDIT} prefetch={false} aria-label={en ? "Edit profile" : "プロフィールを編集"}
                                          className={`ml-auto flex-shrink-0 no-underline ${INLINE_BTN} ${INLINE_LINE}`}
                                          style={{ ...INLINE_BTN_STYLE, touchAction: "manipulation" }}>
                                        {en ? "Edit" : "編集"}
                                    </Link>
                                )}
                            </div>
                            <ProfileHandleLine username={shownUsername} homeLocation={userProfile?.homeLocation} locale={lang} />
                            {/* 自己紹介より上に置く（長い自己紹介で最初の画面の外へ押し出されない）。
                                **ブロック中は出さない**（サーバーは必ず断るので、押せる形で置くと失敗する操作へ誘う）。
                                `key` で張り直さない（張り直すと二重送信の番人 `busyRef` が外れる） */}
                            {!isOwner && !blocked && (
                                <div className="mt-3" data-testid="profile-follow">
                                    <FollowAction
                                        targetUserId={userId}
                                        isOwner={isOwner}
                                        isAuthenticated={viewerAuthed}
                                        locale={lang}
                                        // ログインの案内の板に「誰を」を出す（札 #664）
                                        targetName={displayName ?? undefined}
                                        targetHandle={shownUsername ?? undefined}
                                    />
                                </div>
                            )}
                            {shownWebsite && /^https?:\/\//.test(shownWebsite) && (
                                <a
                                    href={shownWebsite}
                                    target="_blank"
                                    rel={UGC_LINK_REL}
                                    className="-mb-2 inline-flex min-h-[44px] max-w-full items-center gap-1.5 rounded-sm text-sm text-accent no-underline hover:text-accent-strong focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent"
                                >
                                    <GlobeAltIcon aria-hidden="true" className="h-4 w-4 flex-shrink-0" />
                                    <span className="truncate">{shownWebsite.replace(/^https?:\/\//, "").replace(/\/$/, "")}</span>
                                </a>
                            )}
                            {shownBio && (
                                // `break-words` を落とさない（空きの無い長い URL で、頁全体が横に流れる）
                                <p className="m-0 mt-2 whitespace-pre-wrap break-words text-base text-text-2 [word-break:auto-phrase]">{shownBio}</p>
                            )}
                        </div>

                        {/* マイBGM: プレイリスト（検索曲・最大5曲）優先、URL貼付は埋め込み */}
                        {(userProfile?.songs?.length || (userProfile?.songPreviewUrl && userProfile?.songTitle)) ? (
                            <div className="mt-3 lg:mt-6">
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
                                    label={en ? "My BGM" : "マイBGM"}
                                    locale={locale}
                                    row
                                />
                            </div>
                        ) : songEmbed && (
                            <div className={`overflow-hidden rounded-2xl bg-surface ring-1 ring-inset ring-line mt-3 lg:mt-6`}>
                                <div className="flex min-h-[44px] items-center gap-1.5 px-3 text-xs">
                                    <span className="font-semibold text-accent">{en ? "My BGM" : "マイBGM"}</span>
                                    <span className="ml-auto text-text-3">{musicServiceLabel(songEmbed.service)}</span>
                                    {/* MV(YouTube)は大きいので折りたたみ式 */}
                                    {songEmbed.service === "youtube" && (
                                        <button
                                            type="button"
                                            onClick={() => setMvOpen((v) => !v)}
                                            aria-expanded={mvOpen}
                                            className="inline-flex min-h-[44px] items-center gap-0.5 rounded-sm text-sm text-text-2 hover:text-white focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent"
                                        >
                                            {mvOpen ? (en ? "Hide" : "畳む") : (en ? "Play MV" : "MVを開く")}
                                            <ChevronDownIcon aria-hidden="true" className={`h-4 w-4 transition-transform ${mvOpen ? "rotate-180" : ""}`} />
                                        </button>
                                    )}
                                </div>
                                {songEmbed.service === "youtube" ? (
                                    mvOpen && (
                                        <div className="relative w-full" style={{ aspectRatio: "16 / 9" }}>
                                            <iframe
                                                src={songEmbed.embedUrl}
                                                title="マイBGM"
                                                className="absolute inset-0 h-full w-full"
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

                        <div className="mt-2 lg:mt-4">{travelLine}</div>

                        {/* ストーリー（24時間で消える投稿）は本人の頁だけ。出るのは自分とフォローしている人のぶんで、人の頁に置く筋が無い。
                            ハイライトは本人とフォロワーにだけ届く（`api-user/src/storyVisibility.ts`）。0件なら本人以外には何も描かない */}
                        {isOwner && (
                            <div className="mt-4 lg:mt-8">
                                <h2 className={RINGS_HEADING}>{en ? "Stories and highlights" : "ストーリーとハイライト"}</h2>
                                <StoriesBar />
                            </div>
                        )}
                        <HighlightsRow
                            className={`-mx-4 sm:-mx-6 lg:mx-0 ${isOwner ? "-mt-2" : "mt-3 lg:mt-8"}`}
                            heading={isOwner ? undefined : <h2 className={RINGS_HEADING}>{en ? "Highlights" : "ハイライト"}</h2>}
                            userId={userId}
                            displayName={shownName}
                            isOwner={isOwner}
                            isAuthenticated={viewerAuthed}
                            ownUserId={isOwner ? userId : null}
                            locale={lang}
                        />

                    </div>

                    <div className="mt-2 min-w-0 lg:col-start-2 lg:row-start-2 lg:mt-2">
                        {/* 札が1つだけなら、選ぶ物が無いので行ごと出さない */}
                        {hasTabs && <ProfileTabs tabs={tabs} value={tab} onChange={setTab} en={en} rowRef={tabBarRef} />}

                        {/* タブの中身。横に払うと隣のタブへ */}
                        <div
                            data-testid="tab-swipe-area"
                            onPointerDown={onTabPointerDown}
                            onPointerUp={onTabPointerUp}
                            onClickCapture={onTabClickCapture}
                            onPointerCancel={() => { swipeStartRef.current = null; swallowClickRef.current = false; }}
                            style={{ touchAction: "pan-y" }}
                        >
                            {!tabWaits && (tab === "posts" || tab === "daily") && (
                                <div {...panel(tab)}>
                                    {/* **待っている間に「無い」と言わない**（写真がある人の頁でも、空の案内が一瞬出る） */}
                                    {gridSource.length === 0 ? (photosResolved && dailyPhotos ? loadError ? (
                                        // 読めなかった回に「まだ写真がありません」と言わない（読み直しは上の帯にある）
                                        <EmptyState compact className="text-center" testId="profile-posts-unavailable"
                                                    message={en ? "Photos can't be shown right now." : "今は写真を表示できません。"} />
                                    ) : isOwner ? (
                                        <EmptyState
                                            icon={PhotoIcon}
                                            title={en ? "No photos yet" : "まだ写真がありません"}
                                            message={en ? "Your photos will appear here once you post one." : "最初の1枚を投稿すると、ここに並びます。"}
                                            action={{ label: en ? "Share your first photo" : "最初の1枚を投稿する", href: ROUTES.UPLOAD }}
                                            testId="profile-posts-empty"
                                        />
                                    ) : (
                                        <EmptyState
                                            icon={PhotoIcon}
                                            title={en ? "No photos yet" : "まだ写真がありません"}
                                            message={en
                                                ? "Photos will appear here once they're posted.\nFollow them so you don't miss any."
                                                : `${displayName ? `${displayName}さん` : "この人"}が写真を投稿すると、ここに並びます。\nフォローしておくと見逃しません。`}
                                            action={{ label: en ? "Find photos by others" : "ほかの人の写真を探す", href: "/" }}
                                            lineAction
                                            testId="profile-posts-empty"
                                        />
                                    ) : <LoadingState kind="grid" locale={lang} testId="profile-posts-loading" />) : (
                                        <>
                                            <h2 className="sr-only">{en ? "Photos" : "投稿した写真"}</h2>
                                            {isOwner && hiddenCount > 0 && (
                                                // 人が見たときの数との食い違い（非公開は人の頁の数に入らない）を、本人にだけ言う
                                                <div className="flex min-h-[44px] items-center justify-between gap-3 text-xs tabular-nums">
                                                    <p className="m-0 flex items-center gap-1.5 text-text-3" data-testid="profile-private-note">
                                                        <LockClosedIcon aria-hidden="true" className="h-3.5 w-3.5 flex-shrink-0" />
                                                        {en ? `${hiddenCount} of ${postCount} photos ${hiddenCount === 1 ? "is" : "are"} private` : `${postCount}枚のうち、${hiddenCount}枚は非公開です`}
                                                    </p>
                                                    <MoreLink href={ROUTES.DRAFTS} label={en ? "Drafts" : "下書き"} />
                                                </div>
                                            )}
                                            {photoGrid(orderedPhotos)}
                                        </>
                                    )}
                                    {dailyCursor && gridSource === daily && daily.length > 0 && (
                                        <div className="flex justify-center py-6">
                                            <button type="button" onClick={() => void loadMoreDaily()} disabled={loadingMoreDaily} className={STATE_RETRY_CLASS} style={{ touchAction: "manipulation" }}>
                                                {en ? "Show more" : "さらに表示"}
                                            </button>
                                        </div>
                                    )}
                                </div>
                            )}

                            {tab === "popular" && !tabWaits && (
                                <div {...panel("popular")} data-testid="profile-popular-panel">
                                    <h2 className="sr-only">{en ? "Popular photos" : "人気の写真"}</h2>
                                    {photoGrid(popular, true)}
                                </div>
                            )}

                            {/* 公開写真から自動でまとまる旅の本棚と、旅の記録。本人にだけ出す */}
                            {isOwner && tab === "shelf" && (
                                <div {...panel("shelf")} data-testid="profile-shelf-panel">
                                    <div className="mb-2 flex min-h-[44px] items-center justify-between gap-3">
                                        <p className="m-0 flex items-center gap-1.5 text-xs text-text-3">
                                            <LockClosedIcon aria-hidden="true" className="h-3.5 w-3.5 flex-shrink-0" />
                                            {en ? "Only you can see this" : "自分だけに見えます"}
                                        </p>
                                        <MoreLink href={ROUTES.TRIPS} label={en ? "Trip plans" : "旅行プラン"} />
                                    </div>
                                    {/* 旅が無いとは、写真が届いてから言う。読めなかった回にも言わない。手元の写真で棚を立てられるなら待たない（戻ったときに高さが先に決まる） */}
                                    {!photosResolved && trips.length === 0 ? <LoadingState kind="rows" locale={lang} testId="profile-shelf-loading" />
                                        : ownList === "failed" && visiblePhotos.length === 0 ? (
                                            <EmptyState compact className="text-center" testId="profile-shelf-unavailable"
                                                        message={en ? "Trips can't be shown right now." : "今は旅を表示できません。"} />
                                        ) : <TripBookshelf trips={trips} userId={userId} isJa={!en} />}
                                    {ownList === "ready" && (showDistance || travel.countries.length > 0) && (
                                        <div className="mt-8">
                                            <TravelRecord
                                                distanceKm={showDistance ? travel.distanceKm : null}
                                                countries={travel.countries}
                                                coordinates={travel.coordinates}
                                                firstYear={travel.firstYear}
                                                href={ROUTES.MAP}
                                                locale={locale}
                                            />
                                        </div>
                                    )}
                                </div>
                            )}
                            {tabWaits && <LoadingState kind="rows" locale={lang} testId="profile-tab-restoring" />}
                        </div>
                    </div>
                </div>
            </div>

            {medalsOpen && (
                <MedalListDialog badges={userProfile?.badges} ownerName={shownName} locale={lang}
                                 onClose={() => setMedalsOpen(false)} restoreRef={moreBtnRef} />
            )}
            {qrOpen && (
                <ProfileQrSheet url={shareUrl} name={shownName} username={shownUsername} locale={lang}
                                onClose={() => setQrOpen(false)} openerRef={qrBtnRef} />
            )}
            <ConfirmSheet
                open={blockAsk}
                title={en ? `Block ${displayName ?? "this user"}?` : `${displayName ? `${displayName}さん` : "この人"}をブロックしますか`}
                message={en
                    ? "They won't be able to reply, comment, or follow you, and follows in both directions are removed. Unblocking doesn't restore them."
                    : "返信、コメント、フォローができなくなり、お互いのフォローも外れます。ブロックを解除しても、フォローは戻りません。"}
                confirmLabel={en ? "Block" : "ブロックする"}
                cancelLabel={en ? "Cancel" : "やめる"}
                onConfirm={() => void toggleBlock()}
                onCancel={() => setBlockAsk(false)}
                busy={blocking}
                openerRef={moreBtnRef}
            />
            <DeleteConfirmModal
                photo={photoToDelete}
                isOpen={!!photoToDelete}
                onClose={() => setPhotoToDelete(null)}
                onConfirm={handleDeletePhoto}
                locale={lang}
                deleting={deletingPhoto}
            />
        </main>
    );
}
