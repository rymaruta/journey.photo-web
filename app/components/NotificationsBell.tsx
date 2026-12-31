"use client";

import { usableRows } from "../../lib/utils/apiRows";
import React, { useEffect, useState, useCallback, useRef, useId } from "react";
import { useCloseOnHeaderPress } from "../../lib/hooks/useCloseOnHeaderPress";
import { useIsWide } from "../../lib/hooks/useIsWide";
import { createPortal } from "react-dom";
import Link from "next/link";
import { BellIcon, ChatBubbleOvalLeftIcon, UserPlusIcon, XMarkIcon, CheckIcon, CameraIcon, PhotoIcon } from "@heroicons/react/24/outline";
import { HeartIcon } from "@heroicons/react/24/solid";
import { userFetch } from "../../lib/utils/api";
import { useLocale } from "../i18n/context";
import { useAuth } from "../auth/context";
import { ROUTES, hasPhotoPage } from "../../lib/routes";
import UserAvatar from "./UserAvatar";
import { FollowAction } from "./FollowButton";
import { CHIP_ON, CHIP_OFF, CHIP_SIZE, CHIP_HIT } from "./chipStyles";
import { publicImageUrl } from "@/lib/utils/seo";
import { useEscapeKey } from "../../lib/hooks/useEscapeKey";
import { HEADER_ICON_BTN, HEADER_ICON_BTN_STYLE, HEADER_ICON_STYLE } from "./headerIcon";
import { useFocusTrap } from "../../lib/hooks/useFocusTrap";
import { lockBodyScroll, unlockBodyScroll } from "../../lib/utils/scrollLock";
import { nextTabIndex } from "../../lib/utils/tabKeys";
import { calendarDaysAgo, pastDay } from "../../lib/utils/relativeTime";
import { EmptyState, ErrorState, LoadingState } from "./StateViews";
import { badgeImage, badgeLabel, isBadgeKey } from "../../lib/data/badges";

type Notif = {
    // **`api-user/src/notify.ts` の `Notif` と対。** ここへ足さないと、届いているのに画面には何も出ない。
    // 押した先は: `badge`（`byId` も写真も無い）→ 自分のプロフィール ／ `inspired` → 付けた人の新しい写真 ／
    // `storymention` → 投稿者のプロフィール（ストーリーに個別ページは無い）／ `storyshare` → 紹介された自分の写真 ／
    // `commentreply`・`commentmention` → コメントの付いた写真
    type: "like" | "comment" | "follow" | "storyreply" | "badge" | "inspired" | "storymention"
        | "storyshare" | "commentreply" | "commentmention";
    photoId: string;
    photoSrc: string;
    byName: string;
    /** 通知を起こした本人。プロフィールへ飛ぶために使う */
    byId?: string;
    /** その人が退会している（サーバーが `byName` を伏せたときに立つ）。プロフィールは墓石なので、リンクを出さない */
    deleted?: boolean;
    atLocation?: string;
    targetUserId?: string;
    /** `badge` だけ: メダルの鍵と段 */
    key?: string;
    tier?: number;
    /** `inspired` だけ: 元になった（自分の）写真 */
    sourcePhotoId?: string;
    /**
     * `commentreply`: 返信のコメント。`commentmention`: 呼んだコメント。`comment`（2026-11-18 から・案 B4）: 付いたコメント。
     * どちらも押すとそのコメントの位置へ（`commentReplyHref`）
     */
    commentId?: string;
    /** `comment` だけ（2026-11-18 から・案 B4）: 本文の抜粋（サーバーが 80 字で切る）。行に「：「…」」で出す */
    text?: string;
    t: string;
};

/** 常駐ぶんの再取得の間隔。短くしすぎると人数×頻度でAPI が増える */
const POLL_MS = 60_000;

/** PC の境目。**1024px から別の形にする**（モックを横に伸ばさない）: スマホは全画面のシート、PC はベルから吊る板 */


/**
 * 通知のタブ（モックと中身が違う理由は下の `tabs`）。
 * **別の画面（`/notifications`）にはしない**——一覧は50件で頭打ちでページ送りが要らず、足すと通知を読む導線が2つになる
 */
export type NotifTab = "all" | "like" | "comment" | "follow";

export const NOTIF_TABS: readonly NotifTab[] = ["all", "like", "comment", "follow"] as const;

const TAB_LABEL: Record<NotifTab, { ja: string; en: string }> = {
    all: { ja: "すべて", en: "All" },
    like: { ja: "いいね", en: "Likes" },
    comment: { ja: "コメント", en: "Comments" },
    follow: { ja: "フォロー", en: "Follows" },
};

/**
 * タブの絞り込み。**`storyreply` は「コメント」に入れる**（どちらも「誰かが自分宛てに書いた」もの）。
 * 知らない種別は「すべて」にだけ残る——弾くと、種別を足した人が消えたことに気づけない
 */
/**
 * 返信の知らせの行き先。**写真の個別ページがあれば、そのコメントの位置**（`#comment-<id>`・
 * `CommentSection` が読み終えたら送る）。個別ページが無い写真はモーダル（コメント欄が無い）なので写真だけ
 */
export function commentReplyHref(photoId: string, commentId: string | undefined): string {
    const base = ROUTES.PHOTO(photoId);
    if (!commentId || !hasPhotoPage(photoId)) return base;
    return `${base}#comment-${encodeURIComponent(commentId)}`;
}

export function inTab(type: string, tab: NotifTab): boolean {
    if (tab === "all") return true;
    if (tab === "comment") {
        return type === "comment" || type === "storyreply" || type === "storymention" || type === "commentreply" || type === "commentmention";
    }
    return type === tab;
}

/**
 * 時間の区分（モック 05 の注釈⑤）。「新着」と「それ以前」はモックに無いが**消さない**——前者は
 * 「開いたときに何が新しかったか」を出す唯一の手段、後者は8日以上前が残るときの行き先
 */
export type NotifBucket = "new" | "today" | "yesterday" | "week" | "older";

export const BUCKET_ORDER: readonly NotifBucket[] = ["new", "today", "yesterday", "week", "older"] as const;

const BUCKET_LABEL: Record<NotifBucket, { ja: string; en: string }> = {
    new: { ja: "新着", en: "New" },
    today: { ja: "今日", en: "Today" },
    yesterday: { ja: "昨日", en: "Yesterday" },
    week: { ja: "今週", en: "This week" },
    older: { ja: "それ以前", en: "Earlier" },
};

// 暦日の差は `lib/utils/relativeTime.ts`（コメントの「何分前」と共用・2026-11-30）

/**
 * どの見出しの下に置くか。
 * 🔴 **「新着」は位置ではなく時刻の境界で決める。** 未読は「先頭 N 件」という位置の数なので、タブで絞ったあとの
 * 並びに当てると食い違う。**絞る前の全件**から境界の時刻を取り出し（`newSince`）、それ以降を新着とする。
 * 読めない時刻は**末尾**へ（先頭に混ぜると、壊れた行が毎回一番上に出る）
 */
export function bucketOf(t: string, now: number, newSince: number | null): NotifBucket {
    const at = Date.parse(t);
    if (isNaN(at)) return "older";
    if (newSince !== null && at >= newSince) return "new";
    const days = calendarDaysAgo(at, now);
    if (days <= 0) return "today";
    if (days === 1) return "yesterday";
    if (days <= 7) return "week";
    return "older";
}

// 通知ベル。認証済みヘッダーにのみ表示。開くと既読になり、通知タップで写真へ飛べる
export default function NotificationsBell() {
    const { locale } = useLocale();
    // フォローバックのために要る。いまは常に true だが、**直書きしない**——置き場所が変わった日に黙って嘘になる
    const { isAuthenticated, userId: myId } = useAuth();
    // PC 幅か（`useIsWide`）。**CSS だけでは切り替えられない**——全画面のシートは body へポータルし、PC の板はベルに吊る。
    // 置き場所そのものが違うので、両方を描いて `lg:hidden` で隠す形は採れない（id と読み上げの中身が二重になる）
    const wide = useIsWide();
    const [open, setOpen] = useState(false);
    const [items, setItems] = useState<Notif[]>([]);
    // **「まだ」「0件」「取れなかった」を分ける。** 再試行は要らない（POLL_MS ごとに勝手に取り直す）
    const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
    const [unread, setUnread] = useState(0);
    const [now, setNow] = useState(0);
    const [tab, setTab] = useState<NotifTab>("all");
    /**
     * 「新着」の境界（この時刻以降が新着）。**バッジ（`unread`）とは別に持つ**——バッジは開いた瞬間に 0 になる。
     * 開いている間は**下げない**（下の `load` の `Math.min`）
     */
    const [newSince, setNewSince] = useState<number | null>(null);
    /** `open` を effect の外から読むための控え（`load` を作り直すと、ポーリングの `setInterval` まで張り直される） */
    const openRef = useRef(false);

    // 常駐するので取得は1回きりにしない。主にするのは「開いたときの再取得」で、常駐ぶんは長めの間隔。
    //
    // 世代は**混ぜずに**3つ持つ:
    // `fetchSeqRef` … 取得の世代。**追い越された応答は丸ごと捨てる**（未読数だけ捨てると、一覧が古い方で上書きされる）
    // `readSeqRef` … 既読化の世代。取得中に既読化したら、返ってきた unread は既に古い（消えたバッジが復活する）
    // `panelSeqRef` … 開閉の世代。閉じた直後に着地した古い GET に `newSince` を据え直させない
    //   （読み終わった通知が永久に「新着」に出続ける）
    const fetchSeqRef = useRef(0);
    const readSeqRef = useRef(0);
    const panelSeqRef = useRef(0);
    const load = useCallback(async () => {
        const mine = ++fetchSeqRef.current;
        const readAt = readSeqRef.current;
        const panelAt = panelSeqRef.current;
        try {
            const res = await userFetch("/user/notifications");
            if (!res.ok) { if (mine === fetchSeqRef.current) setStatus("error"); return; }
            const data = await res.json() as { items?: Notif[]; unread?: number };
            if (mine !== fetchSeqRef.current) return;   // 追い越された。丸ごと捨てる
            // **読めない行は落としてから入れる。** ここはレイアウトに常駐
            // しているので、**開いたあとは**描画中に落ちるとどのページでも
            // `ErrorBoundary` のカードになる（60秒ごとに取り直すので
            // 「再試行」も効かない）
            const rows = usableRows<Notif>(data.items, "GET /user/notifications");
            if (!rows) {
                // **配列でない応答を「まだ通知はありません」にしない。**
                // 上の `status` のコメントが「『まだ』『0件』『取れなかった』を
                // 分ける」と書いているとおり。`?? []` にしていたので、
                // 届いている通知が無いように見えていた
                setStatus("error");
                return;
            }
            setItems(rows);
            setUnread(readAt === readSeqRef.current && typeof data.unread === "number" ? data.unread : 0);
            // **見出しの境界は、既読化の世代で捨てない**（「開いたときに何が新しかったか」なので、生の `unread` から作る）。
            // 先頭 N 件のうち、**読める時刻の最小**を取る（1件だけを見ると、その行が壊れているだけで見出しが消える）。
            //
            // 🔴 **数えるのは `rows` ではなく生の `data.items`。** `unread` はサーバーの並びでの「先頭 N 件」で、
            // `usableRows` は読めない行を抜くので、`rows` の先頭 N 件には既読の行が混ざる
            const serverUnread = typeof data.unread === "number" ? data.unread : 0;
            const raw = data.items as unknown[];
            const head = Math.max(0, Math.min(serverUnread, raw.length));
            let bound: number | null = null;
            for (let i = 0; i < head; i++) {
                const t = (raw[i] as { t?: unknown } | null)?.t;
                const at = typeof t === "string" ? Date.parse(t) : NaN;
                if (!isNaN(at) && (bound === null || at < bound)) bound = at;
            }
            // 開閉をまたいだ応答は境界に触らない（上の `panelSeqRef`）
            if (panelAt === panelSeqRef.current) setNewSince((prev) => {
                // 閉じている間は素直に入れ替える（次に開いたときの正解）
                if (!openRef.current) return bound;
                // 開いている間は下げない。`Math.min` なので、開いたあとに
                // 届いたぶん（より新しい `t`）は境界より後ろ＝新着に入る
                if (prev === null) return bound;
                if (bound === null) return prev;
                return Math.min(prev, bound);
            });
            setNow(Date.now());
            setStatus("ready");
        } catch {
            // 通知は取得できなくてもUIを壊さない。ただし**黙らない**
            if (mine === fetchSeqRef.current) setStatus("error");
        }
    }, []);

    useEffect(() => {
        // 初回と、以後は一定間隔で。async の中で await してから state を触る
        // （effect の本体で直接 setState しない）。
        void (async () => { await load(); })();
        const timer = setInterval(() => {
            // 見えていないタブでは叩かない（背面のタブが延々と取りにいくのを避ける）
            if (typeof document !== "undefined" && document.hidden) return;
            void load();
        }, POLL_MS);
        return () => clearInterval(timer);
    }, [load]);

    /** 閉じる口は**1つにまとめる**（外側の覆い・通知のリンク・ベルの3か所から呼ぶ。`openRef` の下ろし忘れを作らない） */
    const closePanel = useCallback(() => {
        panelSeqRef.current++;
        openRef.current = false;
        setOpen(false);
        // 🔴 **閉じたら境界を捨てる**——すぐ開き直したときに、読み終わった通知が「新着」に出続ける
        setNewSince(null);
    }, []);

    // **Escape で閉じる**（既存の作法。`isImeKey` の判定まで込み）。
    // 開いている間だけ拾う。タブが4つ増えたぶん、閉じる手段が
    // 「ベルを押す／外側を押す」のマウス2つだけなのは辛い
    useEscapeKey(open, closePanel);
    // PC の板は、上の帯の行き先と「投稿する」を押したときも閉じる（移った先に板が残らない）
    useCloseOnHeaderPress(open, closePanel);

    /**
     * 全画面のシート（スマホ）だけ Tab を閉じ込める。**PC の板には掛けない**
     * ——`aria-modal` を名乗らないポップオーバーで、Tab で抜けられなくなる
     */
    const sheetRef = useRef<HTMLDivElement | null>(null);
    const bellRef = useRef<HTMLButtonElement | null>(null);
    // 未読の数を読み上げに渡す説明文の id（ボタンの `aria-describedby` が指す）
    const unreadDescId = useId();
    useFocusTrap(open && !wide, sheetRef, bellRef);

    /** 全画面のシートの間だけ、裏のページを固定する（スクロール連鎖を止める）。PC の板には掛けない */
    useEffect(() => {
        if (!open || wide) return;
        lockBodyScroll();
        return () => unlockBodyScroll();
    }, [open, wide]);

    /**
     * 未読を全部既読にする（モック 05 の注釈⑦・開いたときの既読化と同じ処理）。
     *
     * `unread` は総量ではなく**位置**（「先頭 N 件が未読」の N）。**`newSince` には触らない**
     * ——「何が新しかったか」まで消える。
     * **世代を先に進める**——逆にすると、飛んでいる GET の古い `unread` でバッジが復活する
     */
    const markAllRead = useCallback(() => {
        readSeqRef.current++;
        setUnread(0);
        void userFetch("/user/notifications", { method: "PUT" }).catch(() => { /* ignore */ });
    }, []);

    const toggleOpen = () => {
        const next = !open;
        if (!next) { closePanel(); return; }
        panelSeqRef.current++;
        openRef.current = next;
        setOpen(next);
        if (next) {
            // **開くたびに「すべて」へ戻す。** 絞ったまま閉じると、次に
            // 届いた別の種別（フォローで絞ったあとの いいね）が**バッジには
            // 出るのに開いても見えない**。絞りは「いま探している」操作で、
            // 覚えておくものではない
            setTab("all");
            // 開いた時点の中身を出す。バッジが 0 でも、閉じている間に
            // 届いた通知はここで初めて見える。
            void load();
            if (unread > 0) markAllRead();
        }
    };

    /**
     * 行の時刻。**見出しと同じ語を行に書かない**: 今日・昨日 → 時刻 ／ 6日前まで → 「3日前」 ／ それ以前 → 日付。
     * 🔴 区分を足したら、ここも合わせること
     */
    const fmtTime = (iso: string, bucket: NotifBucket) => {
        const t = Date.parse(iso);
        if (isNaN(t) || !now) return "";
        // **見出しと同じ物差し**（暦日）で数える。転がる24時間のままだと
        // 午前1時に「今日 23:00」＝まだ来ていない時刻に見える
        const days = calendarDaysAgo(t, now);
        const d = new Date(t);
        const clock = `${d.getHours()}:${String(d.getMinutes()).padStart(2, "0")}`;
        // 🔴 **暦日の語を落としてよいのは、その見出しが暦日を言う区分（今日・昨日）だけ。** 「新着」の下に昨夜の「23:00」を
        // 時刻だけで並べると、まだ来ていない今日の23時に読める
        if (bucket === "today" || bucket === "yesterday") return clock;
        // 先の時刻（端末の時計がずれている）も「今日」側に倒す
        if (days <= 0) return clock;
        // 昨日より前は iOS と同じ書き方（2026-11-30 判断・`pastDay`）: 6日前までは「3日前」、それより前は
        // 「10月9日」、去年より前は「2025年10月9日」。前は7日前まで「N日前」、それより前は年の無い「10/9」だった
        return pastDay(t, days, locale, now);
    };

    /** タブのキーボード操作（WAI-ARIA）。タブストップは tablist 全体で1つ（roving tabindex） */
    const onTabKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>) => {
        // 計算は `lib/utils/tabKeys.ts`（`SpotPageClient` と共有）。
        // 選び方とフォーカスの送り先だけがここの仕事
        const to = nextTabIndex(e.key, NOTIF_TABS.indexOf(tab), NOTIF_TABS.length);
        if (to === null) return;
        // 矢印での横スクロールを起こさない
        e.preventDefault();
        const next = NOTIF_TABS[to];
        setTab(next);
        // 選んだタブへフォーカスも移す（roving tabindex は「選択中だけが
        // 停止点」なので、移さないと次の Tab が一覧を飛ばす）
        document.getElementById(`notif-tab-${next}`)?.focus();
    };

    // タブで絞る → 区分でまとめる、の順（区分は絞る前の `newSince` で決まる）。
    // **key に並びの番号を混ぜない**——先頭に1件入ると全部の行が作り直され、フォーカスが `<body>` へ落ちる
    const shownRows = items
        .map((n) => ({ n, key: `${n.type}-${n.byId ?? ""}-${n.photoId || n.targetUserId || ""}-${n.t}` }))
        .filter(({ n }) => inTab(n.type, tab));
    const groups = BUCKET_ORDER
        .map((bucket) => ({ bucket, rows: shownRows.filter(({ n }) => bucketOf(n.t, now, newSince) === bucket) }))
        .filter((g) => g.rows.length > 0);

    // 寸法表（スマホ＝モック 05 の実測／PC＝別に設計）。測り方は `docs/mockups/README.md`。
    // 左右の余白だけモックに従わない（生成画像の揺れで非対称）
    const M = wide
        ? {
            title: 15, heading: 11, body: 13, time: 11,
            avatar: "w-10 h-10", avatarIcon: "w-5 h-5", thumb: "w-10 h-10", emptyBell: "w-10 h-10",
            // 貼り付く見出しの下地は**容器と同じ色**であること（透けると行が裏を通る）
            headingBg: "bg-surface-2",
        }
        : {
            title: 22, heading: 15, body: 14, time: 12,
            avatar: "w-12 h-12", avatarIcon: "w-6 h-6", thumb: "w-14 h-14", emptyBell: "w-16 h-16",
            headingBg: "bg-bg",
        };

    /** 上の行（題・すべて既読にする・閉じる）。**スマホと PC で同じものを使う**（違うのは寸法表と、閉じるを出すかだけ） */
    const header = (
        <div
            className="flex items-center gap-1 border-b border-white/5 flex-shrink-0"
            style={{ paddingLeft: 16, paddingRight: wide ? 16 : 4, minHeight: wide ? 44 : 56 }}
        >
            <h2 className="flex-1 min-w-0 font-semibold text-white" style={{ fontSize: M.title }}>
                {locale === "en" ? "Notifications" : "通知"}
            </h2>
            {/* **未読があるときだけ出す**——開いた時点で既読にするので、常に置くと「押しても何も起きないボタン」になる。
                出るのは「開けたまま新しい通知が届いた」とき */}
            {unread > 0 && (
                <button
                    type="button"
                    onClick={markAllRead}
                    className="inline-flex items-center gap-1 rounded-full text-link hover:bg-white/10 transition flex-shrink-0"
                    style={{ fontSize: 12, minHeight: 36, paddingLeft: 10, paddingRight: 10, touchAction: "manipulation" }}
                >
                    <CheckIcon className="w-4 h-4" aria-hidden="true" />
                    {locale === "en" ? "Mark all read" : "すべて既読にする"}
                </button>
            )}
            {/* 全画面のシートは**画面の中に閉じる口が要る**（PC の板は外側を
                押せば閉じるが、シートの外側は画面の外）。ベルを押しても
                閉じられるが、一覧を見ている人の指はベルまで戻らない */}
            {!wide && (
                <button
                    type="button"
                    onClick={closePanel}
                    aria-label={locale === "en" ? "Close notifications" : "通知を閉じる"}
                    className="inline-flex items-center justify-center rounded-full text-white/70 hover:text-white hover:bg-white/10 transition flex-shrink-0"
                    style={{ width: 44, height: 44, touchAction: "manipulation", WebkitTapHighlightColor: "transparent" }}
                >
                    <XMarkIcon className="w-6 h-6" />
                </button>
            )}
        </div>
    );

    /**
     * タブ。**1件も無いときは出さない。**
     * 🔴 モックの「お知らせ」は採れない（運営からの通知を書き込む側がコードに存在しない）。
     * 実データで絞れる4つ（すべて／いいね／コメント／フォロー）を保つ
     */
    const tabs = items.length > 0 ? (
        <div
            role="tablist"
            aria-label={locale === "en" ? "Filter notifications" : "通知の絞り込み"}
            className="flex gap-2 overflow-x-auto no-scrollbar border-b border-white/5 flex-shrink-0"
            style={{ paddingLeft: 16, paddingRight: 16, paddingTop: 8, paddingBottom: 8 }}
        >
            {NOTIF_TABS.map((key) => {
                const selected = tab === key;
                return (
                    <button
                        key={key}
                        type="button"
                        role="tab"
                        id={`notif-tab-${key}`}
                        aria-selected={selected}
                        aria-controls="notif-tabpanel"
                        // roving tabindex（停止点は選択中の1つだけ）
                        tabIndex={selected ? 0 : -1}
                        onClick={() => setTab(key)}
                        onKeyDown={onTabKeyDown}
                        // **選択中は白の塗りに墨**（白＝位置と選択。真鍮は合図の色で、選択は担わない）。
                        // 非選択は `/70`（`/46` が下限・`textContrast.test.ts`）
                        className={`${CHIP_HIT} flex-shrink-0 inline-flex items-center rounded-full transition ${selected ? CHIP_ON : CHIP_OFF}`}
                        style={{
                            ...CHIP_SIZE,
                            touchAction: "manipulation",
                            WebkitTapHighlightColor: "transparent",
                        }}
                    >
                        {TAB_LABEL[key][locale === "en" ? "en" : "ja"]}
                    </button>
                );
            })}
        </div>
    ) : null;

    /**
     * 1件も無いとき。**「まだ」「0件」「取れなかった」を分ける**（`status`）。
     * 読み込み中と失敗にはベルの絵と導線を出さない——「通知が無い」と言い切ることになる
     */
    const empty = (
        <div
            // スマホは残りの高さを取って**中央に置く**（モックの空の状態と同じ）。
            // PC の板は高さが中身で決まるので、余白だけで足りる
            className={`flex flex-col items-center justify-center text-center ${wide ? "" : "flex-1 min-h-0"}`}
            // 左右の余白は中の部品（`StateViews` の p-6＝24）が持つ
            style={{ paddingTop: wide ? 8 : 32, paddingBottom: wide ? 8 : 32 }}
        >
            {/* 失敗・読み込み中・0件は共通の形（`StateViews`・iOS の `ErrorBanner` と同じ並び）。
                失敗は「もう一度試す」を出さない——このベルは POLL_MS ごとに勝手に取り直す */}
            {status === "error" ? (
                <ErrorState
                    message={locale === "en"
                        ? "Couldn't load notifications. Retrying shortly."
                        : "通知を読み込めませんでした。しばらくすると取り直します。"}
                    locale={locale === "en" ? "en" : "ja"}
                    testId="notifications-error"
                />
            ) : status === "loading" ? (
                <LoadingState kind="rows" locale={locale === "en" ? "en" : "ja"} testId="notifications-loading" />
            ) : (
                <EmptyState
                    icon={<BellIcon className={M.emptyBell} />}
                    title={locale === "en" ? "No notifications yet" : "まだ通知はありません"}
                    message={locale === "en"
                        ? "Likes, comments, story replies, and new followers will show up here."
                        : "いいね、コメント、ストーリーへの返信、フォローがここに届きます。"}
                    // モックの「空の状態」にある「写真を投稿する」。
                    // **実在する画面へ送る**（`ROUTES.UPLOAD` = `/user/upload`）。絵だけのボタンは置かない
                    action={{ label: locale === "en" ? "Post a photo" : "写真を投稿する", href: ROUTES.UPLOAD, onClick: closePanel }}
                    testId="notifications-empty"
                />
            )}
        </div>
    );

    /** 一覧（区分の見出し＋行）。スマホは残りの高さいっぱい、PC は 384px で頭打ち */
    const list = (
        <div
            id="notif-tabpanel"
            role="tabpanel"
            aria-labelledby={`notif-tab-${tab}`}
            // **スクロールする枠は、キーボードでも掴めること。**
            // 中にリンクが1つも無いタブ（退会した人からのフォロー通知だけ、
            // など）は、これが無いと**キーボードだけでは一覧を送れない**
            // （WCAG 2.1.1）
            tabIndex={0}
            className={wide
                ? "max-h-96 overflow-y-auto overscroll-contain no-scrollbar"
                : "flex-1 min-h-0 overflow-y-auto overscroll-contain no-scrollbar"}
        >
            {/* **そのタブだけ空**のときは、全体が0件のときと別の文を出す。
                同じ「まだ届いていません」にすると、絞っていることを忘れた人に
                **通知が消えた**ように見える */}
            {groups.length === 0 ? (
                <EmptyState
                    message={locale === "en" ? "Nothing in this tab yet." : "このタブに届いた通知はまだありません。"}
                    testId="notifications-tab-empty"
                />
            ) : groups.map(({ bucket, rows }) => (
                <section key={bucket}>
                    {/* 見出しは貼り付ける（繰ると、いま何の区分を見ているか
                        分からなくなる）。**透けない下地**を敷かないと行が裏を通る */}
                    <h3
                        className={`sticky top-0 z-10 ${M.headingBg} font-semibold ${bucket === "new" ? "text-link" : "text-white/50"}`}
                        style={{ fontSize: M.heading, letterSpacing: "0.08em", paddingLeft: 16, paddingRight: 16, paddingTop: 6, paddingBottom: 6 }}
                    >
                        {BUCKET_LABEL[bucket][locale === "en" ? "en" : "ja"]}
                    </h3>
                    <ul className="divide-y divide-white/5">
                        {rows.map(({ n, key }) => {
                            // 退会した人のフォロー通知は、開く先が墓石になるのでリンクを外す。
                            // **判定は1か所で作る。** 迷ったら伏せる側（truthy 判定）
                            const isDeleted = !!n.deleted;
                            // 通知を起こした相手。フォローの通知は `byId` と
                            // `targetUserId` の両方に同じ値が入る（`follow.ts`）
                            const byUser = String(n.byId || n.targetUserId || "");
                            // 開く先が無い通知。**判定は1か所で作る**（アイコンだけ伏せて本文はリンクのまま、を作らない）:
                            // 退会した人のフォロー・ストーリーへの返信（個別ページが無く 404 になる）。
                            // メダルの通知は自分のプロフィールへ
                            const badgeKey = n.type === "badge" && isBadgeKey(n.key) ? n.key : null;
                            const badgeTier = typeof n.tier === "number" ? n.tier : 1;
                            // 季節の章で絵の無い年（`PRO_SEASON_ART`）は null → 無地のアイコンに落とす
                            const medalSrc = badgeKey ? badgeImage(badgeKey, badgeTier, false) : null;
                            const goesNowhere = (isDeleted && n.type === "follow") || n.type === "storyreply"
                                || (n.type === "storymention" && (!byUser || isDeleted))
                                || (n.type === "badge" && !myId);
                            // **フォローバック**（モック 05 の注釈③）。`FollowAction` をそのまま使う。
                            // 退会した人・相手が分からない行には出さない
                            const canFollowBack = n.type === "follow" && !isDeleted && !!byUser;
                            const body = (
                                <>
                                    <div className="min-w-0 flex-1">
                                        {/* `break-words`: 表示名は100文字まで通るので、
                                            空白の無い名前だと枠の外に出て**丸ごと読めなくなる**
                                            （実測: 名前の右端896px に対しパネル右端320px） */}
                                        <p className="text-white/85 leading-snug break-words" style={{ fontSize: M.body }}>
                                            {n.type === "follow" ? (
                                                <>
                                                    <UserPlusIcon className="w-3.5 h-3.5 text-link inline -mt-0.5 mr-1" />
                                                    {locale === "en"
                                                        ? <><span className="font-semibold">{n.byName}</span> followed you</>
                                                        : <><span className="font-semibold">{n.byName}</span> さんがあなたをフォローしました</>}
                                                </>
                                            ) : n.type === "like" ? (
                                                <>
                                                    <HeartIcon className="w-3.5 h-3.5 text-white inline -mt-0.5 mr-1" />
                                                    {locale === "en"
                                                        ? <><span className="font-semibold">{n.byName}</span> liked your photo</>
                                                        : <><span className="font-semibold">{n.byName}</span> さんがあなたの写真にいいねしました</>}
                                                </>
                                            ) : n.type === "storyreply" ? (
                                                <>
                                                    <ChatBubbleOvalLeftIcon className="w-3.5 h-3.5 text-accent inline -mt-0.5 mr-1" />
                                                    {locale === "en"
                                                        ? <><span className="font-semibold">{n.byName}</span> replied to your story</>
                                                        : <><span className="font-semibold">{n.byName}</span> さんがあなたのストーリーに返信しました</>}
                                                </>
                                            ) : n.type === "storymention" ? (
                                                <>
                                                    <ChatBubbleOvalLeftIcon className="w-3.5 h-3.5 text-accent inline -mt-0.5 mr-1" />
                                                    {locale === "en"
                                                        ? <><span className="font-semibold">{n.byName}</span> mentioned you in a story</>
                                                        : <><span className="font-semibold">{n.byName}</span> さんがストーリーであなたをメンションしました</>}
                                                </>
                                            ) : n.type === "badge" ? (
                                                // 名前は画面の表から（言語に合わせる）。知らない鍵はサーバーが入れた名前
                                                locale === "en"
                                                    ? <>You earned the <span className="font-semibold">{badgeKey ? badgeLabel(badgeKey, badgeTier, "en") : n.byName}</span> medal</>
                                                    : <><span className="font-semibold">{badgeKey ? badgeLabel(badgeKey, badgeTier, "ja") : n.byName}</span>のメダルを手に入れました</>
                                            ) : n.type === "inspired" ? (
                                                <>
                                                    <CameraIcon className="w-3.5 h-3.5 text-accent inline -mt-0.5 mr-1" />
                                                    {locale === "en"
                                                        ? <><span className="font-semibold">{n.byName}</span> took a photo inspired by yours</>
                                                        : <><span className="font-semibold">{n.byName}</span> さんがあなたの写真を見て撮影しました</>}
                                                </>
                                            ) : n.type === "storyshare" ? (
                                                <>
                                                    <PhotoIcon className="w-3.5 h-3.5 text-accent inline -mt-0.5 mr-1" />
                                                    {locale === "en"
                                                        ? <><span className="font-semibold">{n.byName}</span> shared your photo in a story</>
                                                        : <><span className="font-semibold">{n.byName}</span> さんがあなたの写真をストーリーで紹介しました</>}
                                                </>
                                            ) : n.type === "commentreply" ? (
                                                <>
                                                    <ChatBubbleOvalLeftIcon className="w-3.5 h-3.5 text-accent inline -mt-0.5 mr-1" />
                                                    {locale === "en"
                                                        ? <><span className="font-semibold">{n.byName}</span> replied to your comment</>
                                                        : <><span className="font-semibold">{n.byName}</span> さんがあなたのコメントに返信しました</>}
                                                </>
                                            ) : n.type === "commentmention" ? (
                                                <>
                                                    <ChatBubbleOvalLeftIcon className="w-3.5 h-3.5 text-accent inline -mt-0.5 mr-1" />
                                                    {locale === "en"
                                                        ? <><span className="font-semibold">{n.byName}</span> mentioned you in a comment</>
                                                        : <><span className="font-semibold">{n.byName}</span> さんがコメントであなたをメンションしました</>}
                                                </>
                                            ) : n.type === "comment" ? (
                                                <>
                                                    <ChatBubbleOvalLeftIcon className="w-3.5 h-3.5 text-accent inline -mt-0.5 mr-1" />
                                                    {locale === "en"
                                                        ? <><span className="font-semibold">{n.byName}</span> commented on your photo</>
                                                        : <><span className="font-semibold">{n.byName}</span> さんがあなたの写真にコメントしました</>}
                                                    {/* 本文の1行（2026-11-18・案 B4、板 Notifications「：「稜線の色がきれいですね」」）。
                                                        古い行（抜粋を持たない）・消されたコメントは今までどおりの文だけ */}
                                                    {typeof n.text === "string" && n.text.trim() !== "" && (
                                                        <span data-testid="notif-comment-excerpt">
                                                            {locale === "en" ? `: “${n.text}”` : `：「${n.text}」`}
                                                        </span>
                                                    )}
                                                </>
                                            ) : null /* 知らない種類は何も出さない。
                                                以前はここが「旅立たせました！」の分岐で、
                                                将来わけの分からない通知が全部その文言で出る作りだった */}
                                        </p>
                                        <p className="text-white/50" style={{ fontSize: M.time, marginTop: 2 }}>{fmtTime(n.t, bucket)}</p>
                                    </div>
                                    {/* どの写真のことかが分かるよう、右端にその写真を出す */}
                                    {/* **ストーリーのサムネは出さない。** 返信の通知が持つ
                                        `photoSrc` は24時間で消えるストーリーの画像で、
                                        通知の方は残る＝**古い返信通知はすべて灰色の四角**に
                                        なる。写真の通知は消えない限り出し続けてよい */}
                                    {n.type !== "follow" && n.type !== "storyreply" && n.type !== "storymention" && n.photoSrc && byUser && (
                                        // eslint-disable-next-line @next/next/no-img-element
                                        <img src={publicImageUrl(n.photoSrc)} alt="" loading="lazy" className={`${M.thumb} rounded-lg object-cover bg-white/10 flex-shrink-0`} />
                                    )}
                                </>
                            );
                            return (
                                <li
                                    key={key}
                                    className="flex items-start gap-3 hover:bg-white/5 transition-colors"
                                    style={{ paddingLeft: 16, paddingRight: 16, paddingTop: 12, paddingBottom: 12 }}
                                >
                                    {/* 左のアイコンは相手のプロフィールへ。
                                        名前だけだと、名前未設定の人は既定名で表示されて
                                        誰なのか辿れず、フォローしに行けないため */}
                                    {n.type === "badge" ? (
                                        // メダルの通知は、相手の顔の代わりにメダルの絵
                                        medalSrc ? (
                                            // eslint-disable-next-line @next/next/no-img-element
                                            <img src={medalSrc} alt="" loading="lazy" className={`${M.avatar} flex-shrink-0 object-contain`} data-testid="notif-medal" />
                                        ) : (
                                            <span className="flex-shrink-0">
                                                <UserAvatar userId="" className={M.avatar} iconClassName={M.avatarIcon} />
                                            </span>
                                        )
                                    ) : isDeleted ? (
                                        // 退会した人。名前は既にサーバーが伏せてある
                                        <span className="flex-shrink-0">
                                            <UserAvatar userId="" className={M.avatar} iconClassName={M.avatarIcon} />
                                        </span>
                                    ) : byUser ? (
                                        <Link
                                            href={ROUTES.USER_PROFILE(byUser)}
                                            onClick={closePanel}
                                            aria-label={locale === "en" ? `Open ${n.byName}'s profile` : `${n.byName} さんのプロフィール`}
                                            className="flex-shrink-0 rounded-full active:scale-95 transition"
                                            style={{ touchAction: "manipulation" }}
                                        >
                                            <UserAvatar userId={byUser} name={n.byName} className={M.avatar} iconClassName={M.avatarIcon} />
                                        </Link>
                                    ) : n.photoSrc ? (
                                        // eslint-disable-next-line @next/next/no-img-element
                                        <img src={publicImageUrl(n.photoSrc)} alt="" loading="lazy" className={`${M.avatar} rounded-lg object-cover bg-white/10 flex-shrink-0`} />
                                    ) : (
                                        // **空の `src` を出さない**（灰色の四角が黙って残る）。人型のアイコンに落とす
                                        <span className="flex-shrink-0">
                                            <UserAvatar userId="" className={M.avatar} iconClassName={M.avatarIcon} />
                                        </span>
                                    )}
                                    {goesNowhere ? (
                                        <div className="flex items-start gap-3 min-w-0 flex-1">{body}</div>
                                    ) : (
                                        <Link
                                            href={n.type === "badge" && myId ? ROUTES.USER_PROFILE(myId)
                                                : n.type === "follow" && n.targetUserId ? ROUTES.USER_PROFILE(n.targetUserId)
                                                : n.type === "storymention" && byUser ? ROUTES.USER_PROFILE(byUser)
                                                : n.type === "commentreply" || n.type === "commentmention" || n.type === "comment" ? commentReplyHref(n.photoId, n.commentId) : ROUTES.PHOTO(n.photoId)}
                                            onClick={closePanel}
                                            className="flex items-start gap-3 min-w-0 flex-1 active:opacity-80 transition"
                                            style={{ touchAction: "manipulation", WebkitTapHighlightColor: "transparent" }}
                                        >
                                            {body}
                                        </Link>
                                    )}
                                    {/* **リンクの外に置く。** 中に入れると
                                        `<a>` の中に `<button>` が入り（不正な入れ子）、
                                        押すと行のリンクごと発火してプロフィールへ飛ぶ */}
                                    {canFollowBack && (
                                        <div className="flex-shrink-0 self-center">
                                            <FollowAction
                                                targetUserId={byUser}
                                                isOwner={false}
                                                isAuthenticated={isAuthenticated}
                                                locale={locale === "en" ? "en" : "ja"}
                                                variant="followBack"
                                                // **誰をフォローバックするのかを読み上げに出す。**
                                                // 文言だけだと「フォローバック、ボタン」が
                                                // 人数ぶん続いて区別が付かない
                                                ariaLabel={locale === "en"
                                                    ? `Follow ${n.byName} back`
                                                    : `${n.byName} さんをフォローバック`}
                                                // **返し終わったら消す。** 残すと「フォロー中」
                                                // ＝押すと解除のボタンが、密に並ぶ行の中に
                                                // 32px で居座る（誤タップで無確認に解除される）
                                                hideWhenFollowing
                                                targetName={n.byName}
                                            />
                                        </div>
                                    )}
                                </li>
                            );
                        })}
                    </ul>
                </section>
            ))}
        </div>
    );

    return (
        <div className="relative">
            <button
                ref={bellRef}
                onClick={toggleOpen}
                aria-label={locale === "en" ? "Notifications" : "通知"}
                aria-describedby={unread > 0 ? unreadDescId : undefined}
                aria-expanded={open}
                // **探す・メニューと同じ丸い押し面**（iOS v2: 箱なし・44px・アイコン17px・線1.6）。
                // 以前はここだけ `rounded-md` で、スマホでは rem の `w-11` が 38.5px に縮んでいた
                className={HEADER_ICON_BTN}
                style={HEADER_ICON_BTN_STYLE}
            >
                <BellIcon aria-hidden="true" style={HEADER_ICON_STYLE} />
                {/* **未読は 8px の真鍮の点＋黒 2px の縁**（真鍮＝合図）。**数は読み上げに渡す**——点は `aria-hidden`、
                    「未読 N 件」は `aria-describedby` で結ぶ（名前に混ぜると、数が変わるたびに呼び名が変わる） */}
                {unread > 0 && (
                    <span
                        aria-hidden="true"
                        data-unread-dot={unread}
                        className="absolute rounded-full bg-accent"
                        style={{ top: 10, right: 10, width: 8, height: 8, boxShadow: "0 0 0 2px var(--color-bar)" }}
                    />
                )}
            </button>
            {unread > 0 && (
                // **`hidden` にする**（`sr-only` ではなく）——`aria-describedby` は隠れた要素も拾う。`sr-only` だと二度読む
                <span id={unreadDescId} hidden>
                    {locale === "en" ? `${unread} unread` : `未読 ${unread} 件`}
                </span>
            )}

            {open && (wide ? (
                /* ───── PC（1024px 以上）: ベルから吊る板 ─────
                   **モックを横に伸ばさない**（owner の指示）。一覧は
                   `NOTIFS_MAX = 50` で頭打ちなので、板のまま高さで繰る。
                   幅だけ 320px → 384px に広げた（本文を 14px にすると
                   320px では2行が3行に割れる）。 */
                <>
                    {createPortal(
                        <div className="fixed inset-0 z-40" onClick={closePanel} aria-hidden="true" />,
                        document.body,
                    )}
                    <div className="absolute right-0 top-full mt-2 z-50 w-96 max-w-[85vw] rounded-2xl bg-surface-2/95 backdrop-blur-md ring-1 ring-line shadow-2xl overflow-hidden story-media-in">
                        {header}
                        {tabs}
                        {items.length === 0 ? empty : list}
                    </div>
                </>
            ) : createPortal(
                /* ───── スマホ: モックのとおり「1画面ぶんの通知一覧」 ─────
                   **body へポータルする。** ヘッダーが `backdrop-blur` を
                   持つと、CSS 仕様により固定配置の**包含ブロックが
                   ヘッダーになる**——ベルの中に置いたままでは
                   `fixed inset-0` が画面いっぱいにならない（いまのヘッダーは
                   ぼかしを持たないが、戻しても壊れないよう出したまま。
                   `HeaderNav` がメニューを body へ出しているのと同じ）。

                   **ヘッダーの下から始める。** モックもヘッダー（ロゴ・
                   探す・ベル・メニュー）を残したまま下に一覧を敷いているので、
                   `HeaderNav` のメニューと同じく、ヘッダーの実際の高さ
                   （`--header-h`・上の安全領域込み）に合わせる。ベルがそのまま
                   閉じる口として残る。 */
                <div
                    ref={sheetRef}
                    role="dialog"
                    aria-modal="true"
                    aria-label={locale === "en" ? "Notifications" : "通知"}
                    className="fixed left-0 right-0 bottom-0 top-[calc(var(--header-h)_+_var(--app-banner-h,0px))] z-50 flex flex-col bg-bg"
                    // ホームインジケーターの下に一覧の最後の行が隠れないように
                    style={{ paddingBottom: "env(safe-area-inset-bottom, 0px)" }}
                >
                    {header}
                    {tabs}
                    {items.length === 0 ? empty : list}
                </div>,
                document.body,
            ))}
        </div>
    );
}
