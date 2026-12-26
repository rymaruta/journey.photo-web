"use client";

import React, { Suspense } from "react";
import { ROUTES } from "../../lib/routes";
import { useSearchParams } from "next/navigation";
import { UsersIcon } from "@heroicons/react/24/outline";
import { useLocale } from "../i18n/context";
import UserProfileClient from "./UserProfileClient";
import { EmptyState, LoadingState } from "@/app/components/StateViews";

// クエリパラメータ版のプロフィールページ（/users?id=<userId>）。
// ビルド時に存在するユーザーは静的生成された /users/<id>（OGP付き）が使われ、
// ビルド後に登録された新規ユーザーはこのページで表示される。
function UsersPageInner() {
    const { locale } = useLocale();
    const searchParams = useSearchParams();
    const userId = searchParams.get("id");

    if (!userId) {
        return (
            <main className="p-4 sm:p-6 md:p-8 min-h-screen text-white bg-bg max-w-5xl mx-auto w-full">
                {/* 読み上げは見出しでページを渡り歩くので、この画面の題を h1 にする */}
                <h1 className="sr-only">{locale === "en" ? "People" : "ユーザー"}</h1>
                <EmptyState
                    className="min-h-[60vh]"
                    icon={UsersIcon}
                    headingLevel={2}
                    title={locale === "en" ? "No one to show" : "見たい人が指定されていません"}
                    message={locale === "en"
                        ? "The link may be incomplete.\nYou can find people by name or @username."
                        : "リンクが途中で切れているかもしれません。\n名前か @ユーザー名 で、人を探せます。"}
                    action={{ label: locale === "en" ? "Find people" : "ユーザーを探す", href: ROUTES.USER_SEARCH }}
                    secondaryAction={{ label: locale === "en" ? "Back to home" : "ホームに戻る", href: ROUTES.HOME }}
                />
            </main>
        );
    }

    return <UserProfileClient key={userId} userId={userId} />;
}

export default function UsersPage() {
    return (
        <Suspense fallback={
            // 事前描画で焼かれるのはこの fallback（`/j` と同じ理由）
            <main className="p-4 sm:p-6 md:p-8 min-h-screen text-white bg-bg max-w-5xl mx-auto w-full">
                <h1 className="sr-only">ユーザー</h1>
                {/* 2026-10-30 束 0b C17: 回る輪ではなく iOS と同じ灰の骨組み */}
                <LoadingState className="min-h-[60vh]" />
            </main>
        }>
            <UsersPageInner />
        </Suspense>
    );
}
