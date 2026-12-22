import { describe, it, expect } from "vitest";
import { existsSync } from "node:fs";
import { join } from "node:path";
import {
    BADGE_KEYS, BADGE_MAX_TIER, BADGE_NAMES, PRO_SEASON_ART, badgeImage, badgeLabel, badgeDescription, sanitizeBadgeMap, ownedBadges,
    proMarkImage, isBadgeKey, nameBadgeBox, parseProSeasonKey,
} from "../badges";
import {
    BADGE_KEYS as SERVER_KEYS, MAX_TIER as SERVER_MAX, BADGE_NAME_JA, badgeDisplayNameJa, parseProSeasonKey as serverParse,
} from "../../../api-user/src/badgeKeys";
import { SUPPORTER_YEAR_THRESHOLDS } from "../../../api-user/src/proBadges";
import { BADGE_THRESHOLDS } from "../../../api-user/src/badges";
import { sanitizeProfile } from "../../utils/profileShape";

const AT = "2026-10-01T00:00:00.000Z";
const PUBLIC = join(__dirname, "..", "..", "..", "public");

describe("メダルの表（画面）", () => {
    it("鍵・段の上限・日本語の名前がサーバーと同じ", () => {
        expect([...BADGE_KEYS]).toEqual([...SERVER_KEYS]);
        expect(BADGE_MAX_TIER).toEqual(SERVER_MAX);
        for (const k of BADGE_KEYS) expect(BADGE_NAMES[k].ja, k).toBe(BADGE_NAME_JA[k]);
    });

    it("日本語の名前はデザインの板の表記どおり", () => {
        expect(Object.fromEntries(BADGE_KEYS.map((k) => [k, BADGE_NAMES[k].ja]))).toEqual({
            first: "最初の一枚", photos: "投稿した写真", spots: "撮った観光スポット", books: "旅の一冊", wish: "行けた場所",
            morning: "朝の光", evening: "夕方の光", night: "夜の光", seasons: "四季", months: "十二か月", place: "同じ場所の四季",
            prefectures: "都道府県", countries: "国と地域", ends: "本土の四つの端",
            mountain: "山", coast: "海辺", water: "滝と湖", island: "島", castle: "城", shrine: "寺と神社",
            earlyUser: "初期ユーザー",
            // 板 71「Pro 限定の章」の「すでにあるもの」の表記
            supporter: "サポーター", supporterYear: "続けた年",
        });
    });

    it("説明の数がサーバーの段の線と同じ", () => {
        for (const [key, lines] of Object.entries(BADGE_THRESHOLDS)) {
            // 四季は段ごとに言い方が違う（2つの季節・3つの季節・そろった年が1年・3年）
            if (key === "first" || key === "seasons") continue;
            lines.forEach((n, i) => {
                expect(badgeDescription(key as never, i + 1, "ja"), `${key} ${i + 1}`).toContain(String(n));
            });
        }
    });

    it("全部の鍵・段の絵が public/badges にある（大・小）", () => {
        const missing: string[] = [];
        for (const key of BADGE_KEYS) {
            for (let tier = 1; tier <= BADGE_MAX_TIER[key]; tier++) {
                for (const small of [true, false]) {
                    const p = badgeImage(key, tier, small);
                    if (!p || !existsSync(join(PUBLIC, p))) missing.push(p ?? `${key}-${tier}`);
                }
            }
        }
        for (const style of ["iris", "plate"] as const) {
            for (const size of [12, 20]) {
                const p = proMarkImage(style, size);
                if (!existsSync(join(PUBLIC, p))) missing.push(p);
            }
        }
        expect(missing).toEqual([]);
    });

    it("段つきの名前（1段だけのメダルは段を書かない）", () => {
        expect([1, 2, 3, 4].map((t) => badgeLabel("prefectures", t, "ja")))
            .toEqual(["都道府県（銅）", "都道府県（銀）", "都道府県（金）", "都道府県（虹）"]);
        expect(badgeLabel("castle", 4, "en")).toBe("Castles (Rainbow)");
        expect([1, 2, 3, 4].map((t) => badgeDescription("seasons", t, "ja"))).toEqual([
            "1年のうち2つの季節に撮った", "1年のうち3つの季節に撮った", "春夏秋冬を撮った年が1年", "春夏秋冬を撮った年が3年"]);
        // 画面の字に中黒を使わない（2026-12-22 owner）
        for (const k of BADGE_KEYS) for (const t of [1, 2, 3, 4]) expect(badgeLabel(k, t, "ja") + badgeDescription(k, t, "ja")).not.toContain("・");
        expect(badgeLabel("prefectures", 1, "en")).toBe("Prefectures (Bronze)");
        expect(badgeLabel("first", 1, "ja")).toBe("最初の一枚");
        expect(badgeLabel("earlyUser", 1, "en")).toBe("Early member");
    });

    it("応答の badges は描いてよい形だけ残し、表の順に並べる", () => {
        const map = sanitizeBadgeMap({
            wish: { tier: 1, at: AT }, first: { tier: 1, at: AT }, bogus: { tier: 1, at: AT },
            morning: { tier: 9, at: AT }, night: { tier: 1 },
        });
        expect(map).toEqual({ wish: { tier: 1, at: AT }, first: { tier: 1, at: AT } });
        expect(ownedBadges(map).map((b) => b.key)).toEqual(["first", "wish"]);
        expect(sanitizeBadgeMap("x")).toBeUndefined();
    });
});

describe("sanitizeProfile: メダルと Pro", () => {
    type P = { badges?: unknown; displayBadge?: unknown; pro?: unknown; proMarkStyle?: unknown; passFace?: unknown };

    it("持っているメダルの displayBadge だけ残す", () => {
        const p = sanitizeProfile<P>({ userId: "u1", badges: { first: { tier: 1, at: AT } }, displayBadge: "first" }, "t")!;
        expect(p.displayBadge).toBe("first");
        const q = sanitizeProfile<P>({ userId: "u1", badges: { first: { tier: 1, at: AT } }, displayBadge: "wish" }, "t")!;
        expect(q.displayBadge).toBeUndefined();
    });

    it("壊れた形は落とす（pro は true のときだけ・proMarkStyle は既定 iris）", () => {
        const p = sanitizeProfile<P>({ userId: "u1", badges: [1, 2], displayBadge: 3, pro: "true", proMarkStyle: "gold" }, "t")!;
        expect(p.badges).toBeUndefined();
        expect(p.displayBadge).toBeUndefined();
        expect(p.pro).toBe(false);
        expect(p.proMarkStyle).toBe("iris");
        const q = sanitizeProfile<P>({ userId: "u1", pro: true, proMarkStyle: "plate" }, "t")!;
        expect(q.pro).toBe(true);
        expect(q.proMarkStyle).toBe("plate");
    });

    it("passFace は true のときだけ（pro とは別の項目）", () => {
        expect(sanitizeProfile<P>({ userId: "u1", pro: false, passFace: true }, "t")!.passFace).toBe(true);
        expect(sanitizeProfile<P>({ userId: "u1", passFace: "true" }, "t")!.passFace).toBe(false);
        expect(sanitizeProfile<P>({ userId: "u1" }, "t")!.passFace).toBe(false);
    });
});

describe("Pro のメダル（第2段階）", () => {
    it("季節の章の鍵の読み方がサーバーと同じ", () => {
        for (const k of ["proAutumn2026", "proWinter2026", "proSpring2027", "proAutumn", "proAutumn2025", "profall2026", "proSummer20271", 3]) {
            expect(parseProSeasonKey(k), String(k)).toEqual(serverParse(k));
        }
        expect(isBadgeKey("proWinter2026")).toBe(true);
        expect(isBadgeKey("supporterYear")).toBe(true);
    });

    it("絵のある季節の章は全部 public/badges にある（大・小）。絵の無い年は null", () => {
        const missing: string[] = [];
        for (const [season, years] of Object.entries(PRO_SEASON_ART)) {
            for (const year of years) {
                for (const small of [true, false]) {
                    const p = badgeImage(`pro${season}${year}` as never, 1, small);
                    if (!p || !existsSync(join(PUBLIC, p))) missing.push(`${season}${year}`);
                }
            }
        }
        expect(missing).toEqual([]);
        expect(badgeImage("proAutumn2026", 1, true)).toBe("/badges/medal-pro-autumn-2026-s.webp");
        expect(badgeImage("proAutumn2027", 1, true)).toBeNull();
        expect(badgeImage("supporterYear", 2, false)).toBe("/badges/medal-year-2.webp");
        expect(badgeImage("supporter", 1, true)).toBe("/badges/medal-supporter-s.webp");
    });

    it("名前と説明（日本語の名前はサーバーの通知と同じ）", () => {
        expect(badgeLabel("proAutumn2026", 1, "ja")).toBe(badgeDisplayNameJa("proAutumn2026", 1));
        expect(badgeLabel("supporterYear", 2, "ja")).toBe(badgeDisplayNameJa("supporterYear", 2));
        expect(badgeLabel("supporter", 1, "ja")).toBe(badgeDisplayNameJa("supporter", 1));
        expect(badgeLabel("proWinter2026", 1, "en")).toBe("Winter 2026");
        expect(badgeLabel("supporterYear", 1, "en")).toBe("Years of support (Year 1)");
        expect(badgeDescription("proWinter2026", 1, "ja")).toBe("2026年の冬（12〜2月）を Pro で過ごした");
        SUPPORTER_YEAR_THRESHOLDS.forEach((n, i) => expect(badgeDescription("supporterYear", i + 1, "ja")).toContain(String(n)));
    });

    it("名前の横の大きさ: 季節の章は 24.2px・−0.9px、サポーター章は無料のメダルと同じ", () => {
        expect(nameBadgeBox("proAutumn2026")).toEqual({ size: 24.2, margin: -0.9 });
        expect(nameBadgeBox("supporter")).toEqual({ size: 22.4, margin: 0 });
    });

    it("応答の季節の章を残し、表の順（決まった鍵 → 季節の章を古い順）に並べる", () => {
        const map = sanitizeBadgeMap({
            proSpring2027: { tier: 1, at: AT, year: 2027 },
            proAutumn2026: { tier: 1, at: AT },
            proAutumn2025: { tier: 1, at: AT },
            supporter: { tier: 1, at: AT },
            first: { tier: 1, at: AT },
        });
        expect(map).toEqual({
            first: { tier: 1, at: AT }, supporter: { tier: 1, at: AT },
            proAutumn2026: { tier: 1, at: AT, year: 2026 }, proSpring2027: { tier: 1, at: AT, year: 2027 },
        });
        expect(ownedBadges(map).map((b) => b.key)).toEqual(["first", "supporter", "proAutumn2026", "proSpring2027"]);
    });
});

describe("名前は「〜のメダル」「メダル: 〜」に続けても二重にならない", () => {
    // 2026-12-21: 季節の名前を「秋のメダル（2026）」にしたら、お知らせ（`NotificationsBell`・iOS の `NOTIF_BADGE`）が
    // 「秋のメダル（2026）のメダルを手に入れました」になった。名前には「章」「メダル」を入れない
    const keys = [...BADGE_KEYS, "proAutumn2026", "proWinter2026"] as const;
    it("画面の名前（日本語と英語）とサーバーの名前", () => {
        for (const k of keys) {
            for (const tier of [1, 2, 3, 4]) {
                for (const name of [badgeLabel(k as never, tier, "ja"), badgeDisplayNameJa(k as never, tier)]) {
                    expect(name, k).not.toMatch(/メダル|章/);
                }
                expect(badgeLabel(k as never, tier, "en"), k).not.toMatch(/medal/i);
            }
        }
        expect(`${badgeLabel("proAutumn2026", 1, "ja")}のメダルを手に入れました`).toBe("秋（2026）のメダルを手に入れました");
    });
});
