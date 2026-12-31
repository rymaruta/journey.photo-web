import React from "react";
import { ChevronRightIcon } from "@heroicons/react/24/outline";

/**
 * 頭の下の**旅の一行**（iOS の `TravelSummaryCardModel`）「4県　3つの国と地域　12,480 km ›」。
 *
 * - 自分の頁（`onOpen` あり）: 押すと本棚の札が開き、その中の「旅した場所」に詳しい記録がある
 * - 人の頁: 数だけ。どこへ行ったかは出さないので押せない（県の数も出さない）
 */
export default function TravelLine({ prefCount = 0, countryCount, distanceKm, isJa, onOpen }: {
    prefCount?: number; countryCount: number; /** 旅した距離。null なら言わない */ distanceKm: number | null;
    isJa: boolean; onOpen?: () => void;
}) {
    const facts = [
        prefCount > 0 && (isJa ? `${prefCount}県` : `${prefCount} ${prefCount === 1 ? "prefecture" : "prefectures"}`),
        countryCount > 0 && (isJa ? `${countryCount}${countryCount < 10 ? "つ" : ""}の国と地域` : `${countryCount} ${countryCount === 1 ? "country or region" : "countries and regions"}`),
        distanceKm !== null && `${Math.round(distanceKm).toLocaleString("ja-JP")} km`,
    ].filter((x): x is string => !!x);
    if (facts.length === 0) return null;
    const row = "flex min-h-[44px] w-full flex-wrap items-center gap-x-2 text-left text-base font-semibold text-white tabular-nums min-[360px]:gap-x-3.5";
    if (!onOpen) return <p className={`m-0 ${row}`} data-testid="profile-travel-line">{facts.map((fact) => <span key={fact} className="whitespace-nowrap">{fact}</span>)}</p>;
    return (
        <button
            type="button" onClick={onOpen} data-testid="profile-travel-line"
            aria-label={isJa ? `旅の記録、${facts.join("、")}。本棚を開く` : `Travel log, ${facts.join(", ")}. Open your bookshelf`}
            className={`${row} rounded-sm transition-colors hover:text-white/80 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent`}
            style={{ touchAction: "manipulation" }}
        >
            {/* 入らない幅（英語や大きい字）では次の行へ送る。印は最後の数と離さない */}
            {facts.map((fact, i) => (
                <span key={fact} className="inline-flex items-center gap-2 whitespace-nowrap">
                    {fact}
                    {i === facts.length - 1 && <ChevronRightIcon aria-hidden="true" className="h-4 w-4 flex-shrink-0 text-text-3" />}
                </span>
            ))}
        </button>
    );
}
