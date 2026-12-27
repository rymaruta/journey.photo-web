"use client";

import React, { useEffect, useRef, useState } from "react";
import { ArrowPathIcon, ChatBubbleOvalLeftIcon, EyeIcon, HeartIcon } from "@heroicons/react/24/outline";
import UserAvatar from "../UserAvatar";
import SheetFrame from "../SheetFrame";
import SendError from "../SendError";
import { EmptyState, ErrorState, LoadingState } from "../StateViews";
import { TAB_BASE, TAB_OFF, TAB_ON } from "../tabStyles";
import { timeSince } from "@/lib/utils/relativeTime";
import { splitStoryReplies, type StoryReply, type StoryViewer as ViewerEntry } from "@/lib/stories";

export type InsightsTab = "viewers" | "reactions" | "replies";

/**
 * **ストーリーの反応の一覧**（見た人、リアクション、返信）。
 *
 * スマホは下から出るシート、PC は写真の右の列の中（写真は隠れない）。頭はお知らせのシートと同じ形
 * （左に字の「閉じる」、真ん中に題、その下に真鍮のタブ）。数はどれも実データ
 */
export default function StoryInsights({
    tab, onTab, onClose, wide, locale, viewers, viewersError, onRetryViewers,
    replies, repliesError, onRetryReplies, repliesSplit, counts, blockedIds, blocking, onBlock, blockError,
}: {
    tab: InsightsTab;
    onTab: (tab: InsightsTab) => void;
    onClose: () => void;
    wide: boolean;
    locale: "ja" | "en";
    viewers: ViewerEntry[] | null;
    viewersError: boolean;
    onRetryViewers: () => void;
    replies: StoryReply[] | null;
    repliesError: boolean;
    onRetryReplies: () => void;
    /** リアクションと返信を分けて出せるか（種類ごとの数が無い応答は1つにまとめる） */
    repliesSplit: boolean;
    /** 開く前から行が持っている数 */
    counts: { reactions: number; texts: number; both: number };
    blockedIds: Set<string>;
    blocking: string | null;
    onBlock: (uid: string) => void;
    blockError: string | null;
}) {
    const en = locale === "en";
    const closeRef = useRef<HTMLButtonElement | null>(null);
    // PC は列の中に出すので、フォーカスを「閉じる」へ移し、閉じたら押した札へ戻す（スマホは `SheetFrame` がする）
    // 戻り先は最初の描画で1度だけ控える（effect の中で控えると、2度目には自分の「閉じる」を覚える）
    const [opener] = useState(() => document.activeElement as HTMLElement | null);
    useEffect(() => {
        if (!wide) return;
        closeRef.current?.focus({ preventScroll: true });
        return () => opener?.focus?.({ preventScroll: true });
    }, [wide, opener]);
    const title = en ? "Story activity" : "ストーリーの反応";
    const split = splitStoryReplies(replies ?? []);
    const kind = !repliesSplit ? "both" : tab === "replies" ? "replies" : "reactions";
    const words = replyPanelWords(locale, kind);
    const rows = kind === "both" ? replies ?? [] : kind === "replies" ? split.texts : split.reactions;
    // 読めなかったときと0件のときは数を出さない（0 は「届いていない」と「まだ分からない」のどちらにも読める）
    const n = (v: number) => (v > 0 ? String(v) : null);
    const tabs: Array<[InsightsTab, string, string | null]> = [
        ["viewers", en ? "Viewers" : "見た人", viewersError || !viewers ? null : n(viewers.length)],
        ...(repliesSplit ? [
            ["reactions", replyPanelWords(locale, "reactions").tab, repliesError ? null : n(replies ? split.reactions.length : counts.reactions)],
            ["replies", replyPanelWords(locale, "replies").tab, repliesError ? null : n(replies ? split.texts.length : counts.texts)],
        ] as Array<[InsightsTab, string, string | null]> : [
            ["reactions", replyPanelWords(locale, "both").tab, repliesError ? null : n(counts.both || (replies?.length ?? 0))],
        ] as Array<[InsightsTab, string, string | null]>),
    ];
    const safe = en
        ? "Nothing was lost.\nTry again when you have a better signal."
        : "記録は消えていません。\n電波の良いところで、もう一度お試しください。";
    const activeTab = tab === "viewers" ? "viewers" : repliesSplit ? tab : "reactions";

    const body = (
        <div className={wide ? "flex-1 min-h-0 flex flex-col" : ""} data-testid="story-insights">
            <div className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center min-h-[44px] flex-none">
                <button ref={closeRef} type="button" onClick={onClose}
                        className="justify-self-start min-h-[44px] min-w-[44px] text-left text-[17px] leading-6 text-white hover:text-white/80 rounded focus:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                        style={{ touchAction: "manipulation" }}>
                    {en ? "Close" : "閉じる"}
                </button>
                <h2 className="m-0 text-lg font-semibold text-white">{title}</h2>
            </div>
            <div className="mt-1 flex-none flex items-stretch gap-5 border-b border-line" role="tablist" aria-label={title}>
                {tabs.map(([key, label, count]) => (
                    <button key={key} type="button" role="tab" aria-selected={activeTab === key} onClick={() => onTab(key)}
                            className={`${TAB_BASE} ${activeTab === key ? TAB_ON : TAB_OFF} focus:outline-none focus-visible:ring-2 focus-visible:ring-accent`}
                            style={{ touchAction: "manipulation" }}>
                        {label}
                        {count !== null && <span className="ml-1.5 text-sm font-normal tabular-nums">{count}</span>}
                    </button>
                ))}
            </div>
            <div className={`overflow-y-auto overscroll-contain ${wide ? "flex-1 min-h-0" : "max-h-[50dvh]"}`}>
                {tab === "viewers" ? (
                    viewersError ? (
                        <ErrorState title={en ? "Couldn't load viewers" : "見た人を読み込めませんでした"} message={safe} onRetry={onRetryViewers} locale={locale} />
                    ) : viewers === null ? (
                        <LoadingState kind="people" locale={locale} className="py-1" />
                    ) : viewers.length === 0 ? (
                        <EmptyState icon={EyeIcon} title={en ? "No viewers yet" : "まだ見た人はいません"}
                                    message={en ? "When someone who is logged in watches it, their name shows up here." : "ログインしている人が見ると、ここに名前が並びます。"} />
                    ) : (
                        <ul className="list-none m-0 p-0 divide-y divide-line">
                            {viewers.map((v) => (
                                <li key={v.userId} className="flex items-center gap-3 min-h-[60px]">
                                    {/* 退会した人は顔も出さない（返信の一覧、コメント欄と同じ扱い） */}
                                    <UserAvatar userId={v.deleted ? "" : v.userId} name={v.deleted ? null : v.displayName} className="w-10 h-10 flex-none" iconClassName="w-5 h-5" />
                                    <span className={`min-w-0 flex-1 truncate text-base ${v.deleted ? "text-text-3" : "font-semibold text-white"}`}>
                                        {v.displayName || (en ? "User" : "ユーザー")}
                                    </span>
                                    {v.at && <span className="flex-none text-xs text-text-3">{timeSince(v.at, locale)}</span>}
                                </li>
                            ))}
                        </ul>
                    )
                ) : repliesError ? (
                    <ErrorState title={words.failed} message={safe} onRetry={onRetryReplies} locale={locale} />
                ) : replies === null ? (
                    <LoadingState kind="people" locale={locale} className="py-1" />
                ) : rows.length === 0 ? (
                    <EmptyState icon={kind === "replies" ? ChatBubbleOvalLeftIcon : HeartIcon} title={words.empty} message={words.hint} />
                ) : (
                    <>
                        <ul className="list-none m-0 p-0 divide-y divide-line">
                            {rows.map((r) => (
                                <li key={r.id} className="flex items-start gap-3 py-3">
                                    {/* 退会した人はプロフィールへ飛ばさない（開いても何も無い） */}
                                    <UserAvatar userId={r.deleted ? "" : r.uid} name={r.deleted ? null : r.name} className="w-10 h-10 flex-none" iconClassName="w-5 h-5" />
                                    <div className="min-w-0 flex-1">
                                        <p className="m-0 flex items-baseline gap-2">
                                            <span className="min-w-0 truncate text-sm font-semibold text-white">{r.name}</span>
                                            <span className="flex-none text-xs text-text-3">{timeSince(r.t, locale)}</span>
                                        </p>
                                        <p className="m-0 mt-0.5 text-base text-white break-words">
                                            {r.emoji ? <span className="text-xl">{r.emoji}</span> : r.text}
                                        </p>
                                    </div>
                                    {/* 退会した人には出さない（もう届かない） */}
                                    {!r.deleted && (blockedIds.has(r.uid) ? (
                                        <span className="flex-none inline-flex items-center min-h-[44px] text-sm text-text-3">{en ? "Blocked" : "ブロック済み"}</span>
                                    ) : (
                                        <button type="button" onClick={() => onBlock(r.uid)} disabled={blocking === r.uid}
                                                aria-label={en ? `Block ${r.name}` : `${r.name} さんをブロックする`}
                                                className="flex-none inline-flex items-center gap-1.5 min-h-[44px] min-w-[44px] justify-end text-sm text-text-2 hover:text-danger disabled:opacity-50 rounded transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                                                style={{ touchAction: "manipulation" }}>
                                            {blocking === r.uid && <ArrowPathIcon aria-hidden="true" className="motion-safe:animate-spin" style={{ width: 14, height: 14 }} />}
                                            {en ? "Block" : "ブロックする"}
                                        </button>
                                    ))}
                                </li>
                            ))}
                        </ul>
                        {/* **何が起きるかと、戻し方を先に言う。** ブロックは相手とのフォローを両向きに切る（`block.ts`）。
                            出すのはボタンが1つでも出ているときだけ */}
                        {rows.some((r) => !r.deleted && !blockedIds.has(r.uid)) && (
                            <p className="m-0 pt-2 text-xs text-text-3">
                                {en
                                    ? "Blocking also removes follows in both directions. You can unblock from Settings."
                                    : "ブロックすると、お互いのフォローも外れます。解除は設定の「ブロックした人」からできます。"}
                            </p>
                        )}
                        {blockError && <SendError message={blockError} className="mt-3" />}
                    </>
                )}
            </div>
        </div>
    );

    return wide ? body : (
        <SheetFrame inline label={title} onClose={onClose}>{body}</SheetFrame>
    );
}

/** 一覧の言葉。`"both"` は、種類ごとの数が無い応答のとき */
export function replyPanelWords(locale: "ja" | "en", kind: "reactions" | "replies" | "both"): { tab: string; empty: string; hint: string; failed: string } {
    const en = locale === "en";
    if (kind === "reactions") return en
        ? { tab: "Reactions", empty: "No reactions yet", hint: "Reactions from your followers show up here.", failed: "Couldn't load reactions" }
        : { tab: "リアクション", empty: "まだリアクションはありません", hint: "フォロワーが反応を送ると、ここに届きます。", failed: "リアクションを読み込めませんでした" };
    if (kind === "replies") return en
        ? { tab: "Replies", empty: "No replies yet", hint: "Replies from your followers show up here.", failed: "Couldn't load replies" }
        : { tab: "返信", empty: "まだ返信はありません", hint: "フォロワーが返信すると、ここに届きます。", failed: "返信を読み込めませんでした" };
    return en
        ? { tab: "Reactions & replies", empty: "No reactions or replies yet", hint: "Reactions and replies from your followers show up here.", failed: "Couldn't load reactions and replies" }
        : { tab: "リアクションと返信", empty: "まだリアクションも返信もありません", hint: "フォロワーが反応や返信を送ると、ここに届きます。", failed: "リアクションと返信を読み込めませんでした" };
}
