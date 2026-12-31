"use client";

import { usableRows } from "../../lib/utils/apiRows";
import React, { useEffect, useState, useCallback, useRef, useId } from "react";
import { useCloseOnHeaderPress } from "../../lib/hooks/useCloseOnHeaderPress";
import { useIsWide } from "../../lib/hooks/useIsWide";
import { createPortal } from "react-dom";
import Link from "next/link";
import { BellIcon, ChatBubbleOvalLeftIcon, HeartIcon, UserPlusIcon, CheckIcon } from "@heroicons/react/24/outline";
import { userFetch } from "../../lib/utils/api";
import { useLocale } from "../i18n/context";
import { useAuth } from "../auth/context";
import { ROUTES, hasPhotoPage } from "../../lib/routes";
import UserAvatar from "./UserAvatar";
import { FollowAction } from "./FollowButton";
import ChipCheck from "./ChipCheck";
import { CHIP_ON, CHIP_OFF, CHIP_SIZE, CHIP_HIT } from "./chipStyles";
import { publicImageUrl } from "@/lib/utils/seo";
import { useEscapeKey } from "../../lib/hooks/useEscapeKey";
import { HEADER_ICON_BTN, HEADER_ICON_BTN_STYLE, HEADER_ICON_STYLE } from "./headerIcon";
import { useFocusTrap } from "../../lib/hooks/useFocusTrap";
import { lockBodyScroll, unlockBodyScroll } from "../../lib/utils/scrollLock";
import { nextTabIndex } from "../../lib/utils/tabKeys";
import { calendarDaysAgo, relativeTime } from "../../lib/utils/relativeTime";
import { EmptyState, ErrorState, LoadingState } from "./StateViews";
import OfflineBand from "./OfflineBand";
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
    /** `comment` だけ（2026-11-18 から・案 B4）: 本文の抜粋（サーバーが 80 字で切る）。文の下に出す */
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
 * 行の文（iOS `NotificationText.line`）。太字の名前のすぐ後ろに続けるので、頭に空白を持つ。メダルは文の形が違う。
 * ここに無い種類は文を出さない（以前は知らない種類が全部「旅立たせました！」になっていた）
 */
const LINE: Partial<Record<Notif["type"], { ja: string; en: string }>> = {
    follow: { ja: " があなたをフォローしました", en: " followed you" },
    like: { ja: " があなたの写真にいいねしました", en: " liked your photo" },
    comment: { ja: " がコメントしました", en: " commented on your photo" },
    storyreply: { ja: " がストーリーに返信しました", en: " replied to your story" },
    storymention: { ja: " がストーリーであなたをメンションしました", en: " mentioned you in a story" },
    commentreply: { ja: " があなたのコメントに返信しました", en: " replied to your comment" },
    commentmention: { ja: " がコメントであなたをメンションしました", en: " mentioned you in a comment" },
    inspired: { ja: " があなたの写真を見て撮影しました", en: " took a photo inspired by yours" },
    storyshare: { ja: " があなたの写真をストーリーで紹介しました", en: " shared your photo in a story" },
};

/** 名前の後ろの文。まとめたいいねは「 ほか3人がいいねしました」 */
function restOf(type: Notif["type"], others: number, en: boolean): string {
    if (type === "like" && others > 0) {
        return en ? ` and ${others} ${others === 1 ? "other" : "others"} liked your photo` : ` ほか${others}人がいいねしました`;
    }
    return LINE[type]?.[en ? "en" : "ja"] ?? "";
}

type Row = { n: Notif; key: string; unread: boolean };
/** 一覧の1行。`n` はまとめた中でいちばん新しい1件、`others` は残りの人数、`second` は2人目 */
type Entry = Row & { others: number; second?: Notif };

/**
 * **同じ写真へのいいねを1行にまとめる**（iOS `NotificationText.collapse`）。時期の区分の中で掛ける——昨日のいいねを今日の行に入れない。
 * 並びは変えず、まとめた行はいちばん新しい1件の位置に出る。まとめた中に未読が1つでもあれば未読。
 * 人は `byId`、無ければ名前で数え、どちらも無ければ別の人とみなす。写真の分からないいいねはまとめない
 */
export function collapseLikes(rows: Row[]): Entry[] {
    const out: Entry[] = [];
    const byPhoto = new Map<string, { entry: Entry; people: Set<string> }>();
    for (const row of rows) {
        const { n } = row;
        if (n.type !== "like" || !n.photoId) { out.push({ ...row, others: 0 }); continue; }
        const person = n.byId ? `id:${n.byId}` : n.byName ? `name:${n.byName}` : `row:${row.key}`;
        const met = byPhoto.get(n.photoId);
        if (!met) {
            // いいねが増えても同じ行のままにする（鍵に時刻を入れると作り直しになる）
            const entry: Entry = { ...row, key: `like-${n.photoId}`, others: 0 };
            byPhoto.set(n.photoId, { entry, people: new Set([person]) });
            out.push(entry);
            continue;
        }
        if (!met.people.has(person)) {
            met.people.add(person);
            met.entry.others++;
            met.entry.second ??= n;
        }
        met.entry.unread ||= row.unread;
    }
    return out;
}

type LineIcon = React.ComponentType<React.SVGProps<SVGSVGElement>>;
/** その種類だけ0件のときの案内（印はその種類の物・板 Notify_sheet_sp_empty） */
const TAB_EMPTY: Record<Exclude<NotifTab, "all">, { icon: LineIcon; ja: [string, string]; en: [string, string] }> = {
    like: { icon: HeartIcon, ja: ["まだいいねは届いていません", "写真にいいねが付くと、ここに並びます。"], en: ["No likes yet", "Likes on your photos will show up here."] },
    comment: { icon: ChatBubbleOvalLeftIcon, ja: ["まだコメントは届いていません", "コメントや返信が届くと、ここに並びます。"], en: ["No comments yet", "Comments and replies will show up here."] },
    follow: { icon: UserPlusIcon, ja: ["まだフォローは届いていません", "フォローされると、ここに並びます。"], en: ["No follows yet", "New followers will show up here."] },
};

/**
 * 時間の区分（iOS `NotificationGroups`）。**何が新しかったかは、見出しではなく行の頭の真鍮の点で示す**
 */
export type NotifBucket = "today" | "yesterday" | "week" | "older";

export const BUCKET_ORDER: readonly NotifBucket[] = ["today", "yesterday", "week", "older"] as const;

const BUCKET_LABEL: Record<NotifBucket, { ja: string; en: string }> = {
    today: { ja: "今日", en: "Today" },
    yesterday: { ja: "昨日", en: "Yesterday" },
    week: { ja: "今週", en: "This week" },
    older: { ja: "それ以前", en: "Earlier" },
};

// 暦日の差は `lib/utils/relativeTime.ts`（コメントの「何分前」と共用・2026-11-30）

/**
 * どの見出しの下に置くか。暦の日で数え、先の時刻（端末の時計のずれ）は今日に入れる。
 * 読めない時刻は**末尾**へ（先頭に混ぜると、壊れた行が毎回一番上に出る）
 */
export function bucketOf(t: string, now: number): NotifBucket {
    const at = Date.parse(t);
    if (isNaN(at)) return "older";
    const days = calendarDaysAgo(at, now);
    if (days <= 0) return "today";
    if (days === 1) return "yesterday";
    if (days < 7) return "week";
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
     * 未読の点の境界（この時刻以降の行に点を付ける）。**バッジ（`unread`）とは別に持つ**——バッジは開いた瞬間に 0 になる。
     * 🔴 位置ではなく時刻で持つ。未読は「先頭 N 件」という位置の数なので、タブで絞ったあとの並びに当てると食い違う。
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
    //   （読み終わった通知に、点が付き続ける）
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
            // **点の境界は、既読化の世代で捨てない**（「開いたときに何が新しかったか」なので、生の `unread` から作る）。
            // 先頭 N 件のうち、**読める時刻の最小**を取る（1件だけを見ると、その行が壊れているだけで全部の点が消える）。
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
                // 届いたぶん（より新しい `t`）は境界より後ろ＝点が付く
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
        // 🔴 **閉じたら境界を捨てる**——すぐ開き直したときに、読み終わった通知に点が付き続ける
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

    // 未読はタブで絞る前の全件に付ける → タブで絞る → 区分に分ける → 区分の中でいいねをまとめる、の順。
    // **key に並びの番号を混ぜない**——先頭に1件入ると全部の行が作り直され、フォーカスが `<body>` へ落ちる
    const allRows: Row[] = items.map((n) => ({
        n, key: `${n.type}-${n.byId ?? ""}-${n.photoId || n.targetUserId || ""}-${n.t}`,
        unread: newSince !== null && Date.parse(n.t) >= newSince,
    }));
    const shownRows = allRows.filter(({ n }) => inTab(n.type, tab));
    const groups = BUCKET_ORDER
        .map((bucket) => ({ bucket, rows: collapseLikes(shownRows.filter(({ n }) => bucketOf(n.t, now) === bucket)) }))
        .filter((g) => g.rows.length > 0);
    /** チップに添える未読の数（「すべて」には出さない） */
    const unreadIn = (key: NotifTab) => (key === "all" ? 0 : allRows.filter((r) => r.unread && inTab(r.n.type, key)).length);
    const lang = locale === "en" ? "en" : "ja";

    /**
     * 上の行（題・すべて既読にする・閉じる）。
     *
     * スマホは下から出るシートの頭（左に「閉じる」、中央に題）、PC は左に題。「すべて既読にする」は1つだけ書いて両方で使う
     */
    const title = <h2 className="m-0 min-w-0 truncate text-center font-semibold text-white" style={{ fontSize: 17, lineHeight: "24px" }}>{locale === "en" ? "Notifications" : "お知らせ"}</h2>;
    // **未読があるときだけ出す。** 開いた時点で既読にする（`toggleOpen`）ので、常に置くと「押しても何も起きないボタン」になる。
    // 出るのは「開けたまま新しい分が届いた」とき（60秒ごとの取り直し）。消えるのは鈴の点だけで、行の点は残る（`markAllRead`）
    const readAll = unread > 0 && (
        <button
            type="button"
            onClick={markAllRead}
            className="inline-flex items-center justify-end gap-1 rounded font-semibold text-accent whitespace-nowrap hover:text-accent-strong transition-colors focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent"
            style={{ fontSize: 13, lineHeight: "18px", minHeight: 44, touchAction: "manipulation" }}
        >
            <CheckIcon className="max-[374px]:hidden" style={{ width: 16, height: 16 }} aria-hidden="true" />
            {locale === "en" ? "Mark all read" : "すべて既読にする"}
        </button>
    );
    const header = wide ? (
        <div className="flex items-center justify-between gap-3 flex-shrink-0 px-5 pt-1" style={{ minHeight: 56 }}>{title}{readAll}</div>
    ) : (
        <div className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] max-[374px]:grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-2 flex-shrink-0 px-5" style={{ height: 44 }}>
            {/* シートは**画面の中に閉じる口が要る**（ベルは後ろの暗い所に隠れる） */}
            <button
                type="button"
                onClick={closePanel}
                aria-label={locale === "en" ? "Close notifications" : "お知らせを閉じる"}
                className="justify-self-start rounded text-white hover:text-white/80 transition-colors focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent"
                style={{ fontSize: 17, lineHeight: "24px", minHeight: 44, minWidth: 44, touchAction: "manipulation", WebkitTapHighlightColor: "transparent" }}
            >
                {locale === "en" ? "Close" : "閉じる"}
            </button>
            {title}
            <span className="justify-self-end inline-flex">{readAll}</span>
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
            aria-label={locale === "en" ? "Filter notifications" : "お知らせの絞り込み"}
            className="flex gap-1.5 overflow-x-auto no-scrollbar border-b border-line flex-shrink-0 px-5 pt-2 pb-3"
        >
            {NOTIF_TABS.map((key) => {
                const selected = tab === key;
                const count = unreadIn(key);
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
                        // 共通のチップ（36・当たり 44）。上下の当たり 4 は並びの余白に収まる
                        className={`${CHIP_HIT} flex-shrink-0 inline-flex items-center gap-1 rounded-full transition ${selected ? CHIP_ON : CHIP_OFF}`}
                        style={{
                            ...CHIP_SIZE,
                            touchAction: "manipulation",
                            WebkitTapHighlightColor: "transparent",
                        }}
                    >
                        {selected && <ChipCheck />}
                        {TAB_LABEL[key][lang]}
                        {count > 0 && (
                            <span className={`tabular-nums font-normal ${selected ? "text-accent" : "text-text-3"}`} style={{ fontSize: 12 }}>
                                <span className="sr-only">{locale === "en" ? ", unread " : "、未読 "}</span>{count}
                            </span>
                        )}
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
            // スマホは残りの高さを取って**中央に置く**。PC の板は高さが中身で決まる
            className={`flex flex-col items-center ${status === "loading" ? "" : "justify-center py-2"} text-center overflow-y-auto ${wide ? "" : "flex-1 min-h-0"}`}
        >
            {/* 失敗・読み込み中・0件は共通の形（`StateViews`・iOS の `ErrorBanner` と同じ並び）。
                このベルは POLL_MS ごとに自分でも取り直すが、待たずに押せる「もう一度読み込む」も出す（板 Notify_sheet_sp_error） */}
            {status === "error" ? (
                <ErrorState
                    title={locale === "en" ? "Couldn't load notifications" : "お知らせを読み込めませんでした"}
                    message={locale === "en"
                        ? "Your notifications are still there.\nThis will also reload by itself shortly."
                        : "届いたお知らせは消えていません。\nしばらくすると、自動でも読み直します。"}
                    onRetry={load}
                    locale={lang}
                    testId="notifications-error"
                />
            ) : status === "loading" ? (
                <LoadingState bones={<NotifBones />} locale={lang} testId="notifications-loading" />
            ) : (
                <EmptyState
                    icon={BellIcon}
                    title={locale === "en" ? "No notifications yet" : "まだお知らせはありません"}
                    message={locale === "en"
                        ? "Post a photo and its likes and comments will arrive here.\nNew followers, story replies, and medals arrive here too."
                        : "写真を投稿すると、いいねやコメントがここに届きます。\nフォロー、ストーリーへの返信、メダルも届きます。"}
                    action={{ label: locale === "en" ? "Post a photo" : "写真を投稿する", href: ROUTES.UPLOAD, onClick: closePanel }}
                    testId="notifications-empty"
                />
            )}
        </div>
    );

    /** 一覧（区分の見出し＋行）。スマホは残りの高さいっぱい、PC は画面の下から 24 上まで（板の高さの上限は箱が持つ） */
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
            className="flex-1 min-h-0 overflow-y-auto overscroll-contain no-scrollbar pb-6 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent"
        >
            {/* **前に読めた分は残し、新しい分を読めなかったことを上で言う**（板 Notify の11）。古い一覧を最新だと思わせない。
                読み直せたら `status` が戻って消える */}
            {status === "error" && (
                <div role="status" className="px-5 pt-3">
                    <OfflineBand
                        failed={{
                            title: locale === "en" ? "Couldn't load new ones"
                                : <><span className="inline-block">新しい分を</span><span className="inline-block">読み込めませんでした</span></>,
                            note: locale === "en" ? "Showing what you've seen before" : "前に見た分を出しています",
                        }}
                        locale={lang}
                        onRetry={load}
                        testId="notifications-stale"
                        className="!bg-accent-soft"
                    />
                </div>
            )}
            {/* **そのタブだけ空**のときは、全体が0件のときと別の文を出す。
                同じ「まだ届いていません」にすると、絞っていることを忘れた人に
                **通知が消えた**ように見える */}
            {groups.length === 0 && tab !== "all" ? (
                <EmptyState
                    icon={TAB_EMPTY[tab].icon}
                    title={TAB_EMPTY[tab][lang][0]}
                    message={`${TAB_EMPTY[tab][lang][1]}\n${locale === "en" ? "Everything else is under “All”." : "ほかのお知らせは「すべて」で見られます。"}`}
                    lineAction
                    action={{
                        label: locale === "en" ? "See all notifications" : "すべてのお知らせを見る",
                        // 押したボタンは消えるので、選ばれたチップへフォーカスを移す
                        onClick: () => { setTab("all"); document.getElementById("notif-tab-all")?.focus(); },
                    }}
                    testId="notifications-tab-empty"
                />
            ) : groups.map(({ bucket, rows }) => (
                <section key={bucket} className="mt-2">
                    {/* 見出しは貼り付ける（繰ると、いま何の区分を見ているか
                        分からなくなる）。**透けない下地**を敷かないと行が裏を通る */}
                    <h3
                        className="m-0 sticky top-0 z-20 bg-surface-5 px-5 pt-3 pb-1 eyebrow eyebrow-line normal-case! text-accent"
                    >
                        {BUCKET_LABEL[bucket][lang]}
                    </h3>
                    <ul className="m-0 p-0" style={{ listStyle: "none" }}>
                        {rows.map(({ n, key, unread: isNew, others, second }) => {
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
                            const who = n.byName || (locale === "en" ? "Someone" : "だれか");
                            const body = (
                                <>
                                    <div className="min-w-0 flex-1">
                                        {/* `break-words`: 表示名は100文字まで通るので、
                                            空白の無い名前だと枠の外に出て**丸ごと読めなくなる**
                                            （実測: 名前の右端896px に対しパネル右端320px） */}
                                        {/* 文は言葉の切れ目で折る（使えないブラウザは今までどおり）。名前だけを太く白く */}
                                        <p data-testid="notif-line" className="m-0 text-text-2 break-words [word-break:auto-phrase]" style={{ fontSize: 15, lineHeight: "22px" }}>
                                            {isNew && <span className="sr-only">{locale === "en" ? "Unread, " : "未読、"}</span>}
                                            {n.type === "badge" ? (
                                                // 名前は画面の表から（言語に合わせる）。知らない鍵はサーバーが入れた名前
                                                locale === "en"
                                                    ? <>You earned the <b className="font-semibold text-white">{badgeKey ? badgeLabel(badgeKey, badgeTier, "en") : n.byName}</b> medal</>
                                                    : <><b className="font-semibold text-white">{badgeKey ? badgeLabel(badgeKey, badgeTier, "ja") : n.byName}</b>のメダルを手に入れました</>
                                            ) : LINE[n.type] && (
                                                <><b className="font-semibold text-white">{who}</b>{restOf(n.type, others, locale === "en")}</>
                                            )}
                                        </p>
                                        {/* 本文の抜粋（80字まで）は次の行に、3行まで。古い行（抜粋を持たない）と消されたコメントは文だけ。
                                            鉤括弧の左の空きの分だけ内へ寄せ、文の左端とそろえる */}
                                        {n.type === "comment" && typeof n.text === "string" && n.text.trim() !== "" && (
                                            <p data-testid="notif-comment-excerpt" className="m-0 mt-0.5 text-text-2 break-words line-clamp-3"
                                               style={{ fontSize: 15, lineHeight: "22px", textIndent: locale === "en" ? undefined : "-0.5em" }}>
                                                {locale === "en" ? `“${n.text}”` : `「${n.text}」`}
                                            </p>
                                        )}
                                        <p className="m-0 mt-0.5 text-text-3 tabular-nums" style={{ fontSize: 12, lineHeight: "16px" }}>{now ? relativeTime(n.t, lang, now) : ""}</p>
                                    </div>
                                    {/* どの写真のことかが分かるよう、右端にその写真を出す */}
                                    {/* **ストーリーのサムネは出さない。** 返信の通知が持つ
                                        `photoSrc` は24時間で消えるストーリーの画像で、
                                        通知の方は残る＝**古い返信通知はすべて灰色の四角**に
                                        なる。写真の通知は消えない限り出し続けてよい */}
                                    {n.type !== "follow" && n.type !== "storyreply" && n.type !== "storymention" && n.photoSrc && byUser && (
                                        // eslint-disable-next-line @next/next/no-img-element
                                        <img src={publicImageUrl(n.photoSrc)} alt="" loading="lazy" className="w-[44px] h-[44px] rounded-md object-cover bg-white/10 flex-shrink-0" />
                                    )}
                                </>
                            );
                            return (
                                <li
                                    key={key}
                                    className="relative flex items-center gap-3 px-5 py-1 min-h-[68px] hover:bg-white/5 transition-colors"
                                >
                                    {isNew && <span aria-hidden="true" data-testid="notif-unread" className="absolute left-2 top-1/2 h-2 w-2 -translate-y-1/2 rounded-full bg-accent" />}
                                    {/* 左のアイコンは相手のプロフィールへ。
                                        名前だけだと、名前未設定の人は既定名で表示されて
                                        誰なのか辿れず、フォローしに行けないため */}
                                    {n.type === "badge" ? (
                                        // メダルの通知は、相手の顔の代わりにメダルの絵
                                        medalSrc ? (
                                            // eslint-disable-next-line @next/next/no-img-element
                                            <img src={medalSrc} alt="" loading="lazy" className="w-[44px] h-[44px] flex-shrink-0 object-contain" data-testid="notif-medal" />
                                        ) : (
                                            <Faces lead={{ ...n, deleted: true }} />
                                        )
                                    ) : isDeleted ? (
                                        // 退会した人。名前は既にサーバーが伏せてある
                                        <Faces lead={n} second={second} />
                                    ) : byUser ? (
                                        <Link
                                            href={ROUTES.USER_PROFILE(byUser)}
                                            onClick={closePanel}
                                            aria-label={locale === "en" ? `Open ${who}'s profile` : `${who}さんのプロフィール`}
                                            className="flex-shrink-0 rounded-full active:scale-95 transition"
                                            style={{ touchAction: "manipulation" }}
                                        >
                                            <Faces lead={n} second={second} />
                                        </Link>
                                    ) : n.photoSrc ? (
                                        // eslint-disable-next-line @next/next/no-img-element
                                        <img src={publicImageUrl(n.photoSrc)} alt="" loading="lazy" className="w-[44px] h-[44px] rounded-md object-cover bg-white/10 flex-shrink-0" />
                                    ) : (
                                        // **空の `src` を出さない**（灰色の四角が黙って残る）。人型のアイコンに落とす
                                        <Faces lead={n} second={second} />
                                    )}
                                    {goesNowhere ? (
                                        <div className="flex items-center gap-3 min-w-0 flex-1">{body}</div>
                                    ) : (
                                        <Link
                                            href={n.type === "badge" && myId ? ROUTES.USER_PROFILE(myId)
                                                : n.type === "follow" && n.targetUserId ? ROUTES.USER_PROFILE(n.targetUserId)
                                                : n.type === "storymention" && byUser ? ROUTES.USER_PROFILE(byUser)
                                                : n.type === "commentreply" || n.type === "commentmention" || n.type === "comment" ? commentReplyHref(n.photoId, n.commentId) : ROUTES.PHOTO(n.photoId)}
                                            onClick={closePanel}
                                            className="flex items-center gap-3 min-w-0 flex-1 min-h-[60px] active:opacity-80 transition"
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
                                                    : `${n.byName}さんをフォローバック`}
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
            {/* サーバーは新しい方から50件だけ持つ。下まで見た人に、続きがあるのか分からないままにしない */}
            {groups.length > 0 && <p className="m-0 px-5 pt-6 text-center text-xs text-text-3">{locale === "en" ? "No earlier activity" : "これより前のお知らせはありません"}</p>}
        </div>
    );

    return (
        <div className="relative">
            <button
                ref={bellRef}
                onClick={toggleOpen}
                aria-label={locale === "en" ? "Notifications" : "お知らせ"}
                aria-describedby={unread > 0 ? unreadDescId : undefined}
                aria-expanded={open}
                // **探す・メニューと同じ丸い押し面**（iOS v2: 箱なし・44px・アイコン17px・線1.6）。
                // 以前はここだけ `rounded-md` で、スマホでは rem の `w-11` が 38.5px に縮んでいた
                className={HEADER_ICON_BTN}
                style={HEADER_ICON_BTN_STYLE}
            >
                <BellIcon aria-hidden="true" style={HEADER_ICON_STYLE} />
                {/* **未読は 8px の真鍮の点＋黒 2px の縁**（iOS・デザインシステム「黒塗りの真鍮」:
                    真鍮＝合図）。以前は数字入りの丸（「9+」まで）だった。
                    **数は読み上げに渡す**——点は `aria-hidden` にし、「未読 N 件」を画面に
                    出さない説明文としてボタンに結ぶ（`aria-describedby`）。ボタンの名前は
                    「お知らせ」のまま据え置く（名前に数を混ぜると、数が変わるたびに呼び名が変わる）。
                    寸法は px で固定する（以前は 640px 未満の root が 14px で rem が縮んでいた（2026-10-30 束 0a で外した）） */}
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
                /* ───── PC（1024px 以上）: 頁の右端にそろえた板 ─────
                   幅 420・高さは画面の下から 24 上まで（中身が少なければ中身の高さ）。地は不透明（ぼかさない）。
                   後ろは暗くせず、頁も動かせる。右端はメニューの板と同じ、頁の中身の右端 */
                <>
                    {createPortal(
                        <div className="fixed inset-0 z-40" onClick={closePanel} aria-hidden="true" />,
                        document.body,
                    )}
                    <div
                        role="region"
                        aria-label={locale === "en" ? "Notifications" : "お知らせ"}
                        data-testid="notifications-panel"
                        className="fixed z-50 flex flex-col w-[420px] rounded-2xl bg-surface-5 ring-1 ring-inset ring-line shadow-[0_24px_64px_rgb(0_0_0/0.6)] overflow-hidden story-media-in"
                        style={{
                            top: "calc(var(--header-h) + var(--app-banner-h, 0px) + 8px)",
                            right: "max(32px, calc((100% - 1184px) / 2 + 32px))",
                            maxHeight: "calc(100dvh - var(--header-h) - var(--app-banner-h, 0px) - 32px)",
                        }}
                    >
                        {header}
                        {tabs}
                        {items.length === 0 ? empty : list}
                    </div>
                </>
            ) : createPortal(
                /* ───── スマホ: 下から出るシート（上の角 24・つまみ・後ろは暗く） ─────
                   いま居た頁の上に開いたことが分かる形（板 Notify の3）。上の帯のすぐ下までいっぱいに開くので、見える件数は
                   全画面の頃とほぼ同じ。body へポータルする（帯の重なりの順に左右されない） */
                <div className="fixed inset-0 z-[60]" role="presentation">
                <div className="absolute inset-0 bg-black/60" aria-hidden="true" onClick={closePanel} data-testid="notifications-backdrop" />
                <div
                    ref={sheetRef}
                    role="dialog"
                    aria-modal="true"
                    aria-label={locale === "en" ? "Notifications" : "お知らせ"}
                    className="absolute left-0 right-0 bottom-0 top-[calc(var(--header-h)_+_var(--app-banner-h,0px)_+_8px)] flex flex-col pt-2 rounded-t-3xl bg-surface-5 text-white overflow-hidden story-media-in"
                    // ホームインジケーターの下に一覧の最後の行が隠れないように
                    style={{ paddingBottom: "env(safe-area-inset-bottom, 0px)" }}
                >
                    <div aria-hidden="true" className="flex-shrink-0 w-9 h-[5px] mb-1 rounded-full bg-white/30 mx-auto" />
                    {header}
                    {tabs}
                    {items.length === 0 ? empty : list}
                </div>
                </div>,
                document.body,
            ))}
        </div>
    );
}

/**
 * 行の左の顔（44 の枠に 42）。まとめたいいねは、2人の顔（32）を左上と右下に重ね、板の地と同じ色の輪で分ける。
 * 退会した人と、だれか分からない古い通知は人型
 */
function Faces({ lead, second }: { lead: Notif; second?: Notif }) {
    const face = (n: Notif, size: string) => {
        const id = n.deleted ? "" : String(n.byId || n.targetUserId || "");
        return <UserAvatar userId={id} name={id ? n.byName : undefined} className={size} iconClassName="w-6 h-6" />;
    };
    if (!second) return <span className="flex h-[44px] w-[44px] flex-shrink-0 items-center justify-center">{face(lead, "w-[42px] h-[42px]")}</span>;
    const ring = "absolute rounded-full bg-surface-5 p-[2px]";
    return (
        <span className="relative block h-[44px] w-[44px] flex-shrink-0" data-testid="notif-two-faces">
            <span className={`${ring} -left-0.5 -top-0.5`}>{face(lead, "w-8 h-8")}</span>
            <span className={`${ring} -right-0.5 -bottom-0.5`}>{face(second, "w-8 h-8")}</span>
        </span>
    );
}

/** 読み込み中の骨組み（種類のチップ4つと、顔の丸、文、時刻、右の写真を4行）。板の地に近い色なので白 7% で描く */
function NotifBones() {
    const bone = "bg-white/7 rounded-md";
    return (
        <div className="text-left">
            <div className="flex gap-1.5 px-5 pt-2 pb-3 border-b border-line">
                {[66, 66, 80, 80].map((w, i) => <div key={i} className={`${bone} !rounded-full`} style={{ width: w, height: 36 }} />)}
            </div>
            <div className={`${bone} mx-5 mt-[14px]`} style={{ width: 40, height: 14 }} />
            {["90%", "78%", "100%", "82%"].map((w) => (
                <div key={w} className="mx-5 flex items-center gap-3 py-1 min-h-[68px]">
                    <div className={`${bone} !rounded-full flex-shrink-0`} style={{ width: 44, height: 44 }} />
                    <div className="flex-1 min-w-0 flex flex-col gap-2 pr-6">
                        <div className={bone} style={{ width: w, height: 14 }} />
                        <div className={bone} style={{ width: 44, height: 12 }} />
                    </div>
                    <div className={`${bone} flex-shrink-0`} style={{ width: 44, height: 44 }} />
                </div>
            ))}
        </div>
    );
}
