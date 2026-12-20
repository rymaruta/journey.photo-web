// lib/data/spotGuideFacts.ts（サーバー専用）
//
// **撮影ガイドの決まり文句を、その場所で計算した事実に替える**（2026-11-29 判断・集客の計画の案6）。
//
// 台帳の季節と時間帯の案内（`seasonalGuide`・`timeOfDayGuide`）には、多くの頁で同じ文がある
// （「春はやわらかい光で、全体を穏やかな明るさで写せます。」が 42頁など。2026-11-29 に数えて、
// 5頁以上に出る文が 192通り、それを含む頁が 1,039頁）。どこの頁にも言える文は、その場所の手がかりにならない。
//
// ここでは、そういう文を**その場所の座標から計算した事実**に替える。
// 日の出と日の入りの時刻は、頁の月ごとの表と「光の時刻」の欄がもう言うので、ここではくり返さない。
// 表に無い事実（昼の長さ、太陽の高さ、方角、長さ、表に無い時刻）を言う（2026-11-29 確かめ役）。
// 夕方のゴールデンアワーだけは、表と同じ始まりの時刻も言う（下の goldenHour の注記）:
//
//   季節     その季節の真ん中の月（15日）の昼の長さと、太陽がいちばん高くなる時刻と高さ
//   夜明け   6月と12月の、日の出前のブルーアワーの始まりと長さ
//   朝       6月と12月の、日の出の方角と、朝のゴールデンアワーが終わる時刻
//   日中     6月と12月の、太陽がいちばん高くなる時刻と高さ
//   夕方     6月と12月の、夕方のゴールデンアワーの始まりと長さと、日が沈む方角
//   日没後   6月と12月の、日の入りのあとのブルーアワーの終わりと長さ
//   夜       天の川の中心が暗い空で見える高さに来る月
//
//   方角と長さは緯度だけで決まるので、緯度の近い頁どうしで同じ文になることがある。
//   作った言葉で散らさず、計算した事実のままにする
//
// ## 決まりごと
//
//   - **計算だけ。** 景色の言葉（桜が咲く、紅葉する）は足さない。AI で文を作らない
//   - **ビルドのたびに同じ答え。** 日付は決めた年（`LIGHT_REFERENCE_YEAR`）の各月15日で、
//     光の表（`lightCalendar`）と同じ計算（`sunTimes`）。今日の日付を使わない（web #779 の決まり）
//   - 決まり文句かどうかは**台帳から数える**（公開の頁で、同じ文が `COMMON_MIN_PAGES` 頁以上）。
//     ただし光や時間の話でない文（「人も少ない時間です。」「早春には野焼きが行われ…」）と、
//     確かめを促す文（「日程は公式サイトで確認してください。」）は残す
//   - 1つの項目に決まり文句が2つ以上あれば、事実は1回だけ入れ、残りの決まり文句は落とす。
//     その場所だけの文はそのまま残す
//   - 計算できない場所（座標や時刻帯が無い、白夜や極夜で時刻が無い）は、**元の文のまま**にする
//   - 変えるのは頁の本文だけ。頁の題と説明（`spotPageDescription`）は元の台帳を読む（札 #701 の案2「12/21 まで変えない」）。
//     アプリに配る本文（`spotBody.ts`）も変えない

import { SPOTS, type Spot, type SpotSeason } from "./spots";
import { visibleSpots } from "../utils/spotGuide";
import { LIGHT_DAY_OF_MONTH, LIGHT_REFERENCE_YEAR } from "../utils/lightCalendar";
import { lightZone, compass } from "../utils/spotLight";
import { clockIn, roundToMinute, solarNoon, SUNRISE_ALTITUDE, sunAltitudeRange, sunTimes, type SunEvent, type SunTimes } from "../utils/sunTimes";
import { milkyWay, monthRanges } from "../utils/spotSky";

/** 決まり文句とみなす頁の数（同じ文がこの頁数以上にある） */
export const COMMON_MIN_PAGES = 5;

type Coords = { lat: number; lng: number };
type Guide = { text: string };

const pad = (n: number) => String(n).padStart(2, "0");
const ymdOf = (month: number) => `${LIGHT_REFERENCE_YEAR}-${pad(month)}-${pad(LIGHT_DAY_OF_MONTH)}`;

/** 文に分ける（「。」の後ろで切る。最後の「。」の無い文も1つ） */
export function guideSentences(text: string): string[] {
    return (text.match(/[^。]+。?/g) ?? []).filter((s) => s.trim().length > 0);
}

/** 光や時間の話の文か（計算した事実に替えてよい文） */
const LIGHT_TALK = /光|日差し|日ざし|明る|陰影|影|太陽|日が(長|短|低|高|傾)|日の出|日没|空気が澄|露出|逆光|薄明/;
/** 確かめを促す文は残す（「日程は公式サイトで確認してください。」） */
const ASKS_TO_CHECK = /確認/;

/** 替えてよい文か（決まり文句の候補） */
export const replaceableSentence = (s: string): boolean => LIGHT_TALK.test(s) && !ASKS_TO_CHECK.test(s);

/**
 * 台帳の決まり文句（公開の頁で `minPages` 頁以上に出る、替えてよい文）。
 * 頁の数は1頁につき1回だけ数える
 */
export function commonGuideSentences(spots: readonly Spot[], minPages = COMMON_MIN_PAGES): Set<string> {
    const pages = new Map<string, Set<string>>();
    for (const s of spots) {
        for (const g of [...(s.seasonalGuide ?? []), ...(s.timeOfDayGuide ?? [])]) {
            for (const x of guideSentences(g.text ?? "")) {
                const k = x.trim();
                if (!pages.has(k)) pages.set(k, new Set());
                pages.get(k)!.add(s.slug);
            }
        }
    }
    const out = new Set<string>();
    for (const [k, v] of pages) if (v.size >= minPages && replaceableSentence(k)) out.add(k);
    return out;
}

// ── 計算した事実の文 ─────────────────────────

/** その時刻帯での暦日（"YYYY-MM-DD"） */
function localDay(timeZone: string, t: Date): string | null {
    try {
        const parts = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(t);
        const get = (k: string) => parts.find((p) => p.type === k)?.value;
        return `${get("year")}-${get("month")}-${get("day")}`;
    } catch {
        return null;
    }
}

/**
 * "05:12" → "5時12分"、"17:00" → "17時"。時刻が無ければ null。
 * `noon`（その日の南中）を渡すと、南中と暦日の違う時刻に「翌日の」「前日の」を付ける
 * （区切りの始まりの時刻と比べると、始まりがもう日付を越えていた時に付け落とす）
 */
export function jaClock(timeZone: string, t: SunEvent, noon?: SunEvent): string | null {
    const c = clockIn(timeZone, t);
    if (!c || !t) return null;
    const [h, m] = c.split(":").map(Number);
    const day = noon ? localDay(timeZone, roundToMinute(t)) : null;
    const base = noon ? localDay(timeZone, noon) : null;
    const prefix = day && base && day !== base ? (day > base ? "翌日の" : "前日の") : "";
    return `${prefix}${h}時${m === 0 ? "" : `${m}分`}`;
}

/** 方角「西北西（283°）」 */
const jaDirection = (deg: number) => `${compass(deg, true)}（${Math.round(deg) % 360}°）`;

/** 季節の真ん中の月。南半球は半年ずらす（その土地の季節で言う） */
export function seasonMonth(season: SpotSeason, lat: number): number {
    const north: Record<SpotSeason, number> = { spring: 4, summer: 7, autumn: 10, winter: 1 };
    const m = north[season];
    return lat < 0 ? ((m + 5) % 12) + 1 : m;
}

/** 長さ「13時間1分」「32分」。区切りの片方が無い、または長さが0以下なら null */
function lengthText(start: SunEvent, end: SunEvent): string | null {
    if (!start || !end) return null;
    const minutes = Math.round((end.getTime() - start.getTime()) / 60_000);
    if (minutes <= 0) return null;
    const h = Math.floor(minutes / 60), m = minutes % 60;
    if (h === 0) return `${m}分`;
    return m === 0 ? `${h}時間` : `${h}時間${m}分`;
}

/** その日に太陽がいちばん高くなる時刻と高さ。日が昇らない日は null */
function highestSun(month: number, coords: Coords, timeZone: string): { clock: string; degrees: number } | null {
    const ymd = ymdOf(month);
    const noon = solarNoon(ymd, coords.lng);
    const alt = sunAltitudeRange(ymd, coords);
    const clock = noon ? jaClock(timeZone, noon, noon) : null;
    return clock && alt && alt.max > 0 ? { clock, degrees: Math.round(alt.max) } : null;
}

/** 季節の項目に入れる事実。計算できなければ null */
export function seasonFact(season: SpotSeason, coords: Coords, timeZone: string): string | null {
    const month = seasonMonth(season, coords.lat);
    const ymd = ymdOf(month);
    const t = sunTimes(ymd, coords);
    const alt = sunAltitudeRange(ymd, coords);
    if (!t || !alt) return null;
    if (!t.sunrise || !t.sunset) {
        // 白夜・極夜（光の表と同じ言い分け）
        return alt.min > SUNRISE_ALTITUDE
            ? `${month}月中ごろは白夜で、一日中太陽が沈みません。`
            : `${month}月中ごろは極夜で、一日中太陽が昇りません。`;
    }
    const length = lengthText(t.sunrise, t.sunset);
    const high = highestSun(month, coords, timeZone);
    if (!length || !high) return null;
    // 1つの文にまとめる。日の出と日の入りの時刻は月ごとの表が言うので、ここでは言わない
    return `${month}月中ごろは昼の長さが${length}で、太陽は${high.clock}に、いちばん高い${high.degrees}°まで上がります。`;
}

/** 6月と12月の2つの値を「6月中ごろが…、12月中ごろが…」と並べる。どちらかが null なら null */
function twoMonths(make: (t: SunTimes, month: number) => string | null, coords: Coords): string | null {
    const of = (month: number) => { const t = sunTimes(ymdOf(month), coords); return t ? make(t, month) : null; };
    const june = of(6), dec = of(12);
    return june && dec ? `6月中ごろが${june}、12月中ごろが${dec}` : null;
}

/** 時間帯の項目に入れる事実。計算できなければ null */
export function timeFact(time: string, coords: Coords, timeZone: string): string | null {
    // 「翌日の」は、その日の南中と暦日を比べて付ける（`jaClock`）
    const noonOf = (month: number) => solarNoon(ymdOf(month), coords.lng);
    const long = (span: { start: SunEvent; end: SunEvent }) => { const len = lengthText(span.start, span.end); return len ? `約${len}` : null; };
    switch (time) {
        case "dawn": {
            // 朝のブルーアワーの時刻は月ごとの表に無い。始まりの時刻と長さ
            const s = twoMonths((t, m) => {
                const from = jaClock(timeZone, t.morningBlue.start, noonOf(m));
                const len = long(t.morningBlue);
                return from && len ? `${from}からの${len}` : null;
            }, coords);
            return s ? `日の出前のブルーアワーは、${s}です。` : null;
        }
        case "morning": {
            // 日の出の時刻は表にあるので言わない。方角と、表に無い朝のゴールデンアワーの終わり
            const s = twoMonths((t, m) => {
                const until = jaClock(timeZone, t.morningGolden.end, noonOf(m));
                return t.sunriseAzimuth != null && until ? `${jaDirection(t.sunriseAzimuth)}と${until}` : null;
            }, coords);
            return s ? `日の出の方角と、朝のゴールデンアワーが終わる時刻は、${s}です。` : null;
        }
        case "day": {
            const s = twoMonths((_, m) => { const h = highestSun(m, coords, timeZone); return h ? `${h.clock}で${h.degrees}°` : null; }, coords);
            return s ? `太陽がいちばん高くなるのは、${s}です。` : null;
        }
        case "goldenHour": {
            // 始まりの時刻だけは月ごとの表と同じでも言う（2026-11-29 判断）。長さと方角は緯度だけで決まり、
            // 時刻を抜くと近くの頁どうしで同じ文になる（同じ文の頁 566 → 361）。夕方は写真を撮る人がいちばん見る時刻
            const s = twoMonths((t, m) => {
                const from = jaClock(timeZone, t.eveningGolden.start, noonOf(m));
                const len = long(t.eveningGolden);
                return from && len && t.sunsetAzimuth != null ? `${from}からの${len}と${jaDirection(t.sunsetAzimuth)}` : null;
            }, coords);
            return s ? `夕方のゴールデンアワーと、日が沈む方角は、${s}です。` : null;
        }
        case "dusk": {
            // 夕方のブルーアワーの時刻は月ごとの表に無い。終わりの時刻と長さ
            const s = twoMonths((t, m) => {
                const until = jaClock(timeZone, t.eveningBlue.end, noonOf(m));
                const len = long(t.eveningBlue);
                return until && len ? `${until}までの${len}` : null;
            }, coords);
            return s ? `日の入りのあとのブルーアワーは、${s}です。` : null;
        }
        case "night": {
            const mw = milkyWay(coords, timeZone);
            if (!mw || mw.months.length === 0) return null;
            // 月の幅は「・」で区切らない（CLAUDE.md の好み）。「11〜2月と4月」
            const range = monthRanges(mw.months.map((m) => m.month), true).replace(/・/g, "と");
            return `天の川の中心が、暗い空で見える高さに来るのは${range}の夜です。`;
        }
        default:
            return null;
    }
}

// ── 頁に出す形 ─────────────────────────

/**
 * 1つの項目の文を替える。決まり文句の最初の1つを事実に替え、2つ目からは落とす。
 * 事実が作れないとき（`fact` が null）は元の文のまま。`placed` は同じ事実をもう前の項目に入れたとき
 * （同じ季節の項目が2つある行）で、そのときは決まり文句を落とすだけにする。全部が落ちるなら元の文のまま
 */
export function replaceCommon(text: string, common: ReadonlySet<string>, fact: string | null, placed = false): string {
    if (!fact) return text;
    const parts = guideSentences(text);
    if (!parts.some((p) => common.has(p.trim()))) return text;
    const out: string[] = [];
    for (const p of parts) {
        if (!common.has(p.trim())) { out.push(p); continue; }
        if (!placed) { out.push(fact); placed = true; }
    }
    return out.length > 0 ? out.join("") : text;
}

type GuideSpot = Pick<Spot, "coords" | "region" | "timeZone" | "seasonalGuide" | "timeOfDayGuide">;

/**
 * スポットの季節と時間帯の案内を、決まり文句を替えた形で返す。項目の数と並びは変えない
 * （頁の段の有無と、題・説明の材料が変わらないように）。替えるものが無ければ元の配列のまま
 */
export function localizedGuides<T extends GuideSpot>(spot: T, common: ReadonlySet<string>): Pick<T, "seasonalGuide" | "timeOfDayGuide"> {
    const zone = lightZone(spot.coords, spot.region?.country, spot.timeZone);
    const coords = spot.coords;
    if (!zone || !coords) {
        return {
            ...(spot.seasonalGuide ? { seasonalGuide: spot.seasonalGuide } : {}),
            ...(spot.timeOfDayGuide ? { timeOfDayGuide: spot.timeOfDayGuide } : {}),
        } as Pick<T, "seasonalGuide" | "timeOfDayGuide">;
    }
    const swap = <G extends Guide>(list: G[] | undefined, factOf: (g: G) => string | null): G[] | undefined => {
        if (!list) return list;
        let changed = false;
        const used = new Set<string>();
        const out = list.map((g) => {
            const fact = factOf(g);
            const text = replaceCommon(g.text, common, fact, fact !== null && used.has(fact));
            if (fact !== null && text.includes(fact)) used.add(fact);
            if (text === g.text) return g;
            changed = true;
            return { ...g, text };
        });
        return changed ? out : list;
    };
    const seasonalGuide = swap(spot.seasonalGuide, (g) => seasonFact(g.season, coords, zone));
    const timeOfDayGuide = swap(spot.timeOfDayGuide, (g) => timeFact(g.time, coords, zone));
    // 無い鍵は返さない（`undefined` の鍵は RSC で "$undefined" として HTML に残る）
    return {
        ...(seasonalGuide ? { seasonalGuide } : {}),
        ...(timeOfDayGuide ? { timeOfDayGuide } : {}),
    } as Pick<T, "seasonalGuide" | "timeOfDayGuide">;
}

let commonCache: Set<string> | null = null;

/** 頁が使う形（台帳の決まり文句は、建てる頁の母集合から1回だけ数える） */
export function spotPageGuides<T extends GuideSpot>(spot: T): Pick<T, "seasonalGuide" | "timeOfDayGuide"> {
    commonCache ??= commonGuideSentences(visibleSpots(SPOTS));
    return localizedGuides(spot, commonCache);
}
