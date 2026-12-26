// lib/data/spotPeakMonths.ts
//
// **観光スポットがどの季節に向くかを、見頃の月から機械で決める**（2026-12-25 owner「分類は見頃月データから機械的に導出し、
// 手作業タグと矛盾したら見頃月を優先」）。
//
// 以前は、季節の案内（`seasonalGuide`）にその季節の項目が在るだけで、その季節の観光スポットに数えていた。
// そのため冬の案内が「街での開催はありません」の阿波おどり（8月）が、冬の一覧に並んだ。
//
// 台帳に「見頃の月」という欄は無い。月は次の文から読む（人の判断や AI の当て推量は足さない）:
//   - 公式サイトから取った見頃（`spot-visit-facts.json` の `bestSeasons`。「例年3月下旬〜4月上旬」）
//   - 季節の案内の文（「11月の祭りの3日間が本番です」）と、祭りは要約の文（「毎年8月3日から6日に」）

import type { Spot, SpotSeason } from "./spots";

const SEASON_MONTHS: Record<SpotSeason, readonly number[]> = {
    spring: [3, 4, 5], summer: [6, 7, 8], autumn: [9, 10, 11], winter: [12, 1, 2],
};
const SEASONS = Object.keys(SEASON_MONTHS) as SpotSeason[];
const OPPOSITE: Record<SpotSeason, SpotSeason> = { spring: "autumn", summer: "winter", autumn: "spring", winter: "summer" };

/** 月から季節。**南半球は逆に読む**（台帳の南半球の行は、現地の季節で書いてある: グレートバリアリーフの春は10月） */
export function seasonOfPeakMonth(month: number, southern: boolean): SpotSeason {
    const north = SEASONS.find((s) => SEASON_MONTHS[s].includes(month))!;
    return southern ? OPPOSITE[north] : north;
}

const MONTH = "(1[0-2]|[1-9])";
const PART = "(?:上旬|中旬|下旬|初旬|初め|初頭|半ば|中ごろ|中頃|末|\\d{1,2}日)?(?:ごろ|頃)?";
const RANGE_RE = new RegExp(`(?<!\\d)${MONTH}月?の?${PART}(?:から|[〜～\\-ー–]|に(?:始ま|はじま)(?:り|って)、?)(?:翌年?の?)?${MONTH}月`, "g");
const MONTH_RE = new RegExp(`(?<!\\d)${MONTH}月`, "g");
/** 終わりだけを言う月（「9月ごろまで」）。始まりが分からないので、見頃の月として読まない */
const UNTIL_RE = new RegExp(`(?<!\\d)${MONTH}月の?${PART}まで`, "g");
/** 旧暦の月日は、いまの月に直せないので読まない（「旧暦8月8日」「旧暦の5月」） */
const OLD_CALENDAR = /旧暦の?\d{1,2}月(?:\d{1,2}日)?(?:から\d{1,2}日)?/g;

/** 文に出てくる月（1〜12）。「10月下旬～11月上旬」「12月から3月」は間の月も入れる */
export function monthsIn(text: string): Set<number> {
    const t = text.replace(/[０-９]/g, (c) => String(c.charCodeAt(0) - 0xff10)).replace(OLD_CALENDAR, "").replace(/年末(?=から|年始)/g, "12月");
    const out = new Set<number>();
    for (const m of t.matchAll(RANGE_RE)) {
        for (let k = Number(m[1]); ; k = (k % 12) + 1) { out.add(k); if (k === Number(m[2])) break; }
    }
    for (const m of t.replace(RANGE_RE, "").replace(UNTIL_RE, "").matchAll(MONTH_RE)) out.add(Number(m[1]));
    if (/クリスマス|待降節/.test(t)) out.add(12);
    return out;
}

/** 行けない、やっていないと言う文 */
const CLOSED = /通行止|閉鎖|運休|休館|休業|休園|閉園|入れません|入洞禁止|開催はありません|禁止されて/;
/** それでも、その季節に見るもの、することが書いてある文（「冬は樹氷が見られ、道路は閉鎖されます」は残す） */
const STILL_WORTH = /見られ|見える|見ること|見渡|見頃|眺め|景色|楽し|咲|撮れ|撮り|写せ|写し|狙|スキー|スノー|澄|樹氷|紅葉|花|まつり|祭|解け|あたらない|延長|向き|おすすめ|安心|遠望|営業時間|営業期間|できる時期|中心にな|雪の季節/;

type Guide = NonNullable<Spot["seasonalGuide"]>[number];
/** 公式サイトから取った見頃の1行（`visitFactsFor(slug).bestSeasons`） */
export type OfficialBest = { subject: string; text: string };
type SpotForSeason = Pick<Spot, "category" | "summary" | "coords" | "seasonalGuide">;

/** 文がその季節を自分で名乗っていれば、ほかの月が書いてあっても食い違いとしない（「8月中旬ごろから冬にかけて」） */
const SEASON_WORD: Record<SpotSeason, RegExp> = { spring: /春/, summer: /夏/, autumn: /秋/, winter: /冬/ };

/** その季節の案内が、見頃の月や書いてある事実と食い違っているか */
function contradicts(g: Guide, southern: boolean): boolean {
    const text = g.text ?? "";
    if (CLOSED.test(text) && !STILL_WORTH.test(text)) return true;
    if (SEASON_WORD[g.season].test(text)) return false;
    const months = monthsIn(text);
    return months.size > 0 && ![...months].some((m) => seasonOfPeakMonth(m, southern) === g.season);
}

/**
 * その観光スポットが向く季節。
 *
 *   - **祭り**は、開かれる月の季節だけ（ほかの季節の案内があっても入れない）。月が読めない祭りは下と同じ
 *   - ほかは、季節の案内がある季節のうち、書いてある月や事実と食い違わないもの
 *   - 公式の見頃に月があれば、案内が無くてもその季節を足す（北半球だけ。南半球の公式の頁は「避ける月」も並べて書くことがある）
 */
export function peakSeasonsOf(s: SpotForSeason, officialBest: readonly OfficialBest[] = []): Set<SpotSeason> {
    const southern = Boolean(s.coords && s.coords.lat < 0);
    const guides = (s.seasonalGuide ?? []).filter((g): g is Guide => Boolean(g?.season));
    const seasonsOf = (texts: readonly string[]) =>
        new Set(texts.flatMap((t) => [...monthsIn(t)]).map((m) => seasonOfPeakMonth(m, southern)));

    if (s.category === "祭り") {
        const held = seasonsOf([s.summary ?? "", ...guides.map((g) => g.text ?? "")]);
        if (held.size > 0) return held;
    }
    const out = new Set(guides.filter((g) => !contradicts(g, southern)).map((g) => g.season));
    if (!southern) {
        for (const b of officialBest) {
            // 桜は春、紅葉は秋。紅葉の「12月上旬まで」を冬の見頃に数えない
            const own = /紅葉|黄葉/.test(b.subject) ? "autumn" : /桜|サクラ/.test(b.subject) ? "spring" : null;
            for (const x of seasonsOf([b.text])) if (!own || x === own) out.add(x);
        }
    }
    return out;
}
