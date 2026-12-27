import React from "react";
import Link from "next/link";
import { ChevronDownIcon } from "@heroicons/react/24/outline";
import type { HomeSeasonal } from "../../lib/data/spotTopics";
import { TopicCreditLine } from "./SpotTopicLists";
import SectionHead, { MoreLink } from "./SectionHead";
import SpotPhoto from "./SpotPhoto";
import { BLEED, BLEED_COLUMN, breakable } from "./SpotList";
import { SectionCredits } from "./SpotPhotoParts";

const SEASON_LABEL = {
    spring: { ja: "春", en: "Spring" },
    summer: { ja: "夏", en: "Summer" },
    autumn: { ja: "秋", en: "Autumn" },
    winter: { ja: "冬", en: "Winter" },
} as const;

/** 札に出すのは県（または国）だけ（「北海道 上川郡美瑛町」→「北海道」）。案の札と同じ */
const prefOf = (region: string) => region.split(/\s+/)[0] ?? region;

/** 読めない写真があっても、札の並びは変えない（地の色のまま） */
const keep = () => {};
/** PC は4列×1段に収める（残りはスマホの横の並びで見られ、リンクは HTML に残る） */
const PC_CARDS = 4;

/**
 * ホームの**今の季節の観光スポット**（2026-12-26 の板 Home）。スマホは横に流す札（幅 200）、PC は4列。
 * 写真 3:2・角 14、名前は明朝 17、県 13。**CC BY は作者とライセンスが条件**なので、出典は区画のすぐ下に畳まず並べる。
 *
 * 🔴 **台帳（`SPOTS`）をここで読まない。** 並べる数件は**ビルド時にサーバーが選んで**（`homeSeasonalSpots`・`app/page.tsx`）
 * 名前・場所・写真の場所だけを props で渡す（読めば数千件の JSON がトップの JS に乗る）。
 */
export default function SpotsEntry({ locale, seasonal = null, layout = "page" }: {
    locale: "ja" | "en";
    seasonal?: HomeSeasonal | null;
    /** `column`（ログイン後の 640 の列）は PC でも横に流す札のまま */
    layout?: "page" | "column";
}) {
    if (!seasonal || seasonal.spots.length === 0) return null;
    const en = locale === "en";
    const label = SEASON_LABEL[seasonal.season];
    const page = layout === "page";
    return (
        <section aria-labelledby="home-season-spots" data-testid="home-season-spots">
            <SectionHead id="home-season-spots" eyebrow={en ? "This season" : "今の季節"} title={en ? `${label.en} spots` : `${label.ja}の観光スポット`}
                         href={seasonal.href} moreLabel={en ? "See all" : "すべて見る"} className="mb-4" testId="home-season-head" />
            <ul className={`flex gap-3 overflow-x-auto no-scrollbar m-0 p-0 snap-x ${page ? `${BLEED} lg:grid lg:grid-cols-4 lg:gap-6` : BLEED_COLUMN}`} style={{ listStyle: "none" }}>
                {seasonal.spots.map((s, i) => (
                    <li key={s.slug} className={`shrink-0 w-[200px] min-w-0 snap-start ${page ? `lg:w-auto ${i >= PC_CARDS ? "lg:hidden" : ""}` : ""}`}>
                        <Link href={`/spots/${s.slug}`} prefetch={false}
                              className="flex flex-col gap-2.5 rounded-xl text-white no-underline focus:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent"
                              style={{ touchAction: "manipulation" }}>
                            <span className="relative block w-full overflow-hidden rounded-xl bg-surface-4" style={{ aspectRatio: "3 / 2" }}>
                                <SpotPhoto src={s.src} sizes={page ? "(min-width: 64rem) 262px, 200px" : "200px"} cell={3 / 2} onFail={keep} />
                            </span>
                            <span className="block">
                                <span className="block font-serif font-bold wrap-anywhere" style={{ fontSize: "17px", lineHeight: "24px" }}>{breakable(s.name)}</span>
                                <span className="block text-text-2" style={{ fontSize: "13px", lineHeight: "18px" }}>{prefOf(s.region)}</span>
                            </span>
                        </Link>
                    </li>
                ))}
            </ul>
            <SectionCredits testId="home-season-credits" lgLimit={page ? PC_CARDS : undefined}
                            items={seasonal.spots.flatMap((s) => (s.credit ? [{ key: s.slug, name: s.name, credit: s.credit }] : []))} />
        </section>
    );
}

/** PC の右の柱の節の見出し（明朝 17＋右に「すべて見る ›」＝`MoreLink`・案の `.c-box h5`）。眉は置かない（柱は狭い） */
export function RailHead({ id, title, href, more, aside }: { id: string; title: string; href?: string; more?: string; aside?: string }) {
    return (
        <div className="flex items-center justify-between gap-3 min-h-[44px] mb-1">
            <h2 id={id} className="m-0 font-serif font-bold text-white" style={{ fontSize: "17px", lineHeight: "24px" }}>{title}</h2>
            {href && more && <MoreLink href={href} label={more} />}
            {aside && <span className="text-text-3" style={{ fontSize: "12px", lineHeight: "16px" }}>{aside}</span>}
        </div>
    );
}

/**
 * **写真の出典を畳んだ行**（狭い札の中に作者とライセンスを入れられない所・2026-12-02 判断）。
 * 「写真の出典」を押すと、写真ごとに「名前　写真: 作者 / ライセンス / Wikimedia Commons」を出す（`TopicCreditLine` の `inline`）。
 * 中身は最初から HTML にある（畳むだけ）
 */
export function PhotoCredits({ credits, en, testId = "home-photo-credits" }: {
    credits: ReadonlyArray<{ key: string; name: string; credit: React.ComponentProps<typeof TopicCreditLine>["credit"] }>;
    en: boolean;
    testId?: string;
}) {
    if (credits.length === 0) return null;
    return (
        <details className="group mt-1" data-testid={testId}>
            <summary className="inline-flex items-center gap-1 min-h-[44px] cursor-pointer list-none [&::-webkit-details-marker]:hidden text-text-2 hover:text-white rounded focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent" style={{ fontSize: "13px", lineHeight: "18px" }}>
                {en ? "Photo credits" : "写真の出典"}
                <ChevronDownIcon aria-hidden="true" className="transition-transform group-open:rotate-180 motion-reduce:transition-none" style={{ width: 16, height: 16 }} />
            </summary>
            <ul className="m-0 p-0 flex flex-col gap-1 pb-2" style={{ listStyle: "none" }}>
                {credits.map((c) => (
                    <li key={c.key} className="text-white/60" style={{ fontSize: "12px", lineHeight: "16px" }}>
                        <span className="text-white/80 mr-2">{c.name}</span><TopicCreditLine credit={c.credit} inline />
                    </li>
                ))}
            </ul>
        </details>
    );
}
