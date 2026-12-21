"use client";

import { useEffect } from "react";
import Link from "next/link";
import {
    HIDE_WHEN_REDIRECTING_ATTR, NOT_FOUND_REDIRECT_ATTR, SHOW_WHEN_REDIRECTING_ATTR, resolveNotFoundRedirect,
} from "../lib/utils/notFoundRedirect";
import { BTN_FILL } from "./components/buttonStyles";
import { LoadingState } from "./components/StateViews";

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
        if (document.documentElement.hasAttribute(NOT_FOUND_REDIRECT_ATTR)) return;
        const target = resolveNotFoundRedirect(window.location.pathname);
        if (target) window.location.replace(target);
    }, []);
    return (
        <main className="min-h-screen bg-bg text-white flex items-center justify-center px-4">
            <div {...{ [SHOW_WHEN_REDIRECTING_ATTR]: "" }} className="w-full max-w-md" data-testid="not-found-redirecting">
                <LoadingState delayMs={0} />
            </div>
            <div {...{ [HIDE_WHEN_REDIRECTING_ATTR]: "" }} className="text-center space-y-6">
                <p className="text-white/50 text-xs tracking-widest uppercase">404</p>
                <h1 className="text-2xl font-bold">ページが見つかりません</h1>
                <p className="text-white/50 text-sm">
                    お探しのページは移動または削除された可能性があります。
                </p>
                <Link
                    href="/"
                    prefetch={false}
                    className={`${BTN_FILL} inline-flex items-center justify-center bg-accent-fill text-ink hover:brightness-110 transition-colors`}
                >
                    ホームへ
                </Link>
            </div>
        </main>
    );
}
