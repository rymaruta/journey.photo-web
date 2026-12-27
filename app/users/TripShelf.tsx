"use client";

import React from "react";
import Link from "next/link";
import { BriefcaseIcon, ChevronRightIcon } from "@heroicons/react/24/outline";
import SectionHead from "../components/SectionHead";
import { EmptyState } from "../components/StateViews";
import Thumb from "../components/Thumb";
import { shortPlace } from "../../lib/utils/editorialLayout";
import {
    coverOf, tripBookPath, tripLine, tripLineParts, tripTitle, type Trip,
} from "../../lib/utils/tripBook";
import SpacedParts from "@/app/components/SpacedParts";

/**
 * **旅の棚**（iOS の `Features/Trips/TripShelf.swift`・板 People_profile_sp_trips・2026-12-26）。
 *
 * - いちばん新しい一冊は**写真の全体**を見せ、明朝の題と日付をその下に置く。写真の上には何も載せない
 * - 2冊目からは**写真つきの行**（高さ 72・左に 56 角の写真・明朝の題・日付、日数、枚数・右に ›）
 * - 下に、どうやって旅になるかの説明を**旅があっても**出す（1冊できた途端に「なぜこの写真は
 *   旅になっていないのか」が分からなくならないように）
 *
 * 題は画面に出す短い形（「蔵王キツネ村, …, 日本」→「蔵王キツネ村」・`shortPlace`）。
 * iOS は `LocationMatch.display`（県と市を括弧に添える）で、Web にはその読み方がまだ無い。
 * 束ね方・比べ方は元の文字のまま（`lib/utils/tripBook.ts`）。
 */

const display = (s: string) => shortPlace(s) || s;

export function tripName(trip: Trip, isJa: boolean): string {
    return tripTitle(trip, isJa, display);
}

/** 説明の文（人に見える棚は公開写真だけで作る） */
export function shelfExplanation(isJa: boolean): string {
    return isJa
        ? "同じころに撮った公開写真が2枚たまると、ひとつの旅にまとまります"
        : "Two or more public photos taken around the same time become a trip";
}

const FOCUS = "focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent";
const TITLE = "block font-serif font-bold text-white wrap-anywhere [word-break:auto-phrase]";

/** いちばん新しい一冊（写真はそのままの比。寸法の無い写真だけ 3:2 に収める） */
function CoverCard({ trip, userId, isJa }: { trip: Trip; userId: string; isJa: boolean }) {
    const cover = coverOf(trip);
    const title = tripName(trip, isJa);
    const line = tripLine(trip, isJa);
    const ratio = (cover?.width && cover.height ? cover.width / cover.height : cover?.aspectRatio) || 1.5;
    return (
        <Link href={tripBookPath(userId, trip)} prefetch={false} data-testid="trip-shelf-cover"
              aria-label={`${title}${isJa ? "、" : ", "}${line}`}
              className={`block rounded-xl no-underline ${FOCUS}`} style={{ touchAction: "manipulation" }}>
            <span className="relative block overflow-hidden rounded-xl bg-surface-4" style={{ aspectRatio: String(ratio) }}>
                {cover && <Thumb photo={cover} alt="" sizes="(max-width: 1023px) calc(100vw - 32px), 740px" cellAspect={ratio} />}
            </span>
            <span className={`${TITLE} mt-3 text-2xl`}>{title}</span>
            <span className="mt-1 block text-sm text-text-2 tabular-nums"><SpacedParts parts={tripLineParts(trip, isJa)} /></span>
        </Link>
    );
}

function Row({ trip, userId, isJa }: { trip: Trip; userId: string; isJa: boolean }) {
    const cover = coverOf(trip);
    const title = tripName(trip, isJa);
    const line = tripLine(trip, isJa);
    return (
        <Link href={tripBookPath(userId, trip)} prefetch={false} data-testid="trip-shelf-row"
              aria-label={`${title}${isJa ? "、" : ", "}${line}`}
              className={`flex min-h-[72px] items-center gap-3 border-b border-line py-2 no-underline ${FOCUS}`} style={{ touchAction: "manipulation" }}>
            <span className="relative h-14 w-14 flex-shrink-0 overflow-hidden rounded-lg bg-surface-4">
                {cover && <Thumb photo={cover} alt="" sizes="56px" cellAspect={1} />}
            </span>
            <span className="min-w-0 flex-1">
                <span className={`${TITLE} text-lg`}>{title}</span>
                <span className="mt-0.5 block text-xs text-text-3 tabular-nums"><SpacedParts parts={tripLineParts(trip, isJa)} /></span>
            </span>
            <ChevronRightIcon aria-hidden="true" className="h-5 w-5 flex-shrink-0 text-text-3" />
        </Link>
    );
}

/** タブ「旅」の棚（見出し、いちばん新しい一冊、行、説明）。0冊なら次の一手 */
export function TripShelfList({ trips, userId, isJa, onShowPosts, postHref }: {
    trips: Trip[]; userId: string; isJa: boolean;
    /** 0冊のとき、投稿のタブへ戻す（人の頁） */
    onShowPosts?: () => void;
    /** 0冊のとき、写真を投稿する（本人の頁） */
    postHref?: string;
}) {
    if (trips.length === 0) {
        return (
            <div data-testid="trip-shelf">
                <EmptyState title={isJa ? "まだ旅はありません" : "No trips yet"} message={shelfExplanation(isJa)} icon={BriefcaseIcon}
                            action={postHref ? { label: isJa ? "写真を投稿する" : "Add a photo", href: postHref }
                                : onShowPosts ? { label: isJa ? "投稿を見る" : "See posts", onClick: onShowPosts } : undefined}
                            lineAction={postHref ? undefined : true} />
            </div>
        );
    }
    return (
        <section aria-labelledby="trip-shelf-heading" data-testid="trip-shelf">
            <SectionHead id="trip-shelf-heading" testId="trip-shelf-head" className="mb-3"
                         eyebrow={isJa ? "写真から自動でまとまった旅" : "Made from photos"}
                         title={isJa ? "旅" : "Trips"}
                         count={isJa ? `${trips.length}冊` : trips.length} />
            <CoverCard trip={trips[0]} userId={userId} isJa={isJa} />
            {trips.length > 1 && (
                <div className="mt-3 flex flex-col border-t border-line">
                    {trips.slice(1).map((t) => <Row key={t.id} trip={t} userId={userId} isJa={isJa} />)}
                </div>
            )}
            <p className="m-0 mt-3 text-xs text-text-3 [word-break:auto-phrase]">{shelfExplanation(isJa)}</p>
        </section>
    );
}

/**
 * 頭の下の**旅の記録の1行**（押すとタブ「旅」が開く）。数え方、線、国の名前、旅の棚は全部タブの中。
 *
 * 2026-12-27 owner の判断: 旅の記録と旅の札を頭に出していた形（2026-10-21・2026-10-31）を、この1行と
 * タブ「旅」に分けた。写真の格子の1段目が最初の画面に入り、旅がある事も頭で分かる。
 * 最初の HTML にも出る（数だけなので軽い。写真が届いてから足すと、下の格子が押し下がる）
 */
export function TripsSummaryLine({ distanceKm, countryCount, tripCount, isJa, onOpen }: {
    /** 旅した距離。null なら言わない */
    distanceKm: number | null; countryCount: number; tripCount: number; isJa: boolean; onOpen: () => void;
}) {
    const facts = [
        distanceKm !== null && `${Math.round(distanceKm).toLocaleString("ja-JP")} km`,
        countryCount > 0 && (isJa ? `${countryCount}の国と地域` : `${countryCount} ${countryCount === 1 ? "country or region" : "countries and regions"}`),
        tripCount > 0 && (isJa ? `旅${tripCount}冊` : `${tripCount} ${tripCount === 1 ? "trip" : "trips"}`),
    ].filter((x): x is string => !!x);
    if (facts.length === 0) return null;
    const label = isJa ? "旅の記録" : "Travel log";
    return (
        <button
            type="button"
            onClick={onOpen}
            data-testid="profile-trips-line"
            aria-label={isJa ? `${label}、${facts.join("、")}。タブ「旅」を開く` : `${label}, ${facts.join(", ")}. Open the Trips tab`}
            className={`flex min-h-[44px] w-full items-center gap-3 rounded-sm text-left text-sm text-text-2 transition-colors hover:text-white ${FOCUS}`}
            style={{ touchAction: "manipulation" }}
        >
            <span className="flex min-w-0 flex-1 flex-wrap items-baseline gap-x-2 tabular-nums min-[360px]:gap-x-3">
                <span className="font-semibold text-white">{label}</span>
                {facts.map((fact) => <span key={fact} className="whitespace-nowrap">{fact}</span>)}
            </span>
            <ChevronRightIcon aria-hidden="true" className="h-4 w-4 flex-shrink-0 text-text-3" />
        </button>
    );
}
