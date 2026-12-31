// app/components/SpotParts.tsx
//
// **観光スポットの頁の節の部品**（2026-12-26・板 Spot_detail）。見出し、名札と文の2列、箇条、出典の1行、文字リンク。
// 節ごとに手で書くと寸法が割れるので、`SpotGuideClient`・`SpotVisitFacts`・`SpotGuideLight` が同じ物を使う。

import React from "react";
import { MapPinIcon } from "@heroicons/react/24/outline";
import { MONTH_EN } from "@/lib/utils/photoDate";

/** 頁の枠（幅 1184。左右はスマホ 16・PC 32） */
export const WRAP = "mx-auto w-full max-w-[1184px] px-4 lg:px-8";
/** PC の2列（左は残り・右 400・間 40） */
export const COLS = "lg:grid lg:grid-cols-[minmax(0,1fr)_400px] lg:gap-x-10";
/** PC の右の列だけ札にする面（スマホは札にしない） */
export const LG_CARD = "lg:rounded-2xl lg:bg-surface lg:ring-1 lg:ring-inset lg:ring-line lg:p-6";
/** どの幅でも札の面 */
export const CARD_BOX = "rounded-2xl bg-surface ring-1 ring-inset ring-line";

/** 本文 */
export const PROSE = "text-white/90 text-[15px] leading-[26px]";
const LINK_BASE = "inline-flex items-center gap-1 min-h-[44px] min-w-[44px] text-[13px] leading-[18px] rounded focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent transition-colors";
/** 文字リンク（真鍮・黒地の上だけ） */
export const TEXT_LINK = `${LINK_BASE} font-semibold text-accent hover:text-accent-strong`;
/** 静かな文字リンク（灰） */
export const QUIET_LINK = `${LINK_BASE} text-text-2 hover:text-white`;
/** 文の中のリンク（出典、載せた人）。真鍮と下線 */
export const SOURCE_LINK = "text-accent underline decoration-accent/45 underline-offset-[3px] hover:text-accent-strong";

/** 眉（12・真鍮・右へ消える線）。読み上げには出さない（すぐ下の題が同じことを言う） */
export function Eyebrow({ children, line = true }: { children: React.ReactNode; line?: boolean }) {
    return <p aria-hidden="true" className={`m-0 eyebrow ${line ? "eyebrow-line" : ""} text-accent`} style={{ fontSize: "12px", lineHeight: "16px" }}>{children}</p>;
}

/**
 * 節の見出し（眉 → 6 → 明朝 22）。頁内のリンク（「行き方を見る」）は h2 へ飛ぶので、
 * 上に貼り付いたヘッダーと眉（16＋6）のぶんを空けて止める（無いと題がヘッダーの裏に隠れる）
 */
export function Head({ id, eyebrow, after, children }: { id: string; eyebrow: string; after?: React.ReactNode; children: string }) {
    return (
        <div className="mb-4 flex flex-col gap-1.5" data-testid={`head-${id}`}>
            <Eyebrow>{eyebrow}</Eyebrow>
            <h2 id={id} className="m-0 scroll-mt-[calc(var(--header-h)_+_38px)] font-serif font-bold text-white text-2xl">{children}{after}</h2>
        </div>
    );
}

/** 節の中の小見出し（17・600）。2つ目から上を空ける */
export function SubHead({ children }: { children: React.ReactNode }) {
    return <h3 className="m-0 mb-3 text-white text-lg font-semibold">{children}</h3>;
}

/** 箇条（真鍮の「—」）。`small` は札の中の注意など */
export function DashList({ items, small = false, className = "" }: { items: readonly string[]; small?: boolean; className?: string }) {
    return (
        <ul className={`m-0 p-0 flex flex-col gap-2 ${small ? "text-text-2 text-sm" : PROSE} ${className}`} style={{ listStyle: "none" }}>
            {items.map((x) => (
                <li key={x} className="flex gap-3">
                    <span aria-hidden="true" className="flex-shrink-0 text-accent">—</span>
                    <span className="min-w-0 wrap-anywhere">{x}</span>
                </li>
            ))}
        </ul>
    );
}

/** 番号つきの一覧（見どころ）。番号は飾りで読み上げない。各行の上と、最後の下に線 */
export function NumberList({ items, className = "" }: { items: readonly string[]; className?: string }) {
    return (
        <ul className={`m-0 p-0 divide-y divide-line border-y border-line ${PROSE} ${className}`} style={{ listStyle: "none" }}>
            {items.map((x, i) => (
                <li key={x} className="flex gap-3.5 py-3">
                    <span aria-hidden="true" className="text-sm leading-[26px] tabular-nums text-accent">{String(i + 1).padStart(2, "0")}</span>
                    <span className="min-w-0 wrap-anywhere">{x}</span>
                </li>
            ))}
        </ul>
    );
}

const SEASONS = ["spring", "summer", "autumn", "winter"];
const SEASON_JA = ["春", "夏", "秋", "冬"];
const SEASON_EN = ["Spring", "Summer", "Autumn", "Winter"];
/** その土地の今の季節（0=春）。南半球（緯度が負）は半年ずらす */
export const seasonIndex = (month: number, lat = 0) => (Math.floor(((month + 9) % 12) / 3) + (lat < 0 ? 2 : 0)) % 4;
const noSubscribe = () => () => {};

/**
 * 季節ごとの景色（iOS の季節の札）。名前の下に文、行の間に線。今の季節だけ札にして「いま」を付け、先頭へ出す。
 * 今の季節はブラウザで決まるので水和のあとに付ける（最初の描画はサーバーと同じ、台帳の順）。並べ替えは CSS の `order`
 */
export function SeasonList({ items, isJa, lat, testId }: {
    items: ReadonlyArray<{ season: string; text: string }>; isJa: boolean; lat?: number; testId?: string;
}) {
    const now = React.useSyncExternalStore(noSubscribe, () => seasonIndex(new Date().getMonth() + 1, lat), () => null);
    return (
        <dl className="m-0 flex flex-col" data-testid={testId}>
            {items.map((s, i) => {
                const k = SEASONS.indexOf(s.season);
                const current = now !== null && k === now;
                return (
                    <div key={i} className={current ? "mb-1 rounded-2xl bg-surface p-4" : "border-b border-line py-3"}
                         style={now === null || k < 0 ? undefined : { order: (k - now + 4) % 4 }}>
                        <dt className="flex items-center gap-2 font-serif text-lg font-bold text-white">
                            {k < 0 ? s.season : (isJa ? SEASON_JA : SEASON_EN)[k]}
                            {current && (
                                <span className="rounded-sm bg-accent px-1.5 py-px font-sans text-xs font-semibold text-ink">
                                    <span aria-hidden="true">{isJa ? "いま" : "NOW"}</span>
                                    <span className="sr-only">{isJa ? "いまの季節" : "This season"}</span>
                                </span>
                            )}
                        </dt>
                        <dd className="m-0 mt-1 text-base text-text-2 wrap-anywhere">{s.text}</dd>
                    </div>
                );
            })}
        </dl>
    );
}

/** 時間帯の一覧。名前は小さい丸札（押せない） */
export function TimeList({ rows, testId }: { rows: ReadonlyArray<{ label: string; text: string }>; testId?: string }) {
    return (
        <dl className="m-0 flex flex-col gap-3" data-testid={testId}>
            {rows.map((r) => (
                <div key={`${r.label}-${r.text}`} className="flex items-start gap-2.5">
                    <dt className="flex-shrink-0 rounded-full bg-surface px-2.5 py-[3px] text-xs font-semibold text-white ring-1 ring-inset ring-line">{r.label}</dt>
                    <dd className="m-0 min-w-0 text-base text-text-2 wrap-anywhere">{r.text}</dd>
                </div>
            ))}
        </dl>
    );
}

/** 名札と文の2列（見頃）。名札は短い言葉なら同じ幅、長ければ折る */
export function PairList({ rows, testId }: { rows: ReadonlyArray<{ label: string; text: string }>; testId?: string }) {
    return (
        <dl className={`m-0 grid grid-cols-[fit-content(40%)_minmax(0,1fr)] gap-x-3 gap-y-3 lg:gap-x-4 ${PROSE}`} data-testid={testId}>
            {rows.map((r) => (
                <React.Fragment key={`${r.label}-${r.text}`}>
                    <dt className="min-w-[52px] lg:min-w-[72px] font-semibold text-white">{r.label}</dt>
                    <dd className="m-0 min-w-0 wrap-anywhere">{r.text}</dd>
                </React.Fragment>
            ))}
        </dl>
    );
}

/**
 * 行く前に見る事実（行き方、時間、料金）。PC は右の札の中で、名札の下に文。
 * スマホは1つの札にして、行ごとに「名前、文」を横に並べて線で区切る（iOS の「行く前に」）
 */
export function FactList({ rows }: { rows: ReadonlyArray<{ label: string; texts: readonly string[] }> }) {
    return (
        <dl className="m-0 flex flex-col lg:gap-4 max-lg:divide-y max-lg:divide-line max-lg:rounded-2xl max-lg:bg-surface max-lg:px-4 max-lg:[&>div]:grid">
            {rows.map((r) => (
                <div key={`${r.label}-${r.texts[0]}`} className="grid-cols-[fit-content(40%)_minmax(0,1fr)] gap-x-3 gap-y-1 max-lg:py-4">
                    <dt className="min-w-12 text-sm text-text-2 lg:text-xs lg:font-semibold lg:text-text-3">{r.label}</dt>
                    {r.texts.map((t) => <dd key={t} className="col-start-2 m-0 text-white text-base wrap-anywhere lg:mt-1">{t}</dd>)}
                </div>
            ))}
        </dl>
    );
}

/** 所在地の行（ピンの印と字） */
export function AddressLine({ children }: { children: React.ReactNode }) {
    return (
        <p className="m-0 flex gap-2 text-white text-base">
            <MapPinIcon className="mt-0.5 h-[18px] w-[18px] flex-shrink-0 text-text-2" aria-hidden />
            <span className="min-w-0 wrap-anywhere">{children}</span>
        </p>
    );
}

/** 日付（ISO）→「2026年11月11日」/「Nov 11, 2026」。形が崩れていれば、そのまま出す */
export function dayLabel(iso: string, isJa: boolean): string {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
    if (!m) return iso;
    const y = Number(m[1]), mo = Number(m[2]), d = Number(m[3]);
    return isJa ? `${y}年${mo}月${d}日` : `${MONTH_EN[mo - 1]} ${d}, ${y}`;
}

/**
 * 事実の下の出典。**1行に1つ**「出典: 題（2026年9月25日確認）」。
 * `official` は公式の頁から読んだ事実（journey.photo-ios#535 の書き方「公式サイトより、〇月〇日確認」）
 */
export function SourceLines({ list, isJa, official = false, testId, className = "mt-4" }: {
    list: ReadonlyArray<{ url: string; title: string; day: string }>; isJa: boolean; official?: boolean; testId?: string; className?: string;
}) {
    if (list.length === 0) return null;
    return (
        <div className={`flex flex-col gap-1 text-xs text-text-3 wrap-anywhere ${className}`} data-testid={testId}>
            {list.map((s) => (
                <p key={s.url} className="m-0">
                    {isJa ? "出典: " : "Source: "}
                    <a href={s.url} target="_blank" rel="noopener noreferrer" className={SOURCE_LINK}>{s.title}</a>
                    {isJa
                        ? `（${official ? "公式サイトより、" : ""}${dayLabel(s.day, true)}確認）`
                        : ` (${official ? "from the official site, " : ""}checked ${dayLabel(s.day, false)})`}
                </p>
            ))}
        </div>
    );
}
