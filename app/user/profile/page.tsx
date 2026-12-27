"use client";

import React, { useCallback, useState, useEffect, useRef } from "react";
import {
    ArrowPathIcon, CameraIcon, ChevronDownIcon, ChevronRightIcon, ChevronUpIcon, Cog6ToothIcon, MagnifyingGlassIcon,
    MusicalNoteIcon, PhotoIcon, UserCircleIcon, XMarkIcon,
} from "@heroicons/react/24/outline";
import { PlayIcon, PauseIcon } from "@heroicons/react/24/solid";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useAuth } from "../../auth/context";
import { useLocale } from "../../i18n/context";
import { useToast } from "../../../lib/hooks/useToast";
import { usernameLengthError, USERNAME_MAX } from "../../../lib/utils/usernameRule";
import { AUTH_REQUIRED_MESSAGE, SESSION_EXPIRED_MESSAGE, userFetch, readApiError, sessionErrorMessage } from "../../../lib/utils/api";
import { changedFields } from "../../../lib/utils/changedFields";
import { sanitizeProfile } from "../../../lib/utils/profileShape";
import { parseMusicEmbed, musicServiceLabel, type SongResult } from "../../../lib/utils/music";
import { toUploadSafeFile, AVATAR_MAX_PX, COVER_MAX_PX } from "../../../lib/utils/image";
import { unstrippableMessage, gifRejectedMessage } from "../../../lib/utils/uploadRejection";
import { useSongSearch } from "../../../lib/hooks/useSongSearch";
import { isImeKey } from "../../../lib/utils/ime";
import { log } from "../../../lib/utils/log";
import { useMusic } from "../../music/MusicContext";
import SongArtwork from "../../components/SongArtwork";
import SectionHead from "../../components/SectionHead";
import SignInToSee from "../../components/SignInToSee";
import EditBar, { SaveButton, SaveProblem, useHeadOutOfView } from "../../components/EditBar";
import { ErrorState, LoadingState } from "../../components/StateViews";
import { PAGE_BOX } from "../../components/spotListShape";
import { ROUTES } from "../../../lib/routes";
import { safeSongArtworkUrl } from "../../../lib/utils/mediaHosts";
import { publicImageUrl } from "@/lib/utils/seo";
import SongSearchError from "../../components/SongSearchError";
import SongFullLengthField from "./SongFullLengthField";
import { profileCoverUrl } from "../../components/ProfileCover";
import { BTN_LINE, INLINE_BTN, INLINE_BTN_STYLE, INLINE_LINE } from "../../components/buttonStyles";
import { CHIP_HIT, CHIP_OFF, CHIP_ON, CHIP_SIZE } from "../../components/chipStyles";
import { coverCandidates, type CoverCandidateRow, type CoverSort } from "../../../lib/utils/coverCandidates";
import { fetchImageBytes } from "../../../lib/utils/imageBytes";
import { claimProfileReward, rewardToast } from "../../../lib/utils/profileReward";
import { isThemeColor, isHiddenFromRing, RING_HIDDEN_NOTICE } from "../../../lib/utils/profileColorRing";
import { usablePhotoRows } from "../../../lib/utils/apiRows";
import { faceInitial } from "../../../lib/utils/faceInitial";
import { setOwnName } from "../../../lib/utils/ownName";
import { FACE_INITIAL_RIM, FaceInitialMark } from "../../components/UserAvatar";
import LeaveUnsavedSheet from "../../components/LeaveUnsavedSheet";
import { useUnsavedWork } from "../../../lib/utils/unsavedWork";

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
    /** 居住地（サーバーが 60 文字で切る・`userProfile.ts`） */
    homeLocation?: string;
    pinnedPhotoIds?: string[];
};

/** 居住地の上限（サーバーの `truncate(homeLocation, 60)`・iOS の `PostLimits.Profile.homeLocation`） */
const HOME_LOCATION_MAX = 60;

// "1:23" / "83" → 秒。空や不正は undefined。
// **欄に `inputMode="numeric"` を付けないこと。** iPhone の数字キーパッドには
// 「:」が無く、「1:12」と打てずに「112」と打つと 112秒（1:52）で黙って
// 保存された。かなキーボードの数字は全角（「１：１２」）で来るので、
// NFKC で半角に寄せてから読む。
function mmssToSec(v: string): number | undefined {
    const t = v.normalize("NFKC").trim();
    if (!t) return undefined;
    if (/^\d+$/.test(t)) return Number(t);
    const m = t.match(/^(\d+):([0-5]?\d)$/);
    return m ? Number(m[1]) * 60 + Number(m[2]) : undefined;
}
function secToMMSS(s?: number): string {
    if (!s || s <= 0) return "";
    return `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
}

const CLOUDFRONT_URL = process.env.NEXT_PUBLIC_CLOUDFRONT_URL ?? "";


// テーマカラーの見本。ここに無い色はパレット（input type="color"）から選べる
// 貼付リンクの曲は、サーバーが3つ揃っている前提で突き合わせる
// （songUrl が無ければ位置を無視し、終了位置は開始位置と比べて落とす）。
// 送るならこの3つ一緒、送らないなら1つも送らない。
const LINK_SONG_KEYS = ["songUrl", "songStart", "songEnd"] as const;

/**
 * プロフィールの色が空のときに、パレットを開いた最初の色（空色。iOS の `ThemeColor.pickerStart` と同じ）。
 * 2026-11-29 判断（owner「虹色のとこだけ残してデフォルト色消そう」）: 見本の8色の丸は外し、
 * 虹の丸（パレット）と「なし」だけにした。前に見本から選んだ色もふつうの #rrggbb なので、そのまま使える
 */
const THEME_PICKER_START = "#38bdf8";

/** 画面で選んでいる曲（検索の結果に、曲ごとの「好きな部分」と YouTube のフル尺を足したもの） */
type SelectedSong = SongResult & { startSec?: number; youtubeId?: string; youtubeStart?: number };

/** 保存してある曲を、画面で選んでいる形へ。`songs` が無い旧データは1曲ぶんの項目から組む */
function storedSongs(p: UserProfile): SelectedSong[] {
    if (p.songs && p.songs.length > 0) {
        return p.songs.map((sg) => ({
            id: sg.previewUrl,
            title: sg.title,
            artist: sg.artist ?? "",
            artwork: sg.artwork ?? "",
            previewUrl: sg.previewUrl,
            trackUrl: sg.trackUrl ?? "",
            ...(sg.startSec ? { startSec: sg.startSec } : {}),
            ...(sg.youtubeId ? { youtubeId: sg.youtubeId } : {}),
            ...(sg.youtubeId && sg.youtubeStart ? { youtubeStart: sg.youtubeStart } : {}),
        }));
    }
    if (p.songPreviewUrl && p.songTitle) {
        return [{
            id: p.songPreviewUrl,
            title: p.songTitle,
            artist: p.songArtist ?? "",
            artwork: p.songArtwork ?? "",
            previewUrl: p.songPreviewUrl,
            trackUrl: p.songTrackUrl ?? "",
        }];
    }
    return [];
}

/** 曲の並びが同じか。**人がこの画面で変えられるものだけ**を見る（題や絵の綴りの差で「変えた」と言わない） */
function sameSongs(a: SelectedSong[], b: SelectedSong[]): boolean {
    const key = (s: SelectedSong) => [s.previewUrl, s.youtubeId ?? "", s.youtubeId ? s.youtubeStart ?? 0 : 0].join(" ");
    return a.length === b.length && a.every((s, i) => key(s) === key(b[i]));
}

/** @名に使える形へ寄せる（英小文字・数字・`_` のみ）。入力欄の説明と対 */
function cleanUsername(v: string): string {
    return v.toLowerCase().replace(/[^a-z0-9_]/g, "");
}

/** 欄の形（板 `.field`: 高さ 48・字 16・角 12・白14% の線、書いている間は真鍮 2px） */
const FIELD_LOOK = "rounded-field bg-surface-2 text-[16px] text-white ring-1 ring-inset ring-line-strong";
const FIELD = `w-full min-h-[48px] px-[14px] ${FIELD_LOOK} placeholder:text-text-3 focus:outline-hidden focus:ring-2 focus:ring-accent`;
/** 前に「@」や虫めがねを置く欄。線は外の箱が持つ */
const FIELD_BOX = `flex min-h-[48px] items-center gap-2 px-[14px] ${FIELD_LOOK} focus-within:ring-2 focus-within:ring-accent`;
const FIELD_BARE = "min-w-0 flex-1 self-stretch bg-transparent text-[16px] text-white placeholder:text-text-3 focus:outline-hidden";
const FIELDS = "grid grid-cols-1 gap-4 lg:grid-cols-2 lg:items-start lg:gap-x-6";
const LABEL = "m-0 mb-1.5 block text-sm font-semibold text-text-2";
const HELP = "m-0 mt-1.5 text-xs text-text-3";
/** 44 の丸い当たりの印だけのボタン。動かせない向きは薄くして残す（並びがずれない・フォーカスを失わない） */
const ICON_BTN = "inline-flex h-11 w-11 flex-shrink-0 items-center justify-center rounded-full text-white transition hover:bg-white/10 aria-disabled:opacity-30 aria-disabled:hover:bg-transparent focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent";

/** 曲のジャケット（40）。無い曲、許していない置き場の曲は音符の印 */
function Artwork({ src }: { src?: string }) {
    return safeSongArtworkUrl(src)
        ? <SongArtwork src={src} className="h-10 w-10 flex-shrink-0 rounded-lg bg-surface-2 object-cover" />
        : (
            <span aria-hidden="true" className="inline-flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-lg bg-surface-2 text-text-3">
                <MusicalNoteIcon className="h-5 w-5" />
            </span>
        );
}

export default function ProfileEditPage() {
    const { isAuthenticated, loading, userId } = useAuth();
    const { locale } = useLocale();
    const { showToast } = useToast();
    const { stop: stopGlobalMusic } = useMusic();
    const fileInputRef = useRef<HTMLInputElement>(null);
    const coverInputRef = useRef<HTMLInputElement>(null);

    const [profile, setProfile] = useState<UserProfile | null>(null);
    // 保存してある名前を、ほかの所の自分の顔（ストーリーの列）の頭文字にも渡す（`ownName`）
    useEffect(() => {
        if (userId && profile) setOwnName({ userId, displayName: profile.displayName ?? null, username: profile.username ?? null });
    }, [userId, profile]);
    const [fetching, setFetching] = useState(true);
    const [saving, setSaving] = useState(false);
    /** 保存できなかった理由。「保存する」のすぐ下に、次に押すまで出しておく */
    const [saveProblem, setSaveProblem] = useState<{ title: string; message: string } | null>(null);
    const { ref: headRef, wide, stuck } = useHeadOutOfView<HTMLDivElement>();
    const [avatarUploading, setAvatarUploading] = useState(false);
    const [coverUploading, setCoverUploading] = useState(false);

    const [username, setUsername] = useState("");
    // 変換中かどうか（IME-8。下の入力欄のコメントを見よ）
    const usernameComposing = useRef(false);
    const [displayName, setDisplayName] = useState("");
    // 顔写真が無いときの頭文字。**打ちかけの名前ですぐ変わる**（アプリのプロフィールの編集と同じ）
    const avatarInitial = faceInitial(displayName, username);
    const [bio, setBio] = useState("");
    const [homeLocation, setHomeLocation] = useState("");
    const [themeColor, setThemeColor] = useState("");
    // 色が入っている＝虹の丸をその色で塗って選択中に見せる（パレットで選んだ色も、前の見本の色も）。
    // 入っていなければ「なし」が選択中。いつもどちらか1つだけが選ばれる
    const hasThemeColor = isThemeColor(themeColor);
    const [instagram, setInstagram] = useState("");
    const [website, setWebsite] = useState("");
    // マイBGMプレイリスト: アプリ内検索で選んだ曲（最大5曲・順に再生）
    // 曲ごとの「好きな部分」（`startSec`）はアプリで選ぶ。ここでは**持っている値を落とさずに送り返す**
    const [selectedSongs, setSelectedSongs] = useState<SelectedSong[]>([]);
    const [songQuery, setSongQuery] = useState("");
    // 検索そのものは共有のフック（3画面で同じものを書いていた）
    const {
        results: songResults, searching, error: searchError,
        search: runSongSearch,
    } = useSongSearch();
    // 検索結果の試聴（同時に1曲だけ）
    const [previewId, setPreviewId] = useState<string | null>(null);
    const previewAudioRef = useRef<HTMLAudioElement | null>(null);
    // テーマソング: リンク貼付（上級者向け・フル尺/区間指定）
    const [showUrlMethod, setShowUrlMethod] = useState(false);
    const [songUrl, setSongUrl] = useState("");
    const [songStartText, setSongStartText] = useState("");
    const [songEndText, setSongEndText] = useState("");
    const [avatarPreview, setAvatarPreview] = useState<string | null>(null);
    const [avatarError, setAvatarError] = useState(false);
    // カバー（2026-10-11 に戻した）。`coverError` は「まだ設定していない」も含む（無ければ読み込みに失敗する）
    const [coverPreview, setCoverPreview] = useState<string | null>(null);
    const [coverError, setCoverError] = useState(false);
    // カバーの候補（#304・板 50）。自分の投稿（`GET /user/photos`）から4枚。読めなければ節ごと出さない
    const [myPhotos, setMyPhotos] = useState<(CoverCandidateRow & { thumbSrc?: string })[] | null>(null);
    const [coverSort, setCoverSort] = useState<CoverSort>("likes");
    // 候補から選んだ写真（選んだ印を付ける）。端末から選び直したら外す
    const [coverPickedId, setCoverPickedId] = useState<string | null>(null);
    // プロフィールの読み込みに失敗したか。
    // PUT は全置換なので、読み込めていない（=フォームが空欄の）状態で保存すると
    // 自己紹介・リンク・テーマ色・BGM・ピン留め・旅アルバムがまとめて消える。
    // app/users/UserProfileClient.tsx にも同じ理由のガードがある。
    const [loadFailed, setLoadFailed] = useState(false);

    /**
     * 打ちかけがあるか。**送り返す前に見る。**
     *
     * この画面は会員ページの門を**手書きで写して**いて、
     * `useMemberGate` が持っている「打ちかけがあるときは送り返さない」
     * だけが抜けていた（`/user/edit` `/user/upload` `/user/drafts`
     * `/user/albums` は本物を使っている）。自己紹介を書いている最中に
     * **別タブでログアウト・退会**すると、`storage` イベントで
     * `isAuthenticated` が落ち、`router.replace` が画面ごと作り直して
     * **打った文章が消える**。
     *
     * 見るのは**打って入れる項目**だけ（テーマ色・曲は選び直せる）。
     * 誤って true になっても、倒れる先は「送り返さずに理由を出す」＝安全側。
     */
    //
    // **両側とも `trim()` して比べる。** サーバーは保存時に
    // `displayName` / `bio` / `instagram` / `website` を trim して返す
    // （`api-user/src/userProfile.ts`）が、画面は打った文字をそのまま
    // 持つ。素で比べると**末尾に空白を1つ打って保存しただけで、成功後も
    // true のまま固まる**——「保存しました」の直後に「この内容は保存
    // できません」と言い、以後この画面では送り返しが永久に効かない。
    const hasUnsavedWork = !!profile && (
        username.trim().toLowerCase().replace(/^@/, "") !== (profile.username ?? "")
        || displayName.trim() !== (profile.displayName ?? "").trim()
        || bio.trim() !== (profile.bio ?? "").trim()
        || homeLocation.trim() !== (profile.homeLocation ?? "").trim()
        || instagram.trim() !== (profile.instagram ?? "").trim()
        || website.trim() !== (profile.website ?? "").trim()
    );

    /**
     * **離れる前に聞くか**（2026-12-21）。左上の「戻る」は、書きかけを黙って消してホームへ行っていた。
     * 聞くのは保存していないもの全部——上の打ちかけに、選び直しのきくもの（色、曲、曲のリンク）も足す。
     * 写真（アイコンとカバー）は選んだ時点で上がるので数えない
     */
    const hasUnsavedPicks = !!profile && (
        themeColor.toLowerCase() !== (profile.themeColor ?? "").toLowerCase()
        || !sameSongs(selectedSongs, storedSongs(profile))
        || songUrl.trim() !== (profile.songUrl ?? "").trim()
        // 位置はリンクがあるときだけ意味を持つ（欄も `songUrl` があるときだけ復元する）
        || (!!songUrl.trim() && (
            (mmssToSec(songStartText) ?? 0) !== Math.floor(profile.songStart ?? 0)
            || (mmssToSec(songEndText) ?? 0) !== Math.floor(profile.songEnd ?? 0)
        ))
    );
    const askBeforeLeaving = hasUnsavedWork || hasUnsavedPicks;
    // 下のタブの「投稿」からストーリーを選ぶと画面が移るので、書きかけがあることを知らせる
    useUnsavedWork(askBeforeLeaving ? "edits" : null);
    // 離れようとした行き先（聞いている間だけ入る）
    const [leavingTo, setLeavingTo] = useState<string | null>(null);
    const router = useRouter();
    /** 保存していないものがあれば、進む前に一度だけ聞く */
    const guardLeave = (href: string) => (e: React.MouseEvent) => {
        if (!askBeforeLeaving || e.metaKey || e.ctrlKey || e.shiftKey) return;   // 別のタブで開くなら、この画面は残る
        e.preventDefault();
        setLeavingTo(href);
    };

    /** `askBeforeLeaving` を、読み込みの応答から読むための写し（依存に入れると打鍵のたびに読み直す） */
    const dirtyRef = useRef(false);
    useEffect(() => { dirtyRef.current = askBeforeLeaving; }, [askBeforeLeaving]);
    /** いま欄に入っているのは誰のプロフィールか（まだ読めていなければ null） */
    const filledForRef = useRef<string | null>(null);

    const load = useCallback(async () => {
        // **読み直しに失敗しても、書きかけがあるなら画面はそのまま。** 開いたときの値を
        // 持っているので、変えた項目だけを保存できる（`changedFields`）
        const markFailed = () => { if (!dirtyRef.current) setLoadFailed(true); };
        try {
            const res = await userFetch("/user/profile");
            if (res.ok) {
                // **形を確かめてから入れる。** `as UserProfile` は実行時に
                // 何も確かめないので、オブジェクトが入力欄に入って
                // `[object Object]` になり、保存で焼き付いていた。
                // 本文が `null` の 200 も、以前は `data.displayName` の
                // 例外を catch が拾って「読み込めませんでした」に
                // なっていた——同じ結果を、例外に頼らずに出す
                const data = sanitizeProfile<UserProfile>(await res.json(), "GET /user/profile");
                if (!data) {
                    markFailed();
                    return;
                }
                // **書きかけがあるなら、欄を埋め直さない**（`/user/edit` と同じ）。
                // ここは `isAuthenticated` が変わるたびに走る＝「別のタブでログインし直して
                // から保存してください」の案内どおりに動いた瞬間にも走り、書いたものを
                // 塗り潰していた。比べる相手（`profile`）も入れ替えない——入れ替えると、
                // 触っていない欄まで「変えた」と数えて古い値を送ってしまう。
                // **別の人でログインし直した回は埋め直す**（前の人の文を、別の人に保存させない）
                if (dirtyRef.current && filledForRef.current === data.userId) return;
                filledForRef.current = data.userId;
                setLoadFailed(false);
                setProfile(data);
                setDisplayName(data.displayName ?? "");
                setBio(data.bio ?? "");
                setHomeLocation(data.homeLocation ?? "");
                setThemeColor(data.themeColor ?? "");
                setInstagram(data.instagram ?? "");
                setWebsite(data.website ?? "");
                // 検索の曲と貼付リンクは独立して復元する（両方保持される）
                setSelectedSongs(storedSongs(data));
                setUsername(data.username ?? "");
                if (data.songUrl) setShowUrlMethod(true);
                setSongUrl(data.songUrl ?? "");
                setSongStartText(data.songUrl ? secToMMSS(data.songStart) : "");
                setSongEndText(data.songUrl ? secToMMSS(data.songEnd) : "");
            } else {
                markFailed();
            }
        } catch {
            markFailed();
        } finally {
            setFetching(false);
        }
    }, []);
    useEffect(() => { if (isAuthenticated) void load(); }, [isAuthenticated, load]);

    // 自分の投稿（カバーの候補・#304）。プロフィールとは別に読み、失敗しても画面は出す（候補の節が出ないだけ）
    useEffect(() => {
        if (!isAuthenticated) return;
        let alive = true;
        void (async () => {
            try {
                const res = await userFetch("/user/photos");
                if (!res.ok) return;
                const rows = usablePhotoRows<CoverCandidateRow & { thumbSrc?: string }>(await res.json(), "GET /user/photos");
                if (alive && rows) setMyPhotos(rows);
            } catch { /* 候補はおまけ。出さないだけ */ }
        })();
        return () => { alive = false; };
    }, [isAuthenticated]);

    /**
     * アイコンとカバーの変更（同じ流れ。2026-10-11 にカバーを戻すときに1つにまとめた）。
     * 違うのは置き場（`type: "cover"` → `profiles/<uid>/cover`・`api-user/src/profile.ts`）と縮める大きさだけ
     */
    const handleImageChange = async (e: React.ChangeEvent<HTMLInputElement>, kind: "avatar" | "cover") => {
        const file = e.target.files?.[0];
        // 同じファイルを選び直せるように値を空にする（失敗後のやり直し用）
        e.target.value = "";
        if (!file) return;
        if (kind === "cover") setCoverPickedId(null);
        await uploadImageFile(file, kind);
    };

    /**
     * カバーを自分の投稿から選ぶ（#304・板 50）。押すとそのまま上がる——この画面のカバーは
     * もともと選んだ時点で上がる（`handleImageChange`）ので、それに合わせる（板は「保存で確定」だが、
     * Web は画像だけ先に上がる作りのまま。2026-10-18 判断）。
     * 写真の中身は同一オリジンで取り直す（`fetchImageBytes`）。縮める・位置情報を落とすのは端末から選ぶときと同じ
     */
    const pickCoverFromPost = async (photo: CoverCandidateRow) => {
        if (coverUploading || !photo.src) return;
        setCoverPickedId(photo.id);
        let file: File;
        try {
            const blob = await fetchImageBytes(photo.src);
            file = new File([blob], `${photo.id}.jpg`, { type: blob.type || "image/jpeg" });
        } catch (e) {
            log.error("cover from post: could not fetch:", e);
            setCoverPickedId(null);
            showToast(locale === "en" ? "Couldn't load that photo" : "写真を読み込めませんでした", "error");
            return;
        }
        if (!await uploadImageFile(file, "cover")) setCoverPickedId(null);
    };

    /** 上げる本体（端末から・投稿から の両方）。上がれば true */
    const uploadImageFile = async (file: File, kind: "avatar" | "cover"): Promise<boolean> => {
        const isCover = kind === "cover";
        const setPreview = isCover ? setCoverPreview : setAvatarPreview;
        const setUploading = isCover ? setCoverUploading : setAvatarUploading;
        const failMessage = isCover
            ? (locale === "en" ? "Couldn't upload the cover photo" : "カバー写真のアップロードに失敗しました")
            : (locale === "en" ? "Couldn't upload the profile photo" : "アバターのアップロードに失敗しました");
        // **GIF は選んだ時点で断る。** `toUploadSafeFile` は GIF を必ず
        // `UnstrippableFileError` にするので、進めても必ず失敗する
        // ——プレビューが一瞬出てから断られる形だった。
        // アップロード画面（アイコン）とストーリーは選択時に断っている
        // ＝この2か所（カバー・アバター）だけ残っていた
        if (file.type === "image/gif") {
            showToast(gifRejectedMessage(locale), "error");
            return false;
        }

        // プレビュー表示
        const reader = new FileReader();
        // カバーと同じ。失敗したらプレビューを消す（保存された気にさせない）。
        // FileReader が後から発火して描き直さないよう、両方の順序を見る。
        let saved = false;
        let failed = false;
        reader.onload = (ev) => { if (!failed) setPreview(ev.target?.result as string); };
        reader.readAsDataURL(file);

        setUploading(true);
        try {
            // 表示サイズに合わせて縮小。
            // 縮小に失敗しても原寸で続行してはいけない（EXIF の GPS が公開URLに乗る）。
            let upload: File;
            try {
                upload = await toUploadSafeFile(file, isCover ? COVER_MAX_PX : AVATAR_MAX_PX, 0.85);
            } catch (e) {
                log.error(`${kind}: could not strip metadata:`, e);
                showToast(unstrippableMessage(e, locale), "error");
                return false;
            }

            // Presigned URL 取得
            const res = await userFetch("/profile/avatar/presigned-url", {
                method: "POST",
                // カバーは `type: "cover"`（無ければアイコンの置き場に上がる）
                body: JSON.stringify(isCover ? { fileType: upload.type, type: "cover" } : { fileType: upload.type }),
            });
            // カバー写真と同じ理由（サーバーは形式の誤りと一時障害を返し分けている）
            if (!res.ok) { showToast(await readApiError(res, failMessage), "error"); return false; }
            const { presignedUrl, contentType } = await res.json() as { presignedUrl: string; contentType?: string };

            // S3 に直接アップロード（表示サイズに合わせて縮小してから送る）
            const uploadRes = await fetch(presignedUrl, {
                method: "PUT",
                body: upload,
                // Cache-Control は署名対象外ヘッダなので presigned URL 側では指定できない。
                // クライアントが送らないと S3 に何も付かず、CDN の既定TTLで配信されて
                // アイコンを変えても他人には古いものが出続ける（固定キーのため）。
                headers: { "Content-Type": contentType ?? upload.type, "Cache-Control": "no-store" },
            });
            if (!uploadRes.ok) { showToast(failMessage, "error"); return false; }

            if (isCover) setCoverError(false); else setAvatarError(false);
            saved = true;
            showToast(isCover
                ? (locale === "en" ? "Cover photo updated" : "カバー写真を更新しました")
                : (locale === "en" ? "Profile photo updated" : "プロフィール写真を更新しました"), "success");
            // 初めて設定したお礼（#304）。サーバーが実体を確かめて一度だけ足す。足せたときだけ知らせる
            void claimProfileReward(kind).then((r) => {
                const msg = rewardToast(r, kind, locale);
                if (msg) showToast(msg, "success");
            });
            return true;
        } catch (e) {
            showToast(sessionErrorMessage(e) ?? failMessage, "error");
            return false;
        } finally {
            setUploading(false);
            if (!saved) { failed = true; setPreview(null); }
        }
    };

    const stopPreview = () => {
        previewAudioRef.current?.pause();
        setPreviewId(null);
    };

    const togglePreview = (song: SongResult) => {
        if (!previewAudioRef.current) previewAudioRef.current = new Audio();
        const a = previewAudioRef.current;
        if (previewId === song.id) {
            a.pause();
            setPreviewId(null);
            return;
        }
        // BGM が鳴っていたら止める。止めないとミニプレイヤーの曲と試聴が
        // 同時に鳴り、しかもミニプレイヤーは再生中のまま見える。
        stopGlobalMusic();
        a.src = song.previewUrl;
        a.currentTime = 0;
        a.onended = () => setPreviewId(null);
        void a.play().catch(() => { /* 再生できない環境は無視 */ });
        setPreviewId(song.id);
    };

    // 画面を離れたら試聴を止める
    useEffect(() => () => { previewAudioRef.current?.pause(); }, []);

    const addSong = (song: SongResult) => {
        setSelectedSongs((cur) => {
            if (cur.some((x) => x.previewUrl === song.previewUrl)) {
                showToast(locale === "en" ? "Already in your playlist" : "すでにプレイリストにあります", "info");
                return cur;
            }
            if (cur.length >= 5) {
                showToast(locale === "en" ? "Up to 5 songs" : "プレイリストは5曲までです", "info");
                return cur;
            }
            return [...cur, song];
        });
    };
    const removeSong = (previewUrl: string) =>
        setSelectedSongs((cur) => cur.filter((x) => x.previewUrl !== previewUrl));
    // フル尺（YouTube）は曲ごとに付け外しする。外したら開始位置も消す
    const setSongFullLength = (previewUrl: string, youtubeId: string | undefined, youtubeStart: number | undefined) =>
        setSelectedSongs((cur) => cur.map((x) => (x.previewUrl === previewUrl
            ? { ...x, youtubeId, youtubeStart: youtubeId ? youtubeStart : undefined }
            : x)));
    const moveSong = (idx: number, d: number) =>
        setSelectedSongs((cur) => {
            const j = idx + d;
            if (j < 0 || j >= cur.length) return cur;
            const next = [...cur];
            [next[idx], next[j]] = [next[j], next[idx]];
            return next;
        });

    const handleSongSearch = async () => {
        // **空の語では何もしない（試聴も止めない）。** 入力欄の Enter は
        // 空でも素通りするので、ここで見ないと「語を消して Enter」で
        // 再生が止まる（StoriesBar と同じ）。
        if (!songQuery.trim()) return;
        // **試聴を止めてから検索する**（結果が入れ替わっても前の曲が鳴り続ける）。
        // 追い越しを捨てる仕掛けは `useSongSearch` が持っている。
        stopPreview();
        await runSongSearch(songQuery);
    };

    /** 保存できなかったことを言う。理由があれば先に、書いた物が残っていることを後に（`retry`＝押し直せば通りうる失敗） */
    const failSave = (reason: string, retry = false) => {
        const en = locale === "en";
        const kept = en ? "What you wrote is still here. Press Save again." : "書いた内容は残っています。もう一度「保存する」を押してください。";
        const head = reason && !/[。．.!！?？]$/.test(reason) ? `${reason}${en ? "." : "。"}` : reason;
        setSaveProblem({
            title: reason === AUTH_REQUIRED_MESSAGE || reason === SESSION_EXPIRED_MESSAGE
                ? (en ? "You are signed out" : "ログインが切れました")
                : (en ? "Couldn't save" : "保存できませんでした"),
            message: retry ? [head, kept].filter(Boolean).join(en ? " " : "") : head,
        });
    };

    const handleSave = async () => {
        // 読み込めていない状態で保存すると、PUT が全置換なので既存の項目が
        // まとめて消える（ボタンも押せなくしてある）。
        if (loadFailed) return;
        setSaveProblem(null);
        // 検索の曲 と 貼付リンク を独立して保存する。
        //  - 曲(検索)があれば表示は曲を優先（UserProfileClient 側で判定）
        //  - リンクはそのまま保持され、曲を消すとリンクが使われる
        const trimmedUrl = songUrl.trim();
        // **@名の長さも、送る前に確かめる。** 画面は `maxLength` で**上限だけ**
        // 縛り、**下限3文字を一切見ていなかった**。`ab` のまま保存すると
        // サーバーは**書き込みの前に** 400 を返す（`userProfile.ts:522`）ので、
        // **同じ保存に乗せた自己紹介・表示名・テーマ色も1件も保存されない**。
        // すぐ下の曲のリンクと同じ形に揃える（文言はサーバーと同じもの）。
        // 予約語はサーバーだけが持つ一覧なので、こちらには写さない。
        const nameError = usernameLengthError(username, locale !== "en");
        if (nameError) {
            failSave(nameError);
            return;
        }
        if (trimmedUrl && !parseMusicEmbed(trimmedUrl)) {
            failSave(locale === "en"
                ? "Song link must be Spotify, YouTube, or Apple Music."
                : "曲のリンクは、Spotify、YouTube、Apple Music のものを貼ってください。");
            return;
        }
        const songPayload = {
            // 貼付リンク（独立）
            songUrl: trimmedUrl,
            // null で送る。undefined だと JSON.stringify がキーごと落とし、
            // サーバーの部分更新が「指定なし＝触らない」と解釈するため、
            // 一度入れた開始/終了位置を空にしても消えなかった
            // （他の項目は空文字を送っているので影響がない）。
            songStart: mmssToSec(songStartText) ?? null,
            songEnd: mmssToSec(songEndText) ?? null,
            // 検索で選んだ曲（独立）
            songTitle: selectedSongs[0]?.title ?? "",
            songArtist: selectedSongs[0]?.artist ?? "",
            songArtwork: selectedSongs[0]?.artwork ?? "",
            songPreviewUrl: selectedSongs[0]?.previewUrl ?? "",
            songTrackUrl: selectedSongs[0]?.trackUrl ?? "",
            songs: selectedSongs.map((sg) => ({
                title: sg.title,
                artist: sg.artist,
                artwork: sg.artwork,
                previewUrl: sg.previewUrl,
                trackUrl: sg.trackUrl,
                ...(sg.startSec ? { startSec: sg.startSec } : {}),
                ...(sg.youtubeId ? { youtubeId: sg.youtubeId } : {}),
                ...(sg.youtubeId && sg.youtubeStart ? { youtubeStart: sg.youtubeStart } : {}),
            })),
        };
        setSaving(true);
        try {
            // PUT は部分更新なので、このページで編集する項目だけ送る。
            // 旅アルバム・ピン留め・ひとことは送らなければ触られない
            // （以前は全置換で、送り忘れた項目が消えていた）。
            //
            // さらに **実際に変えた項目だけ**へ絞る。開いた時点の値を毎回
            // 全部送っていたので、同じ画面を2タブで開いて片方で自己紹介を
            // 直したあと、もう片方でテーマ色だけ変えて保存すると
            // **自己紹介が元に戻った**（サーバーの rev は「同じ項目を送って
            // きた側が勝つ」ので、これは rev では守れない）。
            const nextFields: Record<string, unknown> = {
                username: username.trim().toLowerCase().replace(/^@/, ""),
                displayName, bio, instagram, website,
                homeLocation,
                themeColor,
                ...songPayload,
            };
            const originalFields: Record<string, unknown> = {
                username: profile?.username ?? "",
                displayName: profile?.displayName ?? "",
                bio: profile?.bio ?? "",
                instagram: profile?.instagram ?? "",
                website: profile?.website ?? "",
                homeLocation: profile?.homeLocation ?? "",
                themeColor: profile?.themeColor ?? "",
                songUrl: profile?.songUrl ?? "",
                songStart: profile?.songStart ?? null,
                songEnd: profile?.songEnd ?? null,
                songTitle: profile?.songTitle ?? "",
                songArtist: profile?.songArtist ?? "",
                songArtwork: profile?.songArtwork ?? "",
                songPreviewUrl: profile?.songPreviewUrl ?? "",
                songTrackUrl: profile?.songTrackUrl ?? "",
                // 復元（この上の useEffect）は songs が無いとき
                // songPreviewUrl + songTitle から1曲を組む。比較元を
                // 素の `?? []` にすると、**何も触っていない旧データの人が
                // 毎回 songs を送る**——PC の古いタブで自己紹介だけ直すと、
                // スマホで増やしたプレイリストが1曲に潰れる。復元と同じ形で組む。
                songs: profile?.songs ?? (profile?.songPreviewUrl && profile?.songTitle
                    ? [{
                        title: profile.songTitle,
                        artist: profile.songArtist ?? "",
                        artwork: profile.songArtwork ?? "",
                        previewUrl: profile.songPreviewUrl,
                        trackUrl: profile.songTrackUrl ?? "",
                    }]
                    : []),
            };
            const body = changedFields(nextFields, originalFields);
            // 貼付リンクの3項目は**ひとかたまりで送る**。サーバーは
            // 「songUrl を送った回だけ開始・終了位置を触る」規約（E-4）で、
            // さらに終了位置は開始位置と突き合わせて成立しないものを落とす。
            // 変わった1項目だけ送ると、サーバーが片方を undefined として
            // 判定するので、突き合わせの結果が「全部送っていた頃」と変わる。
            // 3つとも変わっていなければ1つも送らない（それがこの修正の目的）。
            if (LINK_SONG_KEYS.some((k) => k in body)) {
                for (const k of LINK_SONG_KEYS) body[k] = nextFields[k];
            }

            // 変更ゼロなら投げない。サーバーは changes が空でも rev と
            // updatedAt を書き直すので、同時に走っている UserProfileClient の
            // 保存を無駄に競合させる。比較元を保存後に更新するようにした分、
            // この「何も変えずに保存」は普通に起きる。
            if (Object.keys(body).length === 0) {
                showToast(locale === "en" ? "Profile saved" : "プロフィールを保存しました", "success");
                return;
            }
            const res = await userFetch("/user/profile", {
                method: "PUT",
                body: JSON.stringify(body),
            });
            if (res.ok) {
                // **比較元を保存後の姿に更新する。** これが無いと、同じ画面で
                // 保存 → やっぱり元に戻す → 保存、が黙って無視された
                // （2回目は「開いた時点の値」と比べるので差分ゼロになる）。
                // いちばん質が悪いのは @名で、old→new の保存で old は
                // 解放済みなのに、old に戻す保存が送られず new のまま残る。
                //
                // サーバーは 200 でマージ後のプロフィールをそのまま返す。
                // 読めなかったときは、送った分だけ手元で重ねる。
                const saved = await res.json().catch(() => null) as UserProfile | null;
                if (saved && typeof saved === "object") setProfile(saved);
                else setProfile((p) => ({ ...(p ?? {}), ...body } as UserProfile));
                showToast(locale === "en" ? "Profile saved" : "プロフィールを保存しました", "success");
            } else {
                // サーバーは理由を返している（「そのユーザー名は既に使われています」など）。
                // 「保存できませんでした」だけだと、@名が重複しているのか通信が
                // 切れたのか分からず、同じ操作を何度も繰り返すことになる。
                // 保存は1件も書かれていない（サーバー側で先に弾いている）。
                failSave(await readApiError(res, ""), true);
            }
        } catch (e) {
            // **セッション切れを塗り潰さない。** 裸の catch だった頃は
            // 「保存できませんでした」だけが出るので、**再ログインすれば
            // 直ると分からず**同じ操作を繰り返すことになった。
            // 同じファイルのアバター（`handleImageChange`）は
            // 前からこう書いてある——対の乖離だった
            failSave(sessionErrorMessage(e) ?? "", true);
        } finally {
            setSaving(false);
        }
    };

    const en = locale === "en";
    const lang = en ? "en" : "ja";
    const ownId = profile?.userId || userId;
    const backHref = ownId ? ROUTES.USER_PROFILE(ownId) : ROUTES.HOME;
    const title = en ? "Edit profile" : "プロフィールの編集";
    const lead = <>{en ? "Photos change as soon as you pick them." : "写真は選ぶとすぐに変わります。"}<br className="lg:hidden" />{en ? " Everything else changes when you save." : "ほかは「保存する」を押すと反映されます。"}</>;

    // ログインしていないと分かったら、案内で止める（書きかけがある間は動かさない）
    if (!loading && !isAuthenticated && !askBeforeLeaving) {
        return <SignInToSee page={{ ja: "プロフィールの編集", en: "Editing your profile" }} locale={locale} />;
    }

    const waiting = loading || fetching;
    const signedOut = !loading && !isAuthenticated;
    const problem = signedOut
        ? (en
            ? { title: "You are signed out", message: "This can't be saved yet. Sign in again in another tab, then save." }
            : { title: "ログインが切れました", message: "この内容はまだ保存できません。別のタブでログインし直してから、もう一度「保存する」を押してください。" })
        : saveProblem;
    const save = waiting ? null : (
        <SaveButton locale={locale} onSave={() => void handleSave()} busy={saving} disabled={avatarUploading || loadFailed}
                    size={wide && !stuck ? "page" : "bar"} className={wide && !stuck ? "min-w-[160px]" : ""} />
    );
    const problemBox = problem && !waiting && <SaveProblem {...problem} />;
    const inHead = wide && !stuck;
    const frame = (body: React.ReactNode) => (
        <main className={`min-h-screen bg-bg text-white ${PAGE_BOX} pb-16`}>
            {/* 行き先は自分のプロフィール（この画面で作っているもの）。直した所をすぐ見られる */}
            <EditBar href={backHref} label={en ? "Back to your page" : "マイページに戻る"} onClick={guardLeave(backHref)}
                     action={inHead ? null : save} below={inHead ? null : problemBox} stuckTitle={title} stuck={stuck} />
            <div ref={headRef} className="pt-6 lg:flex lg:items-end lg:justify-between lg:gap-6 lg:border-b lg:border-line lg:pt-0 lg:pb-6">
                <div>
                    <h1 className="m-0 font-serif text-3xl font-bold lg:text-[32px] lg:leading-[38px]">{title}</h1>
                    <p className="m-0 mt-2 text-sm text-text-2 lg:text-base">{lead}</p>
                </div>
                {inHead && save}
            </div>
            {inHead && problemBox && <div className="mt-4 ml-auto max-w-[560px]">{problemBox}</div>}
            {body}
        </main>
    );

    if (waiting) return frame(<LoadingState kind="form" locale={lang} className="mt-8 lg:mt-10 lg:max-w-[656px]" />);

    // 読めないまま空の欄を見せると、消えたと思わせるうえ、書き直して保存すると本当に消える
    if (loadFailed) {
        const safe = en
            ? "Nothing on your profile was deleted. Saving is off until it loads, because saving empty fields would overwrite it."
            : "登録した内容が消えたわけではありません。空のまま保存すると上書きされるので、読み込めるまで保存を止めています。";
        return frame(
            <div className="lg:mx-auto lg:max-w-[656px]">
                <div role="alert">
                    <ErrorState title={en ? "Couldn't load your profile" : "プロフィールを読み込めませんでした"} safe={safe} message={safe}
                                onRetry={load} locale={lang} headingLevel={2} className="!pt-6 !pb-2" testId="profile-load-error" />
                </div>
                <LoadingState kind="form" locale={lang} delayMs={0} still className="mt-8" testId="profile-form-off" />
                <p className="m-0 mt-4 text-xs text-text-3">{en ? "You can't fill in the fields until it loads." : "読み込めるまで、欄には何も入れられません。"}</p>
            </div>,
        );
    }

    const currentAvatarUrl = profile?.userId && CLOUDFRONT_URL
        ? publicImageUrl(`${CLOUDFRONT_URL}/profiles/${encodeURIComponent(profile.userId)}`)
        : null;
    const currentCoverUrl = profile?.userId ? profileCoverUrl(profile.userId) : "";

    const songPreview = parseMusicEmbed(songUrl, mmssToSec(songStartText), mmssToSec(songEndText));
    const songInvalid = songUrl.trim().length > 0 && !songPreview;
    const isYouTubePreview = songPreview?.service === "youtube";
    const thumbs = myPhotos ? coverCandidates(myPhotos, coverSort) : [];
    const sortName = (k: CoverSort) => k === "likes" ? (en ? "Most liked" : "いいねの多い順") : (en ? "Recent" : "最近");
    const spinner = <ArrowPathIcon aria-hidden="true" className="h-4 w-4 motion-safe:animate-spin" />;

    return (
        <>
            {frame(
                // 1列のときは 写真 → 欄 → 曲 → 設定。PC は左に写真と設定、右に欄、その下に曲を全幅で
                <div className="mt-8 grid grid-cols-1 gap-y-10 lg:mt-10 lg:grid-cols-[400px_minmax(0,1fr)] lg:grid-rows-[auto_1fr_auto] lg:gap-x-16">
                    <section aria-labelledby="profile-section-photos" className="min-w-0 lg:col-start-1 lg:row-start-1">
                        <SectionHead id="profile-section-photos" eyebrow={en ? "Photos" : "写真"} title={en ? "Cover and profile photo" : "カバーとプロフィール写真"} className="mb-1.5" />
                        <p className="m-0 text-sm text-text-2">{en ? "Saved as soon as you pick one." : "選ぶと、すぐに保存されます。"}</p>

                        {/* 顔。写真に重ねず、横のボタンで変える */}
                        <div className="mt-4 flex items-center gap-4 lg:mt-5">
                            <div data-testid="profile-avatar"
                                 className={`h-24 w-24 flex-shrink-0 overflow-hidden rounded-full bg-surface-4 ${avatarInitial ? FACE_INITIAL_RIM : ""}`}
                                 style={{ containerType: "size" }}>
                                {avatarPreview ? (
                                    // eslint-disable-next-line @next/next/no-img-element
                                    <img src={avatarPreview} alt="" className="w-full h-full object-cover" />
                                ) : currentAvatarUrl && !avatarError ? (
                                    // eslint-disable-next-line @next/next/no-img-element
                                    <img
                                        src={currentAvatarUrl}
                                        alt=""
                                        className="w-full h-full object-cover"
                                        onError={() => setAvatarError(true)}
                                    />
                                ) : (
                                    <span className="flex h-full w-full items-center justify-center">
                                        {avatarInitial
                                            ? <FaceInitialMark initial={avatarInitial} />
                                            : <UserCircleIcon className="w-10 h-10 text-text-3" />}
                                    </span>
                                )}
                            </div>
                            <div className="min-w-0 flex-1">
                                <p id="profile-avatar-label" className="m-0 text-sm text-text-2">{en ? "Profile photo" : "プロフィール写真"}</p>
                                {/* 上げている間は、触れていなくても印を出す（#23） */}
                                <button type="button" onClick={() => fileInputRef.current?.click()} disabled={avatarUploading}
                                        aria-describedby="profile-avatar-label"
                                        className={`${INLINE_BTN} ${INLINE_LINE} mt-2 gap-1.5`} style={{ ...INLINE_BTN_STYLE, touchAction: "manipulation" }}>
                                    {avatarUploading ? spinner : <CameraIcon aria-hidden="true" className="h-4 w-4" />}
                                    {en ? "Change photo" : "写真を変える"}
                                </button>
                                <input
                                    ref={fileInputRef}
                                    type="file"
                                    accept="image/*"
                                    className="hidden"
                                    aria-label={en ? "Profile photo file" : "プロフィール写真のファイル"}
                                    onChange={(e) => void handleImageChange(e, "avatar")}
                                />
                            </div>
                        </div>

                        {/* カバー。**まだ無い人は空の地に一言だけ**（壊れた写真の記号は出さない） */}
                        <div data-testid="profile-cover-edit">
                            {coverPreview || (currentCoverUrl && !coverError) ? (
                                // eslint-disable-next-line @next/next/no-img-element
                                <img
                                    src={coverPreview || currentCoverUrl}
                                    alt={en ? "Your cover photo now" : "今のカバー写真"}
                                    className="-mx-4 mt-5 block w-[calc(100%+2rem)] max-w-none bg-surface-4 object-cover sm:mx-0 sm:w-full sm:rounded-xl lg:mt-6"
                                    style={{ aspectRatio: "16 / 9" }}
                                    onError={coverPreview ? undefined : () => setCoverError(true)}
                                />
                            ) : (
                                <p className="m-0 mt-5 flex h-[132px] items-center justify-center rounded-2xl bg-surface text-sm text-text-3 ring-1 ring-inset ring-line lg:mt-6">
                                    {en ? "No cover photo yet" : "カバー写真はまだありません"}
                                </p>
                            )}
                            <div className="mt-3 flex items-center justify-between gap-3">
                                <p id="profile-cover-label" className="m-0 text-sm text-text-2">{en ? "Cover photo" : "カバー写真"}</p>
                                <button type="button" onClick={() => coverInputRef.current?.click()} disabled={coverUploading}
                                        aria-describedby="profile-cover-label"
                                        className={`${INLINE_BTN} ${INLINE_LINE} gap-1.5`} style={{ ...INLINE_BTN_STYLE, touchAction: "manipulation" }}>
                                    {coverUploading ? spinner : <PhotoIcon aria-hidden="true" className="h-4 w-4" />}
                                    {en ? "Choose from this device" : "端末の写真から選ぶ"}
                                </button>
                                <input
                                    ref={coverInputRef}
                                    type="file"
                                    accept="image/*"
                                    className="hidden"
                                    aria-label={en ? "Cover photo file" : "カバー写真のファイル"}
                                    onChange={(e) => void handleImageChange(e, "cover")}
                                />
                            </div>
                        </div>

                        {/* カバーにする写真（#304）。自分の投稿のうち全体に公開しているものから4枚。
                            いいねの数は出さない（競う数にしない）。投稿が無ければ投稿へ誘う（塗りは「保存する」に残すので線） */}
                        {myPhotos && (
                            <div id="cover-pick" role="group" aria-labelledby="cover-pick-heading" className="mt-5 scroll-mt-[calc(var(--header-h)+72px)]" data-testid="cover-pick">
                                <div className="flex min-h-[36px] flex-wrap items-center justify-between gap-x-3 gap-y-2.5">
                                    <h3 id="cover-pick-heading" className="m-0 text-sm font-semibold">{en ? "Choose from your posts" : "投稿した写真から選ぶ"}</h3>
                                    {thumbs.length > 0 && (
                                        <div role="radiogroup" aria-label={en ? "Order" : "並べ方"} className="flex gap-1.5">
                                            {(["likes", "recent"] as const).map((k) => (
                                                <button
                                                    key={k}
                                                    type="button"
                                                    role="radio"
                                                    aria-checked={coverSort === k}
                                                    onClick={() => setCoverSort(k)}
                                                    className={`inline-flex items-center justify-center whitespace-nowrap rounded-full ${CHIP_HIT} ${coverSort === k ? CHIP_ON : CHIP_OFF}`}
                                                    style={{ ...CHIP_SIZE, touchAction: "manipulation" }}
                                                >
                                                    {sortName(k)}
                                                </button>
                                            ))}
                                        </div>
                                    )}
                                </div>
                                {thumbs.length > 0 ? (
                                    <>
                                        <div className="mt-2 grid grid-cols-4 gap-3 p-1">
                                            {thumbs.map((p, i) => {
                                                const on = coverPickedId === p.id;
                                                return (
                                                    <button
                                                        key={p.id}
                                                        type="button"
                                                        aria-pressed={on}
                                                        aria-label={en
                                                            ? `Use photo ${i + 1} (${sortName(coverSort)}) as cover`
                                                            : `${sortName(coverSort)}の ${i + 1} 枚目をカバーにする`}
                                                        disabled={coverUploading}
                                                        onClick={() => void pickCoverFromPost(p)}
                                                        className={`aspect-square w-full overflow-hidden rounded-md bg-surface-4 disabled:opacity-60 focus:outline-hidden focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-accent ${on ? "ring-2 ring-accent ring-offset-2 ring-offset-bg" : ""}`}
                                                        style={{ minHeight: "44px", touchAction: "manipulation" }}
                                                    >
                                                        {/* eslint-disable-next-line @next/next/no-img-element */}
                                                        <img src={publicImageUrl(p.thumbSrc || p.src)} alt="" className="w-full h-full object-cover" loading="lazy" />
                                                    </button>
                                                );
                                            })}
                                        </div>
                                        {/* 今のカバーがどの投稿かは、ここで選んだときしか分からない。選ぶ前に「真鍮の枠が」とは言わない */}
                                        <p className={HELP} role="status">
                                            {coverPickedId
                                                ? (en ? "The brass frame is your cover now. Pick another to change it." : "真鍮の枠が今のカバーです。ほかを押すと変わります。")
                                                : (en ? "Pick a photo to use it as your cover." : "押すと、その写真がカバーになります。")}
                                        </p>
                                    </>
                                ) : (
                                    <div className="mt-3 rounded-2xl bg-surface p-4 ring-1 ring-inset ring-line">
                                        <p className="m-0 text-sm text-text-2 [word-break:auto-phrase]">
                                            {en
                                                ? "Once you post photos, your most liked and most recent ones will show up here."
                                                : "写真を投稿すると、いいねの多いものと最近のものがここに並びます。"}
                                        </p>
                                        <Link href={ROUTES.UPLOAD} prefetch={false} onClick={guardLeave(ROUTES.UPLOAD)}
                                              className={`mt-3 inline-flex items-center justify-center no-underline hover:bg-white/10 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent ${BTN_LINE}`}>
                                            {en ? "Post a photo" : "写真を投稿する"}
                                        </Link>
                                    </div>
                                )}
                            </div>
                        )}
                    </section>

                    {/* 欄の順は iOS の `ProfileEditView` と同じ（表示名 → ユーザー名 → 自己紹介 ／ 居住地 → Instagram → ウェブサイト → 色 → 曲） */}
                    <div className="flex min-w-0 flex-col gap-10 lg:col-start-2 lg:row-span-2 lg:row-start-1 lg:gap-16">
                        <section aria-labelledby="profile-section-about">
                            <SectionHead id="profile-section-about" eyebrow={en ? "About you" : "基本情報"} title={en ? "Name and bio" : "名前と自己紹介"} className="mb-4" />
                            <div className={FIELDS}>
                                <div>
                                    <label className={LABEL} htmlFor="profile-display-name">{en ? "Display name" : "表示名"}</label>
                                    <input
                                        id="profile-display-name"
                                        type="text"
                                        value={displayName}
                                        onChange={e => setDisplayName(e.target.value)}
                                        maxLength={100}
                                        placeholder={en ? "Your name" : "名前"}
                                        className={FIELD}
                                    />
                                </div>

                                <div>
                                    <label className={LABEL} htmlFor="profile-username">{en ? "Username" : "ユーザー名"}</label>
                                    <div className={FIELD_BOX}>
                                        <span aria-hidden="true" className="text-text-3">@</span>
                                        <input
                                            id="profile-username"
                                            type="text"
                                            value={username}
                                            // **変換中は書き換えない。** 毎打鍵で値を作り直すと
                                            // IME の変換が壊れ、かな入力のままだと**打っても
                                            // 画面に何も出ない**（実ブラウザで `compositionstart`
                                            // が1回であるべきところ4回になることを確認）。
                                            // 利用者からは「入力できない欄」に見える。
                                            // 変換中はそのまま見せ、確定した時点でふるいに掛ける
                                            // （使える文字は下の説明に書いてある）。
                                            onCompositionStart={() => { usernameComposing.current = true; }}
                                            onCompositionEnd={e => {
                                                usernameComposing.current = false;
                                                setUsername(cleanUsername(e.currentTarget.value));
                                            }}
                                            onChange={e => setUsername(
                                                usernameComposing.current ? e.target.value : cleanUsername(e.target.value))}
                                            maxLength={USERNAME_MAX}
                                            placeholder="travel_photo"
                                            className={FIELD_BARE}
                                            autoCapitalize="none"
                                            autoCorrect="off"
                                            spellCheck={false}
                                            // **使える文字と長さは、この文にしか書いていない。**
                                            // 結ばないと読み上げに届かず、打っても入らない理由が分からない
                                            aria-describedby="profile-username-rule"
                                        />
                                    </div>
                                    <p id="profile-username-rule" className={HELP}>
                                        {locale === "en"
                                            ? "Lowercase letters, numbers and _ (3-20). Shown under your name."
                                            : "英小文字、数字、_ の3〜20文字。プロフィールの名前の下に表示されます。"}
                                    </p>
                                </div>

                                <div className="lg:col-span-2">
                                    <label className={LABEL} htmlFor="profile-bio">{en ? "Bio" : "自己紹介"}</label>
                                    <textarea
                                        id="profile-bio"
                                        value={bio}
                                        onChange={e => setBio(e.target.value)}
                                        maxLength={300}
                                        rows={4}
                                        placeholder={en ? "Tell us about yourself..." : "旅と写真が好きです…"}
                                        className={`${FIELD} block resize-none py-3 leading-[22px]`}
                                    />
                                    <p className={`${HELP} text-right tabular-nums`}>{bio.length}/300</p>
                                </div>
                            </div>
                        </section>

                        <section aria-labelledby="profile-section-links">
                            <SectionHead id="profile-section-links" eyebrow={en ? "Location and links" : "場所とリンク"} title={en ? "Home and links" : "居住地とリンク"} className="mb-4" />
                            <div className={FIELDS}>
                                {/* 居住地（名前の下の「@名 居住地」に出る） */}
                                <div>
                                    <label className={LABEL} htmlFor="profile-home-location">{en ? "Where you're based" : "居住地"}</label>
                                    <input
                                        id="profile-home-location"
                                        type="text"
                                        value={homeLocation}
                                        onChange={e => setHomeLocation(e.target.value)}
                                        maxLength={HOME_LOCATION_MAX}
                                        placeholder={en ? "e.g. Tokyo" : "例: 東京"}
                                        className={FIELD}
                                        autoComplete="address-level2"
                                    />
                                </div>

                                <div>
                                    <label className={LABEL} htmlFor="profile-instagram">Instagram</label>
                                    <div className={FIELD_BOX}>
                                        <span aria-hidden="true" className="text-text-3">@</span>
                                        <input
                                            id="profile-instagram"
                                            type="text"
                                            value={instagram}
                                            // 全角の「＠」（日本語キーボード）も落とす
                                            onChange={e => setInstagram(e.target.value.replace(/^[@＠]/, ""))}
                                            // iPhone は先頭を大文字にし、自動修正で英単語に置き換える。
                                            // 黙って別人のアカウントへのリンクが保存されるので切る
                                            autoCapitalize="none"
                                            autoCorrect="off"
                                            spellCheck={false}
                                            maxLength={100}
                                            placeholder="username"
                                            className={FIELD_BARE}
                                        />
                                    </div>
                                </div>

                                <div>
                                    <label className={LABEL} htmlFor="profile-website">{en ? "Website" : "ウェブサイト"}</label>
                                    <input
                                        id="profile-website"
                                        type="url"
                                        value={website}
                                        onChange={e => setWebsite(e.target.value)}
                                        maxLength={200}
                                        placeholder="https://example.com"
                                        className={FIELD}
                                    />
                                </div>

                                <div>
                                    {/* **ここは `<label>` にしない。** 中身は虹の丸（パレット）と「なし」の集まりで、
                                        `<label>` は単一の部品にしか結べない。見出しとして結ぶ */}
                                    <p className={LABEL} id="profile-theme-color">{en ? "Profile color" : "プロフィールの色"}</p>
                                    <div role="group" aria-labelledby="profile-theme-color" className="flex flex-wrap items-center gap-3">
                                        {/* 虹の丸。押すとパレットが開き、好きな色を選べる（iOS は端末の色選び）。
                                            丸は 36、押せる枠は 44（iOS の `ThemeColorLayout` と同じ）。選んだ印は真鍮の輪
                                            （iOS と同じ・2026-11-29 判断。前は白の輪で、アプリと選択の色が割れていた） */}
                                        <label
                                            className="relative w-11 h-11 flex items-center justify-center cursor-pointer group rounded-full has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-accent"
                                            title={en ? "Choose profile color" : "プロフィールの色を選ぶ"}
                                        >
                                            <span
                                                data-testid="profile-theme-color-swatch"
                                                aria-hidden="true"
                                                className={`w-9 h-9 rounded-full ring-2 ring-offset-2 ring-offset-bg group-active:scale-90 transition ${hasThemeColor ? "ring-accent" : "ring-white/30"}`}
                                                style={{
                                                    background: hasThemeColor
                                                        ? themeColor
                                                        : "conic-gradient(#f87171, #fbbf24, #34d399, #38bdf8, #a78bfa, #f472b6, #f87171)",
                                                }}
                                            />
                                            <input
                                                type="color"
                                                value={hasThemeColor ? themeColor : THEME_PICKER_START}
                                                onChange={(e) => setThemeColor(e.target.value.toLowerCase())}
                                                className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
                                                aria-label={en ? "Choose profile color" : "プロフィールの色を選ぶ"}
                                            />
                                        </label>
                                        <button
                                            type="button"
                                            onClick={() => setThemeColor("")}
                                            aria-pressed={!hasThemeColor}
                                            className={`inline-flex items-center justify-center rounded-full ${CHIP_HIT} ${hasThemeColor ? CHIP_OFF : CHIP_ON}`}
                                            style={{ ...CHIP_SIZE, touchAction: "manipulation" }}
                                        >
                                            {en ? "None" : "なし"}
                                        </button>
                                    </div>
                                    {/* 顔の周りの輪に出ない色（暗い色と真鍮に近い色・`isHiddenFromRing`）は、選べるまま一言だけ添える
                                        （iOS の `ThemeColorField` と同じ文・2026-11-29） */}
                                    {isHiddenFromRing(themeColor) && (
                                        <p data-testid="profile-theme-color-ring-hidden" role="status" className="m-0 mt-1.5 text-xs text-text-2">
                                            {en ? RING_HIDDEN_NOTICE.en : RING_HIDDEN_NOTICE.ja}
                                        </p>
                                    )}
                                    <p className={HELP}>
                                        {en
                                            ? "Tap the circle to choose any color. It colors the ring around your photo on your profile and in user search."
                                            : "丸を押すと、好きな色を選べます。プロフィールとユーザー検索で、顔の周りの輪がこの色になります。"}
                                    </p>
                                </div>
                            </div>
                        </section>
                    </div>

                    <section aria-labelledby="profile-section-bgm" className="min-w-0 lg:col-span-2 lg:row-start-3 lg:mt-6">
                        <SectionHead id="profile-section-bgm" eyebrow={en ? "My BGM" : "マイBGM"} title={en ? "Songs on your profile" : "プロフィールで流す曲"} className="mb-4" />
                        <div className="rounded-2xl bg-surface p-4 ring-1 ring-inset ring-line lg:grid lg:grid-cols-2 lg:items-start lg:gap-12 lg:px-6 lg:py-5">
                            <div className="min-w-0">
                                <p className="m-0 text-sm text-text-2">
                                    {en ? "Search for a song to add it. They play in order on your profile. " : "曲名で検索して足します。プロフィールで順に再生されます。"}
                                    <span className="whitespace-nowrap tabular-nums">{en ? `${selectedSongs.length}/5 songs.` : `${selectedSongs.length}/5曲。`}</span>
                                </p>
                                {selectedSongs.length > 0 && (
                                    <ul className="m-0 mt-2 list-none divide-y divide-line p-0">
                                        {selectedSongs.map((song, idx) => (
                                            <li key={song.previewUrl}>
                                                <div className="flex min-h-[56px] items-center gap-2">
                                                    <span className="w-3 flex-shrink-0 text-sm text-text-3 tabular-nums">{idx + 1}</span>
                                                    {/* **保存された値をそのまま読み込まない。** ここは
                                                        `GET /user/profile` が返した行そのもので、許可リスト
                                                        以前の曲は任意のホストのまま残りうる（`SongArtwork`） */}
                                                    <Artwork src={song.artwork} />
                                                    <div className="min-w-0 flex-1">
                                                        <p className="m-0 truncate text-base font-semibold">{song.title}</p>
                                                        <p className="m-0 truncate text-xs text-text-3">{song.artist}</p>
                                                    </div>
                                                    <span className="-mr-2 flex flex-shrink-0">
                                                        <button type="button" onClick={() => moveSong(idx, -1)} aria-disabled={idx === 0 || undefined}
                                                                aria-label={en ? `Move “${song.title}” up` : `「${song.title}」を上へ`} className={ICON_BTN}>
                                                            <ChevronUpIcon aria-hidden="true" className="h-5 w-5" />
                                                        </button>
                                                        <button type="button" onClick={() => moveSong(idx, 1)} aria-disabled={idx === selectedSongs.length - 1 || undefined}
                                                                aria-label={en ? `Move “${song.title}” down` : `「${song.title}」を下へ`} className={ICON_BTN}>
                                                            <ChevronDownIcon aria-hidden="true" className="h-5 w-5" />
                                                        </button>
                                                        <button type="button" onClick={() => removeSong(song.previewUrl)}
                                                                aria-label={en ? `Remove “${song.title}”` : `「${song.title}」を外す`} className={ICON_BTN}>
                                                            <XMarkIcon aria-hidden="true" className="h-5 w-5" />
                                                        </button>
                                                    </span>
                                                </div>
                                                <SongFullLengthField
                                                    title={song.title}
                                                    artist={song.artist}
                                                    youtubeId={song.youtubeId}
                                                    youtubeStart={song.youtubeStart}
                                                    locale={locale}
                                                    onChange={(id, start) => setSongFullLength(song.previewUrl, id, start)}
                                                />
                                            </li>
                                        ))}
                                    </ul>
                                )}
                            </div>

                            <div className={`min-w-0 ${selectedSongs.length > 0 ? "border-t border-line lg:border-t-0" : ""}`}>
                                {selectedSongs.length < 5 && (
                                    <div className="pt-4 pb-1 lg:pt-0">
                                        <label className={LABEL} htmlFor="profile-song-search">{en ? "Find a song" : "曲を探す"}</label>
                                        {searchError && <div className="mb-2"><SongSearchError mark /></div>}
                                        <div className="flex gap-2">
                                            <div className={`${FIELD_BOX} min-w-0 flex-1`}>
                                                <MagnifyingGlassIcon aria-hidden="true" className="h-5 w-5 flex-shrink-0 text-text-3" />
                                                <input
                                                    id="profile-song-search"
                                                    type="text"
                                                    value={songQuery}
                                                    onChange={e => setSongQuery(e.target.value)}
                                                    onKeyDown={e => { if (e.key === "Enter" && !isImeKey(e.nativeEvent)) { e.preventDefault(); void handleSongSearch(); } }}
                                                    placeholder={en ? "Song or artist" : "曲名、アーティスト名"}
                                                    className={FIELD_BARE}
                                                />
                                            </div>
                                            <button
                                                type="button"
                                                onClick={() => { if (!searching) void handleSongSearch(); }}
                                                disabled={!songQuery.trim()}
                                                aria-disabled={searching || undefined}
                                                className={`${BTN_LINE} inline-flex min-h-[48px] flex-shrink-0 items-center justify-center gap-2 hover:bg-white/10 transition disabled:opacity-40 aria-disabled:opacity-50 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent`}
                                                style={{ touchAction: "manipulation" }}
                                            >
                                                {searching && spinner}
                                                {en ? "Search" : "検索する"}
                                            </button>
                                        </div>

                                        {songResults.length > 0 && (
                                            <ul className="m-0 mt-1 max-h-[360px] list-none divide-y divide-line overflow-y-auto p-0 no-scrollbar" aria-label={en ? "Songs found" : "見つかった曲"}>
                                                {songResults.map(song => {
                                                    const isPreviewing = previewId === song.id;
                                                    return (
                                                        <li key={song.id} className="flex min-h-[56px] items-center gap-2 py-2">
                                                            <Artwork src={song.artwork} />
                                                            <div className="min-w-0 flex-1">
                                                                <p className={`m-0 truncate text-base font-semibold ${isPreviewing ? "text-accent" : "text-white"}`}>{song.title}</p>
                                                                <p className="m-0 truncate text-xs text-text-3">{song.artist}</p>
                                                            </div>
                                                            {/* 試聴（足すのとは別。同時に1曲だけ） */}
                                                            <button
                                                                type="button"
                                                                onClick={() => togglePreview(song)}
                                                                aria-label={en
                                                                    ? (isPreviewing ? `Stop “${song.title}”` : `Preview “${song.title}”`)
                                                                    : (isPreviewing ? `「${song.title}」の試聴を止める` : `「${song.title}」を試聴する`)}
                                                                className={`${ICON_BTN} ring-1 ring-inset ring-line-strong`}
                                                            >
                                                                {isPreviewing
                                                                    ? <PauseIcon aria-hidden="true" className="h-4 w-4" />
                                                                    : <PlayIcon aria-hidden="true" className="ml-0.5 h-4 w-4" />}
                                                            </button>
                                                            <button
                                                                type="button"
                                                                onClick={() => { stopPreview(); addSong(song); }}
                                                                aria-label={en ? `Add “${song.title}”` : `「${song.title}」を追加する`}
                                                                className={`${INLINE_BTN} ${INLINE_LINE} flex-shrink-0`}
                                                                style={{ ...INLINE_BTN_STYLE, touchAction: "manipulation" }}
                                                            >
                                                                {en ? "Add" : "追加する"}
                                                            </button>
                                                        </li>
                                                    );
                                                })}
                                            </ul>
                                        )}
                                    </div>
                                )}

                                {/* リンク: 検索の曲とは独立して保存。曲があれば曲を優先し、曲を消すとこのリンクが使われる */}
                                <div className={selectedSongs.length < 5 ? "mt-2 border-t border-line" : ""}>
                                    <button
                                        type="button"
                                        onClick={() => setShowUrlMethod(v => !v)}
                                        aria-expanded={showUrlMethod}
                                        className={`flex min-h-[48px] w-full items-center justify-between gap-3 rounded-sm text-left text-sm text-text-2 hover:text-white focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent ${showUrlMethod ? "" : "-mb-3"}`}
                                        style={{ touchAction: "manipulation" }}
                                    >
                                        {en ? "Or paste a song link" : "または、曲のリンクを貼る"}
                                        <ChevronDownIcon aria-hidden="true" className={`h-4 w-4 flex-shrink-0 transition-transform ${showUrlMethod ? "rotate-180" : ""}`} />
                                    </button>

                                    {showUrlMethod && (
                                        <div>
                                            <p className="m-0 text-xs text-text-3">
                                                {en
                                                    ? "Picked songs play first. The link is kept and used when no song is set. Spotify, YouTube and Apple Music links work."
                                                    : "曲を選ぶとそちらが優先されます。リンクは保存され、曲を外すと使われます。Spotify、YouTube、Apple Music のリンクに対応しています。"}
                                            </p>
                                            <input
                                                type="url"
                                                value={songUrl}
                                                onChange={e => setSongUrl(e.target.value)}
                                                maxLength={500}
                                                placeholder="https://"
                                                aria-label={en ? "Song link" : "曲のリンク"}
                                                aria-invalid={songInvalid || undefined}
                                                className={`${FIELD} mt-3`}
                                            />
                                            {songInvalid && (
                                                <p className="m-0 mt-1.5 text-xs text-danger">
                                                    {en
                                                        ? "Unsupported link. Use Spotify, YouTube, or Apple Music."
                                                        : "このリンクには対応していません。Spotify、YouTube、Apple Music のリンクを貼ってください。"}
                                                </p>
                                            )}
                                            <div className="mt-3 grid grid-cols-2 gap-3">
                                                <div>
                                                    <label className={LABEL} htmlFor="profile-song-start">{en ? "Start (m:ss)" : "開始（分:秒）"}</label>
                                                    <input
                                                        id="profile-song-start"
                                                        type="text"
                                                        value={songStartText}
                                                        onChange={e => setSongStartText(e.target.value)}
                                                        disabled={!isYouTubePreview}
                                                        placeholder="0:30"
                                                        className={`${FIELD} tabular-nums disabled:opacity-50`}
                                                    />
                                                </div>
                                                <div>
                                                    <label className={LABEL} htmlFor="profile-song-end">{en ? "End (m:ss)" : "終了（分:秒）"}</label>
                                                    <input
                                                        id="profile-song-end"
                                                        type="text"
                                                        value={songEndText}
                                                        onChange={e => setSongEndText(e.target.value)}
                                                        disabled={!isYouTubePreview}
                                                        placeholder="1:45"
                                                        className={`${FIELD} tabular-nums disabled:opacity-50`}
                                                    />
                                                </div>
                                            </div>
                                            <p className={HELP}>
                                                {en
                                                    ? "Set a start and end to play your favorite part. This works with YouTube only."
                                                    : "開始と終了を入れると、好きな部分だけ再生できます。区間を選べるのは YouTube だけです。"}
                                                {songPreview && !isYouTubePreview && (en
                                                    ? ` ${musicServiceLabel(songPreview.service)} plays from the start.`
                                                    : `${musicServiceLabel(songPreview.service)} は頭から再生します。`)}
                                            </p>

                                            {songPreview && (
                                                <div className="mt-3 overflow-hidden rounded-lg bg-black ring-1 ring-line-strong">
                                                    <iframe
                                                        key={songPreview.embedUrl}
                                                        src={songPreview.embedUrl}
                                                        title={en ? "Preview of the song link" : "貼った曲のリンクの下見"}
                                                        className="block w-full"
                                                        style={isYouTubePreview ? { aspectRatio: "16 / 9" } : { height: songPreview.height ?? 152 }}
                                                        allow={isYouTubePreview ? "encrypted-media; picture-in-picture; web-share" : "encrypted-media; autoplay; clipboard-write"}
                                                        referrerPolicy="strict-origin-when-cross-origin"
                                                        loading="lazy"
                                                    />
                                                </div>
                                            )}
                                        </div>
                                    )}
                                </div>
                            </div>
                        </div>
                    </section>

                    {/* 設定へ。メールアドレスやパスワードはアカウントの設定で、ここ（他人に見える自分）とは別の話。
                        変えたい人がまず来るのはここなので、道は残す（2026-09-21） */}
                    <Link
                        href={ROUTES.SETTINGS}
                        prefetch={false}
                        onClick={guardLeave(ROUTES.SETTINGS)}
                        className="flex min-h-[64px] items-center gap-3 self-start rounded-2xl bg-surface px-4 py-2 text-white no-underline ring-1 ring-inset ring-line transition hover:bg-surface-2 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent lg:col-start-1 lg:row-start-2"
                        style={{ touchAction: "manipulation" }}
                    >
                        <Cog6ToothIcon aria-hidden="true" className="h-5 w-5 flex-shrink-0 text-accent" />
                        <span className="min-w-0 flex-1">
                            <span className="block text-base font-semibold">{en ? "Settings" : "設定"}</span>
                            <span className="block text-xs text-text-3">{en ? "Email, password, privacy" : "メールアドレス、パスワード、プライバシー"}</span>
                        </span>
                        <ChevronRightIcon aria-hidden="true" className="h-4 w-4 flex-shrink-0 text-text-3" />
                    </Link>
                </div>,
            )}

            <LeaveUnsavedSheet
                open={leavingTo !== null}
                locale={lang}
                kind={leavingTo === backHref ? "back" : "continue"}
                onLeave={() => { if (leavingTo) { setLeavingTo(null); router.push(leavingTo); } }}
                onStay={() => setLeavingTo(null)}
            />
        </>
    );
}
