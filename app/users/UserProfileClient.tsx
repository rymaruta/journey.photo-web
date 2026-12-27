"use client";

import { toastDeleteFailed } from "../../lib/utils/deleteFailedToast";
import { usablePhotoRows } from "../../lib/utils/apiRows";
import { sanitizeProfile } from "../../lib/utils/profileShape";
import React, { useEffect, useState, useMemo, useCallback, useRef } from "react";
import Link from "next/link";
import { BriefcaseIcon, ChatBubbleOvalLeftIcon, ChevronDownIcon, ChevronRightIcon, ClockIcon, GlobeAltIcon, LinkIcon, LockClosedIcon, NoSymbolIcon, PaperAirplaneIcon, PencilSquareIcon, PhotoIcon, PlusIcon, QrCodeIcon, TrophyIcon } from "@heroicons/react/24/outline";
import { parseMusicEmbed, musicServiceLabel } from "../../lib/utils/music";
import { swipeDirection, stepInList } from "../../lib/utils/swipe";
import { nextTabIndex } from "../../lib/utils/tabKeys";
import { routeCoordinates, connectKm, countriesInOrder, firstYear } from "../../lib/utils/travelRoute";
import TravelRecord from "./TravelRecord";
import { TripShelfList, TripsSummaryLine } from "./TripShelf";
import { profileTripPhotos, shelfTrips } from "../../lib/utils/tripBook";
import { hapticTap } from "../../lib/utils/haptics";
import MusicCard from "../components/MusicCard";
import FollowButton, { FollowAction } from "../components/FollowButton";
import { useLocale } from "../i18n/context";
import { useToast } from "../../lib/hooks/useToast";
import type { Photo } from "@/lib/data/photos";
import { HIT_44 } from "../components/chipStyles";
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
import { EmptyState, LoadingState } from "../components/StateViews";
import OfflineBand from "../components/OfflineBand";
import ProfileMapTab from "./ProfileMapTab";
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
import PostSheet from "../components/PostSheet";
import dynamic from "next/dynamic";
import DeleteConfirmModal from "../components/DeleteConfirmModal";
import HighlightsRow from "../components/stories/HighlightsRow";
import PHOTOS_JSON from "../data/photos.json";
import VerifiedBadge from "../components/VerifiedBadge";
import EarlyMemberMark from "../components/EarlyMemberMark";
import { ProMark, NameBadge, MedalsButton } from "../components/ProfileNameMarks";
import { ownedBadges, type BadgeKey, type BadgeMap, type ProMarkStyle } from "../../lib/data/badges";
import { TAB_ON, TAB_OFF, TAB_BASE } from "../components/tabStyles";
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
    instagram?: string;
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
 * ストーリーの一覧（24時間で消える投稿）。owner:「ストーリー見れる場所も
 * マイページに移設したいな」——以前はトップに置いていた。
 *
 * **遅延読み込みにする。** `StoryViewer`・曲・動画まで引き連れる重い部品で、
 * 訪問者のプロフィール（本人でなければ描かない）の初回に載せる理由が無い。
 * 読み込みが済む前にシートからファイルを選んでも、`storyHandoff` が預かって
 * マウント時に受け取るので取りこぼさない。
 */
const StoriesBar = dynamic(() => import("../components/stories/StoriesBar"), { ssr: false });
// 本人だけの棚。公開のプロフィールを開くたびに、保存データの画面を読み込まない（札を開いたときだけ）。
const SavedSpotsPanel = dynamic(() => import("../saved-spots/SavedSpotsClient"), { ssr: false });
const SavedPhotosPanel = dynamic(() => import("../saves/SavedPhotosContent"), { ssr: false });

type TabKey = "posts" | "map" | "trips" | "wishlist" | "favorites";
/** 本人は iOS の ProfileTab と同じ順。人の頁は「旅」も持つ（2026-12-27 owner）。保存系は本人にだけ出す */
const OWNER_TABS: TabKey[] = ["posts", "trips", "wishlist", "favorites"];
const VISITOR_TABS: TabKey[] = ["posts", "map", "trips"];
const ALL_TABS: readonly TabKey[] = ["posts", "map", "trips", "wishlist", "favorites"];
/** 開いている札の控えの鍵（同じタブの中だけ・`useReturnState`） */
const PROFILE_TAB_KEY = "profile:tab";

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
 */
export default function UserProfileClient({ userId, initialBio, initialUsername }: { userId: string; initialBio?: string; initialUsername?: string }) {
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
    // **「まだ来ていない」と「0枚」を分ける。**
    //
    // `photos` の初期値はビルド時 JSON の絞り込みなので、ビルド後に登録した人・
    // 新しい環境（photos.json が空）では必ず `[]` から始まる。`postCount === 0`
    // だけで空表示に落とすと、**写真があるのに「まだ写真がありません。」が
    // 一瞬出る**（本人には「最初の写真を投稿」の誘導まで出て消える）。
    // 同じリポジトリの `usePhotos` の `loaded`・`followingLoaded`・
    // `countsKnown` はどれもこの区別を持っていて、この画面だけ抜けていた。
    const [photosResolved, setPhotosResolved] = useState(false);
    const [reloadKey, setReloadKey] = useState(0);

    // ピン留めの保存に付ける通し番号（応答の追い越しを捨てる）。
    // **ピン専用のつもりで使っている。** 進めるのは `saveProfilePatch` の
    // 入口なので、この関数がピン以外の保存にも使われ始めたら
    // （旅の名前・カバー・BGM の枠がこのファイルに残っている）、
    // 「名前を1文字直したらピンの後追いが捨てられる」が生まれる。
    // そのときは番号を分けること——**巻き戻し（失敗時の `setUserProfile(prev)`）も
    // この番号に乗せた**ので、分けないまま他の項目を保存すると
    // 「星が古い」で済まず、**保存できていない値が画面に残る**方に化ける。
    // 先回りして分岐を足さないのは、呼び出し側が1つしか無い今は
    // 「守っているつもりの死にコード」にしかならないため（このファイルは
    // 同じ理由で一度そういう分岐を消している）。
    const pinSeqRef = useRef(0);

    /**
     * 本人の行（`GET /user/profile`）からピンを採る。オーナーのときだけ呼ぶ。
     *
     * 公開プロフィール（`getPublicProfile`）は「今は見えない写真」の ID を
     * 落として返す。本人がそれをそのまま使うと、非公開にした写真の星が
     * 消えるのに**サーバーの枠は埋まったまま**——4枚目を留めようとすると
     * 409「ピン留めは3枚までです」が出続け、解除ボタンは星の付いた写真に
     * しか無いので画面から直せない。落とすのは訪問者に見せるときだけ。
     *
     * **保存が挟まったら捨てる。** ここが運ぶのは「投げた時点の姿」なので、
     * 待っている間に星を押されると、押したあとの一覧を押す前の一覧で
     * 上書きしてしまう。PUT の応答と同じ `pinSeqRef` で見分ける。
     *
     * **捨てたら取り直す。** 番号は保存の入口で進むので、その保存が
     * 失敗して巻き戻ると「捨てたまま二度と当たらない」——公開ぶんの
     * ピンで固定され、まさに直したかった状態に戻る。だから
     * `saveProfilePatch` の失敗経路からここを呼び直す。
     *
     * 引けなかったときは公開ぶんのまま（星が少なく出る）。ここで一覧を
     * 空にすると、写真一覧と同じ「消えたように見えて押し直す」を作る。
     */
    const loadOwnPins = useCallback((signal?: AbortSignal, authoritative = false) => {
        const pinSeq = pinSeqRef.current;
        void userFetch("/user/profile", signal ? { signal } : undefined)
            .then((res) => (res.ok ? res.json().catch(() => null) : null))
            .then((mineProfile: { userId?: unknown; pinnedPhotoIds?: unknown } | null) => {
                if (signal?.aborted || pinSeq !== pinSeqRef.current) return;
                const raw = mineProfile?.pinnedPhotoIds;
                if (!Array.isArray(raw)) {
                    // **キーが無い＝サーバーは0枚**（保存側は空になると
                    // 項目ごと落とす）。ここの扱いは呼び出し元で変わる:
                    //
                    // - 読み込み時（`authoritative` でない）は触らない。
                    //   公開ぶんは必ず保存ぶんの部分集合なので消しても得が無く、
                    //   応答の形が想定外だったときに星を全部消す方が痛い。
                    // - 失敗の後始末では**下ろす**。画面には見込みで付けた星が
                    //   乗っていて、追い越された保存はもう巻き戻さないので、
                    //   ここで下ろさないと**誰も下ろさない**（サーバーには
                    //   無い星が残り、リロードするまで直らない）。
                    //
                    // ただし「読めた」ことは確かめる——`getMyProfile` は必ず
                    // `userId` を返すので、それが無い 200 は profile ではない。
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
                // **ここだけ生の環境変数で URL を組み立てていた。**
                // lib/utils/api.ts の getUserApiBaseUrl は、まさにこの問題
                // （NEXT_PUBLIC_USE_LOCAL_API=true でも .env.local に残った
                // 本番のユーザーAPIを叩く）を直すために作られている。
                // 未設定なら `/profile/<id>` になり、静的サイトでは 404 →
                // 下の `if (profileRes.ok)` が握り潰して、名前・自己紹介・
                // BGM・ピン留めが**黙って全部出ない**。
                // **セッションの判定をプロフィール取得と運命共同体にしない。**
                // `userPublicFetch` は打ち切り・通信断で投げるので、`Promise.all`
                // だと catch に落ちて `setViewerAuthed(true)` に到達しない
                // ——ログイン済みなのに未ログイン扱いになり、フォローボタンも
                // ブロックの項目も消える（**安全のための項目だけが出ない**）。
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
                // **プロフィールが取れなくても、写真の一覧は取りに行く。**
                //
                // 以前はここで `throw` していた。`Promise.all` の頃は
                // `setIsOwner` にも届かなかったので訪問者の見え方に退避して
                // いたが、セッションを先に反映するようにしたぶん、
                // **オーナーの操作（目のアイコン・ピン・カバー）が有効なまま
                // 一覧はビルド時 JSON（`photos.json` は全件 published:true）**
                // という組み合わせが新しくできていた——このファイルが3か所で
                // 戒めている「古い公開状態にオーナー操作を載せて誤再公開を
                // 誘う」形そのもの。プロフィールの失敗は `loadError` に
                // 落とすだけにして、下の一覧の取得へ進む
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

                // 自分のプロフィールは認証済みの一覧を「正」にする。
                //
                // 以前は公開一覧（published = true だけ）に、ビルド時JSONの
                // 残りをマージしていた。photos.json の写真は全部 published: true
                // なので、非公開にした写真も削除した写真も「公開中」の姿で
                // 復活していた。非公開バッジも出ないので本人には見分けが付かず、
                // もう一度目のアイコンを押すと今度は本当に再公開してしまう。
                if (isCurrentUserOwner) {
                    // **自分のピンは自分の行から採る**（詳しくは loadOwnPins）。
                    // **一覧をこれに待たせない。** `Promise.all` で束ねると、
                    // 星のためだけの取得が写真一覧の描画を人質に取る
                    // ——その間ビルド時 JSON（全件 published:true）のままなので、
                    // 非公開バッジが出ず、本人が目のアイコンを押して**本当に
                    // 再公開する**窓が開く。星は後から当てれば足りる。
                    loadOwnPins(controller.signal);
                    const mineRes = await userFetch("/user/photos", { signal: controller.signal });
                    if (mineRes.ok) {
                        // **読めない行は落としてから入れる**（1件の巻き添えで
                        // ページ全体が `ErrorBoundary` のカードにならないように）
                        const mine = usablePhotoRows<Photo>(await mineRes.json(), "GET /user/photos");
                        if (mine) {
                            setPhotos(mine);
                            setPhotosResolved(true);
                            return; // 公開一覧は見ない（下書き・非公開まで含む正）
                        }
                    }
                    // **公開一覧で代用しない。** 代用すると非公開・下書きが
                    // 黙って消えて見え、「消えた」と誤解した本人が目のアイコンを
                    // 押し直して**本当に再公開する**誘導になる（この画面の
                    // マージ事故コメントと同じ轍）。失敗は失敗と伝える
                    // **一覧そのものを出さない。** 以前は公開一覧で代用して
                    // いたが、非公開が消えたように見えて誤再公開を誘った。
                    // かといって何もしないと、初期値のビルド時データ
                    // （photos.json は全件 published:true）が「公開中の姿」で
                    // 残り、目のアイコンから**本当に再公開できてしまう**
                    // ——代用先を変えただけで同じ穴だった（レビュー指摘）。
                    log.warn("自分の写真一覧を取得できませんでした");
                    setPhotos([]);
                    setLoadError("ownPhotos");
                    // 失敗も「分かった」に数える。分からないままにすると、
                    // 上の警告バーだけが出てタブの中身が永久に無言になる
                    setPhotosResolved(true);
                    return;
                }

                // API から最新の写真を取得。ビルドを待たずに足あと・地名へ反映される。
                const photosRes = await publicFetch(`/photos?userId=${encodeURIComponent(userId)}`, {
                    signal: controller.signal,
                    cache: "no-store",
                });
                if (photosRes.ok) {
                    const data = usablePhotoRows<Photo>(await photosRes.json(), "GET /photos?userId=");
                    if (data) {
                        // **空配列もそのまま採る。**
                        //
                        // 以前は「空で静的データを潰さない」ようにしていたが、
                        // `GET /photos?userId=` は**公開ぶんだけ**を返すので、
                        // その人が全部非公開にした／全部消したときの**正解が
                        // 空**。捨てると、隠したはずの写真がビルド時の
                        // スナップショットのまま訪問者に出続ける
                        // （画像・タイトル・`/photo/<id>` へのリンクごと）。
                        //
                        // 「空だと写真が消えて見える」を心配していたが、
                        // **静的側と API 側は同じ集合**なので取り違えない:
                        // 静的の絞り込みは `p.userId === userId` で、
                        // API は `userId` の GSI を引く。`userId` を持たない
                        // 古い行はどちらからも外れる（静的JSONを作る
                        // `sync-photos-from-ddb.js` は `uploadedBy` を
                        // `userId` に写さない）。
                        //
                        // 取得に失敗したときは `photosRes.ok` が false なので
                        // ここに来ない＝静的のまま。潰すのは「聞けて、
                        // 答えが空だった」ときだけ。
                        setPhotos(data);
                    }
                    setPhotosResolved(true);
                } else {
                    // **`else` が無かった。** 上のコメントは「失敗したときは
                    // ここに来ない＝静的のまま」と書いているが、ビルド時の
                    // スナップショットを持たない人（ビルド後に登録した人・
                    // 新しい環境）にとって「静的のまま」は**空**。500 や 403 が
                    // 返っても警告バーも再読込も出ず、「まだ写真がありません。」
                    // のままになる。`loadError` は3つの文言を用意してあるのに、
                    // `photos` を立てる経路が catch（＝回線断）にしか無かった。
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
    // （2026-10-18 判断・札 #294）。他人のプロフィールは公開の写真だけで署名しないので聞かない
    const reloadSigned = useCallback(() => setReloadKey((k) => k + 1), []);
    useSignedImageRefetch(reloadSigned, isOwner);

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
    const postCount = visiblePhotos.length;
    // **本人と訪問者で「投稿 N」が違う。** 本人は下書き・非公開を含むので、
    // 同じページの OGP（公開ぶんで数える）とも食い違う。数を揃えると
    // 「下書きが数に入らない＝増えていない」に見えるので、**本人にだけ
    // 内訳を添えて**食い違いの理由が分かるようにする。
    const hiddenCount = isOwner ? postCount - publishedPhotos.length : 0;
    const [tab, setTab] = useState<TabKey>("posts");
    /**
     * **1件見て「戻る」で帰ってきたら、同じ札に戻す**（2026-12-21）。行きたい場所から1か所見て戻ると、
     * いつも投稿の札に戻っていた。新しく開いたときは投稿の札から（`useReturnState`）
     */
    const restoreTab = useCallback((raw: unknown) => {
        const saved = raw as { userId?: unknown; tab?: unknown };
        if (saved.userId !== userId) return;
        const key = ALL_TABS.find((k) => k === saved.tab);
        if (key) setTab(key);
    }, [userId]);
    useReturnState(PROFILE_TAB_KEY, { userId, tab }, restoreTab);
    // 本人にだけある札で戻った直後は、まだ本人と確かめられていない。確かめるまで骨組みを出し
    // （投稿の格子を一瞬出してから替えない）、本人でないと分かったら（ログアウトしていた）投稿の札へ
    const tabWaitsForOwner = !isOwner && (tab === "wishlist" || tab === "favorites");
    if (tabWaitsForOwner && photosResolved) setTab("posts");
    /**
     * マップの札を一度でも開いたか。**開いたら、札を替えても地図を消さずに隠すだけにする**（札 journey.photo-ios#798）。
     * 札を行き来するたびに地図を作り直すと、Apple の地図の表示（とトークン）がその回数だけ増える
     */
    const [mapOpened, setMapOpened] = useState(false);
    if (tab === "map" && !mapOpened) setMapOpened(true);
    // 札の並び（本人と人で違う）。スワイプの callback が古い並びを掴まないよう ref でも持つ
    const tabOrder = isOwner ? OWNER_TABS : VISITOR_TABS;
    const tabOrderRef = useRef(tabOrder);
    tabOrderRef.current = tabOrder;
    // 札に無い中身を開いている間（本人と分かる前にマップを開いた、など）は、先頭の札を Tab の止まり先にする
    const focusTab = tabOrder.includes(tab) ? tab : tabOrder[0];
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
    /** ブロックを確かめる窓（お互いのフォローが外れて戻らないので、押す前に言う） */
    const [blockAsk, setBlockAsk] = useState(false);
    // プロフィールQRコード（対面共有用）
    const [qrOpen, setQrOpen] = useState(false);
    /** 「…」のボタン。メニュー、確かめる窓、QR を閉じたら、ここへフォーカスを戻す */
    const moreBtnRef = useRef<HTMLButtonElement | null>(null);

    /**
     * この人からの反応を受け取らない。
     *
     * **押せる場所がストーリーの返信一覧しか無かった。** そこから足したが、
     * 相手がストーリーに返信していなければ辿り着けない——**コメントを
     * 付けられても止められない**（`getComments` はブロックを見ないので、
     * 既に付いたものは残る。止まるのは以後の投稿と通知）。
     * サーバー側は前から揃っていて、足りないのは押す場所だけだった。
     *
     * **効いたときだけ画面を変える**（`StoryViewer` と同じ）。失敗を成功に
     * 見せると「押したのにまた届く」で二度目の落胆になる。
     */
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
                // **同じ画面のフォローの状態も直す。** ブロックは
                // `unfollowQuietly` を両向きに撃つのに、共有ストアは
                // ログイン・ログアウトでしか捨てないので、トーストが
                // フォローも外れたと言った直後に**すぐ下のボタンは
                // 「フォロー中」のまま**だった。
                //
                // **ここで `resetFollowingCache()` を撃つのは誤り**（一度
                // そう書いて回帰にした）。あれはログアウト用で、`counts` を
                // 空にするぶん数のピルが消えたまま戻らず、しかも
                // `isFollowing` はコンポーネントの state なので「フォロー中」
                // は直らない——**数字だけ消える**という、より悪い状態になる。
                // ボタン自体はすぐ下で `blocked` のとき出さないので、
                // ここで直すのは**共有している一覧と数**。一覧をコピーして
                // 持っている画面（ギャラリーのフォロー中フィード）は
                // `subscribeFollowingSet` で取り直す。
                //
                // 解除（`next === false`）では撃たない。ブロックを外しても
                // フォローは戻らないので、直すものが無い。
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


    /**
     * タブのキーボード操作（WAI-ARIA のタブの作法）。
     *
     * `role="tab"` を名乗った以上、**矢印で移動できないと壊れて見える**
     * ——支援技術は「1/2」と読み上げるのに動かない。タブストップは
     * tablist 全体で1つにする（roving tabindex）。
     * 計算は `lib/utils/tabKeys.ts`（写真ページ・通知ベルと共有）。
     */
    const onTabKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>) => {
        const to = nextTabIndex(e.key, tabOrder.indexOf(focusTab), tabOrder.length);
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
        // 写真の「…」のシートは body の直下に出るが、出来事は React の親へ伝わる。ここの外の指は数えない
        if (!e.currentTarget.contains(e.target as Node)) { swipeStartRef.current = null; return; }
        // **地図（マップの札）の中で始まる操作は拾わない**——地図を横に動かすたびに札が替わる
        if ((e.target as Element | null)?.closest?.(".photo-map-shell")) { swipeStartRef.current = null; return; }
        swipeStartRef.current = { x: e.clientX, y: e.clientY };
        // **新しい指が触れたら、前回の「食う札」は捨てる。**
        // 札を下ろす経路が click と pointercancel しか無かったので、
        // click が来なかった場合に立ちっぱなしになる——左スワイプで
        // タブが切り替わると、押していた写真のセルが DOM から消えて
        // click が飛ばない（＝札が残り、次の正当なタップが1回丸ごと
        // 飲まれる。「1回目が効かない、2回目で開く」）
        swallowClickRef.current = false;
    }, []);
    // **スワイプの直後に来る click を1回だけ食う。**
    //
    // 写真のセルは全面が `<Link>` なので、グリッドの上で横スワイプすると
    // **タブが切り替わると同時に写真ページへ飛ぶ**（1セル約126px に対して
    // 判定は45pxなので、セル1つの中で成立する）。`click` は指を離せば必ず
    // 発火する——`StoryViewer` が同じ現象を観測して `wasTap()` で塞いだのと
    // 同じ話で、こちらには歯止めが無かった。
    const onTabPointerUp = useCallback((e: React.PointerEvent) => {
        const s = swipeStartRef.current;
        swipeStartRef.current = null;
        if (!s) return;
        const dir = swipeDirection(e.clientX - s.x, e.clientY - s.y);
        if (dir !== 0) {
            hapticTap(8);
            swallowClickRef.current = true;
            setTab((cur) => stepInList(tabOrderRef.current, tabOrderRef.current.includes(cur) ? cur : tabOrderRef.current[0], dir));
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
        /**
         * この保存が**まだ最後の1本か**。
         *
         * 追い越された保存は、巻き戻しも取り直しもしてはいけない
         * ——どちらも「この保存を投げる前の姿」に戻す操作で、あとから
         * 押した分（画面に出ている星）を消すことになる。後始末は、
         * 最後に投げた分が自分の応答でやる。
         */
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
                // サーバーの理由をそのまま出す。以前は全部「保存に失敗しました」
                // だったので、上限（409「ピン留めは3枚までです」）を踏んでも
                // 障害と区別が付かず、同じ操作を繰り返すことになっていた。
                //
                // throw で catch に流さないのは、通信そのものが落ちた場合の
                // Error（"Failed to fetch" など英語の生文言）と混ざるため。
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
    /**
     * 画面に出す自己紹介。
     *
     * **届いたら控えは使わない。** `userProfile?.bio ?? initialBio` にすると、
     * 自己紹介を**消した**人の画面にビルド時の古い自己紹介が次のビルドまで
     * 残る（消す操作が効かなく見える）。「まだ届いていない間だけ控え」。
     *
     * **1つの式にしておく。** 出すかどうかと何を出すかを別々に書いていたら、
     * **片方だけ `??` に戻す変異がどちらも素通りした**——一方は「空の `<p>` が
     * 出るだけ」、他方は「条件が偽で出ない」で、どちらも文字として現れない。
     */
    const shownBio = userProfile ? userProfile.bio : initialBio;
    /** 画面に出すユーザー名。自己紹介と同じく「届くまでの間だけ控え」（消した人に古い名前を残さない） */
    const shownUsername = userProfile ? userProfile.username : initialUsername;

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

    // 投稿タブの並び: 固定した写真が先頭、あとは新しい順
    const [pinnedPhotos, restPhotos] = useMemo(() => {
        const pinned = pinnedPhotoIds
            .map((id) => visiblePhotos.find((p) => p.id === id))
            .filter((p): p is Photo => !!p);
        return [pinned, pinned.length > 0 ? visiblePhotos.filter((p) => !pinnedPhotoIds.includes(p.id)) : visiblePhotos];
    }, [visiblePhotos, pinnedPhotoIds]);

    // 旅の記録（案 H1「星図」）: 旅した距離、その線、訪れた国と地域。
    //
    // **距離と線は同じ写真・同じ順**（`routeCoordinates`）。並べ方は年表と同じ規則
    // （`compareOldest`）——`Date.parse` で並べていた頃は、ゾーン無しの `T` 形式
    // （EXIF 由来の撮影日）がローカル時刻として読まれ、見えている距離が閲覧者の
    // タイムゾーンで変わりえた。**日時を読めない写真は入れない**（つなぐ順が決まらない
    // 写真を、いちばん古い場所として数えると1脚ぶん距離が増える）。
    //
    // **置き場所はタブ「旅」の中**（2026-12-27 owner）。頭の下には1行だけ残し、押すとタブが開く。
    // 人のページにも出す（2026-10-21 owner）のは変わらず、頭に中身ごと出す形だけをやめた。
    // 人のページは**その人の公開写真だけ**から作り（`profileTripPhotos`）、**ブロックの関係なら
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
        };
    }, [travelSource]);

    // 旅の一冊の棚（iOS の `TripBook.shelfTrips`）。**本人のページでも公開写真だけ**——
    // 一冊のページ（`/users/trip`）は誰が開いても公開写真から作るので、本人の棚にだけ
    // 非公開の一冊が並ぶと、押した先で「見つかりません」になる
    const trips = useMemo(() => shelfTrips(tripPhotos), [tripPhotos]);
    const tabBarRef = useRef<HTMLDivElement | null>(null);
    /** 頭の下の1行から旅のタブを開く。押した行は離れた所にあるので、タブへフォーカスを移し、見えにくければ上へ送る */
    const showTrips = useCallback(() => {
        setTab("trips");
        requestAnimationFrame(() => {
            document.getElementById("profile-tab-trips")?.focus({ preventScroll: true });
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
                setPhotos(prev => prev.map(p => p.id === photoId ? { ...p, published: publish } : p));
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
    const showPosts = () => setTab("posts");

    // 「…」の中身（板 People_profile_sp_menu）。ブロックは、ログインした人がほかの人の頁を見ているときだけ
    // （口が断るので、ログイン前と本人には出さない）
    const menuItems: MoreMenuItem[] = [
        { key: "copy", icon: LinkIcon, label: en ? "Copy link" : "リンクをコピーする", onSelect: () => void handleShareProfile() },
        { key: "x", icon: PaperAirplaneIcon, external: true, label: en ? "Share on X" : "X で共有する", onSelect: () => shareToTwitter(shareUrl, displayName ?? "") },
        { key: "line", icon: ChatBubbleOvalLeftIcon, external: true, label: en ? "Share on LINE" : "LINE で共有する", onSelect: () => shareToLine(shareUrl, displayName ?? "") },
        { key: "qr", icon: QrCodeIcon, label: en ? "Show QR code" : "QRコードを表示する", onSelect: () => setQrOpen(true) },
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
        <TripsSummaryLine
            distanceKm={showDistance ? travel.distanceKm : null}
            countryCount={travel.countries.length}
            tripCount={trips.length}
            isJa={!en}
            onOpen={showTrips}
        />
    );
    const tripsPanel = !isOwner && blocked ? (
        // 作らないと決めているので、「旅が無い」とは言わない
        <EmptyState compact className="text-center" testId="profile-trips-blocked"
                    message={en ? "Trips by people you've blocked aren't shown." : "ブロックした人の旅は表示していません。"} />
    ) : loadError && postCount === 0 ? (
        <EmptyState compact className="text-center" testId="profile-trips-unavailable"
                    message={en ? "Trips can't be shown right now." : "今は旅を表示できません。"} />
    ) : (
        <>
            {(showDistance || travel.countries.length > 0) && (
                <div className="mb-7">
                    <TravelRecord
                        distanceKm={showDistance ? travel.distanceKm : null}
                        countries={travel.countries}
                        coordinates={travel.coordinates}
                        firstYear={travel.firstYear}
                        // 撮影地マップは全員の写真なので、入口は本人の頁だけ（人の頁では「この人の旅の続き」に見える）
                        href={isOwner ? ROUTES.MAP : undefined}
                        isMine={isOwner}
                        locale={locale}
                    />
                </div>
            )}
            {/* 最初から持っている写真で旅ができていれば待たない（戻ったときに高さが先に決まる）。無いとは、届いてから言う */}
            {photosResolved || trips.length > 0
                ? <TripShelfList trips={trips} userId={userId} isJa={!en} onShowPosts={showPosts} postHref={isOwner ? ROUTES.UPLOAD : undefined} />
                : <LoadingState kind="rows" locale={lang} testId="profile-trips-loading" />}
        </>
    );

    // 本人だけの置き場（板 Mypage_own の「あなたの棚」）。スマホは4つ並び、PC は説明つきの行。
    // 中身は本人しか読めないので、人の頁には出さない
    const shelf = [
        { href: ROUTES.DRAFTS, icon: PencilSquareIcon, label: en ? "Drafts" : "下書き", note: en ? "Photos before you publish them" : "公開する前の写真", count: photosResolved && loadError !== "ownPhotos" ? hiddenCount : 0, unit: "枚" },
        { href: ROUTES.STORY_ARCHIVE, icon: ClockIcon, label: en ? "Archive" : "アーカイブ", note: en ? "Stories older than 24 hours" : "24時間を過ぎたストーリー", count: 0, unit: "" },
        { href: ROUTES.TRIPS, icon: BriefcaseIcon, label: en ? "Trip plans" : "旅行プラン", note: en ? "Trips you're planning" : "これから行く旅の予定", count: 0, unit: "" },
        { href: ROUTES.BADGES, icon: TrophyIcon, label: en ? "Medals" : "メダル", note: en ? "Choose one to show by your name" : "名前の横に飾る1つを選べます", count: ownedBadges(userProfile?.badges).length, unit: "件" },
    ];

    const photoGrid = (list: Photo[], offset: number) => (
        <ul className="m-0 grid list-none grid-cols-3 gap-1 p-0" data-testid="profile-grid">
            {list.map((photo, i) => (
                <li key={photo.id} className="min-w-0">
                    <PhotoCard
                        photo={photo}
                        locale={locale}
                        priority={offset + i < PROFILE_PRIORITY_THUMBS}
                        pinned={pinnedPhotoIds.includes(photo.id)}
                        own={isOwner ? {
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
                    <MoreMenu
                        label={en ? "Share and more" : "共有とその他の操作"}
                        buttonRef={moreBtnRef}
                        buttonSize={44}
                        locale={lang}
                        items={menuItems}
                    />
                </BackRow>
                {isOwner && errorBand}

                {/* スマホは カバー → 人 → 写真 の縦。PC は左 340 に人、右にカバーと写真（板 People_profile_pc / Mypage_own_pc） */}
                <div className="lg:grid lg:grid-cols-[340px_minmax(0,1fr)] lg:grid-rows-[auto_1fr] lg:gap-x-10">
                    <div className="-mx-4 sm:-mx-6 lg:col-start-2 lg:row-start-1 lg:mx-0">
                        <ProfileCover userId={userId} onLoaded={(ok) => setCoverFailed(!ok)} />
                        {showCoverFrame && <div className="px-4 sm:px-6 lg:px-0"><CoverFrame href="/user/profile#cover-pick" locale={locale} /></div>}
                    </div>

                    <div
                        ref={asideRef}
                        // 人の頁だけ、PC で写真を見ている間も左に残す。自分の頁は中身が長いので一緒に流す
                        className={`lg:col-start-1 lg:row-span-2 lg:row-start-1 lg:self-start ${isOwner ? "" : "lg:sticky lg:top-[min(calc(var(--header-h)+24px),calc(100vh-var(--aside-h,0px)-24px))]"}`}
                        data-testid="profile-aside"
                    >
                        {/* スマホは顔の右に名前とウェブサイト。PC は顔、名前、自己紹介、ウェブサイトの順に積む */}
                        <div className="grid grid-cols-[72px_minmax(0,1fr)] gap-x-4 pt-3 lg:flex lg:flex-col lg:pt-0" data-testid="profile-header-main">
                            {/* 本人が選んだ色の細い輪は、顔の縁に直に描く（すき間のあるストーリーの輪と見分けるため・`profileColorRing`） */}
                            <div className="relative row-span-2 w-fit self-start rounded-full" data-avatar-frame>
                                <UserAvatar userId={userId} name={displayName} username={shownUsername} className="h-[72px] w-[72px] lg:h-[104px] lg:w-[104px]" iconClassName="h-11 w-11" />
                                <ProfileColorRing themeColor={userProfile?.themeColor} />
                            </div>
                            <div className="min-w-0 lg:mt-5">
                                <h1 className="m-0 flex min-w-0 items-center gap-2 font-sans text-3xl font-bold text-white">
                                    {/* 名前だけを切り詰め、印は縮ませない（長い名前でも印が消えない） */}
                                    <span className="truncate">{shownName}</span>
                                    <VerifiedBadge verified={userProfile?.verified} size={20} locale={locale} />
                                    {/* 並びは owner の決定: 名前 → 封印 → Pro の印 → 初期メンバーの印 → 選んだメダル */}
                                    <ProMark pro={userProfile?.pro} style={userProfile?.proMarkStyle} size={20} locale={lang} />
                                    <EarlyMemberMark shown={userProfile?.earlyMark} size={20} locale={locale} />
                                    <NameBadge
                                        badges={userProfile?.badges}
                                        displayBadge={userProfile?.displayBadge}
                                        ownerName={shownName}
                                        locale={lang}
                                        manageHref={isOwner ? ROUTES.BADGES : undefined}
                                    />
                                </h1>
                                <ProfileHandleLine username={shownUsername} homeLocation={userProfile?.homeLocation} locale={lang} className="lg:mt-1" />
                            </div>
                            {userProfile?.website && /^https?:\/\//.test(userProfile.website) && (
                                <a
                                    href={userProfile.website}
                                    target="_blank"
                                    rel={UGC_LINK_REL}
                                    className="col-start-2 -mt-2.5 -mb-[13px] inline-flex min-h-[44px] max-w-full items-center gap-1.5 self-start justify-self-start rounded-sm text-sm text-accent no-underline hover:text-accent-strong focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent lg:order-last lg:mt-1 lg:mb-0"
                                >
                                    <GlobeAltIcon aria-hidden="true" className="h-4 w-4 flex-shrink-0" />
                                    <span className="truncate">{userProfile.website.replace(/^https?:\/\//, "").replace(/\/$/, "")}</span>
                                </a>
                            )}
                            {shownBio && (
                                // `break-words` を落とさない（空きの無い長い URL で、頁全体が横に流れる）
                                <p className="col-span-2 m-0 mt-3 whitespace-pre-wrap break-words text-base text-text-2 [word-break:auto-phrase] lg:mt-4">{shownBio}</p>
                            )}
                        </div>

                        {/* 数と、その頁の主の操作。スマホは1行、PC は線の下に数、その下に幅いっぱいのボタン。
                            **届く前に「0投稿」と言い切らない**（ビルドのあとに登録した人の頁で起きていた） */}
                        <div className="mt-2 flex flex-wrap items-center justify-between gap-x-3 lg:block">
                            <div className={`flex whitespace-nowrap lg:gap-8 lg:border-t lg:border-line lg:pt-3 ${isOwner ? "gap-3" : "gap-5"}`} data-testid="profile-stats">
                                <div className={STAT_CELL_CLASS}>
                                    <span className={STAT_NUMBER_CLASS}>{photosResolved ? postCount.toLocaleString() : "…"}</span>
                                    <span className={STAT_LABEL_CLASS}>{en ? "posts" : "投稿"}</span>
                                </div>
                                <FollowButton targetUserId={userId} isAuthenticated={viewerAuthed} locale={lang} />
                            </div>
                            {/* **ブロック中は出さない**（サーバーは必ず断るので、押せる形で置くと失敗する操作へ誘う）。
                                `key` で張り直さない（張り直すと二重送信の番人 `busyRef` が外れる） */}
                            {!isOwner && !blocked && (
                                <div className="lg:mt-4" data-testid="profile-follow">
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
                            {isOwner && (
                                <Link
                                    href={ROUTES.PROFILE_EDIT}
                                    prefetch={false}
                                    className="inline-flex min-h-[44px] items-center justify-center gap-2 whitespace-nowrap rounded-full bg-primary px-[14px] text-[15px] font-semibold leading-5 text-ink no-underline transition hover:brightness-110 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent lg:mt-4 lg:min-h-[50px] lg:w-full lg:text-[16px]"
                                    style={{ touchAction: "manipulation" }}
                                >
                                    <PencilSquareIcon aria-hidden="true" className="hidden h-5 w-5 lg:block" />
                                    {en ? "Edit profile" : "プロフィールを編集"}
                                </Link>
                            )}
                        </div>

                        {isOwner && (
                            // 人が見たときの数との食い違い（非公開は人の頁の数に入らない）を、本人にだけ言う。
                            // 投稿の入口はスマホだけ。PC は上の帯の「投稿」がいつも見えている
                            <div className="mt-1 flex min-h-[44px] items-center justify-between gap-3 lg:mt-3 lg:min-h-0">
                                {photosResolved && hiddenCount > 0 ? (
                                    <p className="m-0 flex items-center gap-1.5 text-xs text-text-3 tabular-nums" data-testid="profile-private-note">
                                        <LockClosedIcon aria-hidden="true" className="h-3.5 w-3.5 flex-shrink-0" />
                                        {en ? `${hiddenCount} of ${postCount} photos ${hiddenCount === 1 ? "is" : "are"} private` : `${postCount}枚のうち、${hiddenCount}枚は非公開です`}
                                    </p>
                                ) : <span />}
                                <button
                                    ref={postBtnRef}
                                    type="button"
                                    onClick={() => setPostOpen(true)}
                                    aria-haspopup="dialog"
                                    aria-expanded={postOpen}
                                    className={`flex-shrink-0 lg:hidden ${INLINE_BTN} ${INLINE_LINE} gap-1 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent`}
                                    style={{ ...INLINE_BTN_STYLE, touchAction: "manipulation" }}
                                >
                                    <PlusIcon aria-hidden="true" className="h-4 w-4" />
                                    {en ? "Post" : "投稿する"}
                                </button>
                            </div>
                        )}

                        {!isOwner && <div className="mt-1 lg:mt-3">{travelLine}</div>}

                        {/* マイBGM: プレイリスト（検索曲・最大5曲）優先、URL貼付は埋め込み */}
                        {(userProfile?.songs?.length || (userProfile?.songPreviewUrl && userProfile?.songTitle)) ? (
                            <div className={`lg:mt-6 ${isOwner ? "mt-2" : "mt-3"}`}>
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
                            <div className={`overflow-hidden rounded-2xl bg-surface ring-1 ring-inset ring-line lg:mt-6 ${isOwner ? "mt-2" : "mt-3"}`}>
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

                        {isOwner && (
                            <section aria-labelledby="profile-shelf-heading" className="mt-4 lg:mt-8" data-testid="profile-shelf">
                                <h2 id="profile-shelf-heading" className="m-0 eyebrow eyebrow-line text-accent">{en ? "Your shelf" : "あなたの棚"}</h2>
                                <ul className="m-0 mt-2 grid list-none grid-cols-4 rounded-2xl bg-surface px-1 ring-1 ring-inset ring-line lg:block lg:divide-y lg:divide-line lg:px-4">
                                    {shelf.map(({ href, icon: Icon, label, note, count, unit }) => (
                                        <li key={href} className="min-w-0">
                                            <Link href={href} prefetch={false}
                                                  aria-label={count > 0 ? (en ? `${label}, ${count}` : `${label} ${count}${unit}`) : label}
                                                  className="flex min-h-[64px] flex-col items-center justify-center gap-1 rounded-lg text-white no-underline transition-colors hover:bg-white/5 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent lg:min-h-[56px] lg:flex-row lg:justify-start lg:gap-3"
                                                  style={{ touchAction: "manipulation" }}>
                                                <Icon aria-hidden="true" className="h-5 w-5 flex-shrink-0 text-accent" />
                                                <span className="min-w-0 whitespace-nowrap text-xs font-semibold lg:flex-1 lg:text-base">
                                                    <span className="lg:block">{label}</span>
                                                    {count > 0 && <span className="ml-1 text-text-3 tabular-nums lg:hidden">{count}</span>}
                                                    <span className="hidden truncate text-xs font-normal text-text-3 lg:block">{note}</span>
                                                </span>
                                                {count > 0 && <span className="hidden text-sm text-text-3 tabular-nums lg:inline">{count}</span>}
                                                <ChevronRightIcon aria-hidden="true" className="hidden h-5 w-5 flex-shrink-0 text-text-3 lg:block" />
                                            </Link>
                                        </li>
                                    ))}
                                </ul>
                            </section>
                        )}

                        {isOwner && <div className="mt-2 lg:mt-4">{travelLine}</div>}
                    </div>

                    <div className="mt-1 min-w-0 lg:col-start-2 lg:row-start-2 lg:mt-2">
                        {/* タブ。押し直しても外れないので `aria-pressed` ではなく本物のタブにする（矢印の計算は `lib/utils/tabKeys.ts`）。
                            本人は 投稿 / 旅 / 行きたい場所 / 保存、人は 投稿 / マップ / 旅 と、右端に持っているメダル */}
                        <div ref={tabBarRef} className="flex scroll-mt-[var(--header-h)] items-stretch gap-3 overflow-x-auto border-b border-line no-scrollbar">
                            <div role="tablist" aria-label={en ? "Profile sections" : "プロフィールの表示"} className="flex gap-6">
                                {([
                                    { key: "posts", label: en ? "Posts" : "投稿" },
                                    { key: "map", label: en ? "Map" : "マップ" },
                                    { key: "trips", label: en ? "Trips" : "旅" },
                                    { key: "wishlist", label: en ? "Want to go" : "行きたい場所" },
                                    { key: "favorites", label: en ? "Saved" : "保存" },
                                ] as const).filter(({ key }) => tabOrder.includes(key)).map(({ key, label }) => {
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
                                            tabIndex={key === focusTab ? 0 : -1}
                                            onClick={() => setTab(key)}
                                            onKeyDown={onTabKeyDown}
                                            data-profile-tab={key}
                                            // 字が2文字の札も押せる幅を 44 にする（見た目の間 24 は変えない）
                                            className={`${HIT_44} ${TAB_BASE} focus:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent ${active ? TAB_ON : TAB_OFF}`}
                                            style={{ touchAction: "manipulation" }}
                                        >
                                            {label}
                                        </button>
                                    );
                                })}
                            </div>
                            {!isOwner && (
                                <span className="ml-auto flex-shrink-0">
                                    <MedalsButton badges={userProfile?.badges} ownerName={shownName} locale={lang} />
                                </span>
                            )}
                        </div>

                        {/* タブの中身。横に払うと隣のタブへ（地図の中で始まる操作は除く） */}
                        <div
                            data-testid="tab-swipe-area"
                            onPointerDown={onTabPointerDown}
                            onPointerUp={onTabPointerUp}
                            onClickCapture={onTabClickCapture}
                            onPointerCancel={() => { swipeStartRef.current = null; swallowClickRef.current = false; }}
                            style={{ touchAction: "pan-y" }}
                        >
                            {tab === "posts" && (
                                <div role="tabpanel" id="profile-panel-posts" aria-labelledby="profile-tab-posts">
                                    {/* **待っている間に「無い」と言わない**（写真がある人の頁でも、空の案内が一瞬出る） */}
                                    {postCount === 0 ? (photosResolved ? loadError ? (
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
                                            {pinnedPhotos.length > 0 && (
                                                <>
                                                    <h3 className={`mx-0 mb-2 eyebrow text-accent lg:mt-4 ${isOwner ? "mt-4" : "mt-3"}`}>{en ? "Pinned" : "固定した写真"}</h3>
                                                    {photoGrid(pinnedPhotos, 0)}
                                                </>
                                            )}
                                            {restPhotos.length > 0 && (
                                                <>
                                                    <h3 className={`mx-0 mb-2 eyebrow text-accent ${pinnedPhotos.length === 0 ? "mt-3 lg:mt-4" : isOwner ? "mt-3" : "mt-5"}`}>{en ? "Newest first" : "新しい順"}</h3>
                                                    {photoGrid(restPhotos, pinnedPhotos.length)}
                                                </>
                                            )}
                                        </>
                                    )}
                                </div>
                            )}

                            {/* この人の公開写真の地図。一度開いたら隠すだけ（上の `mapOpened`） */}
                            {mapOpened && (
                                <div role="tabpanel" id="profile-panel-map" aria-labelledby="profile-tab-map" className="pt-3 -mx-4 sm:mx-0" hidden={tab !== "map"}>
                                    {photosResolved
                                        ? <ProfileMapTab photos={visiblePhotos} locale={lang} onShowPosts={showPosts} />
                                        : <LoadingState kind="rows" locale={lang} testId="profile-map-loading" />}
                                </div>
                            )}

                            {/* 旅の記録と、公開写真から自動でまとまる旅の棚 */}
                            {tab === "trips" && (
                                <div role="tabpanel" id="profile-panel-trips" aria-labelledby="profile-tab-trips" className={isOwner ? "pt-5" : "pt-3"} data-testid="profile-trips-panel">
                                    {tripsPanel}
                                </div>
                            )}
                            {tabWaitsForOwner && <LoadingState kind="rows" locale={lang} testId="profile-tab-restoring" />}
                            {isOwner && tab === "wishlist" && (
                                <div role="tabpanel" id="profile-panel-wishlist" aria-labelledby="profile-tab-wishlist" className="pt-4" data-testid="profile-wishlist-panel">
                                    <SavedSpotsPanel spots={{}} embedded />
                                </div>
                            )}
                            {isOwner && tab === "favorites" && (
                                <div role="tabpanel" id="profile-panel-favorites" aria-labelledby="profile-tab-favorites" className="pt-4" data-testid="profile-favorites-panel">
                                    <SavedPhotosPanel embedded />
                                </div>
                            )}
                        </div>
                    </div>
                </div>
            </div>

            {/* 投稿する（写真／ストーリーの2択）。「＋」と同じ部品 */}
            {postOpen && <PostSheet onClose={closePost} locale={locale} restoreRef={postBtnRef} storyBarHere={() => isOwner} />}

            {qrOpen && (
                <ProfileQrSheet url={shareUrl} name={shownName} username={shownUsername} locale={lang}
                                onClose={() => setQrOpen(false)} openerRef={moreBtnRef} />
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
