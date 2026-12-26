// app/components/SpotParts.tsx
//
// **観光スポットの頁の節の部品**（2026-12-26・板 Spot_detail）。見出し、名札と文の2列、箇条、出典の1行、文字リンク。
// 節ごとに手で書くと寸法が割れるので、`SpotGuideClient`・`SpotVisitFacts`・`SpotGuideLight` が同じ物を使う。

import React from "react";
import { MapPinIcon } from "@heroicons/react/24/outline";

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

/** 名札と文の2列（季節、時間帯、見頃）。名札は短い言葉なら同じ幅、長ければ折る */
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

/** 札の中の事実（行き方、時間、料金）。名札の下に文 */
export function FactList({ rows }: { rows: ReadonlyArray<{ label: string; texts: readonly string[] }> }) {
    return (
        <dl className="m-0 flex flex-col gap-4">
            {rows.map((r) => (
                <div key={`${r.label}-${r.texts[0]}`}>
                    <dt className="text-xs font-semibold text-text-3">{r.label}</dt>
                    {r.texts.map((t) => <dd key={t} className="m-0 mt-1 text-white text-base wrap-anywhere">{t}</dd>)}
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
const MONTH_EN = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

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
