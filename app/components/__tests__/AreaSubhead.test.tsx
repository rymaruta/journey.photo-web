import React from "react";
import { describe, it, expect } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { LocaleProvider } from "../../i18n/context";
import SpotAreaIndexClient from "../SpotAreaIndexClient";
import HomeSpotEntry from "../HomeSpotEntry";
import PrefChips from "../../today/PrefChips";
import type { SpotArea } from "../../../lib/data/spotLink";
import { PREFECTURES } from "../../../lib/data/prefectures";

/**
 * 🔴 中部の小見出し（北陸、甲信越、東海）は3つの画面で**同じ形**（2026-12-02・`AreaSubhead`）。
 * 以前は `/spots` が 13・text-2、ホームが 12・text-3 の細字、今日の頁が 13・text-3 と割れていた。
 * 形はアプリの `PrefectureGridView` の小見出し（Caption 12・semibold・text-3、上 12／16・下 8）
 */
const div = (html: string) => {
    const el = document.createElement("div");
    el.innerHTML = html;
    return el;
};

/** 小見出しの形（段の名前は置き場で変わるので見ない） */
const shapes = (root: ParentNode) => [...root.querySelectorAll("[data-area-subhead]")].map((h) => ({
    text: h.textContent,
    className: h.getAttribute("class"),
    style: h.getAttribute("style"),
}));

describe("中部の小見出しの形", () => {
    const areas: SpotArea[] = PREFECTURES.map((p) => ({ slug: p.slug, name: p.name, nameEn: p.nameEn, region: p.region, count: 3, publishedCount: 3 }));
    const spots = div(renderToStaticMarkup(<LocaleProvider><SpotAreaIndexClient areas={areas} total={141} draftCount={0} /></LocaleProvider>));
    const home = div(renderToStaticMarkup(<HomeSpotEntry data={{ areas: PREFECTURES.map((p) => [p.slug, 3] as [string, number]), continents: [] }} />));
    const today = div(renderToStaticMarkup(<PrefChips />));

    it("3つの画面とも北陸、甲信越、東海の3つ", () => {
        for (const root of [spots, home, today]) expect(shapes(root).map((s) => s.text)).toEqual(["北陸", "甲信越", "東海"]);
    });

    it("🔴 字の大きさ、色、太さ、余白が3つの画面で同じ", () => {
        const [a, b, c] = [spots, home, today].map(shapes);
        expect(b).toEqual(a);
        expect(c).toEqual(a);
        // 板 02 の Caption 12、600、text-3。最初だけ上 12、2つ目から上 16、下 8
        expect(a[0].style).toMatch(/font-size:\s*12px/);
        expect(a[0].className).toContain("font-semibold");
        expect(a[0].className).toContain("text-text-3");
        expect(a[0].className).toContain("mt-3");
        expect(a[1].className).toContain("mt-4");
        for (const s of a) expect(s.className).toContain("mb-2");
    });
});
