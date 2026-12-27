"use client";

import React from "react";
import Link from "next/link";
import { ChevronRightIcon } from "@heroicons/react/24/outline";
import SectionHead from "./SectionHead";
import SpotPhoto, { usePhotoFailed } from "./SpotPhoto";
import { BTN_LINE } from "./buttonStyles";
import { ROUTES } from "../../lib/routes";
import { parseDailyQuiz, quizStorageKey, QUIZ_TIME_ZONE, type DailyQuiz } from "../../lib/utils/dailyQuiz";
import { todayIn } from "../../lib/utils/sunTimes";

/** 出典の1行。**真ん中を省く**——作者名（頭）を切り、ライセンス名（尾）は残す（iOS の `.truncationMode(.middle)`） */
type Credit = { head: string; tail: string };

function creditOf(c: { author: string; license?: string; text?: string } | null | undefined, en: boolean): Credit | undefined {
    return c ? { head: `${en ? "Photo: " : "写真: "}${c.text || c.author}`, tail: c.license ? ` / ${c.license}` : "" } : undefined;
}

/** 索引の小さい版は絶対の URL で入っているので、同じサイトの場所に直す（札用の版と選び分けられる・`SpotPhoto`） */
const localThumb = (url: string) => url.replace(/^https?:\/\/[^/]+(?=\/images\/spots\/)/, "");

/** 写真の枠。スマホは札の左の 112、PC は右の列いっぱいの 3:2（中身 1120 で 357） */
const QUIZ_SIZES = "(max-width:63.99rem) 112px, (max-width:73.99rem) calc(33.33vw - 38px), 357px";

/**
 * **今日の一問**（「探す」・2026-12-26 の板 Search_top）。行き先は `/q`。
 *
 *   スマホ  横に長い札（左に写真 112、右に眉、題、ひとこと、出典）
 *   PC      撮影地の右の列。見出しの下に写真を 3:2 で大きく、その下にひとことと出典、「答える」
 *
 * 一問は**見ている端末の日付で決まる**ので、中身は載ったあとに入れる。PC は届くまで同じ大きさの面を置き（下が動かない）、
 * 取れない日は写真なしの形にする（空き地は作らない）。**同じ中身を2度描かず、幅で並べ替える**（写真を2枚読まない）
 */
export function QuizCard({ locale, testId = "search-quiz-entry" }: { locale: "ja" | "en"; testId?: string }) {
    const en = locale === "en";
    const [quiz, setQuiz] = React.useState<{ quiz: DailyQuiz; answered: boolean } | "none" | null>(null);
    React.useEffect(() => {
        const ymd = todayIn(QUIZ_TIME_ZONE);
        let alive = true;
        (async () => {
            let next: { quiz: DailyQuiz; answered: boolean } | "none" = "none";
            try {
                const res = ymd ? await fetch(`/app/data/quiz/${ymd}.json`) : null;
                const parsed = res?.ok && ymd ? parseDailyQuiz(await res.json(), ymd) : null;
                if (parsed && ymd) {
                    let answered = false;
                    try { answered = !!window.localStorage.getItem(quizStorageKey(ymd)); } catch { /* 読めなければ未回答 */ }
                    next = { quiz: parsed, answered };
                }
            } catch { /* 取れない日は写真なしの形 */ }
            if (alive) setQuiz(next);
        })();
        return () => { alive = false; };
    }, []);

    const today = quiz && quiz !== "none" ? quiz : null;
    const photo = today?.quiz.photo;
    const src = photo ? localThumb(photo.thumbUrl || photo.url) : undefined;
    const [failed, onFail] = usePhotoFailed(src);
    const credit = photo && !failed ? creditOf({ author: photo.author, license: photo.license }, en) : undefined;
    const eyebrow = en ? "Daily quiz" : "今日の一問";
    const title = en ? "Where is this?" : "この写真はどこ？";
    const showPhoto = !!src && !failed;
    return (
        <section aria-labelledby="search-quiz-title">
            <div className="hidden lg:block">
                <SectionHead id="search-quiz-title" eyebrow={eyebrow} title={title} testId="search-quiz-head" className="mb-4" />
            </div>
            <Link href={ROUTES.QUIZ} prefetch={false} data-testid={testId}
                  className="group flex items-stretch rounded-xl bg-surface ring-1 ring-inset ring-line overflow-hidden text-white no-underline max-lg:hover:bg-surface-2 transition-colors focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent lg:block lg:bg-transparent lg:ring-0 lg:overflow-visible"
                  style={{ touchAction: "manipulation" }}>
                {(showPhoto || quiz === null) && (
                    <span className={`relative flex-none w-[112px] min-h-[112px] overflow-hidden bg-surface-4 lg:block lg:w-full lg:min-h-0 lg:aspect-[3/2] lg:rounded-xl ${showPhoto ? "block" : "hidden"}`}>
                        {showPhoto && <SpotPhoto src={src} sizes={QUIZ_SIZES} cell={1.5} onFail={onFail} />}
                    </span>
                )}
                <span className="min-w-0 flex-1 flex items-center gap-3 py-3 pl-4 pr-3 lg:p-0 lg:mt-3 lg:justify-between">
                    <span className="min-w-0 flex-1 flex flex-col gap-0.5">
                        <span className="lg:hidden eyebrow text-accent">{eyebrow}</span>
                        <span className="lg:hidden font-serif font-bold mt-0.5" style={{ fontSize: "17px", lineHeight: "24px" }}>{title}</span>
                        <span className="text-text-2 text-[13px] leading-[18px] lg:text-white lg:text-[15px] lg:leading-[22px]">
                            {today?.answered
                                ? (en ? "Answered. A new photo tomorrow" : "答えました。明日また新しい写真")
                                : (en ? "Guess the spot from four choices" : "4つの中から撮影地を当てる")}
                        </span>
                        {credit && (
                            <span className="flex min-w-0 text-text-3" style={{ fontSize: "12px", lineHeight: "16px" }} data-testid="top-card-credit">
                                <span className="truncate min-w-0">{credit.head}</span>
                                {credit.tail && <span className="flex-shrink-0 whitespace-pre">{credit.tail}</span>}
                            </span>
                        )}
                    </span>
                    <ChevronRightIcon aria-hidden="true" className="lg:hidden flex-none text-text-3" style={{ width: 16, height: 16 }} />
                    <span className={`hidden lg:inline-flex flex-none items-center gap-2 ${BTN_LINE} group-hover:bg-white/10 transition-colors`} data-testid="search-quiz-go">
                        {today?.answered ? (en ? "See the answer" : "答えを見る") : (en ? "Answer" : "答える")}
                        <ChevronRightIcon aria-hidden="true" style={{ width: 20, height: 20 }} />
                    </span>
                </span>
            </Link>
        </section>
    );
}
