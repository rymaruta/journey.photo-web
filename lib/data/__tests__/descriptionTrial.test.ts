import { describe, it, expect } from "vitest";
import { SPOTS } from "../spots";
import { DESCRIPTION_TRIAL } from "../descriptionTrial";
import { spotPageDescription, SPOT_DESCRIPTION_TARGET } from "../spotPageMeta";
import { themeDescription, themePath, themeTopics, themeView, topicDescription, THEME_DESCRIPTION_MAX } from "../spotTopics";
import { spotSkyDescription } from "../../utils/spotSky";

/** 説明文の小さな実験（札 #987）。5ページだけに効き、書くことは台帳にあることだけ */
const spot = (slug: string) => SPOTS.find((s) => s.slug === slug)!;
const facts = (slug: string) => ({ light: true, samples: 4, cover: true, computed: spotSkyDescription(spot(slug)) });
const describePath = (path: string): string => {
    const [, , kind, category, place] = path.split("/");
    return kind === "theme" ? topicDescription(themeView(category, place)!) : spotPageDescription(spot(kind), facts(kind));
};

/** 頭の文の元（名前 → 台帳のその観光スポットの撮り方のこつにある言葉）。台帳が変わって根拠が消えたら落ちる */
const EVIDENCE: Record<string, Record<string, string[]>> = {
    "/spots/mount-augustus": { "マウント・オーガスタス": ["離れた展望地から", "望遠", "朝日や夕日で岩が赤く染まる"] },
    "/spots/theme/old-townscapes/it": {
        "アルベロベッロ": ["円錐形の屋根がいくつも重なって見える角度"],
        "ポジターノ": ["浜の端から、崖の家並みを縦に重ねて"],
    },
    "/spots/theme/islands/ie": {
        "シュケリッグ・ヴィヒル": ["島へ向かう船の上から", "二つの峰"],
        "アラン諸島": ["高いところから、石垣の格子模様"],
    },
    "/spots/theme/islands/us": {
        "アルカトラズ島": ["フェリーの甲板から、近づく島と灯台を正面に"],
        "チャネル諸島国立公園": ["崖の上の道から、入り江と海の色を見下ろして"],
    },
    "/spots/theme/mountains/us": {
        "ハーフドーム": ["ヨセミテ渓谷", "渓谷の側から見ると半球を割ったような形"],
        "デビルスタワー": ["斜光の朝夕に縦の陰影"],
    },
};

describe("説明文の実験（#987）", () => {
    it("対象は課題の5ページだけ", () => {
        expect(Object.keys(DESCRIPTION_TRIAL).sort()).toEqual(Object.keys(EVIDENCE).sort());
        expect(Object.keys(DESCRIPTION_TRIAL)).toHaveLength(5);
    });

    it.each(Object.entries(DESCRIPTION_TRIAL))("🔴 %s: 頭が替わり、120字以内で、文の途中で切れない", (path, head) => {
        const d = describePath(path);
        expect(d.startsWith(head)).toBe(true);
        expect([...d].length).toBeLessThanOrEqual(Math.min(SPOT_DESCRIPTION_TARGET, THEME_DESCRIPTION_MAX));
        // 頭だけで終わらず、頁にある物（写真）も言う
        expect(d).toContain("写真");
        expect(d).toMatch(/。$/);
        expect(d).not.toMatch(/…|作例|撮りどき|\d{4}年/);
    });

    it.each(Object.entries(EVIDENCE))("%s: 頭の文は台帳の撮り方のこつにあることだけ", (path, spots) => {
        const [, , kind, category, place] = path.split("/");
        const members = kind === "theme" ? themeView(category, place)!.members : [spot(kind)];
        for (const [name, words] of Object.entries(spots)) {
            const tips = (members.find((s) => s.name === name)?.compositionTips ?? []).join("\n");
            for (const w of words) expect(tips, `${name}: ${w}`).toContain(w);
        }
    });

    it("ほかの頁の説明は今までの形のまま", () => {
        const others = themeTopics().filter((t) => !(themePath(t) in DESCRIPTION_TRIAL));
        expect(others.length).toBeGreaterThan(100);
        for (const t of others.filter((x) => x.place.slug === "it" || x.place.slug === "us")) {
            const cards = themeView(t.categorySlug, t.place.slug)!.cards;
            expect(themeDescription(t, cards).startsWith(cards[0].name)).toBe(true);
        }
        expect(spotPageDescription(spot("himeji-castle"), facts("himeji-castle"))).toMatch(/^姫路城の写真と撮影の案内。/);
    });
});
