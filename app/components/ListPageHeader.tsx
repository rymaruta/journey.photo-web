import React from "react";

/**
 * 自分だけの一覧の頁の見出しの型（板 Saved_changes の4、15・2026-12-26）。
 *
 *     眉（真鍮 12）→ 明朝の題（スマホ 26、PC 32）と右に件数（13・灰）→ 何の一覧かの一行（スマホ 13、PC 15）
 *
 * いいね・保存・行きたい場所・アルバム・旅行プランが同じ型を使う。眉には題と同じ言葉を書かない（同じ言葉を2回読ませない）。
 *
 * 眉は飾り（読み上げに出さない）。題は h1 で、同じ頁の中にもう一度同じ語の見出しを置かない。件数は h1 の文に入れない
 */
export default function ListPageHeader({ eyebrow, title, count, tabs, description, titleId, testId = "list-page-header", className = "mb-4 sm:mb-6", children }: {
    /** 眉（真鍮） */
    eyebrow?: string;
    title: string;
    /** 題のすぐ右の数（「12か所」「12枚」）。聞けたときだけ渡す */
    count?: React.ReactNode;
    /** 題と説明の間の札（「保存」の写真と行きたい場所。どちらの頁でも札の位置がそろう） */
    tabs?: React.ReactNode;
    description?: React.ReactNode;
    /** 題の id（`#site-title` を頼る箇所用） */
    titleId?: string;
    testId?: string;
    className?: string;
    children?: React.ReactNode;
}) {
    return (
        <header className={`flex flex-col ${className}`} data-testid={testId}>
            {eyebrow && <p aria-hidden="true" className="m-0 eyebrow text-accent">{eyebrow}</p>}
            <div className="mt-2 lg:mt-3 flex flex-wrap items-baseline gap-x-3">
                <h1 id={titleId} className="m-0 font-serif font-bold text-white text-[26px] leading-[32px] lg:text-[32px] lg:leading-[38px]">
                    {title}
                </h1>
                {count && <p className="m-0 text-text-3 tabular-nums" style={{ fontSize: "13px", lineHeight: "18px" }} data-testid={`${testId}-count`}>{count}</p>}
            </div>
            {tabs}
            {description && (
                <p className="m-0 mt-2 text-text-2 text-[13px] leading-[18px] lg:text-[15px] lg:leading-[22px] [word-break:auto-phrase]">{description}</p>
            )}
            {children}
        </header>
    );
}
