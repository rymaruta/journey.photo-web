"use client";

// app/learn/_parts/QuizBlock.tsx
//
// **章の終わりの確認クイズ**（2026-11-04。2026-12-26 の板 Learn 15・16）。選ぶとその場で正誤と理由が出る。
// 動く前（書き出しの HTML・JavaScript なし）は、選ぶ文の一覧と、閉じた「答えと解説を見る」。
// 答えの文は HTML に残り、`<details>` なので JavaScript なしでも開ける。
// 色だけで正誤を伝えない（右に「正解」「選んだ答え」と印）。点数は記録しない（端末にも送らない）。

import React from "react";
import { CheckIcon, ChevronDownIcon, XMarkIcon } from "@heroicons/react/24/outline";
import { useHydrated } from "@/lib/hooks/useHydrated";
import type { QuizItem } from "@/lib/data/learn/chapterTypes";

const CHOICE = "flex w-full min-h-12 items-center gap-3 rounded-field px-4 py-2.5 text-left ring-1 ring-inset focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent";

function Choice({ text, state, mine, onPick }: { text: string; state: "open" | "right" | "wrong" | "rest"; mine: boolean; onPick: () => void }) {
    const look = {
        open: "bg-surface-2 ring-line text-white hover:bg-surface-4 transition-colors",
        right: "bg-accent-soft ring-accent text-white font-semibold",
        wrong: "bg-surface-2 ring-danger text-white",
        rest: "ring-line text-text-3",
    }[state];
    return (
        <button type="button" disabled={state !== "open"} aria-pressed={mine} onClick={onPick} className={`${CHOICE} ${look}`} style={{ touchAction: "manipulation" }}>
            <span className="min-w-0 flex-1 [word-break:auto-phrase]">{text}</span>
            {state === "right" && <span className="inline-flex shrink-0 items-center gap-1 text-xs font-semibold text-accent"><CheckIcon aria-hidden="true" className="h-4 w-4" />正解</span>}
            {state === "wrong" && <span className="inline-flex shrink-0 items-center gap-1 text-xs font-semibold text-danger"><XMarkIcon aria-hidden="true" className="h-4 w-4" />選んだ答え</span>}
        </button>
    );
}

export default function QuizBlock({ items }: { items: QuizItem[] }) {
    const [picked, setPicked] = React.useState<Record<number, number>>({});
    const ready = useHydrated();
    const answered = Object.keys(picked).length;
    const score = items.filter((q, i) => picked[i] === q.answer).length;
    return (
        <>
            <div className="mt-3 grid gap-3 text-base lg:mt-4 lg:grid-cols-2 lg:gap-5" data-testid="learn-quiz">
                {items.map((q, qi) => {
                    const choice = picked[qi];
                    const wide = items.length % 2 === 1 && qi === items.length - 1;
                    return (
                        <fieldset key={q.q} aria-labelledby={`quiz-${qi}`} className={`m-0 min-w-0 rounded-2xl border-0 bg-surface p-4 ring-1 ring-inset ring-line lg:p-5 ${wide ? "lg:col-span-2" : ""}`}>
                            <p id={`quiz-${qi}`} className="m-0 flex gap-3 font-semibold leading-6 text-white">
                                <span className="tabular-nums text-accent">Q{qi + 1}</span><span className="min-w-0 [word-break:auto-phrase]">{q.q}</span>
                            </p>
                            {/* 動く前の行と「答えと解説を見る」は、足した高さが動いた後のボタンの並びと同じ（4択。下の内容が動かない） */}
                            {ready ? (
                                <ul className={`m-0 mt-4 p-0 list-none grid gap-2 ${wide ? "lg:grid-cols-2" : ""}`}>
                                    {q.choices.map((c, ci) => (
                                        <li key={c}>
                                            <Choice text={c} mine={choice === ci} onPick={() => setPicked((p) => ({ ...p, [qi]: ci }))}
                                                    state={choice === undefined ? "open" : ci === q.answer ? "right" : ci === choice ? "wrong" : "rest"} />
                                        </li>
                                    ))}
                                </ul>
                            ) : (
                                <>
                                    <ol className={`m-0 mt-3 p-0 list-none border-t border-line text-text-2 ${wide ? "lg:grid lg:grid-cols-2 lg:gap-x-5" : ""}`}>
                                        {q.choices.map((c, ci) => (
                                            <li key={c} className={`flex min-h-[44px] items-center gap-3 border-b border-line py-1 ${wide ? "lg:min-h-[34px]" : ""}`}>
                                                <span className="w-3.5 shrink-0 tabular-nums text-text-3">{ci + 1}</span>{c}
                                            </li>
                                        ))}
                                    </ol>
                                    <details className="group">
                                        <summary className="flex min-h-[44px] cursor-pointer list-none items-center justify-between gap-3 rounded font-semibold text-accent [&::-webkit-details-marker]:hidden focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent">
                                            答えと解説を見る<ChevronDownIcon aria-hidden="true" className="h-4 w-4 shrink-0 transition-transform group-open:rotate-180 motion-reduce:transition-none" />
                                        </summary>
                                        <p className="m-0 font-semibold text-white"><span className="mr-3 tabular-nums">{q.answer + 1}</span>{q.choices[q.answer]}</p>
                                        <p className="m-0 mt-1 text-sm leading-[22px] text-text-2" data-testid="learn-quiz-answer">{q.why}</p>
                                    </details>
                                </>
                            )}
                            {choice !== undefined && (
                                <p className="m-0 mt-4 leading-6 text-text-2" data-testid="learn-quiz-why">
                                    <span className="mr-3 font-semibold text-accent">解説</span>{q.why}
                                </p>
                            )}
                        </fieldset>
                    );
                })}
            </div>
            {answered === items.length && (
                <p className="m-0 mt-3 lg:mt-5 rounded-2xl bg-surface p-4 lg:px-5 text-lg font-semibold text-white ring-1 ring-inset ring-line" role="status" data-testid="learn-quiz-score">
                    {items.length} 問中 {score} 問正解
                </p>
            )}
        </>
    );
}
