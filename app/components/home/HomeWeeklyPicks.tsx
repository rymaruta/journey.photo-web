"use client";

import React, { useState, useSyncExternalStore } from "react";
import Link from "next/link";
import type { Photo, Locale } from "@/lib/data/photos";
import { ROUTES } from "@/lib/routes";
import { photoAltText } from "@/lib/utils/photoAlt";
import { weeklyPicks, type WeeklyPicks, type ShownWeeklyPicks } from "@/lib/utils/weeklyPicks";
import SectionHead from "../SectionHead";
import Thumb from "../Thumb";
import { PhotoZoomSource } from "../PhotoZoom";
import { HomeTile } from "../HomeMosaic";

const subscribeNoop = () => () => {};
/** 載ったあとだけ `true`（ビルドの日の HTML と、見ている日の画面を食い違わせない・`HomeMosaic` と同じ） */
function useAfterHydration(): boolean {
    return useSyncExternalStore(subscribeNoop, () => true, () => false);
}

/**
 * 今週の5枚を選ぶ（`weeklyPicks`）。「今週」はビルドの日で HTML を作り、画面に載ったあとで見ている日に合わせ直す
 * （ビルドは週に1回のこともあるので、ビルドの日のまま出すと先週の厳選を「今週」と言ってしまう）。
 * ふだんはビルドの日と見ている日で同じ答えになり、載ったあとに並びは変わらない
 */
export function useWeeklyPicks(photos: readonly Photo[], builtAt: number): WeeklyPicks | null {
    const hydrated = useAfterHydration();
    const [clientNow] = useState(() => Date.now());
    const now = hydrated ? clientNow : builtAt;
    return React.useMemo(() => weeklyPicks(photos, now), [photos, now]);
}

/**
 * **今週の5枚**（2026-12-16・デザインの板 頁27 の 27c）。大きく1枚、その下に小さな枠を横に並べる。
 * 3枚に満たない週は節ごと出さない（`weeklyPicks` が `null` を返す。見出しだけの節や、1枚だけの節を作らない）
 */
export default function HomeWeeklyPicks({ picks, locale, firstPostIds }: {
    /** `picksWithoutHero` を通したもの（最初の画面に大きく出した写真は外してある） */
    picks: ShownWeeklyPicks | null;
    locale: Locale;
    firstPostIds?: ReadonlySet<string>;
}) {
    const en = locale === "en";
    if (!picks) return null;
    const [big, ...small] = picks.photos;
    // 枚数は最初の画面の大きな写真も入れて数える（その写真は下の説明の文で伝える）
    const n = picks.total;

    const eyebrow = picks.mode === "auto" ? (en ? "Popular" : "いいねの多い写真") : (en ? "This week's picks" : "今週の厳選");
    const title = picks.mode === "auto"
        ? (en ? `${n} popular photos` : `みんなに人気の${n}枚`)
        : (en ? `${n} photos this week` : `今週の${n}枚`);
    const base = picks.mode === "hand" ? (en ? "Chosen by the journey.photo team." : "運営が選びました。")
        : picks.mode === "mixed"
            ? (en ? `${picks.handCount} chosen by the team, plus photos with many likes.` : `運営が選んだ${picks.handCount}枚と、いいねの多い写真です。`)
            : "";
    const heroNote = picks.heroIncluded ? (en ? "The large photo at the top is one of them." : "いちばん上の大きな写真も、そのうちの1枚です。") : "";
    const caption = [base, heroNote].filter(Boolean).join(en ? " " : "") || null;

    return (
        <section aria-labelledby="home-picks" data-testid="home-picks" data-mode={picks.mode} className="pb-7">
            <SectionHead id="home-picks" eyebrow={eyebrow} title={title} className="mb-1" testId="home-picks-head" />
            {caption ? (
                <p className="m-0 mb-3 text-text-3" style={{ fontSize: "12px", lineHeight: "18px" }} data-testid="home-picks-caption">{caption}</p>
            ) : <div className="mb-2" />}
            <ul className="-mx-4 sm:mx-0 m-0 p-0 flex flex-col" style={{ gap: 4, listStyle: "none" }}>
                <li className="m-0 p-0 min-w-0">
                    <HomeTile photo={big} locale={locale} large firstPost={!!firstPostIds?.has(String(big.id))} />
                </li>
                <li className="m-0 p-0 min-w-0">
                    <ul className="m-0 p-0 grid" style={{ gap: 4, listStyle: "none", gridTemplateColumns: `repeat(${small.length}, minmax(0, 1fr))` }}
                        data-testid="home-picks-row">
                        {small.map((p) => (
                            <li key={p.id} className="m-0 p-0 min-w-0">
                                <Link href={ROUTES.PHOTO(p.id)} prefetch={false} data-photo-id={p.id}
                                      className="relative block overflow-hidden focus:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent"
                                      style={{ aspectRatio: "1 / 1", backgroundColor: p.dominantColor ?? "var(--color-surface)", touchAction: "manipulation" }}>
                                    <PhotoZoomSource photoId={p.id}>
                                        <Thumb photo={p} alt={photoAltText(p, locale)} sizes="(min-width: 1024px) 160px, 25vw" cellAspect={1} />
                                    </PhotoZoomSource>
                                </Link>
                            </li>
                        ))}
                    </ul>
                </li>
            </ul>
        </section>
    );
}
