// app/learn/camera-brands/page.tsx（サーバーコンポーネント）
//
// **カメラメーカーの特徴を比較**（2026-11-04 に作り直し）。中身は `lib/data/learn/cameraBrands.ts`。
// 早見表 → 用途から選ぶ → メーカーごと（このサイトでそのメーカーで撮った写真へのリンク）→ 買う前の確認 → FAQ。
// 機種の写真への道は、既存の機材の集約頁（`/camera/<機種>`・`collectEntries(…, "camera")`）を使う。

import React from "react";
import Link from "next/link";
import { loadAllPhotos } from "@/lib/server/photos";
import { ROUTES } from "@/lib/routes";
import { collectEntries, collectionPath, type CollectionEntry } from "@/lib/utils/collections";
import { learnArticle } from "@/lib/data/learn/articles";
import {
    BRANDS, BRANDS_FAQ, BRANDS_LEAD, BUYING_CHECKLIST, SMARTPHONE_NOTE, USE_CASES, brandOfCamera,
} from "@/lib/data/learn/cameraBrands";
import { exampleRule } from "@/lib/data/learn/cameraBasics";
import { pickExamples } from "@/lib/learn/examples";
import { articleStructuredData, learnMetadata } from "@/lib/learn/seo";
import {
    Breadcrumbs, ExampleGrid, ExternalLink, FaqSection, JsonLd, LEARN_MAIN, LearnHeader, LearnTable, NextRead, Para, breadcrumbData, learnCrumbs,
} from "../_parts/LearnParts";
import { CameraIcon, ChevronRightIcon } from "@heroicons/react/24/outline";
import SectionHead from "@/app/components/SectionHead";
import { CHIP_HIT, CHIP_OFF, CHIP_ROW, CHIP_SIZE } from "@/app/components/chipStyles";

/** 節の間と、見出しと表の間 */
const SECTION = "mt-10 lg:mt-16";
const HEAD = "-mb-2";

const ARTICLE = learnArticle("camera-brands");
const TITLE = "カメラメーカーの特徴を比較｜初めての1台の選び方";

export const metadata = learnMetadata(ARTICLE.href, TITLE, ARTICLE.description, "article");

/** そのメーカーの機種のうち、このサイトに写真がある機種（多い順） */
function camerasByBrand(entries: CollectionEntry[]): Map<string, CollectionEntry[]> {
    const out = new Map<string, CollectionEntry[]>();
    for (const e of entries) {
        const b = brandOfCamera(e.label);
        if (!b) continue;
        out.set(b.id, [...(out.get(b.id) ?? []), e]);
    }
    return out;
}

export default async function CameraBrandsPage() {
    const photos = await loadAllPhotos();
    const crumbs = learnCrumbs({ name: ARTICLE.title, href: ARTICLE.href });
    const byBrand = camerasByBrand(collectEntries(photos, "camera"));
    const phonePhotos = pickExamples(photos, exampleRule("smartphone"));

    return (
        <>
            <JsonLd data={breadcrumbData(crumbs)} />
            <JsonLd data={articleStructuredData({
                path: ARTICLE.href,
                headline: ARTICLE.title,
                description: ARTICLE.description,
                published: ARTICLE.published!,
                modified: ARTICLE.modified!,
                images: [],
            })} />
            <main className={LEARN_MAIN} data-testid="learn-brands">
                <Breadcrumbs crumbs={crumbs} />
                <LearnHeader eyebrow={ARTICLE.eyebrow} title={ARTICLE.title} lead={BRANDS_LEAD} />

                <section aria-labelledby="brands-table" className={SECTION}>
                    <SectionHead id="brands-table" eyebrow="くらべる" title="早見表" className={HEAD} />
                    <LearnTable
                        caption="主なマウントとセンサーの大きさ（機種ごとの仕様は公式サイトで確かめてください）"
                        head={["メーカー", "主なマウント", "センサーの大きさ", "向く人"]}
                        rows={BRANDS.map((b) => [b.name, b.mounts, b.sensors, b.forWhom])}
                        widths={["180px", "320px", "280px"]}
                    />
                </section>

                <section aria-labelledby="brands-usecase" className={SECTION}>
                    <SectionHead id="brands-usecase" eyebrow="撮りたいもの" title="用途から選ぶ" className={HEAD} />
                    <LearnTable caption="撮りたいものから、見るべきところ" head={["撮りたいもの", "見るところ"]} rows={USE_CASES.map((u) => [u.need, u.look])} widths={["min(31vw, 280px)"]} />
                </section>

                <div className={SECTION}>
                    <p aria-hidden="true" className="m-0 mb-4 eyebrow eyebrow-line text-accent">メーカーごと</p>
                    <nav aria-label="メーカーへ移動" className={CHIP_ROW}>
                        {BRANDS.map((b) => (
                            <Link key={b.id} href={`#${b.id}`} prefetch={false} className={`${CHIP_HIT} inline-flex items-center rounded-full ${CHIP_OFF}`} style={{ ...CHIP_SIZE, touchAction: "manipulation" }}>{b.name}</Link>
                        ))}
                    </nav>

                    <div className="mt-2 grid lg:mt-6 lg:grid-cols-3 lg:gap-5">
                        {BRANDS.map((b) => {
                            const cams = byBrand.get(b.id) ?? [];
                            return (
                                <section
                                    key={b.id}
                                    id={b.id}
                                    aria-labelledby={`${b.id}-name`}
                                    className="flex scroll-mt-20 flex-col border-b border-line py-6 lg:rounded-2xl lg:border-0 lg:bg-surface lg:p-6 lg:pb-3 lg:ring-1 lg:ring-inset lg:ring-line"
                                    data-testid="learn-brand"
                                >
                                    <p aria-hidden="true" className="m-0 eyebrow normal-case text-accent">{b.series}</p>
                                    <h2 id={`${b.id}-name`} className="m-0 mt-1.5 font-serif text-2xl font-bold text-white">{b.name}</h2>
                                    <p className="m-0 mt-3 text-base font-semibold leading-6 text-white [word-break:auto-phrase]">{b.character}</p>
                                    <p className="m-0 mt-2 text-base leading-6 text-text-2">{b.detail}</p>
                                    <dl className="m-0 mt-4 text-sm leading-5 [word-break:auto-phrase]">
                                        <dt className="text-xs font-semibold text-text-3">こんな人に</dt>
                                        <dd className="m-0 mt-1 text-white">{b.forWhom}</dd>
                                        <dt className="mt-3 text-xs font-semibold text-text-3">気をつけたい点</dt>
                                        <dd className="m-0 mt-1 text-text-2">{b.caution}</dd>
                                    </dl>
                                    {cams.length > 0 && (
                                        <div className="mt-4" data-testid="learn-brand-cameras">
                                            <p className="m-0 text-xs font-semibold text-text-3">このサイトで、このメーカーで撮った写真</p>
                                            <ul className="m-0 p-0 list-none">
                                                {cams.map((c) => (
                                                    <li key={c.slug} className="border-line [li+&]:border-t">
                                                        <Link href={collectionPath("camera", c.slug)} prefetch={false} className="flex min-h-[44px] items-center gap-3 rounded text-base text-white hover:underline underline-offset-4 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent">
                                                            <CameraIcon aria-hidden="true" className="h-[18px] w-[18px] shrink-0 text-accent" />
                                                            <span className="min-w-0 flex-1">{c.label}</span>
                                                            <span className="text-sm tabular-nums text-text-2">{c.count}枚</span>
                                                            <ChevronRightIcon aria-hidden="true" className="h-4 w-4 shrink-0 text-text-3" />
                                                        </Link>
                                                    </li>
                                                ))}
                                            </ul>
                                        </div>
                                    )}
                                    <div className="mt-auto pt-3">
                                        <ExternalLink href={b.official}>{b.name} の公式サイト</ExternalLink>
                                    </div>
                                </section>
                            );
                        })}
                    </div>
                    <p className="m-0 mt-4 text-xs text-text-3">
                        このページは各メーカーの一般的な傾向をまとめたものです。仕様、互換性、価格、発売状況は、各メーカーの公式情報で確かめてください。
                    </p>
                </div>

                <div className="lg:grid lg:grid-cols-2 lg:items-start lg:gap-x-16">
                    <section aria-labelledby="brands-phone" className={SECTION}>
                        <SectionHead id="brands-phone" eyebrow="手元の1台から" title="スマートフォンから始める" className="mb-0" />
                        {SMARTPHONE_NOTE.map((p) => <Para key={p} text={p} />)}
                        <ExampleGrid id="brands-phone-examples" heading={exampleRule("smartphone").heading} photos={phonePhotos} half />
                    </section>

                    <section aria-labelledby="brands-buying" className={SECTION}>
                        <SectionHead id="brands-buying" eyebrow="買う前に" title="買う前に確かめたい5つのこと" className="mb-4" />
                        <ol className="m-0 p-0 list-none border-t border-line text-base">
                            {BUYING_CHECKLIST.map((item, i) => (
                                <li key={item.title} className="flex gap-4 border-b border-line py-4">
                                    <span aria-hidden="true" className="w-5 shrink-0 font-semibold tabular-nums text-accent">{String(i + 1).padStart(2, "0")}</span>
                                    <div>
                                        <h3 className="m-0 text-base font-semibold text-white">{item.title}</h3>
                                        <p className="m-0 mt-1 leading-6 text-text-2">{item.body}</p>
                                    </div>
                                </li>
                            ))}
                        </ol>
                    </section>
                </div>

                <FaqSection id="brands-faq" title="カメラ選びのよくある質問" items={BRANDS_FAQ} />
                <NextRead id={ARTICLE.id} links={[{ href: ROUTES.LEARN_CAMERA_BASICS, label: "カメラの使い方 完全入門（F値、シャッター、ISO）" }]} />
            </main>
        </>
    );
}
