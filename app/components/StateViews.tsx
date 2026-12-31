"use client";

import React, { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ArrowPathIcon, ExclamationTriangleIcon } from "@heroicons/react/24/outline";
import { BTN_FILL, BTN_LINE, INLINE_BTN, INLINE_BTN_STYLE } from "./buttonStyles";
import OfflineIcon from "./OfflineIcon";
import { useOffline } from "../../lib/hooks/useOffline";

/**
 * **空、失敗、読み込み中を1つの形に**（板 Errors_empty / Errors_failed / Errors_loading・2026-12-26）。
 *
 *     失敗        灰の三角 40 → 明朝 20「（何）を読み込めませんでした」→ 13 の説明（何が無事か）→ 44 の線の「もう一度読み込む」
 *     空          真鍮の印 40 → 明朝 20「まだ〜がありません」→ 13 の説明（〜すると、〜します）→ 一手（真鍮の塗りに墨の字）
 *     読み込み中  中身と同じ形の灰の骨組み。0.3 秒より早く読めたら出さない。光は流さない
 *
 *     圏外        失敗と同じ並びで、印を電波に、見出しを「電波が届いていません」に替える（端末が圏外と言っているときだけ）
 *
 * - 三角は**灰**（text-3）。赤にしない——読めないのは見ている人の誤りではない。空の印に三角は使わない
 * - 空の一手は「写真の無い画面の主ボタン」＝真鍮の塗り（accent-fill）に墨（白の字は 2.81:1 で読めない）
 * - 説明の文の中の「\n」は改行になる（言葉の途中で折らず、板と同じ所で折る）
 * - 区画の中では `compact`: 印を出さず、1行と小さいボタン
 */

type StateIcon = React.ComponentType<React.SVGProps<SVGSVGElement>>;

/** 状態の印（40・線 1.4）。空は真鍮、失敗と圏外は灰 */
export function StateMark({ icon: Icon, tone }: { icon: StateIcon; tone: "accent" | "muted" }) {
    return <Icon aria-hidden="true" className={tone === "accent" ? "text-accent" : "text-text-3"} strokeWidth={1.4}
                 style={{ width: "40px", height: "40px" }} />;
}

/** 状態の見出し（明朝 20・白）。見出しの段は呼ぶ側の文脈で決まる */
export function StateTitle({ text, level = 3 }: { text: string; level?: number }) {
    const look = {
        className: "m-0 font-serif font-bold text-white text-balance whitespace-pre-line [word-break:auto-phrase]",
        style: { fontSize: "20px", lineHeight: "26px" },
    };
    // 頁の見出しを兼ねるとき（404、写真が見つからない）は本物の h1 で出す
    return level === 1 ? <h1 {...look}>{text}</h1> : <p role="heading" aria-level={level} {...look}>{text}</p>;
}

/** 状態の説明（13・text-2・折り返す） */
export function StateMessage({ children }: { children: React.ReactNode }) {
    return (
        <p className="m-0 text-text-2 break-words whitespace-pre-line text-balance [word-break:auto-phrase]"
           style={{ fontSize: "13px", lineHeight: "20px" }}>
            {children}
        </p>
    );
}

/** 上下 56・左右 24・幅 420 まで・間 12（板 `.state`） */
export const STATE_LAYOUT = "flex flex-col items-center justify-center gap-3 text-center w-full max-w-[420px] mx-auto px-6 py-14";

export type StateAction =
    | { label: string; href: string; onClick?: (e: React.MouseEvent<HTMLAnchorElement>) => void }
    | { label: string; onClick: () => void; href?: undefined };

/**
 * 空の一手（写真の無い画面の主ボタン＝真鍮の塗り＋墨・**高さ 50**・`BTN_FILL`）。
 * 2026-10-30 束 0b C7・C17: 以前は 44 の独自の形。ボタンは主 50・副 44 の2種類だけ（iOS `JPHeight`）
 */
export const STATE_ACTION_CLASS =
    `inline-flex items-center justify-center ${BTN_FILL} bg-accent-fill text-ink hover:brightness-110 transition focus:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-bg`;
/** 失敗の「もう一度読み込む」（副ボタン 44・白14%の線・`BTN_LINE`） */
export const STATE_RETRY_CLASS =
    `inline-flex items-center justify-center gap-2 ${BTN_LINE} hover:bg-white/10 transition-colors aria-disabled:opacity-50 aria-disabled:cursor-default focus:outline-none focus-visible:ring-2 focus-visible:ring-accent`;
/** 帯と区画の中の小さい線のボタン（見た目 36・当たり 44） */
export const RETRY_INLINE_CLASS =
    `${INLINE_BTN} gap-1.5 flex-shrink-0 ring-1 ring-inset ring-line-strong text-white hover:bg-white/10 aria-disabled:opacity-50 aria-disabled:cursor-default`;

export const RETRY_LABEL = { ja: "もう一度読み込む", en: "Reload" } as const;
/** 失敗の説明の頭。後ろに「何が無事か」を1つ続ける */
export const OFFLINE_TITLE = { ja: "電波が届いていません", en: "You're offline" } as const;
const MAYBE_NETWORK = { ja: "一時的な通信の問題かもしれません。", en: "This may be a temporary connection problem." } as const;

/**
 * 「もう一度読み込む」。**読み直している間は、同じ言葉のまま押せなくし、輪の印を前に足す**
 * （続けて押すと古い答えが新しい答えを上書きする）。`onRetry` が Promise を返せば、終わるまで自分で待つ。
 * `disabled` ではなく `aria-disabled`——押した人のフォーカスを失わせない
 */
export function RetryButton({ onRetry, busy = false, locale = "ja", inline = false, testId, className = "" }: {
    onRetry: () => unknown;
    busy?: boolean;
    locale?: "ja" | "en";
    inline?: boolean;
    testId?: string;
    className?: string;
}) {
    const [waiting, setWaiting] = useState(false);
    const alive = useRef(true);
    useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
    const off = busy || waiting;
    const press = () => {
        if (off) return;
        const r = onRetry();
        if (!(r instanceof Promise)) return;
        setWaiting(true);
        const done = () => { if (alive.current) setWaiting(false); };
        r.then(done, done);
    };
    return (
        <button type="button" onClick={press} aria-disabled={off || undefined} data-testid={testId}
                className={`${inline ? RETRY_INLINE_CLASS : STATE_RETRY_CLASS} ${className}`}
                style={inline ? { ...INLINE_BTN_STYLE, touchAction: "manipulation" } : { touchAction: "manipulation" }}>
            {off && <ArrowPathIcon aria-hidden="true" className="motion-safe:animate-spin" style={{ width: inline ? 14 : 16, height: inline ? 14 : 16 }} />}
            {RETRY_LABEL[locale]}
        </button>
    );
}

export function EmptyState({ title, message, action, secondaryAction, icon, headingLevel, compact = false, lineAction, className = "", testId = "state-empty" }: {
    /** 「まだ〜がありません」。`compact` のときだけ省ける */
    title?: string;
    /** 「〜すると、〜します」。区画の中（`compact`）では、ここに1行で書く */
    message?: React.ReactNode;
    action?: StateAction;
    /**
     * 主ボタンの下の、控えめな文字のリンク（ログインのお願いの「ログインする」。主は「新規登録する」・札 journey.photo-ios#630）。
     * 字は text-2 の 13、当たりは 44
     */
    secondaryAction?: { label: string; href: string };
    /** 画面の手がかりの絵。三角は使わない——0件は失敗ではない */
    icon?: StateIcon;
    headingLevel?: number;
    /** ボタンを線の形にして、この印を付ける（`true` なら印なし。同じ画面にもう主の操作の塗りがあるとき。ホームの写真の区画） */
    lineAction?: StateIcon | true;
    /** 区画の中の小さな空（すぐ下に入力欄があるとき）。印もボタンも出さず1行だけ */
    compact?: boolean;
    className?: string;
    testId?: string;
}) {
    const LineIcon = lineAction === true ? null : lineAction;
    if (compact) {
        return <p className={`m-0 pt-2 pb-4 text-sm text-text-2 ${className}`} data-testid={testId}>{message}</p>;
    }
    return (
        <div className={`${STATE_LAYOUT} ${className}`} data-testid={testId}>
            {icon && <StateMark icon={icon} tone="accent" />}
            {title && <StateTitle text={title} level={headingLevel} />}
            {message && <StateMessage>{message}</StateMessage>}
            {action && (action.href !== undefined ? (
                <Link href={action.href} prefetch={false} onClick={action.onClick} className={`mt-2 ${lineAction ? STATE_RETRY_CLASS : STATE_ACTION_CLASS}`}
                      style={{ touchAction: "manipulation" }}>
                    {LineIcon && <LineIcon aria-hidden="true" className="shrink-0" style={{ width: 20, height: 20 }} />}
                    {action.label}
                </Link>
            ) : (
                <button type="button" onClick={action.onClick} className={`mt-2 ${lineAction ? STATE_RETRY_CLASS : STATE_ACTION_CLASS}`}
                        style={{ touchAction: "manipulation" }}>
                    {LineIcon && <LineIcon aria-hidden="true" className="shrink-0" style={{ width: 20, height: 20 }} />}
                    {action.label}
                </button>
            ))}
            {secondaryAction && (
                <Link href={secondaryAction.href} prefetch={false} data-testid={`${testId}-secondary`}
                      className="inline-flex items-center justify-center text-text-2 no-underline hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                      style={{ minHeight: 44, minWidth: 44, fontSize: "13px", touchAction: "manipulation" }}>
                    {secondaryAction.label}
                </Link>
            )}
        </div>
    );
}

export function ErrorState({ title, safe, message, onRetry, busy = false, locale = "ja", compact = false, className = "", testId = "state-error", headingLevel }: {
    /** 「（何）を読み込めませんでした」。何が読めなかったかを必ず言う（句点は付けない。「\n」で折る所を決められる） */
    title: string;
    /** 何が無事か（「写真が消えたわけではありません。」）。説明の頭は共通の文 */
    safe?: string;
    /** 説明を丸ごと決めるとき（通信のせいではない、など） */
    message?: React.ReactNode;
    /** 見出しの段（画面の題になるときは 1） */
    headingLevel?: number;
    /** 無ければ「もう一度読み込む」を出さない（勝手に取り直す画面など） */
    onRetry?: () => unknown;
    /** 読み直している最中（呼ぶ側が知っているとき）。`onRetry` が Promise を返すなら要らない */
    busy?: boolean;
    locale?: "ja" | "en";
    /** 区画の中（頁のほかの所は読めている）。印を出さず、1行と小さいボタン */
    compact?: boolean;
    className?: string;
    testId?: string;
}) {
    const offline = useOffline();
    const oneLine = title.replace(/\n/g, locale === "en" ? " " : "");
    if (compact) {
        const stop = locale === "en" ? "." : "。";
        return (
            <div className={`flex items-center justify-between gap-3 py-2 ${className}`} data-testid={testId}>
                <p className="m-0 flex-1 min-w-0 text-sm text-text-2">{oneLine}{stop}{safe && locale === "en" ? " " : ""}{safe}</p>
                {onRetry && <RetryButton onRetry={onRetry} busy={busy} locale={locale} inline />}
            </div>
        );
    }
    return (
        <div className={`${STATE_LAYOUT} ${className}`} data-testid={testId}>
            <StateMark icon={offline ? OfflineIcon : ExclamationTriangleIcon} tone="muted" />
            <StateTitle text={offline ? OFFLINE_TITLE[locale] : title} level={headingLevel} />
            <StateMessage>
                {offline
                    ? [`${oneLine}${locale === "en" ? "." : "。"}`, safe].filter(Boolean).join("\n")
                    : message ?? [MAYBE_NETWORK[locale], safe].filter(Boolean).join("\n")}
            </StateMessage>
            {onRetry && <RetryButton onRetry={onRetry} busy={busy} locale={locale} className="mt-2" />}
        </div>
    );
}

/** 骨組みを出すまで待つ時間（ms）。これより早く読めたら何も出さない（ちらつかせない） */
export const LOADING_REVEAL_MS = 300;

const BONE = "bg-surface-4";
/** 字の代わりの線。上が 14、下が 12（板 `.sk.t`） */
const Bar = ({ w, h = 14 }: { w: string; h?: number }) => <div className={`${BONE} rounded-sm`} style={{ width: w, height: h }} />;
const Lines = ({ a, b, className = "" }: { a: string; b: string; className?: string }) => (
    <div className={`flex flex-col gap-2 ${className}`}><Bar w={a} /><Bar w={b} h={12} /></div>
);

/** 絵と2行の並び。人は丸い 44、場所は 56 の角丸。`pill` は行の右のフォローのボタン */
function RowBones({ picture, pill = false }: { picture: "person" | "place"; pill?: boolean }) {
    return (
        <div className="flex flex-col divide-y divide-line">
            {[0, 1, 2].map((i) => (
                <div key={i} className="flex items-center gap-3 py-2" style={{ minHeight: pill ? 64 : 56 }}>
                    <div className={`${BONE} flex-shrink-0 ${picture === "person" ? "w-[44px] h-[44px] rounded-full" : "w-[56px] h-[56px] rounded-lg"}`} />
                    <Lines a="60%" b="36%" className="flex-1" />
                    {pill && <div className={`${BONE} h-[36px] w-[108px] flex-shrink-0 rounded-full`} />}
                </div>
            ))}
        </div>
    );
}

function Bones({ kind }: { kind: LoadingKind }) {
    switch (kind) {
        case "grid":
            return (
                <div className="grid grid-cols-3 gap-1">
                    {Array.from({ length: 6 }, (_, i) => <div key={i} className={`${BONE} aspect-square rounded-md`} />)}
                </div>
            );
        case "photos":
            // 大きい1枚と2列（768px 以上は左に正方形、右に2列）
            return (
                <div className="grid grid-cols-2 md:grid-cols-4 gap-[10px] -mx-[6px] md:mx-0">
                    <div className={`${BONE} col-span-2 md:row-span-2 aspect-[16/10] md:aspect-square rounded-xl`} />
                    {[0, 1].map((i) => <div key={i} className={`${BONE} aspect-square rounded-xl`} />)}
                </div>
            );
        case "columns":
            // 縦横の比がまちまちの写真（`PhotoColumns` の `detail`）: 写真と、下の3行（題、分類と撮影地、名前といいね）。
            // スマホは端から端の1枚と2列、PC は4列
            return (
                <div className="grid grid-cols-2 lg:grid-cols-4 items-start gap-x-3 gap-y-5 lg:gap-x-5 lg:gap-y-7">
                    {["aspect-[4/3]", "aspect-[4/3]", "aspect-[3/2]", "aspect-[4/3]"].map((shape, i) => (
                        <div key={i} className={i === 0 ? "col-span-2 lg:col-span-1" : i === 3 ? "hidden lg:block" : ""}>
                            <div className={`${BONE} ${shape} ${i === 0 ? "-mx-4 sm:-mx-6 lg:mx-0 lg:rounded-xl" : "rounded-xl"}`} />
                            <div className="h-6 mt-2 flex items-center"><Bar w="72%" h={16} /></div>
                            <div className="h-4 mt-1 flex items-center"><Bar w="58%" /></div>
                            <div className="h-4 mt-1 flex items-center"><Bar w="44%" /></div>
                        </div>
                    ))}
                </div>
            );
        case "people":
            return <RowBones picture="person" />;
        case "users":
            return <RowBones picture="person" pill />;
        case "places":
            return <RowBones picture="place" />;
        case "wants":
            // 行きたい場所: 「地図で見る」と「旅行プランを作る」の場所（スマホ）→ 72 の行に写真 56 と「外す」。PC は写真の札4列
            return (
                <>
                    <div className={`${BONE} h-[50px] rounded-full lg:hidden`} />
                    <div className="mt-2 mb-3 h-[44px] flex items-center justify-center lg:hidden"><Bar w="116px" h={12} /></div>
                    <div className="border-t border-line lg:border-t-0 lg:grid lg:grid-cols-4 lg:gap-x-6 lg:gap-y-8">
                        {[0, 1, 2, 3].map((i) => (
                            <div key={i} className="flex items-center gap-3 min-h-[72px] py-2 border-b border-line lg:border-b-0 lg:flex-wrap lg:gap-y-3.5 lg:py-0">
                                <div className={`${BONE} flex-none w-[56px] h-[56px] rounded-lg lg:w-full lg:h-auto lg:aspect-[3/2] lg:rounded-xl`} />
                                <Lines a="58%" b="36%" className="flex-1" />
                                <div className={`${BONE} flex-none w-[56px] h-[36px] rounded-full`} />
                            </div>
                        ))}
                    </div>
                </>
            );
        case "photo":
            // 写真1枚の頁: 写真（スマホは端から端）→ 印だけの操作の1行 → 題 → 撮影地 → 説明 → 人の行。PC は右の列に文
            return (
                <div className="lg:grid lg:grid-cols-[minmax(0,1fr)_360px] lg:gap-10">
                    <div>
                        <div className={`${BONE} -mx-4 lg:mx-0 aspect-[4/3] lg:rounded-xl`} />
                        <div className="mt-1 flex h-[44px] items-center gap-6 lg:mt-2" data-testid="photo-bones-actions">
                            {[0, 1, 2, 3].map((i) => <div key={i} className={`${BONE} h-6 w-6 rounded-full ${i === 2 ? "ml-auto" : ""}`} />)}
                        </div>
                    </div>
                    <div className="pt-3 lg:pt-0">
                        <Bar w="62%" h={28} />
                        <div className="mt-[14px]"><Bar w="44%" /></div>
                        <div className="mt-[22px]"><Bar w="100%" /></div>
                        <div className="mt-3"><Bar w="100%" /></div>
                        <div className="mt-3"><Bar w="56%" /></div>
                        <div className="flex items-center gap-3 mt-6">
                            <div className={`${BONE} w-[40px] h-[40px] rounded-full flex-shrink-0`} />
                            <Lines a="96px" b="72px" className="flex-1" />
                            <div className={`${BONE} w-[96px] h-[36px] rounded-full flex-shrink-0`} />
                        </div>
                    </div>
                </div>
            );
        case "book":
            // 旅の一冊: 表紙 → 題 → 日付 → 数3つ
            return (
                <div className="lg:grid lg:grid-cols-[minmax(0,1fr)_360px] lg:gap-10">
                    <div className={`${BONE} aspect-[4/3] rounded-xl`} />
                    <div className="pt-5 lg:pt-0">
                        <Bar w="70%" h={28} />
                        <div className="mt-3"><Bar w="44%" /></div>
                        <div className="mt-5 flex gap-2">
                            {[0, 1, 2].map((i) => <div key={i} className={`${BONE} h-[44px] flex-1 rounded-sm`} />)}
                        </div>
                    </div>
                </div>
            );
        case "form":
            // プロフィールの編集: 顔 → 欄（高さ 48）が2つと、文の欄
            return (
                <div className="flex flex-col gap-4">
                    <div className="flex items-center gap-4"><div className={`${BONE} h-24 w-24 rounded-full`} /><Bar w="120px" /></div>
                    {[["64px", 48], ["80px", 48], ["64px", 112]].map(([w, h], i) => (
                        <div key={i} className="flex flex-col gap-2"><Bar w={String(w)} /><div className={`${BONE} rounded-field`} style={{ height: Number(h) }} /></div>
                    ))}
                </div>
            );
        case "drafts":
            // 下書き: 正方形と2行
            return (
                <div className="grid grid-cols-2 gap-x-3 gap-y-6 lg:grid-cols-4 lg:gap-x-6 lg:gap-y-10">
                    {[0, 1, 2, 3].map((i) => (
                        <div key={i} className={i > 1 ? "hidden lg:block" : ""}><div className={`${BONE} aspect-square rounded-xl`} /><Lines a="70%" b="45%" className="mt-2.5" /></div>
                    ))}
                </div>
            );
        case "stories":
            // アーカイブ、ハイライト: 縦長 9:16 の升目
            return (
                <div className="grid grid-cols-3 gap-x-2 gap-y-4 lg:grid-cols-5 lg:gap-x-4 lg:gap-y-6">
                    {Array.from({ length: 6 }, (_, i) => <div key={i} className={`${BONE} aspect-[9/16] rounded-md ${i === 5 ? "lg:hidden" : ""}`} />)}
                </div>
            );
        case "rows":
            return (
                <div className="flex flex-col divide-y divide-line">
                    {[["48%", "70%"], ["40%", "60%"]].map(([a, b]) => (
                        <div key={a} className="flex flex-col justify-center py-2" style={{ minHeight: 56 }}><Lines a={a} b={b} /></div>
                    ))}
                </div>
            );
    }
}

/**
 * 骨組みの形。**これから出る中身と同じ形を選ぶ**（読み終わったときに中身がずれない）。
 *   grid 3列の正方形（人の頁の投稿）／ photos 大きい1枚と2列 ／ columns 写真と下の3行の並び（保存した写真、いいねした写真）
 *   people 丸い絵と2行 ／ users people の右にフォローのボタン ／ places 56 の角丸の絵と2行 ／ rows 絵の無い行（設定など）
 *   photo 写真1枚の頁 ／ wants 行きたい場所の頁 ／ book 旅の一冊 ／ form 編集の欄 ／ drafts 下書き ／ stories 縦長の升目
 *   フォロー中の流れは `home/FeedSkeleton`
 */
export type LoadingKind = "grid" | "photos" | "columns" | "people" | "users" | "places" | "rows" | "photo" | "wants" | "book" | "form" | "drafts" | "stories";

/**
 * 読み込み中。読み上げは「読み込み中」1つ（骨組みの一つずつを読ませない）。
 * **光は流さない**（`animate-pulse` も付けない）——「視差効果を減らす」の人に止める手間を掛けない
 */
export function LoadingState({ kind = "grid", bones, locale = "ja", className = "", testId = "state-loading", delayMs = LOADING_REVEAL_MS, still = false }: {
    kind?: LoadingKind;
    /** その画面だけの骨組み（お知らせ、設定など）。渡すと `kind` は使わない */
    bones?: React.ReactNode;
    locale?: "ja" | "en";
    className?: string;
    testId?: string;
    delayMs?: number;
    /** 読み込み中ではなく、読めなかった間の控え（「読み込み中」と読み上げない） */
    still?: boolean;
}) {
    const [revealed, setRevealed] = useState(delayMs <= 0);
    useEffect(() => {
        if (delayMs <= 0) return;
        const t = window.setTimeout(() => setRevealed(true), delayMs);
        return () => window.clearTimeout(t);
    }, [delayMs]);
    return (
        <div role={still ? undefined : "status"} className={`w-full ${className}`} data-testid={testId} data-revealed={revealed ? "true" : "false"}>
            {!still && <span className="sr-only">{locale === "en" ? "Loading" : "読み込み中"}</span>}
            {revealed && <div aria-hidden="true" data-testid={`${testId}-bones`}>{bones ?? <Bones kind={kind} />}</div>}
        </div>
    );
}
