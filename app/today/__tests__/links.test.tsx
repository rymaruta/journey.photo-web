import React from "react";
import { describe, it, expect, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { allSitemapEntries as sitemap } from "../../../lib/server/sitemap";
import { siteConfig } from "@/lib/utils/seo";
import { PREFECTURES } from "@/lib/data/prefectures";
import { ROUTES } from "@/lib/routes";

/** 導線: サイトマップ（ハブ＋47県）・/spots の入口。フッターは `app/components/__tests__/Footer.test.tsx`、スポットの頁は `SpotGuideClient.todayLink.test.tsx` */
vi.mock("../../i18n/context", () => ({ useLocale: () => ({ locale: "ja", labels: {} }) }));

describe("サイトマップ", () => {
    it("ハブと47県がそろって載り、更新日を偽らない", async () => {
        const entries = await sitemap();
        const byUrl = new Map(entries.map((e) => [e.url, e]));
        const hub = byUrl.get(`${siteConfig.url}/today`);
        expect(hub).toBeTruthy();
        const prefUrls = PREFECTURES.map((p) => `${siteConfig.url}${ROUTES.TODAY_PREF(p.slug)}`);
        for (const u of prefUrls) expect(byUrl.has(u), u).toBe(true);
        expect(entries.filter((e) => /\/today(\/|$)/.test(e.url))).toHaveLength(48);
        // HTML は日付で変わらない（今日の値はブラウザが計算する）ので、ビルドの時刻を更新日と申告しない
        for (const u of [`${siteConfig.url}/today`, ...prefUrls]) expect(byUrl.get(u)!.lastModified, u).toBeUndefined();
    });
});

describe("/spots の入口", () => {
    it("「今日の日の出・日の入り」への入口がある", async () => {
        const Page = (await import("../../spots/page")).default;
        const html = renderToStaticMarkup(<Page />);
        expect(html).toContain('data-testid="spots-today-entry"');
        expect(html).toContain(`href="${ROUTES.TODAY}"`);
    }, 60_000);   // 切り口の索引（季節・テーマ・市区町村）を台帳全体から組むので重い
});

/**
 * 47県のリンク（`PrefChips`）の地方は、アプリと同じ9地方（2026-12-02 判断・札 journey.photo-ios#797）。
 * 中部は北陸、甲信越、東海の小見出し。以前は8地方の鍵のまま「九州と沖縄」を1つの見出しにしていた
 */
describe("今日の頁の県のリンク: 地方の分け方", () => {
    it("🔴 地方の見出しは9つ、中部の中に北陸、甲信越、東海。47県へのリンクは落とさない", async () => {
        const PrefChips = (await import("../PrefChips")).default;
        const html = renderToStaticMarkup(<PrefChips />);
        const h3 = [...html.matchAll(/<h3[^>]*>(.*?)<\/h3>/g)].map((m) => m[1]);
        expect(h3).toEqual(["北海道", "東北", "関東", "中部", "近畿", "中国", "四国", "九州", "沖縄"]);
        const h4 = [...html.matchAll(/<h4[^>]*>(.*?)<\/h4>/g)].map((m) => m[1]);
        expect(h4).toEqual(["北陸", "甲信越", "東海"]);
        expect(html).not.toContain("九州と沖縄");
        for (const p of PREFECTURES) expect(html, p.slug).toContain(`href="${ROUTES.TODAY_PREF(p.slug)}"`);
    });

    it("🔴 県の頁では、今の県は押せない真鍮のチップで同じ並びに残り、ほかの46県へのリンクは減らない", async () => {
        const PrefChips = (await import("../PrefChips")).default;
        const html = renderToStaticMarkup(<PrefChips currentSlug="kyoto" />);
        expect(html).not.toContain(`href="${ROUTES.TODAY_PREF("kyoto")}"`);
        expect(html.match(/href="\/today\//g)).toHaveLength(46);
        const now = html.match(/<span aria-current="page" class="([^"]*)"[^>]*>(.*?)<\/span>/)!;
        expect(now[2]).toBe("京都");
        expect(now[1]).toContain("bg-accent");
        expect(html.indexOf(">滋賀<")).toBeLessThan(html.indexOf(">京都<"));
        expect(html.indexOf(">京都<")).toBeLessThan(html.indexOf(">大阪<"));
    });
});
