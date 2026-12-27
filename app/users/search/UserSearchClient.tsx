"use client";

import SearchParamWatcher from "../../components/SearchParamWatcher";
import { SEARCH_FIELD, SEARCH_FIELD_STYLE, SEARCH_ICON, SEARCH_ICON_STYLE } from "../../components/fieldStyles";
import React, { useCallback, useEffect, useRef, useState } from "react";
import { isImeKey } from "../../../lib/utils/ime";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { MagnifyingGlassIcon, XMarkIcon } from "@heroicons/react/24/outline";
import SectionHead from "../../components/SectionHead";
import type { Contributor } from "../../../lib/server/contributors";
import UserAvatar from "../../components/UserAvatar";
import ProfileColorRing from "../../components/ProfileColorRing";
import { FollowAction } from "../../components/FollowButton";
import { useAuth } from "../../auth/context";
import { useLocale } from "../../i18n/context";
import { useUserSearch, isSearchableQuery, type UserHit } from "../../../lib/hooks/useUserSearch";
import { ROUTES } from "../../../lib/routes";
import BackRow from "../../components/BackRow";
import { PAGE_BOX } from "../../components/spotListShape";
import { EmptyState, ErrorState, LoadingState } from "../../components/StateViews";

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
    const word = query.trim();
    const searched = isSearchableQuery(query.trim().replace(/^@+/, "")) && !loading;
    const showEmpty = searched && !failed && users.length === 0;
    const showFailed = searched && failed && users.length === 0;

    return (
        <main className={`min-h-screen bg-bg text-white ${PAGE_BOX} pb-16`}>
            <SearchParamWatcher name="q" onChange={onQueryParam} />
            <BackRow
                href={ROUTES.HOME}
                label={isJa ? "戻る" : "Back"}
                onClick={(e) => {
                    // 新しいタブで開く操作は、リンクのまま（ホーム）に任せる
                    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
                    // **戻る先が無ければホームへ。** 共有リンクやブックマークでこの頁を直接開いた場合、
                    // `back()` は**サイトの外**（前に見ていた別のサイト）へ出てしまう。
                    // `history.length === 1` は「このタブで最初の1画面」。中の遷移で来ていれば 2 以上
                    if (window.history.length <= 1) return;
                    e.preventDefault();
                    router.back();
                }}
            />
            {/* 題、使い方、欄は、打つ前も結果も0件も失敗も同じ（板 People_search） */}
            <div className="grid gap-4 lg:grid-cols-2 lg:items-end lg:gap-x-16">
                <div>
                    <h1 className="m-0 font-serif text-3xl font-bold lg:text-[40px] lg:leading-[48px]">{isJa ? "ユーザーを探す" : "Find people"}</h1>
                    <p className="m-0 mt-2 text-sm text-text-2 lg:text-base">
                        {isJa
                            ? <>名前か @ユーザー名 で探せます。<br className="lg:hidden" />見つけたら、その場でフォローできます。</>
                            : <>Search by name or @username. <br className="lg:hidden" />You can follow right from here.</>}
                    </p>
                </div>
                <div className="relative">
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
                        // 共通の検索欄（2026-10-30 束 0b C6）。この頁の主役なので 48、右は「入力を消す」の 44
                        className={SEARCH_FIELD}
                        style={{ ...SEARCH_FIELD_STYLE, minHeight: "48px", paddingRight: "48px" }}
                    />
                    {input && (
                        <button
                            type="button"
                            onClick={() => { setInput(""); setQuery(""); inputRef.current?.focus(); }}
                            aria-label={isJa ? "入力を消す" : "Clear"}
                            className="absolute right-0.5 top-0.5 inline-flex h-11 w-11 items-center justify-center rounded-full text-text-2 hover:text-white focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent"
                            style={{ touchAction: "manipulation" }}
                        >
                            <XMarkIcon aria-hidden="true" className="h-4 w-4" />
                        </button>
                    )}
                </div>
            </div>

            {/* 初めの検索の間だけ。前の結果があるときは、それを出したまま入れ替える */}
            {loading && users.length === 0 && (
                <LoadingState kind="users" locale={isJa ? "ja" : "en"} className="mt-3 lg:mt-8" />
            )}

            {/* **押した結果を読み上げる**（WCAG 4.1.3・曲検索と同じ判断）。
                どちらも検索したあとにだけ出る（`searched` が要る）ので、開いた瞬間に喋り出すことはない */}
            {showEmpty && (
                <div role="status">
                    <EmptyState
                        className="pt-8 pb-10"
                        icon={MagnifyingGlassIcon}
                        headingLevel={2}
                        title={isJa ? `「${word}」に合う人は\n見つかりませんでした` : `No one matches\n"${word}"`}
                        message={isJa ? "名前を短くするか、\n@ユーザー名 で探してみてください。" : "Try a shorter name,\nor search by @username."}
                        // 打った字は消さずに全部を選ぶ（そのまま打てば替わり、短く直すこともできる）
                        action={{
                            label: isJa ? "別の名前で探す" : "Try another name",
                            onClick: () => { inputRef.current?.focus(); inputRef.current?.select(); },
                        }}
                    />
                </div>
            )}

            {/* 2026-12-21 判断: 失敗の文の下に、その場で聞き直す「もう一度読み込む」を出す（共通の失敗の形） */}
            {showFailed && (
                <div role="alert">
                    <ErrorState
                        className="pt-8 pb-10"
                        headingLevel={2}
                        title={isJa ? "検索できませんでした" : "Couldn't search"}
                        safe={isJa ? "入力した文字は、そのまま残っています。" : "What you typed is still there."}
                        onRetry={retry}
                        locale={isJa ? "ja" : "en"}
                    />
                </div>
            )}

            {users.length > 0 && (
                <>
                    <h2 className="sr-only">{isJa ? "検索の結果" : "Results"}</h2>
                    <ul className={`mt-3 lg:mt-8 ${PEOPLE_LIST}`}>
                        {users.map((u) => <UserRow key={u.userId} user={u} isJa={isJa} />)}
                    </ul>
                </>
            )}

            {/* 何も打っていないときと、見つからなかったときは、写真を載せた人を並べる（行き止まりにしない・2026-12-25 owner） */}
            {(!input || showEmpty) && contributors.length > 0 && (
                <div className={`flex flex-col gap-8 ${showEmpty ? "" : "mt-8"}`} data-testid="user-search-contributors">
                    {recent.length > 0 && (
                        <section aria-labelledby="recent-contributors">
                            <SectionHead id="recent-contributors" title={isJa ? "最近の投稿者" : "Recently posted"} />
                            <ul className="-mx-4 flex gap-3 overflow-x-auto px-4 no-scrollbar sm:-mx-6 sm:px-6 lg:-mx-8 lg:px-8">
                                {recent.map((c) => (
                                    <li key={c.userId} className="flex-shrink-0" style={{ width: 84 }}>
                                        <Link href={ROUTES.USER_PROFILE(c.userId)} prefetch={false} className="group flex flex-col items-center text-center" style={{ touchAction: "manipulation" }}>
                                            <UserAvatar userId={c.userId} name={c.displayName} username={c.username} className="w-16 h-16" iconClassName="w-9 h-9" />
                                            <span className="mt-2 w-full truncate text-xs text-white group-hover:underline">{c.displayName || `@${c.username}`}</span>
                                            <span className="text-xs text-text-3 tabular-nums">{postedDay(c.lastPostedAt, isJa)}</span>
                                        </Link>
                                    </li>
                                ))}
                            </ul>
                        </section>
                    )}
                    <section aria-labelledby="all-contributors">
                        <SectionHead id="all-contributors" title={isJa ? "写真を載せている人" : "People who post photos"} className="mb-1" />
                        <ul className={PEOPLE_LIST}>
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

/** 人の行の並び。スマホは1列、PC は2列（行の線は行が持つ） */
const PEOPLE_LIST = "grid gap-x-16 lg:grid-cols-2";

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
        <li className="flex min-w-0 items-center gap-3 border-b border-line lg:[&:nth-child(-n+2)]:border-t">
            <Link
                href={ROUTES.USER_PROFILE(u.userId)}
                prefetch={false}
                className="flex min-h-[72px] min-w-0 flex-1 items-center gap-3 py-2 group"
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
                    <p className="m-0 truncate text-base font-semibold text-white group-hover:underline">
                        {u.displayName || (u.username ? `@${u.username}` : (isJa ? "ユーザー" : "User"))}
                    </p>
                    {u.username && u.displayName && (
                        <p className="m-0 truncate text-xs text-text-3">@{u.username}</p>
                    )}
                    {u.bio && (
                        <p className="m-0 truncate text-xs text-text-3">{u.bio}</p>
                    )}
                    {note && <p className="m-0 truncate text-xs text-text-3 tabular-nums">{note}</p>}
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
