// lib/data/spotGuideFacts.ts（サーバー専用）
//
// **撮影ガイドの決まり文句を、その場所で計算した事実に替える**（2026-11-29 判断・集客の計画の案6）。
//
// 台帳の季節と時間帯の案内（`seasonalGuide`・`timeOfDayGuide`）には、多くの頁で同じ文がある
// （「春はやわらかい光で、全体を穏やかな明るさで写せます。」が 42頁など。2026-11-29 に数えて、
// 5頁以上に出る文が 192通り、それを含む頁が 1,039頁）。どこの頁にも言える文は、その場所の手がかりにならない。
//
// ここでは、そういう文を**その場所の座標から計算した事実**に替える:
//
//   季節     その季節の真ん中の月（15日）の日の出と日の入り、昼の長さ
//   夜明け   6月と12月の朝のブルーアワー
//   朝       6月と12月の日の出の時刻と方角
//   日中     6月と12月の、太陽がいちばん高くなる時刻と高さ
//   夕方     6月と12月の夕方のゴールデンアワー
//   日没後   6月と12月の夕方のブルーアワー
//   夜       天の川の中心が暗い空で見える高さに来る月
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
import { clockIn, solarNoon, sunAltitudeRange, sunTimes, type SunEvent } from "../utils/sunTimes";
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

/** "05:12" → "5時12分"、"17:00" → "17時"、"翌00:10" → "翌日の0時10分"。時刻が無ければ null */
function jaClock(timeZone: string, t: SunEvent, earlier?: SunEvent): string | null {
    const c = clockIn(timeZone, t);
    if (!c) return null;
    const [h, m] = c.split(":").map(Number);
    const e = earlier ? clockIn(timeZone, earlier) : null;
    const next = e !== null && c < e;
    return `${next ? "翌日の" : ""}${h}時${m === 0 ? "" : `${m}分`}`;
}

/** 方角「西北西（283°）」 */
const jaDirection = (deg: number) => `${compass(deg, true)}（${Math.round(deg) % 360}°）`;

/** 季節の真ん中の月。南半球は半年ずらす（その土地の季節で言う） */
export function seasonMonth(season: SpotSeason, lat: number): number {
    const north: Record<SpotSeason, number> = { spring: 4, summer: 7, autumn: 10, winter: 1 };
    const m = north[season];
    return lat < 0 ? ((m + 5) % 12) + 1 : m;
}

/** 昼の長さ「13時間1分」 */
function dayLength(rise: Date, set: Date): string {
    const minutes = Math.round((set.getTime() - rise.getTime()) / 60_000);
    const h = Math.floor(minutes / 60), m = minutes % 60;
    if (h === 0) return `${m}分`;
    return m === 0 ? `${h}時間` : `${h}時間${m}分`;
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
        return alt.min > -0.833
            ? `${month}月中ごろは白夜で、一日中太陽が沈みません。`
            : `${month}月中ごろは極夜で、一日中太陽が昇りません。`;
    }
    const rise = jaClock(timeZone, t.sunrise);
    const set = jaClock(timeZone, t.sunset, t.sunrise);
    if (!rise || !set) return null;
    // 1つの文にまとめる（文を分けると、時刻の無い後ろの文が近くの頁と同じになる）。方角は朝と夕方の項目と光の時刻の節が言う
    return `${month}月中ごろは日の出が${rise}、日の入りが${set}で、昼の長さは${dayLength(t.sunrise, t.sunset)}です。`;
}

/** 6月と12月の2つの値を「6月中ごろが…、12月中ごろが…」と並べる。どちらかが null なら null */
function twoMonths(make: (month: number) => string | null): string | null {
    const june = make(6), dec = make(12);
    return june && dec ? `6月中ごろが${june}、12月中ごろが${dec}` : null;
}

/** 時間帯の項目に入れる事実。計算できなければ null */
export function timeFact(time: string, coords: Coords, timeZone: string): string | null {
    const at = (month: number) => sunTimes(ymdOf(month), coords);
    const span = (start: SunEvent, end: SunEvent) => {
        const a = jaClock(timeZone, start);
        const b = jaClock(timeZone, end, start);
        return a && b ? `${a}から${b}` : null;
    };
    switch (time) {
        case "dawn": {
            const s = twoMonths((m) => { const t = at(m); return t ? span(t.morningBlue.start, t.morningBlue.end) : null; });
            return s ? `日の出前のブルーアワーは、${s}です。` : null;
        }
        case "morning": {
            const s = twoMonths((m) => {
                const t = at(m);
                const c = t ? jaClock(timeZone, t.sunrise) : null;
                return t && c && t.sunriseAzimuth != null ? `${c}で${jaDirection(t.sunriseAzimuth)}` : null;
            });
            return s ? `日の出は、${s}です。` : null;
        }
        case "day": {
            const s = twoMonths((m) => {
                const noon = solarNoon(ymdOf(m), coords.lng);
                const alt = sunAltitudeRange(ymdOf(m), coords);
                const c = noon ? jaClock(timeZone, noon) : null;
                return c && alt && alt.max > 0 ? `${c}で高さ${Math.round(alt.max)}°` : null;
            });
            return s ? `太陽がいちばん高くなるのは、${s}です。` : null;
        }
        case "goldenHour": {
            const s = twoMonths((m) => { const t = at(m); return t ? span(t.eveningGolden.start, t.eveningGolden.end) : null; });
            return s ? `夕方のゴールデンアワーは、${s}です。` : null;
        }
        case "dusk": {
            const s = twoMonths((m) => { const t = at(m); return t ? span(t.eveningBlue.start, t.eveningBlue.end) : null; });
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
