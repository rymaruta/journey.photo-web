// app/learn/_parts/LearnParts.tsx（サーバーコンポーネント）
//
// **写真とカメラの教科書（/learn）の頁で共通の部品**（2026-11-04。2026-12-26 の板 Learn で組み直し）。
//
// 外枠は観光スポットの頁と同じ幅（1184）。章と入門は `LearnArticle`＝本文 720 と、右に付いて動く目次 320。
// 黒地・h1 は明朝・眉は真鍮・副文は text-2・本文 15/26・押せるもの 44。真鍮は黒地の上だけ
// （写真の上には置かない）。
//
// 実例の写真（`ExampleGrid`）は**ビルド時に選んだ本物の写真**。合う写真が無ければ何も描かない
// （空の枠・「まだありません」を出さない——呼ぶ側で塊ごと消える）。

import React from "react";
import Link from "next/link";
import { ArrowTopRightOnSquareIcon, ChevronDownIcon, ChevronLeftIcon, ChevronRightIcon } from "@heroicons/react/24/outline";
import TrackedLink from "../../components/TrackedLink";
import SectionHead from "@/app/components/SectionHead";
import Thumb from "@/app/components/Thumb";
import { SPOT_MAIN } from "@/app/components/spotListShape";
import type { Photo } from "@/lib/data/photos";
import { ROUTES } from "@/lib/routes";
import { siteConfig, generateBreadcrumbStructuredData } from "@/lib/utils/seo";
import { photoAltText } from "@/lib/utils/photoAlt";
import { photoTitleFor } from "@/lib/utils/photoTitle";
import { exifSettingsCells } from "@/lib/utils/exifDisplay";
import { cameraOf } from "@/lib/learn/examples";
import { LEARN_ARTICLES, LEARN_TITLE, type LearnArticle } from "@/lib/data/learn/articles";
import InlineText from "./InlineText";
import TocSpy from "./TocSpy";

/** 頁の外枠。行の頭に「ー」や小さい字を置かない（`line-break: strict`） */
export const LEARN_MAIN = `${SPOT_MAIN} [line-break:strict]`;
/** 本文の字 */
export const PROSE = "text-base leading-[26px] text-[#e6e6e6]";
/** 節の題（明朝 26/32・スマホ 22/28） */
export const H2 = "m-0 mt-2 font-serif text-2xl lg:text-3xl font-bold text-white [word-break:auto-phrase]";
/** 節の中の小さい題（明朝 17） */
const H3 = "m-0 mt-8 lg:mt-12 font-serif text-lg font-bold text-white";
const FOCUS = "focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent";

/** JSON-LD を `<script>` に埋める形（`</script>` で閉じられないように。`SpotTopicPage` と同じ） */
export const jsonLd = (data: unknown) => JSON.stringify(data).replace(/</g, "\\u003c").replace(/>/g, "\\u003e");

export function JsonLd({ data }: { data: unknown }) {
    return <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLd(data) }} />;
}

export type Crumb = { name: string; href: string };

/** 教科書のパンくず（ホーム / 写真とカメラの教科書 / …）。画面と構造化データで同じ段 */
export function learnCrumbs(current?: Crumb): Crumb[] {
    const base: Crumb[] = [{ name: "ホーム", href: ROUTES.HOME }, { name: LEARN_TITLE, href: ROUTES.LEARN }];
    return current ? [...base, current] : base;
}

export function breadcrumbData(crumbs: Crumb[]) {
    return generateBreadcrumbStructuredData(crumbs.map((c) => ({ name: c.name, url: `${siteConfig.url}${c.href === "/" ? "" : c.href}` })));
}

/**
 * 画面のパンくず。最後の段（今いる頁）はリンクにせず `aria-current`。
 * 章ではスマホに出さない（すぐ下の h1 と同じ長い題が2回並ぶため）。読み上げと構造化データには残す
 */
export function Breadcrumbs({ crumbs }: { crumbs: Crumb[] }) {
    return (
        <nav aria-label="パンくずリスト" className="-ml-1 text-sm text-text-2">
            <ol className="m-0 p-0 list-none flex flex-wrap items-center gap-x-1">
                {crumbs.map((c, i) => {
                    const last = i === crumbs.length - 1;
                    const hidden = last && crumbs.length > 2;
                    return (
                        <li key={c.href} className={`inline-flex items-center gap-1 ${hidden ? "max-lg:sr-only" : ""}`}>
                            {i > 0 && <ChevronRightIcon aria-hidden="true" className="h-3.5 w-3.5 shrink-0 text-text-3" />}
                            {last ? (
                                <span aria-current="page" className="px-1">{c.name}</span>
                            ) : (
                                <Link href={c.href} prefetch={false} className={`inline-flex items-center min-h-[44px] min-w-[44px] px-1 rounded hover:text-white transition-colors ${FOCUS}`}>
                                    {c.name}
                                </Link>
                            )}
                        </li>
                    );
                })}
            </ol>
        </nav>
    );
}

/** 題の「｜」の後ろを、折れてよい切れ目にする（字は変えない） */
export function TitleParts({ title }: { title: string }) {
    const [a, b] = title.split("｜", 2);
    return b ? <><span className="inline-block">{a}｜</span><span className="inline-block">{b}</span></> : <>{title}</>;
}

/** 頁の頭（眉・明朝の h1・導入文）。`index` は一覧の頁（題が短いので、スマホでも大きい） */
export function LearnHeader({ eyebrow, title, lead, index = false }: { eyebrow: string; title: string; lead: string; index?: boolean }) {
    const [a, b] = title.split("｜", 2);
    return (
        <header className="lg:mt-3">
            <p className="m-0 mt-1 lg:mt-0 eyebrow text-accent">{eyebrow}</p>
            <h1 className={`m-0 mt-2 lg:mt-3 font-serif font-bold text-white wrap-anywhere [word-break:auto-phrase] ${index ? "text-4xl" : "text-3xl"} lg:text-[40px] lg:leading-[48px]`}>
                {a}{b && <>｜<br />{b}</>}
            </h1>
            <p className={`m-0 mt-2 lg:mt-4 max-w-[45rem] text-base text-text-2 ${index ? "lg:leading-6" : "lg:leading-[26px]"}`}>{lead}</p>
        </header>
    );
}

/** 撮影設定の2行（1行目 焦点距離と F値、2行目 秒と ISO）。値の途中では折り返さない */
function settingsLines(photo: Photo): string[][] {
    const cells = new Map(exifSettingsCells(photo.exif).map((c) => [c.label, c.value]));
    const iso = cells.get("ISO");
    return [
        [cells.get("焦点距離"), cells.get("絞り")],
        [cells.get("シャッター")?.replace(/ s$/, "秒"), iso && `ISO ${iso}`],
    ].map((l) => l.filter((x): x is string => !!x)).filter((l) => l.length > 0);
}

/** 章の写真（最初の画面の1枚。切り抜かず、名前と撮影設定は写真の下）。最初に読み込む */
function CoverPhoto({ photo }: { photo: Photo }) {
    const ratio = photo.width && photo.height ? photo.width / photo.height : 3 / 2;
    return (
        <figure className="m-0 mt-5 lg:mt-6" data-testid="learn-cover">
            <span className="relative block overflow-hidden bg-surface-2 -mx-4 sm:-mx-6 lg:mx-0 lg:rounded-xl" style={{ aspectRatio: ratio }}>
                <Thumb photo={photo} alt={photoAltText(photo, "ja")} sizes="(min-width: 74rem) 720px, (min-width: 64rem) calc(100vw - 464px), 100vw" cellAspect={ratio} priority preloadImage />
            </span>
            <figcaption className="mt-2 flex flex-wrap gap-x-3 text-sm text-text-2">
                <TrackedLink contentType="photo" href={ROUTES.PHOTO(photo.id)} prefetch={false}
                             className={`relative rounded font-semibold text-white hover:underline underline-offset-4 before:absolute before:inset-x-0 before:-inset-y-[13px] before:min-w-[44px] before:content-[''] ${FOCUS}`}>
                    {photoTitleFor(photo, "ja").text}
                </TrackedLink>
                <span className="flex flex-wrap gap-x-3 tabular-nums">{settingsLines(photo).flat().map((x) => <span key={x}>{x}</span>)}</span>
            </figcaption>
        </figure>
    );
}

/** まとめの節の id（目次の最後の行の行き先） */
export const SUMMARY_ID = "chapter-summary";
const TOC_ID = "learn-toc";

/**
 * **章と入門の頁の本体**。スマホは 頭 → 写真 → 目次 → 節、PC は右の列の目次が最後の節まで付いて動く。
 * 目次は1つだけ（見た目の置き場所だけを変える）
 */
export function LearnArticle({ eyebrow, title, lead, cover, tocTitle, toc, children }: {
    eyebrow: string; title: string; lead: string; cover?: Photo;
    tocTitle: string; toc: { id: string; title: string }[]; children: React.ReactNode;
}) {
    const items = [...toc, { id: SUMMARY_ID, title: "まとめ、練習、クイズ" }];
    return (
        <div className="lg:grid lg:grid-cols-[minmax(0,720px)_320px] lg:gap-x-20">
            <div>
                <LearnHeader eyebrow={eyebrow} title={title} lead={lead} />
                {cover && <CoverPhoto photo={cover} />}
            </div>
            <div className="mt-8 lg:mt-3 lg:col-start-2 lg:row-start-1 lg:row-span-2">
                <nav id={TOC_ID} aria-labelledby="learn-toc-title" className="lg:sticky lg:top-[calc(var(--header-h)+24px)] lg:max-h-[calc(100vh-var(--header-h)-48px)] lg:overflow-y-auto">
                    <h2 id="learn-toc-title" className="m-0 text-base font-semibold text-white">{tocTitle}</h2>
                    <ol className="m-0 mt-2 p-0 list-none border-t border-line text-sm text-[#e6e6e6]">
                        {items.map((s, i) => (
                            <li key={s.id} className="border-b border-line">
                                <Link href={`#${s.id}`} prefetch={false} className={`group flex items-center gap-3 min-h-12 lg:min-h-11 py-1.5 hover:text-white aria-[current]:font-semibold aria-[current]:text-accent focus:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent`}>
                                    <span className="w-[18px] shrink-0 text-xs tabular-nums text-text-3 group-aria-[current]:text-accent">{i < toc.length && String(i + 1).padStart(2, "0")}</span>
                                    <span className="min-w-0 flex-1 [word-break:auto-phrase]">{s.title}</span>
                                </Link>
                            </li>
                        ))}
                    </ol>
                </nav>
                <TocSpy navId={TOC_ID} />
            </div>
            <article className="max-lg:pt-2 lg:col-start-1">{children}</article>
        </div>
    );
}

/** 節（眉・題・要点・中身）。`id` は目次の行き先 */
export function LearnSection({ id, eyebrow, title, point, testId, children }: {
    id: string; eyebrow: string; title: string; point: string; testId: string; children: React.ReactNode;
}) {
    return (
        <section id={id} aria-labelledby={`${id}-title`} className="mt-10 lg:mt-16 scroll-mt-24" data-testid={testId}>
            <p aria-hidden="true" className="m-0 eyebrow eyebrow-line text-accent">{eyebrow}</p>
            <h2 id={`${id}-title`} className={H2}>{title}</h2>
            <p className="m-0 mt-4 rounded-xl bg-accent-soft px-4 py-3.5 text-base leading-6 text-white" data-testid="learn-point">
                <span className="mr-3 font-semibold text-accent">要点</span>{point}
            </p>
            {children}
        </section>
    );
}

export const Para = ({ text }: { text: string }) => <p className={`m-0 mt-4 ${PROSE}`}><InlineText text={text} /></p>;

/** よくある失敗。`ruled` は上に線（PC。スマホは前の塊の線がある） */
export function Pitfalls({ items, ruled = true }: { items: readonly string[]; ruled?: boolean }) {
    return (
        <div className={`mt-6 ${ruled ? "lg:border-t lg:border-line-strong lg:pt-4" : "lg:pt-4 lg:mt-0"}`}>
            <h3 className="m-0 text-base font-semibold text-white">よくある失敗</h3>
            <ul className="m-0 mt-2 list-dash flex flex-col gap-2 text-base leading-6 text-text-2 [word-break:auto-phrase]">
                {items.map((p) => <li key={p}>{p}</li>)}
            </ul>
        </div>
    );
}

/** 実例の1枚（写真・題・撮影設定の2行・機種）。押すと写真の頁へ */
function PhotoExampleCard({ photo, sizes }: { photo: Photo; sizes: string }) {
    const settings = settingsLines(photo);
    const camera = cameraOf(photo);
    return (
        <TrackedLink
            contentType="photo"
            href={ROUTES.PHOTO(photo.id)}
            prefetch={false}
            className={`group block rounded-xl text-xs ${FOCUS}`}
            style={{ touchAction: "manipulation" }}
            data-testid="learn-example"
        >
            <span className="relative block aspect-[3/2] overflow-hidden rounded-xl bg-surface-2">
                <Thumb photo={photo} alt={photoAltText(photo, "ja")} sizes={sizes} cellAspect={3 / 2} />
            </span>
            <span className="mt-2 block font-serif text-base font-bold text-white wrap-anywhere [word-break:auto-phrase] group-hover:underline underline-offset-4">{photoTitleFor(photo, "ja").text}</span>
            {settings.length > 0 && (
                <span className="mt-1 block min-h-8 tabular-nums text-text-2" data-testid="learn-example-settings">
                    {settings.map((l) => (
                        <span key={l[0]} className="block whitespace-nowrap">{l.map((x, i) => <span key={x} className={i > 0 ? "ml-3" : undefined}>{x}</span>)}</span>
                    ))}
                </span>
            )}
            {camera && <span className="mt-0.5 block truncate text-text-3">{camera}</span>}
        </TrackedLink>
    );
}

/** 実例の塊（見出し＋最大4枚）。**写真が無ければ何も描かない**。`half` は頁の半分の列に置くとき（PC も2列） */
export function ExampleGrid({ id, heading, photos, half = false }: { id: string; heading: string; photos: Photo[]; half?: boolean }) {
    if (photos.length === 0) return null;
    return (
        <section aria-labelledby={id} className="mt-8" data-testid="learn-example-group">
            <h3 id={id} className="m-0 text-base font-semibold text-white [word-break:auto-phrase]">このサイトの実例：{heading}</h3>
            <ul className={`m-0 mt-3 p-0 list-none grid grid-cols-2 gap-x-3 sm:gap-x-4 gap-y-5 sm:grid-cols-4 ${half ? "lg:grid-cols-2" : ""}`}>
                {photos.map((p) => <li key={p.id} className="min-w-0"><PhotoExampleCard photo={p} sizes={`(min-width: 64rem) ${half ? 256 : 168}px, (min-width: 40rem) 23vw, 46vw`} /></li>)}
            </ul>
        </section>
    );
}

/** 項目名がこれより長い表は、スマホで項目名を値の上に積む（横に並べると値の幅が足りない） */
const LONG_HEAD = 9;

/**
 * 目安の表。**HTML は表のまま**、3列以上はスマホで1行を「見出し、項目名と値」に積む（横に動かさない）。
 * 積んだときの項目名は `data-label` から CSS で出す（文を2回書かない）。`display` を変えても表と分かるように
 * `role` を書く（Safari は `display` を変えた表を表として読まない）
 */
export function LearnTable({ caption, head, rows, widths }: { caption: string; head: string[]; rows: string[][]; widths?: string[] }) {
    const stack = head.length > 2;
    const long = Math.max(...head.slice(1).map((h) => h.length)) > LONG_HEAD;
    const labelW = Math.max(4, ...head.slice(1).map((h) => h.length)) * 13 + 4;
    return (
        <table role="table" className={`mt-6 w-full border-collapse text-left text-sm ${stack ? "max-lg:block" : ""}`}
               style={stack && !long ? { "--label": `${labelW}px` } as React.CSSProperties : undefined}>
            <caption className={`pb-2 text-left text-xs text-text-3 ${stack ? "max-lg:block" : ""}`}>{caption}</caption>
            <thead role="rowgroup" className={stack ? "max-lg:sr-only" : undefined}>
                <tr role="row" className="border-y border-line align-bottom text-xs text-text-3">
                    {head.map((h, i) => <th key={h} role="columnheader" scope="col" className="py-3 pr-4 last:pr-0 font-semibold" style={widths?.[i] ? { width: widths[i] } : undefined}>{h}</th>)}
                </tr>
            </thead>
            <tbody role="rowgroup" className={stack ? "max-lg:block max-lg:border-t max-lg:border-line" : undefined}>
                {rows.map((r) => (
                    <tr key={r.join("|")} role="row" className={`border-b border-line align-top leading-5 [word-break:auto-phrase] ${stack ? "max-lg:block max-lg:py-3" : ""}`}>
                        {r.map((cell, i) => i === 0
                            ? <th key={i} role="rowheader" scope="row" className={`py-3 pr-4 font-semibold text-white ${stack ? "max-lg:block max-lg:p-0 max-lg:text-base" : ""}`}>{cell}</th>
                            : <td key={i} role="cell" data-label={stack ? head[i] : undefined}
                                  className={`py-3 pr-4 last:pr-0 text-text-2 ${stack ? `max-lg:p-0 max-lg:before:text-text-3 max-lg:before:content-[attr(data-label)] ${long
                                      ? "max-lg:block max-lg:mt-3 max-lg:[th+&]:mt-1 max-lg:text-white max-lg:before:block"
                                      : "max-lg:mt-1 max-lg:grid max-lg:grid-cols-[var(--label)_minmax(0,1fr)] max-lg:gap-x-3"}` : ""}`}>{cell}</td>)}
                    </tr>
                ))}
            </tbody>
        </table>
    );
}

/** 章の終わり（まとめ → 練習 → 確認クイズ）。ここから下は全幅で、右の目次はここで止まる */
export function LearnSummary({ items, drills, quizCount, children }: {
    items: readonly string[]; drills: readonly { title: string; text: string }[]; quizCount: number; children: React.ReactNode;
}) {
    return (
        <section id={SUMMARY_ID} aria-labelledby="chapter-summary-title" className="mt-10 lg:mt-16 scroll-mt-24">
            <p aria-hidden="true" className="m-0 eyebrow eyebrow-line text-accent">まとめ</p>
            <h2 id="chapter-summary-title" className={H2}>この章のまとめ</h2>
            <ul className={`m-0 mt-4 list-dash grid gap-y-3 lg:grid-cols-2 lg:gap-x-24 [word-break:auto-phrase] ${PROSE}`}>
                {items.map((s) => <li key={s}>{s}</li>)}
            </ul>

            <h3 className={H3}>外で撮ってみる（練習）</h3>
            <ol className="m-0 mt-3 p-0 list-none grid border-t border-line text-base lg:grid-cols-2 lg:gap-x-20">
                {drills.map((d, i) => (
                    <li key={d.title} className="border-b border-line py-4" data-testid="learn-drill">
                        <p className="m-0 font-semibold text-white"><span className="mr-3 tabular-nums text-accent">練習 {i + 1}</span>{d.title}</p>
                        <p className="m-0 mt-1 leading-6 text-text-2">{d.text}</p>
                    </li>
                ))}
            </ol>

            <h3 className={H3}>確認クイズ</h3>
            <p className="m-0 mt-1 text-sm text-text-2">{quizCount}問。選ぶと、その場で答えと解説が出ます。</p>
            {children}
        </section>
    );
}

/** よくある質問。PC は見出しを左、質問を右に。開閉は `<details>`（JavaScript 無しで動く）。全部閉じて始まる */
export function FaqSection({ id, title, items }: { id: string; title: string; items: readonly { q: string; a: string }[] }) {
    return (
        <section aria-labelledby={id} className="mt-10 lg:mt-16 lg:grid lg:grid-cols-[320px_minmax(0,1fr)] lg:items-start lg:gap-x-20">
            <SectionHead id={id} eyebrow="質問" title={title} className="mb-4" />
            <div className="border-t border-line text-base">
                {items.map((f) => (
                    <details key={f.q} className="group border-b border-line">
                        <summary className={`flex min-h-14 cursor-pointer list-none items-center justify-between gap-3 py-3 font-semibold text-white [&::-webkit-details-marker]:hidden focus:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent`}>
                            <span className="[word-break:auto-phrase]">{f.q}</span>
                            <ChevronDownIcon aria-hidden="true" className="h-4 w-4 shrink-0 text-text-3 transition-transform group-open:rotate-180 motion-reduce:transition-none" />
                        </summary>
                        <p className="m-0 pb-4 leading-6 text-text-2">{f.a}</p>
                    </details>
                ))}
            </div>
        </section>
    );
}

/** 札の眉。章どうしは「次の章 第4章」、付録・特集へは「次」 */
function stepLabel(a: LearnArticle, dir: "前" | "次"): string {
    const chapter = /^第\d+章/.exec(a.eyebrow)?.[0];
    return chapter ? `${dir}の章 ${chapter}` : dir;
}

function StepCard({ a, dir }: { a: LearnArticle; dir: "前" | "次" }) {
    const next = dir === "次";
    return (
        <TrackedLink contentType="article" href={a.href} prefetch={false}
                     className={`flex min-h-[88px] items-center gap-4 rounded-2xl bg-surface p-4 lg:p-5 ring-1 ring-inset ring-line hover:ring-line-strong transition-colors ${next ? "max-lg:order-first" : ""} ${FOCUS}`}>
            {!next && <ChevronLeftIcon aria-hidden="true" className="h-5 w-5 shrink-0 text-text-3" />}
            <span className="min-w-0 flex-1">
                <span className={`block text-xs font-semibold ${next ? "text-accent" : "text-text-3"}`}>{stepLabel(a, dir)}</span>
                <span className="mt-1 block font-serif text-lg font-bold text-white [word-break:auto-phrase]"><TitleParts title={a.title} /></span>
            </span>
            {next && <ChevronRightIcon aria-hidden="true" className="h-5 w-5 shrink-0 text-accent" />}
        </TrackedLink>
    );
}

/**
 * **「次に読む」**（章・入門・メーカーで同じ形）。前と次の札 → ほかの行 → 一覧へ戻る。
 * スマホは次の章を上に見せる（HTML の順は前、次のまま）。札と同じ行き先の行は出さない
 */
export function NextRead({ id, links }: { id: string; links: readonly { href: string; label: string }[] }) {
    const i = LEARN_ARTICLES.findIndex((a) => a.id === id);
    const prev = LEARN_ARTICLES[i - 1];
    const next = LEARN_ARTICLES[i + 1];
    const rest = links.filter((l) => l.href !== prev?.href && l.href !== next?.href);
    return (
        <section aria-labelledby="learn-next" className="mt-10 lg:mt-16" data-testid="learn-next">
            <SectionHead id="learn-next" eyebrow="続けて学ぶ" title="次に読む" className="mb-4" />
            <div className={`grid gap-3 lg:gap-5 ${prev && next ? "lg:grid-cols-2" : ""}`} data-testid="learn-prevnext">
                {prev && <StepCard a={prev} dir="前" />}
                {next && <StepCard a={next} dir="次" />}
            </div>
            {rest.length > 0 && (
                <ul className="m-0 mt-3 p-0 list-none">
                    {rest.map((l) => (
                        <li key={l.href} className="border-line [li+&]:border-t">
                            <TrackedLink contentType="article" href={l.href} prefetch={false}
                                         className="flex min-h-[52px] items-center gap-3 py-2 text-base text-white hover:underline underline-offset-4 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent">
                                <span className="min-w-0 flex-1 [word-break:auto-phrase]">{l.label}</span>
                                <ChevronRightIcon aria-hidden="true" className="h-4 w-4 shrink-0 text-text-3" />
                            </TrackedLink>
                        </li>
                    ))}
                </ul>
            )}
            <TrackedLink contentType="article" href={ROUTES.LEARN} prefetch={false}
                         className={`mt-1 inline-flex min-h-[44px] items-center gap-1 rounded text-base font-semibold text-accent hover:text-accent-strong transition-colors ${FOCUS}`}>
                <ChevronLeftIcon aria-hidden="true" className="h-4 w-4 shrink-0" />教科書の一覧に戻る
            </TrackedLink>
        </section>
    );
}

/** 外へ出るリンク（真鍮・外へ出る印・新しいタブで開くことを読み上げる） */
export function ExternalLink({ href, children }: { href: string; children: React.ReactNode }) {
    return (
        <a href={href} target="_blank" rel="noopener noreferrer"
           className={`inline-flex min-h-[44px] items-center gap-1 rounded text-sm font-semibold text-accent hover:text-accent-strong transition-colors ${FOCUS}`}>
            {children}
            <ArrowTopRightOnSquareIcon aria-hidden="true" className="h-4 w-4 shrink-0" />
            <span className="sr-only">（新しいタブで開きます）</span>
        </a>
    );
}
