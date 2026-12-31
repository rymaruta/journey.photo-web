"use client";

// app/components/SpotList.tsx
//
// **観光スポットの一覧に共通の部品**（2026-12-26 の板 Area_changes・Theme_changes・World_changes）。
// 県・市区町村・国・紅葉などの見どころ・季節・テーマの頁が、同じ札・同じ行・同じ頭を使う。
// 以前は県の頁（正方形・5列・©）と、ほかの頁（面の札・3列・出典の3行）で形が割れていた。
//
// - `SpotTile`: 写真のある所。写真 3:2（角 14）→ 名前 → 場所 → 文。**写真の上には何も置かない**
// - `SpotRow` / `NoPhotoSection`: 写真の無い所。名前と場所の行（大きな空の箱を並べない）
// - 写真の作者とライセンスは `SpotPhotoParts` の `PhotoCredits`（札の「出典」から、その写真の行へ移る）

import React from "react";
import Link from "next/link";
import { ChevronRightIcon, GlobeAltIcon, PhotoIcon } from "@heroicons/react/24/outline";
import type { TopicLink } from "@/lib/data/spotTopics";
import { useLocale } from "@/app/i18n/context";
import CountryFlag from "./CountryFlag";
import SectionHead from "./SectionHead";
import SpotPhoto, { usePhotoFailed } from "./SpotPhoto";
import { CreditLink } from "./SpotPhotoParts";
import type { SpotTileItem } from "./spotListShape";
import { CHIP_HIT, CHIP_OFF, CHIP_ROW, CHIP_SIZE } from "./chipStyles";

/** 枠の文言を表示の言語で出す。書き出しの HTML は日本語で、英語の人には水和のあとに切り替わる */
export function Lang({ ja, en }: { ja: React.ReactNode; en: React.ReactNode }) {
    const { locale } = useLocale();
    return <>{locale === "en" ? en : ja}</>;
}

/**
 * 頁の頭のパンくず（字 13・当たり 44）。構造化データの `BreadcrumbList` と同じ段（自分の頁は書かない）。
 * `current` は最後に自分の頁の名前を書くとき（上の階層がホームしか無い `/today`）
 */
export function Crumbs({ items, current }: { items: ReadonlyArray<{ href: string; name: string; nameEn: string }>; current?: string }) {
    const { locale } = useLocale();
    const en = locale === "en";
    return (
        <nav aria-label={en ? "Breadcrumb" : "パンくずリスト"} className="-ml-1 flex flex-wrap items-center gap-x-1" style={{ fontSize: "13px", lineHeight: "18px" }}>
            {items.map((c, i) => (
                <React.Fragment key={c.href}>
                    {i > 0 && <ChevronRightIcon aria-hidden="true" className="shrink-0 text-text-3" style={{ width: 14, height: 14 }} />}
                    <Link href={c.href} prefetch={false}
                          className="inline-flex items-center min-h-[44px] min-w-[44px] px-1 text-text-2 hover:text-white transition-colors focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent rounded">
                        {en ? c.nameEn : c.name}
                    </Link>
                </React.Fragment>
            ))}
            {current && (
                <>
                    <ChevronRightIcon aria-hidden="true" className="shrink-0 text-text-3" style={{ width: 14, height: 14 }} />
                    <span aria-current="page" className="px-1 text-text-2">{current}</span>
                </>
            )}
        </nav>
    );
}

/** 英語の表示だけに出す断り（説明と場所の名前は日本語のまま） */
export function EnglishNote() {
    const { locale } = useLocale();
    if (locale !== "en") return null;
    return (
        <p className="m-0 mt-2 flex items-start gap-1.5 text-text-3" style={{ fontSize: "13px", lineHeight: "18px" }}>
            <GlobeAltIcon aria-hidden="true" className="shrink-0" style={{ width: 16, height: 16, marginTop: 1 }} />
            <span>Descriptions and place names are shown in Japanese.</span>
        </p>
    );
}

/** 字のボタン（真鍮・13 semibold・当たり 44・右に ›）。件数は灰色 */
export function TextLink({ href, children, count, testId, className = "" }: {
    href: string; children: React.ReactNode; count?: number; testId?: string; className?: string;
}) {
    const { locale } = useLocale();
    return (
        <Link href={href} prefetch={false} data-testid={testId}
              className={`inline-flex items-center gap-1 min-h-[44px] font-semibold text-accent hover:text-accent-strong transition-colors focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent rounded ${className}`}
              style={{ fontSize: "13px", lineHeight: "18px" }}>
            <span>{children}{count !== undefined && (
                <span className="ml-2 font-normal tabular-nums text-text-3">{locale === "en" ? count.toLocaleString("en-US") : `${count.toLocaleString("en-US")}か所`}</span>
            )}</span>
            <ChevronRightIcon aria-hidden="true" className="shrink-0" style={{ width: 16, height: 16 }} />
        </Link>
    );
}

/** 見出しの右の件数（13・灰） */
export function HeadCount({ children }: { children: React.ReactNode }) {
    return <span className="ml-2 align-baseline font-sans font-normal tabular-nums text-text-2" style={{ fontSize: "13px" }}>{children}</span>;
}

/** 横に流す並びを、スマホの画面の端まで伸ばす（端で切れていることで、続きがあると分かる） */
export const BLEED = "-mx-4 px-4 scroll-px-4 sm:-mx-6 sm:px-6 sm:scroll-px-6 lg:mx-0 lg:px-0 lg:scroll-px-0 lg:overflow-visible";
/** 同じ並びを、PC でも横に流したままにする所（ホームのログイン後の 640 の列） */
export const BLEED_COLUMN = "-mx-4 px-4 scroll-px-4 sm:mx-0 sm:px-0 sm:scroll-px-0";

/** スマホで折り返しきれない数のチップは横に流す。8 個から 2 段、30 個から 3 段（縦に読んで右へ続く） */
type ChipLayout = "wrap" | "auto" | "line";
function chipRowClass(n: number, layout: ChipLayout): string {
    const strip = `overflow-x-auto no-scrollbar py-1 -my-1 ${BLEED} lg:flex lg:flex-wrap`;
    if (layout === "line") return `flex flex-nowrap gap-x-1.5 lg:gap-y-2.5 m-0 ${strip}`;
    if (layout === "wrap" || n < 8) return CHIP_ROW;
    return `grid grid-flow-col auto-cols-max ${n >= 30 ? "grid-rows-3" : "grid-rows-2"} gap-x-1.5 gap-y-2.5 m-0 ${strip}`;
}

/** 切り口のチップの並び。`auto` は数でスマホの横送りに替え、`line` はスマホで横 1 段。PC はどれも折り返す */
export function TopicChips({ links, layout = "wrap", testId }: { links: readonly TopicLink[]; layout?: ChipLayout; testId?: string }) {
    const { locale } = useLocale();
    const en = locale === "en";
    return (
        <ul className={chipRowClass(links.length, layout)} style={{ listStyle: "none" }} data-testid={testId}>
            {links.map((l) => (
                <li key={l.href} className="shrink-0">
                    <Link href={l.href} prefetch={false}
                          className={`${CHIP_HIT} inline-flex items-center gap-1.5 rounded-full ${CHIP_OFF} transition-colors`}
                          style={CHIP_SIZE}>
                        {l.flag && <CountryFlag code={l.flag} width={20} />}
                        {en && l.labelEn ? l.labelEn : l.label}
                        <span className="text-white/60 tabular-nums" style={{ fontSize: "12px" }}>{l.count.toLocaleString("en-US")}</span>
                    </Link>
                </li>
            ))}
        </ul>
    );
}

/**
 * 札の並べ方。
 *   `one`  … 少ない頁。スマホは 1 列で文を全部
 *   `two`  … 多い頁（31 か所から）。スマホは 2 列で名前と場所（季節の一文・こつは 3 行まで）。概要は PC だけ
 */
export type TileLayout = "one" | "two";
/** スマホで 2 列にする線。1 列のまま 31 か所を越えると、見終わるまでが長すぎる */
export const TWO_COLUMN_FROM = 31;
export const layoutFor = (n: number): TileLayout => (n >= TWO_COLUMN_FROM ? "two" : "one");

export const tileGrid = (layout: TileLayout) =>
    `grid ${layout === "two" ? "grid-cols-2 gap-x-3 gap-y-3" : "grid-cols-1 gap-y-5"} sm:grid-cols-3 sm:gap-x-4 lg:grid-cols-4 lg:gap-x-6 lg:gap-y-5 m-0 p-0`;
/**
 * スマホの県の一覧の行（iOS の `PlaceSpotRow`: 56 の写真、名前、場所と種類、下に線・高さ 72 以上）。
 * 札と同じ HTML を、**並びを包む箱に1回だけ付ける組み替え**で行にする（行ごとに書くと、数百か所の頁の HTML が太る）。
 * 種類は `data-kind` を2行目の後ろに出す
 */
export const SPOT_ROWS_NARROW = "max-sm:[&_[data-testid=spot-grid]]:grid-cols-1 max-sm:[&_[data-testid=spot-grid]]:gap-0 max-sm:[&_article]:border-b max-sm:[&_article]:border-line "
    + "max-sm:[&_article>.group]:grid max-sm:[&_article>.group]:grid-cols-[56px_minmax(0,1fr)] max-sm:[&_article>.group]:content-center max-sm:[&_article>.group]:gap-x-3 max-sm:[&_article>.group]:min-h-[72px] max-sm:[&_article>.group]:py-2 max-sm:[&_article>.group:not(:last-child)]:pr-12 "
    + "max-sm:[&_article>.group>:first-child]:row-span-2 max-sm:[&_article>.group>:first-child]:aspect-square max-sm:[&_article>.group>:first-child]:rounded-lg "
    + "max-sm:[&_article_h2]:mt-0 max-sm:[&_article_h2]:self-end max-sm:[&_article_h2]:line-clamp-2 max-sm:[&_article_h2+span]:min-h-0 max-sm:[&_article_h2+span]:block max-sm:[&_article_h2+span]:pr-0 max-sm:[&_article_h2+span]:text-xs! max-sm:[&_article_h2+span]:text-text-3 "
    + "max-sm:[&_[data-kind]]:after:ml-3 max-sm:[&_[data-kind]]:after:content-[attr(data-kind)] max-sm:[&_article_p]:hidden max-sm:[&_article>a+a]:absolute max-sm:[&_article>a+a]:inset-y-0 max-sm:[&_article>a+a]:right-0";
const tileSizes = (layout: TileLayout, rows: boolean) => `(min-width: 64rem) 262px, (min-width: 40rem) 33vw, ${rows ? "84px" : layout === "two" ? "50vw" : "100vw"}`;

type HeadingTag = "h2" | "h3" | "h4";
const NAME = "m-0 font-serif font-bold text-white wrap-anywhere [word-break:auto-phrase] group-hover:underline underline-offset-4";
const NAME_SIZE = { fontSize: "17px", lineHeight: "24px" } as const;
/** 札と行の文の字。並び（`ul`）に1回だけ付けて受け継ぐ（札ごとに書くと、数百枚の頁の HTML が重くなる） */
const BODY = { fontSize: "13px", lineHeight: "20px" } as const;

/**
 * 長い名前を切れのよい所で折る（「＝」「・」の後ろ、かっこの前）。片仮名の長い名前は文節の区切りが無く、
 * どこでも折れてしまう。字は変えない（`<wbr>` だけ）
 */
export function breakable(text: string): React.ReactNode {
    // 後ろ読み（`(?<=`）は使わない。iOS 16.3 までの Safari では構文の誤りになり、このファイルごと動かない
    const parts = text.replace(/[＝・]|(?=（)/g, "$&\n").split("\n").filter(Boolean);
    return parts.length === 1 ? text : parts.map((x, i) => <React.Fragment key={i}>{i > 0 && <wbr />}{x}</React.Fragment>);
}

/** 季節の一文・撮り方のこつ。頭の語だけ真鍮（黒地の上） */
function Note({ note, className }: { note: NonNullable<SpotTileItem["note"]>; className: string }) {
    return (
        <p className={`m-0 mt-2 text-text-2 ${className}`} data-testid="spot-note">
            <span className="mr-2 text-accent font-semibold">{note.label}</span>{note.text}
        </p>
    );
}

/** 写真のある所の札。読めない写真は、同じ大きさの枠（名前は下に 1 回だけ。壊れた画像の印を出さない） */
export function SpotTile({ s, layout, as: Name = "h2", rows = false }: { s: SpotTileItem; layout: TileLayout; as?: HeadingTag; rows?: boolean }) {
    const [failed, fail] = usePhotoFailed(s.cover?.src);
    const two = layout === "two";
    const photo = !!s.cover && !failed;
    const credit = photo && s.cover?.credit;
    /** スマホで場所の行の右に「出典」を並べる（文が無いときだけ。文があれば文の下） */
    const inline = two && !s.note;
    return (
        <article className="relative">
            <Link href={`/spots/${s.slug}`} prefetch={false} data-testid="spot-card" data-photo={photo ? "1" : "0"}
                  className="group block rounded-xl focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent">
                <span className={`relative flex items-center justify-center w-full aspect-[3/2] overflow-hidden rounded-xl bg-surface-2 ${photo ? "" : "ring-1 ring-inset ring-line"}`}>
                    {photo && s.cover
                        ? <SpotPhoto src={s.cover.src} alt={s.cover.alt} sizes={tileSizes(layout, rows)} cell={3 / 2} onFail={fail}
                                     className="absolute inset-0 w-full h-full object-cover transition-transform group-hover:scale-[1.02] motion-reduce:transition-none" />
                        : <PhotoIcon aria-hidden="true" className="text-text-3" style={{ width: 24, height: 24 }} />}
                </span>
                <Name className={`${NAME} mt-2.5`} style={NAME_SIZE}>{breakable(s.name)}</Name>
                {(s.sub || s.kind || inline) && (
                    <span data-kind={s.kind} className={`text-text-2 ${inline ? `max-lg:flex max-lg:items-center max-lg:min-h-[44px] ${credit ? "max-lg:pr-12" : ""} lg:block lg:mt-1` : "block mt-1"}`}
                          style={{ fontSize: "13px", lineHeight: "18px" }}>{s.sub && breakable(s.sub)}</span>
                )}
                {/* 狭い画面で隠すのは `max-lg:hidden`。`hidden lg:block` だと `line-clamp-2` の display を上書きして切れない */}
                {s.summary && (
                    <p className={`m-0 mt-2 text-text-2 ${two ? "max-lg:hidden line-clamp-2" : "sm:line-clamp-2"}`} data-testid="spot-card-summary">{s.summary}</p>
                )}
                {s.note && <Note note={s.note} className={two ? "line-clamp-3 lg:line-clamp-2" : "lg:line-clamp-2"} />}
            </Link>
            {credit && <CreditLink creditKey={s.slug} name={s.name}
                className={inline ? "max-lg:absolute max-lg:right-0 max-lg:bottom-0 lg:ml-auto" : "ml-auto"} />}
        </article>
    );
}

/** 札の並び。`insert` は `at` 枚目のあとに段をまるごと使ってはさむ物（3 列でも 4 列でも行が欠けない数を渡す） */
export function SpotTiles({ items, layout, as, insert, rows }: { items: readonly SpotTileItem[]; layout: TileLayout; as?: HeadingTag; /** 箱に `SPOT_ROWS_NARROW` を付けた所（写真の大きさの申告を行に合わせる） */ rows?: boolean; insert?: { at: number; node: React.ReactNode } | null }) {
    return (
        <ul className={tileGrid(layout)} style={{ listStyle: "none", ...BODY }} data-testid="spot-grid">
            {items.map((s, i) => (
                <React.Fragment key={s.slug}>
                    {insert && i === insert.at && insert.node}
                    <li><SpotTile s={s} layout={layout} as={as} rows={rows} /></li>
                </React.Fragment>
            ))}
        </ul>
    );
}

/** 写真の無い所の行。季節の一文・こつを持つ頁は、概要の代わりにその一文を出す */
function SpotRow({ s, dense, namesOnly, as: Name }: { s: SpotTileItem; dense: boolean; namesOnly: boolean; as: HeadingTag }) {
    const hide = dense ? "max-lg:hidden line-clamp-2" : "sm:line-clamp-2";
    return (
        <Link href={`/spots/${s.slug}`} prefetch={false} data-testid="spot-row"
              className={`group block h-full min-h-[44px] border-b border-line ${namesOnly ? "py-2.5" : dense ? "py-2.5 lg:py-4" : "py-4"} focus:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent`}>
            <Name className={NAME} style={NAME_SIZE}>{breakable(s.name)}</Name>
            {s.sub && <span className="block mt-0.5 text-text-3" style={{ fontSize: "12px", lineHeight: "16px" }}>{breakable(s.sub)}</span>}
            {!namesOnly && (s.note
                ? <Note note={s.note} className={hide} />
                : s.summary && <p className={`m-0 mt-2 text-text-2 ${hide}`}>{s.summary}</p>)}
        </Link>
    );
}

/** 季節の一文を添える頁で、写真の無い所がこれより多ければ名前と場所だけにする（似た文が何十行も並ばない） */
const NOTE_ROWS_MAX = 12;

/**
 * **「写真がまだ無い観光スポット」の節**。多い頁（31 か所から）はスマホで 2 列・名前と場所だけ、PC は 3 列。
 * `title` は絞り込み中の「写真がまだ無い寺社」など。`inGroup` は県ごとに区切った頁の中（小さい題・PC 4 列）
 */
export function NoPhotoSection({ id = "no-photo-spots", items, eyebrow, title, layout, inGroup = false }: {
    id?: string; items: readonly SpotTileItem[]; eyebrow?: React.ReactNode; title?: React.ReactNode; layout: TileLayout; inGroup?: boolean;
}) {
    const { locale } = useLocale();
    const en = locale === "en";
    if (items.length === 0) return null;
    // 1 件だけなら幅いっぱいに一文も出す（2 列にすると片側が空く）
    const one = items.length === 1;
    const namesOnly = !one && (inGroup || items.length > NOTE_ROWS_MAX) && items.some((s) => s.note);
    const dense = layout === "two" && !one && (namesOnly || !items.some((s) => s.note));
    const head = title ?? (en ? "Spots without photos yet" : "写真がまだ無い観光スポット");
    const count = <HeadCount>{en ? items.length : `${items.length}か所`}</HeadCount>;
    return (
        <section className={inGroup ? "mt-8 lg:mt-10" : "mt-10 lg:mt-16"} aria-labelledby={id} data-testid="spots-without-photo">
            {inGroup
                ? <h3 id={id} className="m-0 mb-2 font-serif font-bold text-white" style={NAME_SIZE}>{head}{count}</h3>
                : <SectionHead className="mb-3 lg:mb-4" id={id} eyebrow={eyebrow} title={<>{head}{count}</>} />}
            <div className="border-t border-line">
                <ul className={`grid m-0 p-0 ${dense ? "grid-cols-2 gap-x-3" : "grid-cols-1"} ${one ? "lg:grid-cols-3" : `sm:grid-cols-2 ${inGroup ? "lg:grid-cols-4" : "lg:grid-cols-3"}`} lg:gap-x-6`} style={{ listStyle: "none", ...BODY }}>
                    {items.map((s) => <li key={s.slug}><SpotRow s={s} dense={dense} namesOnly={namesOnly} as={inGroup ? "h4" : "h3"} /></li>)}
                </ul>
            </div>
        </section>
    );
}

/** 別の節をはさんだあとの「観光スポットの続き　93か所のうち25か所目から」。節ではなく道しるべなので見出しにしない */
export function ContinuedLine({ total, from, className = "" }: { total: number; from: number; className?: string }) {
    const { locale } = useLocale();
    const en = locale === "en";
    return (
        <div className={`flex items-baseline justify-between gap-3 mt-10 mb-4 lg:mt-16 ${className}`} data-testid="spots-continued">
            <p className="m-0 font-serif font-bold text-white" style={NAME_SIZE}>{en ? "More photo spots" : "観光スポットの続き"}</p>
            <p className="m-0 shrink-0 text-text-3 tabular-nums" style={{ fontSize: "13px", lineHeight: "18px" }}>{en ? `From ${from} of ${total}` : `${total}か所のうち${from}か所目から`}</p>
        </div>
    );
}
