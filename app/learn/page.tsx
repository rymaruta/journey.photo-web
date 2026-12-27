// app/learn/page.tsx（サーバーコンポーネント）
//
// **写真とカメラの教科書の一覧**（2026-11-04）。記事は `lib/data/learn/articles.ts` の台帳から並べる。
// 3本目は既存の構図ガイド（`/composition`）——同じものを二度作らない。
// カードの写真はビルド時に選んだこのサイトの本物の写真（`coverPhotos`。無ければ写真の枠ごと出さない）。

import React from "react";
import TrackedLink from "@/app/components/TrackedLink";
import { loadAllPhotos } from "@/lib/server/photos";
import { ROUTES } from "@/lib/routes";
import { siteConfig, publicImageUrl } from "@/lib/utils/seo";
import { LEARN_ARTICLES, LEARN_TITLE, type LearnArticle } from "@/lib/data/learn/articles";
import { coverPhotos } from "@/lib/learn/covers";
import { learnMetadata } from "@/lib/learn/seo";
import Thumb from "@/app/components/Thumb";
import { photoAltText } from "@/lib/utils/photoAlt";
import { Breadcrumbs, JsonLd, LEARN_MAIN, LearnHeader, TitleParts, breadcrumbData, learnCrumbs } from "./_parts/LearnParts";
import SectionHead from "@/app/components/SectionHead";
import { BTN_FILL } from "@/app/components/buttonStyles";

const FOCUS = "focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent";
const DESCRIPTION = "F値、シャッタースピード、ISO感度の基本から、カメラメーカーの選び方、構図まで。このサイトの写真の撮影設定を実例に、写真の「なぜ？」をやさしく解説します。";

export const metadata = learnMetadata(ROUTES.LEARN, LEARN_TITLE, DESCRIPTION, "website");

/** 「3-2-1」（バックアップの合言葉）を、線の所で折り返さない */
const BreakSafe = ({ text }: { text: string }) =>
    text.split(/((?:\d-)+\d)/).map((t, i) => (i % 2 ? <span key={i} className="whitespace-nowrap">{t}</span> : t));

/** 章の行（写真・眉・題・説明・難しさと時間）。写真の無い物は枠ごと出さず、字を行の幅いっぱいに置く */
function Rows({ id, eyebrow, title, items, covers }: { id: string; eyebrow: string; title: string; items: LearnArticle[]; covers: ReturnType<typeof coverPhotos> }) {
    return (
        <section aria-labelledby={id} className="mt-10 lg:mt-16">
            <SectionHead id={id} eyebrow={eyebrow} title={title} className="mb-4" />
            <ul className="m-0 p-0 list-none grid border-t border-line lg:grid-cols-2 lg:gap-x-10">
                {items.map((a) => {
                    const cover = covers[a.id];
                    const level = [a.level, a.minutes ? `約${a.minutes}分` : null].filter(Boolean);
                    return (
                        <li key={a.id} className="border-b border-line">
                            {/* スマホは「写真｜眉と題」の下に説明と時間、PC は写真の右に全部（時間は眉の右） */}
                            <TrackedLink contentType="article" href={a.href} prefetch={false} data-testid="learn-card" style={{ touchAction: "manipulation" }}
                                         className={`group grid h-full py-4 lg:py-5 text-sm leading-5 text-text-2 ${cover ? "grid-cols-[112px_minmax(0,1fr)] gap-x-3 lg:grid-cols-[184px_minmax(0,1fr)] lg:gap-x-5" : ""} lg:grid-rows-[auto_1fr] ${FOCUS} focus-visible:ring-inset`}>
                                {cover && (
                                    <span className="relative block aspect-[3/2] self-center overflow-hidden rounded-xl bg-surface-2 lg:row-span-2 lg:self-start">
                                        <Thumb photo={cover} alt={photoAltText(cover, "ja")} sizes="(min-width: 64rem) 184px, 112px" cellAspect={3 / 2} />
                                    </span>
                                )}
                                <span className={`block self-center lg:row-start-1 lg:self-start ${cover ? "lg:col-start-2" : "lg:col-start-1"}`}>
                                    <span className="block eyebrow text-accent">{a.eyebrow}</span>
                                    <span className="mt-1 lg:mt-1.5 block font-serif text-lg font-bold text-white [word-break:auto-phrase] group-hover:underline underline-offset-4"><TitleParts title={a.title} /></span>
                                </span>
                                <span className={`mt-2.5 lg:mt-1.5 block [word-break:auto-phrase] lg:row-start-2 ${cover ? "max-lg:col-span-2 lg:col-start-2" : ""}`}><BreakSafe text={a.description} /></span>
                                {level.length > 0 && (
                                    <span className={`mt-1.5 block text-xs text-text-3 tabular-nums lg:mt-0 lg:row-start-1 lg:justify-self-end ${cover ? "max-lg:col-span-2 lg:col-start-2" : "lg:col-start-1"}`}>
                                        {level.map((x, i) => <span key={x} className={i > 0 ? "ml-3" : undefined}>{x}</span>)}
                                    </span>
                                )}
                            </TrackedLink>
                        </li>
                    );
                })}
            </ul>
        </section>
    );
}

export default async function LearnPage() {
    const [first, ...others] = LEARN_ARTICLES;
    const isChapter = (a: LearnArticle) => a.eyebrow.startsWith("第");
    const chapters = others.filter(isChapter);
    const extras = others.filter((a) => !isChapter(a));
    const photos = await loadAllPhotos();
    const covers = coverPhotos(photos);
    const crumbs = learnCrumbs();
    const lead = covers["camera-basics"];
    const collection = {
        "@context": "https://schema.org",
        "@type": "CollectionPage",
        name: LEARN_TITLE,
        description: DESCRIPTION,
        url: `${siteConfig.url}${ROUTES.LEARN}`,
        inLanguage: "ja-JP",
        isPartOf: { "@type": "WebSite", name: siteConfig.name, url: siteConfig.url },
        mainEntity: {
            "@type": "ItemList",
            numberOfItems: LEARN_ARTICLES.length,
            itemListElement: LEARN_ARTICLES.map((a, i) => ({
                "@type": "ListItem",
                position: i + 1,
                url: `${siteConfig.url}${a.href}`,
                name: a.title,
            })),
        },
        ...(lead ? { image: publicImageUrl(lead.src || lead.thumbSrc) } : {}),
    };

    return (
        <>
            <JsonLd data={breadcrumbData(crumbs)} />
            <JsonLd data={collection} />
            <main className={LEARN_MAIN} data-testid="learn-index">
                <Breadcrumbs crumbs={crumbs} />
                {/* スマホの見た目は 題 → ボタン → 写真 → 説明（order）。HTML の順は 題 → 説明 → ボタン → 写真 */}
                <div className="flex flex-col lg:grid lg:grid-cols-[minmax(0,1fr)_min(640px,54vw)] lg:grid-rows-[auto_1fr] lg:gap-x-14">
                    <LearnHeader
                        index
                        eyebrow="撮影ガイド"
                        title={LEARN_TITLE}
                        lead="専門用語を覚える前に、撮りたい写真を撮れるようになろう。露出、ピント、動き、光と色、レンズ、構図、場面別、現像、機材の手入れまで、順に読めば一通り身につく教科書です。このサイトに載っている写真の撮影設定を、実例として一緒に見ていきます。はじめての人は、第1章から順番にどうぞ。"
                    />
                    <div className="contents lg:mt-6 lg:block lg:border-t lg:border-line lg:pt-6">
                        <div className="mt-6 lg:mt-0">
                            <p aria-hidden="true" className="m-0 eyebrow text-accent">{first.eyebrow}</p>
                            <h2 className="m-0 mt-2 font-serif text-3xl font-bold text-white [word-break:auto-phrase]">
                                <TrackedLink contentType="article" href={first.href} prefetch={false} className={`relative rounded hover:underline underline-offset-4 before:absolute before:inset-x-0 before:-inset-y-1 before:content-[''] ${FOCUS}`}>{first.title}</TrackedLink>
                            </h2>
                        </div>
                        <p className="m-0 mt-3 text-sm leading-5 text-text-2 max-lg:order-3 lg:mt-1.5">{first.description}</p>
                        <TrackedLink contentType="article" href={first.href} prefetch={false}
                                     className={`mt-3.5 flex items-center justify-center bg-primary text-ink transition hover:brightness-110 active:scale-[0.98] max-lg:order-1 lg:mt-4 lg:inline-flex ${BTN_FILL} ${FOCUS}`}>
                            第1章を読む
                        </TrackedLink>
                    </div>
                    {lead && (
                        <TrackedLink contentType="article" href={first.href} prefetch={false} data-testid="learn-card"
                                     className={`relative mt-5 block aspect-[4/3] overflow-hidden bg-surface-2 -mx-4 sm:-mx-6 max-lg:order-2 lg:col-start-2 lg:row-start-1 lg:row-span-2 lg:mx-0 lg:mt-3 lg:self-start lg:rounded-xl ${FOCUS}`}>
                            <Thumb photo={lead} alt={photoAltText(lead, "ja")} sizes="(min-width: 74rem) 640px, (min-width: 64rem) 54vw, 100vw" cellAspect={4 / 3} priority preloadImage />
                        </TrackedLink>
                    )}
                </div>

                <Rows id="learn-chapters" eyebrow="順に読む" title={`第2章から第${chapters.at(-1)!.number}章`} items={chapters} covers={covers} />
                <Rows id="learn-extras" eyebrow="必要なときに" title="付録と特集" items={extras} covers={covers} />

                <p className="m-0 mt-8 text-base text-text-2">
                    学んだら、旅先や日常で撮ってみましょう。次に行く場所は
                    <TrackedLink contentType="spot" href={ROUTES.SPOTS} prefetch={false} className="inline-flex items-center min-h-[44px] -my-3 text-accent underline underline-offset-4 hover:text-accent-strong">観光スポット</TrackedLink>
                    で探せます。
                </p>
            </main>
        </>
    );
}
