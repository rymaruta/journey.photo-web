// app/help/page.tsx（サーバーコンポーネント）
//
// **使い方の目次**（2026-11-12・札 journey.photo-ios#517）。台帳（`lib/data/helpPages.ts`）の全頁へ、3つの組に分けた札で行ける。
// iPhone のアプリの入口は 設定 → ヘルプ → 使い方（ここを開く）。Web は ☰ の「写真とカメラの教科書」の次と、設定の「ヘルプ」。

import React from "react";
import Link from "next/link";
import { ChevronRightIcon } from "@heroicons/react/24/outline";
import PageCrumbs from "@/app/components/PageCrumbs";
import SectionHead from "@/app/components/SectionHead";
import { BTN_LINE } from "@/app/components/buttonStyles";
import { CARD } from "@/app/components/rowStyles";
import { SPOT_H1, SPOT_MAIN } from "@/app/components/spotListShape";
import { ROUTES } from "@/lib/routes";
import { siteConfig } from "@/lib/utils/seo";
import { HELP_GROUPS, HELP_TITLE, HELP_DESCRIPTION, helpPageBySlug } from "@/lib/data/helpPages";
import HelpFigure from "./HelpFigure";
import { JsonLd, breadcrumbData, helpCrumbs, helpMetadata } from "./HelpParts";

export const metadata = helpMetadata(ROUTES.HELP, HELP_TITLE, HELP_DESCRIPTION);

export default function HelpIndexPage() {
    const crumbs = helpCrumbs();
    const groups = HELP_GROUPS.map((g) => ({ ...g, pages: g.slugs.flatMap((slug) => helpPageBySlug(slug) ?? []) }));
    const ordered = groups.flatMap((g) => g.pages);
    const collection = {
        "@context": "https://schema.org",
        "@type": "CollectionPage",
        name: HELP_TITLE,
        description: HELP_DESCRIPTION,
        url: `${siteConfig.url}${ROUTES.HELP}`,
        inLanguage: "ja-JP",
        isPartOf: { "@type": "WebSite", name: siteConfig.name, url: siteConfig.url },
        mainEntity: {
            "@type": "ItemList",
            numberOfItems: ordered.length,
            itemListElement: ordered.map((p, i) => ({
                "@type": "ListItem",
                position: i + 1,
                url: `${siteConfig.url}${ROUTES.HELP_PAGE(p.slug)}`,
                name: p.title,
            })),
        },
    };

    return (
        <>
            <JsonLd data={breadcrumbData(crumbs)} />
            <JsonLd data={collection} />
            <main className={SPOT_MAIN} data-testid="help-index">
                <PageCrumbs crumbs={crumbs} />
                <header className="mt-1 lg:mt-3">
                    <p className="m-0 eyebrow text-accent">使い方</p>
                    <h1 className={`${SPOT_H1} mt-2 lg:mt-3 text-balance`}>{HELP_TITLE}</h1>
                    <p className="m-0 mt-2 lg:mt-3 text-base text-text-2">
                        <span className="inline-block">機能ごとに、絵1枚と3行で説明します。</span>
                        <span className="inline-block">知りたい機能を選んでください。</span>
                    </p>
                </header>
                {groups.map((g, gi) => (
                    <section key={g.id} aria-labelledby={g.id} className={gi === 0 ? "mt-8 lg:mt-10" : "mt-10 lg:mt-16"}>
                        <SectionHead id={g.id} eyebrow={g.eyebrow} title={g.title} className="mb-2 lg:mb-4" />
                        <ul className="m-0 p-0 list-none max-lg:divide-y max-lg:divide-line lg:grid lg:grid-cols-3 lg:gap-5">
                            {g.pages.map((p) => (
                                <li key={p.slug} className="min-w-0">
                                    <Link
                                        href={ROUTES.HELP_PAGE(p.slug)}
                                        prefetch={false}
                                        className="group flex items-center gap-3 py-3 lg:block lg:py-0 rounded-xl focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent"
                                        data-testid="help-card"
                                    >
                                        <span className="block w-[112px] shrink-0 rounded-lg p-1 bg-surface ring-1 ring-inset ring-line group-hover:ring-line-strong lg:w-auto lg:rounded-xl lg:p-3">
                                            <HelpFigure slug={p.slug} label={p.figureLabel} compact idPrefix="card" />
                                        </span>
                                        <span className="block min-w-0 flex-1 wrap-anywhere [word-break:auto-phrase]">
                                            <span className="block text-base lg:mt-3 lg:text-lg font-semibold text-white">{p.cardTitle}</span>
                                            <span className="block mt-0.5 text-sm text-text-2 text-balance">{p.summary}</span>
                                        </span>
                                        <ChevronRightIcon aria-hidden="true" className="h-4 w-4 shrink-0 text-text-3 lg:hidden" />
                                    </Link>
                                </li>
                            ))}
                        </ul>
                    </section>
                ))}
                <div className={`${CARD} mt-10 lg:mt-16 flex flex-col items-start gap-3 p-4 lg:flex-row lg:items-center lg:justify-between lg:gap-6 lg:p-5`} data-testid="help-feedback">
                    <div>
                        <p className="m-0 text-lg font-semibold text-white">ここに無いこと、困ったこと</p>
                        <p className="m-0 mt-1 text-sm text-text-2">
                            <span className="inline-block">書いて送るだけで、運営に届きます。</span>
                            <span className="inline-block">ログインは要りません。</span>
                        </p>
                    </div>
                    <Link href={ROUTES.FEEDBACK()} prefetch={false} className={`${BTN_LINE} inline-flex shrink-0 items-center hover:bg-white/5 transition-colors focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent`}>意見を送る</Link>
                </div>
            </main>
        </>
    );
}
