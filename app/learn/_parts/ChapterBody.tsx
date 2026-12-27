// app/learn/_parts/ChapterBody.tsx（サーバーコンポーネント）
//
// **教科書の「章」の節の中身**（2026-11-04。2026-12-26 の板 Learn で組み直し）。
// `Chapter`（`lib/data/learn/chapterTypes.ts`）の塊（本文・表・図・実例・手順・コツ）を描く。
// 枠と頭・目次・まとめ・次に読むは `LearnParts`（入門・メーカーの頁と共通）。
// 実例の写真は呼ぶ側がビルド時に選んで渡す（`examples`: 条件 id → 写真）。合う写真が無い塊は出さない。

import React from "react";
import { CheckIcon, ExclamationTriangleIcon, InformationCircleIcon } from "@heroicons/react/24/outline";
import type { Photo } from "@/lib/data/photos";
import type { Block, Chapter } from "@/lib/data/learn/chapterTypes";
import { exampleRule } from "@/lib/data/learn/cameraBasics";
import { ExampleGrid, LearnSection, LearnTable, Para, Pitfalls, PROSE } from "./LearnParts";
import { Diagram } from "./Diagrams";
import InlineText from "./InlineText";

type Callout = Extract<Block, { t: "callout" }>;
const CALLOUT = {
    tip: { label: "コツ", Icon: CheckIcon },
    warn: { label: "気をつけたい", Icon: ExclamationTriangleIcon },
    memo: { label: "補足", Icon: InformationCircleIcon },
} as const;

/** コツ・補足・注意。`joined` は、すぐ上の塊（表・手順・コツ）の下の線をそのまま使う（線を2本続けない） */
function CalloutView({ b, joined }: { b: Callout; joined: boolean }) {
    const { label, Icon } = CALLOUT[b.kind];
    return (
        <aside className={`py-4 text-base border-line-strong border-b lg:border-b-0 lg:pb-0 ${joined ? "" : "mt-6 border-t"}`} data-testid={`learn-callout-${b.kind}`}>
            <p className="m-0 flex items-center gap-2 font-semibold text-accent"><Icon aria-hidden="true" className="h-4 w-4 shrink-0" />{b.title ?? label}</p>
            <p className="m-0 mt-2 leading-6 text-text-2"><InlineText text={b.text} /></p>
        </aside>
    );
}

/** 下に線のある塊（次に続く物が、上の線を引かずに使える） */
const endsWithRule = (b?: Block) => b?.t === "table" || b?.t === "steps";

function BlockView({ b, prev, sectionId, index, examples }: {
    b: Exclude<Block, Callout>; prev?: Block; sectionId: string; index: number; examples: Map<string, Photo[]>;
}) {
    switch (b.t) {
        case "p":
            return <Para text={b.text} />;
        case "h":
            return <h3 className="m-0 mt-8 text-lg font-semibold text-white [word-break:auto-phrase]">{b.text}</h3>;
        case "list": {
            const Tag = b.ordered ? "ol" : "ul";
            return (
                <Tag className={`m-0 mt-4 flex flex-col gap-2 [word-break:auto-phrase] ${PROSE} ${b.ordered ? "list-decimal pl-[1em] [&>li]:pl-3 marker:font-semibold marker:text-accent marker:content-[counter(list-item)]" : "list-dash"}`}>
                    {b.items.map((it) => <li key={it}><InlineText text={it} /></li>)}
                </Tag>
            );
        }
        case "table":
            return <LearnTable caption={b.caption} head={b.head} rows={b.rows} />;
        case "steps":
            return (
                <ol className={`m-0 p-0 list-none text-base border-line ${endsWithRule(prev) ? "mt-4" : "mt-6 border-t"}`}>
                    {b.items.map((s, i) => (
                        <li key={s.title} className="flex gap-4 border-b border-line py-4">
                            <span aria-hidden="true" className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-sm font-semibold tabular-nums text-accent ring-1 ring-inset ring-accent">{i + 1}</span>
                            <span className="min-w-0">
                                <span className="block pt-[5px] font-semibold text-white">{s.title}</span>
                                <span className="mt-1 block leading-6 text-text-2"><InlineText text={s.text} /></span>
                            </span>
                        </li>
                    ))}
                </ol>
            );
        case "diagram":
            return <Diagram id={b.id} caption={b.caption} />;
        case "example": {
            const rule = exampleRule(b.rule);
            return <ExampleGrid id={`${sectionId}-${b.rule}-${index}`} heading={rule.heading} photos={examples.get(b.rule) ?? []} />;
        }
    }
}

export default function ChapterBody({ chapter, examples }: { chapter: Chapter; examples: Map<string, Photo[]> }) {
    return (
        <>
            {chapter.sections.map((s, i) => {
                const pitfalls = s.pitfalls ?? [];
                // 節の終わりに続くコツと「よくある失敗」は、PC で左右に並べる（読む順は変わらない）
                let tail = s.blocks.length;
                if (pitfalls.length > 0) while (tail > 0 && s.blocks[tail - 1].t === "callout") tail--;
                const pair = tail < s.blocks.length;
                const view = (b: Block, bi: number) => {
                    const prev = s.blocks[bi - 1];
                    return b.t === "callout"
                        ? <CalloutView key={bi} b={b} joined={endsWithRule(prev) || prev?.t === "callout"} />
                        : <BlockView key={bi} b={b} prev={prev} sectionId={s.id} index={bi} examples={examples} />;
                };
                const joined = endsWithRule(s.blocks[tail - 1]);
                return (
                    <LearnSection key={s.id} id={s.id} eyebrow={`${chapter.number}.${i + 1}`} title={s.title} point={s.point} testId="learn-section">
                        {s.blocks.slice(0, tail).map(view)}
                        {pair ? (
                            <div className="lg:grid lg:grid-cols-2 lg:items-start lg:gap-x-8">
                                <div>{s.blocks.slice(tail).map((b, k) => view(b, tail + k))}</div>
                                <Pitfalls items={pitfalls} ruled={!joined} />
                            </div>
                        ) : pitfalls.length > 0 && <Pitfalls items={pitfalls} />}
                    </LearnSection>
                );
            })}
        </>
    );
}
