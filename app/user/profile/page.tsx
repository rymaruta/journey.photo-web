"use client";

import React, { useState, useEffect, useRef } from "react";
import { ArrowLeftIcon, UserCircleIcon, CameraIcon, MusicalNoteIcon, MagnifyingGlassIcon, XMarkIcon, ChevronDownIcon, CheckIcon } from "@heroicons/react/24/outline";
import { PlayIcon, PauseIcon } from "@heroicons/react/24/solid";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useAuth } from "../../auth/context";
import { useLocale } from "../../i18n/context";
import { useToast } from "../../../lib/hooks/useToast";
import { usernameLengthError, USERNAME_MAX } from "../../../lib/utils/usernameRule";
import { userFetch, readApiError, sessionErrorMessage } from "../../../lib/utils/api";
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
import { SectionTitle } from "../../components/SectionHead";
import { ROUTES } from "../../../lib/routes";
import { useLoginRedirect } from "../../../lib/hooks/useLoginRedirect";
import { publicImageUrl } from "@/lib/utils/seo";
import SongSearchError from "../../components/SongSearchError";
import SongFullLengthField from "./SongFullLengthField";
import { profileCoverUrl } from "../../components/ProfileCover";
import { BTN_FILL } from "../../components/buttonStyles";
import { CHIP_OFF, CHIP_ON, CHIP_SIZE } from "../../components/chipStyles";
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

    // **打ちかけがあるときは送り返さない**（`useMemberGate` と同じ判断）。
    // ログインが切れた側はどのみち保存できないが、書いたものを消して
    // よい理由にはならない。保存できないことは下のトーストで伝える。
    // 送り方は `useLoginRedirect` に集めた
    useLoginRedirect(!loading && !isAuthenticated && !hasUnsavedWork);

    // 留めたぶん、**保存できないことを言う**（`/user/edit` と同じ形）。
    // 一度だけ出す（描画のたびに出すと読めない）
    const toldSignedOut = useRef(false);
    useEffect(() => {
        // **ログインし直したら札を下ろす。** 下ろさないと二度目が無言になる
        if (isAuthenticated) { toldSignedOut.current = false; return; }
        if (loading || !hasUnsavedWork || toldSignedOut.current) return;
        toldSignedOut.current = true;
        showToast(locale === "en"
            ? "You are signed out. This can't be saved yet — sign in again in another tab, then save."
            : "ログインが切れました。この内容は保存できません。別のタブでログインし直してから、もう一度保存してください", "error");
    }, [isAuthenticated, loading, hasUnsavedWork, locale, showToast]);

    /** `askBeforeLeaving` を、読み込みの応答から読むための写し（依存に入れると打鍵のたびに読み直す） */
    const dirtyRef = useRef(false);
    useEffect(() => { dirtyRef.current = askBeforeLeaving; }, [askBeforeLeaving]);
    /** いま欄に入っているのは誰のプロフィールか（まだ読めていなければ null） */
    const filledForRef = useRef<string | null>(null);

    useEffect(() => {
        if (!isAuthenticated) return;
        void (async () => {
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
        })();
    }, [isAuthenticated]);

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

    const handleSave = async () => {
        // 読み込めていない状態で保存すると、PUT が全置換なので既存の項目が
        // まとめて消える。保存させず、再読み込みを促す。
        if (loadFailed) {
            showToast(locale === "en"
                ? "Could not load your profile. Please reload and try again."
                : "プロフィールを読み込めていません。再読み込みしてからお試しください。", "error");
            return;
        }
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
            showToast(nameError, "error");
            return;
        }
        if (trimmedUrl && !parseMusicEmbed(trimmedUrl)) {
            showToast(locale === "en"
                ? "Song link must be Spotify, YouTube, or Apple Music."
                : "曲のリンクは Spotify / YouTube / Apple Music に対応しています。", "error");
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
                showToast(locale === "en" ? "Profile saved." : "プロフィールを保存しました。", "success");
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
                showToast(locale === "en" ? "Profile saved." : "プロフィールを保存しました。", "success");
            } else {
                // サーバーは理由を返している（「そのユーザー名は既に使われています」など）。
                // 「保存に失敗しました。」だけだと、@名が重複しているのか通信が
                // 切れたのか分からず、同じ操作を何度も繰り返すことになる。
                // 保存は1件も書かれていない（サーバー側で先に弾いている）。
                showToast(await readApiError(res,
                    locale === "en" ? "Failed to save." : "保存に失敗しました。"), "error");
            }
        } catch (e) {
            // **セッション切れを塗り潰さない。** 裸の catch だった頃は
            // 「保存に失敗しました。」だけが出るので、**再ログインすれば
            // 直ると分からず**同じ操作を繰り返すことになった。
            // 同じファイルのアバター（`handleImageChange`）は
            // 前からこう書いてある——対の乖離だった
            showToast(sessionErrorMessage(e)
                ?? (locale === "en" ? "Failed to save." : "保存に失敗しました。"), "error");
        } finally {
            setSaving(false);
        }
    };

    if (loading || fetching) {
        return (
            <main className="min-h-screen bg-bg text-white flex items-center justify-center">
                {/* **事前描画で焼かれるのはこの枝**（認証を確かめる前）。
                    JS が走る前に見えるのはここなので見出しを持たせる */}
                <h1 className="sr-only">プロフィールの編集</h1>
                <div className="w-10 h-10 border-2 border-white/20 border-t-white/60 rounded-full animate-spin" />
            </main>
        );
    }

    const currentAvatarUrl = profile?.userId && CLOUDFRONT_URL
        ? publicImageUrl(`${CLOUDFRONT_URL}/profiles/${encodeURIComponent(profile.userId)}`)
        : null;
    const currentCoverUrl = profile?.userId ? profileCoverUrl(profile.userId) : "";
    const ownId = profile?.userId || userId;
    const backHref = ownId ? ROUTES.USER_PROFILE(ownId) : ROUTES.HOME;
    const inputClass = "w-full bg-surface-2 border border-line-strong rounded-field px-4 py-3 text-sm text-white placeholder-white/30 focus:outline-none focus:border-white/30 transition-colors";
    const labelClass = "block text-xs text-white/50 mb-1.5 tracking-wide";

    const songPreview = parseMusicEmbed(songUrl, mmssToSec(songStartText), mmssToSec(songEndText));
    const songInvalid = songUrl.trim().length > 0 && !songPreview;
    const isYouTubePreview = songPreview?.service === "youtube";

    return (
        <main className="min-h-screen bg-bg text-white">
            <div className="max-w-sm mx-auto px-4 pt-12 pb-16">
                {/* 行き先は自分のプロフィール（この画面で作っているもの）。直した所をすぐ見られる */}
                <Link
                    href={backHref}
                    onClick={guardLeave(backHref)}
                    className="inline-flex items-center gap-1.5 text-xs text-white/50 hover:text-white/60 transition-colors mb-10"
                >
                    <ArrowLeftIcon className="w-3 h-3" />
                    {locale === "en" ? "Back" : "戻る"}
                </Link>

                {/* 読み込めていないことを黙って空欄で見せると、書き直して保存され
                    既存のプロフィールが消える。はっきり伝えて保存させない。 */}
                {loadFailed && (
                    <div className="mb-8 rounded-lg border border-danger/30 bg-danger/10 px-4 py-3 text-xs leading-relaxed text-danger">
                        {locale === "en"
                            ? "Could not load your profile. The fields below are empty because of this, not because your profile is empty. Reload before editing — saving now would erase it."
                            : "プロフィールを読み込めませんでした。下の欄が空なのはそのためで、登録内容が消えたわけではありません。このまま保存すると上書きされてしまうので、再読み込みしてください。"}
                    </div>
                )}

                <h1 className="text-xl font-bold mb-6">
                    {/* iOS `ProfileEditView` の題（2026-11-04） */}
                    {locale === "en" ? "Edit profile" : "プロフィールの編集"}
                </h1>

                {/* カバー写真（板 ProfileEdit の上の帯・2026-10-11 に戻した）。2026-09-22 に一度外した
                    （マイページが出さなくなったため）。マイページが `ProfileCover` で出すようになったので戻す。
                    **まだ無い人は空の地に「カバーを変える」だけ**（壊れた写真の記号は出さない） */}
                <div className="relative mb-6 rounded-xl overflow-hidden bg-surface ring-1 ring-line" style={{ height: "132px" }} data-testid="profile-cover-edit">
                    {coverPreview ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={coverPreview} alt="" className="absolute inset-0 w-full h-full object-cover" />
                    ) : currentCoverUrl && !coverError ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                            src={currentCoverUrl}
                            alt=""
                            className="absolute inset-0 w-full h-full object-cover"
                            onError={() => setCoverError(true)}
                        />
                    ) : (
                        <p className="absolute inset-0 flex items-center justify-center text-xs text-white/50">
                            {locale === "en" ? "No cover photo yet" : "カバー写真はまだありません"}
                        </p>
                    )}
                    {/* 写真の上に置くので白（ガラスの丸）。押せる高さは 44px */}
                    <button
                        type="button"
                        onClick={() => coverInputRef.current?.click()}
                        disabled={coverUploading}
                        className="absolute right-3 top-3 inline-flex items-center gap-1.5 px-3 rounded-full bg-black/55 backdrop-blur-md ring-1 ring-line text-white text-xs hover:bg-black/70 transition disabled:opacity-60"
                        style={{ minHeight: "44px", touchAction: "manipulation" }}
                    >
                        {coverUploading
                            ? <span className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" aria-hidden="true" />
                            : <CameraIcon className="w-4 h-4" aria-hidden="true" />}
                        {locale === "en" ? "Change cover" : "カバーを変える"}
                    </button>
                    <input
                        ref={coverInputRef}
                        type="file"
                        accept="image/*"
                        className="hidden"
                        aria-label={locale === "en" ? "Cover photo file" : "カバー写真のファイル"}
                        onChange={(e) => void handleImageChange(e, "cover")}
                    />
                </div>

                {/* カバーにする写真（#304・板 50 CoverPick）。自分の投稿のうち全体に公開しているものから4枚。
                    眉ラベルは黒地の上なので真鍮。並べ方はほかの画面のチップ（`chipStyles`）と同じ。
                    いいねの数は出さない（競う数にしない）。投稿が無ければ投稿へ誘う（主ボタンは写真の無い地なので真鍮の塗り） */}
                {myPhotos && (() => {
                    const thumbs = coverCandidates(myPhotos, coverSort);
                    const sortName = (k: CoverSort) => k === "likes"
                        ? (locale === "en" ? "Most liked" : "いいねの多い順")
                        : (locale === "en" ? "Recent" : "最近");
                    return (
                        <section id="cover-pick" aria-label={locale === "en" ? "Pick a cover from your posts" : "カバーにする写真"} className="mb-8 -mt-2" data-testid="cover-pick">
                            <div className="flex items-center justify-between mb-2">
                                <span className="eyebrow text-accent">
                                    {locale === "en" ? "COVER FROM YOUR POSTS" : "カバーにする写真"}
                                </span>
                                {thumbs.length > 0 && (
                                    <div role="radiogroup" aria-label={locale === "en" ? "Order" : "並べ方"} className="flex gap-1.5">
                                        {(["likes", "recent"] as const).map((k) => (
                                            <button
                                                key={k}
                                                type="button"
                                                role="radio"
                                                aria-checked={coverSort === k}
                                                onClick={() => setCoverSort(k)}
                                                className="flex items-center"
                                                style={{ minHeight: "44px", touchAction: "manipulation" }}
                                            >
                                                <span className={`inline-flex items-center rounded-full ${coverSort === k ? CHIP_ON : CHIP_OFF}`} style={CHIP_SIZE}>
                                                    {sortName(k)}
                                                </span>
                                            </button>
                                        ))}
                                    </div>
                                )}
                            </div>
                            {thumbs.length > 0 ? (
                                <>
                                    <div className="grid grid-cols-4 gap-2.5 p-1">
                                        {thumbs.map((p, i) => {
                                            const on = coverPickedId === p.id;
                                            return (
                                                <button
                                                    key={p.id}
                                                    type="button"
                                                    aria-pressed={on}
                                                    aria-label={locale === "en"
                                                        ? `Use photo ${i + 1} (${sortName(coverSort)}) as cover`
                                                        : `${sortName(coverSort)}の ${i + 1} 枚目をカバーにする`}
                                                    disabled={coverUploading}
                                                    onClick={() => void pickCoverFromPost(p)}
                                                    className={`relative aspect-square w-full overflow-hidden rounded-lg bg-surface disabled:opacity-60 ${on ? "ring-2 ring-accent ring-offset-2 ring-offset-black" : ""}`}
                                                    style={{ minHeight: "44px", touchAction: "manipulation" }}
                                                >
                                                    {/* eslint-disable-next-line @next/next/no-img-element */}
                                                    <img src={publicImageUrl(p.thumbSrc || p.src)} alt="" className="w-full h-full object-cover" loading="lazy" />
                                                    {on && (
                                                        // 写真の上なので白
                                                        <span aria-hidden="true" className="absolute right-1 top-1 w-5 h-5 rounded-full bg-white text-ink flex items-center justify-center"><CheckIcon className="w-3 h-3" strokeWidth={3} /></span>
                                                    )}
                                                </button>
                                            );
                                        })}
                                    </div>
                                    <p className="mt-2 text-xs leading-relaxed text-white/60">
                                        {locale === "en" ? "Tap a photo to use it as your cover." : "押すと、その写真がカバーになります。"}
                                    </p>
                                </>
                            ) : (
                                <div className="rounded-xl bg-surface p-3.5 flex flex-col gap-2.5">
                                    <p className="text-[13px] leading-relaxed text-white/70">
                                        {locale === "en"
                                            ? "Once you post photos, your most liked and most recent ones will show up here."
                                            : "写真を投稿すると、いいねの多いものと最近のものがここに並びます。"}
                                    </p>
                                    <Link href={ROUTES.UPLOAD} className="self-start inline-flex items-center min-h-[44px] px-4 rounded-full bg-accent-fill text-ink text-sm font-semibold">
                                        {locale === "en" ? "Post a photo" : "写真を投稿する"}
                                    </Link>
                                </div>
                            )}
                        </section>
                    );
                })()}

                {/* アバター */}
                <div className="flex flex-col items-center mb-8">
                    <button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        disabled={avatarUploading}
                        className="relative group"
                        aria-label={locale === "en" ? "Change profile photo" : "プロフィール写真を変更"}
                    >
                        <div className="w-20 h-20 rounded-full overflow-hidden bg-white/10 ring-2 ring-white/20 group-hover:ring-white/50 transition-all">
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
                                <div
                                    className={`w-full h-full rounded-full flex items-center justify-center${avatarInitial ? ` ${FACE_INITIAL_RIM}` : ""}`}
                                    style={avatarInitial ? { containerType: "size" } : undefined}
                                >
                                    {avatarInitial
                                        ? <FaceInitialMark initial={avatarInitial} />
                                        : <UserCircleIcon className="w-10 h-10 text-white/30" />}
                                </div>
                            )}
                        </div>
                        {/* **上げている間は、触れていなくても出す。** 以前は hover でしか出ず、
                            タッチ端末（hover が無い）では写真を選んでから完了まで
                            何も変わらなかった（#23） */}
                        <div className={`absolute inset-0 rounded-full flex items-center justify-center bg-black/50 transition-opacity ${avatarUploading ? "opacity-100" : "opacity-0 group-hover:opacity-100"}`}>
                            {avatarUploading
                                ? <div className="w-5 h-5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                                : <CameraIcon className="w-6 h-6 text-white" />
                            }
                        </div>
                    </button>
                    <p className="text-xs text-white/50 mt-2">
                        {locale === "en" ? "Tap to change photo" : "タップして写真を変更"}
                    </p>
                    <input
                        ref={fileInputRef}
                        type="file"
                        accept="image/*"
                        className="hidden"
                        onChange={(e) => void handleImageChange(e, "avatar")}
                    />
                </div>

                <div className="space-y-5">
                    {/* 2026-11-04: 欄の順と組を iOS の `ProfileEditView` に合わせた（基本情報: 表示名 → ユーザー名 → 自己紹介 ／
                        場所とリンク: 居住地 → Instagram → ウェブサイト ／ テーマカラー → マイBGM）。見出しは静かな節の見出し（`SectionTitle`） */}
                    <SectionTitle id="profile-section-about" className="m-0 pt-2 -mb-3">{locale === "en" ? "About you" : "基本情報"}</SectionTitle>
                    <div>
                        <label className={labelClass} htmlFor="profile-display-name">
                            {locale === "en" ? "Display name" : "表示名"}
                        </label>
                        <input
                            id="profile-display-name"
                            type="text"
                            value={displayName}
                            onChange={e => setDisplayName(e.target.value)}
                            maxLength={100}
                            placeholder={locale === "en" ? "Your name" : "名前"}
                            className={inputClass}
                        />
                    </div>

                    <div>
                        <label className={labelClass} htmlFor="profile-username">
                            {locale === "en" ? "Username" : "ユーザー名"}
                        </label>
                        <div className="flex items-center gap-1.5">
                            <span className="text-white/50 text-sm">@</span>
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
                                className={inputClass}
                                autoCapitalize="none"
                                autoCorrect="off"
                                spellCheck={false}
                                // **使える文字と長さは、この文にしか書いていない。**
                                // 結ばないと読み上げに届かず、打っても入らない理由が分からない
                                aria-describedby="profile-username-rule"
                            />
                        </div>
                        <p id="profile-username-rule" className="text-[12px] text-white/50 mt-1">
                            {locale === "en"
                                ? "Lowercase letters, numbers and _ (3-20). Shown under your name."
                                : "英小文字、数字、_ の3〜20文字。プロフィールの名前の下に表示されます。"}
                        </p>
                    </div>

                    <div>
                        <label className={labelClass} htmlFor="profile-bio">
                            {locale === "en" ? "Bio" : "自己紹介"}
                        </label>
                        <textarea
                            id="profile-bio"
                            value={bio}
                            onChange={e => setBio(e.target.value)}
                            maxLength={300}
                            rows={4}
                            placeholder={locale === "en" ? "Tell us about yourself..." : "旅と写真が好きです…"}
                            className={`${inputClass} resize-none`}
                        />
                        <div className="text-right text-xs text-white/50 mt-1">{bio.length}/300</div>
                    </div>

                    <SectionTitle id="profile-section-links" className="m-0 pt-2 -mb-3">{locale === "en" ? "Location and links" : "場所とリンク"}</SectionTitle>
                    {/* 居住地（板 ProfileEdit・名前の下の「@名 · 居住地」に出る） */}
                    <div>
                        <label className={labelClass} htmlFor="profile-home-location">
                            {locale === "en" ? "Where you're based" : "居住地"}
                        </label>
                        <input
                            id="profile-home-location"
                            type="text"
                            value={homeLocation}
                            onChange={e => setHomeLocation(e.target.value)}
                            maxLength={HOME_LOCATION_MAX}
                            placeholder={locale === "en" ? "e.g. Tokyo" : "例: 東京"}
                            className={inputClass}
                            autoComplete="address-level2"
                        />
                    </div>

                    <div>
                        <label className={labelClass} htmlFor="profile-instagram">Instagram</label>
                        <div className="flex items-center">
                            <span className="text-white/50 text-sm px-3 py-3 bg-surface-2 border border-r-0 border-line-strong rounded-l-field">@</span>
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
                                className={`${inputClass} rounded-l-none`}
                            />
                        </div>
                    </div>

                    <div>
                        <label className={labelClass} htmlFor="profile-website">
                            {locale === "en" ? "Website" : "ウェブサイト"}
                        </label>
                        <input
                            id="profile-website"
                            type="url"
                            value={website}
                            onChange={e => setWebsite(e.target.value)}
                            maxLength={200}
                            placeholder="https://example.com"
                            className={inputClass}
                        />
                    </div>

                    <div>
                        {/* **ここは `<label>` にしない。** 中身は虹の丸（パレット）と「なし」の集まりで、
                            `<label>` は単一の部品にしか結べない。見出しとして結ぶ */}
                        <p className={labelClass} id="profile-theme-color">
                            {locale === "en" ? "Profile color" : "プロフィールの色"}
                        </p>
                        <div role="group" aria-labelledby="profile-theme-color" className="flex flex-wrap items-center gap-2.5">
                            {/* 虹の丸。押すとパレットが開き、好きな色を選べる（iOS は端末の色選び）。
                                丸は 36、押せる枠は 44（iOS の `ThemeColorLayout` と同じ）。選んだ印は真鍮の輪
                                （iOS と同じ・2026-11-29 判断。前は白の輪で、アプリと選択の色が割れていた） */}
                            <label
                                className="relative w-11 h-11 -m-1 flex items-center justify-center cursor-pointer group rounded-full has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-accent"
                                title={locale === "en" ? "Choose profile color" : "プロフィールの色を選ぶ"}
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
                                    aria-label={locale === "en" ? "Choose profile color" : "プロフィールの色を選ぶ"}
                                />
                            </label>

                            {/* 色を付けない。選んでいる間は真鍮の塗りに墨の字（iOS の「なし」と同じ）。
                                札は小さいまま、押せる高さは 44 */}
                            <button
                                type="button"
                                onClick={() => setThemeColor("")}
                                aria-pressed={!hasThemeColor}
                                className="min-h-11 flex items-center group rounded-full focus:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                            >
                                <span
                                    className={`px-3 py-1.5 rounded-full text-xs group-active:scale-95 transition ${hasThemeColor ? "text-white/60 group-hover:text-white bg-surface ring-1 ring-line" : "bg-accent-fill text-ink"}`}
                                >
                                    {locale === "en" ? "None" : "なし"}
                                </span>
                            </button>
                        </div>
                        {/* 顔の周りの輪に出ない色（暗い色と真鍮に近い色・`isHiddenFromRing`）は、選べるまま一言だけ添える
                            （iOS の `ThemeColorField` と同じ文・2026-11-29） */}
                        {isHiddenFromRing(themeColor) && (
                            <p data-testid="profile-theme-color-ring-hidden" role="status" className="text-xs text-white/70 mt-1.5">
                                {locale === "en" ? RING_HIDDEN_NOTICE.en : RING_HIDDEN_NOTICE.ja}
                            </p>
                        )}
                        <p className="text-xs text-white/50 mt-1.5">
                            {locale === "en"
                                ? "Tap the rainbow circle to choose any color. It colors the ring around your photo on your profile and in user search."
                                : "虹の丸を押すと、好きな色を選べます。プロフィールとユーザー検索で、顔の周りの輪がこの色になります。"}
                        </p>
                    </div>

                    {/* テーマソング */}
                    <div className="rounded-2xl bg-surface ring-1 ring-line p-4 space-y-3">
                        <div className="flex items-center gap-1.5">
                            <MusicalNoteIcon className="w-4 h-4 text-accent" />
                            <span className="text-sm font-semibold">{locale === "en" ? "My BGM" : "マイBGM"}</span>
                        </div>

                        {/* 選択済みプレイリスト（並べ替え・削除つき） */}
                        {selectedSongs.length > 0 && (
                            <ul className="space-y-1.5">
                                {selectedSongs.map((song, idx) => (
                                    <li key={song.previewUrl} className="rounded-xl bg-surface ring-1 ring-line p-2 space-y-1">
                                        <div className="flex items-center gap-2">
                                        <span className="w-4 text-center text-xs text-white/50 tabular-nums flex-shrink-0">{idx + 1}</span>
                                        {/* **保存された値をそのまま読み込まない。** ここは
                                            `GET /user/profile` が返した行そのもので、許可リスト
                                            以前の曲は任意のホストのまま残りうる（`SongArtwork`） */}
                                        <SongArtwork src={song.artwork} className="w-9 h-9 rounded-md object-cover bg-white/10 flex-shrink-0" />
                                        <div className="min-w-0 flex-1">
                                            <p className="text-xs text-white truncate">{song.title}</p>
                                            <p className="text-[12px] text-white/50 truncate">{song.artist}</p>
                                        </div>
                                        <button type="button" onClick={() => moveSong(idx, -1)} disabled={idx === 0}
                                            aria-label={locale === "en" ? "Move up" : "上へ"}
                                            className="px-1.5 py-1 text-white/50 hover:text-white disabled:opacity-25 active:scale-90 transition text-sm">↑</button>
                                        <button type="button" onClick={() => moveSong(idx, 1)} disabled={idx === selectedSongs.length - 1}
                                            aria-label={locale === "en" ? "Move down" : "下へ"}
                                            className="px-1.5 py-1 text-white/50 hover:text-white disabled:opacity-25 active:scale-90 transition text-sm">↓</button>
                                        <button type="button" onClick={() => removeSong(song.previewUrl)}
                                            aria-label={locale === "en" ? "Remove" : "削除"}
                                            className="px-1.5 py-1 text-white/40 hover:text-danger active:scale-90 transition">
                                            <XMarkIcon className="w-4 h-4" />
                                        </button>
                                        </div>
                                        <div className="pl-6">
                                            <SongFullLengthField
                                                title={song.title}
                                                artist={song.artist}
                                                youtubeId={song.youtubeId}
                                                youtubeStart={song.youtubeStart}
                                                locale={locale}
                                                onChange={(id, start) => setSongFullLength(song.previewUrl, id, start)}
                                            />
                                        </div>
                                    </li>
                                ))}
                            </ul>
                        )}

                        {selectedSongs.length < 5 && (
                            <>
                                <p className="text-xs text-white/50 -mt-1">
                                    {locale === "en"
                                        ? `Search songs — up to 5 play in order on your profile (${selectedSongs.length}/5).`
                                        : `曲名で検索して追加。プロフィールで順に再生されます（${selectedSongs.length}/5曲）。`}
                                </p>
                                <div className="flex gap-2">
                                    <div className="relative flex-1">
                                        <MagnifyingGlassIcon className="w-4 h-4 text-white/30 absolute left-3 top-1/2 -translate-y-1/2" />
                                        <input
                                            type="text"
                                            value={songQuery}
                                            onChange={e => setSongQuery(e.target.value)}
                                            onKeyDown={e => { if (e.key === "Enter" && !isImeKey(e.nativeEvent)) { e.preventDefault(); void handleSongSearch(); } }}
                                            placeholder={locale === "en" ? "Song or artist" : "曲名、アーティスト名"}
                                            className={`${inputClass} pl-9`}
                                        />
                                    </div>
                                    <button
                                        type="button"
                                        onClick={() => void handleSongSearch()}
                                        disabled={searching || !songQuery.trim()}
                                        className="px-4 rounded-lg bg-white/10 hover:bg-white/20 active:scale-95 transition text-sm disabled:opacity-40 flex items-center justify-center min-w-[64px]"
                                    >
                                        {searching
                                            ? <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                                            : (locale === "en" ? "Search" : "検索")}
                                    </button>
                                </div>

                                {searchError && (
                                    <SongSearchError />
                                )}

                                {songResults.length > 0 && (
                                    <ul className="rounded-xl ring-1 ring-line divide-y divide-white/5 overflow-hidden max-h-72 overflow-y-auto no-scrollbar">
                                        {songResults.map(song => {
                                            const isPreviewing = previewId === song.id;
                                            return (
                                            <li key={song.id} className="flex items-center gap-1 pr-2 hover:bg-white/5 transition">
                                                {/* 試聴（選択とは別。同時に1曲だけ再生） */}
                                                <button
                                                    type="button"
                                                    onClick={() => togglePreview(song)}
                                                    aria-label={isPreviewing ? `${song.title}を停止` : `${song.title}を試聴`}
                                                    className="relative w-10 h-10 ml-2 my-2 rounded-md overflow-hidden bg-white/10 flex-shrink-0 group"
                                                >
                                                    <SongArtwork src={song.artwork} className="absolute inset-0 w-full h-full object-cover" />
                                                    {/* タッチ端末（hover が無い）では ▶ の印を常に出す。出さないと、ジャケットを
                                                        押すと試聴できることが分からなかった（#54） */}
                                                    <span className={`absolute inset-0 flex items-center justify-center bg-black/45 ${isPreviewing ? "" : "opacity-0 group-hover:opacity-100 [@media(hover:none)]:opacity-100"} transition-opacity`}>
                                                        {isPreviewing ? <PauseIcon className="w-4 h-4 text-white" /> : <PlayIcon className="w-4 h-4 text-white ml-0.5" />}
                                                    </span>
                                                </button>
                                                {/* 選択 */}
                                                <button
                                                    type="button"
                                                    onClick={() => { stopPreview(); addSong(song); }}
                                                    className="min-w-0 flex-1 flex items-center py-2.5 text-left active:opacity-70 transition"
                                                >
                                                    <div className="min-w-0 flex-1">
                                                        <p className={`text-sm truncate ${isPreviewing ? "text-accent" : "text-white"}`}>{song.title}</p>
                                                        <p className="text-xs text-white/50 truncate">{song.artist}</p>
                                                    </div>
                                                    <span className="text-[12px] text-white/50 flex-shrink-0 pl-2">{locale === "en" ? "Add" : "追加"}</span>
                                                </button>
                                            </li>
                                            );
                                        })}
                                    </ul>
                                )}

                            </>
                        )}

                        {/* リンク: 検索の曲とは独立して保存。曲があれば曲を優先し、曲を消すとこのリンクが使われる */}
                        <div className="pt-1 border-t border-white/5">
                            <button
                                type="button"
                                onClick={() => setShowUrlMethod(v => !v)}
                                className="w-full flex items-center justify-between text-xs text-white/50 hover:text-white/70 transition pt-2"
                            >
                                <span>{locale === "en" ? "Or paste a link (full song / pick a section)" : "またはリンクを貼る（全部か、区間を指定）"}</span>
                                <ChevronDownIcon className={`w-4 h-4 transition-transform ${showUrlMethod ? "rotate-180" : ""}`} />
                            </button>

                            {selectedSongs.length > 0 && (songUrl.trim() || showUrlMethod) && (
                                <p className="text-[12px] text-white/50 pt-2">
                                    {locale === "en"
                                        ? "A picked song plays first — this link is kept and used when no song is set."
                                        : "曲を選ぶとそちらが優先。リンクは保存され、曲を消すと使われます。"}
                                </p>
                            )}

                            {showUrlMethod && (
                                        <div className="space-y-3 pt-3">
                                            <div>
                                                <input
                                                    type="url"
                                                    value={songUrl}
                                                    onChange={e => setSongUrl(e.target.value)}
                                                    maxLength={500}
                                                    placeholder="https://youtu.be/..."
                                                    className={inputClass}
                                                />
                                                {songInvalid && (
                                                    <p className="text-xs text-danger mt-1.5">
                                                        {locale === "en"
                                                            ? "Unsupported link. Use Spotify, YouTube, or Apple Music."
                                                            : "未対応のリンクです。Spotify / YouTube / Apple Music を使ってください。"}
                                                    </p>
                                                )}
                                            </div>

                                            {songPreview && (
                                                <>
                                                    <div className="flex items-center gap-2">
                                                        <div className="flex-1">
                                                            <label className="block text-[12px] text-white/50 mb-1" htmlFor="profile-song-start">{locale === "en" ? "Start (m:ss)" : "開始 (m:ss)"}</label>
                                                            <input
                                                                id="profile-song-start"
                                                                type="text"
                                                                value={songStartText}
                                                                onChange={e => setSongStartText(e.target.value)}
                                                                disabled={!isYouTubePreview}
                                                                placeholder="1:12"
                                                                className={`${inputClass} py-2 disabled:opacity-40`}
                                                            />
                                                        </div>
                                                        <div className="flex-1">
                                                            <label className="block text-[12px] text-white/50 mb-1" htmlFor="profile-song-end">{locale === "en" ? "End (m:ss)" : "終了 (m:ss)"}</label>
                                                            <input
                                                                id="profile-song-end"
                                                                type="text"
                                                                value={songEndText}
                                                                onChange={e => setSongEndText(e.target.value)}
                                                                disabled={!isYouTubePreview}
                                                                placeholder="1:35"
                                                                className={`${inputClass} py-2 disabled:opacity-40`}
                                                            />
                                                        </div>
                                                    </div>
                                                    <p className="text-[12px] text-white/50">
                                                        {isYouTubePreview
                                                            ? (locale === "en" ? "Set a start/end to play your favorite part." : "開始と終了を指定すると、好きな部分だけ再生できます。")
                                                            : (locale === "en" ? `Section trim works with YouTube only (${musicServiceLabel(songPreview.service)} plays from the start).` : `区間指定は YouTube のみ対応（${musicServiceLabel(songPreview.service)} は先頭から再生）。`)}
                                                    </p>
                                                    <div className="rounded-xl overflow-hidden ring-1 ring-line bg-black">
                                                        {isYouTubePreview ? (
                                                            <div className="relative w-full" style={{ aspectRatio: "16 / 9" }}>
                                                                <iframe
                                                                    key={songPreview.embedUrl}
                                                                    src={songPreview.embedUrl}
                                                                    title="テーマソングの試聴"
                                                                    className="absolute inset-0 w-full h-full"
                                                                    allow="encrypted-media; picture-in-picture; web-share"
                                                                    referrerPolicy="strict-origin-when-cross-origin"
                                                                    loading="lazy"
                                                                />
                                                            </div>
                                                        ) : (
                                                            <iframe
                                                                key={songPreview.embedUrl}
                                                                src={songPreview.embedUrl}
                                                                title="テーマソングの試聴"
                                                                className="w-full"
                                                                style={{ height: songPreview.height ?? 152 }}
                                                                allow="encrypted-media; autoplay; clipboard-write"
                                                                loading="lazy"
                                                            />
                                                        )}
                                                    </div>
                                                </>
                                            )}
                                        </div>
                                    )}
                                </div>
                    </div>

                    <div className="pt-2">
                        <button
                            onClick={() => void handleSave()}
                            disabled={saving || avatarUploading}
                            className={`${BTN_FILL} w-full bg-accent-fill text-ink hover:brightness-110 active:scale-[0.98] transition disabled:opacity-40 disabled:cursor-not-allowed flex items-center justify-center gap-2`}
                        >
                            {saving && <div className="w-4 h-4 border-2 border-black/30 border-t-black rounded-full animate-spin" />}
                            {saving
                                ? (locale === "en" ? "Saving..." : "保存中...")
                                : (locale === "en" ? "Save" : "保存する")}
                        </button>
                    </div>

                    {/* 設定へ。
                        **2026-09-21 に、ここに在った「アカウント」（メール
                        アドレス・パスワード・全端末ログアウト）「危険な操作」
                        （退会）「ブロックした人」を `/user/settings` へ移した。**
                        この画面は「他人に見える自分」を作る場所で、それらは
                        アカウントそのものの設定＝別の話（owner のモックも
                        別の画面として描いている）。
                        **導線は残す。** パスワードを変えたい人がまず来るのは
                        ここなので、黙って消すと行き先を失う */}
                    <div className="mt-10 pt-6 border-t border-line">
                        <Link
                            href={ROUTES.SETTINGS}
                            onClick={guardLeave(ROUTES.SETTINGS)}
                            className="flex items-center justify-between rounded-xl px-3 -mx-1 text-sm text-white/90 hover:bg-white/5 transition"
                            style={{ minHeight: "44px", touchAction: "manipulation" }}
                        >
                            <span>
                                {locale === "en"
                                    ? "Settings (email, password, privacy)"
                                    : "設定（メールアドレス、パスワード、プライバシー）"}
                            </span>
                            <span aria-hidden="true" className="text-white/50">›</span>
                        </Link>
                    </div>
                </div>
            </div>

            <LeaveUnsavedSheet
                open={leavingTo !== null}
                locale={locale === "en" ? "en" : "ja"}
                kind={leavingTo === backHref ? "back" : "continue"}
                onLeave={() => { if (leavingTo) { setLeavingTo(null); router.push(leavingTo); } }}
                onStay={() => setLeavingTo(null)}
            />
        </main>
    );
}
