"use client";

import React from "react";
import type { Photo } from "@/lib/data/photos";
import { fetchDailyFeed, NO_DAILY, type DailyPage } from "@/lib/utils/dailyFeed";
import { sessionErrorMessage } from "@/lib/utils/api";
import { log } from "@/lib/utils/log";
import { useSignedImageRefetch } from "@/lib/hooks/useSignedImageRefetch";
import { useToast } from "@/lib/hooks/useToast";
import HomeMosaic from "../HomeMosaic";
import { STATE_RETRY_CLASS } from "../StateViews";

/**
 * ホームの「日常」（自分とフォロー中の人の日常だけ・2026-12-31 owner）の最初の頁。
 * 読めなかった回と1枚も無い回は空＝**札を出さない**。読むのはホームを開いたとき
 */
export function useDailyFeed(locale: "ja" | "en"): DailyPage & { more: () => Promise<void>; loadingMore: boolean } {
    const { showToast } = useToast();
    const [page, setPage] = React.useState<DailyPage>(NO_DAILY);
    const [loadingMore, setLoadingMore] = React.useState(false);
    const [reloadKey, setReloadKey] = React.useState(0);
    // 絞った日常の画像は期限つきの URL。過ぎて割れたら読み直す
    useSignedImageRefetch(React.useCallback(() => setReloadKey((k) => k + 1), []));
    React.useEffect(() => {
        const controller = new AbortController();
        fetchDailyFeed(null, controller.signal).then(
            (p) => { if (!controller.signal.aborted) setPage(p); },
            (e) => { if (!controller.signal.aborted) log.warn("日常の写真を取得できませんでした", e); },
        );
        return () => controller.abort();
    }, [reloadKey]);
    const more = React.useCallback(async () => {
        if (!page.nextCursor || loadingMore) return;
        setLoadingMore(true);
        try {
            const next = await fetchDailyFeed(page.nextCursor);
            setPage((cur) => {
                const have = new Set(cur.items.map((p) => p.id));
                return { items: [...cur.items, ...next.items.filter((p) => !have.has(p.id))], nextCursor: next.nextCursor };
            });
        } catch (e) {
            showToast(sessionErrorMessage(e) ?? (locale === "en" ? "Couldn't load more. Please try again." : "続きを読み込めませんでした。もう一度お試しください"), "error");
        } finally {
            setLoadingMore(false);
        }
    }, [page.nextCursor, loadingMore, showToast, locale]);
    return { ...page, more, loadingMore };
}

export default function DailyFeed({ feed, locale }: { feed: ReturnType<typeof useDailyFeed>; locale: "ja" | "en" }) {
    return (
        <div className="pt-5" data-testid="home-daily">
            <HomeMosaic layout="column" photos={feed.items as Photo[]} locale={locale} priorityCount={3} />
            {feed.nextCursor && (
                <div className="flex justify-center py-6">
                    <button type="button" onClick={() => void feed.more()} disabled={feed.loadingMore} className={STATE_RETRY_CLASS} style={{ touchAction: "manipulation" }}>
                        {locale === "en" ? "Show more" : "さらに表示"}
                    </button>
                </div>
            )}
        </div>
    );
}
