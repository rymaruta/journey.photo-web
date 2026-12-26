import React from "react";
import { describe, it, expect, vi, afterEach } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { render, screen, within } from "@testing-library/react";
import { PREFECTURES } from "@/lib/data/prefectures";
import { siteConfig, fitTitle, renderedTitle, TITLE_MAX_WIDTH } from "@/lib/utils/seo";
import { titleWidth } from "@/lib/utils/titleWidth";
import { ROUTES } from "@/lib/routes";
import { clockIn, sunTimes } from "@/lib/utils/sunTimes";
import { todayPlace, todayPrefTitle, TODAY_HUB_TITLE } from "@/lib/data/todayPlaces";
import { lightCellText, lightCalendar } from "@/lib/utils/lightCalendar";

/**
 * 県ごとの頁（47頁）とハブの中身。
 *   - 月ごとの表は12行・値は sunTimes と同じ（ビルド時に書く）
 *   - 🔴 **今日の値は静的 HTML に焼かない**——書き出した日が違っても HTML は同じで、今日の値はブラウザが計算する
 *   - 画面の文の決まり（「撮りどき」「注目スポット」「撮影地ガイド」「ガイドを見る」「この場所」を使わない）
 */
vi.mock("next/navigation", () => ({ notFound: () => { throw new Error("NEXT_NOT_FOUND"); } }));
vi.mock("../../i18n/context", () => ({ useLocale: () => ({ locale: "ja", labels: {} }) }));

const PrefPage = (await import("../[pref]/page")).default;
const prefMeta = await import("../[pref]/page");
const HubPage = (await import("../page")).default;
const hubMeta = await import("../page");

const prefEl = async (slug: string) => PrefPage({ params: Promise.resolve({ pref: slug }) });

afterEach(() => { vi.useRealTimers(); });

const BANNED = ["撮りどき", "注目スポット", "撮影地ガイド", "ガイドを見る", "この場所", "おすすめ"];

describe("/today/<県>", () => {
    it("47県ぶん静的パラメータを返し、それ以外は作らない", () => {
        expect(prefMeta.dynamicParams).toBe(false);
        expect(prefMeta.generateStaticParams()).toEqual(PREFECTURES.map((p) => ({ pref: p.slug })));
    });

    it("知らない県は 404", async () => {
        await expect(prefEl("atlantis")).rejects.toThrow("NEXT_NOT_FOUND");
    });

    it("47頁すべてで、月の表は12行・近くのスポットのリンクがあり、禁じた言葉が無い", async () => {
        for (const p of PREFECTURES) {
            const html = renderToStaticMarkup(await prefEl(p.slug));
            expect(html.match(/data-testid="today-month-row"/g), p.slug).toHaveLength(12);
            expect(html, p.slug).toContain('data-testid="today-nearby-section"');
            expect(html, p.slug).toMatch(/href="\/spots\/[a-z0-9-]+"/);
            expect(html, p.slug).toContain(`href="${ROUTES.SPOT_AREA(p.slug)}"`);
            for (const w of BANNED) expect(html, `${p.slug} に「${w}」`).not.toContain(w);
            // 公式の暦ではない・誤差・天気を含まないの注記
            expect(html, p.slug).toContain("公式の暦ではありません");
            expect(html, p.slug).toContain("残りも1分以内");
        }
    });

    it("月の表の値は sunTimes（各月15日）と同じ", async () => {
        const place = todayPlace("tokyo")!;
        // 今月の印（日付で変わる）を外して値だけ見る。HTML に焼いていないことは下の試験
        const container = document.createElement("div");
        container.innerHTML = renderToStaticMarkup(await prefEl("tokyo"));
        const rows = [...container.querySelectorAll('[data-testid="today-month-row"]')];
        expect(rows).toHaveLength(12);
        const cal = lightCalendar(place.coords, "日本")!;
        rows.forEach((tr, i) => {
            const m = i + 1;
            const t = sunTimes(`2026-${String(m).padStart(2, "0")}-15`, place.coords)!;
            const cells = [...tr.querySelectorAll("th, td")].map((c) => c.textContent ?? "");
            expect(cells[0]).toBe(`${m}月`);
            expect(cells[1]).toContain(clockIn("Asia/Tokyo", t.sunrise)!);
            expect(cells[2]).toContain(clockIn("Asia/Tokyo", t.sunset)!);
            expect(cells[3]).toMatch(/^\d+時間\d+分$/);
            expect(cells[4]).toBe(lightCellText(cal.rows[i].eveningGolden, true));
        });
    });

    it("🔴 今日の値は静的 HTML に焼かない（書き出した日が違っても HTML は同じ）", async () => {
        vi.useFakeTimers({ toFake: ["Date"] });
        vi.setSystemTime(new Date("2026-11-07T00:00:00Z"));
        const a = renderToStaticMarkup(await prefEl("tokyo"));
        vi.setSystemTime(new Date("2026-06-21T00:00:00Z"));
        const b = renderToStaticMarkup(await prefEl("tokyo"));
        expect(a).toBe(b);
        expect(a).toContain('data-ready="false"');
        expect(a).not.toContain("　今日");
        expect(a).not.toContain("今月");
        // 値の所は骨組み。ラベルと注記は先に出し、値が出ても札の高さを変えない
        expect(a.match(/data-testid="today-bone"/g)).toHaveLength(9);
        expect(a).not.toContain('data-ymd=');
    });

    it("ブラウザで開くと、その日（日本の日付）の値になる", async () => {
        vi.useFakeTimers({ toFake: ["Date"] });
        // UTC では 6/21 15:30 でも、日本は 6/22 0:30
        vi.setSystemTime(new Date("2026-06-21T15:30:00Z"));
        const place = todayPlace("tokyo")!;
        const { container } = render(await prefEl("tokyo"));
        const panel = container.querySelector('[data-testid="today-light"]')!;
        expect(panel.getAttribute("data-ready")).toBe("true");
        expect(panel.getAttribute("data-ymd")).toBe("2026-06-22");
        const t = sunTimes("2026-06-22", place.coords)!;
        expect(panel.textContent).toContain(clockIn("Asia/Tokyo", t.sunrise)!);
        expect(panel.textContent).toContain(clockIn("Asia/Tokyo", t.sunset)!);
        expect(screen.getByTestId("today-light-date").textContent).toContain("6月22日");
        expect(screen.getByTestId("today-light-date").textContent).toContain("今日");
    });

    it("今月の行だけ真鍮と「今月」で示す（日本の日付）", async () => {
        vi.useFakeTimers({ toFake: ["Date"] });
        vi.setSystemTime(new Date("2026-06-30T15:30:00Z"));   // 日本は 7/1
        const { container } = render(await prefEl("tokyo"));
        const now = [...container.querySelectorAll('[data-testid="today-month-row"]')].filter((tr) => tr.textContent!.includes("今月"));
        expect(now).toHaveLength(1);
        expect(now[0].querySelector("th")!.textContent).toBe("7月今月");
    });

    it("🔴 主の操作は「現在地で調べる」1つ。「ほかの県を選ぶ」と JavaScript が無いときの行き先が、頁に在る", async () => {
        const { container } = render(await prefEl("tokyo"));
        const main = within(container);
        const cta = main.getByTestId("today-pref-locate");
        expect(cta.getAttribute("href")).toBe(ROUTES.TODAY);
        expect(cta.className).toContain("bg-accent-fill");
        expect(container.querySelectorAll(".bg-accent-fill")).toHaveLength(1);
        expect(main.getByRole("link", { name: "ほかの県を選ぶ" }).getAttribute("href")).toBe("#today-others-heading");
        expect(container.querySelector("#today-others-heading")).not.toBeNull();
        const html = renderToStaticMarkup(await prefEl("tokyo"));
        expect(html).toMatch(/<noscript>[\s\S]*href="#today-months-heading"[\s\S]*<\/noscript>/);
        expect(html).toContain('id="today-months-heading"');
        // 画面のパンくずは上の階層まで（構造化データは3段のまま・下の試験）
        expect(main.getByRole("navigation", { name: "パンくずリスト" }).textContent).toBe("ホーム今日の日の出と日の入り");
    });

    it("幅 320 でも、題は「日の入り時刻」の途中で折れず、2行になるボタンの字は縁に付かない", async () => {
        const { container } = render(await prefEl("tokyo"));
        expect(container.querySelector("h1")!.textContent).toBe("東京の今日の日の出と日の入り時刻");
        expect(container.querySelector("h1 .inline-block")?.textContent).toBe("日の入り時刻");
        expect(screen.getByRole("link", { name: "東京都の観光スポットをすべて見る" }).className.split(" ")).toContain("py-2");
    });

    it("🔴 表は電話で組み替えても表として読める（役割と、見出しの列）", async () => {
        const { container } = render(await prefEl("tokyo"));
        const table = within(container).getByRole("table");
        expect(within(table).getAllByRole("row")).toHaveLength(13);
        expect(within(table).getAllByRole("columnheader")).toHaveLength(5);
        for (const el of table.querySelectorAll("thead, tbody, tr, th, td")) expect(el.getAttribute("role"), el.outerHTML.slice(0, 60)).toBeTruthy();
    });

    it("題・説明・canonical・構造化データ（パンくず・近くのスポットの ItemList）", async () => {
        const titles = new Set<string>();
        for (const p of PREFECTURES) {
            const md = await prefMeta.generateMetadata({ params: Promise.resolve({ pref: p.slug }) });
            const place = todayPlace(p.slug)!;
            // 2026-11-25: 33 字（全角換算）以内。サイト名は付けて収まるときだけ（`fitTitle`）
            const t = renderedTitle(md.title as string | { absolute: string });
            expect(md.title).toEqual(fitTitle(todayPrefTitle(place)));
            expect(titleWidth(t), t).toBeLessThanOrEqual(TITLE_MAX_WIDTH);
            expect(t.startsWith(`${place.shortName}の今日の日の出`), t).toBe(true);
            expect(md.openGraph?.title).toBe(todayPrefTitle(place));
            titles.add(t);
            expect(md.alternates?.canonical).toBe(`${siteConfig.url}/today/${p.slug}`);
            expect(String(md.description)).toContain("開いた日の値を表示します");
            expect(String(md.description).length).toBeLessThan(200);
            for (const w of BANNED) expect(t + String(md.description)).not.toContain(w);
        }
        expect(titles.size).toBe(47);

        const html = renderToStaticMarkup(await prefEl("kyoto"));
        const ld = [...html.matchAll(/<script type="application\/ld\+json">(.*?)<\/script>/g)]
            .map((m) => JSON.parse(m[1].replace(/\\u003c/g, "<").replace(/\\u003e/g, ">")));
        const bc = ld.find((d) => d["@type"] === "BreadcrumbList")!;
        expect(bc.itemListElement.map((i: { name: string }) => i.name)).toEqual(["ホーム", "今日の日の出と日の入り", "京都"]);
        const list = ld.find((d) => d["@type"] === "ItemList")!;
        expect(list.numberOfItems).toBeGreaterThan(0);
        expect(list.itemListElement[0].url).toMatch(new RegExp(`^${siteConfig.url}/spots/`));
    });
});

describe("/today（ハブ）", () => {
    it("47県のリンクを JavaScript なしで持ち、位置情報の約束を書いている", () => {
        const html = renderToStaticMarkup(<HubPage />);
        for (const p of PREFECTURES) expect(html).toContain(`href="/today/${p.slug}"`);
        expect(html).toContain("ボタンを押したときだけ");
        expect(html).toContain("サーバーにもアクセス解析にも送らず、保存もしません");
        for (const w of [...BANNED, "GA4", "Asia/Tokyo"]) expect(html).not.toContain(w);
        // JavaScript が無いときは、押しても動かないボタンの代わりに県の一覧へ
        expect(html).toMatch(/<noscript>[\s\S]*href="#today-pref-heading"[\s\S]*<\/noscript>/);
        expect(html).toContain('id="today-pref-heading"');
    });

    it("題は安定した文（日付なし、33 字に収めるためサイト名なし）で canonical が /today", () => {
        const md = hubMeta.metadata;
        const t = renderedTitle(md.title as string | { absolute: string });
        expect(t).toBe(TODAY_HUB_TITLE);
        expect(md.alternates?.canonical).toBe(`${siteConfig.url}/today`);
        expect(t).not.toMatch(/\d{4}|Journey Photo/);
        expect(titleWidth(t), t).toBeLessThanOrEqual(TITLE_MAX_WIDTH);
    });
});
