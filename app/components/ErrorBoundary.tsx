"use client";

import React, { Component, ReactNode } from "react";
import { ExclamationTriangleIcon } from "@heroicons/react/24/outline";
import { STATE_ACTION_CLASS, STATE_LAYOUT, STATE_RETRY_CLASS, StateMark, StateMessage, StateTitle } from "./StateViews";

type Props = {
    children: ReactNode;
    fallback?: ReactNode;
};

type State = {
    hasError: boolean;
    error?: Error;
};

export default class ErrorBoundary extends Component<Props, State> {
    constructor(props: Props) {
        super(props);
        this.state = { hasError: false };
    }

    static getDerivedStateFromError(error: Error): State {
        return { hasError: true, error };
    }

    componentDidCatch(error: Error, info: React.ErrorInfo) {
        // Log to console in dev; replace with error reporting service in prod
        console.error("[ErrorBoundary]", error, info.componentStack);
    }

    render() {
        if (this.state.hasError) {
            return this.props.fallback ?? (
                // 画面の丸ごとの代わりなので、共通の状態の並びにロゴだけ足す（板 Errors_crash・圏外の受け皿 `public/offline.html` と同じ形）。
                // ロゴは押せない——出口は下の2つで、どちらを押しても何が起きるかが言葉で分かる
                <div className="min-h-screen bg-bg text-white flex flex-col" style={{ minHeight: "100dvh" }}>
                    <div className="w-full max-w-[1184px] mx-auto h-[64px] lg:h-[72px] px-4 lg:px-8 flex items-center gap-2 font-wordmark font-bold tracking-tight text-[22px] lg:text-[24px]">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src="/logo-aperture.png" alt="" aria-hidden="true" width={32} height={32} className="w-7 h-7 lg:w-8 lg:h-8" />
                        Journey Photo
                    </div>
                    <main className="flex-1 flex items-center justify-center pb-[64px]">
                        <div className={STATE_LAYOUT}>
                            <StateMark icon={ExclamationTriangleIcon} tone="muted" />
                            <StateTitle text="ページを表示できませんでした" level={1} />
                            <StateMessage>{"お手数ですが、もう一度お試しください。\n直らないときは、ホームから開き直してください。"}</StateMessage>
                            <button
                                onClick={() => this.setState({ hasError: false })}
                                className={`mt-2 min-w-[240px] ${STATE_ACTION_CLASS}`}
                            >
                                もう一度表示する
                            </button>
                            {/* **出口を置く。**
                                「もう一度表示する」は `hasError` を下ろすだけなので、原因が
                                決定的（読めない行が混ざった応答など）なら押した
                                瞬間に同じカードへ戻る。このカードは
                                **アプリ全体（ヘッダーもフッターも）を包んでいる**
                                ので、リンクが1本も無いと画面に出口が無い。
                                しかも `manifest.webmanifest` は
                                `display: standalone` ＝ホーム画面から起動した人には
                                **アドレスバーもリロードボタンも無い**。
                                `<a href>` にするのは、ここが React の外へ出る
                                唯一の確実な手段だから（クライアント遷移では
                                `hasError` が下りない）*/}
                            {/* eslint-disable-next-line @next/next/no-html-link-for-pages --
                                **`<Link>` にすると直らない。** この境界は
                                `app/layout.tsx` でルーターより外側にあり、
                                `hasError` を下ろす場所は上のボタンしかない
                                （`componentDidUpdate` も `getDerivedStateFromProps`
                                 も無い）。クライアント遷移では children が
                                描き直されるだけで**カードが残る**。
                                素の `href` で React ごと積み直すのが目的 */}
                            <a
                                href="/"
                                className={`min-w-[240px] no-underline ${STATE_RETRY_CLASS}`}
                            >
                                ホームに戻る
                            </a>
                        </div>
                    </main>
                </div>
            );
        }
        return this.props.children;
    }
}
