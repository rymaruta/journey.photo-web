// app/learn/camera-basics/page.tsx（サーバーコンポーネント）
//
// **カメラの使い方 完全入門**（2026-11-04 に作り直し）。中身は `lib/data/learn/cameraBasics.ts`。
// 各レッスンは「要点 → 本文 → 目安の表 → このサイトの実例 → よくある失敗」。
// 実例の写真はビルド時に `photos.json` の EXIF から選ぶ（`pickExamples`）。合う写真が無い塊は出さない。

import React from "react";
import InlineText from "../_parts/InlineText";
import { loadAllPhotos } from "@/lib/server/photos";
import { ROUTES } from "@/lib/routes";
import { publicImageUrl } from "@/lib/utils/seo";
import { learnArticle } from "@/lib/data/learn/articles";
import {
    BASICS_FAQ, BASICS_LEAD, FIELD_GUIDES, LAB_AFTER_LESSON, LESSONS, exampleRule,
} from "@/lib/data/learn/cameraBasics";
import { coverPhotos } from "@/lib/learn/covers";
import { pickExamples } from "@/lib/learn/examples";
import { articleStructuredData, learnMetadata } from "@/lib/learn/seo";
import ExposureLab from "./ExposureLab";
import { BASICS_DIAGRAMS, BASICS_DRILLS, BASICS_QUIZ, BASICS_SUMMARY } from "@/lib/data/learn/basicsExtras";
import { Diagram } from "../_parts/Diagrams";
import QuizBlock from "../_parts/QuizBlock";
import {
    Breadcrumbs, ExampleGrid, FaqSection, JsonLd, LEARN_MAIN, LearnArticle, LearnSection, LearnSummary, LearnTable, NextRead, Para, Pitfalls,
    breadcrumbData, learnCrumbs,
} from "../_parts/LearnParts";

const ARTICLE = learnArticle("camera-basics");
const TITLE = "カメラの使い方 完全入門｜F値、シャッター速度、ISOをやさしく解説";

export const metadata = learnMetadata(ARTICLE.href, TITLE, ARTICLE.description, "article");

export default async function CameraBasicsPage() {
    const photos = await loadAllPhotos();
    const crumbs = learnCrumbs({ name: ARTICLE.title, href: ARTICLE.href });
    // レッスンごとの実例（条件 id → 写真）。同じ写真が別の塊にも出るのは構わない（条件が違う）
    const examples = new Map(
        LESSONS.flatMap((l) => l.examples ?? []).map((id) => [id, pickExamples(photos, exampleRule(id))] as const),
    );
    const shown = [...examples.values()].flat();
    const images = [...new Set(shown.map((p) => publicImageUrl(p.src || p.thumbSrc)))].slice(0, 6);

    return (
        <>
            <JsonLd data={breadcrumbData(crumbs)} />
            <JsonLd data={articleStructuredData({
                path: ARTICLE.href,
                headline: ARTICLE.title,
                description: ARTICLE.description,
                published: ARTICLE.published!,
                modified: ARTICLE.modified!,
                images,
            })} />
            <main className={LEARN_MAIN} data-testid="learn-basics">
                <Breadcrumbs crumbs={crumbs} />
                <LearnArticle
                    eyebrow={ARTICLE.eyebrow} title={ARTICLE.title} lead={BASICS_LEAD} cover={coverPhotos(photos)[ARTICLE.id]}
                    tocTitle="この記事でわかること" toc={LESSONS}
                >
                    {LESSONS.map((l, i) => (
                        <React.Fragment key={l.id}>
                            <LearnSection id={l.id} eyebrow={`レッスン ${i + 1}`} title={l.title} point={l.point} testId="learn-lesson">
                                {l.body.map((para) => <Para key={para} text={para} />)}
                                {l.table && <LearnTable {...l.table} />}
                                {(l.examples ?? []).map((id) => (
                                    <ExampleGrid key={id} id={`${l.id}-${id}`} heading={exampleRule(id).heading} photos={examples.get(id) ?? []} />
                                ))}
                                {(BASICS_DIAGRAMS[l.id] ?? []).map((d) => <Diagram key={d.id} id={d.id} caption={d.caption} />)}
                                {l.pitfalls && l.pitfalls.length > 0 && <Pitfalls items={l.pitfalls} />}
                            </LearnSection>
                            {l.id === LAB_AFTER_LESSON && <ExposureLab />}
                        </React.Fragment>
                    ))}
                </LearnArticle>

                <div className="mt-10 grid gap-10 lg:mt-16 lg:grid-cols-2 lg:gap-x-12 lg:gap-y-14">
                    {FIELD_GUIDES.map((g) => (
                        <section key={g.id} aria-labelledby={`guide-${g.id}`}>
                            <p aria-hidden="true" className="m-0 eyebrow eyebrow-line text-accent">撮影の手引き</p>
                            <h2 id={`guide-${g.id}`} className="m-0 mt-2 font-serif text-2xl font-bold text-white [word-break:auto-phrase]">{g.title}</h2>
                            <ul className="m-0 mt-4 list-dash flex flex-col gap-2.5 text-base text-text-2 [word-break:auto-phrase]">
                                {g.items.map((item) => <li key={item}><InlineText text={item} /></li>)}
                            </ul>
                        </section>
                    ))}
                </div>

                <LearnSummary items={BASICS_SUMMARY} drills={BASICS_DRILLS} quizCount={BASICS_QUIZ.length}>
                    <QuizBlock items={BASICS_QUIZ} />
                </LearnSummary>
                <FaqSection id="basics-faq" title="よくある質問" items={BASICS_FAQ} />
                <NextRead id={ARTICLE.id} links={[
                    { href: "/learn/focus-and-blur", label: "第2章 ピントとぼけ｜狙った所だけをくっきり写す" },
                    { href: ROUTES.LEARN_CAMERA_BRANDS, label: "カメラメーカーの特徴を比較する" },
                    { href: ROUTES.COMPOSITION, label: "構図ガイドで、ガイド線を自分の写真に重ねる" },
                ]} />
            </main>
        </>
    );
}
