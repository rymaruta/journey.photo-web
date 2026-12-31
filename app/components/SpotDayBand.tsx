"use client";

// app/components/SpotDayBand.tsx
//
// **1日の光の帯**（iOS の `SpotDayBand` と同じ区切り、同じ言葉）。その土地の今日を
// 夜 → ブルーアワー → ゴールデンアワー → 昼 → ゴールデンアワー → ブルーアワー → 夜 で見せ、上に「〜まで あと34分」を1行。
//
// - 計算は端末の中だけ（`sunTimes`）。今日はブラウザで決まるので、**水和のあとにだけ描く**（呼ぶ側が骨組みを出す）
// - 端が1つでも欠ける日（白夜、極夜、その前後）は帯を作らず、同じ高さで1行だけ言う（作り話の区切りを描かない、下を動かさない）
// - 夕方のブルーアワーが0時をまたぐ日は、翌日の分を 24時から先として並べる
// - 帯は絵なので読み上げない。上の1行と、下の時刻の表が読む

import React from "react";
import { addDays } from "@/lib/utils/photoDate";
import { clockIn, sunTimes, todayIn, type SunEvent } from "../../lib/utils/sunTimes";

type Kind = "night" | "blue" | "golden" | "day";
/** その土地の今日の0時からの分（翌日は 1440 から先） */
type Span = { start: number; end: number };
export type DayBand = {
    axisStart: number;
    axisEnd: number;
    segments: Array<Span & { kind: Kind }>;
    phases: Array<Span & { ja: string; en: string }>;
    /** 明日の朝のブルーアワーの始まり "6:25"（決まらなければ `null`） */
    tomorrowBlueStart: string | null;
};

/** 帯の既定の左端と右端（時） */
const FROM_HOUR = 5;
const TO_HOUR = 19;

/** 時の頭の 0 を落とす（"06:52" → "6:52"、"05:21–06:02" → "5:21–6:02"） */
export const shortClock = (text: string) => text.replace(/(^|[^\d:])0(\d:\d\d)/g, "$1$2");

const DAY = 1440;
const minuteIn = (timeZone: string, t: SunEvent): number | null => {
    const m = /^(\d{2}):(\d{2})$/.exec(clockIn(timeZone, t) ?? "");
    return m ? (Number(m[1]) % 24) * 60 + Number(m[2]) : null;
};
/** `ymd` の0時からの分。前の日なら負、次の日なら 1440 以上 */
const minuteFrom = (ymd: string, timeZone: string, t: SunEvent): number | null => {
    const minute = minuteIn(timeZone, t);
    // 分に丸めてから日を見る（23:59:40 は翌日の 0:00）
    const day = t && todayIn(timeZone, new Date(Math.round(t.getTime() / 60_000) * 60_000));
    return minute === null || !day ? null : minute + Math.round((Date.parse(day) - Date.parse(ymd)) / 86_400_000) * DAY;
};
const clock = (minute: number) => `${Math.floor(minute / 60) % 24}:${String(minute % 60).padStart(2, "0")}`;

/** その日の帯。端が欠ける日と、区切りが時刻の順に並ばない日は `null` */
export function dayBand(ymd: string, coords: { lat: number; lng: number }, timeZone: string): DayBand | null {
    const t = sunTimes(ymd, coords);
    if (!t || !t.sunrise || !t.sunset) return null;
    const marks = [t.morningBlue.start, t.morningGolden.start, t.morningGolden.end, t.eveningGolden.start, t.eveningBlue.start, t.eveningBlue.end]
        .map((e) => minuteFrom(ymd, timeZone, e));
    if ((marks[0] ?? -1) < 0) return null;
    if (!marks.every((m, i): m is number => m !== null && (i === 0 || m > (marks[i - 1] ?? Infinity)))) return null;
    const [blue, gold, goldEnd, eve, eveBlue, blueEnd] = marks as number[];
    const axisStart = Math.min(FROM_HOUR, Math.floor(blue / 60)) * 60;
    const axisEnd = Math.max(TO_HOUR, Math.ceil(blueEnd / 60)) * 60;
    const segments = ([["night", axisStart, blue], ["blue", blue, gold], ["golden", gold, goldEnd], ["day", goldEnd, eve],
        ["golden", eve, eveBlue], ["blue", eveBlue, blueEnd], ["night", blueEnd, axisEnd]] as Array<[Kind, number, number]>)
        .map(([kind, start, end]) => ({ kind, start, end })).filter((s) => s.end > s.start);
    const next = addDays(ymd, 1);
    const tomorrow = next ? minuteFrom(next, timeZone, sunTimes(next, coords)?.morningBlue.start ?? null) : null;
    return {
        axisStart, axisEnd, segments,
        phases: [
            { ja: "朝のブルーアワー", en: "Morning blue hour", start: blue, end: gold },
            { ja: "朝のゴールデンアワー", en: "Morning golden hour", start: gold, end: goldEnd },
            { ja: "夕方のゴールデンアワー", en: "Evening golden hour", start: eve, end: eveBlue },
            { ja: "夕方のブルーアワー", en: "Evening blue hour", start: eveBlue, end: blueEnd },
        ],
        tomorrowBlueStart: tomorrow !== null && tomorrow >= 0 ? clock(tomorrow) : null,
    };
}

/** 「34分」「2時間10分」「3時間」 */
export function durationText(minutes: number, isJa: boolean): string {
    const h = Math.floor(minutes / 60), m = minutes % 60;
    return [h > 0 ? (isJa ? `${h}時間` : `${h} h`) : "", m > 0 || h === 0 ? (isJa ? `${m}分` : `${m} min`) : ""].filter(Boolean).join(isJa ? "" : " ");
}

/** 帯の上の1行 */
export function bandStatus(band: DayBand, minute: number, isJa: boolean): string | null {
    const now = band.phases.find((p) => minute >= p.start && minute < p.end);
    if (now) return isJa ? `いまは${now.ja}。${clock(now.end)} まで` : `${now.en} now, until ${clock(now.end)}`;
    const next = band.phases.find((p) => p.start > minute);
    if (next) {
        const left = durationText(next.start - minute, isJa);
        return isJa ? `${next.ja}まで あと${left}` : `${next.en} in ${left}`;
    }
    if (!band.tomorrowBlueStart) return null;
    return isJa ? `明日の朝のブルーアワーは ${band.tomorrowBlueStart} から` : `Tomorrow's blue hour starts at ${band.tomorrowBlueStart}`;
}

const FILL: Record<Kind, string> = { night: "bg-surface", blue: "bg-[#2b4578]", golden: "bg-accent", day: "bg-white/16" };

export default function SpotDayBand({ coords, timeZone, isJa }: { coords: { lat: number; lng: number }; timeZone: string; isJa: boolean }) {
    const [now, setNow] = React.useState(() => new Date());
    // 分の変わり目ごとに描き直す（隠れているあいだは端末が間引く）
    React.useEffect(() => {
        const id = window.setTimeout(() => setNow(new Date()), 60_000 - (Date.now() % 60_000) + 50);
        return () => window.clearTimeout(id);
    }, [now]);
    const today = todayIn(timeZone, now);
    const { lat, lng } = coords;
    const [ofToday, ofYesterday] = React.useMemo(() => {
        const before = today && addDays(today, -1);
        return [today ? dayBand(today, { lat, lng }, timeZone) : null, before ? dayBand(before, { lat, lng }, timeZone) : null];
    }, [today, lat, lng, timeZone]);
    // 今は切り捨て（区切りの時刻は四捨五入）。秒を落としてから分にする
    const clockNow = minuteIn(timeZone, new Date(Math.floor(now.getTime() / 60_000) * 60_000));
    // 0時を過ぎても前の日の夕方のブルーアワーが続いている間は、前の日の帯のまま
    const late = clockNow !== null && !!ofYesterday && clockNow + DAY < ofYesterday.phases[3].end;
    const band = late ? ofYesterday : ofToday;
    const minute = clockNow === null ? null : late ? clockNow + DAY : clockNow;
    if (!band || minute === null) {
        return (
            <p className="m-0 mb-3 flex min-h-[68px] items-center text-base text-text-2" data-testid="spot-day-band-none">
                {isJa ? "今日はブルーアワーとゴールデンアワーの時刻がそろいません。" : "Today doesn't have a full set of blue and golden hours."}
            </p>
        );
    }
    const at = (m: number) => `${((m - band.axisStart) / (band.axisEnd - band.axisStart)) * 100}%`;
    const status = bandStatus(band, minute, isJa);
    return (
        <div className="mb-3" data-testid="spot-day-band">
            {/* 1行ぶん（22）をいつも取る。360 より狭い画面は字を小さくして折らない */}
            <p className="m-0 mb-3 min-h-[22px] text-base font-semibold text-white tabular-nums max-[359px]:text-sm max-[359px]:leading-[22px]">{status}</p>
            <div aria-hidden="true" className="relative mb-1 h-[30px]">
                <div className="flex h-full overflow-hidden rounded-[8px]">
                    {band.segments.map((s) => <span key={s.start} className={FILL[s.kind]} style={{ width: `${((s.end - s.start) / (band.axisEnd - band.axisStart)) * 100}%` }} />)}
                </div>
                {minute >= band.axisStart && minute <= band.axisEnd && (
                    <span className="absolute -inset-y-1 w-0.5 -translate-x-1/2 rounded-full bg-white" style={{ left: at(minute) }} data-testid="spot-day-band-now" />
                )}
            </div>
        </div>
    );
}
