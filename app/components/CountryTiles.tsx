"use client";

// app/components/CountryTiles.tsx
//
// **海外の頁の国の札**（2026-12-23 owner の絵）: 大陸ごとに、写真（角 14）の下へ国旗・国の名前・件数。写真の上には何も置かない。
// 上に大陸へ移るチップ。クライアント部品なのは `SpotTopicLists` と同じ理由（RSC にはデータだけを渡し、要素の木を2重に運ばない）。
// 写真は小さい版を遅延で読み、枠の比を先に取る（読み込みで跳ねない）。読めなければ国旗だけの札にする

import React from "react";
import Link from "next/link";
import type { CountryCard, OverseasCountries } from "@/lib/data/overseasCountries";
import { useLocale } from "@/app/i18n/context";
import { CHIP_HIT, CHIP_OFF, CHIP_ROW, CHIP_SIZE } from "./chipStyles";
import CountryFlag from "./CountryFlag";
import SpotPhoto, { usePhotoFailed } from "./SpotPhoto";
import { PhotoCredits } from "./SpotsEntry";

const anchor = (key: string) => `overseas-${key}`;

function Tile({ card, en }: { card: CountryCard; en: boolean }) {
    const [failed, fail] = usePhotoFailed(card.src);
    return (
        <Link href={card.href} prefetch={false}
              className="group block rounded-xl focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent">
            <span className="relative flex items-center justify-center w-full aspect-[3/2] lg:aspect-[16/9] overflow-hidden rounded-xl bg-surface-2 ring-1 ring-inset ring-line">
                {card.src && !failed
                    ? <SpotPhoto src={card.src} sizes="(min-width: 64rem) 257px, (min-width: 40rem) 33vw, 50vw" cell={3 / 2} onFail={fail} />
                    : <CountryFlag code={card.flag} width={72} />}
            </span>
            <span className="flex items-center gap-2.5 mt-2 min-h-[24px]">
                <CountryFlag code={card.flag} width={28} />
                {/* 電話は名前の下に件数（横に並べると「ニュージーランド」が折れる）。PC は右端に数だけ */}
                <span className="flex-1 min-w-0 flex flex-col lg:flex-row lg:items-center lg:justify-between lg:gap-2">
                    <span className="min-w-0 font-semibold text-white wrap-anywhere group-hover:underline underline-offset-4" style={{ fontSize: "15px", lineHeight: "20px" }}>
                        {en && card.labelEn ? card.labelEn : card.label}
                    </span>
                    <span className="shrink-0 text-text-3 tabular-nums" style={{ fontSize: "12px", lineHeight: "16px" }}>
                        {card.count}<span className="lg:sr-only">{en ? " spots" : "件"}</span>
                    </span>
                </span>
            </span>
        </Link>
    );
}

export default function CountryTiles({ countries }: { countries: OverseasCountries }) {
    const en = useLocale().locale === "en";
    return (
        <div data-testid="country-tiles">
            <nav aria-label={en ? "Go to region" : "地域へ移動"}>
                <ul className={CHIP_ROW} style={{ listStyle: "none" }}>
                    {countries.continents.map((g) => (
                        <li key={g.key}>
                            <Link href={`#${anchor(g.key)}`} prefetch={false} className={`${CHIP_HIT} inline-flex items-center rounded-full ${CHIP_OFF} transition-colors`} style={CHIP_SIZE}>
                                {en ? g.nameEn : g.name}
                            </Link>
                        </li>
                    ))}
                </ul>
            </nav>
            {countries.continents.map((g) => (
                <section key={g.key} id={anchor(g.key)} aria-labelledby={`${anchor(g.key)}-h`} className="scroll-mt-20 mt-6">
                    <h3 id={`${anchor(g.key)}-h`} className="m-0 mb-3 font-serif font-bold text-white" style={{ fontSize: "18px", lineHeight: "24px" }}>{en ? g.nameEn : g.name}</h3>
                    <ul className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-x-3 gap-y-5 lg:gap-x-5 m-0 p-0" style={{ listStyle: "none" }}>
                        {g.cards.map((c) => <li key={c.flag}><Tile card={c} en={en} /></li>)}
                    </ul>
                </section>
            ))}
            <div className="mt-4"><PhotoCredits credits={countries.credits} en={en} testId="country-photo-credits" /></div>
        </div>
    );
}
