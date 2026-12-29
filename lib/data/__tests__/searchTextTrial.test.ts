import { describe, it, expect } from "vitest";
import { SPOTS } from "../spots";
import { DESCRIPTION_TRIAL } from "../descriptionTrial";
import { SPOT_DESCRIPTION_TRIAL, THEME_TEXT_TRIAL } from "../searchTextTrial";
import { spotPageDescription, SPOT_DESCRIPTION_TARGET } from "../spotPageMeta";
import { themeHeading, themePath, themeTitle, themeTopics, themeView, topicDescription, THEME_DESCRIPTION_MAX, THEME_TITLE_MAX } from "../spotTopics";
import { spotListIndexable } from "../../server/spotListIndexable";
import { spotPageIndexable } from "../../server/spotPagePhotos";
import { titleWidth } from "../../utils/titleWidth";

/** 検索結果の題と説明文の実験。21頁だけに効き、書くことは頁と台帳にあることだけ */
const view = (path: string) => { const [, , , c, p] = path.split("/"); return themeView(c, p)!; };
const spot = (path: string) => SPOTS.find((s) => s.slug === path.split("/")[2])!;
const describeSpot = (path: string, photos = 4) => spotPageDescription(spot(path), { light: true, samples: Math.max(0, photos - 1), cover: photos > 0 });

describe("検索結果の題と説明文の実験", () => {
    it("対象は21頁。#987 の実験の頁とは重ねない", () => {
        const paths = [...Object.keys(THEME_TEXT_TRIAL), ...Object.keys(SPOT_DESCRIPTION_TRIAL)];
        expect(paths).toHaveLength(21);
        expect(paths.filter((p) => p in DESCRIPTION_TRIAL)).toEqual([]);
        // 検索に載らない頁（noindex）を入れても、効き目は測れない
        expect(Object.keys(SPOT_DESCRIPTION_TRIAL).filter((p) => !spotPageIndexable(spot(p), []))).toEqual([]);
        expect(Object.keys(THEME_TEXT_TRIAL).filter((p) => !spotListIndexable(view(p).members, []))).toEqual([]);
    });

    it.each(Object.entries(THEME_TEXT_TRIAL))("🔴 %s: 題は33字以内で、件数と名前が頁の中身と合う", (path, t) => {
        const v = view(path);
        expect(v.title).toContain(`の${t.word}${v.cards.length}選｜${t.names.join("、")}などの写真`);
        // 「撮り方」は、こつのある名所が半分以上の頁だけ
        const tips = v.members.filter((s) => (s.compositionTips ?? []).length > 0).length;
        expect(v.title!.endsWith("の写真と撮り方")).toBe(tips * 2 >= v.cards.length);
        expect(titleWidth(v.title!)).toBeLessThanOrEqual(THEME_TITLE_MAX);
        for (const n of t.names) {
            expect(v.cards.find((c) => c.name === n)?.cover, n).toBeTruthy();
            expect(v.members.find((s) => s.name === n)?.compositionTips?.length ?? 0, `${n} の撮り方`).toBeGreaterThan(0);
        }
        // 画面の見出しは変えない
        expect(v.heading).toMatch(/の観光スポット$/);
        const d = topicDescription(v);
        expect([...d].length).toBeLessThanOrEqual(THEME_DESCRIPTION_MAX);
        if (t.descriptionWord) expect(d).toMatch(new RegExp(`の${t.descriptionWord}${v.cards.length}か所を写真で紹介。`));
    });

    it.each(Object.entries(SPOT_DESCRIPTION_TRIAL))("🔴 %s: 説明は120字以内で、数と「」の言葉が台帳にある", (path, text) => {
        const d = describeSpot(path);
        expect(d).toBe(text.replace("{n}", "4"));
        expect([...d].length).toBeLessThanOrEqual(SPOT_DESCRIPTION_TARGET);
        const s = spot(path);
        const ledger = [s.summary, s.description, ...(s.highlights ?? []), ...(s.compositionTips ?? [])].join("\n");
        const words = [...text.matchAll(/[\d,〜時分]*\d[\d,.]*(?:世紀|年|平方キロメートル|キロメートル|メートル|km|m|時|分|つ|番目)?|[「『][^」』]+[」』]/g)].map((m) => m[0].replace(/[「」『』]/g, ""));
        for (const w of words) expect(ledger, w).toContain(w);
    });

    it("写真の無い頁は「写真」と言わない今までの形に戻る", () => {
        expect(describeSpot("/spots/osorno-volcano", 0)).toMatch(/^オソルノ山の観光スポット情報。/);
    });

    it("ほかの頁の題は今までの形のまま", () => {
        const others = themeTopics().filter((t) => !(themePath(t) in THEME_TEXT_TRIAL));
        expect(others.length).toBeGreaterThan(100);
        for (const t of others.filter((x) => x.place.slug === "it" || x.place.slug === "us")) {
            const v = themeView(t.categorySlug, t.place.slug)!;
            expect(v.title).toBe(themeTitle(themeHeading(t), v.cards));
        }
    });
});
