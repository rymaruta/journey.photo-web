import { describe, it, expect } from "vitest";
import { SPOTS, type Spot } from "@/lib/data/spots";
import { visibleSpots } from "@/lib/utils/spotGuide";
import { lightCalendar } from "@/lib/utils/lightCalendar";
import {
    COMMON_MIN_PAGES, commonGuideSentences, guideSentences, localizedGuides, replaceCommon, replaceableSentence,
    jaClock, seasonFact, seasonMonth, spotPageGuides, timeFact,
} from "@/lib/data/spotGuideFacts";
import { solarNoon, sunTimes } from "@/lib/utils/sunTimes";

/**
 * 撮影ガイドの決まり文句を、その場所で計算した事実に替える（2026-11-29 判断・集客の計画の案6）。
 * 🔴 計算だけで、ビルドの日に依らないこと。決まり文句が頁に残らないこと
 */
const TOKYO = { lat: 35.8, lng: 139.47 };
const spot = (slug: string, over: Partial<Spot> = {}): Spot => ({
    spotId: `sp_${slug}`, slug, name: slug, status: "published", coords: TOKYO, region: { country: "日本" }, ...over,
} as Spot);
const COMMON = "春はやわらかい光で、全体を穏やかな明るさで写せます。";
const COMMON2 = "日差しの強い日は明暗の差に気をつけます。";

/** "05:11" → "5時11分"（光の表の値を、文の言い方に） */
const ja = (hhmm: string) => {
    const [h, m] = hhmm.split(":").map(Number);
    return m === 0 ? `${h}時` : `${h}時${m}分`;
};

describe("決まり文句を数える", () => {
    it("文は「。」の後ろで切る", () => {
        expect(guideSentences("朝です。昼です。夜")).toEqual(["朝です。", "昼です。", "夜"]);
    });

    it(`${COMMON_MIN_PAGES}頁以上に同じ文があれば決まり文句。4頁なら違う`, () => {
        const many = Array.from({ length: COMMON_MIN_PAGES }, (_, i) => spot(`a${i}`, { seasonalGuide: [{ season: "spring", text: COMMON }] }));
        expect(commonGuideSentences(many).has(COMMON)).toBe(true);
        expect(commonGuideSentences(many.slice(1)).has(COMMON)).toBe(false);
    });

    it("同じ頁の中で2回出ても1頁と数える", () => {
        const one = spot("one", { seasonalGuide: [{ season: "spring", text: COMMON }, { season: "summer", text: COMMON }] });
        expect(commonGuideSentences([one, one, one, one].map((s, i) => ({ ...s, slug: `x${i}` }))).has(COMMON)).toBe(false);
    });

    it("光や時間の話でない文と、確かめを促す文は替えない", () => {
        expect(replaceableSentence(COMMON)).toBe(true);
        expect(replaceableSentence("日程は公式サイトで確認してください。")).toBe(false);
        expect(replaceableSentence("人も少ない時間です。")).toBe(false);
        expect(replaceableSentence("早春には野焼きが行われ、草地を守る営みを写せます。")).toBe(false);
    });
});

describe("計算した事実の文", () => {
    const table = lightCalendar(TOKYO, "日本")!;
    const row = (m: number) => table.rows.find((r) => r.month === m)!;
    const text = (c: { text?: string } | object) => ("text" in c ? (c as { text: string }).text : "");

    it("季節は真ん中の月の15日の昼の長さと、太陽がいちばん高くなる時刻と高さ", () => {
        expect(seasonFact("spring", TOKYO, "Asia/Tokyo")).toMatch(/^4月中ごろは昼の長さが13時間\d+分で、太陽は11時\d+分に、いちばん高い6\d°まで上がります。$/);
    });

    describe("表と「光の時刻」の欄の時刻は、夕方のゴールデンアワーの始まりのほかはくり返さない（2026-11-29 判断）", () => {
        const months = [1, 4, 6, 7, 10, 12];
        const shown = (f: string, c: string) => new RegExp(`(^|[^\\d])${c}(?![\\d分])`).test(f);
        const golden = (m: number) => text(row(m).eveningGolden).split("–").map(ja);

        it("夕方の文には、6月と12月の始まりの時刻がある（表と同じ）", () => {
            const f = timeFact("goldenHour", TOKYO, "Asia/Tokyo")!;
            expect(f).toContain(`6月中ごろが${golden(6)[0]}からの約`);
            expect(f).toContain(`12月中ごろが${golden(12)[0]}からの約`);
        });

        it("夕方の文のほかの時刻と、ほかの文には、表の時刻が出ない", () => {
            const tableClocks = months.flatMap((m) => [text(row(m).sunrise), text(row(m).sunset), ...text(row(m).eveningGolden).split("–")])
                .filter(Boolean).map(ja);
            expect(tableClocks.length).toBeGreaterThan(20);
            const others = [
                ...(["spring", "summer", "autumn", "winter"] as const).map((s) => seasonFact(s, TOKYO, "Asia/Tokyo")),
                ...["dawn", "morning", "day", "dusk"].map((t) => timeFact(t, TOKYO, "Asia/Tokyo")),
            ];
            expect(others.every((f) => f !== null)).toBe(true);
            for (const f of others) for (const c of tableClocks) expect(shown(f!, c), `${f} に ${c}`).toBe(false);
            // 夕方の文も、始まりのほか（終わり、日の出、日の入り）は言わない
            const starts = new Set([golden(6)[0], golden(12)[0]]);
            const g = timeFact("goldenHour", TOKYO, "Asia/Tokyo")!;
            for (const c of tableClocks.filter((c) => !starts.has(c))) expect(shown(g, c), `${g} に ${c}`).toBe(false);
        });
    });

    it("南半球は半年ずらす（その土地の季節）", () => {
        expect(seasonMonth("summer", 35)).toBe(7);
        expect(seasonMonth("summer", -33)).toBe(1);
        expect(seasonMonth("winter", -33)).toBe(7);
    });

    it("白夜と極夜は時刻を作らず、そう言う", () => {
        const tromso = { lat: 69.65, lng: 18.96 };
        expect(seasonFact("summer", tromso, "Europe/Oslo")).toBe("7月中ごろは白夜で、一日中太陽が沈みません。");
        // 夕方のゴールデンアワーが終わらない日がある所は、元の文のまま（null）
        expect(timeFact("goldenHour", tromso, "Europe/Oslo")).toBeNull();
    });

    it("時間帯は、表に無い事実（長さ、方角、高さ、表に無い時刻）を言う", () => {
        expect(timeFact("dawn", TOKYO, "Asia/Tokyo")).toMatch(/^日の出前のブルーアワーは、6月中ごろが3時\d+分からの約\d+分、12月中ごろが6時\d+分からの約\d+分です。$/);
        expect(timeFact("morning", TOKYO, "Asia/Tokyo")).toMatch(/^日の出の方角と、朝のゴールデンアワーが終わる時刻は、6月中ごろが東北東（6\d°）と\d+時\d*分?、12月中ごろが東南東（11\d°）と\d+時\d*分?です。$/);
        expect(timeFact("day", TOKYO, "Asia/Tokyo")).toMatch(/^太陽がいちばん高くなるのは、6月中ごろが11時\d+分で7\d°、12月中ごろが11時\d+分で3\d°です。$/);
        expect(timeFact("goldenHour", TOKYO, "Asia/Tokyo")).toMatch(/^夕方のゴールデンアワーと、日が沈む方角は、6月中ごろが18時\d+分からの約\d+分と西北西（30\d°）、12月中ごろが15時\d+分からの約\d+分と西南西（24\d°）です。$/);
        expect(timeFact("dusk", TOKYO, "Asia/Tokyo")).toMatch(/^日の入りのあとのブルーアワーは、6月中ごろが19時\d+分までの約\d+分、12月中ごろが16時\d+分までの約\d+分です。$/);
        expect(timeFact("night", TOKYO, "Asia/Tokyo")).toMatch(/^天の川の中心が、暗い空で見える高さに来るのは\d+〜\d+月の夜です。$/);
        expect(timeFact("unknown", TOKYO, "Asia/Tokyo")).toBeNull();
    });

    it("23:59:30 以降は「翌日の0時」（時刻と日付を同じ丸めた瞬間から出す）", () => {
        const noon = new Date("2026-01-01T12:00:00Z");
        expect(jaClock("UTC", new Date("2026-01-01T23:59:45Z"), noon)).toBe("翌日の0時");
        expect(jaClock("UTC", new Date("2026-01-01T23:59:15Z"), noon)).toBe("23時59分");
    });

    describe("「翌日の」は、その日の南中と暦日を比べて付ける（本物の頁: ケナイ・フィヨルド国立公園）", () => {
        const kenai = SPOTS.find((s) => s.slug === "kenai-fjords-national-park")!;
        const zone = "America/Anchorage";
        const june = sunTimes("2026-06-15", kenai.coords!)!;
        const noon = solarNoon("2026-06-15", kenai.coords!.lng);

        it("夕方のゴールデンアワーは「22時6分から翌日の0時19分」", () => {
            expect(`${jaClock(zone, june.eveningGolden.start, noon)}から${jaClock(zone, june.eveningGolden.end, noon)}`).toBe("22時6分から翌日の0時19分");
        });

        it("始まりがもう日付を越えた区切り（夕方のブルーアワーは0時19分から）でも、終わりに「翌日の」を付ける", () => {
            expect(jaClock(zone, june.eveningBlue.start, noon)).toBe("翌日の0時19分");
            expect(timeFact("dusk", kenai.coords!, zone)).toContain("6月中ごろが翌日の1時16分までの約57分");
        });

        it("同じ日の時刻には付けない", () => {
            expect(jaClock(zone, june.sunrise, noon)).not.toContain("翌日");
            expect(timeFact("dawn", kenai.coords!, zone)).not.toContain("翌日");
        });
    });

    it("文に「・」の区切りと「撮りどき」を使わない", () => {
        const all = [
            ...(["spring", "summer", "autumn", "winter"] as const).map((s) => seasonFact(s, TOKYO, "Asia/Tokyo")),
            ...["dawn", "morning", "day", "goldenHour", "dusk", "night"].map((t) => timeFact(t, TOKYO, "Asia/Tokyo")),
        ].join("");
        expect(all).not.toMatch(/[・·]/);
        expect(all).not.toContain("撮りどき");
    });

    it("ビルドの日に依らない（同じ入力なら同じ文）", () => {
        const a = seasonFact("winter", TOKYO, "Asia/Tokyo");
        const realNow = Date.now;
        Date.now = () => realNow() + 200 * 86_400_000;
        try {
            expect(seasonFact("winter", TOKYO, "Asia/Tokyo")).toBe(a);
        } finally {
            Date.now = realNow;
        }
    });
});

describe("項目の文を替える", () => {
    it("最初の決まり文句を事実に替え、2つ目は落とし、その場所だけの文は残す", () => {
        const common = new Set([COMMON, COMMON2]);
        expect(replaceCommon(`${COMMON}桜並木が続きます。${COMMON2}`, common, "事実。")).toBe("事実。桜並木が続きます。");
    });

    it("事実が作れなければ元の文のまま", () => {
        expect(replaceCommon(COMMON, new Set([COMMON]), null)).toBe(COMMON);
    });

    it("項目の数と並びは変えない。座標の無い行は元のまま", () => {
        const common = new Set([COMMON]);
        const s = spot("s", { seasonalGuide: [{ season: "spring", text: COMMON }, { season: "summer", text: "花火が上がります。" }] });
        const out = localizedGuides(s, common);
        expect(out.seasonalGuide!.map((g) => g.season)).toEqual(["spring", "summer"]);
        expect(out.seasonalGuide![0].text).toBe(seasonFact("spring", TOKYO, "Asia/Tokyo"));
        expect(out.seasonalGuide![1].text).toBe("花火が上がります。");
        const noCoords = spot("n", { coords: undefined, seasonalGuide: s.seasonalGuide });
        expect(localizedGuides(noCoords, common).seasonalGuide).toBe(noCoords.seasonalGuide);
    });

    it("同じ季節の項目が2つあっても、事実は1回だけ入れる", () => {
        const s = spot("d", { seasonalGuide: [{ season: "spring", text: COMMON }, { season: "spring", text: `${COMMON}花が咲きます。` }] });
        const out = localizedGuides(s, new Set([COMMON]));
        expect(out.seasonalGuide!.map((g) => g.text)).toEqual([seasonFact("spring", TOKYO, "Asia/Tokyo"), "花が咲きます。"]);
    });

    it("無い鍵は返さない（RSC に \"$undefined\" を残さない）", () => {
        expect(Object.keys(localizedGuides(spot("k"), new Set()))).toEqual([]);
    });
});

describe("本物の台帳", () => {
    const spots = visibleSpots(SPOTS);
    const common = commonGuideSentences(spots);

    it("替えてよい決まり文句は、頁に1つも残らない（時刻の計算できる頁）", () => {
        const left: string[] = [];
        for (const s of spots) {
            const g = spotPageGuides(s);
            for (const x of [...(g.seasonalGuide ?? []), ...(g.timeOfDayGuide ?? [])]) {
                for (const p of guideSentences(x.text)) if (common.has(p.trim())) left.push(`${s.slug}: ${p}`);
            }
        }
        expect(left).toEqual([]);
    }, 60_000);
});

describe("頁への配線（SpotGuidePage を実際に呼ぶ）", () => {
    type El = { type?: unknown; props?: Record<string, unknown> & { children?: unknown } };

    it("画面には替えた文を渡す。台帳は書き換えない（題と説明は元の台帳から作る・12/21 まで変えない）", async () => {
        const { default: SpotGuidePage } = await import("../../../app/components/SpotGuidePage");
        const el = (await SpotGuidePage({ slug: "tokorozawa-aviation-museum" })) as El;
        const client = (el.props?.children as El[]).filter(Boolean).find((c) => c.type !== "script")!;
        const given = client.props!.spot as Spot;
        const raw = SPOTS.find((s) => s.slug === "tokorozawa-aviation-museum")!;
        expect(raw.seasonalGuide![0].text).toBe(COMMON);
        expect(given.seasonalGuide![0].text).toBe(seasonFact("spring", raw.coords!, "Asia/Tokyo"));
        // 台帳そのものは書き換えない（題と説明、アプリに配る本文は元の文を読む）
        expect(raw.seasonalGuide![0].text).toBe(COMMON);
    }, 60_000);
});
