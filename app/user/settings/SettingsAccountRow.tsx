"use client";

import React from "react";
import UserAvatar from "../../components/UserAvatar";
import { RetryButton } from "../../components/StateViews";
import { PersonBones } from "./SettingsParts";
import type { OwnSettings } from "./ownSettings";

/**
 * 「アカウント」の札の1行目: **いまログインしている自分**（iOS `SettingsAccountRow`）。顔 44、名前（Pro の札）、@ユーザー名、高さ 64。
 * 行き先が無いので押せない。値は設定が読むプロフィールの応答から（通信は増えない）
 */
export default function SettingsAccountRow({ own, locale }: { own: OwnSettings; locale: "ja" | "en" }) {
    const en = locale === "en";
    const { me } = own;
    if (own.status === "loading") return <PersonBones label={en ? "Loading" : "読み込み中"} />;
    if (own.status === "error" || !me) {
        return (
            <div className="flex items-center gap-3 min-h-[64px] py-2.5" data-testid="settings-me">
                <span aria-hidden="true" className="h-11 w-11 shrink-0 rounded-full bg-surface-4" />
                <p role="status" className="m-0 flex-1 min-w-0 text-sm text-text-2">
                    <span className="block text-white">{en ? "Couldn't load" : "読み込めませんでした"}</span>
                    {en ? "Check your connection" : "通信を確かめてください"}
                </p>
                <RetryButton onRetry={own.reload} locale={locale} inline testId="settings-me-retry" />
            </div>
        );
    }
    return (
        <div className="flex items-center gap-3 min-h-[64px] py-2.5" data-testid="settings-me">
            <UserAvatar userId={me.userId} name={me.name} username={me.username} className="w-11 h-11" />
            <p className="m-0 flex-1 min-w-0">
                <span className="sr-only">{en ? "Logged in as " : "ログイン中のアカウント、"}</span>
                <span className="flex items-baseline gap-1.5">
                    <span className="min-w-0 line-clamp-2 wrap-anywhere text-base font-semibold text-white">{me.name ?? (en ? "Anonymous" : "ユーザー")}</span>
                    {own.pro && <span className="shrink-0 rounded-md border border-accent/60 px-[7px] py-px text-xs font-semibold text-accent">PRO</span>}
                </span>
                {me.username && <span className="block truncate text-sm text-text-2">@{me.username}</span>}
            </p>
        </div>
    );
}
