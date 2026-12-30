"use client";

import SearchParamWatcher from "../../components/SearchParamWatcher";
import { SEARCH_FIELD, SEARCH_FIELD_STYLE, SEARCH_ICON, SEARCH_ICON_STYLE } from "../../components/fieldStyles";
import React, { useCallback, useEffect, useRef, useState } from "react";
import { isImeKey } from "../../../lib/utils/ime";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeftIcon, MagnifyingGlassIcon, XMarkIcon } from "@heroicons/react/24/outline";
import SectionHead from "../../components/SectionHead";
import type { Contributor } from "../../../lib/server/contributors";
import UserAvatar from "../../components/UserAvatar";
import ProfileColorRing from "../../components/ProfileColorRing";
import { FollowAction } from "../../components/FollowButton";
import { useAuth } from "../../auth/context";
import { useLocale } from "../../i18n/context";
import { useUserSearch, isSearchableQuery, type UserHit } from "../../../lib/hooks/useUserSearch";
import { ROUTES } from "../../../lib/routes";
import { HIT_44, HIT_44_AREA } from "../../components/chipStyles";
import { STATE_RETRY_CLASS } from "../../components/StateViews";

/**
 * ユーザーを探すページ。
 *
 * 想定している使い方は「知り合いが登録したからフォローしておく」。
 * そのため名前を入れたらすぐ結果が出て、プロフィールを開かずに
 * その場でフォローまで済ませられるようにしている。
 */
export default function UserSearchClient({ contributors = [], recent = [] }: {
    /** 写真を載せた人（写真の多い順・ビルドの時に数える） */
    contributors?: readonly Contributor[];
    /** 最近写真を載せた人（新しい順） */
    recent?: readonly Contributor[];
}) {
    const { locale } = useLocale();
    const router = useRouter();
    const isJa = locale !== "en";

    const [input, setInput] = useState("");
    // 日本語の変換中は検索しない（変換候補の途中で結果が入れ替わらないように）
    const composingRef = useRef(false);
    const [query, setQuery] = useState("");
    const inputRef = useRef<HTMLInputElement>(null);

    const { users, loading, failed, retry } = useUserSearch(query);

    // 開いたらすぐ入力できる。指で触る端末ではしない——キーボードが下の投稿者の一覧を隠す（2026-12-25）
    useEffect(() => { if (!window.matchMedia?.("(pointer: coarse)")?.matches) inputRef.current?.focus(); }, []);

    const onChange = useCallback((v: string) => {
        setInput(v);
        if (!composingRef.current) setQuery(v);
    }, []);

    // **「さがす」の対象「人」から来たら、その語で初めから探す**（`/users/search?q=<語>`・2026-10-31 束 1）。
    // 打ち始めたあとに URL が変わることは無いので、最初に一度だけ入れる（あとから来た値で打った語を消さない）
    const seededRef = useRef(false);
    const onQueryParam = useCallback((v: string | null) => {
        if (seededRef.current) return;
        seededRef.current = true;
        const q = (v ?? "").trim();
        if (q) { setInput(q); setQuery(q); }
    }, []);

    // 「見つかりませんでした」は、実際に検索した語（query）を基準に出す。
    // input を見ていた頃は、日本語入力の変換中（composing）は query が
    // 空のまま＝検索が走っていないのに、1文字目から
    // 「見つかりませんでした」が出続けていた。
    // **失敗と 0件を分ける。** `loading` とは分けてあったが、エラーは
    // 0件と同じ扱いで「見つかりませんでした」が出ていた——API が落ちて
    // いるだけなのに「その人は登録していない」と読める。
    const searched = isSearchableQuery(query.trim().replace(/^@+/, "")) && !loading;
    const showEmpty = searched && !failed && users.length === 0;
    const showFailed = searched && failed && users.length === 0;

    return (
        <main className="min-h-screen bg-bg text-white max-w-2xl mx-auto w-full px-4 pb-16">
            <SearchParamWatcher name="q" onChange={onQueryParam} />
            <div className="flex items-center gap-2 py-3">
                <button
                    onClick={() => {
                        // **戻る先が無ければトップへ。** 共有リンクや
                        // ブックマークでこの画面を直接開いた場合、`back()` は
                        // **サイトの外**（前に見ていた別のサイト）へ出てしまう。
                        // `history.length === 1` は「このタブで最初の1画面」。
                        // クライアント遷移で来ていれば 2 以上になる。
                        if (typeof window !== "undefined" && window.history.length <= 1) router.push(ROUTES.HOME);
                        else router.back();
                    }}
                    aria-label={isJa ? "戻る" : "Back"}
                    // 2026-12-21 判断: 見た目（約36px）はそのまま、押せる所だけ 44（`HIT_44`）
                    className={`p-2 -ml-2 text-white/70 hover:text-white ${HIT_44}`}
                    style={{ touchAction: "manipulation" }}
                >
                    <ArrowLeftIcon className="w-5 h-5" />
                </button>
                <h1 className="text-base font-semibold">{isJa ? "ユーザーを探す" : "Find people"}</h1>
            </div>

            <div className="relative mb-5">
                <MagnifyingGlassIcon aria-hidden="true" className={SEARCH_ICON} style={SEARCH_ICON_STYLE} />
                <input
                    ref={inputRef}
                    type="search"
                    value={input}
                    onChange={(e) => onChange(e.target.value)}
                    onCompositionStart={() => { composingRef.current = true; }}
                    onCompositionEnd={(e) => { composingRef.current = false; onChange(e.currentTarget.value); }}
                    onKeyDown={(e) => {
                        // 確定キー（iPhone では「検索」）でキーボードを閉じる。結果は打つたびに
                        // 出ているので、閉じないとキーボードが結果を隠したまま残る。
                        // 変換の確定の Enter は除く
                        if (e.key === "Enter" && !isImeKey(e.nativeEvent)) e.currentTarget.blur();
                    }}
                    enterKeyHint="search"
                    placeholder={isJa ? "名前、@ユーザー名" : "Name or @username"}
                    aria-label={isJa ? "ユーザーを検索" : "Search people"}
                    // 共通の検索欄（2026-10-30 束 0b C6）
                    className={SEARCH_FIELD}
                    style={SEARCH_FIELD_STYLE}
                />
                {input && (
                    <button
                        onClick={() => { setInput(""); setQuery(""); inputRef.current?.focus(); }}
                        aria-label={isJa ? "検索をクリア" : "Clear search"}
                        // 見た目（約32px）はそのまま、押せる所だけ 44。もう absolute なので relative は足さない（`HIT_44_AREA`）
                        className={`absolute right-2 top-1/2 -translate-y-1/2 p-2 rounded-full hover:bg-white/10 transition ${HIT_44_AREA}`}
                        style={{ touchAction: "manipulation" }}
                    >
                        <XMarkIcon className="w-4 h-4 text-white/60" />
                    </button>
                )}
            </div>

            {!input && (
                // 文の中の「\n」で改行する（2026-12-21・whitespace-pre-line が無いと1行に詰まっていた）
                <p className={`text-sm text-white/50 text-center leading-relaxed whitespace-pre-line ${contributors.length > 0 ? "pt-2 pb-7" : "py-10"}`}>
                    {isJa
                        ? "名前か @ユーザー名 で探せます。\n見つけたらその場でフォローできます。"
                        : "Search by name or @username.\nYou can follow right from here."}
                </p>
            )}

            {/* **押した結果を読み上げる**（WCAG 4.1.3・曲検索と同じ判断）。
                どちらも「検索」を押したあとにだけ出る（`searched` が要る）ので、
                開いた瞬間に喋り出すことはない。見た目は変わらない */}
            {showEmpty && (
                <p className="text-sm text-white/50 text-center py-10" role="status">
                    {isJa ? "見つかりませんでした" : "No one found"}
                </p>
            )}

            {/* 2026-12-21 判断: 失敗の文の下に、その場で聞き直す「もう一度」を出す（失敗の形は共通の部品の副ボタン） */}
            {showFailed && (
                <div className="text-center py-10">
                    <p className="text-sm text-danger" role="alert">
                        {isJa ? "検索できませんでした。少し待ってからもう一度お試しください。" : "Couldn't search right now. Please try again in a moment."}
                    </p>
                    <button type="button" onClick={retry} className={`mt-4 ${STATE_RETRY_CLASS}`} style={{ touchAction: "manipulation" }}>
                        {isJa ? "もう一度" : "Try again"}
                    </button>
                </div>
            )}

            <ul className="flex flex-col divide-y divide-white/5">
                {users.map((u) => <UserRow key={u.userId} user={u} isJa={isJa} />)}
            </ul>

            {/* 何も打っていないときと、見つからなかったときは、写真を載せた人を並べる（行き止まりにしない・2026-12-25 owner） */}
            {(!input || showEmpty) && contributors.length > 0 && (
                <div className="flex flex-col gap-8" data-testid="user-search-contributors">
                    {recent.length > 0 && (
                        <section aria-labelledby="recent-contributors">
                            <SectionHead id="recent-contributors" title={isJa ? "最近の投稿者" : "Recently posted"} />
                            <ul className="-mx-4 px-4 flex gap-3 overflow-x-auto no-scrollbar">
                                {recent.map((c) => (
                                    <li key={c.userId} className="flex-shrink-0" style={{ width: 84 }}>
                                        <Link href={ROUTES.USER_PROFILE(c.userId)} prefetch={false} className="group flex flex-col items-center text-center" style={{ touchAction: "manipulation" }}>
                                            <UserAvatar userId={c.userId} name={c.displayName} username={c.username} className="w-16 h-16" iconClassName="w-9 h-9" />
                                            <span className="mt-2 w-full truncate text-xs text-white group-hover:underline">{c.displayName || `@${c.username}`}</span>
                                            <span className="text-xs text-white/50 tabular-nums">{postedDay(c.lastPostedAt, isJa)}</span>
                                        </Link>
                                    </li>
                                ))}
                            </ul>
                        </section>
                    )}
                    <section aria-labelledby="all-contributors">
                        <SectionHead id="all-contributors" title={isJa ? "写真を載せている人" : "People who post photos"} className="mb-1" />
                        <ul className="flex flex-col divide-y divide-white/5">
                            {contributors.map((c) => (
                                <UserRow key={c.userId} user={c} isJa={isJa}
                                         note={isJa ? `写真 ${c.photoCount}枚` : `${c.photoCount} ${c.photoCount === 1 ? "photo" : "photos"}`} />
                            ))}
                        </ul>
                    </section>
                </div>
            )}
        </main>
    );
}

/** 載せた日（日本の時刻の月日）。サーバーと端末で同じ字になるように、時刻帯を固定して自分で組む */
function postedDay(iso: string, isJa: boolean): string {
    const t = Date.parse(iso);
    if (Number.isNaN(t)) return "";
    const d = new Date(t + 9 * 3_600_000);
    return isJa ? `${d.getUTCMonth() + 1}月${d.getUTCDate()}日` : `${d.getUTCMonth() + 1}/${d.getUTCDate()}`;
}

/** 人の1行（検索の結果と、何も打っていないときの投稿者の一覧で同じ形） */
function UserRow({ user: u, isJa, note }: { user: UserHit; isJa: boolean; /** 名前の下の1行（「写真 12枚」） */ note?: string }) {
    const { locale } = useLocale();
    const { isAuthenticated, userId } = useAuth();
    return (
        <li className="flex items-center gap-3 py-3">
            <Link
                href={ROUTES.USER_PROFILE(u.userId)}
                prefetch={false}
                className="flex items-center gap-3 min-w-0 flex-1 group"
                style={{ touchAction: "manipulation" }}
            >
                {/* 顔の周りのプロフィールの色の輪（人のページと同じ部品・2026-11-29 判断）。
                    以前は「色 2px → 黒いすき間 2px → 写真」で、ストーリーの輪と同じ形だった。
                    色の無い人の白 12% の輪も「見た」のストーリーの輪に見えるのでやめた */}
                <div className="relative rounded-full flex-shrink-0">
                    <UserAvatar userId={u.userId} name={u.displayName} username={u.username} className="w-12 h-12" iconClassName="w-7 h-7" />
                    <ProfileColorRing themeColor={u.themeColor} />
                </div>
                <div className="min-w-0">
                    <p className="text-sm text-white truncate group-hover:underline">
                        {u.displayName || (u.username ? `@${u.username}` : (isJa ? "ユーザー" : "User"))}
                    </p>
                    {u.username && u.displayName && (
                        <p className="text-xs text-white/50 truncate">@{u.username}</p>
                    )}
                    {u.bio && (
                        <p className="text-xs text-white/50 truncate">{u.bio}</p>
                    )}
                    {note && <p className="text-xs text-white/50 truncate tabular-nums">{note}</p>}
                </div>
            </Link>
            {/* プロフィールを開かずにここでフォローできる */}
            <div className="flex-shrink-0">
                <FollowAction
                    variant="list"
                    targetUserId={u.userId}
                    isOwner={!!userId && userId === u.userId}
                    isAuthenticated={isAuthenticated}
                    locale={locale}
                    targetName={u.displayName || undefined}
                    targetHandle={u.username || undefined}
                />
            </div>
        </li>
    );
}
