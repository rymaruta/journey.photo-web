// app/components/SpotTopicPage.tsx（サーバーコンポーネント）
//
// **観光スポットの切り口の頁**（国・テーマ・季節・紅葉などの見どころ・市区町村・海外の国の一覧）の本体。
// 中身は `lib/data/spotTopics.ts` がビルド時に組んだ `TopicView`。2026-12-26 の板 Theme_changes・World_changes・Area_changes。
//
// 並び: 題と短い導入文 → 導入文のそばの区画（地方・区切りの目次・国のテーマ）→ 観光スポット（`TopicSpots`）→
// この一覧について（長い導入文）→ 関連の切り口 → 写真の出典。
//
// 枠（見出し・導入文・パンくず）はサーバーで描き、**札とチップの並びだけクライアント部品**にして軽い形のデータで渡す
// （`TopicSpots.tsx` の注記）。文言は日本語——頁名そのものが日本語の検索語で、名前・種類も台帳の日本語のまま

import React from "react";
import type { RelatedGroup, TopicCard, TopicView } from "@/lib/data/spotTopics";
import { topicStructuredData } from "@/lib/data/spotTopics";
import type { OverseasCountries } from "@/lib/data/overseasCountries";
import { ROUTES } from "@/lib/routes";
import CountryFlag from "./CountryFlag";
import CountryTiles from "./CountryTiles";
import SectionHead from "./SectionHead";
import { PhotoCredits } from "./SpotPhotoParts";
import { Crumbs, EnglishNote, Lang, TextLink, TopicChips } from "./SpotList";
import { SPOT_H1, SPOT_MAIN, creditItems, type SpotTileItem } from "./spotListShape";
import TopicSpots, { GroupIndex, OtherCountries } from "./TopicSpots";

/** JSON-LD を `<script>` に埋める形（`SpotGuidePage.tsx` と同じ。`</script>` で閉じられないように） */
const jsonLd = (data: unknown) => JSON.stringify(data).replace(/</g, "\\u003c").replace(/>/g, "\\u003e");

/** 札と行が読む項目だけにする（OGP 用の画像などは HTML に乗せない）。写真の代替文は今までどおり台帳の文 */
function toTile(c: TopicCard, noteLabel: TopicView["noteLabel"]): SpotTileItem {
    const text = c.season ?? c.tip;
    return {
        slug: c.slug, name: c.name, sub: c.sub ?? c.region, ...(c.summary ? { summary: c.summary } : {}),
        ...(text && noteLabel ? { note: { label: noteLabel.ja, text } } : {}),
        ...(c.cover ? { cover: { src: c.cover.src, alt: c.cover.alt, credit: c.cover.credit } } : {}),
    };
}

const COUNTS = <Lang ja="数字は観光スポットの数" en="Number of photo spots" />;

/** 導入文のそばの区画（明朝 17＋右に注記。スマホは横に流す 1 段） */
function HeadGroup({ g, id, className }: { g: RelatedGroup; id: string; className: string }) {
    return (
        <section aria-labelledby={id} className={className}>
            <div className="flex flex-wrap items-baseline justify-between gap-x-3 mb-2.5 lg:mb-2">
                <h2 id={id} className="m-0 font-serif font-bold text-white" style={{ fontSize: "17px", lineHeight: "24px" }}><Lang ja={g.heading} en={g.headingEn} /></h2>
                <p className="m-0 text-text-3" style={{ fontSize: "12px", lineHeight: "16px" }}>{COUNTS}</p>
            </div>
            <TopicChips links={g.links} layout="line" />
        </section>
    );
}

function Related({ g, id, counts, className }: { g: RelatedGroup; id: string; counts: boolean; className: string }) {
    const more = g.more && (
        <TextLink href={g.more.href} count={g.more.count}><Lang ja={g.more.text.ja} en={g.more.text.en} /></TextLink>
    );
    return (
        <section aria-labelledby={id} className={`min-w-0 ${className}`} data-testid="topic-related">
            <div className="relative">
                <SectionHead className="mb-3 lg:mb-4" id={id} eyebrow={g.eyebrow && <Lang ja={g.eyebrow.ja} en={g.eyebrow.en} />} title={<Lang ja={g.heading} en={g.headingEn} />}
                             aside={counts && g.links.length > 0 ? COUNTS : undefined} />
                {/* 字のボタンは、PC では題の右、スマホではチップの下 */}
                {more && <div className="max-lg:hidden absolute right-0 bottom-0 bg-bg pl-4 -mb-2">{more}</div>}
            </div>
            {g.links.length > 0 && <TopicChips links={g.links} layout="auto" />}
            {more && <div className="lg:hidden mt-2">{more}</div>}
        </section>
    );
}

/**
 * 眉は日本語と英語の組（2026-12-02 判断: 日本語の表示で英字の眉を出さない）
 */
export default function SpotTopicPage({ view, eyebrow, flag, countries }: {
    view: TopicView; eyebrow: { ja: string; en: string };
    /** 見出しの国旗（国の頁・ISO の2文字）。見出しの文字は変えない */
    flag?: string;
    /** 海外の頁の国の札。渡すと、関連の先頭（「国と地域で探す」）のリンクの並びを写真と国旗の札にする */
    countries?: OverseasCountries;
}) {
    const { breadcrumb, itemList } = topicStructuredData(view);
    const items = view.cards.map((c) => toTile(c, view.noteLabel));
    const side = view.related.find((g) => g.head === "side");
    const below = view.related.find((g) => g.head === "below");
    const rest = countries ? [] : view.related.filter((g) => !g.head);
    const isCountry = !!flag;
    const pair = isCountry ? null : view.about ? "about" : rest.length === 2 ? "two" : null;
    const lead = view.lead ?? (view.intro ? [view.intro] : []);
    const other = isCountry ? rest.find((g) => g.links.some((l) => l.flag)) : undefined;
    // 国の頁の「ほかの国と地域」は札の途中へはさむので、下の区画には残さない
    const tail = rest.filter((g) => g !== other);
    const wideLead = isCountry || !!countries;
    // 区切りが多い頁（海外の季節の頁は40か国を超える）では、目次を右の細い欄に積まず、導入文の下で横いっぱいに出す
    const indexBeside = !!view.groups && view.groups.length <= 12;
    const gap = "mt-10 lg:mt-16";
    // 数字の説明は頁に1回だけ（導入文のそばの区画が先。無ければ下の最初の区画）
    const countsAt = side || below ? -1 : 0;
    return (
        <>
            <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLd(breadcrumb) }} />
            {itemList && <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLd(itemList) }} />}
            <main className={SPOT_MAIN} data-testid="spot-topic">
                <Crumbs items={[{ href: "/", name: "ホーム", nameEn: "Home" }, { href: ROUTES.SPOTS, name: "観光スポット", nameEn: "Photo spots" }, ...view.crumbs]} />
                <div className={side || indexBeside ? "lg:flex lg:items-start lg:justify-between lg:gap-8" : ""}>
                    <div className="min-w-0">
                        <div className="flex items-center gap-2 mt-1 lg:mt-3 h-4">
                            {flag && <CountryFlag code={flag} width={28} eager className="lg:hidden" />}
                            <p aria-hidden="true" className="m-0 eyebrow text-accent"><Lang ja={eyebrow.ja} en={eyebrow.en} /></p>
                        </div>
                        <div className="flex items-center gap-[18px] mt-2 lg:mt-3">
                            {flag && <CountryFlag code={flag} width={48} eager className="max-lg:hidden" />}
                            <h1 className={SPOT_H1} data-testid="spots-title"><Lang ja={view.heading} en={view.headingEn} /></h1>
                        </div>
                        <EnglishNote />
                        {lead.length > 0 && (
                            <p className={`m-0 mt-2 ${wideLead || !view.lead ? "lg:mt-3" : ""} ${wideLead ? "max-w-[720px]" : "max-w-[640px]"} text-text-2`} style={{ fontSize: "15px", lineHeight: "22px" }} data-testid="topic-lead">
                                {/* 2文までの短い導入は、文ごとに折る（文の途中で折れない） */}
                                {lead.length === 1 || wideLead ? lead.join("") : lead.map((x) => <span key={x} className="inline-block mr-1">{x}</span>)}
                            </p>
                        )}
                        {isCountry && items.some((s) => !s.cover) && (
                            <p className="m-0 mt-2.5 text-text-3" style={{ fontSize: "13px", lineHeight: "18px" }}><Lang ja="写真がまだ無い場所も載せています。" en="Places with no photos yet are listed too." /></p>
                        )}
                        {/* テーマの頁 → その国・県の一覧、見どころの地域別 → 全国（パンくずのほかに、本文の流れの中にも置く） */}
                        {view.placeLink && (
                            <p className="m-0 mt-1 lg:mt-0">
                                <TextLink href={view.placeLink.href} count={view.placeLink.count} testId="topic-place-link">
                                    <Lang ja={view.placeLink.text?.ja ?? `${view.placeLink.label}をすべて見る`} en={view.placeLink.text?.en ?? `All ${(view.placeLink.labelEn ?? view.placeLink.label).replace(/^Photo/, "photo")}`} />
                                </TextLink>
                            </p>
                        )}
                    </div>
                    {side && <HeadGroup g={side} id="topic-side" 
                                     // 9つある季節の頁は、PC で2段に収まる幅（板 736）。題が短いので並ぶ
                                     className={`min-w-0 mt-3 lg:shrink-0 lg:max-w-[58%] ${side.links.length > 7 ? "lg:w-[736px] xl:max-w-none" : "lg:w-[680px]"}`} />}
                    {view.groups && view.groupHead && <GroupIndex groups={view.groups} title={view.groupHead.title} beside={indexBeside} />}
                </div>
                {below && <HeadGroup g={below} id="topic-below" className="mt-5 lg:mt-8" />}

                {countries && <CountryTiles countries={countries} themes={view.themeGroups} />}
                {items.length > 0 && (
                    <TopicSpots items={items} tight={!!view.placeLink} groups={view.groups} back={view.groupHead?.back} about={view.about ? "other" : "continued"}
                                between={other && <OtherCountries links={other.links} />} />
                )}

                {(view.about || pair === "two") && (
                    <div className={pair === "two" ? "lg:grid lg:grid-cols-2 lg:gap-x-10" : tail.length > 0 ? "lg:grid lg:grid-cols-[minmax(0,1fr)_560px] lg:gap-x-10" : ""}>
                        {view.about && (
                            <section className={gap} aria-labelledby="topic-about" data-testid="topic-about">
                                <h2 id="topic-about" className="m-0 mb-2.5 eyebrow eyebrow-line text-accent"><Lang ja="この一覧について" en="About this list" /></h2>
                                <p className="m-0 max-w-[640px] text-text-2" style={{ fontSize: "13px", lineHeight: "22px" }}>{view.about}</p>
                            </section>
                        )}
                        {tail.slice(0, pair === "two" ? 2 : 1).map((g, i) => <Related key={g.heading} g={g} id={`topic-related-${i}`} counts={i === countsAt} className={gap} />)}
                    </div>
                )}
                {tail.slice(pair === "two" ? 2 : view.about ? 1 : 0).map((g, i) => (
                    <Related key={g.heading} g={g} id={`topic-related-more-${i}`} counts={!view.about && pair !== "two" && i === countsAt} className={gap} />
                ))}
                {view.tailLink && (
                    <p className="m-0 mt-4">
                        <TextLink href={view.tailLink.href} count={view.tailLink.count} testId="topic-tail-link">
                            <Lang ja={`${view.tailLink.label}をすべて見る`} en={`All ${(view.tailLink.labelEn ?? view.tailLink.label).replace(/^Photo/, "photo")}`} />
                        </TextLink>
                    </p>
                )}
                {!countries && <PhotoCredits items={creditItems(items)} />}
            </main>
        </>
    );
}
