import { describe, it, expect } from "vitest";
import { sunTimes, sunAltitudeAt, sunAltitudeRange, solarNoon, clockIn, roundToMinute, SUNRISE_ALTITUDE, timeZoneForCountry, todayIn } from "../sunTimes";

/**
 * その場所・その日の光の時刻。2026-12-20 に精密な式（Meeus 25章）へ替えたときの試験。
 *
 * - **国立天文台の暦**（暦計算室「各地のこよみ」・2026年）の日の出・日の入りと方角を、そのまま写して突き合わせる。
 *   根室・東京・鹿児島の各月1日と15日（72日・144件）。暦は分未満を四捨五入しているので、
 *   こちらも `clockIn`（四捨五入）で比べる
 * - 薄明（±6°・−4°）は暦に無いので、**高精度の天体暦**（astropy 8.0・視差込み・大気差なし）で
 *   求めた時刻を写して比べる（世界 7 地点）
 *
 * 以前の式（日の出の方程式の写し）は、すべての時刻が約69秒遅れ、秒を切り捨てて表示していたため、
 * 暦と分まで合うのは 36.8% だった（この試験の「95% 以上」で落ちる）
 */
const TOKYO = { lat: 35.6895, lng: 139.6917 };
const t = (tz: string, d: Date | null) => clockIn(tz, d);

/** [日付, 日の出, 日の出の方角, 日の入り, 日の入りの方角]（国立天文台の暦・日本時間・方角は北から時計回り） */
type NaojRow = [string, string, number, string, number];
const NAOJ_2026: { name: string; lat: number; lng: number; rows: NaojRow[] }[] = [
    { name: "根室", lat: 43.3333, lng: 145.5833, rows: [
        ["2026-01-01", "06:50", 121.6, "15:52", 238.5],
        ["2026-01-15", "06:47", 118.9, "16:07", 241.2],
        ["2026-02-01", "06:34", 113.1, "16:29", 247.1],
        ["2026-02-15", "06:16", 106.9, "16:48", 253.3],
        ["2026-03-01", "05:55", 99.8, "17:06", 260.4],
        ["2026-03-15", "05:31", 92.3, "17:23", 267.9],
        ["2026-04-01", "05:00", 83.1, "17:44", 277.1],
        ["2026-04-15", "04:36", 75.9, "18:00", 284.4],
        ["2026-05-01", "04:11", 68.4, "18:19", 291.9],
        ["2026-05-15", "03:54", 62.8, "18:35", 297.4],
        ["2026-06-01", "03:40", 58.1, "18:51", 302.1],
        ["2026-06-15", "03:37", 56.1, "19:00", 303.9],
        ["2026-07-01", "03:41", 56.4, "19:02", 303.6],
        ["2026-07-15", "03:51", 58.7, "18:56", 301.2],
        ["2026-08-01", "04:07", 63.8, "18:40", 296],
        ["2026-08-15", "04:22", 69.5, "18:22", 290.3],
        ["2026-09-01", "04:41", 77.6, "17:54", 282.1],
        ["2026-09-15", "04:56", 84.8, "17:29", 274.9],
        ["2026-10-01", "05:14", 93.4, "17:00", 266.3],
        ["2026-10-15", "05:31", 100.8, "16:36", 259],
        ["2026-11-01", "05:52", 109, "16:10", 250.8],
        ["2026-11-15", "06:10", 114.8, "15:54", 245],
        ["2026-12-01", "06:29", 119.7, "15:43", 240.2],
        ["2026-12-15", "06:43", 121.9, "15:43", 238.1],
    ] },
    { name: "東京", lat: 35.6581, lng: 139.7414, rows: [
        ["2026-01-01", "06:51", 118.1, "16:38", 242],
        ["2026-01-15", "06:50", 115.7, "16:51", 244.4],
        ["2026-02-01", "06:41", 110.7, "17:08", 249.5],
        ["2026-02-15", "06:28", 105.2, "17:22", 255],
        ["2026-03-01", "06:11", 98.9, "17:36", 261.3],
        ["2026-03-15", "05:52", 92.2, "17:48", 268.1],
        ["2026-04-01", "05:28", 84, "18:02", 276.3],
        ["2026-04-15", "05:09", 77.5, "18:14", 282.8],
        ["2026-05-01", "04:50", 70.8, "18:27", 289.4],
        ["2026-05-15", "04:36", 66, "18:39", 294.2],
        ["2026-06-01", "04:27", 61.9, "18:51", 298.3],
        ["2026-06-15", "04:25", 60.2, "18:58", 299.9],
        ["2026-07-01", "04:29", 60.4, "19:01", 299.6],
        ["2026-07-15", "04:36", 62.4, "18:57", 297.5],
        ["2026-08-01", "04:49", 66.9, "18:46", 293],
        ["2026-08-15", "05:00", 71.8, "18:31", 287.9],
        ["2026-09-01", "05:13", 79, "18:09", 280.7],
        ["2026-09-15", "05:23", 85.5, "17:49", 274.3],
        ["2026-10-01", "05:35", 93.1, "17:26", 266.6],
        ["2026-10-15", "05:47", 99.7, "17:06", 260.1],
        ["2026-11-01", "06:02", 107.1, "16:46", 252.7],
        ["2026-11-15", "06:16", 112.2, "16:35", 247.7],
        ["2026-12-01", "06:32", 116.4, "16:28", 243.5],
        ["2026-12-15", "06:43", 118.4, "16:29", 241.6],
    ] },
    { name: "鹿児島", lat: 31.6, lng: 130.55, rows: [
        ["2026-01-01", "07:17", 116.7, "17:25", 243.3],
        ["2026-01-15", "07:18", 114.5, "17:37", 245.6],
        ["2026-02-01", "07:11", 109.7, "17:52", 250.4],
        ["2026-02-15", "07:00", 104.5, "18:04", 255.7],
        ["2026-03-01", "06:45", 98.5, "18:16", 261.7],
        ["2026-03-15", "06:28", 92.1, "18:26", 268.1],
        ["2026-04-01", "06:07", 84.3, "18:37", 275.9],
        ["2026-04-15", "05:50", 78.1, "18:46", 282.1],
        ["2026-05-01", "05:33", 71.8, "18:57", 288.4],
        ["2026-05-15", "05:22", 67.2, "19:07", 292.9],
        ["2026-06-01", "05:14", 63.3, "19:18", 296.8],
        ["2026-06-15", "05:12", 61.7, "19:24", 298.3],
        ["2026-07-01", "05:16", 61.9, "19:27", 298],
        ["2026-07-15", "05:23", 63.8, "19:24", 296],
        ["2026-08-01", "05:34", 68, "19:14", 291.8],
        ["2026-08-15", "05:43", 72.8, "19:02", 287],
        ["2026-09-01", "05:53", 79.6, "18:42", 280.2],
        ["2026-09-15", "06:01", 85.8, "18:24", 274],
        ["2026-10-01", "06:11", 93.1, "18:03", 266.7],
        ["2026-10-15", "06:21", 99.3, "17:46", 260.4],
        ["2026-11-01", "06:33", 106.3, "17:29", 253.5],
        ["2026-11-15", "06:45", 111.2, "17:19", 248.7],
        ["2026-12-01", "06:59", 115.2, "17:14", 244.7],
        ["2026-12-15", "07:09", 117, "17:16", 243],
    ] },
];

/** [名前, 日付, 緯度, 経度, [朝 −6°, 朝 −4°, 朝 +6°, 夕 +6°, 夕 −4°, 夕 −6°]]（太陽の中心の高度・UTC・秒に丸め） */
const ASTROPY: [string, string, number, number, string[]][] = [
    ["tokyo", "2024-09-27", 35.6895, 139.6917, ["2024-09-26T20:07:32Z", "2024-09-26T20:17:23Z", "2024-09-26T21:06:45Z", "2024-09-27T07:57:03Z", "2024-09-27T08:46:21Z", "2024-09-27T08:56:12Z"]],
    ["paris", "2024-06-21", 48.8566, 2.3522, ["2024-06-21T03:04:23Z", "2024-06-21T03:21:35Z", "2024-06-21T04:37:05Z", "2024-06-21T19:07:56Z", "2024-06-21T20:23:25Z", "2024-06-21T20:40:37Z"]],
    ["singapore", "2026-03-21", 1.29, 103.85, ["2026-03-20T22:47:54Z", "2026-03-20T22:55:54Z", "2026-03-20T23:35:54Z", "2026-03-21T10:47:46Z", "2026-03-21T11:27:46Z", "2026-03-21T11:35:46Z"]],
    ["capetown", "2026-12-21", -33.92, 18.42, ["2026-12-21T03:02:39Z", "2026-12-21T03:14:07Z", "2026-12-21T04:08:45Z", "2026-12-21T17:19:58Z", "2026-12-21T18:14:37Z", "2026-12-21T18:26:05Z"]],
    ["reykjavik", "2026-09-21", 64.15, -21.94, ["2026-09-21T06:19:41Z", "2026-09-21T06:38:29Z", "2026-09-21T08:10:55Z", "2026-09-21T18:29:18Z", "2026-09-21T20:01:20Z", "2026-09-21T20:20:01Z"]],
    ["honolulu", "2026-06-05", 21.31, -157.86, ["2026-06-05T15:24:01Z", "2026-06-05T15:33:38Z", "2026-06-05T16:20:38Z", "2026-06-06T04:39:30Z", "2026-06-06T05:26:32Z", "2026-06-06T05:36:09Z"]],
    ["ushuaia", "2026-12-21", -54.8, -68.3, ["2026-12-21T06:53:58Z", "2026-12-21T07:18:05Z", "2026-12-21T08:52:40Z", "2026-12-22T00:10:03Z", "2026-12-22T01:44:39Z", "2026-12-22T02:08:46Z"]],
];

const minutesOf = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));

describe("国立天文台の暦と突き合わせる（2026年・根室／東京／鹿児島）", () => {
    const cases = NAOJ_2026.flatMap((c) => c.rows.flatMap(([ymd, rise, riseAz, set, setAz]) => {
        const s = sunTimes(ymd, c)!;
        return [
            { label: `${c.name} ${ymd} 日の出`, ours: t("Asia/Tokyo", s.sunrise)!, naoj: rise, az: s.sunriseAzimuth!, naojAz: riseAz },
            { label: `${c.name} ${ymd} 日の入り`, ours: t("Asia/Tokyo", s.sunset)!, naoj: set, az: s.sunsetAzimuth!, naojAz: setAz },
        ];
    }));

    it("144件すべてが1分以内・95% 以上が分まで同じ", () => {
        expect(cases).toHaveLength(144);
        const off = cases.filter((c) => c.ours !== c.naoj);
        for (const c of off) expect(Math.abs(minutesOf(c.ours) - minutesOf(c.naoj)), c.label).toBe(1);
        expect(off.length / cases.length, off.map((c) => `${c.label} ${c.ours}≠${c.naoj}`).join(" / ")).toBeLessThanOrEqual(0.05);
    });

    it("東京 2026-01-01: 日の出 06:51・日の入り 16:38（暦の値そのもの）", () => {
        const s = sunTimes("2026-01-01", { lat: 35.6581, lng: 139.7414 })!;
        expect(t("Asia/Tokyo", s.sunrise)).toBe("06:51");
        expect(t("Asia/Tokyo", s.sunset)).toBe("16:38");
    });

    it("日の出・日の入りの方角は暦と 0.1° 以内（暦は 0.1° 刻み）", () => {
        for (const c of cases) expect(Math.abs(c.az - c.naojAz), c.label).toBeLessThanOrEqual(0.1);
    });
});

describe("薄明（ゴールデンアワー・ブルーアワーの端）を高精度の天体暦と突き合わせる", () => {
    it("世界7地点・42件が 15 秒以内", () => {
        for (const [name, ymd, lat, lng, want] of ASTROPY) {
            const s = sunTimes(ymd, { lat, lng })!;
            const ours = [s.morningBlue.start, s.morningBlue.end, s.morningGolden.end, s.eveningGolden.start, s.eveningGolden.end, s.eveningBlue.end];
            ours.forEach((d, i) => {
                expect(Math.abs(d!.getTime() - Date.parse(want[i])) / 1000, `${name} ${ymd} #${i}`).toBeLessThanOrEqual(15);
            });
        }
    });

    it("つながる帯は同じ瞬間で切り替わる（−4° でゴールデンアワーとブルーアワーが接する）", () => {
        const s = sunTimes("2026-10-10", { lat: 38.58, lng: 140.53 })!;   // 銀山温泉
        expect(s.eveningBlue.start!.getTime()).toBe(s.eveningGolden.end!.getTime());
        expect(s.morningBlue.end!.getTime()).toBe(s.morningGolden.start!.getTime());
    });

    it("南中では太陽がいちばん高く、その高さは南中の時刻の前後より高い", () => {
        const noon = solarNoon("2026-06-21", TOKYO.lng)!;
        const at = (dm: number) => sunAltitudeAt("2026-06-21", TOKYO, new Date(noon.getTime() + dm * 60_000))!;
        expect(at(0)).toBeGreaterThan(at(-2));
        expect(at(0)).toBeGreaterThan(at(2));
        expect(at(0)).toBeCloseTo(90 - (TOKYO.lat - 23.43), 1);
    });
});

describe("表示は分へ四捨五入", () => {
    it("29 秒は切り捨て・30 秒は繰り上げ", () => {
        expect(clockIn("UTC", new Date("2026-01-01T05:33:29Z"))).toBe("05:33");
        expect(clockIn("UTC", new Date("2026-01-01T05:33:30Z"))).toBe("05:34");
        expect(clockIn("UTC", new Date("2026-01-01T23:59:45Z"))).toBe("00:00");
    });

    it("日付も同じ丸めた瞬間から出す（23:59:45 は翌日の 00:00）", () => {
        const t = roundToMinute(new Date("2026-01-01T23:59:45Z"));
        expect([todayIn("UTC", t), clockIn("UTC", t)]).toEqual(["2026-01-02", "00:00"]);
    });
});

describe("sunTimes", () => {
    it("東京 2024-09-27: 日の出 05:33・日の入り 17:31（国立天文台の暦と一致。以前の式は 17:32 と言っていた）", () => {
        const s = sunTimes("2024-09-27", { lat: 35.6581, lng: 139.7414 })!;
        expect(t("Asia/Tokyo", s.sunrise)).toBe("05:33");
        expect(t("Asia/Tokyo", s.sunset)).toBe("17:31");
    });

    it("夕方: ゴールデンアワー（+6°→−4°）→ ブルーアワー（−4°→−6°）の順につながる", () => {
        const s = sunTimes("2026-10-10", { lat: 38.58, lng: 140.53 })!;   // 銀山温泉
        expect(t("Asia/Tokyo", s.eveningGolden.start)).toBe("16:32");
        expect(t("Asia/Tokyo", s.sunset)).toBe("17:08");
        expect(t("Asia/Tokyo", s.eveningGolden.end)).toBe("17:24");
        expect(s.eveningBlue.start!.getTime()).toBe(s.eveningGolden.end!.getTime());
        expect(t("Asia/Tokyo", s.eveningBlue.end)).toBe("17:34");
        expect(t("Asia/Tokyo", s.morningBlue.start)).toBe("05:15");
        expect(t("Asia/Tokyo", s.sunrise)).toBe("05:42");
    });

    it("西の経度でも、その暦日の時刻になる（パリの夏至）", () => {
        const s = sunTimes("2024-06-21", { lat: 48.8566, lng: 2.3522 })!;
        expect(t("Europe/Paris", s.sunrise)).toBe("05:47");
        expect(t("Europe/Paris", s.sunset)).toBe("21:58");
    });

    it("白夜で太陽がその高度を通らない日は null（作り話の時刻を出さない）", () => {
        const s = sunTimes("2024-06-21", { lat: 69.65, lng: 18.96 })!;    // トロムソ
        expect(s.sunrise).toBeNull();
        expect(s.sunset).toBeNull();
    });

    it("不正な日付・緯度は null", () => {
        expect(sunTimes("2024/09/27", TOKYO)).toBeNull();
        expect(sunTimes("2024-09-27", { lat: 95, lng: 0 })).toBeNull();
    });
});

describe("時刻帯", () => {
    it("台帳の国を時刻帯に。国が無い行は日本・知らない国は null", () => {
        expect(timeZoneForCountry(undefined)).toBe("Asia/Tokyo");
        expect(timeZoneForCountry("フランス")).toBe("Europe/Paris");
        expect(timeZoneForCountry("アメリカ")).toBeNull();
    });

    it("その時刻帯での今日", () => {
        const now = new Date("2026-09-30T20:00:00Z");   // 東京は 10/1 5:00
        expect(todayIn("Asia/Tokyo", now)).toBe("2026-10-01");
        expect(todayIn("Europe/Paris", now)).toBe("2026-09-30");
    });
});

describe("白夜・極夜の境目（2026-12-20 のレビュー: 判定の物差しを揃える）", () => {
    const days = Array.from({ length: 365 }, (_, i) => new Date(Date.UTC(2026, 0, 1 + i)).toISOString().slice(0, 10));
    const lats = [60, 62, 64, 65, 66, 66.54, 67, 68, 69, 70, 72, 75, 78, 80].flatMap((l) => [l, -l]);
    const lngs = [25.85, -150];
    /** [その高さ, 朝の端, 夕の端] */
    const pairs = (s: NonNullable<ReturnType<typeof sunTimes>>): [number, Date | null, Date | null][] => [
        [SUNRISE_ALTITUDE, s.sunrise, s.sunset],
        [6, s.morningGolden.end, s.eveningGolden.start],
        [-4, s.morningBlue.end, s.eveningGolden.end],
        [-6, s.morningBlue.start, s.eveningBlue.end],
    ];

    it("朝と夕は「両方ある」か「両方無い」（片方だけの日を作らない）・時刻がある日は方角もある", () => {
        const bad: string[] = [];
        for (const lat of lats) for (const lng of lngs) for (const ymd of days) {
            const s = sunTimes(ymd, { lat, lng })!;
            for (const [h, a, b] of pairs(s)) if ((a === null) !== (b === null)) bad.push(`${lat},${lng} ${ymd} ${h}°`);
            // 時刻がある日は方角もある（境目で方角だけ抜けない）
            if ((s.sunrise === null) !== (s.sunriseAzimuth === null)) bad.push(`${lat},${lng} ${ymd} 日の出の方角`);
            if ((s.sunset === null) !== (s.sunsetAzimuth === null)) bad.push(`${lat},${lng} ${ymd} 日の入りの方角`);
        }
        expect(bad.slice(0, 10)).toEqual([]);
    });

    it("時刻があるかどうかは、sunAltitudeRange とその高さで言い分けた答えと同じ", () => {
        const bad: string[] = [];
        for (const lat of lats) for (const lng of lngs) for (const ymd of days) {
            const s = sunTimes(ymd, { lat, lng })!;
            const r = sunAltitudeRange(ymd, { lat, lng })!;
            for (const [h, a] of pairs(s)) {
                const crosses = r.min <= h && r.max > h;
                if (crosses !== (a !== null)) bad.push(`${lat},${lng} ${ymd} ${h}° range=${r.min.toFixed(3)}..${r.max.toFixed(3)} time=${a?.toISOString()}`);
            }
        }
        expect(bad.slice(0, 10)).toEqual([]);
    });
});
