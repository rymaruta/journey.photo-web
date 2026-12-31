import React from "react";
import Link from "next/link";
import { ChevronRightIcon } from "@heroicons/react/24/outline";

/**
 * **節の見出し**（iOS の `JPSectionHeading`・`JPEyebrowLine`・板 Components 05・2026-10-21 に共通化）:
 *
 *     眉ラベル（真鍮・SF 12・600・大文字）＋右へ消えていく真鍮の 1px の線
 *     ↓ 6
 *     明朝 22 の題                                   すべて見る ›（13・真鍮・当たり 44）
 *
 * 以前は「さがす」（`DiscoverSections`）だけがこの形を持ち、ホームの「おすすめ」は
 * 14px のゴシックの太字だった——同じアプリの中で節の声が割れていた。
 *
 * - **黒地の上だけで使う**（真鍮は写真の上では読めない・CLAUDE.md）
 * - 眉は英字の飾りなので読み上げに出さない（題が同じことを日本語で言う）
 * - **`id` は見える見出しに付ける**（`aria-labelledby` の行き先）
 * - 「すべて見る」は真鍮の字（2026-12-26 の板で、押せる字のリンクを真鍮にそろえた）。行き先が無ければ出さない。**先読みしない**（公開ページの `<Link>` は全部そう）
 */
export default function SectionHead({
    id, eyebrow, title, count, aside, action, href, moreLabel, testId = "section-head", className = "mb-3",
}: {
    id: string;
    /** 眉。**無ければ明朝 22 の題だけ**（iOS の `JPSectionHeading(eyebrow: nil)`・撮影地の頁の節・2026-10-31 束 2） */
    eyebrow?: React.ReactNode;
    /** 題（文字か、言語で出し分ける部品＝`Lang`） */
    title: React.ReactNode;
    /** 題のすぐ右の数（「63枚」「12か所」・13・灰）。見出しの文には入れない */
    count?: React.ReactNode;
    /** 右の端に置く部品（並べ替えなど。「すべて見る」の代わり） */
    action?: React.ReactNode;
    /** 題の右の短い注記（12・灰）。題が長くて並ばなければ下へ折れる */
    aside?: React.ReactNode;
    href?: string;
    moreLabel?: React.ReactNode;
    testId?: string;
    className?: string;
}) {
    return (
        <div className={`flex items-end justify-between gap-3 ${className}`} data-testid={testId}>
            <div className="min-w-0 flex-1 flex flex-col gap-1.5">
                {eyebrow && <p aria-hidden="true" className="m-0 eyebrow eyebrow-line text-accent">{eyebrow}</p>}
                {aside
                    ? <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                        <h2 id={id} className="m-0 font-serif font-bold text-white" style={{ fontSize: "22px", lineHeight: "1.3" }}>{title}</h2>
                        <p className="m-0 text-text-3" style={{ fontSize: "12px", lineHeight: "16px" }}>{aside}</p>
                    </div>
                    : count
                    ? <div className="flex flex-wrap items-baseline gap-x-2">
                        <h2 id={id} className="m-0 font-serif font-bold text-white" style={{ fontSize: "22px", lineHeight: "1.3" }}>{title}</h2>
                        <p className="m-0 text-text-3 tabular-nums" style={{ fontSize: "13px", lineHeight: "18px" }}>{count}</p>
                    </div>
                    : <h2 id={id} className="m-0 font-serif font-bold text-white" style={{ fontSize: "22px", lineHeight: "1.3" }}>{title}</h2>}
            </div>
            {action}
            {href && moreLabel && <MoreLink href={href} label={moreLabel} />}
        </div>
    );
}

/**
 * **「すべて見る ›」**（板の `.more`）。13・真鍮・右に › 16・当たり 44×44。先読みしない
 */
export function MoreLink({ href, label, testId, onClick }: { href: string; label: React.ReactNode; testId?: string; onClick?: (e: React.MouseEvent<HTMLAnchorElement>) => void }) {
    return (
        <Link
            href={href}
            prefetch={false}
            onClick={onClick}
            data-testid={testId}
            className="flex-shrink-0 inline-flex items-center justify-end gap-1 min-h-[44px] min-w-[44px] text-accent hover:text-accent-strong transition-colors focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent rounded"
            style={{ fontSize: "13px", lineHeight: "18px", touchAction: "manipulation" }}
        >
            {label}
            <ChevronRightIcon aria-hidden="true" className="shrink-0" style={{ width: 16, height: 16 }} />
        </Link>
    );
}

/**
 * **静かな節の見出し**（iOS の `JPSectionTitle`・板「札の上の小さい見出し」・2026-10-30 束 0b C10）。
 * 12・medium・白60%。札（設定・撮影情報など）の上に置く。眉ライン型（`SectionHead`）と2つだけにする
 */
export function SectionTitle({ id, children, as: Tag = "h2", className = "mb-2" }: {
    id?: string; children: React.ReactNode; as?: "h2" | "h3"; className?: string;
}) {
    return (
        <Tag id={id} className={`m-0 px-1 font-medium text-white/60 ${className}`} style={{ fontSize: "12px", lineHeight: "16px" }}>
            {children}
        </Tag>
    );
}
