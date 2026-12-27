"use client";

import { usableRows } from "../../../lib/utils/apiRows";
import { seekWhenReady } from "../../../lib/utils/mediaSeek";
import { safeSongPreviewUrl } from "../../../lib/utils/mediaHosts";
import { dropCachedPhoto } from "../../../lib/utils/photoCache";
import { publicImageUrl } from "@/lib/utils/seo";
import React, { useCallback, useEffect, useRef, useState } from "react";
import { lockBodyScroll, unlockBodyScroll } from "@/lib/utils/scrollLock";
import { ArrowPathIcon, CheckIcon, ChevronLeftIcon, ChevronRightIcon, EyeIcon, FlagIcon, HeartIcon, NoSymbolIcon, PaperAirplaneIcon, PauseIcon, PhotoIcon, PlayIcon, SpeakerWaveIcon, SpeakerXMarkIcon, TrashIcon, ChatBubbleOvalLeftIcon, MapPinIcon, XMarkIcon } from "@heroicons/react/24/outline";
import { FIELD } from "../fieldStyles";
import MoreMenu, { type MoreMenuItem } from "../MoreMenu";
import ConfirmSheet from "../ConfirmSheet";
import SendError from "../SendError";
import { ErrorState } from "../StateViews";
import { BTN_FILL, BTN_LINE } from "../buttonStyles";
import StoryInsights, { type InsightsTab } from "./StoryInsights";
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
import { LONG_PRESS_MS, wasShortTap, type PressPoint } from "@/lib/utils/tap";
import { swipeDirection, verticalSwipeDirection } from "@/lib/utils/swipe";
import { STORY_REACTIONS, type StoryReply } from "@/lib/stories";
import StoryTextOverlay from "./StoryTextOverlay";
import { useMediaBox } from "@/lib/hooks/useMediaBox";
import { fetchImageBytes } from "@/lib/utils/imageBytes";
import { songStartSec } from "@/lib/utils/songStart";
import { useIsWide } from "@/lib/hooks/useIsWide";

/** 返信の本文の上限。**サーバーの `TEXT_MAX` と対**（api-user/src/storyReplies.ts）。
 *  画面だけ緩いと、打てるのに保存で黙って切られる */
const STORY_REPLY_MAX = 200;
/**
 * 「残す」ときに一緒に送る、一覧用のサムネ・代表色・ぼかし。
 *
 * 写真のアップロード画面と**同じ道具**（`lib/utils/image.ts`）を使う
 * ——同じものを二度作らない。作れなかったら空を返す（残す方は進める）。
 */
async function buildKeepThumb(src: string): Promise<{ fields: Record<string, string>; thumbKey?: string }> {
    const [{ createThumbnail, extractDominantColor, createBlurPlaceholder }, { userFetch }] = await Promise.all([
        import("../../../lib/utils/image"),
        import("../../../lib/utils/api"),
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
    const presign = await userFetch("/upload/presigned-url", {
        method: "POST",
        body: JSON.stringify({ fileName: thumb.name, fileType: thumb.type, fileSize: thumb.size }),
    });
    if (!presign.ok) return { fields };
    const t = await presign.json() as { presignedUrl: string; publicUrl: string; key?: string; contentType?: string };
    const put = await fetch(t.presignedUrl, {
        method: "PUT",
        body: thumb,
        // 署名した種別で送る（違うと S3 が 403）。`max-age` は写真と揃える
        headers: { "Content-Type": t.contentType ?? thumb.type, "Cache-Control": "max-age=31536000" },
    });
    // **上げ切れなかったら URL を送らない。** 送ると、一覧が存在しない
    // ファイルを指して**割れた画像**が並ぶ（サムネ無しより悪い）
    if (!put.ok) return { fields };
    fields.thumbUrl = t.publicUrl;
    // **キーを控える。** `/keep` が通らなかったら S3 の孤児になる
    // （上げた実体を指す行がどこにも無い＝どの削除経路からも辿れない）。
    // 同じことをする既存の2経路——`app/user/upload` の `reservedThumbKey` と
    // `StoriesBar` の `uploadedKey`——は両方とも後始末を持っている。
    return { fields, thumbKey: typeof t.key === "string" ? t.key : undefined };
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

type Props = {
    groups: StoryGroup[];
    initialGroupIndex: number;
    /**
     * 最初に出す1枚（その束の中の添字）。省略時は先頭。アーカイブの
     * グリッドで押した1枚から始めるために要る——先頭からしか始められないと、
     * 30枚目を見るのに29回送ることになる
     */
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
     * 返信一覧からブロックした。**親はストーリーの一覧を取り直すこと。**
     *
     * サーバーは `GET /stories` でブロック両向きを除外する
     * （`api-user/src/stories.ts` の `hiddenUserIds`）が、`StoriesBar` が
     * 取り直すのは**マウント時と `isAuthenticated` の変化時だけ**。
     * 伝えないと、ブロックした相手のリングがバーに残り、開いて再生できる。
     *
     * **プロフィール経由のブロックでは起きない**——あちらはギャラリーへ
     * 戻る時点で `StoriesBar` が再マウントされて取り直すので、直さなくても
     * 症状が出ない。**症状が出る唯一の経路がこちら**、という非対称は
     * フォローの一覧でまったく同じ形を踏んだばかり。
     *
     * （再マウントの根拠は**配置**——`StoriesBar` を描くのは
     *   `GalleryPageClient` だけ、それを描くのは `app/page.tsx`（`/`）だけ。
     *   プロフィールは `/users/<id>` か `/users?id=` で別ルート。
     *   **実ブラウザでは測っていない**）
     */
    onBlocked?: (userId: string) => void;
    onClose: () => void;
};

export default function StoryViewer({ groups, initialGroupIndex, initialItemIndex = 0, locale, ownUserId, isAuthenticated, onSeen, onDelete, onBlocked, onClose }: Props) {
    const [g, setG] = useState(initialGroupIndex);
    const [i, setI] = useState(initialItemIndex);
    // 動画の進捗は **DOM に直接書く**（下の rAF ループ）。
    // state 経由にしていた頃は timeupdate（仕様上ブラウザ任せ・実測 250ms
    // 間隔）でしか動かず、120ms の transition で補間しても線が
    // 「進んでは止まり」を繰り返して見えた。しかも更新のたびにビューア全体が
    // 再描画されていた。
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
     * 反応の一覧（モック09 の状態例「リアクション・閲覧者リスト」）。
     * **シートは1枚で、タブで切り替える**——以前は「閲覧者」と「届いた返信」で
     * 別々のシートが2枚在り、同じ形の入れ物を2回書いていた。
     * `null` は閉じている。
     *
     * **「リアクション」と「返信」は分ける**（iOS と同じ・journey.photo-ios#780）。サーバーは1つの文書に
     * 両方を入れて返すので、画面で分ける（`splitStoryReplies`）。
     * ⚠️ 種類ごとの数（`reactionCount`）が無い応答のときだけ、合計の `replyCount` で
     * 「リアクションと返信」を1つに出す（`repliesSplit`）。`"reactions"` の中身はそのとき両方
     */
    const [insights, setInsights] = useState<null | InsightsTab>(null);
    const viewersOpen = insights !== null;
    const [confirmDelete, setConfirmDelete] = useState(false);
    const [deleting, setDeleting] = useState(false);
    /**
     * 「…」の一覧。一時停止、音、文字の出し入れ、
     * 〇〇 をブロック、通報するを、右上の1つの入口にまとめる
     */
    const [menuOpen, setMenuOpen] = useState(false);
    const [reportOpen, setReportOpen] = useState(false);
    /**
     * 写真の上の文字を伏せる（モック⑦「テキストを非表示」。画面の名前は iOS と同じ「文字を隠す」）。**写真そのものを
     * 見たいとき**のための表示設定なので、ストーリーを送っても保ったままにする
     * （1枚ごとに戻すと、押し直しが要る）。端末には覚えさせない
     */
    const [textsHidden, setTextsHidden] = useState(false);
    const menuBtnRef = useRef<HTMLButtonElement | null>(null);
    /** PC は写真の右に操作の列を置く。反応の一覧とリアクションの出し方もここで変わる */
    const wide = useIsWide();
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
    /**
     * 絵文字の列を出しているか（モック⑥: 帯は入力と ♡ と ➤ の1段で、
     * 絵文字は出ていない）。**フォーカスが外れても畳まない**——触れた瞬間に
     * 消えると、その絵文字を押せない
     */
    const [replyOpen, setReplyOpen] = useState(false);
    // 届いたリアクション・返信（投稿者だけ）
    const [replies, setReplies] = useState<StoryReply[] | null>(null);
    const [repliesError, setRepliesError] = useState(false);
    const [repliesRetry, setRepliesRetry] = useState(0);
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
    // 非同期の中から「今どれを表示しているか」を見るための控え。
    // state を閉じ込めると送信を始めた時点の値になる
    const itemIdRef = useRef<string | undefined>(item?.id);
    itemIdRef.current = item?.id;
    /**
     * 返信の帯を出すか。
     *
     * **投稿者が「返信を受け付ける」を切っていたら出さない**（`allowReplies`。
     * 無い＝受ける＝この列が生まれる前の投稿）。押しても 403 が返るだけの
     * 欄を置かないため——断るのはサーバー（`postStoryReply`）で、
     * ここは入口を出さないだけ。**画面側だけの防御にしない。**
     */
    const showReplyBar = !isOwnStory && isAuthenticated && item?.allowReplies !== false;
    // 表示したストーリーを既読にする（端末側）
    useEffect(() => {
        if (item) onSeen(item.id);
    }, [item, onSeen]);

    // 票の失敗の文言は、そのストーリーを離れたら消す
    useEffect(() => { setVoteError(null); }, [item?.id]);

    /** いま表示しているストーリーの票の状態（この画面で入れたぶんが優先） */
    const voteState = item ? (votes[item.id] ?? item.vote) : undefined;

    /**
     * 2択に票を入れる。**サーバーが断る条件（自分のもの・ブロック・
     * 追っていない相手・投票済み）は画面で繰り返さない**——入口を出すかどうか
     * だけをここで決め（`onVote` を渡すのは他人のストーリー・ログイン済み）、
     * 断るのは `voteStory`。
     */
    const handleVote = useCallback(async (_index: number, choice: StoryVoteChoice) => {
        // **アーカイブ（`archivedAt` あり＝ハイライトから開いた）には入れない。**
        // サーバーは期限切れに 404 を返すので、口を出すと押しても効かない的になる
        if (!item || isOwnStory || !isAuthenticated || voting || item.archivedAt) return;
        const target = item.id;
        setVoting(true);
        setVoteError(null);
        const fallback = locale === "en" ? "Couldn't send your vote. Tap it again." : "投票を送れませんでした。もう一度押してください。";
        try {
            const { userFetch, readApiError } = await import("../../../lib/utils/api");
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
                const { userFetch } = await import("../../../lib/utils/api");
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
     * 引き直すための世代。**前回が失敗していたときだけ**進める
     * （開き直したときと「もう一度読み込む」）。見た人の数は一覧を開く前の
     * 札に出るので取得は先に走る＝毎回引き直すと成功した回まで往復が増える。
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

    const retryViewers = useCallback(() => {
        setViewers(null);
        setViewersError(false);
        setViewersRetry((n) => n + 1);
    }, []);
    /** 反応の一覧を開く。見た人を読めていなかったら、開くときに引き直す（返信の一覧は開くたびに読む） */
    const openInsights = useCallback((tab: InsightsTab) => {
        if (viewersError) retryViewers();
        setInsights(tab);
    }, [viewersError, retryViewers]);

    useEffect(() => {
        // **アーカイブ（`archivedAt` あり）では引かない。** サーバーは期限切れに
        // 必ず 0 人を返す（他人の名前は期限とともに消える側）ので、往復が
        // 1枚ごとに1本増えるだけ（同時実行はアカウント全体で10）
        if (!item || !isOwnStory || item.archivedAt) return;
        // 中断ガード。ストーリーは左右で次々に切り替わるので、前のストーリーの
        // 応答が後から届く。無かった頃は**別のストーリーの閲覧者数と名前**が
        // 出ていた（「誰が見たか」は見せ方として敏感な情報なので、
        // 取り違えたまま出すのは特に良くない）。
        // 同じファイルの閲覧報告の effect には既にこの形が入っている。
        let aborted = false;
        void (async () => {
            try {
                const { userFetch } = await import("../../../lib/utils/api");
                const res = await userFetch(`/stories/${encodeURIComponent(item.id)}/viewers`);
                if (aborted) return;
                if (res.ok) {
                    const data = await res.json() as { viewers?: ViewerEntry[] };
                    if (aborted) return;
                    const rows = usableRows<ViewerEntry>(data.viewers, "GET /stories/{id}/viewers");
                    if (!rows) {
                        // **配列でない応答を「まだ見た人はいません」にしない**
                        // （下の else と同じ SW-b8）。`?? []` にしていたので
                        // 0人と同じ見た目になっていた。`viewers` は `null` の
                        // まま。**「取得中（…）」との区別は `viewersError` に持たせた**
                        // （数字を出す2か所が読む。記号には差し替えない——下を見よ）
                        // ——一度「`viewersError` が持つ」と書いたが、その時点では
                        // 数字を出す2か所が `viewersError` を読んでおらず、
                        // 失敗しても "…" のままだった（コメントだけが嘘をついていた）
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
    // 写真そのものが取れなかったストーリー（削除・期限切れの掃除の直後、
    // `uploads/` の 403 など）。理由と次の一手（もう一度読み込む、次のストーリーを
    // 見る）を出し、**進み具合は止める**——読んでいる途中で次へ送られると押せない。
    //
    // **動画は飛ばす。** 読み込めなかった動画は `onEnded` が来ないので、
    // `onError={goNext}` を外すと固まる。
    const [mediaError, setMediaError] = useState(false);
    // BGM の頭出し判定用（「再生し直しで値が変わったか」を見る）
    const lastReplayRef = useRef(0);
    const lastAudioItemRef = useRef<string | null>(null);
    /** いまの一時停止が「自動再生を断られた」せいか（送ったら解く） */
    const pausedByAutoplayRef = useRef(false);
    /** 同じことを画面にも出す（動画の下の「動画を再生する」） */
    const [autoplayBlocked, setAutoplayBlocked] = useState(false);
    /** 止まっているか（タップの処理から読む。`frozen` はこの下で決まる） */
    const frozenRef = useRef(false);

    /**
     * 音の入り切り。**要素の muted はタップの中で直接書く。**
     * 状態だけ変えて effect に任せると、書き換えがタップの処理の外に出る
     * ——iOS は操作の外で消音を外した再生中のメディアを止める。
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
    // **入るたびに下ろす。** 「止める印」を足したら「入るたびに下ろす」も
    // 一緒に書く（台帳の型0の派生）——下ろさないと、1枚失敗しただけで
    // 以降のストーリーが全部「読み込めません」になる。
    // `replay` も見るのは、左タップ（`restart`）で同じ1枚を読み直せるように。
    // deps は `item?.id`——同じファイルの確認シートのリセット（`[item?.id]`）と
    // 揃える。`groups` を作り直す実装が入ったとき、オブジェクト同一性で
    // 見ていると失敗表示が毎回リトライで点滅する
    useEffect(() => { setMediaError(false); }, [item?.id, replay]);

    /** 進捗バーを 0 に戻す（DOM 直書きなので state のリセットは無い） */
    const resetProgressBar = useCallback(() => {
        const bar = progressBarRef.current;
        if (bar) bar.style.transform = "translateX(-100%)";
    }, []);

    // 動画の進捗を毎フレーム書く。
    //
    // currentTime を毎フレーム読んで transform を直接書けば、画面の
    // リフレッシュレートで滑らかに動く。React の state を経由しないので、
    // ビューア全体の再描画も起きない。
    // 一時停止（長押し）中は currentTime が進まないので、バーも自然に止まる。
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
     * 直前の操作を「払った」として処理したか。
     *
     * **`pressRef` を捨てるだけでは止まらない。** `wasShortTap` は
     * 押し始めの点が無いとき **`true`（従来どおり動かす）** を返す仕様なので、
     * 払ったあとに必ず来る `click` が素通りする——実測では、左へ払って
     * 次へ進んだ直後に**左のタップ領域の `click` が前へ戻し**、その場に
     * 留まって見えた（上へ払ったときは、戻った先でストーリーが変わり
     * 「…」が閉じた）。押し始めで毎回 false に戻す。
     */
    const swipedRef = useRef(false);

    /**
     * 押した直後か。短く押して前後へ進むたびに「止めています」が一瞬出ると、
     * 写真の下がちらつく。長押しと言えるだけ押してから出す
     */
    const [pressing, setPressing] = useState(false);
    const pausedRef = useRef(false);
    useEffect(() => {
        if (!pressing) return;
        const id = window.setTimeout(() => setPressing(false), LONG_PRESS_MS);
        return () => window.clearTimeout(id);
    }, [pressing]);

    const onZonePointerDown = useCallback((e: React.PointerEvent) => {
        // 前から止めていたなら、押しても「再開する」を引っ込めない
        setPressing(!pausedRef.current);
        pressRef.current = { t: Date.now(), x: e.clientX, y: e.clientY };
        swipedRef.current = false;
        setPaused((prev) => { pressPausedRef.current = !prev; return true; });
    }, []);

    /**
     * 指を離した。長押しで止めたときだけ再開する。
     *
     * **払った向きで振り分ける**（モック⑤「ジェスチャー操作」）:
     * 左右で前後のストーリー、下で閉じる、上で「…」の一覧。
     * 払ったと決めたら `pressRef` を捨てる——残すと、このあと必ず来る
     * `click` が「短いタップ」と読んで**送りが二重に効く**。
     */
    const onZonePointerUp = useCallback((e: React.PointerEvent) => {
        setPressing(false);
        if (pressPausedRef.current) {
            pressPausedRef.current = false;
            setPaused(false);
        }
        const p = pressRef.current;
        if (!p) return;
        const dx = e.clientX - p.x;
        const dy = e.clientY - p.y;
        const swiped = () => { swipedRef.current = true; pressRef.current = null; };
        const vertical = verticalSwipeDirection(dx, dy);
        if (vertical === 1) { swiped(); onClose(); return; }
        // 「…」を押したのと同じ（開き方とフォーカスの戻し先を2通り持たない）
        if (vertical === -1) { swiped(); menuBtnRef.current?.click(); return; }
        const horizontal = swipeDirection(dx, dy);
        if (horizontal === 1) { swiped(); goNext(); return; }
        if (horizontal === -1) { swiped(); goPrev(); }
    }, [onClose, goNext, goPrev]);

    /**
     * ブラウザが指の動きを取った（`pointercancel`）。長押しで止めていたなら
     * 再開し、押し始めを捨てる（この後の `pointerleave` で払いと読ませない）。
     */
    const onZonePointerCancel = useCallback(() => {
        setPressing(false);
        if (pressPausedRef.current) {
            pressPausedRef.current = false;
            setPaused(false);
        }
        pressRef.current = null;
    }, []);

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
     * **「動きを減らす」設定なら、最初から止めて出す。**
     * 自動送りは「勝手に進む動き」そのもので、読む速さも人によって違う。
     * ただし **`animation: none` にはしない**——画像の送りはこの CSS
     * アニメーションの `onAnimationEnd` が駆動しているので、消すと
     * **二度と進まなくなる**。止めるのは再生状態だけにして、進む手段
     * （タップ・→・停止ボタン）は残す。
     * 設定を切り替えても地図と同じく開き直すまでは追随しない（初期値のみ）。
     */
    const [paused, setPaused] = useState(() =>
        typeof window !== "undefined" && typeof window.matchMedia === "function"
        && window.matchMedia("(prefers-reduced-motion: reduce)").matches);
    pausedRef.current = paused;
    // **入力中・送信中・シートを開いている間は進めない。** 打っている途中で
    // 次へ送られると、書いた相手と違う人に届く（Instagram も入力中は止まる）。
    // **`replySending` を入れ忘れていた**——絵文字を押した時点で入力欄に
    // フォーカスは無いので `replyFocused` は効かず、応答が返るまでの間に
    // 表示が次へ移ると「送りました」が**次の人の画面**に出ていた。
    /**
     * 🔴 **絵が出るまで、時間を進めない。**
     *
     * owner の報告:「ストーリーが3秒目くらいまで、真っ黒になる」。
     *
     * 原因は2つ重なっている:
     *
     *   1. **ストーリーは `src` しか持たない**（`api-user/src/stories.ts`）。
     *      写真はサムネ・下地色・ぼかしを持つのに、ストーリーは原寸1枚だけ
     *      ——落とし終わるまで**出せるものが何も無い**ので黒くなる
     *   2. 進捗の CSS アニメーションは**マウントで走り出す**ので、
     *      落としている間も 5秒のうちの時間が減る
     *
     * 2 の方を直す。**読み込みが済むまで凍らせる**ので、絵が出てから
     * まるまる表示時間が使える（`frozen` は一時停止と同じ道具で、
     * 動画の `pause()` にもそのまま効く）。
     *
     * `mediaError`（写真を読めなかった）の間も進めない。画面に「もう一度
     * 読み込む」と「次のストーリーを見る」が出ていて、押して進める
     * （2026-12-26 まではボタンが無かったので、進ませて固まるのを防いでいた）。
     */
    /**
     * 🔴 **「まだ」へ戻すのに effect を使わない。**
     *
     * 一度 `useEffect(() => setMediaReady(false), [item?.id])` で書いたが、
     * **ref のコールバックは effect より先に走る**ので、控えにある画像を
     * ref が「読み終わっている」と拾った直後に effect が false へ戻し、
     * **永久に止まった**（テストが捕まえた）。
     *
     * 「どれが読み終わったか」を持てば、リセットそのものが要らない。
     */
    const [readyKey, setReadyKey] = useState<string | null>(null);
    const mediaKey = `${item?.id ?? ""}-${replay}`;
    const mediaReady = readyKey === mediaKey;
    const setMediaReady = useCallback((on: boolean) => { setReadyKey(on ? mediaKey : null); }, [mediaKey]);

    /**
     * 🔴 **`onLoad` だけでは足りない。**
     *
     * 控えにある画像（2枚目以降は `goNext` の手前で先読みしている）は
     * **React がハンドラを付ける前に読み終わっている**ことがある。
     * そのとき `onLoad` は飛ばないので、**待つようにしたぶん永久に止まる**
     * ——「3秒黒い」を直して「進まない」を作ることになる。
     *
     * このリポジトリは同じ形を2度踏んでいる（`fa640312`・`24f9df2c`）。
     * 答えも同じで、**ref が付いた時点の `complete` を見る**。
     *
     * `naturalWidth === 0` は「読み終わったが絵が無い」＝失敗。
     * ストーリーの `<img>` は `srcset` を持たないので、
     * `24f9df2c`（密度で割って 0 に丸まる）の罠には当たらない。
     */
    // 文字を**絵の上**の同じ場所に載せるために、絵が実際に描かれている
    // 矩形を測る（`object-contain` なので端末の縦横比で余白が変わる）
    const mediaAreaRef = useRef<HTMLDivElement | null>(null);
    const { attach: attachMediaBox, box: mediaBox, measure: measureMediaBox } = useMediaBox(mediaAreaRef);

    /**
     * 写真や動画の横÷縦。**写真の置き場所の高さを、幅いっぱいに出したときの高さで止める**
     * ために要る——止めないと、横長の写真の下が大きく空き、撮影地と返信が写真から離れる。
     * どの1枚の値かも持つ（`readyKey` と同じ理由。次の1枚に前の比を当てない）
     */
    const [measured, setMeasured] = useState<{ id: string; ratio: number } | null>(null);
    const itemId = item?.id;
    const noteRatio = useCallback((w: number, h: number) => {
        if (itemId && w > 0 && h > 0) setMeasured({ id: itemId, ratio: w / h });
    }, [itemId]);
    const ratio = measured && measured.id === itemId ? measured.ratio : null;

    const attachMedia = useCallback((img: HTMLImageElement | null) => {
        attachMediaBox(img);
        if (!img?.complete) return;
        if (img.naturalWidth === 0) setMediaError(true);
        else { noteRatio(img.naturalWidth, img.naturalHeight); setMediaReady(true); }
    }, [setMediaReady, attachMediaBox, noteRatio]);

    /** 動画も同じ（`readyState >= HAVE_CURRENT_DATA` なら最初の絵は出せる） */
    const attachVideo = useCallback((v: HTMLVideoElement | null) => {
        videoRef.current = v;
        attachMediaBox(v);
        if (v && v.readyState >= 1) noteRatio(v.videoWidth, v.videoHeight);
        if (v && v.readyState >= 2) setMediaReady(true);
    }, [setMediaReady, attachMediaBox, noteRatio]);

    const frozen = paused || viewersOpen || confirmDelete || repliesOpen || replyFocused || replySending || keeping
        || voting
        // 「…」・通報の間も進めない（開いたときと押したときで対象がずれる）
        || menuOpen || reportOpen
        || !mediaReady;
    frozenRef.current = frozen;
    // 自分で再開したら「自動再生を断られた」印は消す（そのあと自分で止めた
    // 一時停止を、送ったときに解いてしまわないように）
    useEffect(() => {
        if (!paused) { pausedByAutoplayRef.current = false; setAutoplayBlocked(false); }
    }, [paused]);

    // 画像の進捗は CSS アニメーション（60fps・再描画なし）が駆動し、
    // 完了は onAnimationEnd で検知する。動画は下の onTimeUpdate で進捗を更新。

    // 一時停止/再開を動画にも反映
    useEffect(() => {
        const v = videoRef.current;
        if (!v) return;
        if (frozen) v.pause();
        else void v.play()?.catch?.((err: unknown) => {
            // **iOS が音ありの自動再生を断ったら、消音で鳴らし直す。**
            // 断られたまま握りつぶすと、動画は最初のコマで止まり、`onEnded` が
            // 来ないので先へ進まない（進行バーも止まる）。消音にすると
            // スピーカーの表示も「消音」に揃う（音が出ていないのに「オン」の
            // 見た目を残さない）。消音でも断られたら（低電力モード）一時停止
            // にして「動画を再生する」を出す——押せばその操作の中で鳴らせる。
            const notAllowed = (e: unknown) => (e as { name?: string } | null)?.name === "NotAllowedError";
            if (!notAllowed(err)) return;
            // 一時停止は「断られた」ときだけ。鳴らし直しの途中でシートを開いた・
            // 送った（`AbortError`）ときまで止めると、閉じても送っても止まったまま残る
            const blocked = () => { pausedByAutoplayRef.current = true; setAutoplayBlocked(true); setPaused(true); };
            if (!v.muted) {
                v.muted = true;
                setMuted(true);
                void v.play().catch((e2: unknown) => { if (notAllowed(e2)) blocked(); });
            } else {
                blocked();
            }
        });
    }, [frozen, item]);

    /**
     * 再開する。**鳴らすのはこのタップの中で。** 自動再生を断られて止めた
     * （低電力モード）あとは、操作の中の play() しか通らない
     */
    const resume = useCallback(() => {
        setPaused(false);
        void videoRef.current?.play()?.catch?.(() => { /* 下の effect に任せる */ });
        if (itemHasSongRef.current) void audioRef.current?.play()?.catch?.(() => { /* 同上 */ });
    }, []);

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
        // **送り先を先に控える。** 送っている間に次へ送られても、
        // 応答を書き戻す相手を間違えない。
        // **書き戻す側も見る**（下の `stillHere`）——`frozen` は自動送りしか
        // 止めないので、手で矢印を押されれば表示は変わる。そのときに
        // 「送りました」を出すと、**送っていない人の画面に手応えが出る**
        const target = item.id;
        const stillHere = () => itemIdRef.current === target;
        try {
            const { userFetch } = await import("../../../lib/utils/api");
            const { readApiError } = await import("../../../lib/utils/api");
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
            const { sessionErrorMessage } = await import("../../../lib/utils/api");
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
        setRepliesError(false);   // 読み直す間は骨組みを出す（前の失敗を残さない）
        void (async () => {
            try {
                const { userFetch } = await import("../../../lib/utils/api");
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
    }, [repliesOpen, item, isOwnStory, repliesRetry]);

    /**
     * このストーリーをギャラリーに残す。
     *
     * **できるのは下書きの写真**なので、そのまま検索に出ることはない。
     * 残したあとは編集画面（撮影地・題を入れて公開する）へ誘う。
     */
    const keepToGallery = useCallback(async () => {
        if (!item || keeping) return;
        setKeeping(true);
        setKeepError(null);
        const target = item.id;
        // 送信中に手で次へ進められても、手応えを別の1枚に出さない（返信と同じ）
        const stillHere = () => itemIdRef.current === target;
        // **`/keep` が通らなかったら、上げたサムネを捨てる。**
        // 残すと S3 の孤児になる（指す行がどこにも無い＝どの削除経路からも
        // 辿れない）。しかも枚数上限・期限切れ・通信断はどれも押し直せる
        // 失敗なので、**押すたびに1個ずつ増える**。同じことをする
        // `app/user/upload`（`reservedThumbKey`）と `StoriesBar`
        // （`uploadedKey`）は両方とも後始末を持っている——ここだけ無かった。
        // **`finally` に置く。** 応答を読む前に投げる経路（通信断・
        // セッション切れ）が `catch` に飛ぶので、`!res.ok` の枝だけでは足りない。
        let thumbKey: string | undefined;
        let thumbUsed = false;
        try {
            const { userFetch, readApiError } = await import("../../../lib/utils/api");
            // **一覧用のサムネを作って一緒に送る。**
            // 送らないと、公開したときホームの一覧が**1440px の原寸**を読む
            // （普通のアップロードは端末側で 512px の WebP を作って送る）。
            // 補う `generate-thumbnails.js` はビルド時にしか走らないので、
            // `REBUILD_DISPATCH_TOKEN` が未設定の本番では**最大7日**
            // ——訪問者全員が毎回その差を払う。
            // **失敗しても残す方は進める**（サムネは無くても写真は作れる。
            // 次のビルドが補う）。画像はいま画面に出ているのでブラウザの
            // 控えから取れる
            const extra = await buildKeepThumb(item.src).catch(() => ({ fields: {} as Record<string, string> }));
            thumbKey = (extra as { thumbKey?: string }).thumbKey;
            const res = await userFetch(`/stories/${encodeURIComponent(target)}/keep`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(extra.fields),
            });
            if (!res.ok) {
                const msg = await readApiError(res, keepFailedMessage(locale));
                if (stillHere()) setKeepError(msg);
                return;
            }
            const data = await res.json() as { photoId?: string; already?: boolean };
            // **二度押しは「使われた」に数えない。** サーバーは既に残って
            // いれば `thumbUrl` を見ないので、上げたぶんは誰にも参照されない
            thumbUsed = data.already !== true;
            if (!stillHere()) return;
            if (typeof data.photoId === "string" && data.photoId) setKeptPhotoId(data.photoId);
            else setKeepError(keepFailedMessage(locale));
        } catch (e) {
            const { sessionErrorMessage } = await import("../../../lib/utils/api");
            if (stillHere()) setKeepError(sessionErrorMessage(e) ?? (keepFailedMessage(locale)));
        } finally {
            if (thumbKey && !thumbUsed) {
                const { userFetch } = await import("../../../lib/utils/api");
                await userFetch("/upload/discard", { method: "DELETE", body: JSON.stringify({ key: thumbKey }) })
                    .catch(() => { /* 消せなくても、残す操作の結果は伝える */ });
            }
            setKeeping(false);
        }
    }, [item, keeping, locale]);

    /**
     * この人からの反応を受け取らない。
     *
     * **押せる場所を返信の一覧に置く。** サーバー側は前から入っていたが、
     * 呼ぶ画面がどこにも無く、**迷惑な返信を受けた人にできることが
     * 退会しかなかった**（`block.ts` が「やり取りの口を持つ以上の最低限」と
     * 書いている当のもの）。困っているのは返信を読んでいる人なので、
     * その場に置くのがいちばん短い。
     */
    const blockSender = useCallback(async (uid: string): Promise<boolean> => {
        if (!uid || blocking) return false;
        setBlocking(uid);
        setBlockError(null);
        try {
            const { userFetch } = await import("../../../lib/utils/api");
            const res = await userFetch(`/users/${encodeURIComponent(uid)}/block`, { method: "POST" });
            // **効いたときだけ画面を変える。** 失敗を成功に見せると、
            // 「押したのにまた届く」で二度目の落胆になる
            if (res.ok) {
                setBlockedIds((prev) => new Set(prev).add(uid));
                // **サーバーは両向きのフォローを切る**（`block.ts`）。
                // ここを呼ばないと、共有しているフォロー中の一覧が古いまま
                // ——**ギャラリーのフォロー中フィードにブロックした相手の
                // 写真が出続ける**（この画面はギャラリーの上に重なって
                // 開くので、閉じても再マウントされない＝取り直す契機が無い）。
                // プロフィール経由のブロックだけ直して、こちらを忘れていた
                const { noteFollowSevered } = await import("../../../lib/hooks/useFollow");
                noteFollowSevered(uid);
                // ストーリーのバーも取り直させる（doc を見よ）
                onBlocked?.(uid);
                return true;
            } else {
                // **失敗を無言にしない。** プロフィール側は理由を出すのに、
                // ここだけ押しても何も起きないように見えていた。
                //
                // **トーストは使わない。** `useToast` は Provider が無いと
                // 投げるので、この部品に持たせると**単体で描けなくなる**
                // （実際 7ファイル・68件が落ちた）。同じファイルの
                // `replyError` と同じ形——押したボタンの近くに1行出す
                const { readApiError } = await import("../../../lib/utils/api");
                setBlockError(await readApiError(res, locale === "en" ? "Couldn't block" : "ブロックできませんでした"));
            }
        } catch {
            setBlockError(locale === "en" ? "Couldn't block" : "ブロックできませんでした");
        } finally {
            setBlocking(null);
        }
        return false;
    }, [blocking, onBlocked, locale]);

    /**
     * 「〇〇 をブロックする」。ブロックする操作で、
     * **効いたらこの画面を閉じる**——閉じないと、いま非表示にした相手の
     * ストーリーがそのまま目の前に残る（バーの取り直しは親がやる）。
     */
    const hideAuthor = useCallback(async () => {
        if (!group?.userId) return;
        // 効かなかった理由は写真の下に出る（`blockError`）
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
                const { publicFetch } = await import("../../../lib/utils/api");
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

    // Escで閉じる / 矢印キーで移動。
    //
    // シートが開いているときは矢印で送らない。以前は送れてしまい、
    // 「削除しますか」を出したまま → を押すと、背後のストーリーだけが
    // 次に進んで、そのまま「削除」を押すと**別のストーリーが消えた**
    // （しかも成功トーストが出る。元に戻せない）。
    // Esc も同じで、シートを閉じずにビューア全体を閉じていた
    // （他の確認ダイアログと逆の挙動）。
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
            // 確認の窓と「…」は自分で Escape を聞く（削除している間は閉じない、もあちらが決める）
            if (confirmDelete || menuOpen) return;
            if (viewersOpen) {
                if (e.key === "Escape") setInsights(null);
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
    }, [onClose, goNext, goPrev, confirmDelete, viewersOpen, menuOpen, reportOpen]);

    // **Tab を中に閉じ込める。** `aria-modal="true"` を付けた8つのうち、
    // ここと StoriesBar の投稿プレビューだけ管理が無かった。全画面
    // （`fixed inset-0 z-[90]`）の裏にはギャラリーの写真リンクが全部あるので、
    // Tab を押すと見えないところへフォーカスが出ていく。
    //
    // 最初に当てるのは**閉じるボタン**。DOM 順の先頭は音量やゴミ箱で、
    // ゴミ箱は確認シートが挟まるとはいえ破壊的な操作なので先頭にしない。
    //
    // 戻り先は既定（開いた瞬間の要素＝押したリングのボタン）。リングは
    // ビューアを開いても消えないので、そのままで戻る。
    const rootRef = useRef<HTMLDivElement | null>(null);
    const closeBtnRef = useRef<HTMLButtonElement | null>(null);
    useFocusTrap(true, rootRef, undefined, closeBtnRef);

    // 表示中のストーリーが変わったら確認シートと通報を閉じる（「…」の間は進まない）。
    // 開いたときの対象と、押したときの対象がずれないようにする
    // （「報告」も同じ理由。別のストーリーを報告してしまう）。
    useEffect(() => { setConfirmDelete(false); setReportOpen(false); }, [item?.id]);

    // 背景スクロールロック。**共通の実装に寄せた**（`lib/utils/scrollLock.ts`）。
    // ここは `overflow: hidden` だけの自前実装で、あちらのコメントが
    // 「それでは iOS Safari や内蔵ブラウザで止まらない」と書いている方式
    // そのものだった。位置の控え・復元も無かったので、閉じたときに別の
    // 場所にいることがある。
    // **早期 return より前に置くが、掛けるのは中身がある間だけ。**
    // 無条件で掛けていたので、`groups` が入れ替わって表示対象が消えた
    // ときに「何も描かないのに `position: fixed` のまま」になる
    // ——`overflow: hidden` だけだった頃は「スクロールできない」で
    // 済んでいたが、共通実装に寄せて位置を控えるようになったぶん、
    // ページ先頭へ飛んだまま固まる方に悪化していた（スマホには
    // Escape が無い）
    const showing = !!group && !!item;
    useEffect(() => {
        if (!showing) return;
        lockBodyScroll();
        return () => unlockBodyScroll();
    }, [showing]);

    if (!group || !item) return null;

    const en = locale === "en";
    /**
     * 「…」の中身。**押しても何も起きない項目は出さない**——音の無いストーリーに
     * 「音を出す」、文字の無い写真に「文字を隠す」を置かない。自分のストーリーには
     * ブロックと通報を出さず、代わりに削除を出す。
     * 音と文字の印は、押したあとの姿を表す（「音を出す」は鳴る印）。
     */
    const hasAudio = isVideo || !!item.song;
    const hasTexts = !!item.texts?.length || !!item.caption;
    /**
     * ひとことを写真の下に出すか。**文字の項目が在るときだけ隠す**——そのとき
     * `caption` は置いた文字を繋いだもので、写真の上に描かれている。
     * 投票・スタンプだけのときの `caption` は送られたひとことで、ここにしか
     * 出ない。判定はサーバー（`createStory`）と同じ1本
     */
    const showCaption = !!item.caption && !hasStoryTextItem(item.texts) && !textsHidden;
    const soundLabel = muted ? (en ? "Unmute" : "音を出す") : (en ? "Mute" : "音を消す");
    const SoundIcon = muted ? SpeakerWaveIcon : SpeakerXMarkIcon;
    const menuItems: MoreMenuItem[] = [
        {
            key: "pause",
            label: paused ? (en ? "Resume" : "再開する") : (en ? "Pause" : "一時停止する"),
            icon: paused ? PlayIcon : PauseIcon,
            onSelect: () => { if (paused) resume(); else setPaused(true); },
        },
        ...(hasAudio ? [{ key: "mute", label: soundLabel, icon: SoundIcon, onSelect: toggleMuted }] : []),
        ...(hasTexts ? [{
            key: "texts",
            label: textsHidden ? (en ? "Show text" : "文字を出す") : (en ? "Hide text" : "文字を隠す"),
            icon: LettersIcon,
            onSelect: () => setTextsHidden((v) => !v),
        }] : []),
        ...(!isOwnStory && isAuthenticated ? [{
            key: "hide",
            label: blockLabel(locale, group.displayName),
            icon: NoSymbolIcon,
            onSelect: () => { void hideAuthor(); },
        }, {
            key: "report",
            label: en ? "Report" : "通報する",
            icon: FlagIcon,
            onSelect: () => setReportOpen(true),
            danger: true,
        }] : []),
        ...(isOwnStory && onDelete ? [{
            key: "delete",
            label: en ? "Delete story" : "ストーリーを削除する",
            icon: TrashIcon,
            onSelect: () => setConfirmDelete(true),
            danger: true,
        }] : []),
    ];

    const showPlace = !!item.location && item.locationOnPhoto !== true;
    const pausedShown = paused && !pressing;
    const resumeButton = (
        <button type="button" onClick={resume} className={INFO_BTN} style={{ touchAction: "manipulation" }}>
            <PlayIcon aria-hidden="true" className="flex-none" style={{ width: 16, height: 16 }} />
            <span className="min-w-0">
                <span className="block text-sm font-semibold">{en ? "Resume" : "再開する"}</span>
                <span className="block text-xs text-text-3">{en ? "Paused" : "止めています"}</span>
            </span>
        </button>
    );
    const songName = item.song && item.songOnPhoto !== true
        ? [item.song.title, item.song.artist].filter(Boolean).join(en ? ", " : "、")
        : "";
    const hasNext = i < group.items.length - 1 || g < groups.length - 1;
    const canKeep = isOwnStory && item.mediaType !== "video" && !keptId && !isStoryShelved(item);
    /** 自分の1本で、写真の下に出す物が無い。「再開する」は「24時間で消えます」の説明の場所に出し、写真の下に段を取らない */
    const pauseInNote = canKeep && !showCaption && !showPlace && !item.song && !item.sharedPhotoId;
    const pills: Array<{ key: InsightsTab; label: string; text: string; value: string | null; icon: typeof EyeIcon }> = !isOwnStory ? [] : [
        // アーカイブでは「見た人」を出さない——必ず 0 人で、押しても何も無い
        ...(item.archivedAt ? [] : [{
            key: "viewers" as const,
            label: en ? "Open viewers" : "見た人の一覧を開く",
            text: en ? "Viewers" : "見た人",
            // 読めなかったら数を出さない。記号にも差し替えない（押せば一覧が理由を出す）
            value: viewersError ? null : viewers === null ? "..." : en ? String(viewers.length) : `${viewers.length}人`,
            icon: EyeIcon,
        }]),
        ...ownReplyPills(locale, item).map((p) => ({
            key: p.key as InsightsTab, label: p.label, text: p.text, value: String(p.count),
            icon: p.key === "replies" ? ChatBubbleOvalLeftIcon : HeartIcon,
        })),
    ];
    /** 前へ・次へ。PC は枠の外の丸いボタン、スマホは読み上げからだけ（指は写真の左右を押す） */
    const stepButton = (dir: "prev" | "next") => (
        <button
            type="button"
            onClick={dir === "prev" ? goPrev : goNext}
            aria-label={dir === "prev" ? (en ? "Previous story" : "前のストーリー") : (en ? "Next story" : "次のストーリー")}
            className={`sr-only lg:not-sr-only lg:absolute lg:top-1/2 lg:-translate-y-1/2 ${dir === "prev" ? "lg:-left-[66px]" : "lg:-right-[66px]"} lg:w-[44px] lg:h-[44px] lg:inline-flex lg:items-center lg:justify-center lg:rounded-full lg:ring-1 lg:ring-inset lg:ring-line-strong text-white lg:hover:bg-white/10 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-accent`}
            style={{ touchAction: "manipulation" }}
        >
            {dir === "prev"
                ? <ChevronLeftIcon aria-hidden="true" style={{ width: 20, height: 20 }} />
                : <ChevronRightIcon aria-hidden="true" style={{ width: 20, height: 20 }} />}
        </button>
    );
    /** 写真の左右を押す面。**`touch-action: pinch-zoom`（1本指の払いは自前で読む）。**
        `manipulation` だと縦の指の動きをブラウザがスクロールとして取り、iOS はゴムのように
        弾ませる——動き出した時点で `pointercancel` が来て `pointerup` が来ず、上下の払い
        （閉じる・「…」）が効かなかった（#5）。ピンチでの拡大は残す（弱視の人のため） */
    const zone = (side: "left" | "right") => (
        <div
            data-story-zone={side}
            className={`absolute inset-y-0 z-10 ${side === "left"
                ? "left-0 w-1/3 side:w-[calc((100%-var(--side-col))/3)]"
                : "right-0 w-2/3 side:right-[var(--side-col)] side:w-[calc((100%-var(--side-col))*2/3)]"}`}
            style={{ touchAction: "pinch-zoom", WebkitTapHighlightColor: "transparent" }}
            onClick={(e) => { if (wasTap(e)) { if (side === "left") goPrev(); else goNext(); } }}
            onPointerDown={onZonePointerDown}
            onPointerUp={onZonePointerUp}
            onPointerLeave={onZonePointerUp}
            onPointerCancel={onZonePointerCancel}
            aria-hidden="true"
        />
    );
    const reactionsOpen = wide || replyOpen;

    return (
        <div
            ref={rootRef}
            className="fixed inset-0 z-[90] bg-black text-white select-none lg:flex lg:items-center lg:justify-center"
            role="dialog"
            aria-modal="true"
            aria-label={en ? "Stories" : "ストーリー"}
        >
            {/* **写真に重なるのは、投稿した人が置いた文字、スタンプ、投票だけ**（2026-12-26 の板・owner 承知）。
                スマホは上の帯（進み具合、名前、「…」、閉じる）→ 写真 → 撮影地と曲 → ひとこと → 返信。
                PC は写真を左に大きく、右の列 400 に同じ物を並べる。横に倒したスマホも左右に並べる（列は 320・`side:`） */}
            <div className="relative w-full h-full pl-[env(safe-area-inset-left,0px)] pr-[env(safe-area-inset-right,0px)] [--side-col:320px] lg:[--side-col:400px] lg:p-0 lg:w-[min(calc(100vw-176px),1360px)] lg:h-[min(calc(100dvh-64px),920px)]">
            <div className="relative w-full h-full flex flex-col side:grid side:grid-cols-[minmax(0,1fr)_var(--side-col)] side:grid-rows-[auto_minmax(0,1fr)] lg:bg-surface lg:rounded-2xl lg:overflow-hidden lg:ring-1 lg:ring-line">

            {/* 上の帯。押す面（z-10）と、写真に置いた文字（z-25）より前 */}
            <div
                className="relative z-30 flex-none px-4 pb-1 side:col-start-2 side:row-start-1 lg:border-l lg:border-line lg:px-6 lg:pb-0"
                data-testid="story-head"
            >
                <div className="flex gap-1 pt-[max(12px,calc(env(safe-area-inset-top,0px)+8px))] lg:pt-6" role="progressbar"
                     aria-label={en
                         ? `${i + 1} of ${group.items.length}${frozen ? ", paused" : ""}`
                         : `${group.items.length}本中${i + 1}本目${frozen ? "、止まっています" : ""}`}>
                    {group.items.map((s, idx) => {
                        const done = idx < i;
                        const active = idx === i;
                        return (
                            <div key={s.id} className="flex-1 h-[3px] rounded-full bg-white/30 overflow-hidden">
                                {active ? (
                                    isVideo ? (
                                        // 動画: rAF が毎フレーム書く（補間は要らない）
                                        <div
                                            ref={progressBarRef}
                                            className="h-full w-full bg-white rounded-full story-progress-video"
                                            style={{ transform: "translateX(-100%)" }}
                                        />
                                    ) : (
                                        // 画像: CSS アニメーションが 0→100% を滑らかに駆動
                                        <div
                                            key={`${item.id}-${replay}`}
                                            className="h-full w-full bg-white rounded-full story-progress-fill"
                                            style={{
                                                animationDuration: `${storyDurationMs(item.durationSec)}ms`,
                                                animationPlayState: frozen ? "paused" : "running",
                                            }}
                                            onAnimationEnd={goNext}
                                        />
                                    )
                                ) : (
                                    <div
                                        className="h-full w-full bg-white rounded-full"
                                        style={{ transform: done ? "translateX(0)" : "translateX(-100%)" }}
                                    />
                                )}
                            </div>
                        );
                    })}
                </div>
                <div className="mt-2 lg:mt-4 flex items-center gap-2.5 min-h-[44px]">
                    <UserAvatar userId={group.userId} name={group.displayName} className="w-9 h-9 flex-none" iconClassName="w-5 h-5" />
                    <div className="min-w-0 flex-1">
                        <p className="m-0 truncate text-[15px] leading-5 font-semibold">{group.displayName}</p>
                        <p className="m-0 truncate text-xs text-text-3">{timeSince(item.createdAt, locale)}</p>
                    </div>
                    <div className="flex-none flex items-center -mr-2.5">
                        <MoreMenu
                            items={menuItems}
                            label={en ? "Story options" : "ストーリーの操作"}
                            buttonRef={menuBtnRef}
                            buttonSize={44}
                            locale={locale}
                            inline
                            onOpenChange={setMenuOpen}
                        />
                        <button
                            ref={closeBtnRef}
                            type="button"
                            onClick={onClose}
                            aria-label={en ? "Close" : "閉じる"}
                            className="inline-flex items-center justify-center w-[44px] h-[44px] rounded-full text-white/85 hover:text-white hover:bg-white/10 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                            style={{ touchAction: "manipulation" }}
                        >
                            <XMarkIcon aria-hidden="true" style={{ width: 24, height: 24 }} />
                        </button>
                    </div>
                </div>
                <hr className="hidden lg:block m-0 mt-4 border-0 border-t border-line" />
            </div>

            {/* 写真。**置き場所の高さは、幅いっぱいに出したときの高さまで**（`--cap`）。
                撮影地と曲を写真のすぐ下に付ける。縦長で入り切らないときは写真の方が縮む */}
            <div
                ref={mediaAreaRef}
                data-testid="story-media"
                // 縦長は上の帯のすぐ下から。横長だけ、余りを上下に分けて真ん中に置く
                className={`relative w-full flex-1 min-h-0 ${ratio !== null && ratio >= 0.9 ? "mt-auto" : ""} max-h-[var(--cap)] flex items-center justify-center side:col-start-1 side:row-start-1 side:row-span-2 side:mt-0 side:max-h-none lg:bg-black`}
                style={{ "--cap": mediaError ? "none" : `calc(100vw / ${ratio ?? 2 / 3})` } as React.CSSProperties}
            >
                {isVideo ? (
                    <video
                        key={item.id}
                        ref={attachVideo}
                        src={publicImageUrl(item.src)}
                        className="block max-w-full max-h-full object-contain story-media-in"
                        autoPlay
                        playsInline
                        // 曲が付いている動画は動画側を常に消す。両方を muted に
                        // 連動させると、ミュート解除で動画の音とBGMが同時に鳴る。
                        muted={muted || !!item.song}
                        onLoadedMetadata={(e) => noteRatio(e.currentTarget.videoWidth, e.currentTarget.videoHeight)}
                        // **最初の絵が出せるようになるまで待つ**（画像と同じ）。
                        // 動画の進捗は `currentTime` で描くので止まったままだが、
                        // `frozen` は `pause()` にも効くので**読み込み中に
                        // 再生が始まって先頭を取りこぼす**のを防ぐ
                        onLoadedData={() => { setMediaReady(true); measureMediaBox(); }}
                        onEnded={goNext}
                        onError={goNext}
                    />
                ) : mediaError ? (
                    <div className="relative z-20 flex flex-col items-center">
                        <ErrorState
                            title={en ? "Couldn't load the photo" : "写真を読み込めませんでした"}
                            message={en
                                ? "The story is still there.\nTry again when you have a better signal."
                                : "ストーリーは消えていません。\n電波の良いところで、もう一度お試しください。"}
                            onRetry={restart}
                            locale={locale}
                            className="!pb-0"
                        />
                        {hasNext && (
                            <button type="button" onClick={goNext}
                                    className="mt-2 inline-flex items-center gap-1 min-h-[44px] px-3 rounded-full text-sm text-text-2 hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                                    style={{ touchAction: "manipulation" }}>
                                {en ? "Go to the next story" : "次のストーリーを見る"}
                                <ChevronRightIcon aria-hidden="true" style={{ width: 16, height: 16 }} />
                            </button>
                        )}
                    </div>
                ) : (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                        key={item.id}
                        src={publicImageUrl(item.src)}
                        // 写真に焼き込んだ文字は絵なので、読み上げにはここで渡す（`photoText`）
                        alt={typeof item.photoText === "string" ? item.photoText : ""}
                        className="block max-w-full max-h-full object-contain story-media-in"
                        draggable={false}
                        ref={attachMedia}
                        onLoad={(e) => { noteRatio(e.currentTarget.naturalWidth, e.currentTarget.naturalHeight); setMediaReady(true); measureMediaBox(); }}
                        onError={(e) => { setMediaError(true); void dropCachedPhoto(e.currentTarget.currentSrc || e.currentTarget.src); }}
                    />
                )}

                {/* 置いた場所の文字。描き方は下書きの画面と同じ部品——別々に書くと「置いた場所と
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

                {/* **読み込み中だと分かるようにする。** ストーリーは `src` しか持たない（サムネも
                    ぼかしも無い）ので、落とし終わるまで出せる絵が無い。写真の置き場所と回る印を先に出す */}
                {!mediaReady && !mediaError && (
                    <div className="absolute inset-0 flex items-center justify-center bg-surface-4 pointer-events-none side:inset-x-auto side:aspect-[2/3] side:h-full side:max-w-full" aria-hidden="true">
                        <div className="w-7 h-7 rounded-full border-2 border-white/25 border-t-white/80 animate-spin" />
                    </div>
                )}
            </div>

            {zone("left")}
            {zone("right")}

            {/* ストーリーBGM音源（表示中のストーリーに追従）。
                **ストーリーごとに作り直さない（`key` を付けない）。** iOS は
                「タップで音を出してよいと許した」ことを**要素ごと**に覚える。
                作り直すと自動で次へ進んだ2本目から許可が引き継がれず、
                音をオンにしていても BGM が鳴らなかった（#3）。曲の無い
                ストーリーでは src を外して止める（下の effect が pause する）。 */}
            <audio
                    ref={audioRef}
                    // **出すときにも確かめる。** サーバーの許可リストは
                    // これから保存する値にしか効かず、許可リスト以前の行は
                    // 任意のホストのまま残りうる。しかもここは
                    // `preload="auto"`＝**開いた瞬間に取りに行く**うえ、
                    // ストーリーはログイン中の全員のトレイに出る
                    // ——`mediaHosts.ts` のコメントが最悪ケースとして
                    // 名指ししているのがこの経路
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

            {/* 写真の下（PC は右の列）。スマホでは並びの1段ずつになり（`contents`）、余りは返信の上へ寄る。
                **空いている所は押す面へ通す**（`pointer-events-none`）——当たりを持たせると、送りも払いも効かない帯ができる */}
            <div className={`contents side:flex-col side:col-start-2 side:row-start-2 side:min-h-0 side:overflow-y-auto lg:border-l lg:border-line lg:px-6 lg:pb-6 ${insights !== null && wide ? "lg:hidden" : "side:flex"}`}>
                <div className="relative z-20 flex-none px-4 pt-1 lg:px-0 lg:pt-2 pointer-events-none" data-testid="story-info">
                    {/* 撮影地と曲の段。**何も無くても高さを取っておく**——止めたときの「再開する」が
                        ここに出るので、取っておかないと写真が動く。
                        撮影地は字だけ（まだ写真の無い場所には頁が無く、行き止まりのリンクになる） */}
                    {!pauseInNote && (
                    <div className="flex items-center gap-3 min-h-[44px] lg:flex-col lg:items-start lg:gap-0">
                        {showPlace ? (
                            <p className="m-0 min-w-0 flex-1 lg:flex-none lg:max-w-full flex items-center gap-1.5 lg:gap-2 lg:min-h-[44px] text-sm text-text-2">
                                <MapPinIcon aria-hidden="true" className="flex-none" style={{ width: 16, height: 16 }} />
                                <span className="truncate">{item.location}</span>
                            </p>
                        ) : <span aria-hidden="true" className="flex-1 lg:hidden" />}
                        {pausedShown && !autoplayBlocked ? (
                            resumeButton
                        ) : item.song ? (
                            <button type="button" onClick={(e) => { e.stopPropagation(); toggleMuted(); }}
                                    aria-label={songName ? (en ? `${soundLabel} (${songName})` : `${soundLabel}（${songName}）`) : soundLabel}
                                    className={INFO_BTN} style={{ touchAction: "manipulation" }}>
                                <SoundIcon aria-hidden="true" className="flex-none" style={{ width: 16, height: 16 }} />
                                <span className="min-w-0">
                                    <span className="block text-sm font-semibold">{soundLabel}</span>
                                    {/* 曲の札を写真に焼き込んだ1本は曲名を出さない（写真の上と2度出る） */}
                                    {songName && <span className="block truncate text-xs text-text-3">{songName}</span>}
                                </span>
                            </button>
                        ) : null}
                        {/* 紹介した写真へ（journey.photo-ios#541）。行き先は写真の頁 */}
                        {item.sharedPhotoId && (
                            <Link
                                href={ROUTES.PHOTO(item.sharedPhotoId)}
                                prefetch={false}
                                // 閉じてから移る（`/?photo=` は同じホームの頁なので、閉じないと上に残る）
                                onClick={() => onClose()}
                                className={`pointer-events-auto flex-none inline-flex items-center gap-1 min-h-[44px] text-sm font-semibold text-accent hover:text-accent-strong no-underline`}
                                style={{ touchAction: "manipulation" }}
                            >
                                {en ? "View photo" : "写真を見る"}
                                <ChevronRightIcon aria-hidden="true" style={{ width: 16, height: 16 }} />
                            </Link>
                        )}
                    </div>
                    )}
                    {showCaption && (
                        <p className="m-0 pb-1 lg:pb-0 lg:mt-3 text-base whitespace-pre-wrap break-words line-clamp-3 lg:line-clamp-none">{item.caption}</p>
                    )}
                    {/* 電池を節約する設定などで、動画が自動で始まらなかった。押したその中でだけ鳴らせる */}
                    {autoplayBlocked && (
                        <button type="button" onClick={resume}
                                className={`pointer-events-auto mt-2 w-full inline-flex items-center justify-center gap-2 ${BTN_FILL} bg-primary text-ink hover:brightness-110 transition focus:outline-none focus-visible:ring-2 focus-visible:ring-accent`}
                                style={{ touchAction: "manipulation" }}>
                            <PlayIcon aria-hidden="true" style={{ width: 20, height: 20 }} />
                            {en ? "Play the video" : "動画を再生する"}
                        </button>
                    )}
                    {/* 押した所のすぐ下で言う。投票のボタンはそのまま残るので、もう一度押せる */}
                    {voteError && <SendError message={voteError} className="py-1" />}
                    {!isOwnStory && blockError && <SendError message={blockError} className="py-1" />}
                </div>

                {isOwnStory && (
                    <div className="relative z-20 flex-none mt-auto px-4 pt-2 pb-[max(16px,env(safe-area-inset-bottom,0px))] lg:px-0 lg:pt-6 lg:pb-0" data-testid="story-own">
                        {pills.length > 0 && (
                            <div className="flex flex-wrap gap-2 max-[359px]:[&_svg]:hidden">
                                {pills.map(({ key, label, text, value, icon: Icon }) => (
                                    <button key={key} type="button" onClick={() => openInsights(key)} aria-label={label} aria-haspopup="dialog"
                                            className="flex-auto inline-flex items-center justify-center gap-1.5 min-h-[44px] px-2 rounded-full bg-chip ring-1 ring-inset ring-line-strong whitespace-nowrap hover:bg-white/10 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                                            style={{ touchAction: "manipulation" }}>
                                        <Icon aria-hidden="true" className="flex-none" style={{ width: 16, height: 16 }} />
                                        <span className="text-xs text-text-2">{text}</span>
                                        {value !== null && <span className="text-sm font-semibold tabular-nums">{value}</span>}
                                    </button>
                                ))}
                            </div>
                        )}
                        {/* **消えるもの → 残るもの。** ストーリーは24時間で消えて検索にも出ないが、写真には頁も地図もある。
                            この1枚を**下書きの写真**として残す（公開は編集画面で本人が押す）。動画は写真にできない。
                            期限が切れた1本（棚・ハイライトから開いた）には出さない——サーバーが 404 で断る */}
                        {canKeep && (
                            <>
                                {keepError && <SendError message={keepError} className="mt-3" />}
                                <button type="button" onClick={() => void keepToGallery()} aria-disabled={keeping || undefined}
                                        className={`mt-3 w-full inline-flex items-center justify-center gap-2 ${BTN_FILL} bg-primary text-ink hover:brightness-110 aria-disabled:opacity-50 aria-disabled:cursor-default transition focus:outline-none focus-visible:ring-2 focus-visible:ring-accent`}
                                        style={{ touchAction: "manipulation" }}>
                                    {keeping
                                        ? <ArrowPathIcon aria-hidden="true" className="motion-safe:animate-spin" style={{ width: 20, height: 20 }} />
                                        : <PhotoIcon aria-hidden="true" style={{ width: 20, height: 20 }} />}
                                    {en ? "Keep as photo" : "写真として残す"}
                                </button>
                                {!showCaption && (
                                    <div className="mt-1 -mb-2 min-h-[44px] flex items-center justify-center">
                                    {pauseInNote && pausedShown ? resumeButton : (
                                    <p className="m-0 text-center text-xs text-text-3">
                                        {en ? "Stories disappear after 24 hours. Keeping it makes a draft photo." : "24時間で消えます。残すと、写真の下書きになります。"}
                                    </p>
                                    )}
                                    </div>
                                )}
                            </>
                        )}
                        {keptId && (
                            <>
                                {/* 前に残した写真は、もう公開しているかもしれない。「下書きに入っています」はいま残したときだけ */}
                                <p role="status" className="m-0 mt-4 flex items-center justify-center gap-2 text-sm text-text-2">
                                    <CheckIcon aria-hidden="true" className="flex-none" style={{ width: 16, height: 16 }} />
                                    {keptPhotoId
                                        ? (en ? "Made into a photo. It's in your drafts." : "写真にしました。下書きに入っています。")
                                        : (en ? "Made into a photo." : "写真にしました。")}
                                </p>
                                <Link href={ROUTES.EDIT(keptId)} prefetch={false}
                                      className={`mt-3 flex w-full items-center justify-center no-underline hover:bg-white/5 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-accent ${BTN_LINE}`}
                                      style={{ minHeight: 50, touchAction: "manipulation" }}>
                                    {keptPhotoId ? (en ? "Edit draft" : "下書きを編集する") : (en ? "Edit photo" : "写真を編集する")}
                                </Link>
                            </>
                        )}
                    </div>
                )}

                {/* **見た人が反応する道。** 自分のストーリーには出さない（送れない）。未ログインにも
                    出さない——押してから断るのはいちばん不親切な形 */}
                {showReplyBar && (
                    <div className="relative z-20 flex-none mt-auto px-4 pt-2 pb-[max(16px,env(safe-area-inset-bottom,0px))] lg:px-0 lg:pt-6 lg:pb-0" data-testid="story-reply">
                        {replySent ? (
                            <p className="m-0 flex items-center justify-center gap-2 min-h-[48px] text-base" role="status">
                                <CheckIcon aria-hidden="true" className="flex-none text-success" style={{ width: 20, height: 20 }} />
                                {en ? "Sent" : "送りました"}
                            </p>
                        ) : (
                            <>
                                {/* 6つのリアクション。スマホは欄に触れてから、PC は場所があるので最初から。
                                    触れたら畳まない——触った瞬間に欄からフォーカスが外れて消えると、押せない */}
                                {wide && (
                                    <p className="m-0 mb-3 text-sm text-text-2 truncate">
                                        {en ? `Send ${group.displayName} a reaction` : `${group.displayName} さんに気持ちを送る`}
                                    </p>
                                )}
                                {reactionsOpen && (
                                    <div className="mb-3 lg:mb-4 flex justify-between gap-1" role="group" aria-label={en ? "Send a reaction" : "リアクションを送る"}>
                                        {STORY_REACTIONS.map((emoji) => (
                                            <button
                                                key={emoji}
                                                type="button"
                                                onClick={() => void sendReply({ emoji })}
                                                disabled={replySending}
                                                aria-label={en ? `React ${emoji}` : `${emoji} で反応する`}
                                                className="w-[48px] h-[48px] min-w-[44px] shrink inline-flex items-center justify-center rounded-full bg-chip text-2xl leading-none hover:bg-white/12 active:scale-95 transition disabled:opacity-40 focus:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                                                style={{ touchAction: "manipulation" }}
                                            >
                                                {emoji}
                                            </button>
                                        ))}
                                    </div>
                                )}
                                {/* **送れなかったら、欄のすぐ上に理由と「もう一度送る」。** 打った文は欄に残っている */}
                                {replyError && (
                                    <div className="flex items-center justify-between gap-3 mb-1 min-h-[44px]">
                                        <SendError message={replyError} className="min-w-0 flex-1" />
                                        {replyRetry && (
                                            <button type="button" onClick={() => void sendReply(replyRetry)} disabled={replySending}
                                                    className="flex-none min-h-[44px] text-sm font-semibold text-accent hover:text-accent-strong disabled:opacity-40 rounded focus:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                                                    style={{ touchAction: "manipulation" }}>
                                                {en ? "Try again" : "もう一度送る"}
                                            </button>
                                        )}
                                    </div>
                                )}
                                <div className="flex items-center gap-2">
                                    <input
                                        type="text"
                                        value={replyText}
                                        onChange={(e) => setReplyText(e.target.value)}
                                        /* **打っている間は進めない。** 入力中に次へ送られると、書いた相手と違う人に届く */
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
                                        placeholder={en ? "Reply" : "返信する"}
                                        aria-label={replyLabel(locale, group.displayName)}
                                        className={`min-w-0 flex-1 ${FIELD} ring-line-strong`}
                                        style={{ minHeight: 48, borderRadius: 9999, padding: "0 16px", fontSize: 16 }}
                                    />
                                    {/* 書く前はハート（いちばん多い反応をひと押しで）、書き始めたら同じ場所が「送信する」に変わる。
                                        ハートはリアクションの先頭にもある。絵文字は一覧から採る（ここに書き写さない） */}
                                    {reactionsOpen ? (
                                        <button type="button" onClick={() => void sendReply({ text: replyText.trim() })}
                                                disabled={replySending || !replyText.trim()}
                                                aria-label={en ? "Send" : "送信する"}
                                                className="flex-none w-[44px] h-[44px] inline-flex items-center justify-center rounded-full bg-primary text-ink hover:brightness-110 active:scale-95 transition disabled:opacity-35 focus:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                                                style={{ touchAction: "manipulation" }}>
                                            <PaperAirplaneIcon aria-hidden="true" style={{ width: 22, height: 22 }} />
                                        </button>
                                    ) : (
                                        <button type="button" onClick={() => void sendReply({ emoji: STORY_REACTIONS[0] })} disabled={replySending}
                                                aria-label={en ? "Send a like" : "いいねを送る"}
                                                className="flex-none w-[44px] h-[44px] inline-flex items-center justify-center rounded-full hover:bg-white/10 active:scale-95 transition disabled:opacity-40 focus:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                                                style={{ touchAction: "manipulation" }}>
                                            <HeartIcon aria-hidden="true" style={{ width: 24, height: 24 }} />
                                        </button>
                                    )}
                                </div>
                            </>
                        )}
                    </div>
                )}
            </div>

            {insights !== null && isOwnStory && (
                <div className="contents lg:flex lg:flex-col lg:col-start-2 lg:row-start-2 lg:min-h-0 lg:border-l lg:border-line lg:px-6 lg:pt-2 lg:pb-6">
                    <StoryInsights
                        // 幅が境目をまたいだら作り直す（シートと列でフォーカスの戻し方が違う）
                        key={wide ? "column" : "sheet"}
                        tab={insights}
                        onTab={setInsights}
                        onClose={() => setInsights(null)}
                        wide={wide}
                        locale={locale}
                        viewers={viewers}
                        viewersError={viewersError}
                        onRetryViewers={retryViewers}
                        replies={replies}
                        repliesError={repliesError}
                        onRetryReplies={() => setRepliesRetry((n) => n + 1)}
                        repliesSplit={repliesSplit}
                        counts={{ reactions: item.reactionCount ?? 0, texts: item.textReplyCount ?? 0, both: item.replyCount ?? 0 }}
                        blockedIds={blockedIds}
                        blocking={blocking}
                        onBlock={(uid) => { void blockSender(uid); }}
                        blockError={blockError}
                    />
                </div>
            )}
            </div>
            {stepButton("prev")}
            {stepButton("next")}
            </div>

            {/* 通報。**写真ページと同じ部品**——ストーリーの行は写真と同じ表に在るので、
                `POST /photos/{id}/report` がそのまま効く（サーバーは `story: true` を控える） */}
            {reportOpen && (
                <ReportDialog
                    photoId={item.id}
                    blockTargetId={!isOwnStory && group?.userId ? group.userId : undefined}
                    // 通報と一緒にブロックしたら、「〇〇 をブロックする」と同じ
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

            {/* 削除の確認。写真にしたストーリーは「ストーリーだけ」を主にする（2026-12-26 の板）。
                写真まで消える方は塗りにせず、間違えて押しにくくする */}
            <ConfirmSheet
                open={confirmDelete}
                inline
                title={en ? "Delete this story?" : "このストーリーを削除しますか"}
                message={keptId ? keptDeleteDescription(locale, keptCounts) : STORY_DELETE_DESCRIPTION[locale]}
                confirmLabel={keptId ? (en ? "Delete story only" : "ストーリーだけ削除する") : (en ? "Delete" : "削除する")}
                also={keptId ? { label: en ? "Delete with the photo" : "写真も一緒に削除する", onClick: () => { void handleDelete(keptId); } } : undefined}
                cancelLabel={en ? "Cancel" : "やめる"}
                busy={deleting}
                onConfirm={() => { void handleDelete(); }}
                onCancel={() => setConfirmDelete(false)}
                openerRef={menuBtnRef}
            />
        </div>
    );
}

/** 写真の下の「音を出す」「再開する」。字2行と印、幅は 200 まで */
const INFO_BTN = "pointer-events-auto flex-none max-w-[200px] min-h-[44px] inline-flex items-center gap-2 text-left rounded hover:text-white/80 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-accent";

/** 「文字を隠す」の印（板は「Aa」の字） */
function LettersIcon({ className, style }: React.SVGProps<SVGSVGElement>) {
    return <span aria-hidden="true" className={`${className ?? ""} inline-flex items-center justify-center text-[14px] leading-none font-semibold text-white`} style={style}>Aa</span>;
}
/**
 * ストーリーを消すときの説明（写真にしていない1本）。iOS の削除の確認と同じ文（2026-11-30）。
 * 見た人と絵文字のリアクションは消える。文字の返信は相手とのメッセージに届いているので残る
 */
export const STORY_DELETE_DESCRIPTION = {
    ja: "見た人とリアクションの記録が消えます。文字の返信はメッセージに残ります。元に戻せません。",
    en: "Your viewers and reactions will be deleted. Text replies stay in Messages. This can't be undone.",
} as const;

/** 自分のストーリーの数の札。0件のものは出さない。種類ごとの数が無い応答なら、合計で1つ */
export function ownReplyPills(
    locale: "ja" | "en",
    item: { replyCount?: number; reactionCount?: number; textReplyCount?: number },
): Array<{ key: "reactions" | "replies"; label: string; text: string; count: number }> {
    const en = locale === "en";
    const pill = (key: "reactions" | "replies", text: string, count: number) =>
        ({ key, text, count, label: en ? `Open ${text.toLowerCase()} (${count})` : `${text} ${count}件の一覧を開く` });
    if (typeof item.reactionCount !== "number") {
        const n = item.replyCount ?? 0;
        return n > 0 ? [pill("reactions", en ? "Reactions & replies" : "リアクションと返信", n)] : [];
    }
    const r = item.reactionCount;
    const t = item.textReplyCount ?? 0;
    return [
        ...(r > 0 ? [pill("reactions", en ? "Reactions" : "リアクション", r)] : []),
        ...(t > 0 ? [pill("replies", en ? "Replies" : "返信", t)] : []),
    ];
}

/** 写真として残せなかったときの文。すぐ下のボタンは残っている */
export function keepFailedMessage(locale: "ja" | "en"): string {
    return locale === "en" ? "Couldn't keep it. Tap the button again." : "残せませんでした。もう一度押してください。";
}

/** 返信を送れなかったときの文（iOS と同じ）。横に「もう一度送る」を出す */
export function replyFailedMessage(locale: "ja" | "en"): string {
    return locale === "en" ? "Couldn't send your reply" : "返信を送れませんでした";
}

/** 「…」の「〇〇 をブロックする」。名前が無いときは「この人をブロックする」 */
export function blockLabel(locale: "ja" | "en", name: string | null | undefined): string {
    const n = name?.trim();
    if (locale === "en") return n ? `Block ${n}` : "Block this person";
    return n ? `${n} をブロックする` : "この人をブロックする";
}

/** 返信欄の読み上げの名前「〇〇 さんに返信」（iOS と同じ） */
export function replyLabel(locale: "ja" | "en", name: string | null | undefined): string {
    const n = name?.trim();
    if (locale === "en") return n ? `Reply to ${n}` : "Reply to this story";
    return n ? `${n} さんに返信` : "このストーリーに返信";
}

/**
 * 写真にしたストーリーを消すときの説明（2026-11-11 判断）。写真のいいね・コメントがあれば数を添える。
 * 「捨てる」は使わない（何が起きるかで言う）。元に戻せないことは最後に置く
 */
export function keptDeleteDescription(locale: "ja" | "en", counts: { likes: number; comments: number } | null): string {
    const en = locale === "en";
    const head = en
        ? "You made a photo from this story. Choose whether to delete the photo too."
        : "このストーリーから写真を作っています。写真も一緒に削除するか選んでください。";
    const end = en ? "This can't be undone." : "元に戻せません。";
    const n = counts ?? { likes: 0, comments: 0 };
    const parts = en
        ? [n.likes > 0 ? `${n.likes} like${n.likes === 1 ? "" : "s"}` : "", n.comments > 0 ? `${n.comments} comment${n.comments === 1 ? "" : "s"}` : ""]
        : [n.likes > 0 ? `いいね ${n.likes}` : "", n.comments > 0 ? `コメント ${n.comments}` : ""];
    const list = parts.filter(Boolean).join(en ? " and " : "、");
    if (!list) return en ? `${head} ${end}` : `${head}${end}`;
    return en
        ? `${head} Deleting the photo also removes its ${list}. ${end}`
        : `${head}写真を削除すると、${list} も消えます。${end}`;
}
