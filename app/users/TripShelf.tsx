"use client";

import React from "react";
import Link from "next/link";
import { BriefcaseIcon, ChevronRightIcon } from "@heroicons/react/24/outline";
import SectionHead from "../components/SectionHead";
import { EmptyState } from "../components/StateViews";
import Thumb from "../components/Thumb";
import { shortPlace } from "../../lib/utils/editorialLayout";
import {
    coverOf, tripBookPath, tripLine, tripLineParts, tripTitle, tripDays, daysLabel, photoCountLabel, type Trip,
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

/** 「すべての旅」を開いた中身（見出し、いちばん新しい一冊、行、説明）。0冊なら次の一手 */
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
 * プロフィールの見出しの「旅」の行（iOS の `ProfileTripsLine`・板 UserProfile F33: 数 → 旅）。
 * いちばん新しい一冊の小さな札と、2冊以上なら「すべての旅 · N冊」（押すと旅のタブへ）
 */
export function ProfileTripsLine({ trips, userId, isJa, onShowAll }: {
    trips: Trip[]; userId: string; isJa: boolean; onShowAll: () => void;
}) {
    const latest = trips[0];
    if (!latest) return null;
    const cover = coverOf(latest);
    const title = tripName(latest, isJa);
    const facts = [daysLabel(tripDays(latest), isJa), photoCountLabel(latest.photos.length, isJa)];
    // 2026-10-31 束 1 U7（iOS の `ProfileTripsLine`）: 静かな見出し「旅」（12・白60%）、その下に幅いっぱいの札 1 枚
    // （44・角 12・地 surface・白8% の縁（色の段の決まり `designTokens.test.ts`）・左に 44 の表紙・題は明朝 18・日数と枚数 12 白72%・›）、2冊以上なら「すべての旅 N冊 ›」（区切りは余白・2026-12-02）。
    // 以前は真鍮の眉「旅の一冊」と、字の大きさ 14 の小さな札を横に並べていた
    return (
        <section aria-labelledby="profile-trips-heading" className="flex flex-col gap-2" data-testid="profile-trips">
            <h2 id="profile-trips-heading" className="m-0 font-medium text-white/60" style={{ fontSize: "12px", lineHeight: "16px" }}>{isJa ? "旅" : "Trips"}</h2>
            <Link
                href={tripBookPath(userId, latest)}
                prefetch={false}
                data-testid="profile-trip"
                aria-label={isJa ? `旅 ${title}、${facts.join("、")}` : `Trip ${title}, ${facts.join(", ")}`}
                className="flex items-center gap-2.5 w-full rounded-field bg-surface ring-1 ring-inset ring-line overflow-hidden pr-3 hover:bg-white/10 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                style={{ minHeight: "44px", touchAction: "manipulation" }}
            >
                <span className="relative flex-shrink-0 overflow-hidden bg-surface" style={{ width: "44px", height: "44px" }}>
                    {cover && <Thumb photo={cover} alt="" sizes="44px" cellAspect={1} />}
                </span>
                <span className="min-w-0 flex-1 truncate font-serif font-bold text-white" style={{ fontSize: "18px", lineHeight: "24px" }}>{title}</span>
                <span className="flex-shrink-0 text-white/72 tabular-nums" style={{ fontSize: "12px" }}><SpacedParts parts={facts} /></span>
                <ChevronRightIcon aria-hidden="true" className="flex-shrink-0 text-text-3" style={{ width: "13px", height: "13px", strokeWidth: 2 }} />
            </Link>
            {trips.length > 1 && (
                <button
                    type="button"
                    onClick={onShowAll}
                    data-testid="profile-trips-all"
                    className="self-start inline-flex items-center gap-1.5 text-text-2 hover:text-white transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-accent rounded"
                    style={{ minHeight: "44px", fontSize: "13px", touchAction: "manipulation" }}
                >
                    <span className="tabular-nums"><SpacedParts parts={isJa ? ["すべての旅", `${trips.length}冊`] : ["All trips", trips.length]} /></span>
                    <ChevronRightIcon aria-hidden="true" className="text-text-3" style={{ width: "11px", height: "11px", strokeWidth: 2 }} />
                </button>
            )}
        </section>
    );
}
