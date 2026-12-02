"use client";

import React from "react";
import Link from "next/link";
import { ChevronRightIcon } from "@heroicons/react/24/outline";
import { ROUTES } from "../../lib/routes";
import { parseDailyQuiz, quizStorageKey, QUIZ_TIME_ZONE, type DailyQuiz } from "../../lib/utils/dailyQuiz";
import { todayIn } from "../../lib/utils/sunTimes";

// 2026-12-02（札 journey.photo-ios#796）: ホームの上段の札（`HomeTopCards`）をやめたので、「さがす」の先頭の今日の一問の札だけを
// ここに残した（ホームのスワイプ・今週のお題・観光スポットの札は、ホームの下のほうの行 `HomeMoreRows` と場所の札へ移した）。

/** 出典の1行。**真ん中を省く**——作者名（頭）を切り、ライセンス名（尾）は残す（iOS の `.truncationMode(.middle)`） */
type Credit = { head: string; tail: string };

function creditOf(c: { author: string; license?: string; text?: string } | null | undefined, en: boolean): Credit | undefined {
    return c ? { head: `${en ? "Photo: " : "写真: "}${c.text || c.author}`, tail: c.license ? ` / ${c.license}` : "" } : undefined;
}

/**
 * **今日の一問の札**（2026-11-12・デザインの案 第10章「どこに何を置くか」）。ホームの上の札から外し、「さがす」の面の先頭に置く
 * （iOS も今日の一問を探すの段へ移した）。形は前のホームの上段の札と同じ（背 116・写真 112・真鍮の眉）。
 * 一問は**見ている端末の日付で決まる**ので、中身は載ったあとに入れる。取れない日は写真なしの札のまま（空き地は作らない）
 */
export function QuizCard({ locale, testId = "search-quiz-entry" }: { locale: "ja" | "en"; testId?: string }) {
    const en = locale === "en";
    const [quiz, setQuiz] = React.useState<{ quiz: DailyQuiz; answered: boolean } | null>(null);
    React.useEffect(() => {
        const ymd = todayIn(QUIZ_TIME_ZONE);
        if (!ymd) return;
        let alive = true;
        (async () => {
            try {
                const res = await fetch(`/app/data/quiz/${ymd}.json`);
                if (!res.ok) return;
                const parsed = parseDailyQuiz(await res.json(), ymd);
                if (!alive || !parsed) return;
                let answered = false;
                try { answered = !!window.localStorage.getItem(quizStorageKey(ymd)); } catch { /* 読めなければ未回答 */ }
                setQuiz({ quiz: parsed, answered });
            } catch { /* 取れない日は写真なしの札のまま（空き地は作らない） */ }
        })();
        return () => { alive = false; };
    }, []);
    return (
        <TopCard
            href={ROUTES.QUIZ}
            testId={testId}
            eyebrow={en ? "DAILY QUIZ" : "今日の一問"}
            spoken={en ? "Daily quiz" : "今日の一問"}
            title={en ? "Where is this?" : "この写真はどこ？"}
            line={quiz?.answered
                ? (en ? "Answered. A new photo tomorrow" : "答えました。明日また新しい写真")
                : (en ? "Guess the spot from four choices" : "4つの中から撮影地を当てる")}
            detail={quiz ? creditOf({ author: quiz.quiz.photo.author, license: quiz.quiz.photo.license }, en) : undefined}
            imageUrl={quiz ? (quiz.quiz.photo.thumbUrl || quiz.quiz.photo.url) : undefined}
        />
    );
}

const CARD_FACE = "flex w-full h-[116px] rounded-2xl bg-surface ring-1 ring-inset ring-line overflow-hidden text-white hover:bg-surface-2 transition-colors focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent";

/**
 * 眉（真鍮・消える線）。英字の飾りは読み上げに出さず、日本語の名前を読ませる（iOS の `JPEyebrowLine(spoken:)`）。
 * **日本語の画面では日本語で出す**（2026-11-09 owner 承認・9人のレビュー: 最初の画面の英語の眉 11px が多かった。
 * 英語の画面だけ英字のまま）。字は同じ眉の形（SF 600・11・字間 0.14em）
 */
function Eyebrow({ text, spoken }: { text: string; spoken: string }) {
    return (
        <span className="flex items-center gap-2 min-w-0">
            <span aria-hidden="true" className="eyebrow eyebrow-line text-accent flex-1 min-w-0">{text}</span>
            <span className="sr-only">{spoken}</span>
        </span>
    );
}

function TopCard({ href, testId, eyebrow, spoken, title, line, detail, imageUrl }: {
    href: string; testId: string; eyebrow: string; spoken: string; title: string; line: string; detail?: Credit; imageUrl?: string;
}) {
    return (
        <Link href={href} prefetch={false} data-testid={testId} className={CARD_FACE} style={{ touchAction: "manipulation" }}>
            {imageUrl && (
                <span className="relative flex-shrink-0 w-[112px] self-stretch bg-surface-2" aria-hidden="true">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={imageUrl} alt="" loading="lazy" decoding="async" className="absolute inset-0 w-full h-full object-cover" />
                </span>
            )}
            <span className="min-w-0 flex-1 flex items-center gap-2 pl-4 pr-3 py-3">
                <span className="min-w-0 flex-1 flex flex-col gap-1 self-start">
                    <Eyebrow text={eyebrow} spoken={spoken} />
                    <span className="font-serif font-bold truncate" style={{ fontSize: "18px", lineHeight: "24px" }}>{title}</span>
                    <span className="text-text-2 truncate" style={{ fontSize: "12px", lineHeight: "16px" }}>{line}</span>
                    {detail && (
                        <span className="flex min-w-0 text-text-3" style={{ fontSize: "12px", lineHeight: "16px" }} data-testid="top-card-credit">
                            <span className="truncate min-w-0">{detail.head}</span>
                            {detail.tail && <span className="flex-shrink-0 whitespace-nowrap">{detail.tail}</span>}
                        </span>
                    )}
                </span>
                <ChevronRightIcon aria-hidden="true" className="flex-shrink-0 text-text-2" style={{ width: 14, height: 14, strokeWidth: 2 }} />
            </span>
        </Link>
    );
}
