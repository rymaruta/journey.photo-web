/**
 * **その場所・その日の光の時刻**（日の出・日の入り・ゴールデンアワー・ブルーアワー）。
 *
 * `lib/utils/sunTimes.ts` の**写し**。api-user は `src/` の外を読まない
 * （`tsconfig.json` の `rootDir`）ので、`badges.ts` の `sunriseSunset` と同じく
 * 式をここに持つ。**式は1文字も変えない**——`scripts/__tests__/lightParity.test.ts` が
 * 全部の時刻をミリ秒まで突き合わせる。
 *
 * 式は Meeus『Astronomical Algorithms』25章（NOAA の太陽計算表と同じ）・2026-12-20 から。
 * 国立天文台の暦と分まで 98.0% 合う（残りは ±1分）。式の説明は `lib/utils/sunTimes.ts` の見出し。
 *
 *   - 日の出・日の入り     太陽の上端が地平線（大気差 35′08″・その日の視半径・視差）
 *   - ゴールデンアワー     太陽の中心の高度 +6°〜−4°
 *   - ブルーアワー         高度 −4°〜−6°
 *
 * 表示（`clockIn`）は分へ四捨五入。
 *
 * 白夜・極夜で太陽がその高度を通らない日は `null`（作り話の時刻を出さない）。
 */

export type SunEvent = Date | null;

export type SunTimes = {
    sunrise: SunEvent;
    sunset: SunEvent;
    morningBlue: { start: SunEvent; end: SunEvent };
    morningGolden: { start: SunEvent; end: SunEvent };
    eveningGolden: { start: SunEvent; end: SunEvent };
    eveningBlue: { start: SunEvent; end: SunEvent };
};

const RAD = Math.PI / 180;
const J2000 = 2451545.0;
const DAY_MS = 86_400_000;
/** 1970-01-01T00:00Z の儒略日 */
const JD_UNIX_EPOCH = 2440587.5;
/** TT − UT（秒）。2020年代はおよそ 69 秒。太陽の位置への効きは 0.001° に満たない */
const DELTA_T_S = 69;
/** 日の出・日の入りの大気差（国立天文台の暦と同じ 35′08″） */
const REFRACTION_DEG = 35 / 60 + 8 / 3600;
/** 太陽の赤道地平視差（8.794″）。見る場所の高度は地心の高度よりこのぶん低い */
const PARALLAX_DEG = 8.794 / 3600;
/** 1天文単位での太陽の視半径（度） */
const SEMIDIAMETER_1AU_DEG = 959.63 / 3600;
/**
 * **日の出・日の入りがあるかどうか**を決める地平線の高さ（太陽の中心・度）＝ −(35′08″＋15′59.6″) ≈ −0.852°。
 * 白夜・極夜の言い分け（`sunAltitudeRange` と比べる側: `lightCalendar`・`spotLight`・`spotGuideFacts`・`spotSky`）は
 * **必ずこの値で比べる**。`sunTimes` も「その日に日の出・日の入りがあるか」をこの値と南中の赤緯で決めるので、
 * 両者は食い違わない（時刻そのものは、その日の視半径で詰める）。2026-12-20 までは −0.833° だった
 */
export const SUNRISE_ALTITUDE = -(REFRACTION_DEG + SEMIDIAMETER_1AU_DEG);

const toJulian = (ms: number) => ms / DAY_MS + JD_UNIX_EPOCH;

type SolarPosition = { decl: number; eqTimeMin: number; semidiameterDeg: number };

/** その瞬間（UT の ms）の太陽の視赤緯（ラジアン）・均時差（分）・視半径（度） */
function solarPosition(ms: number): SolarPosition {
    const T = (toJulian(ms) + DELTA_T_S / 86_400 - J2000) / 36525;
    const L0 = (((280.46646 + T * (36000.76983 + 0.0003032 * T)) % 360) + 360) % 360;
    const M = 357.52911 + T * (35999.05029 - 0.0001537 * T);
    const e = 0.016708634 - T * (0.000042037 + 0.0000001267 * T);
    const Mr = M * RAD;
    const C = Math.sin(Mr) * (1.914602 - T * (0.004817 + 0.000014 * T))
        + Math.sin(2 * Mr) * (0.019993 - 0.000101 * T)
        + Math.sin(3 * Mr) * 0.000289;
    const omega = (125.04 - 1934.136 * T) * RAD;
    const lambda = (L0 + C - 0.00569 - 0.00478 * Math.sin(omega)) * RAD;
    const eps0 = 23 + (26 + (21.448 - T * (46.815 + T * (0.00059 - T * 0.001813))) / 60) / 60;
    const eps = (eps0 + 0.00256 * Math.cos(omega)) * RAD;
    const decl = Math.asin(Math.sin(eps) * Math.sin(lambda));
    const y = Math.tan(eps / 2) ** 2;
    const L0r = L0 * RAD;
    const E = y * Math.sin(2 * L0r) - 2 * e * Math.sin(Mr) + 4 * e * y * Math.sin(Mr) * Math.cos(2 * L0r)
        - 0.5 * y * y * Math.sin(4 * L0r) - 1.25 * e * e * Math.sin(2 * Mr);
    const distanceAu = 1.000001018 * (1 - e * e) / (1 + e * Math.cos(Mr + C * RAD));
    return { decl, eqTimeMin: (4 * E) / RAD, semidiameterDeg: SEMIDIAMETER_1AU_DEG / distanceAu };
}

/** その暦日（"YYYY-MM-DD"）の 00:00 UT。読めなければ null */
function dayStartUtc(ymd: string): number | null {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd);
    return m ? Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : null;
}

/**
 * 均時差 `eqTimeMin` のときの、その暦日の南中（UT の ms）。
 * 日付の 12:00 UT を土台に経度で補正する——南中はその土地の正午付近に来るので、
 * 経度 −180〜+180 のどこでも「その暦日の昼」の南中になる
 */
const noonWith = (day0: number, lng: number, eqTimeMin: number) => day0 + (720 - 4 * lng - eqTimeMin) * 60_000;

/** その暦日の南中（UT の ms）。均時差をその時刻で取り直して詰める */
function transitMs(day0: number, lng: number): number {
    let t = noonWith(day0, lng, 0);
    for (let i = 0; i < 3; i++) t = noonWith(day0, lng, solarPosition(t).eqTimeMin);
    return t;
}

/** 見る場所での高度（度）を、地心の高度に直す（視差のぶん高い） */
const geocentric = (altitudeDeg: number) => altitudeDeg + PARALLAX_DEG * Math.cos(altitudeDeg * RAD);

/** 太陽の中心が地心の高度 `altitude`（度）を通る時角（ラジアン）。通らなければ null */
function hourAngle(altitudeDeg: number, lat: number, decl: number): number | null {
    const phi = lat * RAD;
    const c = (Math.sin(altitudeDeg * RAD) - Math.sin(phi) * Math.sin(decl)) / (Math.cos(phi) * Math.cos(decl));
    if (!Number.isFinite(c) || c < -1 || c > 1) return null;
    return Math.acos(c);
}

/** 求める高度。`"edge"` は日の出・日の入り（上端・大気差込み）、数は太陽の中心の高度（度） */
type Target = "edge" | number;
const targetAltitude = (target: Target, pos: SolarPosition) =>
    target === "edge" ? -(REFRACTION_DEG + pos.semidiameterDeg) : target;

/**
 * 太陽がその高度を通る瞬間（UT の ms）。`side` −1 は朝・+1 は夕。
 *
 * **通るかどうかは、その日の南中の赤緯で決める**（`sunAltitudeRange` と同じ赤緯・同じ高さ）。
 * 朝と夕で同じ判定なので、日の出だけ・日の入りだけが無い日は作らない（白夜・極夜の言い分けが
 * 「両方あるか、両方無いか」を前提にしている・2026-12-20 のレビュー）。
 * 通る日は、その時刻の赤緯・均時差で取り直して詰める（1秒より小さく動かなくなるまで・最大 12 回）。
 * 白夜・極夜の境目で詰める途中に通らなくなったら、南中の赤緯で出した時刻を使う
 */
function crossing(day0: number, coords: { lat: number; lng: number }, target: Target, side: -1 | 1): { ms: number; pos: SolarPosition } | null {
    const noonMs = transitMs(day0, coords.lng);
    const p0 = solarPosition(noonMs);
    const classify = target === "edge" ? SUNRISE_ALTITUDE : target;
    const w0 = hourAngle(geocentric(classify), coords.lat, p0.decl);
    if (w0 === null) return null;
    const first = noonWith(day0, coords.lng, p0.eqTimeMin) + side * (w0 / RAD) * 4 * 60_000;
    let t = noonMs;
    for (let i = 0; i < 12; i++) {
        const pos = solarPosition(t);
        const w = hourAngle(geocentric(targetAltitude(target, pos)), coords.lat, pos.decl);
        if (w === null) return { ms: first, pos: solarPosition(first) };
        const next = noonWith(day0, coords.lng, pos.eqTimeMin) + side * (w / RAD) * 4 * 60_000;
        const done = Math.abs(next - t) < 1000;
        t = next;
        if (done) break;
    }
    return { ms: t, pos: solarPosition(t) };
}

const validLat = (lat: number) => Number.isFinite(lat) && Math.abs(lat) <= 90;

export function sunTimes(ymd: string, coords: { lat: number; lng: number }): SunTimes | null {
    const day0 = dayStartUtc(ymd);
    if (day0 === null || !validLat(coords.lat) || !Number.isFinite(coords.lng)) return null;
    const at = (target: Target, side: -1 | 1): SunEvent => {
        const c = crossing(day0, coords, target, side);
        return c === null ? null : new Date(Math.round(c.ms));
    };
    return {
        sunrise: at("edge", -1),
        sunset: at("edge", 1),
        morningBlue: { start: at(-6, -1), end: at(-4, -1) },
        morningGolden: { start: at(-4, -1), end: at(6, -1) },
        eveningGolden: { start: at(6, 1), end: at(-4, 1) },
        eveningBlue: { start: at(-4, 1), end: at(-6, 1) },
    };
}

/** その時刻帯での "HH:MM"（24時間・分へ四捨五入）。読めなければ null */
export function clockIn(timeZone: string, t: SunEvent): string | null {
    if (!t) return null;
    try {
        // 分へ四捨五入（`lib/utils/sunTimes.ts` の `clockIn` と同じ・2026-12-20）
        const rounded = new Date(Math.floor((t.getTime() + 30_000) / 60_000) * 60_000);
        return new Intl.DateTimeFormat("ja-JP", { timeZone, hour: "2-digit", minute: "2-digit", hour12: false }).format(rounded);
    } catch {
        return null;
    }
}

/** その時刻帯での今日（"YYYY-MM-DD"） */
export function todayIn(timeZone: string, now: Date = new Date()): string | null {
    try {
        const parts = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(now);
        const get = (t: string) => parts.find((p) => p.type === t)?.value;
        const y = get("year"), mo = get("month"), d = get("day");
        return y && mo && d ? `${y}-${mo}-${d}` : null;
    } catch {
        return null;
    }
}

/** 暦日に n 日足す（"YYYY-MM-DD"。時刻帯に依らない暦の計算） */
export function addDays(ymd: string, n: number): string {
    const [y, m, d] = ymd.split("-").map(Number);
    return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}
