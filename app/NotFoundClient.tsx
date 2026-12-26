"use client";

import { useEffect } from "react";
import Link from "next/link";
import { ChevronRightIcon, HomeIcon, MagnifyingGlassIcon, MapIcon, MapPinIcon } from "@heroicons/react/24/outline";
import {
    HIDE_WHEN_REDIRECTING_ATTR, NOT_FOUND_FOR_ATTR, NOT_FOUND_REDIRECT_ATTR, NOT_FOUND_SECTIONS, NOT_FOUND_SECTION_ATTR,
    SHOW_WHEN_REDIRECTING_ATTR, notFoundSection, resolveNotFoundRedirect, shownExcept,
} from "../lib/utils/notFoundRedirect";
import { ROUTES } from "../lib/routes";
import { LoadingState, STATE_ACTION_CLASS, STATE_LAYOUT, StateMark, StateMessage, StateTitle } from "./components/StateViews";

/** 主のボタン。場所の印に合う1つだけが見える（既定は「ホームに戻る」） */
const PRIMARY = [{ key: "home", href: ROUTES.HOME, label: "ホームに戻る" }, ...NOT_FOUND_SECTIONS];

/** 下の行。主と同じ行き先の行は、その場所では出さない */
const ROWS = [
    { key: "home", href: ROUTES.HOME, icon: HomeIcon, title: "ホームに戻る", note: "みんなの新しい写真から" },
    { key: "spots", href: ROUTES.SPOTS, icon: MapPinIcon, title: "観光スポットを探す", note: "都道府県、季節、テーマから" },
    { key: "search", href: ROUTES.SEARCH, icon: MagnifyingGlassIcon, title: "写真や人を探す", note: "言葉、タグ、撮影地から" },
] as const;

// 404 の中身（クライアント）。**殻は `app/not-found.tsx`**——あちらは
// サーバー側で `metadata` を出すために分けてある（下記）。
// 静的エクスポートの 404 ページ（out/404.html）。
// ビルド後にアップロードされた写真の /photo/<id> や新規ユーザーの /users/<id> は
// まだ静的ページが存在しないためここに落ちる。その場合はクエリパラメータ版の
// URL へ自動リダイレクトして表示を救済する。
// ※ CloudFront 側で 403/404 エラーを /404.html にフォールバックさせる設定が必要。
//
// 2026-12-21 判断: 振り替えは殻が本文より前に置くスクリプトが描く前に行う（`notFoundRedirectScript`）。
// ここは両方の形を描き、どちらを見せるかは `<html>` の印と CSS が決める——振り替える形なら骨組み、そうでなければ 404 の文。
// 静的な HTML はパスを知らずに作られるので、ここでパスを見て描き分けない（水和の食い違いになる）
export default function NotFoundClient() {
    // 控え: React がクライアントで 404 を描いた回は、殻のスクリプトが動かない。そのときだけここで移す
    useEffect(() => {
        const root = document.documentElement;
        const section = notFoundSection(window.location.pathname);
        if (section !== "home") root.setAttribute(NOT_FOUND_SECTION_ATTR, section);
        return () => root.removeAttribute(NOT_FOUND_SECTION_ATTR);
    }, []);
    useEffect(() => {
        if (document.documentElement.hasAttribute(NOT_FOUND_REDIRECT_ATTR)) return;
        const target = resolveNotFoundRedirect(window.location.pathname);
        if (target) window.location.replace(target);
    }, []);
    return (
        <main className="min-h-screen bg-bg text-white pb-16">
            <div {...{ [SHOW_WHEN_REDIRECTING_ATTR]: "" }} className="w-full max-w-5xl mx-auto px-4 pt-6" data-testid="not-found-redirecting">
                <LoadingState delayMs={0} />
            </div>
            <div {...{ [HIDE_WHEN_REDIRECTING_ATTR]: "" }}>
                <div className={`${STATE_LAYOUT} pt-12! lg:pt-24! pb-0!`}>
                    <StateMark icon={MapIcon} tone="accent" />
                    <p className="eyebrow text-xs! m-0 text-accent">404</p>
                    <StateTitle text="ページが見つかりません" level={1} />
                    <StateMessage>{"お探しのページは、移動したか、\n削除された可能性があります。"}</StateMessage>
                    {PRIMARY.map(({ key, href, label }) => (
                        <Link key={key} href={href} prefetch={false} {...{ [NOT_FOUND_FOR_ATTR]: key }} className={`mt-2 ${STATE_ACTION_CLASS}`}>
                            {label}
                        </Link>
                    ))}
                </div>
                <nav aria-labelledby="not-found-more" className="max-w-[1184px] mx-auto mt-12 lg:mt-16 px-4 lg:px-8">
                    <h2 id="not-found-more" className="m-0 mb-3 font-serif text-lg font-bold text-white">ここからも探せます</h2>
                    <ul className="m-0 p-0 list-none lg:flex lg:gap-4">
                        {ROWS.map(({ key, href, icon: Icon, title, note }) => (
                            <li key={key} {...{ [NOT_FOUND_FOR_ATTR]: shownExcept(key) }} className="border-b border-line last:border-b-0 lg:border-0 lg:flex-1 lg:min-w-0">
                                <Link href={href} prefetch={false}
                                      className="flex items-center gap-3 lg:gap-4 min-h-[56px] py-2 lg:p-5 lg:rounded-2xl lg:bg-surface lg:ring-1 lg:ring-inset lg:ring-line no-underline text-white hover:bg-white/5 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-accent">
                                    <Icon aria-hidden="true" className="flex-shrink-0 text-accent" strokeWidth={1.6} style={{ width: 20, height: 20 }} />
                                    <span className="flex-1 min-w-0">
                                        <span className="block text-lg font-semibold">{title}</span>
                                        <span className="block text-sm text-text-2">{note}</span>
                                    </span>
                                    <ChevronRightIcon aria-hidden="true" className="flex-shrink-0 text-text-3" strokeWidth={1.6} style={{ width: 16, height: 16 }} />
                                </Link>
                            </li>
                        ))}
                    </ul>
                </nav>
            </div>
        </main>
    );
}
