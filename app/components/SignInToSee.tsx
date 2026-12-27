"use client";

import React from "react";
import { usePathname } from "next/navigation";
import { LockClosedIcon } from "@heroicons/react/24/outline";
import { loginWithNext, signupWithNext } from "../../lib/routes";
import { EmptyState } from "./StateViews";

/**
 * **本人だけの頁を、ログイン前に開いたとき**（板 Mypage_own_sp_guest）。
 * 以前は黙ってログインの頁へ送っていたので、何が起きたかも、ログインすると何が開くかも分からなかった。
 * 登録かログインが済むと、開こうとした頁へ戻る（`next=`）。
 *
 * 主が「新規登録する」なのは、ほかのログインのお願いと同じ。`page` は「下書き」「この予報」など、頁の名前
 */
export default function SignInToSee({ page, locale }: { page: { ja: string; en: string }; locale: string }) {
    const en = locale === "en";
    const pathname = usePathname();
    // 静的に書き出す HTML にはこの案内は入らない（ログインを確かめてから出す）ので、`?id=` も読める
    const next = `${pathname ?? ""}${typeof window === "undefined" ? "" : window.location.search}`;
    return (
        <main className="min-h-[60vh] bg-bg text-white">
            <EmptyState
                className="lg:pt-24"
                icon={LockClosedIcon}
                headingLevel={1}
                title={en ? "Sign in to see this" : "ログインすると見られます"}
                message={en
                    ? `${page.en} is only for signed-in members.\nYou'll come back here after signing up or signing in.`
                    : `${page.ja}は、ログインした人だけの画面です。\n登録かログインが済むと、この画面に戻ってきます。`}
                action={{ label: en ? "Sign up" : "新規登録する", href: signupWithNext(next) }}
                secondaryAction={{ label: en ? "Sign in" : "ログインする", href: loginWithNext(next) }}
                testId="sign-in-to-see"
            />
        </main>
    );
}
