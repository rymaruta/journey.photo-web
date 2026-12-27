"use client";

import React, { useState } from "react";
import Link from "next/link";
import type { Photo, Locale } from "@/lib/data/photos";
import { ROUTES } from "@/lib/routes";
import { photoAltText } from "@/lib/utils/photoAlt";
import { weeklyPicks, type WeeklyPicks, type ShownWeeklyPicks } from "@/lib/utils/weeklyPicks";
import SectionHead from "../SectionHead";
import Thumb from "../Thumb";
import { PhotoZoomSource } from "../PhotoZoom";
import { HomeTile } from "../HomeMosaic";

/**
 * 今週の5枚を選ぶ（`weeklyPicks`）。**最初に描いたときに決めて、あとは変えない**
 * （ビルドの時刻と、HTML に入った写真で選ぶ）。載ったあとに API の一覧や見ている日で選び直すと、
 * 節が後から現れる、大きな1枚が入れ替わる、下の新着が押し下げられる（「読み込みの途中で形や数を変えない」）。
 * 運営が印を付けたときはサイトを作り直すので、HTML の方が新しくなる
 */
export function useWeeklyPicks(photos: readonly Photo[], builtAt: number): WeeklyPicks | null {
    const [picks] = useState(() => weeklyPicks(photos, builtAt));
    return picks;
}

/**
 * **今週の5枚**（2026-12-16・デザインの板 頁27 の 27c）。大きく1枚（切り抜かず全体）と、小さな枠。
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
        <section aria-labelledby="home-picks" data-testid="home-picks" data-mode={picks.mode}>
            <SectionHead id="home-picks" eyebrow={eyebrow} title={title} className="mb-4" testId="home-picks-head"
                         aside={caption ? <span data-testid="home-picks-caption">{caption}</span> : undefined} />
            {/* PC は左に大きい1枚、右に小さい枠（2列）。スマホは大きい1枚の下に小さい枠を1段で */}
            <div className="lg:grid lg:grid-cols-[minmax(0,662fr)_minmax(0,442fr)] lg:gap-4 lg:items-start">
                <HomeTile photo={big} locale={locale} large firstPost={!!firstPostIds?.has(String(big.id))} />
                <ul className="m-0 p-0 mt-3 lg:mt-0 grid gap-2 lg:gap-3 grid-cols-[repeat(var(--n),minmax(0,1fr))] lg:grid-cols-2"
                    style={{ "--n": small.length, listStyle: "none" } as React.CSSProperties} data-testid="home-picks-row">
                    {small.map((p, k) => {
                        // PC は2列。奇数の最後は横いっぱいにして、右下に穴を空けない
                        const wide = k === small.length - 1 && k % 2 === 0;
                        return (
                        <li key={p.id} className={`m-0 p-0 min-w-0 ${wide ? "lg:col-span-2" : ""}`}>
                            <Link href={ROUTES.PHOTO(p.id)} prefetch={false} data-photo-id={p.id}
                                  className={`relative block overflow-hidden rounded-xs lg:rounded-xl aspect-square ${wide ? "lg:aspect-[2/1]" : ""} focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent`}
                                  style={{ backgroundColor: p.dominantColor ?? "var(--color-surface-4)", touchAction: "manipulation" }}>
                                <PhotoZoomSource photoId={p.id}>
                                    <Thumb photo={p} alt={photoAltText(p, locale)} sizes={wide ? "(min-width: 1184px) 442px, (min-width: 64rem) 38vw, 33vw" : "(min-width: 1184px) 215px, (min-width: 64rem) 19vw, 33vw"} cellAspect={1} />
                                </PhotoZoomSource>
                            </Link>
                        </li>
                        );
                    })}
                </ul>
            </div>
        </section>
    );
}
