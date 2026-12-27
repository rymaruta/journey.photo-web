import React from "react";
import Link from "next/link";
import PageCrumbs from "./PageCrumbs";
import TocSpy from "./TocSpy";
import { CARD } from "./rowStyles";
import { SPOT_H1, SPOT_MAIN } from "./spotListShape";
import { ROUTES } from "@/lib/routes";

/**
 * **利用規約とプライバシーポリシーの頁の形**（2026-12-26 の板 Static 11〜13）。本文は各頁が持ち、ここは見た目だけ。
 * PC は左に目次（読んでいる章を真鍮で示して付いてくる）、右に本文 720。スマホは題の下に目次を開いたまま置く
 */
const TOC_ID = "legal-toc";

/** 本文の中の箇条書き */
export const LEGAL_LIST = "m-0 list-dash flex flex-col gap-2";
/** 本文の中のリンク */
export const LEGAL_LINK = "text-accent underline decoration-accent/45 underline-offset-[3px] hover:text-accent-strong wrap-anywhere";

type SectionProps = { title: string; children: React.ReactNode };

/** 題の頭の番号（「5. 機能ごとの…」の 5）から、見出しの印 `section-5` を作る。**アプリが `/privacy#section-5` に飛ぶので変えない** */
const sectionAnchor = (title: string) => `section-${/^(\d+)\. /.exec(title)?.[1] ?? title.toLowerCase().replace(/\s+/g, "-")}`;

export function Section({ title, children }: SectionProps) {
    return (
        <section className="pt-6 mt-6 lg:pt-8 lg:mt-8 border-t border-line first:mt-0 first:pt-0 first:border-t-0">
            {/* 上に固定の帯があるので、飛んだときに見出しが帯の下に隠れないよう余白を取る */}
            <h2 id={sectionAnchor(title)} className="m-0 font-serif text-xl lg:text-2xl font-bold text-white scroll-mt-24 [word-break:auto-phrase]">{title}</h2>
            <div className="mt-3 flex flex-col gap-3 text-base leading-[26px] text-[#e6e6e6] text-pretty [word-break:auto-phrase] [line-break:strict] wrap-anywhere">{children}</div>
        </section>
    );
}

/** 目次の行は、置いた `Section` の題から作る（本文と目次がずれない） */
export function LegalPage({ title, updated, path, children }: { title: string; updated: string; path: string; children: React.ReactNode }) {
    const titles = React.Children.toArray(children)
        .flatMap((c) => (React.isValidElement<SectionProps>(c) && c.type === Section ? [c.props.title] : []));
    return (
        <main className={SPOT_MAIN}>
            <PageCrumbs crumbs={[{ name: "ホーム", href: ROUTES.HOME }, { name: title, href: path }]} />
            <header className="mt-2 lg:mt-3 lg:pb-6 lg:border-b lg:border-line">
                <h1 className={SPOT_H1}>{title}</h1>
                <p className="m-0 mt-2 text-sm tabular-nums text-text-3">最終更新日: {updated}</p>
            </header>
            <div className="lg:grid lg:grid-cols-[minmax(0,240px)_minmax(0,720px)] xl:grid-cols-[336px_720px] lg:items-start lg:gap-12 xl:gap-16 lg:mt-10">
                <nav id={TOC_ID} aria-labelledby="legal-toc-title"
                     className={`mt-5 px-4 pt-4 pb-1 ${CARD} lg:mt-0 lg:p-0 lg:rounded-none lg:bg-transparent lg:ring-0 lg:sticky lg:top-[calc(var(--header-h)+24px)] lg:max-h-[calc(100vh-var(--header-h)-48px)] lg:overflow-y-auto`}>
                    <p id="legal-toc-title" className="m-0 eyebrow text-accent">目次</p>
                    <ol className="m-0 mt-1 lg:mt-2 p-0 list-none max-lg:divide-y max-lg:divide-line lg:border-l lg:border-line">
                        {titles.map((t) => (
                            <li key={t}>
                                <Link href={`#${sectionAnchor(t)}`} prefetch={false}
                                      className="flex items-center min-h-[44px] py-1.5 text-base text-white lg:pl-4 lg:pr-2 lg:text-text-2 hover:text-white transition-colors lg:aria-[current]:text-accent lg:aria-[current]:font-semibold lg:aria-[current]:shadow-[inset_2px_0_0_var(--color-accent)] [word-break:auto-phrase] focus:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent">
                                    {t}
                                </Link>
                            </li>
                        ))}
                    </ol>
                </nav>
                <TocSpy navId={TOC_ID} fromTop />
                <div className="mt-8 lg:mt-0">{children}</div>
            </div>
        </main>
    );
}
