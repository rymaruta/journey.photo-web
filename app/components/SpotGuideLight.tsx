"use client";

// app/components/SpotGuideLight.tsx
//
// **観光スポットの頁の光と星空の節**（`SpotGuideClient` から分けた・2026-12-02）。
// 2026-12-02 判断（owner「Web の観光スポットの頁は推奨で」・案の模型の「4 Web の観光スポットの頁」）:
// 「光の時刻」（その日の時刻）と「撮影の光」（月別の表）の2つの節を、**「光の時刻」の1つの節**にまとめた
// （同じ眉「光」の節が頁に2つあり、間に本文が挟まっていた）。並びは その日の時刻 → 方角の振れ幅 → 月別の表（閉じた details）
// → その県の今日の日の出と日の入りへのリンク。表は今までどおり HTML に入る（検索に読まれる）。

import React from "react";
import Link from "next/link";
import { ChevronRightIcon, ChevronLeftIcon } from "@heroicons/react/24/outline";
import type { Spot } from "@/lib/data/spots";
import SectionHead from "./SectionHead";
import { lightCellText, lightLegend, type LightCalendar } from "../../lib/utils/lightCalendar";
import { LIGHT_MAX_OFFSET, direction, lightDateLabel, lightNote, lightSheet, splitGuides, type LightBlock } from "../../lib/utils/spotLight";
import { MILKY_WAY_MIN_ALTITUDE, NEW_MOON_MONTHS, directionSummary, milkyWaySummary, newMoonLabels, type SpotSky } from "../../lib/utils/spotSky";
import { todayIn } from "../../lib/utils/sunTimes";
import { ROUTES } from "@/lib/routes";

export const TIME_LABEL: Record<string, string> = {
    dawn: "夜明け", morning: "朝", day: "日中", goldenHour: "夕方", dusk: "日没後", night: "夜",
};

/**
 * 節の見出し（iOS の `SpotDetailParts.sectionHeader`＝`JPSectionHeading`: 眉＋明朝 22・2026-10-31 束 2）。
 * 眉は iOS が付けている節だけ（光の時刻・作例・魅力・撮影ガイド）。2026-12-02 判断: 日本語の表示では眉も日本語（光、作例、概要、撮り方。「概要」は iOS の読み上げと同じ）。英語の表示は英字のまま。
 * 以前は明朝 18 の題だけだった。部品は共通の `SectionHead`
 */
export function Head({ id, eyebrow, children }: { id: string; eyebrow?: string; children: string }) {
    return <SectionHead id={id} eyebrow={eyebrow} title={children} testId={`head-${id}`} />;
}

/**
 * **全ページ共通の計算表を畳む**（2026-11-09・Web 入口ページ監査の案A）。
 * 日の出・日の入り・天の川・新月の表と、その計算の注記は、どのスポットのページも同じ骨組みで、
 * 約3,500ページで「他のページと重ならない文」が全体の約25%しか無かった（標本110の中央値）。
 * 表は**消さず `<details>` に入れる**——閉じていても HTML に残るので検索には読まれ、リンク・構造化データも変わらない。
 * 見えるのは、そのページ固有の要約（方角の振れ幅・天の川の見頃）と、開く行だけ。
 * 開く行は押せる所の決まりで高さ 44（`min-h-[44px]`）。JS 無しで開く
 */
function CalcDetails({ summary, testId, children }: { summary: string; testId: string; children: React.ReactNode }) {
    return (
        <details className="group mt-1" data-testid={testId}>
            <summary className="flex items-center gap-1.5 min-h-[44px] cursor-pointer list-none text-white/70 hover:text-white focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent rounded"
                     style={{ fontSize: "14px", lineHeight: "20px" }}>
                <span aria-hidden="true" className="inline-block text-white/60 transition-transform group-open:rotate-90 motion-reduce:transition-none">›</span>
                <span>{summary}</span>
            </summary>
            {children}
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
 * 光の時刻の節の後半: 方角の振れ幅の要約と、月別の表（各月15日の計算値・閉じた `<details>`）。**天気・山の影は含まない**と書く。
 * 2026-12-02 判断: 以前は「撮影の光」という別の節だった。その日の時刻（`LightToday`）と同じ節にまとめた。
 * 時刻が出ない欄は理由の言葉（白夜・極夜・終日・沈まない・明け方まで）、日付をまたぐ時刻は「翌」。出てくる言葉だけ凡例に出す。
 * 狭い画面では表だけ横に流す（ページは横に溢れさせない）。数字は等幅でそろえる
 */
function LightYear({ light, sky, isJa }: { light: LightCalendar; sky: SpotSky | null; isJa: boolean }) {
    // 320px の画面でも右端の列が隠れない幅（余白 12・見出しは折り返す・9d7ba04e のレビュー）
    const cell = "py-2 pr-3 whitespace-nowrap";
    const legend = lightLegend(light.rows, isJa);
    // 方角の振れ幅の要約（6月21日ごろ・12月21日ごろ。計算から作る・2026-10-11）
    const swing = sky ? directionSummary(sky, isJa) : "";
    /** 時刻の下に方角（「東北東 60°」）。時刻の無い日（白夜・極夜）は出さない */
    const withDirection = (text: string, deg: number | null | undefined) => {
        const d = direction(deg, isJa);
        return d ? <>{text}<span className="block font-sans text-white/60" style={{ fontSize: "12px", lineHeight: "16px" }}>{d}</span></> : text;
    };
    return (
        <div className="mt-4" data-testid="spot-light-year">
            {swing && (
                <p className="m-0 mb-3 text-white/85" style={{ fontSize: "15px", lineHeight: "24px" }} data-testid="spot-light-swing">{swing}</p>
            )}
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
                    ? `各月15日の計算値（${zoneLabel(light.timeZone, true)}）。方角は北から時計回り。ゴールデンアワーは太陽の高さが6°から−4°の間。天気や、山と建物の影は含みません。`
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

const MONTH_SHORT_EN = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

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
export function NightSky({ sky, isJa }: { sky: SpotSky; isJa: boolean }) {
    const mw = sky.milkyWay;
    // その土地の今日。サーバーの描画と水和の間は null（全部の日付を出す）で、水和のあとに読む（`useAppOpenHref` と同じ形）
    const today = React.useSyncExternalStore(noSubscribe, () => todayIn(sky.timeZone), () => null);
    const dates = today ? sky.newMoons.filter((d) => d >= today) : sky.newMoons;
    const moons = newMoonLabels(dates, isJa);
    const [y, m] = sky.newMoonsFrom.split("-").map(Number);
    const from = isJa ? `${y}年${m}月` : `${MONTH_SHORT_EN[m - 1]} ${y}`;
    const cell = "py-2 pr-3 whitespace-nowrap";
    return (
        <section className="pt-8" aria-labelledby="spot-night-sky" data-testid="spot-night-sky">
            <Head id="spot-night-sky">{isJa ? "星空と天の川の時間" : "Night sky"}</Head>
            <p className="m-0 mb-3 text-white/85" style={{ fontSize: "15px", lineHeight: "24px" }} data-testid="spot-milky-way-summary">
                {milkyWaySummary(sky, isJa)}
            </p>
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
                                            {isJa ? `${r.month}月` : MONTH_SHORT_EN[r.month - 1]}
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
        </section>
    );
}

/**
 * **光の時刻**（その日の日の出・日の入りと方角、ゴールデンアワー・ブルーアワー・`lib/utils/spotLight.ts`）。
 * アプリの撮影スポットの画面（`OfficialSpotView` の光の時刻）と同じ段・同じ文。日付は前後に送れる。
 *
 * **今日はブラウザで決まる**（静的なページなので、ビルドの日の時刻を書き込まない）。最初の描画は
 * サーバーと同じにするため、時刻の行と日付の帯は水和のあとに出す（それまでは見えない仮の行で高さを取る）。
 * 節を出すかどうか・台帳の時間帯の文・注記は日付に依らないので、サーバーの HTML にも入る（検索にも読まれる）。
 * 水和のずれが無いことは `__tests__/SpotGuideClient.hydration.test.tsx` が見る
 */
/**
 * 水和の前の仮の段（ふつうの日の3行ずつ）。値は空白だけ——数字を HTML に書くと、見えなくても
 * 検索や読み上げに「00:00」が拾われうる
 */
function placeholderBlocks(isJa: boolean): LightBlock[] {
    const blue = isJa ? "ブルーアワー" : "Blue hour";
    const golden = isJa ? "ゴールデンアワー" : "Golden hour";
    const v = "\u00a0";
    return [
        { title: isJa ? "朝" : "Morning", isMorning: true, rows: [
            { label: blue, value: v }, { label: isJa ? "日の出" : "Sunrise", value: v }, { label: golden, value: v }] },
        { title: isJa ? "夕" : "Evening", isMorning: false, rows: [
            { label: golden, value: v }, { label: isJa ? "日の入り" : "Sunset", value: v }, { label: blue, value: v }] },
    ];
}

function LightToday({ spot, zone, isJa }: { spot: Spot; zone: string; isJa: boolean }) {
    const [now, setNow] = React.useState<Date | null>(null);
    const [offset, setOffset] = React.useState(0);
    React.useEffect(() => { setNow(new Date()); }, []);
    const sheet = now && spot.coords ? lightSheet(spot.region?.country, spot.coords, offset, now, isJa, spot.timeZone) : null;
    const guides = splitGuides(spot.timeOfDayGuide ?? []);
    // 水和の前は、ふつうの日と同じ段・同じ行数の**見えない仮の行**で高さを先に取っておく
    // （読み込み後に時刻の行が出て、下の節が押し下げられないように）。時刻は作らない＝仮の値は見せない
    const blocks: LightBlock[] = sheet?.blocks ?? placeholderBlocks(isJa);
    const placeholder = !sheet;
    const step = (d: number) => setOffset((o) => Math.min(Math.max(o + d, -LIGHT_MAX_OFFSET), LIGHT_MAX_OFFSET));
    const stepButton = (d: -1 | 1) => {
        const atEdge = d < 0 ? offset <= -LIGHT_MAX_OFFSET : offset >= LIGHT_MAX_OFFSET;
        const Icon = d < 0 ? ChevronLeftIcon : ChevronRightIcon;
        return (
            <button type="button" onClick={() => step(d)} disabled={atEdge}
                    aria-label={d < 0 ? (isJa ? "前の日" : "Previous day") : (isJa ? "次の日" : "Next day")}
                    data-testid={d < 0 ? "spot-today-light-prev" : "spot-today-light-next"}
                    className="flex-shrink-0 inline-flex items-center justify-center w-11 h-11 rounded-full text-white hover:bg-surface-2 disabled:opacity-30 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent">
                <Icon className="w-4 h-4" aria-hidden />
            </button>
        );
    };
    return (
        <div data-testid="spot-today-light">
            {/* 日付の帯の高さ（矢印 44px）を水和の前から取っておく */}
            {!sheet && <div className="h-11 mb-2" aria-hidden data-testid="spot-today-light-date-placeholder" />}
            {sheet && (
                <div className="flex items-center gap-1 mb-2">
                    {stepButton(-1)}
                    <span className="min-w-0 text-white tabular-nums" style={{ fontSize: "15px", lineHeight: "20px", fontWeight: 500 }}
                          aria-live="polite" data-testid="spot-today-light-date">
                        {lightDateLabel(sheet.ymd, offset, sheet.todayYMD, isJa)}
                    </span>
                    {stepButton(1)}
                    <span className="flex-1" />
                    {offset !== 0 && (
                        <button type="button" onClick={() => setOffset(0)} aria-label={isJa ? "今日に戻す" : "Back to today"}
                                className="flex-shrink-0 min-w-11 h-11 px-2 font-semibold text-accent hover:underline focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent rounded"
                                style={{ fontSize: "14px" }}>
                            {isJa ? "今日" : "Today"}
                        </button>
                    )}
                </div>
            )}
            {blocks.length > 0 && (
                <div className="rounded-2xl bg-surface ring-1 ring-line overflow-hidden">
                    {blocks.map((b, i) => {
                        const texts = b.isMorning ? guides.morning : guides.evening;
                        return (
                            <div key={b.title} className={`p-3.5 ${i > 0 ? "border-t border-line" : ""}`} data-testid="spot-today-light-block">
                                <p className="m-0 mb-2 eyebrow text-accent">{b.title}</p>
                                {b.rows.length > 0 && (
                                    <dl className={`m-0 flex flex-col gap-1.5 ${placeholder ? "invisible" : ""}`} aria-hidden={placeholder || undefined}>
                                        {b.rows.map((r) => (
                                            <div key={r.label} className="flex items-baseline gap-2.5" data-testid={placeholder ? undefined : "spot-today-light-row"}>
                                                <dt className="text-white/70" style={{ fontSize: "14px", lineHeight: "20px" }}>{r.label}</dt>
                                                <dd className="m-0 ml-auto flex items-baseline gap-2.5 text-right">
                                                    {r.detail && <span className="tabular-nums text-white/55" style={{ fontSize: "13px" }}>{r.detail}</span>}
                                                    <span className="tabular-nums text-white" style={{ fontSize: "15px", fontWeight: 500 }}>{r.value}</span>
                                                </dd>
                                            </div>
                                        ))}
                                    </dl>
                                )}
                                {texts.length > 0 && (
                                    <ul className={`m-0 p-0 flex flex-col gap-2 ${b.rows.length > 0 ? "mt-3" : ""}`} style={{ listStyle: "none" }}>
                                        {texts.map((t) => (
                                            <li key={t.time} className="flex gap-2.5">
                                                <span className="flex-shrink-0 inline-flex items-center justify-center rounded-full bg-chip text-chip-text"
                                                      style={{ fontSize: "12px", padding: "2px 10px", height: "22px" }}>
                                                    {TIME_LABEL[t.time] ?? t.time}
                                                </span>
                                                <span className="text-white/85" style={{ fontSize: "15px", lineHeight: "24px" }}>{t.text}</span>
                                            </li>
                                        ))}
                                    </ul>
                                )}
                            </div>
                        );
                    })}
                </div>
            )}
            <p className="m-0 mt-2 text-white/60" style={{ fontSize: "12px", lineHeight: "18px" }}>{lightNote(zone, isJa)}</p>
        </div>
    );
}

/**
 * **光の時刻**（1つの節）。その日の時刻は座標と時刻帯が引ける場所だけ（`zone`）、月別の表は計算できた場所だけ（`light`）。
 * どちらも無ければ節ごと出さない。日本のスポットは、その県の「今日の日の出と日の入り」へ（2026-11-07・海外は県の頁が無い）
 */
export function SpotLightSection({ spot, zone, light, sky, todayPref, isJa }: {
    spot: Spot;
    zone: string | null;
    light: LightCalendar | null;
    sky: SpotSky | null;
    /** その県の今日の頁（国内で表があるときだけ）。無ければ `null` */
    todayPref: { slug: string; name: string; nameEn: string } | null;
    isJa: boolean;
}) {
    if (!zone && !light) return null;
    return (
        <section className="pt-8" aria-labelledby="spot-light" data-testid="spot-light">
            <Head id="spot-light" eyebrow={isJa ? "光" : "LIGHT"}>{isJa ? "おすすめの時間" : "Light"}</Head>
            {zone && <LightToday spot={spot} zone={zone} isJa={isJa} />}
            {light && <LightYear light={light} sky={sky} isJa={isJa} />}
            {todayPref && (
                <p className="m-0 mt-2" data-testid="spot-today-link">
                    <Link href={ROUTES.TODAY_PREF(todayPref.slug)} prefetch={false}
                          className="inline-flex min-h-[44px] items-center text-white/60 hover:text-white transition-colors"
                          style={{ fontSize: "13px" }}>
                        {isJa ? `${todayPref.name.replace(/[都府県]$/, "")}の今日の日の出と日の入りの時刻` : `Today's sunrise and sunset in ${todayPref.nameEn}`}
                        <span aria-hidden="true" className="ml-1">›</span>
                    </Link>
                </p>
            )}
        </section>
    );
}
