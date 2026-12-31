"use client";

import React from "react";
import Link from "next/link";
import SaveSpotButton from "../components/SaveSpotButton";
import { useLocale } from "../i18n/context";
import { useToast } from "../../lib/hooks/useToast";
import { ROUTES } from "../../lib/routes";
import { track } from "../../lib/utils/analytics";
import { EN_MONTHS } from "../../lib/utils/photoDate";
import { copyToClipboard, shareUrl } from "../../lib/utils/share";
import { todayIn } from "../../lib/utils/sunTimes";
import {
    parseDailyQuiz, quizStorageKey, regionLine, QUIZ_TIME_ZONE, type DailyQuiz,
} from "../../lib/utils/dailyQuiz";
import { ArrowUpOnSquareIcon, CalendarIcon, CheckIcon, MapPinIcon, PhotoIcon, XMarkIcon } from "@heroicons/react/24/outline";
import { BTN_FILL, BTN_LINE } from "../components/buttonStyles";
import { EmptyState, ErrorState } from "../components/StateViews";
import TopicCreditLine from "../components/TopicCreditLine";
import { PAGE_BOX } from "../components/spotListShape";

/**
 * 今日の一問「この写真はどこ？」。
 *
 * ## 決まりごと
 *
 *  - **日付は日本時間**（`QUIZ_TIME_ZONE`）。全員が同じ日に同じ問題を見る。
 *    どこで開いても日本の暦日のファイルを読む
 *  - 答えは**1回だけ**。選んだものは端末に残し（日付ごと）、開き直しても結果のまま。
 *    その日の問題が差し替わっていたら（選んだものが選択肢に無い）、答えていない扱い
 *  - **順位・連続記録・正解率は出さない**（数えていない・競争の要素は足さない）
 *  - 写真の作者とライセンスは**答える前から**出す（CC の表示条件）。出典のファイル名に
 *    答えが出ることは割り切った（`lib/utils/dailyQuiz.ts` の冒頭）
 *  - 「まだ読んでいる」「その日の問題が無い」「読めなかった」を混ぜない
 */

type Load =
    | { state: "loading" }
    | { state: "none"; date: string | null }
    | { state: "failed"; date: string }
    | { state: "ready"; quiz: DailyQuiz; chosen: string | null };

function readChosen(ymd: string): string | null {
    try {
        return window.localStorage.getItem(quizStorageKey(ymd));
    } catch {
        return null;
    }
}

function writeChosen(ymd: string, spotId: string): void {
    try {
        window.localStorage.setItem(quizStorageKey(ymd), spotId);
    } catch {
        // 残せなくても答えは出す（開き直すと答えていない扱いになるだけ）
    }
}

/** "2026-10-01" → "10/1" */
function shortDate(ymd: string): string {
    const [, m, d] = ymd.split("-");
    return `${Number(m)}/${Number(d)}`;
}

/** 眉の日付「10月1日」（読み込む前は出さない） */
function eyebrowDate(ymd: string, en: boolean): string {
    const [, m, d] = ymd.split("-").map(Number);
    return en ? `${EN_MONTHS[m - 1].slice(0, 3)} ${d}` : `${m}月${d}日`;
}

export default function DailyQuizClient() {
    const { locale } = useLocale();
    const en = locale === "en";
    const { showToast } = useToast();
    const [load, setLoad] = React.useState<Load>({ state: "loading" });
    const [attempt, setAttempt] = React.useState(0);

    React.useEffect(() => {
        const ymd = todayIn(QUIZ_TIME_ZONE);
        let alive = true;
        (async () => {
            if (!ymd) {
                if (alive) setLoad({ state: "none", date: null });
                return;
            }
            try {
                const res = await fetch(`/app/data/quiz/${ymd}.json`);
                if (!alive) return;
                if (res.status === 404) {
                    setLoad({ state: "none", date: ymd });
                    return;
                }
                if (!res.ok) throw new Error(String(res.status));
                const quiz = parseDailyQuiz(await res.json(), ymd);
                if (!alive) return;
                if (!quiz) {
                    setLoad({ state: "none", date: ymd });
                    return;
                }
                const saved = readChosen(ymd);
                const chosen = saved && quiz.choices.some((c) => c.spotId === saved) ? saved : null;
                setLoad({ state: "ready", quiz, chosen });
            } catch {
                if (alive) setLoad({ state: "failed", date: ymd });
            }
        })();
        return () => {
            alive = false;
        };
    }, [attempt]);

    // **開いたまま日付をまたいだら読み直す。** ホーム画面から開く形（standalone）は
    // 夜に開いて翌朝戻っても再読み込みされないので、前日の問題が出続ける
    const shownDate = load.state === "ready" ? load.quiz.date : load.state === "loading" ? null : load.date;
    React.useEffect(() => {
        if (load.state === "loading") return;
        const onVisible = () => {
            if (document.visibilityState !== "visible") return;
            if (todayIn(QUIZ_TIME_ZONE) !== shownDate) setAttempt((n) => n + 1);
        };
        document.addEventListener("visibilitychange", onVisible);
        return () => document.removeEventListener("visibilitychange", onVisible);
    }, [load.state, shownDate]);

    // 答えたら結果の見出しへフォーカスを移す（押したボタンは押せなくなり、フォーカスが行き場を失う）。
    // 移った先が読まれる＝結果の知らせも兼ねる（別に `aria-live` を置かない）。
    // 送る位置は見出しではなく結果の全体で決める: 3つのボタンが、下のタブの上に収まる所まで
    const resultRef = React.useRef<HTMLHeadingElement>(null);
    const sectionRef = React.useRef<HTMLElement>(null);
    // 回数で持つ（真偽だと、日付をまたいで次の問題に答えたときに変化せず、フォーカスが動かない）
    const [answeredTick, setAnsweredTick] = React.useState(0);
    React.useEffect(() => {
        if (answeredTick === 0) return;
        resultRef.current?.focus({ preventScroll: true });
        const still = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
        sectionRef.current?.scrollIntoView?.({ block: "nearest", behavior: still ? "auto" : "smooth" });
    }, [answeredTick]);

    if (load.state === "loading") {
        // 事前描画で焼かれるのもこの形。写真の枠と4つの選択肢の場所を先に取る
        return (
            <main className={MAIN}>
                <div className={COLUMNS} role="status">
                    <span className="sr-only">{en ? "Loading today's question" : "今日の一問を読み込んでいます"}</span>
                    <div aria-hidden="true">
                        <div className={`${BLEED} aspect-[4/3] lg:aspect-[3/2] lg:rounded-xl bg-surface-4`} />
                        <div className="mt-3 h-3 w-[62%] lg:w-[320px] rounded-md bg-surface-4" />
                    </div>
                    <div>
                        <Question en={en} date={null} intro />
                        <div className={CHOICES} aria-hidden="true">
                            {[0, 1, 2, 3].map((i) => <div key={i} className="h-[52px] rounded-field bg-surface-4" />)}
                        </div>
                    </div>
                </div>
            </main>
        );
    }
    if (load.state === "none") {
        return (
            <NoQuestion en={en} date={load.date}>
                <EmptyState
                    className="pt-10! px-2!"
                    headingLevel={1}
                    icon={PhotoIcon}
                    title={en ? "No question for today yet" : "今日の一問は、まだありません"}
                    message={en ? "Come back a little later for a new photo." : "時間をおいて開き直すと、\n新しい写真が出ます。"}
                    action={{ label: en ? "Find photo spots" : "観光スポットを探す", href: ROUTES.SPOTS }}
                />
            </NoQuestion>
        );
    }
    if (load.state === "failed") {
        return (
            <NoQuestion en={en} date={load.date}>
                <div role="alert">
                    <ErrorState
                        className="pt-10! px-2!"
                        headingLevel={1}
                        locale={en ? "en" : "ja"}
                        title={en ? "Couldn't load today's question" : "今日の一問を読み込めませんでした"}
                        safe={en ? "If you've already answered, your answer is saved on this device." : "もう答えていれば、その答えはこの端末に残っています。"}
                        onRetry={() => { setLoad({ state: "loading" }); setAttempt((n) => n + 1); }}
                    />
                </div>
            </NoQuestion>
        );
    }

    const { quiz, chosen } = load;
    const answer = quiz.choices.find((c) => c.spotId === quiz.answer)!;
    const answered = chosen !== null;
    const correct = chosen === quiz.answer;

    const choose = (spotId: string) => {
        if (answered) return;
        writeChosen(quiz.date, spotId);
        setLoad({ state: "ready", quiz, chosen: spotId });
        setAnsweredTick((n) => n + 1);
    };

    const failedToast = (title: string) => showToast(title, "error", undefined, undefined, undefined, en ? "Please try again." : "もう一度お試しください。");
    const share = async () => {
        const url = `${window.location.origin}${ROUTES.QUIZ}`;
        const text = en
            ? `Journey Photo: Where is this? ${shortDate(quiz.date)} ${correct ? "Correct" : "Not quite"}`
            : `Journey Photo 今日の一問 ${shortDate(quiz.date)} ${correct ? "正解" : "はずれ"}`;
        // 共有シートが無い端末（PC の多く）は、**結果の文ごと**写す（URL だけだと結果が伝わらない）
        if (typeof navigator.share !== "function") {
            const ok = await copyToClipboard(`${text}\n${url}`);
            if (ok) track("share", { method: "copy", content_type: "quiz" });
            if (ok) showToast(en ? "Result copied" : "結果をコピーしました", "success");
            else failedToast(en ? "Couldn't copy" : "コピーできませんでした");
            return;
        }
        const result = await shareUrl(url, en ? "Where is this?" : "今日の一問", text, "quiz");
        if (result === "copied") {
            // 共有シートに断られて URL だけ写った——結果の文ごと写し直す
            const ok = await copyToClipboard(`${text}\n${url}`);
            showToast(ok ? (en ? "Result copied" : "結果をコピーしました") : (en ? "Link copied" : "リンクをコピーしました"), "success");
        }
        if (result === "failed") failedToast(en ? "Couldn't share" : "共有できませんでした");
    };

    const region = regionLine(answer.region);
    return (
        <main className={MAIN}>
            <div className={COLUMNS}>
                <figure className="m-0">
                    {/* 切り抜かない（写っている物が答えの手がかり）。スマホは縦長の日も 4:3 の枠に収め、選択肢の位置を動かさない */}
                    <div className={`${BLEED} flex items-center justify-center aspect-[4/3] lg:aspect-auto lg:min-h-[320px]`}>
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                            src={quiz.photo.url}
                            alt={en ? "Photo for today's question" : "今日の一問の写真"}
                            className="block w-full h-full object-contain lg:w-auto lg:h-auto lg:max-w-full lg:max-h-[560px] lg:rounded-xl"
                        />
                    </div>
                    {/* 作者・ライセンス（文面へ）・出典（CC BY / BY-SA の表示条件）。答える前から出す */}
                    <figcaption className="mt-2 lg:mt-3">
                        <TopicCreditLine en={en} credit={{ ...quiz.photo, sourceUrl: quiz.photo.pageUrl }} />
                    </figcaption>
                </figure>

                <div>
                    <Question en={en} date={quiz.date} intro={!answered} />
                    <div className={CHOICES} role="group" aria-label={en ? "Choices" : "選択肢"}>
                        {quiz.choices.map((c) => {
                            const isAnswer = c.spotId === quiz.answer;
                            const isChosen = c.spotId === chosen;
                            // **白地は正解**（iOS の `DailyQuizView`）。外したときは、選んだ行に赤い縁と「あなたの答え」。ほかは薄く
                            const look = !answered
                                ? "bg-surface-2 text-white hover:bg-surface-4 ring-1 ring-inset ring-line-strong focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent"
                                : isAnswer
                                    ? "bg-primary text-ink font-bold"
                                    : isChosen
                                        ? "bg-surface text-white font-semibold ring-2 ring-inset ring-danger"
                                        : "bg-surface text-text-3";
                            const Mark = isAnswer ? CheckIcon : XMarkIcon;
                            return (
                                <button
                                    key={c.spotId}
                                    type="button"
                                    onClick={() => choose(c.spotId)}
                                    disabled={answered}
                                    aria-pressed={answered ? isChosen : undefined}
                                    className={`flex items-center gap-3 w-full min-h-[52px] px-4 py-2 rounded-field text-left transition-colors ${look}`}
                                    style={{ fontSize: "15px", lineHeight: "22px", touchAction: "manipulation" }}
                                >
                                    <span className="flex-1 min-w-0 wrap-anywhere">{c.name}</span>
                                    {answered && (isAnswer || isChosen) && (
                                        <span className={`shrink-0 inline-flex items-center gap-1 font-semibold ${isAnswer ? "" : "text-danger"}`}
                                              style={{ fontSize: "12px", lineHeight: "16px" }}>
                                            <Mark aria-hidden="true" className="w-4 h-4" />
                                            {isAnswer ? (en ? "Answer" : "正解") : (en ? "Your answer" : "あなたの答え")}
                                        </span>
                                    )}
                                </button>
                            );
                        })}
                    </div>

                    {!answered && (
                        <p className="m-0 mt-4 lg:mt-6 flex items-center gap-2 text-text-3" style={{ fontSize: "13px", lineHeight: "18px" }}>
                            <CalendarIcon aria-hidden="true" className="w-4 h-4 shrink-0" />
                            {en ? "A new photo every day." : "写真は毎日替わります。"}
                        </p>
                    )}

                    {answered && (
                        <section ref={sectionRef} className="mt-6 rounded-2xl bg-surface p-4 ring-1 ring-inset ring-line" data-testid="quiz-result"
                                 style={{ scrollMarginTop: "80px", scrollMarginBottom: "calc(var(--bottom-bar-h, 0px) + var(--mini-player-h, 0px) + 16px)" }}>
                            {/* 本物の見出し（フォーカスが移った先として「見出し」と読まれる）。
                                `focus:outline-hidden`＝ハイコントラスト表示では輪が残る。`focus:` を外すと常に枠が出る（`chipStyles.test.ts` の決まり） */}
                            <h2 ref={resultRef} tabIndex={-1} className="m-0 eyebrow eyebrow-line text-accent focus:outline-hidden">
                                {/* 答えたらここへフォーカスが移る＝読み上げはここで1回。名前まで読ませる
                                    （読み上げ用の領域を別に置くと、同じことを2回聞くことになる） */}
                                <span>
                                    {correct ? (en ? "Correct" : "正解です") : (en ? "Not quite. The answer is" : "残念、正解はこちら")}
                                    {/* 親の `uppercase` を継がない（英語の名前を1文字ずつ読まれないように） */}
                                    <span className="sr-only normal-case">{en ? `: ${answer.name}` : `。${answer.name}`}</span>
                                </span>
                            </h2>
                            <p className="m-0 mt-2 font-serif font-bold text-white text-balance wrap-anywhere [word-break:auto-phrase]" style={{ fontSize: "22px", lineHeight: "28px" }}>
                                {answer.name}
                            </p>
                            {region && (
                                <p className="m-0 mt-1 flex items-center gap-1.5 text-text-2" style={{ fontSize: "13px", lineHeight: "18px" }}>
                                    <MapPinIcon aria-hidden="true" className="w-4 h-4 shrink-0" />{region}
                                </p>
                            )}
                            <div className="mt-4 flex gap-2">
                                <Link href={`/spots/${answer.slug}`} prefetch={false}
                                      className={`flex min-w-0 flex-1 items-center justify-center text-center ${BTN_FILL} bg-primary text-ink hover:brightness-110 transition focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-bg`}>
                                    {en ? "See photo spot" : "観光スポットを見る"}
                                </Link>
                                <button type="button" onClick={share} aria-label={en ? "Share result" : "結果を共有する"}
                                        className={`flex flex-none min-h-[50px]! items-center justify-center gap-2 ${BTN_LINE} hover:bg-white/5 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent`}
                                        style={{ touchAction: "manipulation" }}>
                                    <ArrowUpOnSquareIcon aria-hidden="true" className="w-5 h-5" />
                                    {en ? "Share" : "共有"}
                                </button>
                            </div>
                            <div className="mt-2">
                                <SaveSpotButton slug={answer.slug} name={answer.name} locale={en ? "en" : "ja"} kind="spot" variant="primary" tone="line" />
                            </div>
                            <p className="m-0 mt-4 text-center text-text-3" style={{ fontSize: "13px", lineHeight: "18px" }}>
                                {en ? "A new photo tomorrow." : "明日また、新しい写真が出ます。"}
                            </p>
                        </section>
                    )}
                </div>
            </div>
        </main>
    );
}

const MAIN = `bg-bg text-white ${PAGE_BOX} pb-8 lg:pt-16`;
/** PC は写真を左、問いを右の 400 に並べる。スマホは写真、問いの順 */
const COLUMNS = "lg:grid lg:grid-cols-[minmax(0,1fr)_400px] lg:gap-10 lg:items-start";
/** スマホの写真は端から端 */
const BLEED = "-mx-4 sm:-mx-6 lg:mx-0";
const CHOICES = "mt-4 lg:mt-6 grid gap-2 lg:gap-3";

function Eyebrow({ en, date }: { en: boolean; date: string | null }) {
    return (
        <>
            <span>{en ? "Today's question" : "今日の一問"}</span>
            {date && <> <span className="tracking-[.04em]">{eyebrowDate(date, en)}</span></>}
        </>
    );
}

/** 頁の題（眉と問いで1つの見出し）と、答え方の一文 */
function Question({ en, date, intro }: { en: boolean; date: string | null; intro: boolean }) {
    return (
        <>
            <h1 className="m-0 mt-5 lg:mt-0">
                <span className="eyebrow eyebrow-line text-accent"><Eyebrow en={en} date={date} /></span>{" "}
                <span className="block mt-2 lg:mt-3 font-serif font-bold text-[32px] leading-[38px] lg:text-[40px] lg:leading-[48px]">
                    {en ? "Where is this?" : "この写真はどこ？"}
                </span>
            </h1>
            {intro && (
                <p className="m-0 mt-2 text-text-2 whitespace-pre-line" style={{ fontSize: "15px", lineHeight: "22px" }}>
                    {en ? "Pick one to see the answer right away.\nYou can answer once." : "1つ選ぶと、すぐに正解が分かります。\n答えられるのは1回です。"}
                </p>
            )}
        </>
    );
}

/** 問いを出せない日。眉と日付だけを上に残し、題は状態の見出しが持つ */
function NoQuestion({ en, date, children }: { en: boolean; date: string | null; children: React.ReactNode }) {
    return (
        <main className={`${MAIN} pt-6`}>
            <p className="m-0 eyebrow eyebrow-line text-accent"><Eyebrow en={en} date={date} /></p>
            {children}
        </main>
    );
}
