"use client";

// app/components/TopicSpots.tsx
//
// 切り口の頁（`SpotTopicPage`）の**札の並び**。県・国・地方ごとに区切る頁は、区切りごとに札と写真の無い所の行を出す。
//
// 🔴 **クライアント部品にしているのは軽くするため**（2026-10-11・実ビルドで測った）。サーバー部品で並べると、
// RSC ペイロード（HTML に埋まる）に要素の木がクラス名ごと1件ずつ入る。ここで受け取るのは軽い形のデータだけ

import React from "react";
import Link from "next/link";
import { ChevronUpIcon } from "@heroicons/react/24/outline";
import type { TopicGroup, TopicLink, TopicView } from "@/lib/data/spotTopics";
import { useLocale } from "@/app/i18n/context";
import { OVERSEAS_SLUG } from "@/lib/data/prefectures";
import { ROUTES } from "@/lib/routes";
import { focusTarget } from "./focusTarget";
import SectionHead from "./SectionHead";
import { CHIP_HIT, CHIP_OFF, CHIP_SIZE } from "./chipStyles";
import { BLEED, ContinuedLine, HeadCount, NoPhotoSection, SpotTiles, TopicChips, layoutFor } from "./SpotList";
import type { SpotTileItem } from "./spotListShape";

/** 途中に別の節をはさむ位置（3 列でも 4 列でも行が欠けない数） */
const BETWEEN_AT = 24;
/** 目次の `id`（区切りの右の「県の一覧に戻る」の行き先） */
export const GROUP_INDEX_ID = "spot-groups";
export const groupId = (key: string) => `in-${key}`;

/** 区切りの目次（「県から選ぶ」）。PC は題の右（区切りが多い頁は導入文の下）、スマホは導入文の下で横に流す */
export function GroupIndex({ groups, title, beside }: { groups: readonly TopicGroup[]; title: { ja: string; en: string }; beside: boolean }) {
    const en = useLocale().locale === "en";
    return (
        <nav id={GROUP_INDEX_ID} aria-label={en ? title.en : title.ja} className={`scroll-mt-24 min-w-0 mt-3 ${beside ? "lg:mt-3.5 lg:shrink-0 lg:w-[388px]" : "lg:mt-7 lg:mb-8"}`} data-testid="spot-group-index">
            <div className="flex items-baseline justify-between gap-3 mb-2.5">
                <p className="m-0 font-serif font-bold text-white" style={{ fontSize: "17px", lineHeight: "24px" }}>{en ? title.en : title.ja}</p>
                <p className="m-0 text-text-3" style={{ fontSize: "12px", lineHeight: "16px" }}>{en ? "Jump within this page" : "このページの中で移動します"}</p>
            </div>
            <ul className={`flex flex-nowrap gap-x-1.5 m-0 py-1 -my-1 overflow-x-auto no-scrollbar lg:flex-wrap lg:gap-y-2.5 ${BLEED}`} style={{ listStyle: "none" }}>
                {groups.map((g) => (
                    <li key={g.key} className="shrink-0">
                        <Link href={`#${groupId(g.key)}`} prefetch={false} onClick={focusTarget} className={`${CHIP_HIT} inline-flex items-center gap-1.5 rounded-full ${CHIP_OFF} transition-colors`} style={{ ...CHIP_SIZE, padding: "8px 10px" }}>
                            {en ? g.nameEn : g.name}<span className="text-white/60 tabular-nums" style={{ fontSize: "12px" }}>{g.count}</span>
                        </Link>
                    </li>
                ))}
            </ul>
        </nav>
    );
}

/** 国の頁の「ほかの国と地域」（国旗つきのチップ） */
export function OtherCountries({ links }: { links: readonly TopicLink[] }) {
    const en = useLocale().locale === "en";
    return (
        <section className="mt-10 lg:mt-16" aria-labelledby="other-countries" data-testid="other-countries">
            <SectionHead className="mb-3 lg:mb-4" id="other-countries" eyebrow={en ? "Outside Japan" : "海外"} title={en ? "Other countries and regions" : "ほかの国と地域"}
                         href={ROUTES.SPOT_AREA(OVERSEAS_SLUG)} moreLabel={en ? "All countries and regions" : "すべての国と地域を見る"} />
            <TopicChips links={links} />
        </section>
    );
}

export default function TopicSpots({ items, groups, back, about, between, tight = false }: {
    items: readonly SpotTileItem[];
    groups?: readonly TopicGroup[];
    back?: NonNullable<TopicView["groupHead"]>["back"];
    /** 写真の無い所の節の眉（「230か所の続き」か「そのほか」） */
    about: "continued" | "other";
    /** 24 か所のあとにはさむ節（国の頁の「ほかの国と地域」）。少ない頁では札のすぐ下 */
    between?: React.ReactNode;
    /** すぐ上が字のボタン（当たり 44 の余白を持つ）なら、間を詰める */
    tight?: boolean;
}) {
    const { locale } = useLocale();
    const en = locale === "en";
    const n = items.length;
    const layout = layoutFor(n);
    if (groups) {
        const sections = groups.map((g, i) => {
            const from = groups.slice(0, i).reduce((k, x) => k + x.count, 0);
            return { ...g, list: items.slice(from, from + g.count) };
        });
        return (
            <>
                {sections.map((g, i) => (
                    <section key={g.key} aria-labelledby={groupId(g.key)} className={i === 0 ? "mt-3.5" : "mt-10 lg:mt-16"} data-testid="spot-group">
                        <div className="flex items-center justify-between gap-3 mb-3 min-h-[30px]">
                            <h2 id={groupId(g.key)} className="m-0 scroll-mt-24 font-serif font-bold text-white" style={{ fontSize: "22px", lineHeight: "1.3" }}>
                                {en ? g.nameEn : g.name}<HeadCount>{en ? `${g.count} spot${g.count === 1 ? "" : "s"}` : `${g.count}か所`}</HeadCount>
                            </h2>
                            {i > 0 && back && (
                                <Link href={`#${GROUP_INDEX_ID}`} prefetch={false} onClick={focusTarget}
                                      className="shrink-0 -my-2 inline-flex items-center gap-1 min-h-[44px] text-accent hover:text-accent-strong focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent rounded"
                                      style={{ fontSize: "13px", lineHeight: "18px" }}>
                                    {en ? back.en : back.ja}<ChevronUpIcon aria-hidden="true" style={{ width: 16, height: 16 }} />
                                </Link>
                            )}
                        </div>
                        <SpotTiles items={g.list.filter((s) => s.cover)} layout={layout} as="h3" />
                        <NoPhotoSection id={`no-photo-${g.key}`} items={g.list.filter((s) => !s.cover)} layout={layout} inGroup />
                    </section>
                ))}
            </>
        );
    }
    const photo = items.filter((s) => s.cover);
    const split = !!between && photo.length > BETWEEN_AT;
    return (
        <div className={tight ? "mt-2 lg:mt-3" : "mt-5 lg:mt-7"}>
            <SpotTiles items={split ? photo.slice(0, BETWEEN_AT) : photo} layout={layout} />
            {split && <>
                {between}
                <ContinuedLine total={n} from={BETWEEN_AT + 1} />
                <SpotTiles items={photo.slice(BETWEEN_AT)} layout={layout} />
            </>}
            <NoPhotoSection items={items.filter((s) => !s.cover)} layout={layout}
                eyebrow={photo.length === 0 ? undefined
                    : about === "other" ? (en ? "More spots" : "そのほか")
                        : (en ? `More of ${n} spots` : `${n}か所の続き`)} />
            {!split && between}
        </div>
    );
}
