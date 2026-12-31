"use client";

// app/components/SpotGuideLight.tsx
//
// **観光スポットの頁の光と星空の節**（`SpotGuideClient` から分けた・2026-12-02）。
// 並びは その日の時刻 → 方角の振れ幅 → 月別の表（閉じた details）→ その県の今日の日の出と日の入りへのリンク。
// 表は HTML に入る（検索に読まれる）。
// 2026-12-26（板 Spot_detail 11）: 題を中身どおり「日の出と日の入りの時刻」に。時間帯の撮り方の文は全部「撮影ガイド」へ移した
// （同じ「朝」「夕方」の文が、時刻の札と撮影ガイドの2か所に割れていた）。

import React from "react";
import Link from "next/link";
import { ChevronDownIcon, ChevronRightIcon, ChevronLeftIcon } from "@heroicons/react/24/outline";
import type { Spot } from "@/lib/data/spots";
import { CARD_BOX, Head, LG_CARD, PROSE } from "./SpotParts";
import { MONTH_EN } from "@/lib/utils/photoDate";
import { lightCellText, lightLegend, type LightCalendar } from "../../lib/utils/lightCalendar";
import { LIGHT_MAX_OFFSET, direction, lightDateLabel, lightNote, lightSheet, type LightBlock, type LightRowItem } from "../../lib/utils/spotLight";
import { MILKY_WAY_MIN_ALTITUDE, NEW_MOON_MONTHS, directionSummary, milkyWaySummary, newMoonLabels, type SpotSky } from "../../lib/utils/spotSky";
import { todayIn } from "../../lib/utils/sunTimes";
import { ROUTES } from "@/lib/routes";
import SpotDayBand, { shortClock } from "./SpotDayBand";

export const TIME_LABEL: Record<string, string> = {
    dawn: "夜明け", morning: "朝", day: "日中", goldenHour: "夕方", dusk: "日没後", night: "夜",
};
export const TIME_LABEL_EN: Record<string, string> = {
    dawn: "Dawn", morning: "Morning", day: "Daytime", goldenHour: "Evening", dusk: "After sunset", night: "Night",
};

/** 線つきの行（表を開く行と、よその頁へ行く行）。PC の最後の行は下の線を引かない */
const LINE_LIST = "border-b border-line lg:border-b-0";
const LINE_ROW = "flex w-full min-h-[56px] items-center gap-3 border-t border-line py-3 text-white text-base hover:text-white/80 transition-colors focus:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent";
const LINE_ICON = "h-4 w-4 flex-shrink-0 text-text-3";

/**
 * **全ページ共通の計算表を畳む**（2026-11-09・Web 入口ページ監査の案A）。
 * 日の出・日の入り・天の川・新月の表と、その計算の注記は、どのスポットのページも同じ骨組みで、
 * 約3,500ページで「他のページと重ならない文」が全体の約25%しか無かった（標本110の中央値）。
 * 表は**消さず `<details>` に入れる**——閉じていても HTML に残るので検索には読まれ、リンク・構造化データも変わらない。
 * 見えるのは、そのページ固有の要約（方角の振れ幅・天の川の見頃）と、開く行だけ。
 * 開く行は 56 の線つきの行（行ごと押せる）。JS 無しで開く
 */
function CalcDetails({ summary, testId, children }: { summary: string; testId: string; children: React.ReactNode }) {
    return (
        <details className="group" data-testid={testId}>
            <summary className={`${LINE_ROW} cursor-pointer list-none [&::-webkit-details-marker]:hidden`}>
                <span className="min-w-0 flex-1">{summary}</span>
                <ChevronDownIcon aria-hidden="true" className={`${LINE_ICON} transition-transform group-open:rotate-180 motion-reduce:transition-none`} />
            </summary>
            <div className="pb-4">{children}</div>
        </details>
    );
}

/** 時刻帯の短い言い方（表の注記）。日本は「日本時間」、ほかは都市名 */
function zoneLabel(timeZone: string, isJa: boolean): string {
    if (timeZone === "Asia/Tokyo") return isJa ? "日本時間" : "Japan time";
    const city = timeZone.split("/").pop()?.replace(/_/g, " ") ?? timeZone;
    return isJa ? `${city}の現地時刻` : `local time, ${city}`;
}

/**
 * 日の出と日の入りの節の、月別の表（各月15日の計算値・閉じた `<details>`）。**天気・山の影は含まない**と書く。
 * 時刻が出ない欄は理由の言葉（白夜・極夜・終日・沈まない・明け方まで）、日付をまたぐ時刻は「翌」。出てくる言葉だけ凡例に出す。
 * 狭い画面では表だけ横に流す（ページは横に溢れさせない）。数字は等幅でそろえる
 */
function LightYear({ light, isJa }: { light: LightCalendar; isJa: boolean }) {
    // 320px の画面でも右端の列が隠れない幅（余白 12・見出しは折り返す・9d7ba04e のレビュー）
    const cell = "py-2 pr-3 whitespace-nowrap";
    const legend = lightLegend(light.rows, isJa);
    /** 時刻の下に方角（「東北東 60°」）。時刻の無い日（白夜・極夜）は出さない */
    const withDirection = (text: string, deg: number | null | undefined) => {
        const d = direction(deg, isJa);
        return d ? <>{text}<span className="block font-sans text-white/60" style={{ fontSize: "12px", lineHeight: "16px" }}>{d}</span></> : text;
    };
    return (
        <div data-testid="spot-light-year">
            <CalcDetails testId="spot-light-calc" summary={isJa ? "月ごとの日の出と日の入りの表（各月15日）" : "Monthly sunrise and sunset table (15th of each month)"}>
            <div className="overflow-x-auto">
                <table className="w-full border-collapse text-left" style={{ fontSize: "13px", lineHeight: "18px" }}>
                    <caption className="sr-only">
                        {isJa ? "各月15日の日の出と日の入り（時刻と方角）、夕方のゴールデンアワー" : "Sunrise, sunset (time and direction) and evening golden hour on the 15th of each month"}
                    </caption>
                    <thead>
                        <tr className="text-white/60 border-b border-line align-bottom" style={{ fontSize: "12px" }}>
                            <th scope="col" className={`${cell} font-normal`}>{isJa ? "月" : "Month"}</th>
                            <th scope="col" className={`${cell} font-normal`}>{isJa ? "日の出" : "Sunrise"}</th>
                            <th scope="col" className={`${cell} font-normal`}>{isJa ? "日の入り" : "Sunset"}</th>
                            <th scope="col" className="py-2 font-normal">{isJa ? "夕方のゴールデンアワー" : "Evening golden hour"}</th>
                        </tr>
                    </thead>
                    <tbody className="font-sans tabular-nums text-white/85">
                        {light.rows.map((r) => (
                            <tr key={r.month} className="border-b border-line/60">
                                <th scope="row" className={`${cell} font-normal font-sans text-white/60`}>
                                    {isJa ? `${r.month}月` : new Date(Date.UTC(2000, r.month - 1, 1)).toLocaleString("en", { month: "short", timeZone: "UTC" })}
                                </th>
                                <td className={cell}>{withDirection(lightCellText(r.sunrise, isJa), r.sunriseAzimuth)}</td>
                                <td className={cell}>{withDirection(lightCellText(r.sunset, isJa), r.sunsetAzimuth)}</td>
                                <td className="py-2 whitespace-nowrap">{lightCellText(r.eveningGolden, isJa)}</td>
                            </tr>
                        ))}
                    </tbody>
                </table>
            </div>
            <p className="m-0 mt-2 text-white/60" style={{ fontSize: "12px", lineHeight: "18px" }}>
                {isJa
                    ? `各月15日の計算値（${zoneLabel(light.timeZone, true)}）。方位は北から時計回り。ゴールデンアワーは太陽の高さが6°から−4°の間。天気や、山と建物の影は含みません。`
                    : `Calculated for the 15th of each month (${zoneLabel(light.timeZone, false)}). Directions are measured clockwise from north. Golden hour is when the sun is between 6° and −4°. Weather and shadows from terrain or buildings are not included.`}
            </p>
            {legend.length > 0 && (
                <ul className="m-0 mt-1 p-0 text-white/60" style={{ fontSize: "12px", lineHeight: "18px", listStyle: "none" }} data-testid="spot-light-legend">
                    {legend.map((l) => <li key={l}>{l}</li>)}
                </ul>
            )}
            </CalcDetails>
        </div>
    );
}


/** 水和のあとに一度だけ読む値（`useSyncExternalStore` の購読は要らない） */
const noSubscribe = () => () => {};

/**
 * **星空と天の川の時間**（2026-12-21 に「星空の暦」から。2026-10-11・`lib/utils/spotSky.ts`）。天の川（銀河中心）が見える月と時刻帯、新月の日。
 * どれもサーバーが計算した文字をそのまま出す（検索に読まれる・水和でずれない）。
 * 天の川は決めた年の各月15日、新月はページを作った月の1日から13か月分。
 *
 * 2026-11-29 判断: 新月の起点をビルドの日から月の初めにそろえた（同じ月の反映で HTML を変えない）。
 * そのぶん過ぎた新月が HTML に入るので、**水和のあとに**その土地の今日より前を隠す。最初の描画は
 * サーバーと同じ（全部の日付を出す）ので、水和でずれない
 */
export function NightSky({ sky, isJa, className = "" }: { sky: SpotSky; isJa: boolean; className?: string }) {
    const mw = sky.milkyWay;
    // その土地の今日。サーバーの描画と水和の間は null（全部の日付を出す）で、水和のあとに読む（`useAppOpenHref` と同じ形）
    const today = React.useSyncExternalStore(noSubscribe, () => todayIn(sky.timeZone), () => null);
    const dates = today ? sky.newMoons.filter((d) => d >= today) : sky.newMoons;
    const moons = newMoonLabels(dates, isJa);
    const [y, m] = sky.newMoonsFrom.split("-").map(Number);
    const from = isJa ? `${y}年${m}月` : `${MONTH_EN[m - 1]} ${y}`;
    const cell = "py-2 pr-3 whitespace-nowrap";
    return (
        <section className={`${LG_CARD} ${className}`} aria-labelledby="spot-night-sky" data-testid="spot-night-sky">
            <Head id="spot-night-sky" eyebrow={isJa ? "夜" : "AFTER DARK"}>{isJa ? "星空と天の川の時間" : "Night sky"}</Head>
            <p className={`m-0 mb-4 ${PROSE}`} data-testid="spot-milky-way-summary">
                {milkyWaySummary(sky, isJa)}
            </p>
            <div className={LINE_LIST}>
            <CalcDetails testId="spot-night-sky-calc" summary={isJa ? "月ごとの時刻、新月の日、計算の方法" : "Monthly times, new moons and how it is calculated"}>
            {mw.months.length > 0 && (
                <div className="overflow-x-auto mb-2">
                    <table className="w-full border-collapse text-left" style={{ fontSize: "13px", lineHeight: "18px" }} data-testid="spot-milky-way">
                        <caption className="sr-only">
                            {isJa ? "天の川の中心が見える高さにある時刻帯（各月15日）" : "When the Milky Way core is above 10° in darkness (15th of each month)"}
                        </caption>
                        <thead>
                            <tr className="text-white/60 border-b border-line align-bottom" style={{ fontSize: "12px" }}>
                                <th scope="col" className={`${cell} font-normal`}>{isJa ? "月" : "Month"}</th>
                                <th scope="col" className={`${cell} font-normal`}>{isJa ? "天の川の中心が見える高さにある時刻" : "Core above 10° in darkness"}</th>
                                <th scope="col" className="py-2 font-normal">{isJa ? "長さ" : "Length"}</th>
                            </tr>
                        </thead>
                        <tbody className="font-sans tabular-nums text-white/85">
                            {mw.months.map((r) => {
                                const h = Math.floor(r.minutes / 60), min = r.minutes % 60;
                                const len = isJa
                                    ? `${h > 0 ? `${h}時間` : ""}${min > 0 || h === 0 ? `${min}分` : ""}`
                                    : `${h > 0 ? `${h} h ` : ""}${min > 0 || h === 0 ? `${min} min` : ""}`.trim();
                                return (
                                    <tr key={r.month} className="border-b border-line/60">
                                        <th scope="row" className={`${cell} font-normal font-sans text-white/60`}>
                                            {isJa ? `${r.month}月` : MONTH_EN[r.month - 1]}
                                        </th>
                                        <td className={cell}>{lightCellText(r.window, isJa)}</td>
                                        <td className="py-2 whitespace-nowrap">{len}</td>
                                    </tr>
                                );
                            })}
                        </tbody>
                    </table>
                </div>
            )}
            {moons.length > 0 && (
                <div className="mt-3" data-testid="spot-new-moons">
                    <p className="m-0 mb-1 text-white/60" style={{ fontSize: "12px" }}>
                        {isJa ? `${from}からの新月` : `New moons from ${from}`}
                    </p>
                    <ul className="m-0 p-0 flex flex-wrap gap-x-3 gap-y-1 text-white/85 tabular-nums" style={{ fontSize: "13px", lineHeight: "20px", listStyle: "none" }}>
                        {moons.map((label, i) => <li key={dates[i]}><time dateTime={dates[i]}>{label}</time></li>)}
                    </ul>
                </div>
            )}
            <p className="m-0 mt-2 text-white/60" style={{ fontSize: "12px", lineHeight: "18px" }}>
                {isJa
                    ? `天の川は、太陽が −18° より下（天文薄明の外）で、銀河中心（J2000 赤経 17h45m40s、赤緯 −29°00′28″）が地平線から ${MILKY_WAY_MIN_ALTITUDE}° 以上にある時間（各月15日、${zoneLabel(sky.timeZone, true)}、30分以上の月だけ）。新月は月明かりの無い夜の目安で、日付は${zoneLabel(sky.timeZone, true)}。${from}から${NEW_MOON_MONTHS}か月分で、過ぎた日は表示しません。月明かり、天気、光害、山の影は含みません。`
                    : `Milky Way: when the sun is below −18° (astronomical night) and the galactic centre (J2000 RA 17h45m40s, Dec −29°00′28″) is at least ${MILKY_WAY_MIN_ALTITUDE}° above the horizon (15th of each month, ${zoneLabel(sky.timeZone, false)}, months with 30 minutes or more). New-moon dates are in ${zoneLabel(sky.timeZone, false)}, for ${NEW_MOON_MONTHS} months from ${from}; past dates are hidden. Moonlight, weather, light pollution and terrain are not included.`}
            </p>
            </CalcDetails>
            </div>
        </section>
    );
}

/**
 * 水和の前の仮の段（ふつうの日の3行ずつ）。項目の名前だけ出し、時刻の場所は灰の棒。値は空——数字を HTML に書くと、
 * 検索や読み上げに「00:00」が拾われうる
 */
function placeholderBlocks(isJa: boolean): LightBlock[] {
    const blue = isJa ? "ブルーアワー" : "Blue hour";
    const golden = isJa ? "ゴールデンアワー" : "Golden hour";
    return [
        { title: isJa ? "朝" : "Morning", isMorning: true, rows: [
            { label: blue, value: "" }, { label: isJa ? "日の出" : "Sunrise", value: "" }, { label: golden, value: "" }] },
        { title: isJa ? "夕" : "Evening", isMorning: false, rows: [
            { label: golden, value: "" }, { label: isJa ? "日の入り" : "Sunset", value: "" }, { label: blue, value: "" }] },
    ];
}

/** 計算が終わるまでの灰の棒（動かさない） */
const Bar = ({ w, h }: { w: number; h: number }) => <span className="inline-block rounded bg-surface-4 align-middle" style={{ width: w, height: h, maxWidth: "100%" }} />;

/** 朝と夕に3つずつ時刻がそろう日か（白夜などの言い分けが入る日は、表にせず1行ずつ出す） */
export function lightAligned(blocks: readonly LightBlock[]): boolean {
    return blocks.length === 2 && blocks.every((b) => b.rows.length === 3
        && b.rows.every((r) => /\d:\d\d/.test(r.value) && !/（|\([^+]/.test(r.value)));
}

/**
 * 朝か夕の時刻。1つの HTML を幅で組み替える。
 *   PC        札を2つ並べ、日の出（日の入り）の時刻を大きく、残りをその下に。名前と時刻を横に並べるのは xl から
 *             （1024 では札の1つが 260 しかなく、「ゴールデンアワー」と時刻が途中で折れる）
 *   スマホ    `table`（3つずつそろう日）は「名前、朝、夕」の3行の表（iOS の `SpotLightTimes`）。箱を `contents` で解き、
 *             行と列で置く。夕の名前は見える所からだけ外す（読み上げには残る）。そろわない日は「名前、時刻」を1行ずつ
 */
function LightBlockCard({ block, placeholder, table, isJa }: { block: LightBlock; placeholder: boolean; table: boolean; isJa: boolean }) {
    const isSun = (r: LightRowItem) => /^(日の出|日の入り|Sunrise|Sunset)/.test(r.label);
    const isGolden = (r: LightRowItem) => /^(ゴールデン|Golden)/.test(r.label);
    const sun = block.rows.find(isSun);
    const rest = block.rows.filter((r) => r !== sun);
    const row = placeholder ? undefined : "spot-today-light-row";
    const col = block.isMorning ? 2 : 3;
    /** 表の中の置き場所（表でない組み方では効かない） */
    const at = (gridRow: number, gridColumn: number) => (table ? { gridRow, gridColumn } : undefined);
    const nameTable = table && !block.isMorning ? (placeholder ? "max-lg:hidden" : "max-lg:sr-only") : "";
    const box = table ? "max-lg:contents" : "max-lg:flex max-lg:flex-row max-lg:flex-wrap max-lg:items-baseline max-lg:justify-between max-lg:gap-x-3 max-lg:gap-y-1";
    const time = placeholder ? "" : "max-lg:text-sm max-lg:font-medium";
    /** 帯と同じ色の見本（字の前の四角） */
    const swatch = (r: LightRowItem) => placeholder ? "" : `before:mr-1.5 before:inline-block before:h-2.5 before:w-2.5 before:rounded-[3px] before:align-[-1px] before:content-[''] ${isGolden(r) ? "before:bg-accent" : "before:bg-[#2b4578]"}`;
    return (
        <div className={`min-w-0 lg:px-6 lg:py-5 lg:[&+&]:border-l lg:[&+&]:border-line ${table ? "max-lg:contents" : "p-4 max-lg:[&+&]:border-t max-lg:[&+&]:border-line"}`}
             data-testid="spot-today-light-block" aria-hidden={placeholder || undefined}>
            <p className="m-0 eyebrow text-accent" style={{ fontSize: "12px", lineHeight: "16px", ...at(1, col) }}>{block.title}</p>
            {sun && (
                <dl className={`m-0 mt-2 flex flex-col gap-1 xl:flex-row-reverse xl:flex-wrap xl:items-baseline xl:justify-end xl:gap-x-3 ${box}`} data-testid={row}>
                    {/* PC は時刻が先（板）。読み上げは「日の出、時刻」の順 */}
                    <dt className={`text-sm text-text-2 max-lg:text-xs lg:order-2 xl:order-none ${nameTable}`} style={at(2, 1)}>
                        {sun.label}
                        {table && block.isMorning && <span aria-hidden="true" className="lg:hidden">{isJa ? "、日の入り" : ", sunset"}</span>}
                        {sun.detail && <span className="tabular-nums max-lg:hidden">　{sun.detail}</span>}
                    </dt>
                    <dd className={`m-0 text-3xl font-semibold text-white tabular-nums lg:order-1 xl:order-none ${time}`} style={at(2, col)}>
                        {placeholder ? <Bar w={60} h={22} /> : shortClock(sun.value)}
                        {sun.detail && <span className={`block text-xs font-normal text-text-3 lg:hidden ${table ? "" : "text-right"}`}>{sun.detail}</span>}
                    </dd>
                </dl>
            )}
            {rest.length > 0 && (
                <dl className={`m-0 flex flex-col gap-2 ${sun ? "mt-3 lg:mt-4 lg:border-t lg:border-line lg:pt-4" : "mt-2"} ${table ? "max-lg:contents" : ""}`}>
                    {rest.map((r) => (
                        <div key={r.label} className={`xl:flex xl:items-baseline xl:justify-between xl:gap-3 ${box}`} data-testid={row}>
                            <dt className={`text-xs text-text-3 max-lg:text-text-2 xl:text-sm xl:text-text-2 ${swatch(r)} ${nameTable}`} style={at(isGolden(r) ? 3 : 4, 1)}>{r.label}</dt>
                            <dd className={`m-0 text-base text-white tabular-nums ${time}`} style={at(isGolden(r) ? 3 : 4, col)}>
                                {placeholder ? <Bar w={76} h={12} /> : shortClock(r.value)}
                                {r.detail && <span className="ml-2 text-sm text-text-3">{r.detail}</span>}
                            </dd>
                        </div>
                    ))}
                </dl>
            )}
        </div>
    );
}

/**
 * **その日の日の出と日の入り**（方角、ゴールデンアワー、ブルーアワー・`lib/utils/spotLight.ts`）。日付は前後に送れる。
 *
 * **今日はブラウザで決まる**（静的なページなので、ビルドの日の時刻を書き込まない）。最初の描画はサーバーと同じにするため、
 * 時刻と日付は水和のあとに出し、それまでは同じ高さで項目の名前と灰の棒を出す（読み込んだあとに下が動かない）。
 * 頭に1日の光の帯（`SpotDayBand`）。日付を送っても帯は今日のまま。
 * 水和のずれが無いことは `__tests__/SpotGuideClient.hydration.test.tsx` が見る
 */
function LightToday({ spot, isJa }: { spot: Spot; isJa: boolean }) {
    const [now, setNow] = React.useState<Date | null>(null);
    const [offset, setOffset] = React.useState(0);
    React.useEffect(() => { setNow(new Date()); }, []);
    const sheet = now && spot.coords ? lightSheet(spot.region?.country, spot.coords, offset, now, isJa, spot.timeZone) : null;
    const blocks: LightBlock[] = sheet?.blocks ?? placeholderBlocks(isJa);
    const table = lightAligned(blocks) || !sheet;
    const step = (d: number) => setOffset((o) => Math.min(Math.max(o + d, -LIGHT_MAX_OFFSET), LIGHT_MAX_OFFSET));
    const stepButton = (d: -1 | 1) => {
        const atEdge = d < 0 ? offset <= -LIGHT_MAX_OFFSET : offset >= LIGHT_MAX_OFFSET;
        const Icon = d < 0 ? ChevronLeftIcon : ChevronRightIcon;
        return (
            <button type="button" onClick={() => step(d)} disabled={atEdge}
                    aria-label={d < 0 ? (isJa ? "前の日" : "Previous day") : (isJa ? "次の日" : "Next day")}
                    data-testid={d < 0 ? "spot-today-light-prev" : "spot-today-light-next"}
                    className="flex-shrink-0 inline-flex items-center justify-center w-11 h-11 rounded-full text-white hover:bg-surface-2 disabled:opacity-30 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent">
                <Icon className="w-5 h-5" aria-hidden />
            </button>
        );
    };
    return (
        <div data-testid="spot-today-light">
            {/* 帯の高さ（1行 22＋12＋帯 30＋4＋下の余白 12）も水和の前から取っておく */}
            {sheet && spot.coords
                ? <SpotDayBand coords={spot.coords} timeZone={sheet.timeZone} isJa={isJa} />
                : <div className="mb-3 h-[68px]" aria-hidden data-testid="spot-day-band-placeholder"><Bar w={220} h={16} /><span className="mt-3 block h-[30px] rounded-[8px] bg-surface-4" /></div>}
            {/* 日付の帯の高さ（矢印 44）を水和の前から取っておく */}
            {!sheet && <div className="flex h-11 items-center pl-8" aria-hidden data-testid="spot-today-light-date-placeholder"><Bar w={128} h={16} /></div>}
            {sheet && (
                <div className="-mx-3 flex items-center gap-1">
                    {stepButton(-1)}
                    <span className="min-w-[128px] text-center text-white text-lg font-semibold tabular-nums"
                          aria-live="polite" data-testid="spot-today-light-date">
                        {lightDateLabel(sheet.ymd, offset, sheet.todayYMD, isJa)}
                    </span>
                    {stepButton(1)}
                    <span className="flex-1" />
                    {offset !== 0 && (
                        <button type="button" onClick={() => setOffset(0)} aria-label={isJa ? "今日に戻す" : "Back to today"}
                                className="flex-shrink-0 min-w-11 h-11 px-3 text-sm font-semibold text-accent hover:text-accent-strong focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent rounded">
                            {isJa ? "今日" : "Today"}
                        </button>
                    )}
                </div>
            )}
            {blocks.length > 0 && (
                <div className={`${CARD_BOX} mt-2 grid ${blocks.length > 1 ? "lg:grid-cols-2" : ""} ${table ? "max-lg:grid-cols-[minmax(0,1fr)_auto_auto] max-lg:gap-x-3 max-lg:gap-y-3 max-lg:p-4" : ""}`}>
                    {blocks.map((b) => <LightBlockCard key={b.title} block={b} placeholder={!sheet} table={table} isJa={isJa} />)}
                </div>
            )}
        </div>
    );
}

/**
 * **日の出と日の入りの時刻**（1つの節）。その日の時刻は座標と時刻帯が引ける場所だけ（`zone`）、月別の表は計算できた場所だけ（`light`）。
 * どちらも無ければ節ごと出さない。日本のスポットは、その県の「今日の日の出と日の入り」へ（2026-11-07・海外は県の頁が無い）。
 * `wide` は写真の無い頁の PC: 幅いっぱいの段で、左に札、右 400 に注記と表
 */
export function SpotLightSection({ spot, zone, light, sky, todayPref, isJa, wide = false, className = "" }: {
    spot: Spot;
    zone: string | null;
    light: LightCalendar | null;
    sky: SpotSky | null;
    /** その県の今日の頁（国内で表があるときだけ）。無ければ `null` */
    todayPref: { slug: string; name: string; nameEn: string } | null;
    isJa: boolean;
    wide?: boolean;
    className?: string;
}) {
    if (!zone && !light) return null;
    // 方角の振れ幅の要約（6月21日ごろ・12月21日ごろ。計算から作る・2026-10-11）
    const swing = light && sky ? directionSummary(sky, isJa) : "";
    return (
        <section className={className} aria-labelledby="spot-light" data-testid="spot-light">
            <Head id="spot-light" eyebrow={isJa ? "光の時間" : "LIGHT"}>{isJa ? "日の出と日の入りの時刻" : "Sunrise and sunset times"}</Head>
            <div className={wide && zone ? "lg:grid lg:grid-cols-[minmax(0,1fr)_400px] lg:gap-x-10" : ""}>
                {zone && <LightToday spot={spot} isJa={isJa} />}
                <div className="min-w-0">
                    {zone && <p className="m-0 mt-3 text-xs text-text-3">{lightNote(zone, isJa)}</p>}
                    {swing && <p className="m-0 mt-4 text-[13px] leading-[22px] text-text-2" data-testid="spot-light-swing">{swing}</p>}
                    {(light || todayPref) && (
                        <div className={`mt-4 ${LINE_LIST}`}>
                            {light && <LightYear light={light} isJa={isJa} />}
                            {todayPref && (
                                <p className="m-0" data-testid="spot-today-link">
                                    <Link href={ROUTES.TODAY_PREF(todayPref.slug)} prefetch={false} className={LINE_ROW}>
                                        <span className="min-w-0 flex-1">{isJa ? `${todayPref.name.replace(/[都府県]$/, "")}の今日の日の出と日の入りの時刻` : `Today's sunrise and sunset in ${todayPref.nameEn}`}</span>
                                        <ChevronRightIcon aria-hidden="true" className={LINE_ICON} />
                                    </Link>
                                </p>
                            )}
                        </div>
                    )}
                </div>
            </div>
        </section>
    );
}
