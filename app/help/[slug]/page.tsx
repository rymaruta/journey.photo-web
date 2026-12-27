// app/help/[slug]/page.tsx（サーバーコンポーネント）
//
// **使い方の1頁**（2026-11-12・札 journey.photo-ios#517）。絵1枚と3行。要る頁だけ畳んだ節（`folds`）。
// 中身は台帳（`lib/data/helpPages.ts`）にあり、ここは並べるだけ。

import React from "react";
import Link from "next/link";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ChevronDownIcon, ChevronRightIcon } from "@heroicons/react/24/outline";
import PageCrumbs from "@/app/components/PageCrumbs";
import SectionHead from "@/app/components/SectionHead";
import { CARD } from "@/app/components/rowStyles";
import { SPOT_H1, SPOT_MAIN } from "@/app/components/spotListShape";
import { ROUTES } from "@/lib/routes";
import { HELP_PAGES, CHECKED_APP_VERSION, helpPageBySlug } from "@/lib/data/helpPages";
import HelpAppStore from "../HelpAppStore";
import HelpFigure from "../HelpFigure";
import { HelpTextLink, JsonLd, breadcrumbData, helpCrumbs, helpMetadata } from "../HelpParts";

// 静的エクスポート: 台帳の slug だけ生成し、それ以外は 404
export const dynamicParams = false;

export function generateStaticParams() {
    return HELP_PAGES.map((p) => ({ slug: p.slug }));
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
    const { slug } = await params;
    const page = helpPageBySlug(slug);
    if (!page) return { robots: { index: false, follow: true } };
    return helpMetadata(ROUTES.HELP_PAGE(page.slug), page.title, page.description);
}

export default async function HelpPage({ params }: { params: Promise<{ slug: string }> }) {
    const { slug } = await params;
    const page = helpPageBySlug(slug);
    if (!page) notFound();
    const crumbs = helpCrumbs({ name: page.title, href: ROUTES.HELP_PAGE(page.slug) });
    const others = HELP_PAGES.filter((p) => p.slug !== page.slug);

    return (
        <>
            <JsonLd data={breadcrumbData(crumbs)} />
            <main className={SPOT_MAIN} data-testid="help-page">
                <PageCrumbs crumbs={crumbs} current="none" />
                {/* PC は左に題と案内、右に絵（手順の3つまで最初の画面に入る）。スマホは題 → 案内 → 絵 → 手順 */}
                <div className="mt-1 lg:mt-3 lg:grid lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] xl:grid-cols-[minmax(0,1fr)_560px] lg:items-start lg:gap-12 xl:gap-16">
                    <header>
                        {/* 眉は「使い方」と使える所。中黒で区切らず、余白で分ける（2026-11-12 owner の好み） */}
                        <p className="m-0 flex flex-wrap gap-x-3 eyebrow normal-case text-accent">
                            <span>使い方</span>
                            <span data-testid="help-scope">{page.scope}</span>
                        </p>
                        <h1 className={`${SPOT_H1} mt-2 lg:mt-3 text-balance`}>{page.title}</h1>
                        {page.appOnly && (
                            <>
                                <p className="m-0 mt-2 lg:mt-3 lg:max-w-[440px] text-base text-text-2 text-pretty lg:text-balance [word-break:auto-phrase]" data-testid="help-app-only">{page.appOnly.note}</p>
                                <HelpAppStore have={page.appOnly.have} />
                            </>
                        )}
                    </header>
                    <figure className="m-0 mt-6 lg:mt-0 rounded-xl bg-surface ring-1 ring-inset ring-line p-3 lg:p-4">
                        <HelpFigure slug={page.slug} label={page.figureLabel} />
                    </figure>
                </div>

                <ol className="m-0 mt-2 p-0 list-none lg:mt-10 lg:grid lg:grid-cols-3 lg:gap-10" data-testid="help-lines">
                    {page.lines.map((line, i) => (
                        <li key={i} className={`grid grid-cols-[28px_minmax(0,1fr)] py-4 border-line ${i > 0 ? "border-t" : "lg:border-t"} lg:block lg:pb-0`}>
                            <span aria-hidden="true" className="tabular-nums text-lg font-semibold text-accent">{i + 1}</span>
                            <span className="block lg:mt-1 text-base leading-[26px] text-[#e6e6e6] text-pretty wrap-anywhere [word-break:auto-phrase]">{line}</span>
                        </li>
                    ))}
                </ol>

                <div className={`mt-6 lg:mt-16 lg:grid lg:items-start ${page.folds ? "lg:grid-cols-[minmax(0,1fr)_minmax(0,320px)] xl:grid-cols-[minmax(0,1fr)_400px] lg:gap-12 xl:gap-16" : "lg:max-w-[656px]"}`}>
                    <div>
                        {page.folds && (
                            <section aria-labelledby="help-more">
                                <SectionHead id="help-more" eyebrow="くわしく" title="知っておくこと" className="mb-4" />
                                <div className={`${CARD} overflow-hidden`} data-testid="help-folds">
                                    {page.folds.map((fold, i) => (
                                        <details key={fold.title} className={`group ${i > 0 ? "border-t border-line" : ""}`}>
                                            <summary className="flex items-center justify-between gap-3 min-h-[56px] px-4 lg:px-5 cursor-pointer list-none text-base font-semibold text-white [&::-webkit-details-marker]:hidden focus:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent">
                                                <span>{fold.title}</span>
                                                <ChevronDownIcon aria-hidden="true" className="h-4 w-4 shrink-0 text-text-3 transition-transform group-open:rotate-180" />
                                            </summary>
                                            <ul className="m-0 pr-4 pl-[calc(16px+1em)] lg:pr-5 lg:pl-[calc(20px+1em)] pb-5 flex flex-col gap-2.5 list-dash text-base text-text-2">
                                                {fold.items.map((item) => <li key={item} className="text-pretty wrap-anywhere [word-break:auto-phrase]">{item}</li>)}
                                            </ul>
                                            {fold.links && (
                                                <p className="m-0 px-4 lg:px-5 pb-3 -mt-2">
                                                    {fold.links.map((l) => <HelpTextLink key={l.href} href={l.href}>{l.label}</HelpTextLink>)}
                                                </p>
                                            )}
                                        </details>
                                    ))}
                                </div>
                            </section>
                        )}
                        <p className={`m-0 text-xs text-text-3 ${page.folds ? "mt-4" : ""}`} data-testid="help-version">
                            このページは iPhone のアプリ {CHECKED_APP_VERSION} の時点の内容です。
                        </p>
                    </div>

                    <nav aria-labelledby="help-others" className={`mt-10 ${page.folds ? "lg:mt-0" : ""}`} data-testid="help-others">
                        <SectionHead id="help-others" eyebrow="つづけて読む" title="ほかの使い方" className="mb-2" />
                        <ul className="m-0 p-0 list-none divide-y divide-line">
                            {others.map((p) => (
                                <li key={p.slug}>
                                    <Link href={ROUTES.HELP_PAGE(p.slug)} prefetch={false} className="flex items-center justify-between gap-3 min-h-[48px] rounded text-base text-white wrap-anywhere hover:text-accent transition-colors focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent">
                                        {p.title}
                                        <ChevronRightIcon aria-hidden="true" className="h-4 w-4 shrink-0 text-text-3" />
                                    </Link>
                                </li>
                            ))}
                        </ul>
                        <p className="m-0 mt-4"><HelpTextLink href={ROUTES.HELP}>使い方の目次</HelpTextLink></p>
                    </nav>
                </div>
            </main>
        </>
    );
}
