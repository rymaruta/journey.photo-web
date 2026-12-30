"use client";

import { usableRows } from "../../../lib/utils/apiRows";
import { seekWhenReady } from "../../../lib/utils/mediaSeek";
import { safeSongPreviewUrl } from "../../../lib/utils/mediaHosts";
import { dropCachedPhoto } from "../../../lib/utils/photoCache";
import { publicImageUrl } from "@/lib/utils/seo";
import React, { useCallback, useEffect, useRef, useState } from "react";
import { lockBodyScroll, unlockBodyScroll } from "@/lib/utils/scrollLock";
import { HeartIcon, PaperAirplaneIcon, XMarkIcon, EyeIcon, NoSymbolIcon, SpeakerWaveIcon, SpeakerXMarkIcon, TrashIcon, MusicalNoteIcon, PhotoIcon, ChatBubbleOvalLeftIcon, MapPinIcon, EllipsisHorizontalIcon, ExclamationTriangleIcon } from "@heroicons/react/24/outline";
import { PlayIcon, PauseIcon } from "@heroicons/react/24/solid";
import StoryActionSheet, { type StorySheetItem } from "./StoryActionSheet";
import ReportDialog from "../ReportDialog";
import Link from "next/link";
import { ROUTES } from "@/lib/routes";
import UserAvatar from "../UserAvatar";
import type { StoryGroup, StoryViewer as ViewerEntry } from "@/lib/stories";
import { isStoryShelved } from "@/lib/stories";
import { timeSince } from "@/lib/utils/relativeTime";
import { log } from "@/lib/utils/log";
import { hasStoryTextItem, type StoryVoteChoice, type StoryVoteState } from "@/lib/utils/storyText";
import { useMusic } from "../../music/MusicContext";
import { useFocusTrap, isBehindPriorityOverlay } from "../../../lib/hooks/useFocusTrap";
import { isImeKey } from "@/lib/utils/ime";
import { wasShortTap, type PressPoint } from "@/lib/utils/tap";
import { swipeDirection, verticalSwipeDirection } from "@/lib/utils/swipe";
import { splitStoryReplies, STORY_REACTIONS, type StoryReply } from "@/lib/stories";
import StoryTextOverlay from "./StoryTextOverlay";
import { useMediaBox } from "@/lib/hooks/useMediaBox";
import { fetchImageBytes } from "@/lib/utils/imageBytes";
import { songStartSec } from "@/lib/utils/songStart";

/** 使うときに読む（最初の JS に入れない） */
const loadApi = () => import("../../../lib/utils/api");

/** 返信の本文の上限。**サーバーの `TEXT_MAX` と対**（api-user/src/storyReplies.ts）。
 *  画面だけ緩いと、打てるのに保存で黙って切られる */
const STORY_REPLY_MAX = 200;
type KeepThumb = { fields: Record<string, string>; thumbKey?: string };

/** 「残す」ときに一緒に送る、一覧用のサムネ・代表色・ぼかし。作れなかったら空を返す（残す方は進める） */
async function buildKeepThumb(src: string): Promise<KeepThumb> {
    const [{ createThumbnail, extractDominantColor, createBlurPlaceholder }, { presignAndPut }] = await Promise.all([
        import("../../../lib/utils/image"),
        import("../../../lib/utils/uploadToS3"),
    ]);
    // **控えからは返らない。** 同一オリジンのパスに変えた＝別のキャッシュキーで、
    // しかも `<img>` が別オリジンから取った応答は tainted なので cors の
    // `fetch` には使い回されない。押すたびに1枚ぶん取り直す（CORS で必ず
    // 落ちるよりは良い、という取り引き）
    const blob = await fetchImageBytes(src);
    const file = new File([blob], "story.jpg", { type: blob.type || "image/jpeg" });
    const fields: Record<string, string> = {};
    const color = await extractDominantColor(file).catch(() => null);
    if (color) fields.dominantColor = color;
    const blur = await createBlurPlaceholder(file).catch(() => null);
    if (blur) fields.blurDataURL = blur;

    const thumb = await createThumbnail(file).catch(() => null);
    if (!thumb) return { fields };
    try {
        const put = await presignAndPut(thumb, { startFailed: "thumbnail presign failed", putFailed: "thumbnail PUT failed" });
        fields.thumbUrl = put.publicUrl;
        // **キーを控える。** `/keep` が通らなかったら、呼ぶ側が捨てる（S3 の孤児にしない）
        return { fields, thumbKey: put.key };
    } catch {
        // **上げ切れなかったら URL を送らない**——一覧が存在しないファイルを指して、割れた画像が並ぶ
        return { fields };
    }
}

const STORY_DEFAULT_DURATION_SEC = 5; // 画像の表示時間（投稿時に未指定だったとき）
const STORY_MIN_DURATION_SEC = 3;
const STORY_MAX_DURATION_SEC = 15;

/** 投稿者が指定した表示秒数をミリ秒に。未指定・範囲外は既定値に丸める。 */
export function storyDurationMs(durationSec: unknown): number {
    const n = typeof durationSec === "number" ? durationSec : Number(durationSec);
    if (!Number.isFinite(n)) return STORY_DEFAULT_DURATION_SEC * 1000;
    return Math.min(STORY_MAX_DURATION_SEC, Math.max(STORY_MIN_DURATION_SEC, Math.round(n))) * 1000;
}

/** 写真の上に出す失敗の1行（読める濃さの地つき） */
function AlertPill({ text }: { text: string }) {
    return (
        <span className="inline-flex items-start gap-1 rounded-xl bg-black/55 px-3 py-1">
            <ExclamationTriangleIcon className="w-3.5 h-3.5 flex-shrink-0 mt-px" aria-hidden="true" />{text}
        </span>
    );
}

type Props = {
    groups: StoryGroup[];
    initialGroupIndex: number;
    /** 最初に出す1枚（その束の中の添字）。省略時は先頭。アーカイブのグリッドで押した1枚から始めるため */
    initialItemIndex?: number;
    locale: "ja" | "en";
    ownUserId?: string | null;
    isAuthenticated: boolean;
    onSeen: (storyId: string) => void;
    /**
     * 自分のストーリーを削除。成功時 true を返すと閉じる。
     * `withPhotoId` があれば「写真も一緒に消す」（2026-11-11・写真の口 `DELETE /photos/{id}?withStory=1`）
     */
    onDelete?: (storyId: string, withPhotoId?: string) => Promise<boolean>;
    /**
     * 返信一覧からブロックした。**親はストーリーの一覧を取り直すこと**——伝えないと、ブロックした相手のリングが
     * バーに残り、開いて再生できる（`StoriesBar` はこの画面の下に居続けるので、再マウントでは直らない）
     */
    onBlocked?: (userId: string) => void;
    onClose: () => void;
};

export default function StoryViewer({ groups, initialGroupIndex, initialItemIndex = 0, locale, ownUserId, isAuthenticated, onSeen, onDelete, onBlocked, onClose }: Props) {
    const [g, setG] = useState(initialGroupIndex);
    const [i, setI] = useState(initialItemIndex);
    // 動画の進捗は **DOM に直接書く**（下の rAF ループ）。state 経由だと線が「進んでは止まり」を繰り返し、
    // 更新のたびにビューア全体が再描画される
    const progressBarRef = useRef<HTMLDivElement | null>(null);
    const [muted, setMuted] = useState(true);
    const mutedRef = useRef(muted);
    mutedRef.current = muted;

    // ストーリーBGM: 表示中のストーリーに曲が付いていれば再生する。
    // ブラウザの自動再生ポリシーに合わせて既定はミュート（チップかスピーカーで解除）。
    const audioRef = useRef<HTMLAudioElement | null>(null);

    // グローバル音楽（マイBGM等）とは同時に鳴らさない
    const { stop: stopGlobalMusic } = useMusic();
    useEffect(() => { stopGlobalMusic(); }, [stopGlobalMusic]);
    const [viewers, setViewers] = useState<ViewerEntry[] | null>(null);
    // 取得の失敗を「閲覧者0人」と混ぜない（SW-b8）
    const [viewersError, setViewersError] = useState(false);
    /**
     * 反応の一覧（モック09）。**シートは1枚で、タブで切り替える**（null は閉じている）。
     * **「リアクション」と「返信」は分ける**（iOS と同じ・#780）。サーバーは1つの文書で返すので画面で分ける（`splitStoryReplies`）。
     * ⚠️ 種類ごとの数（`reactionCount`）が無い応答のときだけ「リアクションと返信」を1つに出す（`repliesSplit`）
     */
    const [insights, setInsights] = useState<null | "viewers" | "reactions" | "replies">(null);
    const viewersOpen = insights !== null;
    const [confirmDelete, setConfirmDelete] = useState(false);
    const [deleting, setDeleting] = useState(false);
    /**
     * 「…」の操作シート（モック09 ⑦⑧）。一時停止、音、文字の出し入れ、
     * 〇〇 をブロック、通報するを、右上の1つの入口にまとめる
     */
    const [menuOpen, setMenuOpen] = useState(false);
    const [reportOpen, setReportOpen] = useState(false);
    /** 写真の上の文字を伏せる（モック⑦）。ストーリーを送っても保ったままにする。端末には覚えさせない */
    const [textsHidden, setTextsHidden] = useState(false);
    const menuBtnRef = useRef<HTMLButtonElement | null>(null);
    // 返信（見た人 → 投稿者）。**ストーリーごとに必ずリセットする**
    // ——打ちかけのまま次へ送られると、**書いた相手と違う人に届く**
    const [replyText, setReplyText] = useState("");
    const [replySending, setReplySending] = useState(false);
    const [replySent, setReplySent] = useState(false);
    const [replyError, setReplyError] = useState<string | null>(null);
    /**
     * 送れなかった中身。「もう一度送る」で同じものを送り直す（iOS と同じ形）。
     * 打った文は欄に残してある（消すのは送れたときだけ）
     */
    const [replyRetry, setReplyRetry] = useState<{ text?: string; emoji?: string } | null>(null);
    /** ブロックが効かなかった理由（`replyError` と同じ形でその場に出す） */
    const [blockError, setBlockError] = useState<string | null>(null);
    /** 入力中は進めない（打っている間に次のストーリーへ送られない） */
    const [replyFocused, setReplyFocused] = useState(false);
    /** 絵文字の列を出しているか（モック⑥）。**フォーカスが外れても畳まない**——触れた瞬間に消えて押せなくなる */
    const [replyOpen, setReplyOpen] = useState(false);
    // 届いたリアクション・返信（投稿者だけ）
    const [replies, setReplies] = useState<StoryReply[] | null>(null);
    const [repliesError, setRepliesError] = useState(false);
    const repliesOpen = insights === "reactions" || insights === "replies";
    // 写真として残す（このサイトにしかない向き。消えるもの → 検索に出るもの）
    const [keeping, setKeeping] = useState(false);
    const [keptPhotoId, setKeptPhotoId] = useState<string | null>(null);
    const [keepError, setKeepError] = useState<string | null>(null);
    /**
     * 投票スタンプの票の状態（ストーリーID → 状態）。**初期値は一覧が運ぶ**
     * （`item.vote`）。ここに在るのは、この画面で入れたぶん
     */
    const [votes, setVotes] = useState<Record<string, StoryVoteState>>({});
    const [voting, setVoting] = useState(false);
    const [voteError, setVoteError] = useState<string | null>(null);
    /** 返信の一覧から「この人からの返信を受け取らない」を押した相手 */
    const [blocking, setBlocking] = useState<string | null>(null);
    const [blockedIds, setBlockedIds] = useState<Set<string>>(new Set());
    const videoRef = useRef<HTMLVideoElement | null>(null);
    const reportedRef = useRef<Set<string>>(new Set());

    const group = groups[g];
    const item = group?.items[i];
    const itemHasSongRef = useRef(false);
    itemHasSongRef.current = !!item?.song;
    const isVideo = item?.mediaType === "video";
    const isOwnStory = !!ownUserId && group?.userId === ownUserId;
    /** リアクションと返信を分けて出せるか。1件も届いていなければ数は要らない（`insights` の doc） */
    const repliesSplit = typeof item?.reactionCount === "number" || !((item?.replyCount ?? 0) > 0);
    const split = splitStoryReplies(replies ?? []);
    /** 開いているタブの中身 */
    const replyRows = !repliesSplit ? replies ?? [] : insights === "replies" ? split.texts : split.reactions;
    const panelWords = repliesOpen ? replyPanelWords(locale, !repliesSplit ? "both" : insights === "replies" ? "replies" : "reactions") : null;
    // 非同期の中から「今どれを表示しているか」を見るための控え。
    // state を閉じ込めると送信を始めた時点の値になる
    const itemIdRef = useRef<string | undefined>(item?.id);
    itemIdRef.current = item?.id;
    /**
     * 返信の帯を出すか（キャプションの位置もこれで決まる）。
     * 投稿者が「返信を許可」を切っていたら出さない（`allowReplies`。無い＝受ける）。**画面側だけの防御にしない**——断るのはサーバー
     */
    const showReplyBar = !isOwnStory && isAuthenticated && item?.allowReplies !== false;
    /**
     * 左右のタップ領域の下端。返信の帯か、自分のストーリーの段が出るときだけ空ける
     * （いつも空けると、画面の下 88px が何も受けない帯になる）
     */
    const zoneBottom = showReplyBar || isOwnStory ? 88 : 0;

    // 表示したストーリーを既読にする（端末側）
    useEffect(() => {
        if (item) onSeen(item.id);
    }, [item, onSeen]);

    // 票の失敗の文言は、そのストーリーを離れたら消す
    useEffect(() => { setVoteError(null); }, [item?.id]);

    /** いま表示しているストーリーの票の状態（この画面で入れたぶんが優先） */
    const voteState = item ? (votes[item.id] ?? item.vote) : undefined;

    /** 2択に票を入れる。サーバーが断る条件（ブロック・追っていない相手・投票済み）は画面で繰り返さない */
    const handleVote = useCallback(async (_index: number, choice: StoryVoteChoice) => {
        // **アーカイブ（`archivedAt` あり＝ハイライトから開いた）には入れない。**
        // サーバーは期限切れに 404 を返すので、口を出すと押しても効かない的になる
        if (!item || isOwnStory || !isAuthenticated || voting || item.archivedAt) return;
        const target = item.id;
        setVoting(true);
        setVoteError(null);
        const fallback = locale === "en" ? "Could not send your vote" : "投票を送れませんでした";
        try {
            const { userFetch, readApiError } = await loadApi();
            const res = await userFetch(`/stories/${encodeURIComponent(target)}/vote`, {
                method: "POST",
                body: JSON.stringify({ choice }),
            });
            if (!res.ok) {
                const msg = await readApiError(res, fallback);
                if (itemIdRef.current === target) setVoteError(msg);
                return;
            }
            const data = await res.json() as StoryVoteState;
            // 応答の形をそのまま持つ（`myVote` が付けば押せなくなる）
            setVotes((prev) => ({
                ...prev,
                [target]: {
                    ...(data.myVote ? { myVote: data.myVote } : {}),
                    ...(data.counts ? { counts: data.counts } : {}),
                },
            }));
        } catch (e) {
            log.warn("story vote error:", e);
            if (itemIdRef.current === target) setVoteError(fallback);
        } finally {
            setVoting(false);
        }
    }, [item, isOwnStory, isAuthenticated, voting, locale]);

    // 閲覧をサーバーに記録（ログイン済み・他人のストーリーのみ・セッション内1回）。
    // **アーカイブ（`archivedAt` あり＝ハイライトから開いた）では送らない。**
    // 期限の切れたストーリーはサーバーが 404 で記録を断るので、1枚ごとに
    // 断られるだけの往復が増える（閲覧者の取得を省くのと同じ理由）
    useEffect(() => {
        if (!item || !isAuthenticated || isOwnStory || item.archivedAt) return;
        if (reportedRef.current.has(item.id)) return;
        reportedRef.current.add(item.id);
        void (async () => {
            try {
                const { userFetch } = await loadApi();
                await userFetch(`/stories/${encodeURIComponent(item.id)}/view`, {
                    method: "POST",
                    body: JSON.stringify({}),
                });
            } catch (e) {
                log.warn("story view report error:", e);
            }
        })();
    }, [item, isAuthenticated, isOwnStory]);

    // 自分のストーリー表示中は閲覧者リストを取得
    /**
     * 開き直したときに引き直すための世代。**前回が失敗していたときだけ**進める
     * （毎回引き直すと、成功した回まで往復が増える）
     */
    const [viewersRetry, setViewersRetry] = useState(0);

    // **リセットは取得と分ける。** 一緒にしていたので `viewersOpen` を
    // deps に入れられなかった（入れると開いた瞬間に `setInsights(null)`
    // が走って開けない）。分けたので、取得の側に開閉を効かせられる
    useEffect(() => {
        setViewers(null);
        setViewersError(false);   // 前のストーリーの失敗を持ち越さない
        setInsights(null);
    }, [item?.id]);

    useEffect(() => {
        if (viewersOpen && viewersError) setViewersRetry((n) => n + 1);
    }, [viewersOpen, viewersError]);

    useEffect(() => {
        // **アーカイブ（`archivedAt` あり）では引かない。** サーバーは期限切れに
        // 必ず 0 人を返す（他人の名前は期限とともに消える側）ので、往復が
        // 1枚ごとに1本増えるだけ（同時実行はアカウント全体で10）
        if (!item || !isOwnStory || item.archivedAt) return;
        // 中断ガード。前のストーリーの応答が後から届いて、**別のストーリーの閲覧者の名前**を出さない
        let aborted = false;
        void (async () => {
            try {
                const { userFetch } = await loadApi();
                const res = await userFetch(`/stories/${encodeURIComponent(item.id)}/viewers`);
                if (aborted) return;
                if (res.ok) {
                    const data = await res.json() as { viewers?: ViewerEntry[] };
                    if (aborted) return;
                    const rows = usableRows<ViewerEntry>(data.viewers, "GET /stories/{id}/viewers");
                    if (!rows) {
                        // **配列でない応答を「まだ見た人はいません」にしない**（SW-b8）。`viewers` は null のまま、
                        // 「取得中」との区別は `viewersError` が持つ
                        setViewersError(true);
                        return;
                    }
                    setViewers(rows);
                    setViewersError(false);
                } else {
                    // 失敗を「まだ見た人はいません」と混ぜない（SW-b8）
                    setViewersError(true);
                }
            } catch (e) {
                if (!aborted) {
                    log.warn("story viewers fetch error:", e);
                    setViewersError(true);
                }
            }
        })();
        return () => { aborted = true; };
    }, [item, isOwnStory, viewersRetry]);

    // 再生し直し用のカウンタ。進捗アニメーション/動画/BGM を最初から流し直す
    const [replay, setReplay] = useState(0);
    // 写真が取れなかったストーリー（削除・期限切れの掃除の直後など）。理由を出し、表示時間が過ぎたら次へ進む
    // （画像の進捗は画像と無関係な CSS アニメーションなので必ず進む。飛ばすと、1枚しか無い人のリングが無反応に見える）。
    // **動画は `onError={goNext}` を外さない**——読み込めないと進捗も `onEnded` も来ず、永久に固まる
    const [mediaError, setMediaError] = useState(false);
    // BGM の頭出し判定用（「再生し直しで値が変わったか」を見る）
    const lastReplayRef = useRef(0);
    const lastAudioItemRef = useRef<string | null>(null);
    /** いまの一時停止が「自動再生を断られた」せいか（送ったら解く） */
    const pausedByAutoplayRef = useRef(false);
    /** 止まっているか（タップの処理から読む。`frozen` はこの下で決まる） */
    const frozenRef = useRef(false);

    /**
     * 音の入り切り。**要素の muted はタップの中で直接書く**——effect に任せるとタップの処理の外になり、
     * iOS は操作の外で消音を外した再生中のメディアを止める
     */
    const toggleMuted = useCallback(() => {
        const next = !mutedRef.current;
        const a = audioRef.current;
        if (a) {
            a.muted = next;
            // 音を出すなら、止まっている BGM もこのタップの中で鳴らす
            // （消音の自動再生まで断られた低電力モードでは、effect からは鳴らせない）
            if (!next && itemHasSongRef.current && a.paused && !frozenRef.current) {
                void a.play().catch(() => { /* 鳴らせなければ何もしない */ });
            }
        }
        const v = videoRef.current;
        if (v && !itemHasSongRef.current) v.muted = next;
        setMuted(next);
    }, []);
    // 「今のストーリーが始まってからの経過」。左タップの挙動を切り替えるのに使う
    const startedAtRef = useRef(Date.now());
    useEffect(() => { startedAtRef.current = Date.now(); }, [item, replay]);
    // **入るたびに下ろす**（下ろさないと、1枚失敗しただけで以降が全部「読み込めません」になる）。
    // `replay` も見るのは、左タップで同じ1枚を読み直せるように
    useEffect(() => { setMediaError(false); }, [item?.id, replay]);

    /** 進捗バーを 0 に戻す（DOM 直書きなので state のリセットは無い） */
    const resetProgressBar = useCallback(() => {
        const bar = progressBarRef.current;
        if (bar) bar.style.transform = "translateX(-100%)";
    }, []);

    // 動画の進捗を毎フレーム書く。React の state を経由しない
    useEffect(() => {
        if (!isVideo) return;
        let raf = 0;
        const tick = () => {
            const v = videoRef.current;
            const bar = progressBarRef.current;
            if (v && bar && Number.isFinite(v.duration) && v.duration > 0) {
                const ratio = Math.min(1, Math.max(0, v.currentTime / v.duration));
                // `translateX`。`scaleX` だと先端の角丸が潰れる（globals.css）
                bar.style.transform = `translateX(${(ratio - 1) * 100}%)`;
            }
            raf = requestAnimationFrame(tick);
        };
        raf = requestAnimationFrame(tick);
        return () => cancelAnimationFrame(raf);
    }, [isVideo, item?.id, replay]);

    const goNext = useCallback(() => {
        resetProgressBar();
        setReplay(0);
        if (group && i < group.items.length - 1) {
            setI(i + 1);
        } else if (g < groups.length - 1) {
            setG(g + 1);
            setI(0);
        } else {
            onClose();
        }
    }, [group, groups.length, g, i, onClose, resetProgressBar]);

    // 今のストーリーを最初から再生し直す
    const restart = useCallback(() => {
        resetProgressBar();
        setReplay((n) => n + 1);
        const v = videoRef.current;
        if (v) { try { v.currentTime = 0; } catch { /* ignore */ } }
    }, [resetProgressBar]);

    // インスタと同じ: 左タップは「今のストーリーを最初から」。
    // 始まった直後（0.8秒以内）にもう一度押したときだけ1つ前へ戻る。
    const goPrev = useCallback(() => {
        if (Date.now() - startedAtRef.current > 800) {
            restart();
            return;
        }
        resetProgressBar();
        setReplay(0);
        if (i > 0) {
            setI(i - 1);
        } else if (g > 0) {
            const prevGroup = groups[g - 1];
            setG(g - 1);
            setI(Math.max(0, prevGroup.items.length - 1));
        } else {
            restart();
        }
    }, [groups, g, i, restart, resetProgressBar]);

    // 「タップ」か「長押し・スワイプ」かの判定。
    // click は指を離せば必ず発火するため、これが無いと長押しで一時停止したあと
    // 離した瞬間に前後へ移動してしまう。
    // しきい値は `lib/utils/tap.ts` に1つ（下書きの文字の置き方が同じ判断をする）
    const pressRef = useRef<PressPoint | null>(null);

    /** 長押しで止めたのか、ボタン（またはスペース）で止めたのか。
     *  指を離したときに**ボタンで止めたぶんまで再開しない**ように分ける */
    const pressPausedRef = useRef(false);

    /**
     * 直前の操作を「払った」として処理したか。**`pressRef` を捨てるだけでは止まらない**——`wasShortTap` は
     * 押し始めの点が無いとき true を返すので、払ったあとに必ず来る `click` が素通りする
     */
    const swipedRef = useRef(false);

    const onZonePointerDown = useCallback((e: React.PointerEvent) => {
        pressRef.current = { t: Date.now(), x: e.clientX, y: e.clientY };
        swipedRef.current = false;
        setPaused((prev) => { pressPausedRef.current = !prev; return true; });
    }, []);

    /** 長押しで止めたときだけ再開する */
    const resumeIfHeld = useCallback(() => {
        if (!pressPausedRef.current) return;
        pressPausedRef.current = false;
        setPaused(false);
    }, []);

    /**
     * 指を離した。**払った向きで振り分ける**（モック⑤）: 左右で前後のストーリー、下で閉じる、上で操作シート。
     * 払ったと決めたら `pressRef` を捨てる
     */
    const onZonePointerUp = useCallback((e: React.PointerEvent) => {
        resumeIfHeld();
        const p = pressRef.current;
        if (!p) return;
        const dx = e.clientX - p.x;
        const dy = e.clientY - p.y;
        const swiped = () => { swipedRef.current = true; pressRef.current = null; };
        const vertical = verticalSwipeDirection(dx, dy);
        if (vertical === 1) { swiped(); onClose(); return; }
        if (vertical === -1) { swiped(); setMenuOpen(true); return; }
        const horizontal = swipeDirection(dx, dy);
        if (horizontal === 1) { swiped(); goNext(); return; }
        if (horizontal === -1) { swiped(); goPrev(); }
    }, [onClose, goNext, goPrev, resumeIfHeld]);

    /**
     * ブラウザが指の動きを取った（`pointercancel`）。長押しで止めていたなら
     * 再開し、押し始めを捨てる（この後の `pointerleave` で払いと読ませない）。
     */
    const onZonePointerCancel = useCallback(() => {
        resumeIfHeld();
        pressRef.current = null;
    }, [resumeIfHeld]);

    /** 直前の操作が短いタップだったか（長押し・指の移動があれば false） */
    const wasTap = useCallback((e: React.MouseEvent): boolean => {
        const p = pressRef.current;
        pressRef.current = null;
        // 払いとして処理済みなら、この `click` は無かったことにする
        if (swipedRef.current) return false;
        return wasShortTap(p, e.clientX, e.clientY);
    }, []);

    // ダイアログ表示中は自動送りを止める
    /**
     * **「動きを減らす」設定なら、最初から止めて出す。** **`animation: none` にはしない**——画像の送りは
     * この CSS アニメーションの `onAnimationEnd` が駆動しているので、二度と進まなくなる
     */
    const [paused, setPaused] = useState(() =>
        typeof window !== "undefined" && typeof window.matchMedia === "function"
        && window.matchMedia("(prefers-reduced-motion: reduce)").matches);
    // **入力中・送信中・シートを開いている間は進めない**——次へ送られると、書いた相手と違う人に届く・
    // 「送りました」が次の人の画面に出る
    /**
     * 🔴 **絵が出るまで、時間を進めない**（owner「3秒目くらいまで真っ黒」）。ストーリーは原寸1枚だけで、
     * 落とし終わるまで出せる絵が無い。読み込みが済むまで凍らせる。
     * `mediaError` のときは**待たない**——出る絵が無いので固まる
     */
    /**
     * 🔴 **「まだ」へ戻すのに effect を使わない。** ref のコールバックは effect より先に走るので、控えにある画像を
     * 「読み終わっている」と拾った直後に戻してしまい、永久に止まる。「どれが読み終わったか」を持てば戻す必要が無い
     */
    const [readyKey, setReadyKey] = useState<string | null>(null);
    const mediaKey = `${item?.id ?? ""}-${replay}`;
    const mediaReady = readyKey === mediaKey;
    const setMediaReady = useCallback((on: boolean) => { setReadyKey(on ? mediaKey : null); }, [mediaKey]);

    /**
     * 🔴 **`onLoad` だけでは足りない。** 控えにある画像は、React がハンドラを付ける前に読み終わっていて `onLoad` が
     * 飛ばないことがある。ref が付いた時点の `complete` を見る。`naturalWidth === 0` は「読み終わったが絵が無い」＝失敗
     */
    // 文字を**絵の上**の同じ場所に載せるために、絵が実際に描かれている
    // 矩形を測る（`object-contain` なので端末の縦横比で余白が変わる）
    const mediaAreaRef = useRef<HTMLDivElement | null>(null);
    const { attach: attachMediaBox, box: mediaBox, measure: measureMediaBox } = useMediaBox(mediaAreaRef);

    const attachMedia = useCallback((img: HTMLImageElement | null) => {
        attachMediaBox(img);
        if (!img?.complete) return;
        if (img.naturalWidth === 0) setMediaError(true);
        else setMediaReady(true);
    }, [setMediaReady, attachMediaBox]);

    /** 動画も同じ（`readyState >= HAVE_CURRENT_DATA` なら最初の絵は出せる） */
    const attachVideo = useCallback((v: HTMLVideoElement | null) => {
        videoRef.current = v;
        attachMediaBox(v);
        if (v && v.readyState >= 2) setMediaReady(true);
    }, [setMediaReady, attachMediaBox]);

    const frozen = paused || viewersOpen || confirmDelete || repliesOpen || replyFocused || replySending || keeping
        || voting
        // 操作シート・報告の間も進めない（開いたときと押したときで対象がずれる）
        || menuOpen || reportOpen
        || (!mediaReady && !mediaError);
    frozenRef.current = frozen;
    // 自分で再開したら「自動再生を断られた」印は消す（そのあと自分で止めた
    // 一時停止を、送ったときに解いてしまわないように）
    useEffect(() => {
        if (!paused) pausedByAutoplayRef.current = false;
    }, [paused]);

    // 画像の進捗は CSS アニメーション（60fps・再描画なし）が駆動し、
    // 完了は onAnimationEnd で検知する。動画は下の onTimeUpdate で進捗を更新。

    // 一時停止/再開を動画にも反映
    useEffect(() => {
        const v = videoRef.current;
        if (!v) return;
        if (frozen) v.pause();
        else void v.play()?.catch?.((err: unknown) => {
            // **iOS が音ありの自動再生を断ったら、消音で鳴らし直す**（握りつぶすと最初のコマで止まり、先へ進まない）。
            // スピーカーの表示も消音に揃う。消音でも断られたら（低電力モード）一時停止にして「再生」ボタンを出す
            const notAllowed = (e: unknown) => (e as { name?: string } | null)?.name === "NotAllowedError";
            if (!notAllowed(err)) return;
            // 一時停止は「断られた」ときだけ。鳴らし直しの途中でシートを開いた・
            // 送った（`AbortError`）ときまで止めると、閉じても送っても止まったまま残る
            const blocked = () => { pausedByAutoplayRef.current = true; setPaused(true); };
            if (!v.muted) {
                v.muted = true;
                setMuted(true);
                void v.play().catch((e2: unknown) => { if (notAllowed(e2)) blocked(); });
            } else {
                blocked();
            }
        });
    }, [frozen, item]);

    // 自動再生を断られて止めたのは、そのストーリーだけの事情。次へ送ったら解く
    // （残すと、その先の画像まで止まったまま進まない）
    useEffect(() => {
        if (!pausedByAutoplayRef.current) return;
        pausedByAutoplayRef.current = false;
        setPaused(false);
    }, [item?.id]);

    // ストーリーBGM: 曲つきストーリーの表示中だけ再生（frozenで一時停止）。
    // 投稿者が「好きな部分」を指定していればそこから流す。
    useEffect(() => {
        const a = audioRef.current;
        if (!a) return;
        if (!item?.song || frozen) {
            a.pause();
            return;
        }
        const start = songStartSec(item.song.startSec);
        // 頭出しするのは「別のストーリーに移った」「最初から再生し直した」ときだけ。
        // 一時停止からの復帰では続きから鳴らす。
        // ここを a.paused で判定すると、再生中に呼ばれる再生し直しでは頭出しされず、
        // 映像だけ戻って音楽が続くことになる（startSec が 0 のときは条件自体が常に偽）。
        const replayChanged = lastReplayRef.current !== replay;
        lastReplayRef.current = replay;
        // <audio> はストーリーをまたいで使い回す（下の JSX の注）ので、
        // 別のストーリーに移ったら必ず頭出しする（同じ曲だと src が変わらず、
        // 前のストーリーの続きから鳴ってしまう）
        const itemChanged = lastAudioItemRef.current !== item.id;
        lastAudioItemRef.current = item.id;
        if (replayChanged || itemChanged || a.currentTime < start) {
            // 曲の情報を読む前は、iOS が頭出しを捨てることがある
            seekWhenReady(a, start);
        }
        void a.play().catch((err: unknown) => {
            // 音ありを断られたら消音で鳴らし直し、スピーカーの表示も揃える
            if ((err as { name?: string } | null)?.name !== "NotAllowedError" || a.muted) return;
            a.muted = true;
            setMuted(true);
            void a.play().catch(() => { /* 消音でも断られた: 一時停止の扱いは動画側に任せる */ });
        });
    }, [frozen, item, replay]);

    // muted は React の属性反映が不安定なため直接同期する
    useEffect(() => {
        if (audioRef.current) audioRef.current.muted = muted;
    }, [muted, item]);

    // **ストーリーが変わったら返信の状態を捨てる。**
    // 打ちかけを持ち越すと、書いた相手と違う人に届く（送り先は `item.id`）。
    // 「送りました」の表示も持ち越さない——次のストーリーに、前の人へ
    // 送ったはずの手応えが出る。
    useEffect(() => {
        setReplyText("");
        setReplySent(false);
        setReplyError(null);
        setReplyRetry(null);
        setReplySending(false);
        setReplyFocused(false);
        setReplyOpen(false);
        setReplies(null);
        setRepliesError(false);
        setKeeping(false);
        setKeptPhotoId(null);
        setKeepError(null);
        setBlocking(null);
        setBlockedIds(new Set());
        // **写したのは setter と描画だけで、リセットが漏れていた。**
        // 落とさないと、s1 でブロックに失敗した赤い1行が s2 の返信一覧に
        // 出る——このすぐ上のコメントが「前の人へ送ったはずの手応えを
        // 持ち越さない」と戒めている当の形
        setBlockError(null);
    }, [item?.id]);

    /** 返信を送る（本文または絵文字1つ） */
    const sendReply = useCallback(async (payload: { text?: string; emoji?: string }) => {
        if (!item || replySending) return;
        setReplySending(true);
        setReplyError(null);
        setReplyRetry(null);
        // **送り先を先に控える。** 送っている間に手で次へ送られても、「送りました」を別の人の画面に出さない
        const target = item.id;
        const stillHere = () => itemIdRef.current === target;
        try {
            const { userFetch, readApiError } = await loadApi();
            const res = await userFetch(`/stories/${encodeURIComponent(target)}/replies`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(payload),
            });
            if (!res.ok) {
                const msg = await readApiError(res, replyFailedMessage(locale));
                if (stillHere()) { setReplyError(msg); setReplyRetry(payload); }
                return;
            }
            if (!stillHere()) return;
            setReplyText("");
            setReplySent(true);
            // 送り終えたら絵文字の列は畳む（帯はモック⑥ の1段に戻る）
            setReplyOpen(false);
        } catch (e) {
            const { sessionErrorMessage } = await loadApi();
            if (stillHere()) { setReplyError(sessionErrorMessage(e) ?? replyFailedMessage(locale)); setReplyRetry(payload); }
        } finally {
            setReplySending(false);
        }
    }, [item, replySending, locale]);

    // 届いたリアクション・返信は**開いたときに取りに行く**（バッジの数は
    // ストーリーの行が持っているので、開かない限り読みに行かない）。
    // この1本が絵文字の反応と文字の返信の**両方**を返す（口も1つ）。
    // 中断ガードは閲覧者リストと同じ理由——ストーリーは次々に切り替わる
    useEffect(() => {
        if (!repliesOpen || !item || !isOwnStory) return;
        let aborted = false;
        void (async () => {
            try {
                const { userFetch } = await loadApi();
                const res = await userFetch(`/stories/${encodeURIComponent(item.id)}/replies`);
                if (aborted) return;
                if (!res.ok) { setRepliesError(true); return; }
                const data = await res.json() as { items?: StoryReply[] };
                if (aborted) return;
                const rows = usableRows<StoryReply>(data.items, "GET /stories/{id}/replies");
                // **配列でない応答を「まだリアクションも返信もありません」にしない**
                // （閲覧者リストと同じ SW-b8）
                if (!rows) { setRepliesError(true); return; }
                setReplies(rows);
                setRepliesError(false);
            } catch {
                if (!aborted) setRepliesError(true);
            }
        })();
        return () => { aborted = true; };
    }, [repliesOpen, item, isOwnStory]);

    /** このストーリーをギャラリーに残す。**できるのは下書きの写真**なので、そのまま検索に出ることはない */
    const keepToGallery = useCallback(async () => {
        if (!item || keeping) return;
        setKeeping(true);
        setKeepError(null);
        const target = item.id;
        const failed = locale === "en" ? "Couldn't keep it." : "残せませんでした";
        // 送信中に手で次へ進められても、手応えを別の1枚に出さない（返信と同じ）
        const stillHere = () => itemIdRef.current === target;
        // **`/keep` が通らなかったら、上げたサムネを捨てる**（S3 の孤児にしない）。応答を読む前に投げる経路もあるので `finally` で
        let thumbKey: string | undefined;
        let thumbUsed = false;
        try {
            const { userFetch, readApiError } = await loadApi();
            // 一覧用のサムネを作って一緒に送る（送らないと、一覧が原寸を読む）。**失敗しても残す方は進める**——次のビルドが補う
            const extra: KeepThumb = await buildKeepThumb(item.src).catch(() => ({ fields: {} }));
            thumbKey = extra.thumbKey;
            const res = await userFetch(`/stories/${encodeURIComponent(target)}/keep`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(extra.fields),
            });
            if (!res.ok) {
                const msg = await readApiError(res, failed);
                if (stillHere()) setKeepError(msg);
                return;
            }
            const data = await res.json() as { photoId?: string; already?: boolean };
            // **二度押しは「使われた」に数えない。** サーバーは既に残って
            // いれば `thumbUrl` を見ないので、上げたぶんは誰にも参照されない
            thumbUsed = data.already !== true;
            if (!stillHere()) return;
            if (typeof data.photoId === "string" && data.photoId) setKeptPhotoId(data.photoId);
            else setKeepError(failed);
        } catch (e) {
            const { sessionErrorMessage } = await loadApi();
            if (stillHere()) setKeepError(sessionErrorMessage(e) ?? (failed));
        } finally {
            if (thumbKey && !thumbUsed) {
                const { userFetch } = await loadApi();
                await userFetch("/upload/discard", { method: "DELETE", body: JSON.stringify({ key: thumbKey }) })
                    .catch(() => { /* 消せなくても、残す操作の結果は伝える */ });
            }
            setKeeping(false);
        }
    }, [item, keeping, locale]);

    /** この人からの反応を受け取らない。困っているのは返信を読んでいる人なので、押せる場所を返信の一覧に置く */
    const blockSender = useCallback(async (uid: string): Promise<boolean> => {
        if (!uid || blocking) return false;
        setBlocking(uid);
        setBlockError(null);
        try {
            const { userFetch } = await loadApi();
            const res = await userFetch(`/users/${encodeURIComponent(uid)}/block`, { method: "POST" });
            // **効いたときだけ画面を変える。** 失敗を成功に見せると、
            // 「押したのにまた届く」で二度目の落胆になる
            if (res.ok) {
                setBlockedIds((prev) => new Set(prev).add(uid));
                // サーバーは両向きのフォローを切る（`block.ts`）ので、共有しているフォロー中の一覧にも伝える
                // （この画面はギャラリーの上に重なって開くので、閉じても取り直されない）
                const { noteFollowSevered } = await import("../../../lib/hooks/useFollow");
                noteFollowSevered(uid);
                // ストーリーのバーも取り直させる（doc を見よ）
                onBlocked?.(uid);
                return true;
            } else {
                // **失敗を無言にしない。** トーストは使わない——`useToast` は Provider が無いと投げ、この部品が単体で描けなくなる
                const { readApiError } = await loadApi();
                setBlockError(await readApiError(res, locale === "en" ? "Couldn't block" : "ブロックできませんでした"));
            }
        } catch {
            setBlockError(locale === "en" ? "Couldn't block" : "ブロックできませんでした");
        } finally {
            setBlocking(null);
        }
        return false;
    }, [blocking, onBlocked, locale]);

    /** 「〇〇 をブロック」（モック⑧）。**効いたらこの画面を閉じる**——いまブロックした相手のストーリーが目の前に残る */
    const hideAuthor = useCallback(async () => {
        if (!group?.userId) return;
        if (await blockSender(group.userId)) onClose();
    }, [group?.userId, blockSender, onClose]);

    /** このストーリーから作った写真（この画面で作った・一覧が運んだ） */
    const keptId = item && isOwnStory ? (keptPhotoId ?? (typeof item.keptAs === "string" && item.keptAs ? item.keptAs : null)) : null;
    /** 写真の「いいね・コメント」の数（消す確認に出す・読めなければ出さない） */
    const [keptCounts, setKeptCounts] = useState<{ likes: number; comments: number } | null>(null);
    useEffect(() => {
        setKeptCounts(null);
        if (!confirmDelete || !keptId) return;
        let alive = true;
        void (async () => {
            try {
                const { publicFetch } = await loadApi();
                const res = await publicFetch(`/photos/${encodeURIComponent(keptId)}`);
                if (!res.ok) return;   // 下書き（公開していない）は読めない＝数も無い
                const p = await res.json() as { likes?: unknown; commentCount?: unknown };
                const n = (v: unknown) => (typeof v === "number" && v > 0 ? Math.floor(v) : 0);
                if (alive) setKeptCounts({ likes: n(p.likes), comments: n(p.commentCount) });
            } catch { /* 数は無くても消せる */ }
        })();
        return () => { alive = false; };
    }, [confirmDelete, keptId]);

    const handleDelete = useCallback(async (withPhotoId?: string) => {
        if (!item || !onDelete) return;
        setDeleting(true);
        const ok = await (withPhotoId ? onDelete(item.id, withPhotoId) : onDelete(item.id));
        setDeleting(false);
        if (ok) onClose();
        else setConfirmDelete(false);
    }, [item, onDelete, onClose]);

    // 次の画像をプリロード（動画はブラウザに任せる）
    useEffect(() => {
        const next = group?.items[i + 1] ?? groups[g + 1]?.items[0];
        if (next && next.mediaType !== "video") {
            const img = new window.Image();
            img.src = publicImageUrl(next.src);
        }
    }, [group, groups, g, i]);

    // Escで閉じる / 矢印キーで移動。**シートが開いているときは矢印で送らない**——「削除しますか」を出したまま
    // 背後のストーリーだけが進み、別のストーリーが消える
    useEffect(() => {
        const onKey = (e: KeyboardEvent) => {
            // **返信を打っている間は横取りしない。** スペースは一時停止、
            // 矢印は送り、Escape は閉じるに割り当ててあるので、そのままだと
            // **空白が打てず、カーソルも動かせず、Escape で画面ごと消える**。
            // Escape だけは入力から抜ける方に使う（変換の取り消しは除く）
            const t = e.target as HTMLElement | null;
            if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA")) {
                if (e.key === "Escape" && !isImeKey(e)) (t as HTMLInputElement).blur();
                return;
            }
            // 報告のダイアログは自前で Escape を聞く（`useEscapeKey`）ので、
            // ここは**何もしない**で返す（二重に閉じない・背後を送らない）
            if (reportOpen) return;
            // 同意画面が上にある間も何もしない（見えないストーリーを送らない）
            if (isBehindPriorityOverlay()) return;
            if (confirmDelete || viewersOpen || repliesOpen || menuOpen) {
                if (e.key === "Escape") { setConfirmDelete(false); setInsights(null); setMenuOpen(false); }
                return;
            }
            if (e.key === "Escape") onClose();
            else if (e.key === "ArrowRight") goNext();
            else if (e.key === "ArrowLeft") goPrev();
            // **キーボードだけで止められるようにする。** 長押しは押している間
            // だけで、指を離すと進む＝読む時間を自分で決められない
            else if (e.key === " " || e.key === "Spacebar") { e.preventDefault(); setPaused((v) => !v); }
        };
        document.addEventListener("keydown", onKey);
        return () => document.removeEventListener("keydown", onKey);
    }, [onClose, goNext, goPrev, confirmDelete, viewersOpen, repliesOpen, menuOpen, reportOpen]);

    // **Tab を中に閉じ込める**（全画面の裏にギャラリーのリンクが全部ある）。
    // 最初に当てるのは**閉じるボタン**——DOM 順の先頭は破壊的な操作を含むので先頭にしない
    const rootRef = useRef<HTMLDivElement | null>(null);
    const closeBtnRef = useRef<HTMLButtonElement | null>(null);
    useFocusTrap(true, rootRef, undefined, closeBtnRef);

    // 表示中のストーリーが変わったら確認シートと操作シートを閉じる。
    // 開いたときの対象と、押したときの対象がずれないようにする
    // （「報告」も同じ理由。別のストーリーを報告してしまう）。
    useEffect(() => { setConfirmDelete(false); setMenuOpen(false); setReportOpen(false); }, [item?.id]);

    // 背景スクロールロック（共通の実装）。**掛けるのは中身がある間だけ**——`groups` が入れ替わって表示対象が消えたとき、
    // 何も描かないのにページ先頭へ飛んだまま固まる
    const showing = !!group && !!item;
    useEffect(() => {
        if (!showing) return;
        lockBodyScroll();
        return () => unlockBodyScroll();
    }, [showing]);

    if (!group || !item) return null;

    /**
     * 「…」の操作シートの中身（モック⑦⑧）。**押しても何も起きない項目は出さない**。
     * 自分のストーリーにはブロックと通報を出さず、代わりに削除を出す
     */
    const hasAudio = isVideo || !!item.song;
    /** 左下に出すチップ（撮影地・BGM）が1つでも在るか */
    // 紹介した写真への「写真を見る」も、この段に出す（2026-11-11・#541）
    const hasBottomChips = (!!item.location && item.locationOnPhoto !== true) || !!item.song || !!item.sharedPhotoId;
    const hasTexts = !!item.texts?.length || !!item.caption;
    /**
     * 下のひとことの欄を出すか。**文字の項目が在るときだけ隠す**（そのとき `caption` は置いた文字を繋いだもの）。
     * 投票・スタンプだけのときの `caption` は、ここにしか出ない
     */
    const showCaption = !!item.caption && !hasStoryTextItem(item.texts) && !textsHidden;
    const sheetItems: StorySheetItem[] = [
        {
            key: "pause",
            label: paused
                ? (locale === "en" ? "Resume" : "再開")
                : (locale === "en" ? "Pause" : "一時停止"),
            icon: paused ? <PlayIcon className="w-5 h-5" /> : <PauseIcon className="w-5 h-5" />,
            onSelect: () => setPaused((v) => !v),
        },
        ...(hasAudio ? [{
            key: "mute",
            label: muted
                ? (locale === "en" ? "Unmute" : "音を出す")
                : (locale === "en" ? "Mute" : "音を消す"),
            icon: muted ? <SpeakerXMarkIcon className="w-5 h-5" /> : <SpeakerWaveIcon className="w-5 h-5" />,
            onSelect: toggleMuted,
        }] : []),
        ...(hasTexts ? [{
            key: "texts",
            label: textsHidden
                ? (locale === "en" ? "Show text" : "文字を出す")
                : (locale === "en" ? "Hide text" : "文字を隠す"),
            // モックの印はアイコンではなく「Aa」
            icon: <span className="text-[15px] font-semibold leading-none">Aa</span>,
            onSelect: () => setTextsHidden((v) => !v),
        }] : []),
        ...(!isOwnStory && isAuthenticated ? [{
            key: "hide",
            // 押すとブロックする（`hideAuthor` → `blockSender`）。名前は動きどおり iOS と同じ「〇〇 をブロック」
            label: blockLabel(locale, group.displayName),
            icon: <NoSymbolIcon className="w-5 h-5" />,
            onSelect: () => { void hideAuthor(); },
            disabled: blocking === group.userId,
        }, {
            key: "report",
            label: locale === "en" ? "Report" : "通報する",
            icon: <ExclamationTriangleIcon className="w-5 h-5" />,
            onSelect: () => setReportOpen(true),
            danger: true,
        }] : []),
        ...(isOwnStory && onDelete ? [{
            key: "delete",
            label: locale === "en" ? "Delete story" : "ストーリーを削除",
            icon: <TrashIcon className="w-5 h-5" />,
            onSelect: () => setConfirmDelete(true),
            danger: true,
        }] : []),
    ];

    /** 左右のタップ領域で同じところ */
    const tapZone: React.ComponentProps<"div"> = {
        // **`touch-action: pinch-zoom`（1本指の払いは自前で読む）。** `manipulation` だと、iOS が縦の動きを
        // スクロールとして取って `pointercancel` になり、上下の払い（閉じる・メニュー）が効かない（#5）。
        // `none` にもしない——弱視の人が拡大できなくなる
        style: { top: 80, bottom: zoneBottom, touchAction: "pinch-zoom", WebkitTapHighlightColor: "transparent" },
        onPointerDown: onZonePointerDown,
        onPointerUp: onZonePointerUp,
        onPointerLeave: onZonePointerUp,
        onPointerCancel: onZonePointerCancel,
        "aria-hidden": "true",
    };

    return (
        <div
            ref={rootRef}
            className="fixed inset-0 z-[90] bg-black flex items-center justify-center select-none"
            role="dialog"
            aria-modal="true"
            aria-label={locale === "en" ? "Stories" : "ストーリー"}
        >
            {/* アンビエント背景: メディアをぼかして letterbox を埋める（黒帯の安っぽさを消す） */}
            {!isVideo && (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                    key={`bg-${item.id}`}
                    src={publicImageUrl(item.src)}
                    alt=""
                    aria-hidden="true"
                    className="absolute inset-0 w-full h-full object-cover scale-110 blur-2xl opacity-40 pointer-events-none"
                    draggable={false}
                />
            )}

            {/* **PC は別に設計する**: 1024px 以上では縦長の1枚に収める（幅いっぱいだと名前と閉じるが 1,200px 離れる） */}
            <div className="relative w-full h-full flex flex-col lg:w-[430px] lg:h-[min(90vh,820px)] lg:rounded-2xl lg:overflow-hidden lg:shadow-2xl lg:shadow-black/60 lg:ring-1 lg:ring-line">

            {/* メディア。写真そのものには何も重ねない（構図を隠さないため） */}
            <div ref={mediaAreaRef} className="relative flex-1 min-h-0 w-full flex items-center justify-center">
                {isVideo ? (
                    <video
                        key={item.id}
                        ref={attachVideo}
                        src={publicImageUrl(item.src)}
                        className="block max-w-full max-h-full object-contain rounded-lg story-media-in"
                        autoPlay
                        playsInline
                        // 曲が付いている動画は動画側を常に消す。両方を muted に
                        // 連動させると、ミュート解除で動画の音とBGMが同時に鳴る。
                        muted={muted || !!item.song}
                        // **最初の絵が出せるようになるまで待つ**（画像と同じ）。
                        // 動画の進捗は `currentTime` で描くので止まったままだが、
                        // `frozen` は `pause()` にも効くので**読み込み中に
                        // 再生が始まって先頭を取りこぼす**のを防ぐ
                        onLoadedData={() => { setMediaReady(true); measureMediaBox(); }}
                        onEnded={goNext}
                        onError={goNext}
                    />
                ) : mediaError ? (
                    // 文言は iOS のストーリーの同じ所（`StoryViewerView` の「写真を読み込めませんでした」）と揃える（2026-11-30）
                    <div className="flex flex-col items-center justify-center text-white/60 gap-2 px-6 text-center">
                        <PhotoIcon className="w-10 h-10" />
                        <p className="text-sm">{locale === "en" ? "Couldn't load the photo" : "写真を読み込めませんでした"}</p>
                    </div>
                ) : (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                        key={item.id}
                        src={publicImageUrl(item.src)}
                        // 写真に焼き込んだ文字は絵なので、読み上げにはここで渡す（`photoText`）
                        alt={typeof item.photoText === "string" ? item.photoText : ""}
                        className="block max-w-full max-h-full object-contain rounded-lg story-media-in"
                        draggable={false}
                        ref={attachMedia}
                        onLoad={() => { setMediaReady(true); measureMediaBox(); }}
                        onError={(e) => { setMediaError(true); void dropCachedPhoto(e.currentTarget.currentSrc || e.currentTarget.src); }}
                    />
                )}

                {/* 置いた場所の文字。**下の帯には出さない**（同じ文言が2か所に出る）。
                    描き方は下書きの画面と同じ部品——別々に書くと「置いた場所と
                    出る場所が違う」になり、置き直しても直らない */}
                {item.texts?.length && !mediaError && !textsHidden ? (
                    <StoryTextOverlay
                        texts={item.texts}
                        box={mediaBox}
                        locale={locale}
                        // 入口は他人のストーリー・ログイン済み・アーカイブでないときだけ
                        // （未ログインは返信と同じで、押してから断る形にしない。
                        //  アーカイブはサーバーが期限切れとして 404 を返す）
                        onVote={!isOwnStory && isAuthenticated && !item.archivedAt ? handleVote : undefined}
                        voteState={voteState}
                        voting={voting}
                    />
                ) : null}

                {/* 読み込み中だと分かるようにする（ストーリーには下地色もぼかしも無い）。**絵の上には重ねない** */}
                {!mediaReady && !mediaError && (
                    <div className="absolute inset-0 flex items-center justify-center pointer-events-none" aria-hidden="true">
                        <div className="w-7 h-7 rounded-full border-2 border-white/25 border-t-white/80 animate-spin" />
                    </div>
                )}
            </div>

            {/* ストーリーBGM音源（表示中のストーリーに追従） */}
            {/* **ストーリーごとに作り直さない（`key` を付けない）。** iOS は「音を出してよい」を要素ごとに覚えるので、
                作り直すと自動で進んだ2本目から BGM が鳴らない（#3）。曲の無いストーリーでは src を外して止める */}
            <audio
                    ref={audioRef}
                    // **出すときにも確かめる。** サーバーの許可リストは、それ以前に保存された行には効かない。
                    // しかもここは開いた瞬間に取りに行き、ログイン中の全員のトレイに出る（`mediaHosts.ts`）
                    src={item.song ? safeSongPreviewUrl(item.song.previewUrl) : undefined}
                    muted
                    preload="auto"
                    // 指定された「好きな部分」から繰り返す（loop属性だと必ず0秒に戻ってしまう）
                    onEnded={(e) => {
                        if (!item.song) return;
                        const a = e.currentTarget;
                        try { a.currentTime = songStartSec(item.song.startSec); } catch { /* ignore */ }
                        void a.play().catch(() => { /* ignore */ });
                    }}
                />

            {/* 上部グラデーション + プログレスバー + ヘッダー */}
            {/* z-20: 下のタップ領域(z-10)より前面。ノッチ端末では safe-area の分だけ
                ヘッダーが下がり、曲チップがタップ領域に潜って押せなくなるため。 */}
            <div className="absolute top-0 inset-x-0 z-20 bg-gradient-to-b from-black/70 to-transparent pt-2 pb-8 px-2 pointer-events-none">
                {/* 寸法はアーティファクトの板（StoryViewer.dc.html）: 高さ3px・角丸2px・間隔4px・左右10px（外側の 7px に +3px） */}
                <div className="flex gap-[4px] mb-3 px-[3px]" role="progressbar"
                     aria-label={locale === "en"
                         ? `${i + 1} of ${group.items.length}${frozen ? ", paused" : ""}`
                         : `${group.items.length}本中${i + 1}本目${frozen ? "、止まっています" : ""}`}
                     style={{ paddingTop: "env(safe-area-inset-top, 0px)" }}>
                    {group.items.map((s, idx) => {
                        const done = idx < i;
                        const active = idx === i;
                        return (
                            <div key={s.id} className="flex-1 h-[3px] rounded-[2px] bg-white/30 overflow-hidden">
                                {active ? (
                                    isVideo ? (
                                        // 動画: rAF が毎フレーム scaleX を書く（補間は要らない）
                                        <div
                                            ref={progressBarRef}
                                            className="h-full w-full bg-white rounded-[2px] story-progress-video"
                                            style={{ transform: "translateX(-100%)" }}
                                        />
                                    ) : (
                                        // 画像: CSS アニメーションが 0→100% を滑らかに駆動
                                        <div
                                            key={`${item.id}-${replay}`}
                                            className="h-full w-full bg-white rounded-[2px] story-progress-fill"
                                            style={{
                                                animationDuration: `${storyDurationMs(item.durationSec)}ms`,
                                                animationPlayState: frozen ? "paused" : "running",
                                            }}
                                            onAnimationEnd={goNext}
                                        />
                                    )
                                ) : (
                                    <div
                                        className="h-full w-full bg-white rounded-[2px]"
                                        style={{ transform: done ? "translateX(0)" : "translateX(-100%)" }}
                                    />
                                )}
                            </div>
                        );
                    })}
                </div>
                <div className="flex items-start gap-2 px-1 pr-24">
                    {/* 板（StoryViewer.dc.html）は 34px。`w-8` は 640px 未満で 28px に縮むので px で書く */}
                    <UserAvatar userId={group.userId} name={group.displayName} className="w-[34px] h-[34px]" iconClassName="w-[22px] h-[22px]" />
                    <div className="min-w-0">
                        {/* モック② のヘッダー: 1段目が名前、2段目が時刻。
                            🔴 **撮影地はここには出さない**——持っている `location` は1つの文字列なので、左下のチップと同じ文字が2度並ぶ */}
                        <div className="text-[14px] font-semibold text-white drop-shadow truncate">{group.displayName}</div>
                        <p className="text-[12px] text-white/[0.82] drop-shadow truncate max-w-full">
                            {timeSince(item.createdAt, locale)}
                        </p>
                    </div>
                </div>
            </div>

            {/* 閉じる / ミュート切り替え。**置いた文字・投票（z-25）より上**——
                投稿者が右上に置いた投票の `<button>` に閉じるが覆われないように */}
            <div className="absolute top-3 right-2 z-[26] flex items-center gap-1" style={{ marginTop: "env(safe-area-inset-top, 0px)" }}>
                {/* モック②⑦⑧: 右上は「…」と「✕」の2つだけ。一時停止、音、
                    文字の出し入れ、削除、〇〇 をブロック、通報するは、この
                    1つの入口（操作シート）にまとめる——以前は最大4つの
                    アイコンが並び、置いた文字や投票と重なっていた */}
                {sheetItems.length > 0 && (
                    <button
                        ref={menuBtnRef}
                        onClick={() => setMenuOpen(true)}
                        aria-label={locale === "en" ? "Story options" : "ストーリーの操作"}
                        aria-haspopup="dialog"
                        aria-expanded={menuOpen}
                        className="flex items-center justify-center text-white/80 hover:text-white"
                        style={{ touchAction: "manipulation", width: "44px", height: "44px" }}
                    >
                        <EllipsisHorizontalIcon className="w-6 h-6" />
                    </button>
                )}
                <button
                    ref={closeBtnRef}
                    onClick={onClose}
                    aria-label={locale === "en" ? "Close" : "閉じる"}
                    className="flex items-center justify-center text-white/80 hover:text-white"
                    style={{ touchAction: "manipulation", width: "44px", height: "44px" }}
                >
                    <XMarkIcon className="w-6 h-6" />
                </button>
            </div>

            {/* タップ領域: 左1/3で戻る、右2/3で進む。長押しで一時停止。
                長押し・スワイプでは移動しない（止めて読んでいたのに、指を離した瞬間に進んでしまう） */}
            <div {...tapZone} className="absolute left-0 w-1/3 z-10" onClick={(e) => { if (wasTap(e)) goPrev(); }} />
            <div {...tapZone} className="absolute right-0 w-2/3 z-10" onClick={(e) => { if (wasTap(e)) goNext(); }} />
            {/* **読み上げ（VoiceOver）から前後に送る手段。** 上の2つのタップ領域は
                指で押す・払う面で、読み上げでは触れない（iPhone には矢印キーも
                無い）。無いと「前へ」は手段が0で、「次へ」は自動で進むのを待つ
                しかなかった（#41）。見た目には出さない。 */}
            <div className="sr-only">
                <button type="button" onClick={goPrev}>
                    {locale === "en" ? "Previous story" : "前のストーリー"}
                </button>
                <button type="button" onClick={goNext}>
                    {locale === "en" ? "Next story" : "次のストーリー"}
                </button>
            </div>

            {/* 一時停止の印（モック09）。押すと再開する。出すのは**本当に一時停止しているときだけ**
                ——読み込み中やシートを開いている間（どちらも `frozen`）には出さない */}
            {paused && !menuOpen && !confirmDelete && !viewersOpen && !repliesOpen && !reportOpen && (
                <div className="absolute inset-0 z-[24] flex items-center justify-center pointer-events-none">
                    <button
                        onClick={() => {
                            setPaused(false);
                            // **鳴らすのはこのタップの中で。** 自動再生を断られて
                            // 止めた（低電力モード）あとは、操作の中の play() しか通らない
                            void videoRef.current?.play()?.catch?.(() => { /* 下の effect に任せる */ });
                            if (itemHasSongRef.current) void audioRef.current?.play()?.catch?.(() => { /* 同上 */ });
                        }}
                        aria-label={locale === "en" ? "Resume" : "再開"}
                        className="pointer-events-auto w-16 h-16 rounded-full bg-black/45 backdrop-blur-sm ring-1 ring-white/20 text-white flex items-center justify-center active:scale-95 transition"
                        style={{ touchAction: "manipulation" }}
                    >
                        <PauseIcon className="w-7 h-7" />
                    </button>
                </div>
            )}

            {/* 画面下: 閲覧者数（自分のみ）とキャプションを同じ段に並べる。
                **置いた場所の文字が在るときは、この段には出さない**
                （同じ文言が写真の上と下に二重に出る）。投票・スタンプだけの
                ときは出す——`caption` は送られたひとことの全文（`showCaption`） */}
            {(hasBottomChips || isOwnStory || showCaption) && (
                <div
                    /*
                     * モック④: **撮影地と BGM のチップは写真の左下**。チップの列と、閲覧者・返信・残す・キャプションの段を
                     * 1つの入れ物に積む（位置の式を2か所に分けない）。
                     * **空いている所はタップを通す**（`pointer-events-none`）——この段は左右のタップ領域より前面にある
                     */
                    className="absolute bottom-4 left-4 right-4 z-20 flex flex-col items-start gap-2 pointer-events-none"
                    /* 返信の帯（高さ約124px）が出るときは、そのぶん持ち上げる（持ち上げないと帯に完全に隠れる） */
                    style={{
                        marginBottom: showReplyBar
                            ? "calc(7.5rem + env(safe-area-inset-bottom, 0px))"
                            : "env(safe-area-inset-bottom, 0px)",
                    }}
                >
                    {/* 撮影地のチップ。**押せる先を持たない**——ストーリーの撮影地は
                        まだ写真が1枚も無い場所でもよく、`/location/<スラッグ>` は
                        ビルド時に在る場所しか作られない（静的書き出し）。
                        行き止まりのリンクを置くくらいなら、出すのは文字だけにする */}
                    {item.location && item.locationOnPhoto !== true && (
                        <span className="max-w-full inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-full bg-black/55 backdrop-blur-sm ring-1 ring-white/15 text-white/90 text-[12px]">
                            <MapPinIcon className="w-3.5 h-3.5 flex-shrink-0 text-white/70" aria-hidden="true" />
                            <span className="truncate">{item.location}</span>
                        </span>
                    )}
                    {/* BGM のチップ。押すと音の入り切り（この画面で音を出せる唯一の
                        一手。操作シートの「音を出す」「音を消す」と同じ状態を切り替える） */}
                    {item.song && (
                        <button
                            onClick={(e) => { e.stopPropagation(); toggleMuted(); }}
                            className="pointer-events-auto max-w-full inline-flex items-center gap-1.5 px-3 rounded-full bg-black/55 backdrop-blur-sm ring-1 ring-white/15 text-white/90 text-[12px] active:scale-95 transition"
                            style={{ touchAction: "manipulation", minHeight: "36px" }}
                            aria-label={muted ? (locale === "en" ? "Unmute" : "音を出す") : (locale === "en" ? "Mute" : "音を消す")}
                        >
                            {muted
                                ? <SpeakerXMarkIcon className="w-3.5 h-3.5 flex-shrink-0 text-white/60" />
                                : <MusicalNoteIcon className="w-3.5 h-3.5 flex-shrink-0 text-white" />}
                            {/* 曲の札を写真に焼き込んだ1本は曲名を出さない（写真の上と2度出る）。
                                ボタン（音を出す／止める）は残す */}
                            {item.songOnPhoto !== true && (
                                <span className="truncate">
                                    {item.song.title}{item.song.artist ? ` — ${item.song.artist}` : ""}
                                </span>
                            )}
                            {muted && (
                                <span className="text-[12px] text-white/50 flex-shrink-0">
                                    {locale === "en" ? "Tap for sound" : "タップで再生"}
                                </span>
                            )}
                        </button>
                    )}
                    {/* 閲覧者・返信・残す・キャプションの段（従来どおり横に並べ、
                        溢れたら折り返す） */}
                    <div className="w-full flex flex-wrap items-center gap-2">
                    {/* **紹介した写真へ**（2026-11-11・journey.photo-ios#541 の ①）。写真を札にしたストーリーだけ。
                        写真の上なので白（ガラス）。行き先は写真の頁（`ROUTES.PHOTO`・頁の無い写真は `/?photo=`） */}
                    {item.sharedPhotoId && (
                        <Link
                            href={ROUTES.PHOTO(item.sharedPhotoId)}
                            // 閉じてから移る（`/?photo=` は同じホームの頁なので、閉じないと上に残る）
                            onClick={() => onClose()}
                            className="pointer-events-auto flex-shrink-0 inline-flex items-center gap-1.5 min-h-11 px-4 rounded-full bg-black/55 border border-line backdrop-blur-md text-white text-sm font-semibold"
                            style={{ touchAction: "manipulation" }}
                        >
                            <PhotoIcon className="w-4 h-4" aria-hidden="true" />
                            {locale === "en" ? "View photo" : "写真を見る"}
                            <span aria-hidden="true">›</span>
                        </Link>
                    )}
                    {/* アーカイブでは出さない——必ず 0 人で、押しても何も無い
                        ボタンを置かない（すぐ下の返信バッジと同じ線） */}
                    {isOwnStory && !item.archivedAt && (
                        <button
                            onClick={() => setInsights("viewers")}
                            aria-label={locale === "en" ? "Viewers" : "見た人の一覧"}
                            className="pointer-events-auto flex-shrink-0 inline-flex items-center gap-1.5 px-3 py-2 rounded-full bg-black/60 text-white/80 hover:text-white text-xs backdrop-blur-sm"
                            style={{ touchAction: "manipulation" }}
                        >
                            <EyeIcon className="w-4 h-4" />
                            {/* **失敗したら数字を出さない**（"..." のままだと「取得中」に見える）。押せばシートが理由を出す */}
                            {viewersError
                                ? null
                                : viewers === null
                                ? "..."
                                : locale === "en"
                                    ? `${viewers.length} viewer${viewers.length === 1 ? "" : "s"}`
                                    : `見た人 ${viewers.length}人`}
                        </button>
                    )}
                    {/* 届いたリアクションと返信（投稿者だけ）。数はストーリーの行が
                        持っているので、開かない限り読みに行かない。
                        **0件のときは出さない**——押しても何も無いボタンを
                        常に置かない */}
                    {isOwnStory && ownReplyPills(locale, item).map((pill) => (
                        <button
                            key={pill.key}
                            onClick={() => setInsights(pill.key)}
                            aria-label={pill.label}
                            className="pointer-events-auto flex-shrink-0 inline-flex items-center gap-1.5 px-3 py-2 rounded-full bg-black/60 text-white/80 hover:text-white text-xs backdrop-blur-sm"
                            style={{ touchAction: "manipulation" }}
                        >
                            <ChatBubbleOvalLeftIcon className="w-4 h-4" />
                            {pill.text}
                        </button>
                    ))}
                    {/* **消えるもの → 残るもの。** ストーリーは24時間で消えて
                        検索にも出ないが、写真には個別ページも地図も集約ページも
                        ある。この1枚だけ、**下書きの写真**として残す
                        （公開は編集画面で本人が押す）。動画は写真の行にできない */}
                    {/* **「アーカイブに自動保存」の投稿にも出す**（2026-11-11）。前は実体を共有して
                        写真を消すとアーカイブごと消えるので出さなかった。今はサーバーが画像を写して
                        切り離す（`storyKeptMedia.ts`） */}
                    {isOwnStory && item.mediaType !== "video" && (
                        keptId ? (
                            <Link
                                /* **関係の札「写真にしました ›」**（2026-11-11 判断）。押すとその写真へ。
                                   写真は下書きで作るので、行き先は編集の画面（`ROUTES.EDIT`）。
                                   写真の上に置くので白（上の「写真を見る」と同じガラスの札） */
                                href={ROUTES.EDIT(keptId)}
                                className="pointer-events-auto flex-shrink-0 inline-flex items-center gap-1.5 min-h-11 px-4 rounded-full bg-black/55 border border-line backdrop-blur-md text-white text-sm font-semibold"
                                style={{ touchAction: "manipulation" }}
                            >
                                <PhotoIcon className="w-4 h-4" aria-hidden="true" />
                                {locale === "en" ? "Made into a photo" : "写真にしました"}
                                <span aria-hidden="true">›</span>
                            </Link>
                        ) : isStoryShelved(item) ? null : (
                            // **期限が切れた1本（棚・ハイライトから開いた）には出さない**——サーバーは
                            // 期限切れを 404 で断る（`storyKeep.ts` の `isStoryExpired`・掃除との競合を広げない）
                            <button
                                onClick={() => void keepToGallery()}
                                disabled={keeping}
                                aria-label={locale === "en" ? "Keep as photo" : "写真として残す"}
                                className="pointer-events-auto flex-shrink-0 inline-flex items-center gap-1.5 px-3 py-2 rounded-full bg-black/60 text-white/80 hover:text-white text-xs backdrop-blur-sm disabled:opacity-50"
                                style={{ touchAction: "manipulation" }}
                            >
                                <PhotoIcon className="w-4 h-4" />
                                {keeping
                                    ? (locale === "en" ? "Keeping…" : "残しています…")
                                    : (locale === "en" ? "Keep" : "残す")}
                            </button>
                        )
                    )}
                    {showCaption && (
                        /* **潰れるならキャプションは次の段へ。** ピルは縮まないので、最小幅を持たせて収まらないときだけ折り返す */
                        <p className="min-w-32 basis-32 flex-1 text-white text-sm leading-snug whitespace-pre-wrap break-words line-clamp-3 drop-shadow pointer-events-none">
                            {item.caption}
                        </p>
                    )}
                    </div>
                </div>
            )}

            {voteError && (
                <p
                    // **z は投票カード（25）と閉じる段（26）より上、返信の帯（30）より下。**
                    // z-20 だと、下寄りに置かれた白い投票カード自体が文言を覆う
                    className="absolute inset-x-4 z-[27] text-center text-[12px] text-white"
                    // **返信の帯（bottom-0・z-30・高さ約 7.5rem）の上に出す**——帯の裏に隠れる
                    style={{
                        bottom: showReplyBar
                            ? "calc(7.5rem + 8px + env(safe-area-inset-bottom, 0px))"
                            : "calc(4rem + env(safe-area-inset-bottom, 0px))",
                    }}
                    role="alert"
                ><AlertPill text={voteError} /></p>
            )}

            {keepError && isOwnStory && (
                <p
                    className="absolute inset-x-4 bottom-16 z-20 text-center text-[12px] text-white"
                    style={{ marginBottom: "env(safe-area-inset-bottom, 0px)" }}
                    role="alert"
                ><AlertPill text={keepError} /></p>
            )}

            {/* **見た人が反応する道。** 自分のストーリーには出さない
                （送れない）。未ログインにも出さない——押してから断るのは
                いちばん不親切な形で、このリポジトリは会員限定の操作を
                最初から出さない側に揃えている */}
            {showReplyBar && (
                <div
                    className="absolute inset-x-0 bottom-0 z-30 px-3 pt-8 pb-3 bg-gradient-to-t from-black/80 to-transparent"
                    style={{ paddingBottom: "calc(0.75rem + env(safe-area-inset-bottom, 0px))" }}
                    /* 左右のタップ領域は兄弟の要素なので、`stopPropagation` は要らない */
                >
                    {replySent ? (
                        <p className="text-center text-white/80 text-xs py-2.5" role="status">
                            {locale === "en" ? "Sent" : "送りました"}
                        </p>
                    ) : (
                        <>
                            {/* 絵文字の列。**入力に触れてから出す**（モック⑥）。次のストーリーへ移るか、送り終えたら畳む */}
                            {replyOpen && (
                                <div className="flex items-center justify-center gap-1 pb-2">
                                    {STORY_REACTIONS.map((emoji) => (
                                        <button
                                            key={emoji}
                                            onClick={() => void sendReply({ emoji })}
                                            disabled={replySending}
                                            aria-label={locale === "en" ? `React ${emoji}` : `${emoji} で反応する`}
                                            className="text-2xl leading-none px-1.5 py-1 rounded-full active:scale-90 transition disabled:opacity-40"
                                            style={{ touchAction: "manipulation" }}
                                        >
                                            {emoji}
                                        </button>
                                    ))}
                                </div>
                            )}
                            {/* **送れなかったら、欄のすぐ上に理由と「もう一度送る」。**
                                打った文は欄に残っている（iOS と同じ形）。色は危険の色 */}
                            {replyError && (
                                <div className="flex items-center justify-center gap-3 pb-1.5" role="alert">
                                    <p className="text-[12px] text-danger">{replyError}</p>
                                    {replyRetry && (
                                        <button
                                            onClick={() => void sendReply(replyRetry)}
                                            disabled={replySending}
                                            className="text-[12px] font-semibold text-danger underline underline-offset-2 disabled:opacity-40 active:scale-95 transition"
                                            style={{ touchAction: "manipulation", minHeight: "44px" }}
                                        >
                                            {locale === "en" ? "Try again" : "もう一度送る"}
                                        </button>
                                    )}
                                </div>
                            )}
                            <div className="flex items-center gap-2">
                                <input
                                    type="text"
                                    value={replyText}
                                    onChange={(e) => setReplyText(e.target.value)}
                                    /* **打っている間は進めない。** 入力中に次へ送られると、
                                       書いた相手と違う人に届く */
                                    onFocus={() => { setReplyFocused(true); setReplyOpen(true); }}
                                    onBlur={() => setReplyFocused(false)}
                                    /* **変換確定の Enter で送らない。** 「きょう」を
                                       「今日」に変換した瞬間に飛ぶ（`lib/utils/ime.ts`） */
                                    onKeyDown={(e) => {
                                        if (e.key === "Enter" && !isImeKey(e.nativeEvent) && replyText.trim()) {
                                            e.preventDefault();
                                            void sendReply({ text: replyText.trim() });
                                        }
                                    }}
                                    maxLength={STORY_REPLY_MAX}
                                    disabled={replySending}
                                    placeholder={locale === "en" ? "Reply" : "返信する"}
                                    aria-label={replyLabel(locale, group.displayName)}
                                    className="min-w-0 flex-1 px-4 py-2.5 rounded-full bg-black/55 backdrop-blur-sm ring-1 ring-white/20 text-white text-[16px] placeholder:text-white/50 focus:outline-none focus:ring-white/40"
                                />
                                {/* ♡: いちばん多い反応をひと押しで送る（モック⑥）。中身は `STORY_REACTIONS` の先頭
                                    ——**絵文字をここに書き写さない**（サーバーと突き合わせているのはあの一覧） */}
                                <button
                                    onClick={() => void sendReply({ emoji: STORY_REACTIONS[0] })}
                                    disabled={replySending}
                                    aria-label={locale === "en" ? "Send a like" : "いいねを送る"}
                                    className="flex-shrink-0 flex items-center justify-center text-white/90 hover:text-white disabled:opacity-40 active:scale-90 transition"
                                    style={{ touchAction: "manipulation", width: "44px", height: "44px" }}
                                >
                                    <HeartIcon className="w-6 h-6" />
                                </button>
                                {/* ➤: 打った文字を送る。**空のときは押せない**——
                                    押しても何も起きないボタンにしない（モックの絵は
                                    入力が空の状態で、この印が薄く置かれている） */}
                                <button
                                    onClick={() => void sendReply({ text: replyText.trim() })}
                                    disabled={replySending || !replyText.trim()}
                                    aria-label={locale === "en" ? "Send" : "送信"}
                                    className="flex-shrink-0 flex items-center justify-center text-white/90 hover:text-white disabled:opacity-30 active:scale-90 transition"
                                    style={{ touchAction: "manipulation", width: "44px", height: "44px" }}
                                >
                                    <PaperAirplaneIcon className="w-6 h-6" />
                                </button>
                            </div>
                        </>
                    )}
                </div>
            )}

            {/* 閲覧者リスト（ボトムシート） */}
            {/* 反応の一覧。**シートは1枚で、タブで「見た人」「リアクション」「返信」を切り替える** */}
            {insights !== null && isOwnStory && (
                <div className="absolute inset-0 z-30 bg-black/40 backdrop-blur-sm" onClick={() => setInsights(null)}>
                    <div
                        className="absolute inset-x-0 bottom-0 bg-surface-2 ring-1 ring-line rounded-t-3xl max-h-[60%] flex flex-col shadow-2xl"
                        onClick={(e) => e.stopPropagation()}
                        style={{ paddingBottom: "env(safe-area-inset-bottom, 0px)" }}
                    >
                        {/* グラバー */}
                        <div className="flex justify-center pt-2.5 pb-1">
                            <span className="w-9 h-1 rounded-full bg-white/20" />
                        </div>
                        <div className="px-2 py-1 border-b border-line flex items-center justify-between gap-2">
                            <div className="flex items-center" role="tablist" aria-label={locale === "en" ? "Story insights" : "ストーリーの反応"}>
                                {([
                                    ["viewers", locale === "en" ? "Viewers" : "見た人",
                                        // 取得中・失敗のときは数を出さない（ピルと同じ扱い）
                                        viewersError ? null : viewers === null ? "…" : String(viewers.length)],
                                    // 数は、読めた一覧があればその行数、まだなら
                                    // サーバーが行に持っている数（開かなくても分かる）
                                    ...(repliesSplit ? [
                                        ["reactions", replyPanelWords(locale, "reactions").tab,
                                            repliesError ? null : String(replies ? split.reactions.length : item.reactionCount ?? 0)],
                                        ["replies", replyPanelWords(locale, "replies").tab,
                                            repliesError ? null : String(replies ? split.texts.length : item.textReplyCount ?? 0)],
                                    ] as const : [
                                        ["reactions", replyPanelWords(locale, "both").tab,
                                            repliesError ? null : String(item.replyCount ?? replies?.length ?? 0)],
                                    ] as const),
                                ] as const).map(([key, label, count]) => {
                                    const active = insights === key || (!repliesSplit && repliesOpen && key === "reactions");
                                    return (
                                        <button
                                            key={key}
                                            role="tab"
                                            aria-selected={active}
                                            onClick={() => setInsights(key)}
                                            className={`px-3 py-2.5 text-sm transition-colors ${active ? "text-white font-semibold" : "text-white/50 hover:text-white/80"}`}
                                            style={{ touchAction: "manipulation", minHeight: "44px" }}
                                        >
                                            {label}
                                            {count !== null && <span className="ml-1.5 text-white/50 font-normal tabular-nums">{count}</span>}
                                            {/* 選んでいる方に下線（タブだと分かる印） */}
                                            {active && <span className="block h-0.5 mt-1 -mb-1 rounded-full bg-white" />}
                                        </button>
                                    );
                                })}
                            </div>
                            <button onClick={() => setInsights(null)} className="p-2 text-white/60 hover:text-white" aria-label={locale === "en" ? "Close" : "閉じる"}>
                                <XMarkIcon className="w-5 h-5" />
                            </button>
                        </div>
                        {insights === "viewers" && (
                        <div className="overflow-y-auto p-2">
                            {(viewers ?? []).length === 0 ? (
                                <p className="text-xs text-white/50 text-center py-8">
                                    {viewersError
                                        ? (locale === "en"
                                            ? "Couldn't load viewers."
                                            : "見た人を読み込めませんでした")
                                        : (locale === "en"
                                            ? "No viewers yet."
                                            : "まだ見た人はいません（ログインしている人が見たときだけ記録されます）")}
                                </p>
                            ) : (
                                (viewers ?? []).map((v) => (
                                    <div key={v.userId} className="flex items-center gap-3 px-3 py-2.5">
                                        {/* 退会した人はアバターも出さない（返信一覧・コメント欄と同じ扱い） */}
                                        <UserAvatar userId={v.deleted ? "" : v.userId} name={v.deleted ? null : v.displayName} className="w-9 h-9" iconClassName="w-5 h-5" />
                                        <span className={`text-sm flex-1 truncate ${v.deleted ? "text-white/60" : "text-white/90"}`}>
                                            {v.displayName || (locale === "en" ? "User" : "ユーザー")}
                                        </span>
                                        {v.at && <span className="text-[12px] text-white/50">{timeSince(v.at, locale)}</span>}
                                    </div>
                                ))
                            )}
                        </div>
                        )}
                        {panelWords && (
                        <div className="overflow-y-auto p-2">
                            {replyRows.length === 0 ? (
                                <p className="text-xs text-white/50 text-center py-8">
                                    {repliesError ? panelWords.failed : panelWords.empty}
                                </p>
                            ) : (
                                replyRows.map((r) => (
                                    <div key={r.id} className="flex items-start gap-3 px-3 py-2.5">
                                        {/* 退会した人はプロフィールへ飛ばさない
                                            （開いても墓石。コメント欄と同じ扱い） */}
                                        <UserAvatar userId={r.deleted ? "" : r.uid} name={r.deleted ? null : r.name} className="w-9 h-9 flex-shrink-0" iconClassName="w-5 h-5" />
                                        <div className="min-w-0 flex-1">
                                            <p className="text-[13px] text-white/90 truncate">{r.name}</p>
                                            <p className="text-sm text-white leading-snug break-words">
                                                {r.emoji ? <span className="text-xl leading-none">{r.emoji}</span> : r.text}
                                            </p>
                                        </div>
                                        <div className="flex flex-col items-end gap-1 flex-shrink-0">
                                            <span className="text-[12px] text-white/50">{timeSince(r.t, locale)}</span>
                                            {/* 退会した人には出さない（もう届かない）。
                                                濃さは `/50`——黒地で 4.5:1 に届く最小
                                                （`/40` は 3.66:1。既存の走査が捕まえた） */}
                                            {!r.deleted && (blockedIds.has(r.uid) ? (
                                                <span className="text-[12px] text-white/50">
                                                    {locale === "en" ? "Blocked" : "ブロック済み"}
                                                </span>
                                            ) : (
                                                <button
                                                    onClick={() => void blockSender(r.uid)}
                                                    disabled={blocking === r.uid}
                                                    aria-label={locale === "en" ? `Block ${r.name}` : `${r.name} さんをブロック`}
                                                    className="text-[12px] text-white/50 hover:text-danger disabled:opacity-40 active:scale-95 transition"
                                                    style={{ touchAction: "manipulation" }}
                                                >
                                                    {blocking === r.uid
                                                        ? (locale === "en" ? "Blocking…" : "ブロックしています…")
                                                        : (locale === "en" ? "Block" : "ブロック")}
                                                </button>
                                            ))}
                                        </div>
                                    </div>
                                ))
                            )}
                            {/* **何が起きるかと、戻し方を先に言う**（ブロックはフォローを両向きに切る）。
                                出すのはボタンが1つでも出ているときだけ */}
                            {replyRows.some((r) => !r.deleted && !blockedIds.has(r.uid)) && (
                                <p className="pt-1 text-[12px] text-white/60 leading-relaxed">
                                    {locale === "en"
                                        ? "Blocking also removes follows in both directions. You can unblock from Settings."
                                        // 行き先は**設定**（2026-09-21 にプロフィール編集から移設）。
                                        // `BlockedUsers` は `/user/settings` の「プライバシー」に居る
                                        : "ブロックすると、お互いのフォローも外れます。解除は設定の「ブロックした人」からできます。"}
                                </p>
                            )}
                            {/* ブロックが効かなかった理由（`replyError` と同じ形） */}
                            {blockError && (
                                <p className="pt-1.5 text-center text-[12px] text-danger" role="alert">{blockError}</p>
                            )}
                        </div>
                        )}
                    </div>
                </div>
            )}

            {/* 「…」の操作シート（モック09 のストーリーメニュー） */}
            {menuOpen && (
                <StoryActionSheet
                    items={sheetItems}
                    onClose={() => setMenuOpen(false)}
                    cancelLabel={locale === "en" ? "Cancel" : "キャンセル"}
                    label={locale === "en" ? "Story actions" : "ストーリーの操作"}
                    openerRef={menuBtnRef}
                />
            )}

            {/* 報告（モック⑧）。**写真ページと同じ部品**——ストーリーの行は
                写真と同じ表に在るので、`POST /photos/{id}/report` がそのまま効く
                （サーバーは `story: true` を控える） */}
            {reportOpen && (
                <ReportDialog
                    photoId={item.id}
                    blockTargetId={!isOwnStory && group?.userId ? group.userId : undefined}
                    // 通報と一緒にブロックしたら、「このユーザーを非表示」と同じ
                    // 後片付け（ブロック済みの印・バーの取り直し・この画面を閉じる）
                    onBlocked={(uid) => {
                        setBlockedIds((prev) => new Set(prev).add(uid));
                        onBlocked?.(uid);
                        onClose();
                    }}
                    locale={locale}
                    onClose={() => setReportOpen(false)}
                    openerRef={menuBtnRef}
                />
            )}

            {/* 削除の確認。**同じシートの部品**で、説明文と赤い1項目だけを出す */}
            {confirmDelete && (
                <StoryActionSheet
                    // 2026-11-11 判断（owner「ストーリーとそこから作った写真の関係を明確にして」）:
                    // 写真にしたストーリーは「写真も一緒に消す」「ストーリーだけ消す」を選ぶ（既定の選び方は無し）。
                    // 危険の色は写真も消える側だけ。写真にしていなければ今までどおり
                    items={keptId ? [{
                        key: "delete-with-photo",
                        label: locale === "en" ? "Delete with the photo" : "写真も一緒に消す",
                        danger: true,
                        busy: deleting,
                        closeOnSelect: false,
                        onSelect: () => { void handleDelete(keptId); },
                    }, {
                        key: "delete-story-only",
                        label: locale === "en" ? "Delete story only" : "ストーリーだけ消す",
                        disabled: deleting,
                        closeOnSelect: false,
                        onSelect: () => { void handleDelete(); },
                    }] : [{
                        key: "delete",
                        label: locale === "en" ? "Delete" : "削除",
                        danger: true,
                        busy: deleting,
                        // 閉じない——消えるまでの間、進捗を出す場所が無くなる
                        closeOnSelect: false,
                        onSelect: () => { void handleDelete(); },
                    }]}
                    description={keptId
                        ? keptDeleteDescription(locale, keptCounts)
                        : locale === "en"
                        ? STORY_DELETE_DESCRIPTION.en
                        : STORY_DELETE_DESCRIPTION.ja}
                    onClose={() => { if (!deleting) setConfirmDelete(false); }}
                    cancelLabel={locale === "en" ? "Cancel" : "キャンセル"}
                    openerRef={menuBtnRef}
                />
            )}

            </div>
        </div>
    );
}

/**
 * ストーリーを消すときの説明（写真にしていない1本）。iOS の削除の確認と同じ文（2026-11-30）。
 * 見た人と絵文字のリアクションは消える。文字の返信は相手とのメッセージに届いているので残る
 */
export const STORY_DELETE_DESCRIPTION = {
    ja: "見た人とリアクションの記録が消えます。文字の返信はメッセージに残ります。元に戻せません。",
    en: "Your viewers and reactions will be deleted. Text replies stay in Messages. This can't be undone.",
} as const;

/** 反応のシートの言葉。`"both"` は、種類ごとの数が無い応答のとき（`repliesSplit`） */
export function replyPanelWords(locale: "ja" | "en", kind: "reactions" | "replies" | "both"): { tab: string; empty: string; failed: string } {
    const en = locale === "en";
    if (kind === "reactions") return en
        ? { tab: "Reactions", empty: "No reactions yet.", failed: "Couldn't load reactions." }
        : { tab: "リアクション", empty: "まだリアクションはありません", failed: "リアクションを読み込めませんでした" };
    if (kind === "replies") return en
        ? { tab: "Replies", empty: "No replies yet.", failed: "Couldn't load replies." }
        : { tab: "返信", empty: "まだ返信はありません", failed: "返信を読み込めませんでした" };
    return en
        ? { tab: "Reactions & replies", empty: "No reactions or replies yet.", failed: "Couldn't load reactions and replies." }
        : { tab: "リアクションと返信", empty: "まだリアクションも返信もありません", failed: "リアクションと返信を読み込めませんでした" };
}

/** 自分のストーリーの足元に出す入口。0件のものは出さない。種類ごとの数が無い応答なら、合計で1つ */
export function ownReplyPills(
    locale: "ja" | "en",
    item: { replyCount?: number; reactionCount?: number; textReplyCount?: number },
): Array<{ key: "reactions" | "replies"; label: string; text: string }> {
    const en = locale === "en";
    if (typeof item.reactionCount !== "number") {
        const n = item.replyCount ?? 0;
        return n > 0 ? [{
            key: "reactions",
            label: en ? "Reactions and replies" : "届いたリアクションと返信を見る",
            text: en ? `${n} reaction${n === 1 ? "" : "s"} & repl${n === 1 ? "y" : "ies"}` : `リアクションと返信 ${n}件`,
        }] : [];
    }
    const r = item.reactionCount;
    const t = item.textReplyCount ?? 0;
    return [
        ...(r > 0 ? [{ key: "reactions" as const, label: en ? "Reactions" : "届いたリアクションを見る", text: en ? `${r} reaction${r === 1 ? "" : "s"}` : `リアクション ${r}` }] : []),
        ...(t > 0 ? [{ key: "replies" as const, label: en ? "Replies" : "届いた返信を見る", text: en ? `${t} repl${t === 1 ? "y" : "ies"}` : `返信 ${t}` }] : []),
    ];
}

/** 返信を送れなかったときの文（iOS と同じ）。横に「もう一度送る」を出す */
export function replyFailedMessage(locale: "ja" | "en"): string {
    return locale === "en" ? "Couldn't send your reply" : "返信を送れませんでした";
}

/** 操作シートの「〇〇 をブロック」。名前が無いときは「この人をブロック」（iOS と同じ） */
export function blockLabel(locale: "ja" | "en", name: string | null | undefined): string {
    const n = name?.trim();
    if (locale === "en") return n ? `Block ${n}` : "Block this person";
    return n ? `${n} をブロック` : "この人をブロック";
}

/** 返信欄の読み上げの名前「〇〇 さんに返信」（iOS と同じ） */
export function replyLabel(locale: "ja" | "en", name: string | null | undefined): string {
    const n = name?.trim();
    if (locale === "en") return n ? `Reply to ${n}` : "Reply to this story";
    return n ? `${n} さんに返信` : "このストーリーに返信";
}

/**
 * 写真にしたストーリーを消すときの説明（2026-11-11 判断）。写真のいいね・コメントがあれば数を添える。
 * 「捨てる」は使わない（何が起きるかで言う）
 */
export function keptDeleteDescription(locale: "ja" | "en", counts: { likes: number; comments: number } | null): string {
    const head = locale === "en"
        ? "You made a photo from this story. Choose whether to delete the photo too. This can't be undone."
        : "このストーリーから写真を作っています。写真も一緒に消すか選んでください。この操作は取り消せません。";
    if (!counts || (counts.likes === 0 && counts.comments === 0)) return head;
    const parts = locale === "en"
        ? [counts.likes > 0 ? `${counts.likes} like${counts.likes === 1 ? "" : "s"}` : "", counts.comments > 0 ? `${counts.comments} comment${counts.comments === 1 ? "" : "s"}` : ""]
        : [counts.likes > 0 ? `いいね ${counts.likes}` : "", counts.comments > 0 ? `コメント ${counts.comments}` : ""];
    const list = parts.filter(Boolean).join(locale === "en" ? " and " : "、");
    return locale === "en"
        ? `${head} Deleting the photo also removes its ${list}.`
        : `${head}写真を消すと、${list} も消えます。`;
}
