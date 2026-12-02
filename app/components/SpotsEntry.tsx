import React from "react";
import Link from "next/link";
import { ChevronRightIcon } from "@heroicons/react/24/outline";
import type { HomeSeasonal } from "../../lib/data/spotTopics";
import { TopicCreditLine } from "./SpotTopicLists";
import SectionHead from "./SectionHead";

const SEASON_LABEL = {
    spring: { ja: "春", en: "Spring" },
    summer: { ja: "夏", en: "Summer" },
    autumn: { ja: "秋", en: "Autumn" },
    winter: { ja: "冬", en: "Winter" },
} as const;

/** 札に出すのは県（または国）だけ（「北海道 上川郡美瑛町」→「北海道」）。案の札と同じ */
const prefOf = (region: string) => region.split(/\s+/)[0] ?? region;

/**
 * ホームの**今の季節の観光スポット**（札 journey.photo-ios#796・2026-12-02 owner「ホームの案いいね！」）。
 *
 * 形は案の模型（`seasonRow` と PC の `c-rows`）:
 *   - `row`（スマホ）… 節の見出し（眉「今の季節」→ 明朝 22「冬の観光スポット」→ 右に「すべて」）、
 *     その下に横へ流す札（写真 4:3・角 14、名前 14 の太字、県 12）。CC BY は作者とライセンスが条件なので、
 *     札の下に出典の行（`TopicCreditLine` の `compact`）を必ず置く
 *   - `rail`（PC の右の柱）… 小さい写真 44 と名前・県・› の行を3件。出典は節の下の「写真の出典」に畳む
 *
 * 2026-12-02 判断: 以前の「見出しの行を置かず、80px の札に先頭の札が見出しを兼ねる」形（写真の並びを押し下げない工夫）は、
 * 案で節を写真の後ろへ移したので要らなくなった。見出しは他の節と同じ `SectionHead` にそろえる。
 * 以前の1行の入口（`HomeEntryRow`）は、上段の札をやめて使う所が無くなったので消した。
 *
 * 🔴 **台帳（`SPOTS`）をここで読まない。** 並べる数件は**ビルド時にサーバーが選んで**（`homeSeasonalSpots`・`app/page.tsx`）
 * 名前・場所・写真の場所だけを props で渡す（読めば数千件の JSON がトップの JS に乗る）。
 */
export default function SpotsEntry({ locale, seasonal = null, layout = "row" }: {
    locale: "ja" | "en";
    seasonal?: HomeSeasonal | null;
    layout?: "row" | "rail";
}) {
    if (!seasonal || seasonal.spots.length === 0) return null;
    const en = locale === "en";
    const label = SEASON_LABEL[seasonal.season];
    const title = en ? `${label.en} spots` : `${label.ja}の観光スポット`;
    const headingId = `home-season-spots-${layout}`;

    if (layout === "rail") {
        const spots = seasonal.spots.slice(0, 3);
        return (
            <section aria-labelledby={headingId} data-testid="home-season-rail">
                <RailHead id={headingId} title={title} href={seasonal.href} more={en ? "All" : "すべて"} />
                <ul className="m-0 p-0 flex flex-col" style={{ listStyle: "none" }}>
                    {spots.map((s) => (
                        <li key={s.slug}>
                            <Link href={`/spots/${s.slug}`} prefetch={false}
                                  className="flex items-center gap-3 rounded-lg py-1.5 hover:bg-white/5 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent"
                                  style={{ minHeight: 56, touchAction: "manipulation" }}>
                                <span className="relative flex-shrink-0 overflow-hidden rounded-lg bg-surface-2" style={{ width: 44, height: 44 }}>
                                    {/* eslint-disable-next-line @next/next/no-img-element */}
                                    <img src={s.src} alt="" loading="lazy" decoding="async" className="absolute inset-0 w-full h-full object-cover" />
                                </span>
                                <span className="flex-1 min-w-0 flex flex-col">
                                    <span className="font-serif font-bold text-white truncate" style={{ fontSize: "15px", lineHeight: "20px" }}>{s.name}</span>
                                    <span className="text-text-3 truncate" style={{ fontSize: "12px", lineHeight: "16px" }}>{prefOf(s.region)}</span>
                                </span>
                                <ChevronRightIcon aria-hidden="true" className="flex-shrink-0 text-text-3" style={{ width: 14, height: 14, strokeWidth: 2 }} />
                            </Link>
                        </li>
                    ))}
                </ul>
                <PhotoCredits credits={spots.flatMap((s) => (s.credit ? [{ key: s.slug, name: s.name, credit: s.credit }] : []))} en={en} />
            </section>
        );
    }

    return (
        <section aria-labelledby={headingId} data-testid="home-season-spots">
            <SectionHead id={headingId} eyebrow={en ? "This season" : "今の季節"} title={title}
                         href={seasonal.href} moreLabel={en ? "All" : "すべて"} testId="home-season-head" />
            <ul className="flex gap-3 overflow-x-auto no-scrollbar m-0 p-0 -mx-4 px-4 sm:mx-0 sm:px-0" style={{ listStyle: "none", scrollSnapType: "x proximity", scrollPaddingLeft: 16 }}>
                {seasonal.spots.map((s) => (
                    <li key={s.slug} className="shrink-0 w-[128px] min-w-0" style={{ scrollSnapAlign: "start" }}>
                        <Link href={`/spots/${s.slug}`} prefetch={false}
                              className="flex flex-col gap-1.5 rounded-xl focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent"
                              style={{ touchAction: "manipulation" }}>
                            <span className="relative block w-full overflow-hidden rounded-xl bg-surface-2" style={{ aspectRatio: "4 / 3" }}>
                                {/* eslint-disable-next-line @next/next/no-img-element */}
                                <img src={s.src} alt="" loading="lazy" decoding="async" className="absolute inset-0 w-full h-full object-cover" />
                            </span>
                            <span className="flex flex-col">
                                <span className="font-semibold text-white truncate" style={{ fontSize: "14px", lineHeight: "20px" }}>{s.name}</span>
                                <span className="text-text-3 truncate" style={{ fontSize: "12px", lineHeight: "16px" }}>{prefOf(s.region)}</span>
                            </span>
                        </Link>
                        {/* CC BY・CC BY-SA は作者とライセンスの表示が条件。札の外（リンクの外）に置く */}
                        {s.credit && <div className="mt-1"><TopicCreditLine credit={s.credit} compact /></div>}
                    </li>
                ))}
            </ul>
        </section>
    );
}

/** PC の右の柱の節の見出し（明朝 17＋右に「すべて ›」・案の `.c-box h5`）。眉は置かない（柱は狭い） */
export function RailHead({ id, title, href, more }: { id: string; title: string; href?: string; more?: string }) {
    return (
        <div className="flex items-center justify-between gap-3 mb-1">
            <h2 id={id} className="m-0 font-serif font-bold text-white" style={{ fontSize: "17px", lineHeight: "24px" }}>{title}</h2>
            {href && more && (
                <Link href={href} prefetch={false}
                      className="flex-shrink-0 inline-flex items-center gap-1 min-h-[44px] min-w-[44px] justify-end text-text-2 hover:text-white"
                      style={{ fontSize: "13px", lineHeight: "18px", touchAction: "manipulation" }}>
                    {more}
                    <ChevronRightIcon aria-hidden="true" style={{ width: 12, height: 12, strokeWidth: 2 }} />
                </Link>
            )}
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
        <details className="mt-1" data-testid={testId}>
            <summary className="inline-flex items-center min-h-[44px] cursor-pointer text-text-3 hover:text-white" style={{ fontSize: "12px", lineHeight: "16px" }}>
                {en ? "Photo credits" : "写真の出典"}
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
