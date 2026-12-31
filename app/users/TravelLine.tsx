import React from "react";
import dynamic from "next/dynamic";
import { ChevronRightIcon } from "@heroicons/react/24/outline";

// 地図の形は自分の頁でだけ読む（人の頁の JS を重くしない）
const JapanLineMap = dynamic(() => import("../components/JapanLineMap"), { ssr: false });

/**
 * 頭の下の**旅の一行**（iOS の `TravelSummaryCard`）: 小さい日本地図 →「4県　3つの国と地域　12,480 km」→ 右端に ›
 *
 * - 自分の頁（`onOpen` あり）: 押すと本棚の札が開き、その中に旅の記録がある。
 *   まだ何も無ければ「投稿すると、行った県に色がつきます」、読んでいる間は骨組み、読めなければそう言って「もう一度」
 * - 人の頁: 数だけ。どこへ行ったかは出さないので、地図も県の数も無く、押せない。言える数が無ければ行ごと出さない
 */
export default function TravelLine({ prefSlugs = [], countryCount, distanceKm, isJa, state = "ready", retrying = false, onOpen, onRetry }: {
    /** 行った県のスラッグ（自分の頁だけ） */
    prefSlugs?: readonly string[];
    countryCount: number; /** 旅した距離。null なら言わない */ distanceKm: number | null;
    isJa: boolean; state?: "loading" | "failed" | "ready";
    /** 「もう一度」のあと読んでいる間。行もボタンも残す（消すとフォーカスの行き場が無くなる） */
    retrying?: boolean; onOpen?: () => void; onRetry?: () => void;
}) {
    const prefCount = prefSlugs.length;
    const facts = state !== "ready" ? [] : [
        prefCount > 0 && (isJa ? `${prefCount}県` : `${prefCount} ${prefCount === 1 ? "prefecture" : "prefectures"}`),
        countryCount > 0 && (isJa ? `${countryCount}${countryCount < 10 ? "つ" : ""}の国と地域` : `${countryCount} ${countryCount === 1 ? "country" : "countries"}`),
        distanceKm !== null && `${Math.round(distanceKm).toLocaleString("ja-JP")} km`,
    ].filter((x): x is string => !!x);
    // 入らない幅では距離から下の行へ送る（字は縮めない）
    const numbers = (
        <span className="flex min-w-0 flex-1 flex-wrap items-baseline gap-x-2 text-base font-semibold text-white tabular-nums min-[360px]:gap-x-3.5">
            {facts.map((fact) => <span key={fact} className="whitespace-nowrap">{fact}</span>)}
        </span>
    );
    if (!onOpen) {
        return facts.length === 0 ? null
            : <p className="m-0 flex min-h-[44px] w-full items-center" data-testid="profile-travel-line">{numbers}</p>;
    }

    const failed = isJa ? "読み込めませんでした" : "Couldn't load";
    const zero = isJa ? "投稿すると、行った県に色がつきます" : "Post to color in places you've been";
    const map = (
        <span className="block h-[37px] w-[33px] flex-shrink-0" aria-hidden="true"><JapanLineMap visited={new Set(state === "ready" ? prefSlugs : [])} /></span>
    );
    const row = "flex min-h-[44px] w-full items-center gap-2.5 text-left";
    if (state === "loading") {
        return (
            <p className={`m-0 ${row}`} data-testid="profile-travel-line" role="status">
                {map}
                <span className="block h-3.5 w-[210px] max-w-full rounded-xs bg-surface-4" aria-hidden="true" />
                <span className="sr-only">{isJa ? "旅の記録、読み込み中" : "Travel log, loading"}</span>
            </p>
        );
    }
    if (state === "failed") {
        return (
            <div className={row} data-testid="profile-travel-line">
                {map}
                <span className="min-w-0 flex-1 text-base text-text-2">{failed}</span>
                <button type="button" onClick={retrying ? undefined : onRetry} aria-disabled={retrying || undefined}
                        className="min-h-[44px] min-w-[44px] flex-shrink-0 rounded-sm text-base font-semibold text-white transition-colors hover:text-white/80 aria-disabled:text-text-3 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent"
                        style={{ touchAction: "manipulation" }}>
                    {isJa ? "もう一度" : "Try again"}
                </button>
            </div>
        );
    }
    return (
        <button
            type="button" onClick={onOpen} data-testid="profile-travel-line"
            aria-label={isJa ? `旅の記録、${facts.length ? facts.join("、") : zero}。本棚を開く` : `Travel log, ${facts.length ? facts.join(", ") : zero}. Open your bookshelf`}
            className={`${row} rounded-sm transition-opacity active:opacity-55 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent`}
            style={{ touchAction: "manipulation" }}
        >
            {map}
            {facts.length ? numbers : <span className="min-w-0 flex-1 text-base text-text-2 [word-break:auto-phrase]">{zero}</span>}
            <ChevronRightIcon aria-hidden="true" className="h-4 w-4 flex-shrink-0 text-text-3" />
        </button>
    );
}
