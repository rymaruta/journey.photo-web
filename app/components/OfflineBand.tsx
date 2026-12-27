"use client";

import React from "react";
import { ExclamationTriangleIcon } from "@heroicons/react/24/outline";
import OfflineIcon from "./OfflineIcon";
import { OFFLINE_TITLE, RetryButton } from "./StateViews";
import { useOffline } from "../../lib/hooks/useOffline";

/**
 * **前に見た中身を出したまま、中身の上に出す帯**（板 Errors_offline_sp_band・2026-12-26 にホームだけの物から共通の形にした）。
 *
 * 画面は閉じない。端末が圏外なら「電波が届いていません」、つながっているのに読めなかったなら三角と
 * 「（何）を読み込めませんでした」で、何が読めなかったかを言う。前に見た中身が何も無い画面では、帯ではなく `ErrorState` を使う
 */
export default function OfflineBand({ what = "", note, failed, busy, locale, onRetry, testId = "offline-band", className = "" }: {
    /** 何が読めなかったか（ja は「写真を」、en は "photos"） */
    what?: string;
    /**
     * つながっているのに読めなかったときを、灰色の帯にして文を替える（前に見た中身ではなく、下に使える物があるとき・
     * 観光スポットの検索）。このとき読み上げは呼ぶ側の `role="status"` が持つので、帯は名乗らない
     */
    failed?: { title: React.ReactNode; note: string };
    /** 読み直している最中（呼ぶ側が知っているとき） */
    busy?: boolean;
    /** 2行目。無ければ「前に見た分を出しています」 */
    note?: string;
    locale: "ja" | "en";
    onRetry: () => unknown;
    testId?: string;
    className?: string;
}) {
    const en = locale === "en";
    const offline = useOffline();
    const gray = !offline && !!failed;
    const Icon = offline ? OfflineIcon : ExclamationTriangleIcon;
    return (
        <div role={failed ? undefined : "status"} data-testid={testId} className={`flex items-center gap-2 rounded-xl ${gray ? "bg-surface-2" : "bg-accent-soft"} px-3 py-[14px] ${className}`}>
            <Icon aria-hidden="true" className={`flex-shrink-0 ${gray ? "text-text-3" : "text-accent"}`} strokeWidth={1.6} style={{ width: 20, height: 20 }} />
            <div className="flex-1 min-w-0">
                <p className={`m-0 text-sm font-semibold ${gray ? "text-white" : "text-accent"}`}>
                    {offline ? OFFLINE_TITLE[locale] : failed ? failed.title : en ? `Couldn't load ${what}` : (
                        // 狭い画面では言葉の切れ目（「〜を」の後）で2行にする
                        <><span className="inline-block">{what}</span><span className="inline-block">読み込めませんでした</span></>
                    )}
                </p>
                <p className="m-0 mt-0.5 text-xs text-text-2">{(gray ? failed.note : note) ?? (en ? "Showing what you've seen before" : "前に見た分を出しています")}</p>
            </div>
            <RetryButton onRetry={onRetry} busy={busy} locale={locale} inline testId={`${testId}-retry`} className="!px-[10px]" />
        </div>
    );
}
