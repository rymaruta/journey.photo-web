"use client";

import React from "react";
import Link from "next/link";
import { ROUTES } from "@/lib/routes";
import type { HomePlaceCard } from "@/lib/data/homePlaceTiles";
import type { SearchSeasonCard } from "@/lib/data/searchSeasons";
import { useLocale } from "../i18n/context";
import SectionHead from "../components/SectionHead";
import { PhotoCredits } from "../components/SpotsEntry";
import { BTN_LINE } from "../components/buttonStyles";
import { CHIP_HIT, CHIP_OFF, CHIP_ROW, CHIP_SIZE } from "../components/chipStyles";

/**
 * 「探す」の頭の2つの段（場所から探す、季節で探す。iOS の `SearchHomeSections`）。`app/search/page.tsx` が描いて渡すので、
 * ホームの JS には入らない。写真は台帳の観光スポットで、利用者の写真は使わない。名前と数は写真の下
 */
const FOCUS = "focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent";

type Tile = { key: string; href: string; name: string; spoken: string; count: number; src: string };

/** 3列の札（写真 3:2・角 14・名前 明朝18・数 12） */
function HubGrid({ tiles, en, className = "" }: { tiles: readonly Tile[]; en: boolean; className?: string }) {
    return (
        <ul className={`m-0 p-0 grid grid-cols-3 gap-x-2 gap-y-3 ${className}`} style={{ listStyle: "none" }}>
            {tiles.map((c) => (
                <li key={c.key} className="m-0 p-0 min-w-0">
                    <Link href={c.href} prefetch={false} data-testid="search-hub-tile"
                          aria-label={en ? `${c.spoken}, ${c.count} spots` : `${c.spoken} 観光スポット ${c.count}か所`}
                          className={`block rounded-xl text-white no-underline ${FOCUS}`} style={{ touchAction: "manipulation" }}>
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={c.src} alt="" loading="lazy" decoding="async" width={480} height={360}
                             className="block w-full h-auto object-cover rounded-xl bg-surface-4 aspect-[3/2]" />
                        <span className="block mt-2 font-serif font-bold wrap-anywhere" style={{ fontSize: "18px", lineHeight: "24px" }}>{c.name}</span>
                        <span className="block text-text-3 tabular-nums" style={{ fontSize: "12px", lineHeight: "16px" }}>{en ? `${c.count} spots` : `${c.count}か所`}</span>
                    </Link>
                </li>
            ))}
        </ul>
    );
}

const LINE = `inline-flex w-full items-center justify-center text-center no-underline ${BTN_LINE} hover:bg-white/5 transition-colors ${FOCUS}`;

export function PlaceSection({ cards }: { cards: readonly HomePlaceCard[] }) {
    const { locale } = useLocale();
    const en = locale === "en";
    return (
        <section aria-labelledby="discover-places" data-testid="discover-places">
            <SectionHead id="discover-places" testId="discover-section-head" className="mb-4" eyebrow={en ? "Places" : "場所"} title={en ? "Browse by place" : "場所から探す"} />
            {cards.length > 0 && (
                <HubGrid en={en} className="lg:grid-cols-6 lg:gap-4" tiles={cards.map((c) => ({
                    key: c.pref, href: ROUTES.SPOT_AREA(c.pref), name: en ? c.labelEn : c.label, spoken: en ? c.labelEn : c.prefName, count: c.count, src: c.src,
                }))} />
            )}
            <div className={`${cards.length > 0 ? "mt-4" : ""} flex flex-col gap-2 lg:flex-row lg:gap-3`}>
                <Link href={ROUTES.SPOTS} prefetch={false} className={LINE}>{en ? "All 47 prefectures" : "47都道府県から選ぶ"}</Link>
                <Link href={ROUTES.SPOT_AREA("overseas")} prefetch={false} className={LINE}>{en ? "Overseas countries and regions" : "海外の国と地域から選ぶ"}</Link>
            </div>
            {cards.length > 0 && (
                <PhotoCredits en={en} testId="search-places-credits"
                              credits={cards.map((c) => ({ key: c.pref, name: en ? `${c.labelEn} (${c.spot})` : `${c.prefName}（${c.spot}）`, credit: c.credit }))} />
            )}
        </section>
    );
}

/** 春夏秋冬の頁（札の行き先は雪景色、桜、紅葉なので、季節ごとの入口はチップで残す） */
const SEASON_LINKS = [
    { slug: "spring", ja: "春", en: "Spring" },
    { slug: "summer", ja: "夏", en: "Summer" },
    { slug: "autumn", ja: "秋", en: "Autumn" },
    { slug: "winter", ja: "冬", en: "Winter" },
] as const;

export function SeasonSection({ cards }: { cards: readonly SearchSeasonCard[] }) {
    const { locale } = useLocale();
    const en = locale === "en";
    return (
        <section aria-labelledby="discover-seasons" data-testid="discover-seasons">
            <SectionHead id="discover-seasons" testId="discover-section-head" className="mb-4" eyebrow={en ? "Season" : "季節"} title={en ? "Browse by season" : "季節で探す"} />
            {cards.length > 0 && (
                <HubGrid en={en} tiles={cards.map((c) => ({
                    key: c.key, href: c.href, name: en ? c.labelEn : c.label, spoken: en ? c.labelEn : c.label, count: c.count, src: c.src,
                }))} />
            )}
            <ul className={`${CHIP_ROW} ${cards.length > 0 ? "mt-4" : ""}`} style={{ listStyle: "none" }}>
                {SEASON_LINKS.map((s) => (
                    <li key={s.slug}>
                        <Link href={ROUTES.SPOT_SEASON(s.slug)} prefetch={false} style={{ ...CHIP_SIZE, touchAction: "manipulation" }}
                              className={`${CHIP_HIT} inline-flex items-center justify-center rounded-full no-underline transition-colors ${CHIP_OFF}`}>
                            {en ? s.en : s.ja}
                        </Link>
                    </li>
                ))}
            </ul>
            {cards.length > 0 && (
                <PhotoCredits en={en} testId="search-seasons-credits"
                              credits={cards.map((c) => ({ key: c.key, name: en ? `${c.labelEn} (${c.spot})` : `${c.label}（${c.spot}）`, credit: c.credit }))} />
            )}
        </section>
    );
}
