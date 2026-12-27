import React from "react";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import SpotAreaPage from "../../../app/spots/area/[area]/page";
import SpotCountryPage from "../../../app/spots/area/[area]/[country]/page";
import { LocaleProvider } from "../../../app/i18n/context";
import { flagSrc, RASTER_FLAGS } from "../../utils/countryFlag";
import { COUNTRY_COVERS, countryCover } from "../countryCovers";
import { overseasCountries } from "../overseasCountries";
import { COUNTRY_SHARD_KEYS } from "../spotFeedShards";
import { spotIndexPhotos } from "../spotIndexPhotos";
import type { Spot } from "../spots";
import { countryTopics, countryView, overseasView, topicStructuredData } from "../spotTopics";

/** 海外の頁の国の札と国旗（2026-12-23 owner「国旗もつけたい」） */
const PUBLIC = join(__dirname, "../../../public");
const codes = Object.values(COUNTRY_SHARD_KEYS);
const cards = overseasCountries().continents.flatMap((g) => g.cards);

const render = (page: React.ReactNode) => renderToStaticMarkup(<LocaleProvider>{page}</LocaleProvider>);

describe("国旗の絵", () => {
    it("🔴 国の表と `public/flags` が過不足なく一致する（国を足したら `scripts/country-flags.mjs` を流す）", () => {
        expect(readdirSync(join(PUBLIC, "flags")).sort()).toEqual(codes.map((c) => flagSrc(c).replace("/flags/", "")).sort());
        for (const c of RASTER_FLAGS) expect(codes, c).toContain(c);
    });

    it("重い国旗を置かない（1枚 6KB まで・全部で 120KB まで）。ライセンスの文面を一緒に配る", () => {
        const sizes = codes.map((c) => [c, statSync(join(PUBLIC, flagSrc(c))).size] as const);
        expect(sizes.filter(([, n]) => n > 6_000)).toEqual([]);
        expect(sizes.reduce((n, [, s]) => n + s, 0)).toBeLessThan(120_000);
        expect(readFileSync(join(PUBLIC, "licenses/flag-icons-LICENSE.txt"), "utf8")).toContain("Copyright (c) 2013 Panayiotis Lipiridis");
    });
});

describe("国の代表の写真", () => {
    it("国の表のどの国にも代表があり、その観光スポットはその国の、写真のある公開中の行", () => {
        expect(Object.keys(COUNTRY_COVERS).sort()).toEqual([...codes].sort());
        for (const t of countryTopics()) expect(countryCover(t.code, t.spots)?.spot.slug, t.name).toBe(COUNTRY_COVERS[t.code]);
    });

    it("表の代表が使えないときは、種類の順、同じなら slug の順で選ぶ。写真が無ければ null", () => {
        const gb = countryTopics().find((t) => t.code === "gb")!.spots.filter((s) => s.slug !== COUNTRY_COVERS.gb);
        const picked = countryCover("gb", gb)!.spot;
        expect(picked.category).toBe("宮殿");
        expect(countryCover("gb", [...gb].reverse())!.spot.slug).toBe(picked.slug);
        expect(countryCover("gb", [{ ...gb[0], slug: "no-photo" } as Spot])).toBeNull();
        expect(countryCover("gb", [])).toBeNull();
    });

    it("`/spots` の国の札も同じ写真", () => {
        for (const c of spotIndexPhotos().countries) expect(c.cover?.src, c.name).toBe(cards.find((x) => x.flag === c.code)!.src);
    });
});

describe("海外の頁", () => {
    it("札のリンク、名前、件数は、今までの国のリンクの並びと同じ中身（1件だけの国がスポットへ直に行くのも同じ）", () => {
        const key = (l: { href: string; label: string; count: number }) => `${l.href}|${l.label}|${l.count}`;
        expect(cards.map(key).sort()).toEqual(overseasView().related[0].links.map(key).sort());
        // 写真はサイトに置いた小さい版だけ（元の大きさを並べない）
        for (const c of cards) {
            expect(c.src, c.label).toMatch(/^\/images\/spots\/thumb\//);
            expect(existsSync(join(PUBLIC, c.src!)), c.label).toBe(true);
        }
    });

    it("🔴 見出し、説明文、構造化データは変えず、写真と国旗は飾り（代替文は空・大きさを先に取る）", async () => {
        const html = render(await SpotAreaPage({ params: Promise.resolve({ area: "overseas" }) }));
        const view = overseasView();
        expect(html).toMatch(/<h1[^>]*>海外の観光スポット<\/h1>/);
        // 画面では件数に桁区切りを入れる。説明（description）の元の `intro` は変えない
        expect(html).toContain(view.lead!.join(""));
        expect(view.lead!.join("").replace(/(\d),(\d)/g, "$1$2")).toBe(view.intro);
        expect(html).toContain("国と地域で探す");
        expect(topicStructuredData(view).itemList!.itemListElement).toHaveLength(view.related[0].links.length);
        const imgs = html.match(/<img [^>]*>/g)!;
        expect(imgs).toHaveLength(cards.length * 2);
        for (const img of imgs) {
            expect(img).toContain('alt=""');
            expect(img).toContain('loading="lazy"');
            if (img.includes("/flags/")) expect(img).toMatch(/width="\d+" height="\d+"/);
        }
        // 大陸のチップの行き先がある
        for (const [, id] of html.matchAll(/href="#(overseas-[a-z]+)"/g)) expect(html).toContain(`id="${id}"`);
        // 写真の作者とライセンスを同じ頁に出す
        for (const c of overseasCountries().credits) expect(html).toContain(c.name);
    });

    it("国の頁: 見出しの文字はそのまま、国旗はスマホが眉の左、PC が題の左。ほかの国と地域のリンクにも小さい国旗", async () => {
        const html = render(await SpotCountryPage({ params: Promise.resolve({ area: "overseas", country: "gb" }) }));
        expect(html).toMatch(/<img src="\/flags\/gb\.svg" alt="" width="28" height="21"[^>]*lg:hidden[^>]*>\s*<p[^>]*>国と地域<\/p>/);
        expect(html).toMatch(/<img src="\/flags\/gb\.svg" alt="" width="48" height="36"[^>]*max-lg:hidden[^>]*>\s*<h1[^>]*>イギリスの観光スポット<\/h1>/);
        const others = countryView("gb")!.related.find((g) => g.heading === "ほかの国と地域")!.links;
        for (const l of others) expect(html).toContain(`src="${flagSrc(l.flag!)}"`);
        // 国ではないリンク（テーマ）には付けない
        expect(countryView("gb")!.related[0].links.every((l) => l.flag === undefined)).toBe(true);
    });
});
