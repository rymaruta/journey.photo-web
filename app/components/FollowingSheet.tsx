"use client";

/**
 * フォロー中／フォロワーの一覧（下から出るシート）。
 *
 * owner の指示「誰をフォローしてて、みたいなの見れるようにして」。
 *
 * **1つの部品で両方出す。** 違うのは口と見出しだけで、倒し方
 * （読み込み中・失敗・0人を分ける／退会した人はリンクにしない／
 * 全部出せていないことを言う）は同じ。分けて書くと静かにずれる。
 *
 * 2026-11-04 判断（札 #478・iOS `FollowListView`）:
 * - 上に「フォロワー N ／ フォロー中 N」の下線の札（真鍮・マイページと同じ `tabStyles`）。
 *   開いた側（`kind`）が最初の札で、押して切り替えられる。**両方を一度に読む**（数を札に出すため）
 * - 行はアイコン・名前と @ユーザー名・フォローの札。札は人のページ・お知らせと同じ `FollowAction`
 *   （2つ目のフォローボタンを作らない）。自分の行・退会した人には出さない
 * - 読み込み中は灰の骨格、一部だけのときは「全 N 人のうち M 人を表示しています」
 * - 1人でもいれば「名前で探す」。読めている分だけを探すので、一部だけのときは「…の中から探しています」と言う
 *
 * 2026-12-27（板 People_follows_sp）: 入れ物は共通の `SheetFrame`（閉じる・背景を止める・フォーカスはそちらが持つ）。
 * 上の行に字の「閉じる」。0人のときは、何をすると並ぶかと次の一手を出す
 */

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { ClockIcon, UsersIcon } from "@heroicons/react/24/outline";
import UserAvatar from "./UserAvatar";
import { FollowAction } from "./FollowButton";
import { EmptyState, ErrorState, LoadingState, RetryButton, STATE_LAYOUT, StateMark, StateMessage, StateTitle } from "./StateViews";
import PeopleSearchField, { filterPeople } from "./PeopleSearchField";
import SheetFrame from "./SheetFrame";
import { TAB_BASE, TAB_ON, TAB_OFF, TAB_ROW } from "./tabStyles";
import { useAuth } from "../auth/context";
import { ROUTES } from "../../lib/routes";
import { userFetch } from "../../lib/utils/api";
import { usableUserRows, type UserRow } from "../../lib/utils/userRows";

export type FollowListKind = "following" | "followers";

type Props = {
    userId: string;
    kind: FollowListKind;
    locale: "ja" | "en";
    onClose: () => void;
    openerRef?: React.RefObject<HTMLElement | null>;
};

const TITLE: Record<FollowListKind, { ja: string; en: string }> = {
    following: { ja: "フォロー中", en: "Following" },
    followers: { ja: "フォロワー", en: "Followers" },
};
/** 札の並び（iOS `FollowListView.Kind.order`: フォロワー → フォロー中・板の順） */
const TAB_ORDER: FollowListKind[] = ["followers", "following"];

/**
 * 一覧だけを送る（上の行と札は残す）。画面の7割までで、**続きがある時は最後の行が途中まで見える高さ**にする
 * （きりのよい所で切れると、下に続きがあると分からない）。116 は上の行と札、65 は1行。`round` の無いブラウザは7割のまま。
 * 下の `-mb` は入れ物の余白を行の地にする
 */
const PANEL = "overflow-y-auto overscroll-contain -mx-5 px-5 lg:-mx-6 lg:px-6 -mb-8 lg:-mb-6 pb-[env(safe-area-inset-bottom,0px)] max-h-[calc(70dvh-116px)] supports-[width:round(down,1px,1px)]:max-h-[calc(round(down,70dvh-148px,65px)+32px)]";
const STATE_PAD = "pt-8 pb-10";

/** 0人のときの文。ほかの人の一覧に「ホームに並びます」（自分向けの文）は出さない */
function emptyText(kind: FollowListKind, isMine: boolean, en: boolean): { title: string; message: string } {
    if (kind === "followers") {
        return en
            ? { title: "No followers yet", message: "People who follow will show up here." }
            : { title: "まだフォロワーがいません", message: "フォローされると、ここに並びます。" };
    }
    return {
        title: en ? "Not following anyone yet" : "まだ誰もフォローしていません",
        message: isMine
            ? (en ? "When you follow someone, their new photos\nshow up on your home." : "フォローすると、その人の新しい写真が\nホームに並びます。")
            : (en ? "People they follow will show up here." : "フォローした人がいると、ここに並びます。"),
    };
}

type Loaded = { state: "loading" | "ready" | "failed"; rows: UserRow[]; total: number };
const INITIAL: Loaded = { state: "loading", rows: [], total: 0 };

export default function FollowingSheet({ userId, kind, locale, onClose, openerRef }: Props) {
    const en = locale === "en";
    const { userId: myId, isAuthenticated } = useAuth();
    /** 札で選んでいる方。開いたときは呼んだ側が決めた `kind` */
    const [current, setCurrent] = useState<FollowListKind>(kind);
    const [lists, setLists] = useState<Record<FollowListKind, Loaded>>({ following: INITIAL, followers: INITIAL });
    /** 読み直しの合図（「もう一度」を押すたびに増やす） */
    const [reload, setReload] = useState(0);
    useEffect(() => {
        let cancelled = false;
        // **開いた側を先に取る**（札の数は両方そろってから出すが、見せる中身は先に届く）
        const order: FollowListKind[] = [kind, kind === "following" ? "followers" : "following"];
        setLists({ following: INITIAL, followers: INITIAL });
        for (const k of order) {
            void (async () => {
                try {
                    const res = await userFetch(`/users/${encodeURIComponent(userId)}/${k}`);
                    if (!res.ok) throw new Error(String(res.status));
                    // `listed`（一覧に入っている数）も返るが、画面は使わない
                    // ——出す判断は `total` と実際に描く行数で足りる
                    const data = await res.json() as { users?: unknown; total?: unknown };
                    // **配列でなければ「取れなかった」**。`[]` に潰すと
                    // 「0人」と「壊れた応答」が混ざる（この部品が掲げている
                    // 「読み込み中・失敗・0人を分ける」の逆）
                    const list = usableUserRows(data.users, k);
                    if (cancelled) return;
                    if (!list) { setLists((l) => ({ ...l, [k]: { state: "failed", rows: [], total: 0 } })); return; }
                    setLists((l) => ({ ...l, [k]: { state: "ready", rows: list, total: typeof data.total === "number" ? data.total : 0 } }));
                } catch {
                    if (!cancelled) setLists((l) => ({ ...l, [k]: { state: "failed", rows: [], total: 0 } }));
                }
            })();
        }
        return () => { cancelled = true; };
    }, [userId, kind, reload]);

    const { state, rows, total } = lists[current];
    /** 打った字は、札を切り替えても残す */
    const [query, setQuery] = useState("");
    const typing = query.trim() !== "";
    const shown = filterPeople(rows, query);
    const title = en ? TITLE[current].en : TITLE[current].ja;

    /** 矢印キーで札を移る（`role="tab"` の作法。停止点は選んでいる札だけ） */
    const onTabKeyDown = (e: React.KeyboardEvent) => {
        if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
        e.preventDefault();
        const next = TAB_ORDER[(TAB_ORDER.indexOf(current) + (e.key === "ArrowRight" ? 1 : -1) + TAB_ORDER.length) % TAB_ORDER.length];
        setCurrent(next);
        document.getElementById(`follow-tab-${next}`)?.focus();
    };

    const isMine = !!myId && myId === userId;

    return (
        <SheetFrame label={title} onClose={onClose} openerRef={openerRef} testId="follow-sheet">
            <button
                type="button"
                onClick={onClose}
                className="-ml-1 inline-flex min-h-[44px] items-center rounded-md px-1 text-lg text-white hover:text-white/80 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent"
                style={{ touchAction: "manipulation" }}
            >
                {en ? "Close" : "閉じる"}
            </button>
            {/* 下線の札（iOS `ProfileTabBar`）。選んでいる方は真鍮の字と下線、数は名前の右に等幅数字 */}
            <div role="tablist" aria-label={en ? "Follow list" : "フォロー一覧"} className={`mt-1 ${TAB_ROW}`}>
                {TAB_ORDER.map((k) => {
                    const active = k === current;
                    const l = lists[k];
                    return (
                        <button
                            key={k}
                            type="button"
                            role="tab"
                            id={`follow-tab-${k}`}
                            aria-selected={active}
                            aria-controls="follow-panel"
                            tabIndex={active ? 0 : -1}
                            onClick={() => setCurrent(k)}
                            onKeyDown={onTabKeyDown}
                            data-follow-tab={k}
                            className={`${TAB_BASE} ${active ? TAB_ON : TAB_OFF}`}
                            style={{ touchAction: "manipulation" }}
                        >
                            {en ? TITLE[k].en : TITLE[k].ja}
                            {l.state === "ready" && (
                                <span className="ml-1.5 tabular-nums font-normal">{l.total}</span>
                            )}
                        </button>
                    );
                })}
            </div>

            <div role="tabpanel" id="follow-panel" aria-labelledby={`follow-tab-${current}`} data-testid="follow-panel" className={PANEL}>
                {/* **「まだ来ていない」を「0人」と言わない**（台帳 0d）。灰の骨格（0.3 秒より早ければ出さない） */}
                {state === "loading" && <LoadingState kind="users" locale={locale} />}
                {state === "failed" && (
                    <div role="alert">
                        <ErrorState
                            className={STATE_PAD}
                            title={en ? "Couldn't load the list" : "一覧を読み込めませんでした"}
                            safe={en ? "Profiles are still there." : "人のページは、そのまま見られます。"}
                            onRetry={() => setReload((n) => n + 1)}
                            locale={locale}
                        />
                    </div>
                )}
                {/* **「0人」と「まだ揃っていない」を分ける。** 数（`followstats#`）は正しいのに一覧が空、という状態が
                    ある——埋め戻しを流すまで／1件だけ書けなかったとき。分けないと「5 フォロワー」と言いながら
                    「まだフォロワーがいません」になる。数の方もずれることがある（`account.ts`）ので、
                    言えるのは「上の数の方が新しいことがある」まで */}
                {state === "ready" && rows.length === 0 && total > 0 && (
                    <div className={`${STATE_LAYOUT} ${STATE_PAD}`} data-testid="follow-not-ready">
                        <StateMark icon={ClockIcon} tone="muted" />
                        <StateTitle text={en ? "This list isn't ready yet" : "一覧をまだ用意できていません"} />
                        <StateMessage>
                            {en
                                ? "The count above may be more up to date.\nWait a moment and people will show up here."
                                : "上の数の方が新しいことがあります。\n少し待つと、ここに並びます。"}
                        </StateMessage>
                        <RetryButton onRetry={() => setReload((n) => n + 1)} locale={locale} className="mt-2" />
                    </div>
                )}
                {state === "ready" && rows.length === 0 && total <= 0 && (
                    <EmptyState
                        className={STATE_PAD}
                        icon={UsersIcon}
                        {...emptyText(current, isMine, en)}
                        action={{ label: en ? "Find people" : "ユーザーを探す", href: ROUTES.USER_SEARCH, onClick: onClose }}
                        // 主の一手（真鍮の塗り）は、自分がまだ誰もフォローしていないときだけ
                        lineAction={isMine && current === "following" ? undefined : true}
                    />
                )}
                {rows.length > 0 && <PeopleSearchField query={query} onQuery={setQuery} en={en} className="py-3" />}
                {rows.length > 0 && <p role="status" className={shown.length > 0 ? "sr-only" : "m-0 py-6 text-center text-sm text-text-2"}>{shown.length > 0 ? "" : en ? "No matches" : "見つかりませんでした"}</p>}
                {shown.map((u) => (u.deleted ? (
                    // **退会した人はリンクにしない**（開いても空のページ）。
                    // 退会が消すのは本人の `following#` だけなので、
                    // 他人の一覧には残り続ける。コメント欄・ストーリーの
                    // 返信と同じ扱い（アバターも出さない）。札も出さない
                    <div key={u.id} className="flex items-center gap-3 border-b border-line" style={{ minHeight: 64 }}>
                        <UserAvatar userId="" className="w-11 h-11 flex-shrink-0" iconClassName="w-5 h-5" />
                        <span className="text-base text-text-3 truncate">
                            {en ? "Deleted user" : "退会したユーザー"}
                        </span>
                    </div>
                ) : (
                    // 板 v2 の人の行: 高さ 64・アイコン 44・区切りは白 8%。押せる所は人の部分と札で別
                    <div key={u.id} className="flex items-center gap-3 border-b border-line" style={{ minHeight: 64 }}>
                        <Link
                            href={ROUTES.USER_PROFILE(u.id)}
                            prefetch={false}
                            onClick={onClose}
                            className="flex-1 min-w-0 flex items-center gap-3 py-2"
                        >
                            <UserAvatar userId={u.id} name={u.name} username={u.username} className="w-11 h-11 flex-shrink-0" iconClassName="w-5 h-5" />
                            <span className="min-w-0 flex flex-col">
                                <span className="text-base font-semibold text-white truncate">
                                    {u.name ?? (en ? "User" : "旅人")}
                                </span>
                                {/* @ユーザー名は一覧の応答が行ごとに持つ。無い人は名前だけ（iOS `PersonNameLines`） */}
                                {u.username && (
                                    <span className="text-xs text-text-3 truncate">@{u.username}</span>
                                )}
                            </span>
                        </Link>
                        {/* 自分の行には出さない（`isOwner`）。判定が付くまでは `FollowAction` が描かない */}
                        <FollowAction
                            targetUserId={u.id}
                            isOwner={u.id === myId}
                            isAuthenticated={isAuthenticated}
                            locale={locale}
                            variant="list"
                            ariaLabel={en ? `Follow ${u.name ?? "user"}` : `${u.name ?? "旅人"}をフォローする`}
                        />
                    </div>
                )))}
                {/* サーバーは50人までしか返さない（1回で2000回の GetItem は
                    撃てない）。**足りないことを黙らない**。
                    `total`（正しい数）と比べる——一覧が追いついていない
                    ぶんもここに出る */}
                {state === "ready" && rows.length > 0 && total > rows.length && (
                    <p className="m-0 py-3 text-center text-xs text-text-3 tabular-nums">
                        {typing
                            ? (en ? `Searching ${rows.length} of ${total}` : `全 ${total} 人のうち ${rows.length} 人の中から探しています`)
                            : (en ? `Showing ${rows.length} of ${total}` : `全 ${total} 人のうち ${rows.length} 人を表示しています`)}
                    </p>
                )}
            </div>
        </SheetFrame>
    );
}
