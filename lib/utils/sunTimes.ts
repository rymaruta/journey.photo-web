// lib/utils/sunTimes.ts
//
// **その場所・その日の光の時刻**（日の出・日の入り・ゴールデンアワー・ブルーアワー）と、日の出・日の入りの方角。
// 通信しない（座標と日付から計算する）。アプリ（`SunTimes.swift`）と同じ式・同じ試験の値。
//
// ## 何に使うか（owner・2026-09-30）
//
// 「行きたい場所の今日の撮影条件」を、**旅行プランの前日から最終日まで**、その日と翌日に
// 予定した撮影スポットについて出す（毎日全員に出すのではなく、行く人にだけ）。
// スポットの画面にも「今日の光」として出す。
//
// ## 式（2026-12-20 に精密な式へ替えた）
//
// 太陽の位置は Meeus『Astronomical Algorithms』25章の式（NOAA の太陽計算表と同じ）。
// 視赤緯・均時差・地球との距離を**その瞬間ごとに**出し、時刻はくり返しで詰める
// （南中の値を1日中使い回さない）。
//
// 以前は日の出の方程式（NOAA の簡略式）を写していて、**すべての時刻が約69秒遅れていた**
// （0.0008 日の補正を丸めの外で足していた）。表示も秒を切り捨てていたので、
// 国立天文台の暦と分まで合うのは 36.8% だった（2026 年・根室／東京／富山／宮崎／鹿児島の 3,650 件）。
// いまは **98.0%**（残りは ±1分・秒の端数が 30 秒の境目のもの）。高精度の天体暦（astropy）とは
// 中央値1秒・95% が 3 秒以内（世界 16 地点・2年ぶん）。
//
//   - 日の出・日の入り     太陽の上端が地平線。暦と同じく大気差 35′08″ と、その日の視半径
//                          （地球との距離で 15.7′〜16.3′ に変わる）・視差 8.8″ を入れる。
//                          **その日に日の出・日の入りがあるか**は、南中の赤緯と平均の視半径の
//                          高さ `SUNRISE_ALTITUDE`（≈ −0.852°）で決める（白夜・極夜の言い分けと同じ物差し）
//   - ゴールデンアワー     太陽の中心の高度 +6°〜−4°（英語は Golden hour。2026-10-03 にアプリと揃えて
//                          「マジックアワー」から呼び名を替えた）
//   - ブルーアワー         高度 −4°〜−6°
//
// 表示は分まで・**四捨五入**（`clockIn`）。「約」は付けない（天文の時刻として定義どおりの値なので）。
// 標高は入れない（暦と同じ海抜 0m・地平線が開けている前提）。
//
// 白夜・極夜で太陽がその高度を通らない日は `null`（作り話の時刻を出さない）。
//
// ## 方角（2026-10-03・撮影地ページの「光の時刻」）
//
// 日の出・日の入りの方位角を、**北から時計回りの度**で持つ（東 90°・南 180°・西 270°）。
// 日の出・日の入りの**その瞬間の**赤緯から球面三角の式で出す（朝と夕で別々に）。
// 国立天文台の暦と 0.5° 以内で合う（`__tests__/sunTimes.test.ts`）。
// 日の出・日の入りの時刻が出ない日（白夜・極夜）は方角も `null`。

export type SunEvent = Date | null;

export type SunTimes = {
    /** 日の出（上端が地平線） */
    sunrise: SunEvent;
    /** 日の入り */
    sunset: SunEvent;
    /** 朝のブルーアワー（−6°→−4°） */
    morningBlue: { start: SunEvent; end: SunEvent };
    /** 朝のゴールデンアワー（−4°→+6°） */
    morningGolden: { start: SunEvent; end: SunEvent };
    /** 夕方のゴールデンアワー（+6°→−4°） */
    eveningGolden: { start: SunEvent; end: SunEvent };
    /** 夕方のブルーアワー（−4°→−6°） */
    eveningBlue: { start: SunEvent; end: SunEvent };
    /** 日の出の方位角（度・北から時計回り）。日が昇らない／沈まない日は null */
    sunriseAzimuth: number | null;
    /** 日の入りの方位角（度・北から時計回り）。日が昇らない／沈まない日は null */
    sunsetAzimuth: number | null;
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

/** その瞬間の方位角（度・北から時計回り）。朝は東側、夕は西側 */
function azimuthAt(target: Target, lat: number, pos: SolarPosition, side: -1 | 1): number | null {
    const phi = lat * RAD, h = targetAltitude(target, pos) * RAD;
    const c = (Math.sin(pos.decl) - Math.sin(phi) * Math.sin(h)) / (Math.cos(phi) * Math.cos(h));
    if (!Number.isFinite(c)) return null;
    // 時刻がある日は方角も出す。白夜・極夜の境目では、時刻を出した赤緯とこの瞬間の赤緯がわずかに違い、
    // c が ±1 をほんの少し越える（真北・真南の近く）。越えたぶんは端に寄せる（2026-12-20 のレビュー）
    const a = Math.acos(Math.max(-1, Math.min(1, c))) / RAD;
    return side < 0 ? a : 360 - a;
}

const validLat = (lat: number) => Number.isFinite(lat) && Math.abs(lat) <= 90;

/**
 * その暦日の太陽の高さの幅（度）: 南中の高さ（いちばん高い）と、その反対側（いちばん低い）。
 * 時刻が出ない理由を言い分けるのに使う（白夜＝いちばん低くても沈まない・極夜＝いちばん高くても昇らない）。
 * 日の出・日の入りの有無は `SUNRISE_ALTITUDE` と比べる（−0.833° と比べると `sunTimes` と食い違う日が出る）
 */
export function sunAltitudeRange(ymd: string, coords: { lat: number; lng: number }): { max: number; min: number } | null {
    const day0 = dayStartUtc(ymd);
    if (day0 === null || !validLat(coords.lat) || !Number.isFinite(coords.lng)) return null;
    const decl = solarPosition(transitMs(day0, coords.lng)).decl / RAD;
    // 見る場所からの高さ（視差のぶん低い）。`sunTimes` の「通るか」の判定と同じ物差しにする
    const topo = (geo: number) => geo - PARALLAX_DEG * Math.cos(geo * RAD);
    return { max: topo(90 - Math.abs(coords.lat - decl)), min: topo(Math.abs(coords.lat + decl) - 90) };
}

/**
 * その時刻の太陽の中心の高さ（度・見る場所から・大気差なし）。**その瞬間の**赤緯と時角で出す。
 * 星空の暦（`spotSky.ts`）が天文薄明（−18°）の外かどうかを見るのに使う。
 * `ymd` は日付の読み違いを弾くためだけに見る（以前の式はその暦日の値で固定していた）
 */
export function sunAltitudeAt(ymd: string, coords: { lat: number; lng: number }, t: Date): number | null {
    if (dayStartUtc(ymd) === null || !validLat(coords.lat) || !Number.isFinite(coords.lng)) return null;
    const ms = t.getTime();
    const pos = solarPosition(ms);
    const H = (((ms % DAY_MS) + DAY_MS) % DAY_MS / 60_000 + pos.eqTimeMin + 4 * coords.lng) / 4 - 180;
    const phi = coords.lat * RAD;
    const s = Math.sin(phi) * Math.sin(pos.decl) + Math.cos(phi) * Math.cos(pos.decl) * Math.cos(H * RAD);
    const alt = Math.asin(Math.max(-1, Math.min(1, s))) / RAD;
    return alt - PARALLAX_DEG * Math.cos(alt * RAD);
}

/** その暦日の南中の時刻（太陽がいちばん高い）。星空の暦が「その日の昼から翌日の昼まで」を刻む起点 */
export function solarNoon(ymd: string, lng: number): Date | null {
    const day0 = dayStartUtc(ymd);
    if (day0 === null || !Number.isFinite(lng)) return null;
    return new Date(Math.round(transitMs(day0, lng)));
}

export function sunTimes(ymd: string, coords: { lat: number; lng: number }): SunTimes | null {
    const day0 = dayStartUtc(ymd);
    if (day0 === null || !validLat(coords.lat) || !Number.isFinite(coords.lng)) return null;
    const at = (target: Target, side: -1 | 1): SunEvent => {
        const c = crossing(day0, coords, target, side);
        return c === null ? null : new Date(Math.round(c.ms));
    };
    // 日の出・日の入りの時刻が出る日だけ方角を出す（時刻の無い日に方角だけ言わない）
    const rise = crossing(day0, coords, "edge", -1);
    const set = crossing(day0, coords, "edge", 1);
    return {
        sunrise: rise === null ? null : new Date(Math.round(rise.ms)),
        sunset: set === null ? null : new Date(Math.round(set.ms)),
        morningBlue: { start: at(-6, -1), end: at(-4, -1) },
        morningGolden: { start: at(-4, -1), end: at(6, -1) },
        eveningGolden: { start: at(6, 1), end: at(-4, 1) },
        eveningBlue: { start: at(-4, 1), end: at(-6, 1) },
        sunriseAzimuth: rise === null ? null : azimuthAt("edge", coords.lat, rise.pos, -1),
        sunsetAzimuth: set === null ? null : azimuthAt("edge", coords.lat, set.pos, 1),
    };
}

/**
 * 国（台帳の `region.country`・日本語表記）→ 時刻帯。**時刻帯が1つの国だけ**。
 * 無い国は `null`——時刻をその土地の時計で言えないので、時刻を出さない
 * （利用者の端末の時計で言うと、旅先では読み違える）。日本の行は国を持たないことがある（無ければ日本）
 *
 * 2026-10-07 判断: 海外のスポットを大きく増やすので、アジア・中東・アフリカ・米州・欧州の
 * **時刻帯が1つの国**を足した。アメリカ・カナダ・オーストラリア・ブラジル・メキシコ・ロシア・
 * インドネシア・モンゴル・チリ（イースター島）・エクアドル（ガラパゴス）・ニュージーランド（チャタム）
 * のように**時刻帯が複数ある国は表に入れない**——台帳の行に `timeZone`（IANA 名）を書く
 * （`spotTimeZone` が先に見る）。書いていない行は節を出さない（推測で時計を決めない）。
 * **アプリの `SunTimes.countryTimeZones` と同じ表**（verify が突き合わせる）
 */
export const COUNTRY_TIME_ZONES: Readonly<Record<string, string>> = {
    日本: "Asia/Tokyo",
    // 欧州
    フランス: "Europe/Paris",
    スペイン: "Europe/Madrid",
    フィンランド: "Europe/Helsinki",
    イタリア: "Europe/Rome",
    ドイツ: "Europe/Berlin",
    チェコ: "Europe/Prague",
    スイス: "Europe/Zurich",
    ギリシャ: "Europe/Athens",
    イギリス: "Europe/London",
    オランダ: "Europe/Amsterdam",
    ポルトガル: "Europe/Lisbon",
    クロアチア: "Europe/Zagreb",
    バチカン市国: "Europe/Vatican",
    オーストリア: "Europe/Vienna",
    アイルランド: "Europe/Dublin",
    ベルギー: "Europe/Brussels",
    ルクセンブルク: "Europe/Luxembourg",
    モナコ: "Europe/Monaco",
    デンマーク: "Europe/Copenhagen",
    ノルウェー: "Europe/Oslo",
    スウェーデン: "Europe/Stockholm",
    アイスランド: "Atlantic/Reykjavik",
    エストニア: "Europe/Tallinn",
    ラトビア: "Europe/Riga",
    リトアニア: "Europe/Vilnius",
    ポーランド: "Europe/Warsaw",
    スロバキア: "Europe/Bratislava",
    ハンガリー: "Europe/Budapest",
    スロベニア: "Europe/Ljubljana",
    "ボスニア・ヘルツェゴビナ": "Europe/Sarajevo",
    セルビア: "Europe/Belgrade",
    モンテネグロ: "Europe/Podgorica",
    アルバニア: "Europe/Tirane",
    北マケドニア: "Europe/Skopje",
    ルーマニア: "Europe/Bucharest",
    ブルガリア: "Europe/Sofia",
    マルタ: "Europe/Malta",
    ジョージア: "Asia/Tbilisi",
    アルメニア: "Asia/Yerevan",
    // アジア
    韓国: "Asia/Seoul",
    台湾: "Asia/Taipei",
    中国: "Asia/Shanghai",
    香港: "Asia/Hong_Kong",
    マカオ: "Asia/Macau",
    タイ: "Asia/Bangkok",
    ベトナム: "Asia/Ho_Chi_Minh",
    カンボジア: "Asia/Phnom_Penh",
    ラオス: "Asia/Vientiane",
    ミャンマー: "Asia/Yangon",
    マレーシア: "Asia/Kuala_Lumpur",
    シンガポール: "Asia/Singapore",
    フィリピン: "Asia/Manila",
    インド: "Asia/Kolkata",
    ネパール: "Asia/Kathmandu",
    ブータン: "Asia/Thimphu",
    スリランカ: "Asia/Colombo",
    モルディブ: "Indian/Maldives",
    ウズベキスタン: "Asia/Tashkent",
    ブルネイ: "Asia/Brunei",
    // 中東
    トルコ: "Europe/Istanbul",
    イスラエル: "Asia/Jerusalem",
    ヨルダン: "Asia/Amman",
    アラブ首長国連邦: "Asia/Dubai",
    カタール: "Asia/Qatar",
    オマーン: "Asia/Muscat",
    サウジアラビア: "Asia/Riyadh",
    イラン: "Asia/Tehran",
    // アフリカ
    エジプト: "Africa/Cairo",
    モロッコ: "Africa/Casablanca",
    チュニジア: "Africa/Tunis",
    ケニア: "Africa/Nairobi",
    タンザニア: "Africa/Dar_es_Salaam",
    エチオピア: "Africa/Addis_Ababa",
    ナミビア: "Africa/Windhoek",
    南アフリカ: "Africa/Johannesburg",
    モーリシャス: "Indian/Mauritius",
    // 米州
    キューバ: "America/Havana",
    ジャマイカ: "America/Jamaica",
    グアテマラ: "America/Guatemala",
    コスタリカ: "America/Costa_Rica",
    パナマ: "America/Panama",
    コロンビア: "America/Bogota",
    ペルー: "America/Lima",
    ボリビア: "America/La_Paz",
    アルゼンチン: "America/Argentina/Buenos_Aires",
    ウルグアイ: "America/Montevideo",
    // オセアニア
    フィジー: "Pacific/Fiji",
    パラオ: "Pacific/Palau",
};

export function timeZoneForCountry(country: string | undefined | null): string | null {
    return COUNTRY_TIME_ZONES[(country ?? "").trim() || "日本"] ?? null;
}

/** IANA の時刻帯の名前として読めるか（"America/New_York" など。"JST"・"+09:00" のような略号・ずれは受けない） */
export function isTimeZoneName(name: string | undefined | null): name is string {
    const n = (name ?? "").trim();
    if (!/^[A-Za-z][A-Za-z0-9_+\-]*(\/[A-Za-z0-9_+\-]+)+$/.test(n)) return false;
    try {
        new Intl.DateTimeFormat("en-US", { timeZone: n });
        return true;
    } catch {
        return false;
    }
}

/**
 * スポットの時刻帯。**台帳の行の `timeZone`（IANA 名）があればそれ**、無ければ国の表
 * （2026-10-07 判断: アメリカ・カナダ・オーストラリアのように時刻帯が複数ある国は、国から決められない）。
 * `timeZone` が読めない名前なら、国の表に落とす（台帳の書き損じで節を消さない。台帳のテストが見張る）。
 * **アプリの `SunTimes.timeZone(for:country:)` と同じ順**
 */
export function spotTimeZone(timeZone: string | undefined | null, country: string | undefined | null): string | null {
    if (isTimeZoneName(timeZone)) return timeZone.trim();
    return timeZoneForCountry(country);
}

/**
 * 分へ四捨五入した瞬間。**時刻（`clockIn`）と日付（`todayIn` など）を同じ瞬間から出す**ときに使う
 * （23:59:30 以降を時刻だけ繰り上げると、日付は今日のまま「00:00」になる）
 */
export function roundToMinute(t: Date): Date {
    return new Date(Math.floor((t.getTime() + 30_000) / 60_000) * 60_000);
}

/** その時刻帯での "HH:MM"（24時間・分へ四捨五入）。null は「—」ではなく null のまま返す（画面が行ごと出さない） */
export function clockIn(timeZone: string, t: SunEvent): string | null {
    if (!t) return null;
    try {
        // 分へ**四捨五入**する（2026-12-20）。秒を切り捨てると、国立天文台の暦（分未満を四捨五入）より
        // 平均 30 秒早い時刻を言うことになる。`Intl` は秒を切り捨てるので、30 秒足してから分で切る
        return new Intl.DateTimeFormat("ja-JP", { timeZone, hour: "2-digit", minute: "2-digit", hour12: false }).format(roundToMinute(t));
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
