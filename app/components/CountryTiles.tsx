"use client";

// app/components/CountryTiles.tsx
//
// **国の札**（2026-12-23 owner の絵、2026-12-26 の板 World 1・8〜12）: 写真 3:2（角 14）の下へ国旗と国の名前、件数と「出典」。
// 写真の上には何も置かない。大陸ごとに並べ、上に大陸へ移るチップを置く。
// クライアント部品なのは `SpotList` と同じ理由（RSC にはデータだけを渡し、要素の木を2重に運ばない）

import React from "react";
import Link from "next/link";
import { ChevronDownIcon } from "@heroicons/react/24/outline";
import type { CountryCard, OverseasCountries } from "@/lib/data/overseasCountries";
import type { TopicView } from "@/lib/data/spotTopics";
import { useLocale } from "@/app/i18n/context";
import { CHIP_HIT, CHIP_OFF, CHIP_ROW, CHIP_SIZE } from "./chipStyles";
import CountryFlag from "./CountryFlag";
import { focusTarget } from "./focusTarget";
import SectionHead from "./SectionHead";
import { HeadCount, TopicChips } from "./SpotList";
import SpotPhoto, { usePhotoFailed } from "./SpotPhoto";
import { CREDIT_ROWS, CreditLink, CreditRow, photoCreditId } from "./SpotPhotoParts";

const anchor = (key: string) => `overseas-${key}`;
const SMALL = { fontSize: "13px", lineHeight: "18px" } as const;

function Tile({ card, en }: { card: CountryCard; en: boolean }) {
    const [failed, fail] = usePhotoFailed(card.src);
    const photo = !!card.src && !failed;
    const label = en && card.labelEn ? card.labelEn : card.label;
    return (
        <div className="relative">
            <Link href={card.href} prefetch={false}
                  className="group block rounded-xl focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent">
                <span className={`relative flex items-center justify-center w-full aspect-[3/2] overflow-hidden rounded-xl ${photo ? "bg-surface-2" : "bg-surface ring-1 ring-inset ring-line"}`}>
                    {photo && card.src
                        ? <SpotPhoto src={card.src} sizes="(min-width: 64rem) 262px, (min-width: 40rem) 33vw, 50vw" cell={3 / 2} onFail={fail} />
                        : <CountryFlag code={card.flag} width={72} />}
                </span>
                <span className="flex items-center gap-2 mt-2.5 min-h-[24px]">
                    <CountryFlag code={card.flag} width={28} />
                    <span className="min-w-0 font-serif font-bold text-white wrap-anywhere [word-break:auto-phrase] group-hover:underline underline-offset-4" style={{ fontSize: "17px", lineHeight: "24px" }}>{label}</span>
                </span>
                <span className="flex items-center min-h-[44px] pr-12 text-text-2 tabular-nums" style={SMALL}>{en ? `${card.count} spot${card.count === 1 ? "" : "s"}` : `${card.count}か所`}</span>
            </Link>
            {photo && card.creditOf && <CreditLink creditKey={card.flag} name={card.creditOf} place={label} className="absolute right-0 bottom-0" />}
        </div>
    );
}

/** 開く段の頭の行（56・下向きの印。開くと上を向く） */
const FOLD = "flex items-center gap-3 min-h-[56px] cursor-pointer list-none [&::-webkit-details-marker]:hidden focus:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent";
const Down = () => <ChevronDownIcon aria-hidden="true" className="shrink-0 text-text-3 transition-transform group-open:rotate-180 motion-reduce:transition-none" style={{ width: 16, height: 16 }} />;

/** 海外のテーマ（200 を超えるリンク）を種類ごとの段に。中のリンクは閉じていても HTML にある */
function Themes({ groups }: { groups: NonNullable<TopicView["themeGroups"]> }) {
    const en = useLocale().locale === "en";
    const total = groups.reduce((n, g) => n + g.links.length, 0);
    return (
        <section className="mt-10 lg:mt-16" aria-labelledby="overseas-themes" data-testid="overseas-themes">
            <SectionHead className="mb-3 lg:mb-4" id="overseas-themes" eyebrow={en ? "Theme" : "テーマ"}
                title={<>{en ? "Themes outside Japan" : "海外のテーマ"}<HeadCount>{en ? `${total} themes` : `${total}のテーマ`}</HeadCount></>} />
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-x-6 border-t border-line">
                {groups.map((g, i) => (
                    <details key={g.name} open={i === 0} className="group min-w-0 border-b border-line open:col-span-full">
                        <summary className={FOLD}>
                            <span className="flex-1 min-w-0 font-semibold text-white" style={{ fontSize: "15px", lineHeight: "22px" }}>
                                {en ? g.nameEn : g.name}
                                <span className="ml-2 font-normal text-text-3 tabular-nums" style={{ fontSize: "13px" }}>{en ? `${g.links.length} places` : `${g.links.length}の国と地域`}</span>
                            </span>
                            <Down />
                        </summary>
                        <div className="pt-1 pb-4"><TopicChips links={g.links} /></div>
                    </details>
                ))}
            </div>
        </section>
    );
}

export default function CountryTiles({ countries, themes }: { countries: OverseasCountries; themes?: TopicView["themeGroups"] }) {
    const en = useLocale().locale === "en";
    const n = countries.continents.reduce((k, g) => k + g.cards.length, 0);
    const credits = React.useRef<HTMLDetailsElement>(null);
    /** 「出典」の行き先は畳んだ段の中。先に開かないと、押してもその行へ移れない */
    const openCredits = (e: React.MouseEvent) => {
        const a = (e.target as Element).closest?.(`a[href^="#${photoCreditId("")}"]`);
        if (a && credits.current) credits.current.open = true;
    };
    return (
        <div data-testid="country-tiles" onClickCapture={openCredits}>
            <section aria-labelledby="topic-related-0" className="mt-8 lg:mt-10">
                <SectionHead className="mb-3 lg:mb-4" id="topic-related-0" eyebrow={en ? `${n} countries and regions` : `${n}の国と地域`} title={en ? "By country or region" : "国と地域で探す"} />
                <nav aria-label={en ? "Go to region" : "地域へ移動"}>
                    <ul className={CHIP_ROW} style={{ listStyle: "none" }}>
                        {countries.continents.map((g) => (
                            <li key={g.key}>
                                <Link href={`#${anchor(g.key)}`} prefetch={false} onClick={focusTarget} className={`${CHIP_HIT} inline-flex items-center rounded-full ${CHIP_OFF} transition-colors`} style={CHIP_SIZE}>
                                    {en ? g.nameEn : g.name}
                                </Link>
                            </li>
                        ))}
                    </ul>
                </nav>
                {countries.continents.map((g) => (
                    <section key={g.key} id={anchor(g.key)} aria-labelledby={`${anchor(g.key)}-h`} className="scroll-mt-20 mt-6 lg:mt-7">
                        <h3 id={`${anchor(g.key)}-h`} className="m-0 mb-3 font-serif font-bold text-white" style={{ fontSize: "17px", lineHeight: "24px" }}>{en ? g.nameEn : g.name}</h3>
                        <ul className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3 sm:gap-x-4 lg:gap-x-6 lg:gap-y-8 m-0 p-0" style={{ listStyle: "none" }}>
                            {g.cards.map((c) => <li key={c.flag}><Tile card={c} en={en} /></li>)}
                        </ul>
                    </section>
                ))}
            </section>
            {themes && themes.length > 0 && <Themes groups={themes} />}
            {countries.credits.length > 0 && (
                <details ref={credits} className="group mt-10 lg:mt-16 border-y border-line" data-testid="country-photo-credits">
                    <summary className={`${FOLD} py-2.5`}>
                        <span className="flex-1 min-w-0">
                            <span className="block font-semibold text-white" style={{ fontSize: "15px", lineHeight: "22px" }}>
                                {en ? "Photo credits" : "写真の出典"}
                                <span className="ml-2 font-normal text-text-3 tabular-nums" style={{ fontSize: "13px" }}>{en ? `${countries.credits.length} photos` : `${countries.credits.length}枚`}</span>
                            </span>
                            <span className="block mt-0.5 text-text-3" style={{ fontSize: "12px", lineHeight: "16px" }}>
                                {en ? "Authors and licenses. Select “Credits” under a photo to open its line here." : "写真の作者とライセンスです。写真の下の「出典」を押すと、その写真の行が開きます。"}
                            </span>
                        </span>
                        <Down />
                    </summary>
                    <ol className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-x-8 m-0 p-0 border-t border-line" style={CREDIT_ROWS}>
                        {countries.credits.map((c) => <CreditRow key={c.key} item={c} />)}
                    </ol>
                </details>
            )}
        </div>
    );
}
