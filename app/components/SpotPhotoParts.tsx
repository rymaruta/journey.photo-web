"use client";

// app/components/SpotPhotoParts.tsx
//
// **撮影スポットの写真の札に共通の部品**（2026-11-10・札 rymaruta/journey.photo-ios#516 の案A）。
// `/spots`（県・国・今の季節の札）と県の頁（スポットの格子）が使う。
//
// - 写真そのものは `SpotPhoto.tsx`（ホームや季節の頁の札も同じ部品を使う）
// - `CreditLink`: 一覧の札の写真の下の「出典」。頁の下の「写真の出典」の、その写真の行へ移る
// - `PhotoCredits`: 頁の下の「写真の出典」。**畳まず常に出す**（2026-11-10 秘書室の判断。CC BY・CC BY-SA は
//   作者とライセンスの表示が条件で、どの写真の表示かが分かる形にする＝スポットの名前で並べる）

import React from "react";
import Link from "next/link";
import type { TopicCredit } from "@/lib/data/spotTopics";
import { useLocale } from "@/app/i18n/context";
import { focusTarget } from "./focusTarget";
import SectionHead from "./SectionHead";

/** 「写真の出典」の項目の `id`（札の「出典」の行き先） */
export const photoCreditId = (key: string) => `photo-credit-${key}`;

/**
 * 札の写真の下の「出典」（12・下線・当たり 44×44）。押すと頁の下の、その写真の出典の行へ移る。
 * 札のリンクの**外**に置く（リンクの中にリンクを入れない）。読み上げは**写っているスポットの名前**（`name`）で、県・国の札では
 * 札の名前（`place`）を括弧で添える（「写真の出典: 阿寒湖（北海道）」。写真は飾りなので、何の写真かはここでしか言えない）
 */
export function CreditLink({ creditKey, name, place, className = "" }: { creditKey: string; name: string; place?: string; className?: string }) {
    const { locale } = useLocale();
    const en = locale === "en";
    const what = place ? (en ? `${name} (${place})` : `${name}（${place}）`) : name;
    return (
        <Link href={`#${photoCreditId(creditKey)}`} prefetch={false} onClick={focusTarget}
              aria-label={en ? `Photo credits: ${what}` : `写真の出典: ${what}`} data-testid="credit-link"
              className={`credit-link w-fit flex text-text-3 focus-visible:ring-2 focus-visible:ring-accent ${className}`}>
            {en ? "Credits" : "出典"}
        </Link>
    );
}

export type PhotoCreditItem = { key: string; name: string; credit: TopicCredit };

const CREDIT_A = "credit-link inline-flex text-text-2 focus-visible:ring-2 focus-visible:ring-accent";

/** 出典の行の並びの字（行ごとに書かず、並びから受け継ぐ） */
export const CREDIT_ROWS = { listStyle: "none", fontSize: "12px", lineHeight: "16px" } as const;

/** 写真 1 枚の出典の行: 左に名前と作者、右にライセンス（文面へ）と Commons（写真のページへ） */
export function CreditRow({ item }: { item: PhotoCreditItem }) {
    const { locale } = useLocale();
    const en = locale === "en";
    const { credit } = item;
    // ライセンス名の無い写真は、求められた表記（`text`）をそのまま出す
    const by = credit.license || !credit.text ? `${en ? "Photo: " : "写真: "}${credit.author}` : credit.text;
    return (
        <li id={photoCreditId(item.key)} data-testid="photo-credit-item"
            className="scroll-mt-24 grid grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-x-3 min-h-[48px] py-1 border-b border-line">
            <span className="min-w-0 wrap-anywhere">
                <span className="block font-semibold text-white" style={{ fontSize: "13px", lineHeight: "18px" }}>{item.name}</span>
                <span className="block text-text-3">{by}</span>
            </span>
            {credit.license && (credit.licenseUrl
                ? <a href={credit.licenseUrl} target="_blank" rel="noopener noreferrer license" className={CREDIT_A}>{credit.license}</a>
                : <span className="text-text-2 text-right">{credit.license}</span>)}
            {credit.sourceUrl && <a href={credit.sourceUrl} target="_blank" rel="noopener noreferrer" aria-label="Wikimedia Commons" className={CREDIT_A}>Commons</a>}
        </li>
    );
}

/**
 * **区画のすぐ下の「写真の出典」**（畳まない・2026-12-26 の板 Home）。札ごとに小さく書く代わりに、1 枚 1 行でまとめる。
 * `lgLimit` は PC で見せる札の数（それより後ろの札を PC で隠す区画では、出典の行も一緒に隠す）
 */
export function SectionCredits({ items, testId, lgLimit }: { items: PhotoCreditItem[]; testId?: string; lgLimit?: number }) {
    const { locale } = useLocale();
    if (items.length === 0) return null;
    return (
        <div className="mt-3" data-testid={testId}>
            <p className="m-0 mb-1.5 text-text-3" style={{ fontSize: "12px", lineHeight: "16px" }}>{locale === "en" ? "Photo credits" : "写真の出典"}</p>
            <ul className={`grid grid-cols-1 lg:grid-cols-3 gap-x-8 m-0 p-0 border-t border-line ${lgLimit === 4 ? "lg:[&>li:nth-child(n+5)]:hidden" : ""}`} style={CREDIT_ROWS}>
                {items.map((c) => <CreditRow key={c.key} item={c} />)}
            </ul>
        </div>
    );
}

/**
 * 静的な HTML に書く出典の行の数（県の頁と入口は、ここに全部収まる）。残りは開いた直後に足す（作者とライセンスは水和用のデータにも入っているので、
 * 1,700 枚の季節の頁では同じ中身を2回書いて圧縮後 110KB 重くなっていた・2026-12-27 実測）
 */
export const CREDITS_IN_HTML = 200;

/**
 * **頁の下の「写真の出典」**（畳まない・CC BY と CC BY-SA は作者とライセンスの表示が条件）。1 枚 1 行、PC は 3 列。
 */
export function PhotoCredits({ items, className = "mt-10 lg:mt-16" }: { items: PhotoCreditItem[]; className?: string }) {
    const { locale } = useLocale();
    const en = locale === "en";
    const [all, setAll] = React.useState(items.length <= CREDITS_IN_HTML);
    React.useEffect(() => { React.startTransition(() => setAll(true)); }, []);
    // 後から足した行を指して開いた人（共有された `#photo-credit-…`）は、行ができてから移す
    React.useEffect(() => {
        if (!all || items.length <= CREDITS_IN_HTML) return;
        const i = items.findIndex((c) => `#${photoCreditId(c.key)}` === window.location.hash);
        if (i >= CREDITS_IN_HTML) document.getElementById(photoCreditId(items[i].key))?.scrollIntoView();
    }, [all, items]);
    if (items.length === 0) return null;
    return (
        <section className={className} aria-labelledby="photo-credits" data-testid="photo-credits">
            <SectionHead id="photo-credits" className="mb-1" title={<>{en ? "Photo credits" : "写真の出典"}
                <span className="ml-2 align-baseline font-sans font-normal tabular-nums text-text-2" style={{ fontSize: "13px" }}>
                    {en ? `${items.length} photo${items.length === 1 ? "" : "s"}` : `${items.length}枚`}
                </span></>} />
            <p className="m-0 mb-3 text-text-3 [word-break:auto-phrase]" style={{ fontSize: "12px", lineHeight: "16px" }}>
                {en ? "Authors and licenses. Select “Credits” under a photo to go to its line here."
                    : "写真の作者とライセンスです。写真の下の「出典」を押すと、ここのその写真の行へ移ります。"}
            </p>
            <ol className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-x-8 m-0 p-0 border-t border-line" style={CREDIT_ROWS}>
                {(all ? items : items.slice(0, CREDITS_IN_HTML)).map((c) => <CreditRow key={c.key} item={c} />)}
            </ol>
        </section>
    );
}
