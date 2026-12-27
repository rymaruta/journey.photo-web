"use client";

// app/today/TodayLightPanel.tsx
//
// **「今日の光」の札**（/today/<県> と /today の現在地。形は 2026-12-26 の板 Today_pref）。どの幅でも朝と夕の2列で、
// 日の出と日の入りを大きく先に出し、その下にブルーアワーとゴールデンアワーを時刻の順に置く。
//
// 🔴 **今日の値は、開いたブラウザの今日の日付でクライアントが計算する**（`useTodayYmd`）。静的 HTML に焼かない。
// 最初の描画（サーバーと水和）は、値の所だけ骨組みの同じ札——値が出ても高さが変わらず、下の中身が動かない。
//
// 計算は `lightBlocksFor`（スポットの頁の「光の時刻」と同じ式・同じ文）。座標は props で受けるだけで、
// 通信も保存も計測もしない。

import React from "react";
import { lightBlocksFor, lightDateLabel, lightNote, type LightBlock } from "@/lib/utils/spotLight";
import { TODAY_TIME_ZONE, dayLengthAt } from "@/lib/utils/todayLight";
import { RetryButton } from "@/app/components/StateViews";
import TodayNote from "./TodayNote";
import { useTodayYmd } from "./useTodayYmd";
import { CARD, hourDot } from "./todayShape";

type Row = { label: string; value: string | null; detail?: string };
const BLUE = "ブルーアワー", GOLDEN = "ゴールデンアワー";
const SUN = ["日の出", "日の入り"];
/** 計算が済むまでの札（ラベルだけ）。日本の中では、いつも朝と夕に3行ずつ */
const WAITING: Array<{ title: string; rows: Row[] }> = [
    { title: "朝", rows: [BLUE, SUN[0], GOLDEN].map((label) => ({ label, value: null })) },
    { title: "夕", rows: [GOLDEN, SUN[1], BLUE].map((label) => ({ label, value: null })) },
];

/** 値の代わりの骨組み。行の高さは変えない */
const Bone = ({ w, h }: { w: number; h: number }) => (
    <span className="inline-block max-w-full rounded-sm bg-surface-4 align-middle" style={{ width: w, height: h }} data-testid="today-bone" />
);

/** 札の1行目（題と、右の日付や状態）。`foot` は右の字 */
export function CardHead({ children, foot }: { children: React.ReactNode; foot?: React.ReactNode }) {
    return <div className="flex flex-wrap items-baseline justify-between gap-x-3">{children}{foot}</div>;
}
export const CARD_TITLE = "m-0 font-serif text-lg font-bold text-white";
/** JavaScript が無いとき、動かない所を隠す（隣の `<noscript>` の文が代わりに出る） */
export const NoScript = ({ children }: { children: React.ReactNode }) => (
    <noscript>
        <style>{"[data-needs-js]{display:none!important}"}</style>
        {children}
    </noscript>
);

export default function TodayLightPanel({ coords, heading = "今日の光", headingId, headingRef, busyLabel = "計算しています", fallback, noScript, testId = "today-light" }: {
    /** null＝場所がまだ決まっていない（ハブで現在地を取っている間）。骨組みのまま待つ */
    coords: { lat: number; lng: number } | null;
    heading?: string;
    headingId?: string;
    headingRef?: React.Ref<HTMLHeadingElement>;
    busyLabel?: string;
    /** 計算できなかったときに、何がそのまま見られるか */
    fallback: string;
    /** JavaScript が無いときに、値の代わりに出す文と次の一手（書き出しの HTML に札が載る県の頁だけ） */
    noScript?: React.ReactNode;
    testId?: string;
}) {
    const ymd = useTodayYmd();
    const ready = ymd !== null && coords !== null;
    const blocks: LightBlock[] = React.useMemo(() => (ymd && coords ? lightBlocksFor(ymd, coords, TODAY_TIME_ZONE, true) : []), [ymd, coords]);
    const dayLength = React.useMemo(() => (ymd && coords ? dayLengthAt(ymd, coords) : null), [ymd, coords]);
    const title = <h2 id={headingId} ref={headingRef} tabIndex={headingRef ? -1 : undefined} className={`${CARD_TITLE} focus:outline-hidden`}>{heading}</h2>;
    const card = `${CARD} p-4 lg:p-5`;

    if (ready && blocks.length === 0) {
        return (
            <div data-testid={testId} data-ready="true" className={card}>
                <CardHead>{title}</CardHead>
                <TodayNote title="今日の値を計算できませんでした" note={fallback} className="mt-3" testId={`${testId}-failed`}>
                    <RetryButton onRetry={() => window.location.reload()} />
                </TodayNote>
            </div>
        );
    }

    return (
        <div data-testid={testId} data-ready={ready} data-ymd={ready ? ymd : undefined} aria-busy={!ready || undefined} className={card}>
            <CardHead foot={ready ? (
                // 閉じ括弧の右の空きぶん、右へ寄せる
                <p className="m-0 -mr-[.5em] text-sm tabular-nums text-text-2" data-testid={`${testId}-date`}>
                    今日<span className="ml-2">{lightDateLabel(ymd, 0, ymd, true).split("　")[0]}</span>
                </p>
            ) : <p className="m-0 text-sm text-text-2" role="status" data-needs-js="">{busyLabel}</p>}>
                {title}
            </CardHead>
            {noScript && <NoScript>{noScript}</NoScript>}
            <div data-needs-js="">
                <div className="mt-4 grid grid-cols-2 gap-4 lg:gap-8">
                    {(ready ? blocks : WAITING).map((b) => {
                        const rows: readonly Row[] = b.rows;
                        const sun = rows.find((r) => SUN.includes(r.label));
                        const hours = rows.filter((r) => r !== sun);
                        return (
                            <section key={b.title} aria-label={b.title} className="min-w-0">
                                <h3 className="m-0 eyebrow text-accent">{b.title}</h3>
                                <dl className="m-0">
                                    {sun && (
                                        <div className="mt-2">
                                            <dt className="text-sm text-text-2">{sun.label}</dt>
                                            <dd className="m-0 text-[32px] leading-[38px] lg:text-[40px] lg:leading-[48px] font-semibold tabular-nums text-white">{sun.value ?? <Bone w={92} h={28} />}</dd>
                                            {(sun.detail || !ready) && (
                                                <dd className="m-0 mt-0.5 text-xs tabular-nums text-text-2">{ready ? `方位 ${sun.detail}` : <Bone w={96} h={12} />}</dd>
                                            )}
                                        </div>
                                    )}
                                    {hours.map((r, i) => (
                                        <div key={r.label} className={i === 0 ? "mt-4 border-t border-line pt-4" : "mt-3"}>
                                            <dt className="flex items-center gap-1.5 text-xs text-text-2">
                                                <span aria-hidden="true" className={hourDot(r.label === GOLDEN)} />{r.label}
                                            </dt>
                                            <dd className="m-0 mt-0.5 text-base tabular-nums text-white">{r.value ?? <Bone w={96} h={14} />}</dd>
                                        </div>
                                    ))}
                                </dl>
                            </section>
                        );
                    })}
                </div>
                {(dayLength || !ready) && (
                    <p className="m-0 mt-4 flex items-baseline justify-between gap-3 border-t border-line pt-3 text-sm text-text-2" data-testid={`${testId}-length`}>
                        <span className="flex flex-wrap gap-x-2">昼の長さ<span className="text-text-3">日の出から日の入りまで</span></span>
                        <span className="shrink-0 text-base tabular-nums text-white">{dayLength ?? <Bone w={72} h={14} />}</span>
                    </p>
                )}
                <p className="m-0 mt-3 text-xs text-text-3">{lightNote(TODAY_TIME_ZONE, true)}</p>
            </div>
        </div>
    );
}
