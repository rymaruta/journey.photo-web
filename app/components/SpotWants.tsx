"use client";

// app/components/SpotWants.tsx
//
// **みんなの「行きたい」を出す3か所**（2026-11-11・撮影スポットを払うの②・案の資料の第7章の絵）。
// 数は毎日1回の集計（`/app/data/spot-wants.json`・`lib/utils/spotWants.ts`）。**10未満は配られない**ので、
// 無い撮影スポットには何も出さない（「0」と言わない）。数が載ったあとに描く（静的な HTML には焼かない）。
//
//  - `SpotWantsLine`: 撮影スポットの頁の題の下に1行「今月の行きたい 1,284 · 全国1位」
//  - `AreaWantsTop`: 県の一覧の「今月いちばん行きたい」3つ（並びの既定は変えない）。PC は題の右、スマホは写真 3 段のあと
//  （トップの上位の並びは置かない——iOS に無く、入口を増やさない・2026-11-11 確かめ役の指摘 9）

import React from "react";
import Link from "next/link";
import { ChevronRightIcon } from "@heroicons/react/24/outline";
import { useLocale } from "../i18n/context";
import { useSpotWants, wantCount } from "../../lib/utils/spotWants";

export function SpotWantsLine({ slug }: { slug: string }) {
    const { locale } = useLocale();
    const en = locale === "en";
    const file = useSpotWants();
    const hit = file?.spots.find((s) => s.slug === slug);
    if (!hit) return null;
    return (
        <p className="m-0 mt-2 flex items-baseline gap-2 text-text-2" style={{ fontSize: "13px", lineHeight: "18px" }} data-testid="spot-wants-line">
            <span>{en ? "Want to go this month" : "今月の行きたい"}</span>
            <span className="text-white font-semibold tabular-nums">{wantCount(hit.n, en)}</span>
            {/* 順位は日本の撮影スポットだけ（海外は数だけ・2026-11-11 判断） */}
            {/* 区切りの「·」は置かない（2026-12-02）。行の隙間（gap-2）と色で分かれる */}
            {hit.rank !== undefined && <>
                <span className="text-accent tabular-nums">{en ? `#${hit.rank} in Japan` : `全国${hit.rank}位`}</span>
            </>}
        </p>
    );
}

export type AreaWant = { slug: string; name: string; city?: string; n: number };

/** その県の「今月いちばん行きたい」の上位 3 つ。数が届くまでと、無い県は空 */
export function useAreaWants(spots: readonly { slug: string; name: string; city?: string }[]): AreaWant[] {
    const file = useSpotWants();
    return React.useMemo(() => {
        if (!file) return [];
        const here = new Map(spots.map((s) => [s.slug, s]));
        return file.spots.filter((w) => here.has(w.slug)).slice(0, 3).map((w) => ({ slug: w.slug, n: w.n, city: here.get(w.slug)!.city, name: here.get(w.slug)!.name }));
    }, [file, spots]);
}

/** 上位 3 つの並び。PC は題の右の札（`card`）、スマホは札の並びの途中の節 */
export function AreaWantsTop({ wants, card = false, className = "" }: { wants: readonly AreaWant[]; card?: boolean; className?: string }) {
    const { locale } = useLocale();
    const en = locale === "en";
    if (wants.length === 0) return null;
    const title = en ? "Most wanted this month" : "今月いちばん行きたい";
    return (
        <section className={`${card ? "rounded-2xl bg-surface ring-1 ring-inset ring-line px-5 pt-4 pb-1" : ""} ${className}`} aria-label={title} data-testid="area-wants-top">
            <div className="flex items-baseline justify-between gap-3 mb-2">
                <p className="m-0 eyebrow text-accent">{title}</p>
                {/* 右の数が何の数かを言う */}
                <p className="m-0 text-text-3" style={{ fontSize: "12px", lineHeight: "16px" }}>{en ? "People who saved it" : "行きたい場所に入れた人の数"}</p>
            </div>
            <ol className="m-0 p-0 border-t border-line" style={{ listStyle: "none" }}>
                {wants.map((w, i) => (
                    <li key={w.slug} className={`border-b border-line ${card ? "last:border-b-0" : ""}`}>
                        <Link href={`/spots/${w.slug}`} prefetch={false}
                              className="flex items-center gap-3 min-h-[56px] text-white hover:bg-white/5 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent rounded">
                            <span className="w-5 text-center font-serif font-bold text-accent tabular-nums" style={{ fontSize: "17px", lineHeight: "24px" }}>{i + 1}</span>
                            <span className="flex-1 min-w-0">
                                <span className="block truncate font-serif font-bold" style={{ fontSize: "17px", lineHeight: "24px" }}>{w.name}</span>
                                {w.city && <span className="block truncate text-text-3" style={{ fontSize: "12px", lineHeight: "14px" }}>{w.city}</span>}
                            </span>
                            <span className="text-text-2 tabular-nums" style={{ fontSize: "13px" }}>{wantCount(w.n, en)}</span>
                            <ChevronRightIcon aria-hidden="true" className="shrink-0 text-text-2" style={{ width: 16, height: 16 }} />
                        </Link>
                    </li>
                ))}
            </ol>
        </section>
    );
}
