import React from "react";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it, expect, vi } from "vitest";
import { render, screen, within, fireEvent } from "@testing-library/react";
import type { Spot } from "@/lib/data/spots";

/**
 * **撮影スポットの切り口の頁（国・テーマ・季節）とその入口**（2026-10-11）。
 * 頁の中身の組み立ては `lib/data/__tests__/spotTopics.test.ts`。ここは描いた形を見る。
 */
vi.mock("../../i18n/context", () => ({ useLocale: () => ({ locale: "ja", labels: {} }) }));
vi.mock("../../auth/context", () => ({ useAuth: () => ({ isAuthenticated: false, loading: false }) }));
vi.mock("../../../lib/utils/api", () => ({ userFetch: vi.fn().mockResolvedValue({ ok: true, json: async () => ({ slugs: [] }) }) }));
vi.mock("../GalleryGrid", () => ({ default: () => <div data-testid="grid" /> }));

import SpotTopicPage from "../SpotTopicPage";
import { breakable } from "../SpotList";
import SpotsEntry from "../SpotsEntry";
import SpotGuideClient from "../SpotGuideClient";
import { ToastProvider } from "../../../lib/hooks/useToast";
import { themeTopics, themePath, themeView, countryView, seasonView, overseasView } from "@/lib/data/spotTopics";
import SpotAreaPage from "../../spots/area/[area]/page";
import SpotIndexPage from "../../spots/page";

const ldOf = (container: HTMLElement) =>
    Array.from(container.querySelectorAll('script[type="application/ld+json"]')).map((s) => JSON.parse(s.textContent ?? "{}"));

describe("SpotTopicPage", () => {
    it("パンくず・見出し・導入文・カード（スポットの頁へ）・構造化データ2本（並びは同じ）", () => {
        const view = themeView("temples-shrines", "kyoto")!;
        const { container } = render(<SpotTopicPage view={view} eyebrow={{ ja: "テーマ", en: "Theme" }} />);
        expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("京都府の寺社の観光スポット");
        const crumbs = within(screen.getByRole("navigation", { name: "パンくずリスト" })).getAllByRole("link").map((a) => a.getAttribute("href"));
        expect(crumbs).toEqual(["/", "/spots", "/spots/area/kyoto"]);
        // 頭は短い導入、数えた長い文は「この一覧について」へ（2026-12-26 の板。文は残す）
        expect(screen.getByTestId("topic-lead").textContent).toContain(`京都府の寺社${view.cards.length}か所です。`);
        expect(within(screen.getByTestId("topic-about")).getByText(view.about!)).toBeTruthy();
        // 写真のある所は札、無い所は行。並びは構造化データと同じ
        const cards = container.querySelectorAll('[data-testid="spot-card"], [data-testid="spot-row"]');
        expect(Array.from(cards, (a) => a.getAttribute("href"))).toEqual(view.cards.map((c) => `/spots/${c.slug}`));
        expect(cards[0].getAttribute("href")).toBe(`/spots/${view.cards[0].slug}`);
        const ld = ldOf(container);
        expect(ld.map((x) => x["@type"])).toEqual(["BreadcrumbList", "ItemList"]);
        expect(ld[1].numberOfItems).toBe(view.cards.length);
    });

    it("テーマの頁（#527）: 導入文の下に国の一覧へのリンク・カードに撮り方のこつ（カードのリンクの中）", () => {
        const view = themeView("churches", "it")!;
        const { container } = render(<SpotTopicPage view={view} eyebrow={{ ja: "テーマ", en: "Theme" }} />);
        const place = screen.getByTestId("topic-place-link");
        expect(place.getAttribute("href")).toBe("/spots/area/overseas/it");
        expect(place.textContent).toBe(`イタリアの観光スポットをすべて見る${view.placeLink!.count}か所`);
        const tips = screen.getAllByTestId("spot-note");
        expect(tips).toHaveLength(view.cards.filter((c) => c.tip).length);
        expect(tips[0].textContent).toBe(`撮り方${view.cards[0].tip}`);
        expect(tips[0].closest("a")?.getAttribute("href")).toBe(`/spots/${view.cards[0].slug}`);
        expect(container.querySelectorAll('[data-testid="spot-card"], [data-testid="spot-row"]')).toHaveLength(view.cards.length);
        // 地方の頁には一覧の頁が無いので出さない
        render(<SpotTopicPage view={themeView("temples-shrines", "kinki")!} eyebrow={{ ja: "テーマ", en: "Theme" }} />);
        expect(screen.getAllByTestId("topic-place-link")).toHaveLength(1);
    });

    it("写真の出典は頁の下に畳まず1枚1行（作者・ライセンスの文面・Commons）。札の下の「出典」がその行を指す", () => {
        const view = themeView("temples-shrines", "kinki")!;
        render(<SpotTopicPage view={view} eyebrow={{ ja: "テーマ", en: "Theme" }} />);
        const credited = view.cards.filter((c) => c.cover?.credit);
        const rows = screen.getAllByTestId("photo-credit-item");
        expect(rows).toHaveLength(credited.length);
        expect(rows[0].closest("details")).toBeNull();
        const one = credited.find((c) => c.cover!.credit!.licenseUrl && c.cover!.credit!.sourceUrl)!;
        const cr = one.cover!.credit!;
        const row = rows.find((el) => el.id === `photo-credit-${one.slug}`)!;
        expect(row.textContent).toContain(`${one.name}写真: ${cr.author}`);
        const lic = within(row).getByRole("link", { name: cr.license });
        expect(lic.getAttribute("href")).toBe(cr.licenseUrl);
        expect(lic.getAttribute("rel")).toContain("license");
        expect(within(row).getByRole("link", { name: "Wikimedia Commons" }).getAttribute("href")).toBe(cr.sourceUrl);
        const mark = screen.getByRole("link", { name: `写真の出典: ${one.name}` });
        expect(mark.getAttribute("href")).toBe(`#photo-credit-${one.slug}`);
        expect(mark.parentElement!.closest("a")).toBeNull();
    });

    it("写真が読めなければ同じ大きさの枠に替え、「出典」を隠す（頁の下の一覧は残す）", () => {
        const view = themeView("temples-shrines", "kinki")!;
        const credited = view.cards.find((c) => c.cover?.credit?.license)!;
        const { container } = render(<SpotTopicPage view={{ ...view, cards: [credited] }} eyebrow={{ ja: "テーマ", en: "Theme" }} />);
        const img = () => container.querySelector('[data-testid="spot-card"] img');
        expect(screen.getByTestId("credit-link")).toBeTruthy();
        fireEvent.error(img()!);   // 1回目は札用の版を外して小さい版に戻す（`SpotPhoto`）
        fireEvent.error(img()!);
        expect(img()).toBeNull();
        expect(screen.queryByTestId("credit-link")).toBeNull();
        expect(screen.getByTestId("photo-credit-item")).toBeTruthy();
        expect(screen.getByRole("link", { name: new RegExp(credited.name) })).toBeTruthy();
    });

    it("🔴 サーバー部品は \"use client\" の部品から値（関数・文字列）を読まない（読むと頁が落ちる・部品だけ可）", () => {
        for (const file of ["app/components/SpotTopicPage.tsx", "app/food/[area]/page.tsx"]) {
            const src = readFileSync(join(process.cwd(), file), "utf8");
            for (const [, names, from] of src.matchAll(/^import \{([^}]*)\} from "((?:\.|@\/app\/components)\/[^"]+)";/gm)) {
                const path = join(process.cwd(), from.startsWith("@/") ? from.slice(2) : `app/components/${from}`);
                const ext = [".tsx", ".ts"].find((e) => existsSync(path + e))!;
                if (!readFileSync(path + ext, "utf8").startsWith('"use client"')) continue;
                for (const n of names.split(",").map((x) => x.trim()).filter((x) => x && !x.startsWith("type "))) {
                    expect(n, `${file} が ${from} から読む値`).toMatch(/^[A-Z][A-Za-z]*[a-z]/);
                    expect(n).not.toMatch(/^[A-Z0-9_]+$/);
                }
            }
        }
    });

    it("地方の季節の頁は県ごとに区切り、目次と「県の一覧に戻る」が実在する所を指す", () => {
        const view = seasonView("autumn", "kinki")!;
        const { container } = render(<SpotTopicPage view={view} eyebrow={{ ja: "季節", en: "Season" }} />);
        const heads = screen.getAllByTestId("spot-group").map((s) => s.querySelector("h2")!.firstChild!.textContent);
        expect(heads).toEqual(["三重県", "滋賀県", "京都府", "大阪府", "兵庫県", "奈良県", "和歌山県"]);
        const jumps = within(screen.getByTestId("spot-group-index")).getAllByRole("link");
        expect(jumps).toHaveLength(heads.length);
        for (const a of [...jumps, ...screen.getAllByRole("link", { name: "県の一覧に戻る" })]) {
            expect(container.querySelector(`[id="${a.getAttribute("href")!.slice(1)}"]`), a.textContent!).not.toBeNull();
        }
        // 全部の場所が1回ずつ出て、構造化データと同じ順
        const hrefs = Array.from(container.querySelectorAll('[data-testid="spot-card"], [data-testid="spot-row"]'), (a) => a.getAttribute("href"));
        expect(hrefs).toEqual(view.cards.map((c) => `/spots/${c.slug}`));
        const ld = ldOf(container).find((x) => x["@type"] === "ItemList");
        expect(ld.itemListElement.map((x: { url?: string; item?: { url: string } }) => (x.url ?? x.item!.url).replace(/^https?:\/\/[^/]+/, ""))).toEqual(hrefs);
        // 県名は区切りにあるので、札の場所には書かない
        expect(screen.getAllByTestId("spot-card")[0].textContent).not.toContain("三重県 ");
    });

    it("🔴 頁の中のリンクは、行き先へフォーカスも移す（次の Tab で押した所まで引き戻さない）", () => {
        render(<SpotTopicPage view={seasonView("autumn", "kinki")!} eyebrow={{ ja: "季節", en: "Season" }} />);
        for (const a of [within(screen.getByTestId("spot-group-index")).getAllByRole("link")[2], screen.getAllByRole("link", { name: "県の一覧に戻る" })[1], screen.getAllByTestId("credit-link")[3]]) {
            a.addEventListener("click", (e) => e.preventDefault());
            fireEvent.click(a);
            expect(document.activeElement?.id).toBe(a.getAttribute("href")!.slice(1));
        }
    });

    it("札の写真の代替文は、台帳の文を今までどおり出す", () => {
        const view = countryView("fr")!;
        render(<SpotTopicPage view={view} eyebrow={{ ja: "国と地域", en: "Country" }} flag="fr" />);
        const first = view.cards.find((c) => c.cover)!;
        expect(first.cover!.alt).not.toBe("");
        expect(screen.getAllByTestId("spot-card")[0].querySelector("img")!.getAttribute("alt")).toBe(first.cover!.alt);
    });

    it("「撮り方のこつを添えています」は、全部の札にこつがある頁だけに出す", () => {
        const seen = { with: 0, without: 0 };
        for (const t of themeTopics()) {
            const view = themeView(t.categorySlug, themePath(t).split("/").pop()!)!;
            const all = view.cards.every((c) => c.tip);
            expect(view.lead!.join("").includes("撮り方のこつ"), view.heading).toBe(all);
            seen[all ? "with" : "without"]++;
        }
        expect(seen.with).toBeGreaterThan(0);
        expect(seen.without).toBeGreaterThan(0);
    });

    it("長い名前は、点の後ろとかっこの前で折れる（字は変えない）。後ろ読みの正規表現はブラウザ側に書かない", () => {
        const { container } = render(<p>{breakable("オペラ・ガルニエ（パレ＝ガルニエ）")}</p>);
        expect(container.innerHTML).toBe("<p>オペラ・<wbr>ガルニエ<wbr>（パレ＝<wbr>ガルニエ）</p>");
        expect(breakable("清水寺")).toBe("清水寺");
        for (const f of ["SpotList", "TopicSpots", "SpotIndexClient", "CountryTiles", "SpotPhotoParts"]) {
            const code = readFileSync(join(process.cwd(), `app/components/${f}.tsx`), "utf8").replace(/^\s*\/\/.*$/gm, "");
            expect(code, f).not.toMatch(/\(\?<[=!]/);
        }
    });

    it("区切りの多い頁（海外の秋）は、目次を右の細い欄に積まない（左が大きく空く）", () => {
        for (const [region, beside] of [["kinki", true], ["overseas", false]] as const) {
            const { unmount } = render(<SpotTopicPage view={seasonView("autumn", region)!} eyebrow={{ ja: "季節", en: "Season" }} />);
            expect(screen.getByTestId("spot-group-index").className.includes("lg:w-[388px]"), region).toBe(beside);
            unmount();
        }
    });

    it("国の頁: テーマは導入文の下、24か所のあとに「ほかの国と地域」と続きの道しるべ", () => {
        render(<SpotTopicPage view={countryView("fr")!} eyebrow={{ ja: "国と地域", en: "Country" }} flag="fr" />);
        const cards = screen.getAllByTestId("spot-card");
        const other = screen.getByTestId("other-countries");
        const after = (a: Element, b: Element) => Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
        expect(after(screen.getByRole("heading", { name: "フランスのテーマ" }), cards[0])).toBe(true);
        expect(after(cards[23], other)).toBe(true);
        expect(after(other, cards[24])).toBe(true);
        expect(screen.getByTestId("spots-continued").textContent).toContain("か所のうち25か所目から");
        expect(within(other).getByRole("link", { name: /すべての国と地域を見る/ }).getAttribute("href")).toBe("/spots/area/overseas");
    });

    it("海外の頁: 「出典」を押すと、畳んだ写真の出典が開く", async () => {
        render(await SpotAreaPage({ params: Promise.resolve({ area: "overseas" }) }));
        const fold = screen.getByTestId("country-photo-credits") as HTMLDetailsElement;
        expect(fold.open).toBe(false);
        fireEvent.click(screen.getAllByTestId("credit-link")[0]);
        expect(fold.open).toBe(true);
        // テーマは種類ごとの段。閉じた段のリンクも HTML にある
        const themes = screen.getByTestId("overseas-themes");
        const folds = themes.querySelectorAll("details");
        expect(folds.length).toBeGreaterThan(5);
        expect(Array.from(folds).filter((d) => d.open)).toHaveLength(1);
        expect(themes.querySelectorAll('a[href^="/spots/theme/"]').length).toBe(overseasView().related[1].links.length);
    });

    it("代表写真がないカードでもスポット名と詳細へのリンクを維持する", () => {
        const view = themeView("temples-shrines", "kyoto")!;
        const original = view.cards[0];
        const noCover = { ...original, cover: null };
        const { container } = render(<SpotTopicPage view={{ ...view, cards: [noCover] }} eyebrow={{ ja: "テーマ", en: "Theme" }} />);
        const link = container.querySelector('a[data-testid="spot-row"][href="/spots/' + original.slug + '"]');
        expect(link).not.toBeNull();
        expect(link!.textContent).toContain(original.name);
        expect(link!.querySelector("img")).toBeNull();
        expect(container.querySelector('[data-testid="photo-credits"]')).toBeNull();
    });

    it("🔴 `/spots/area/overseas` は国の一覧（スポットのカードを積まない）", async () => {
        const el = await SpotAreaPage({ params: Promise.resolve({ area: "overseas" }) });
        const { container } = render(el);
        expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("海外の観光スポット");
        // 2026-12-23: 国の札（写真と国旗）が並ぶ。スポットのカード（名前が h2）は積まない
        expect(container.querySelectorAll("a h2")).toHaveLength(0);
        expect(within(screen.getByTestId("country-tiles")).getAllByRole("heading", { level: 3 }).map((h) => h.textContent))
            .toEqual(["ヨーロッパ", "アジア", "北米と中南米", "オセアニア", "中東とアフリカ"]);
        const fr = container.querySelector('a[href="/spots/area/overseas/fr"]');
        expect(fr?.textContent).toContain(String(countryView("fr")!.cards.length));
        // 県の頁はこれまでどおりスポットの一覧
        render(await SpotAreaPage({ params: Promise.resolve({ area: "kyoto" }) }));
        expect(screen.getAllByRole("heading", { level: 1 }).map((h) => h.textContent)).toContain("京都府の観光スポット");
    });

    it("`/spots` から季節とテーマの頁へ張る", () => {
        const { container } = render(<SpotIndexPage />);
        // 役割と名前で探すと、数百本のリンク全部の名前を計算し、混んだ CI で 5 秒を超えた。行き先で引いて字を見る
        const autumn = screen.getByTestId("spots-topic-index").querySelector('a[href="/spots/season/autumn"]');
        expect(autumn?.textContent).toMatch(/^秋の観光スポット/);
        expect(container.querySelector('a[href="/spots/theme/temples-shrines/kyoto"]')).toBeTruthy();
    });
});

describe("英語表示・チップの当たり", () => {
    it("枠（パンくず・見出し・関連の見出し・チップ）は英語に切り替わる。導入文は日本語のまま", async () => {
        const ctx = await import("../../i18n/context");
        const spy = vi.spyOn(ctx, "useLocale").mockReturnValue({ locale: "en", labels: {} } as never);
        try {
            const view = themeView("temples-shrines", "kyoto")!;
            render(<SpotTopicPage view={view} eyebrow={{ ja: "テーマ", en: "Theme" }} />);
            expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Temples & shrines photo spots in Kyoto");
            const crumbs = within(screen.getByRole("navigation")).getAllByRole("link").map((a) => a.textContent);
            expect(crumbs).toEqual(["Home", "Photo spots", "Kyoto"]);
            expect(screen.getByRole("heading", { name: "Temples & shrines in other areas" })).toBeTruthy();
            expect(screen.getByText("Descriptions and place names are shown in Japanese.")).toBeTruthy();
            expect(screen.getByRole("heading", { name: "About this list" })).toBeTruthy();
            expect(screen.getByText(view.about!)).toBeTruthy();
        } finally {
            spy.mockRestore();
        }
    });

    it("チップは見た目 36px のまま、当たりを上下 4px 広げて 44px（行の隙間は 10px）", () => {
        render(<SpotTopicPage view={themeView("temples-shrines", "kyoto")!} eyebrow={{ ja: "テーマ", en: "Theme" }} />);
        const chip = screen.getByRole("link", { name: /^近畿地方（関西）の寺社/ });
        expect(chip.style.minHeight).toBe("36px");
        expect(chip.className).toContain("before:-inset-y-[4px]");
        expect(chip.className).toContain("relative");
        expect(chip.closest("ul")!.className).toContain("gap-y-2.5");
    });
});

describe("SpotsEntry（ホーム）", () => {
    const seasonal = {
        season: "autumn" as const, href: "/spots/season/autumn", total: 194,
        spots: [{
            slug: "a", name: "A寺", region: "京都府 京都市", src: "/images/spots/thumb/a.jpg", alt: "A寺",
            credit: { author: "Someone with a very long name indeed", license: "CC BY-SA 4.0", licenseUrl: "https://creativecommons.org/licenses/by-sa/4.0", sourceUrl: "https://commons.wikimedia.org/wiki/File:A.jpg" },
        }],
    };

    it("節の見出し（眉「今の季節」・明朝の題・右に「すべて」）のあとに、いまの季節のスポットを写真つきで並べる", () => {
        render(<SpotsEntry locale="ja" seasonal={seasonal} />);
        const sec = within(screen.getByTestId("home-season-spots"));
        expect(sec.getByRole("heading").textContent).toBe("秋の観光スポット");
        expect(sec.getByText("今の季節")).toBeTruthy();
        expect(sec.getByRole("link", { name: /すべて/ }).getAttribute("href")).toBe("/spots/season/autumn");
        const card = sec.getByRole("link", { name: /A寺/ });
        expect(card.getAttribute("href")).toBe("/spots/a");
        expect(card.querySelector("img")?.getAttribute("src")).toBe("/images/spots/thumb/a.jpg");
        // 札に出すのは県だけ（案の札と同じ）
        expect(within(card).getByText("京都府")).toBeTruthy();
        // 出典は節の下に、折り畳まずに出す。観光スポットの名前、作者、ライセンス（文面へのリンク）、元のファイル
        const credits = sec.getByTestId("home-season-credits");
        expect(credits.closest("details")).toBeNull();
        expect(credits.textContent).toContain("A寺");
        expect(credits.textContent).toContain("Someone with a very long name indeed");
        expect(within(credits).getByRole("link", { name: /CC BY-SA 4\.0/ }).getAttribute("href")).toBe("https://creativecommons.org/licenses/by-sa/4.0");
        expect(within(credits).getByRole("link", { name: /Commons/ }).getAttribute("href")).toBe("https://commons.wikimedia.org/wiki/File:A.jpg");
        expect(credits.closest("a")).toBeNull();
    });

    it("ログイン後の写真の列（column）でも同じ札と出典を出す", () => {
        render(<SpotsEntry locale="ja" seasonal={seasonal} layout="column" />);
        const sec = within(screen.getByTestId("home-season-spots"));
        expect(sec.getByRole("link", { name: /A寺/ }).getAttribute("href")).toBe("/spots/a");
        expect(sec.getByTestId("home-season-credits").textContent).toContain("Someone with a very long name indeed");
    });

    it("選べるスポットが無ければ何も出さない", () => {
        const { container } = render(<SpotsEntry locale="ja" seasonal={null} />);
        expect(container.innerHTML).toBe("");
    });
});

describe("スポットの頁 → 切り口の頁", () => {
    const SPOT: Spot = {
        spotId: "sp_kinkaku0001", slug: "kinkakuji", name: "鹿苑寺（金閣寺）", summary: "あ".repeat(40),
        region: { country: "日本", prefecture: "京都府", city: "京都市" }, coords: { lat: 35.04, lng: 135.73 },
        status: "published", verifiedBy: "運営", verifiedAt: "2026-09-23",
        createdAt: "2026-09-23T00:00:00.000Z", updatedAt: "2026-09-23T00:00:00.000Z",
    };

    it("載っている一覧へのチップを出す（無ければ節ごと出さない）", () => {
        const topics = [{ href: "/spots/theme/temples-shrines/kyoto", label: "京都府の寺社の観光スポット", count: 14 }];
        const { unmount } = render(<ToastProvider><SpotGuideClient spot={SPOT} photos={[]} nearby={[]} locationPath={null} topics={topics} /></ToastProvider>);
        const sec = within(screen.getByTestId("spot-topics"));
        expect(sec.getByRole("heading").textContent).toBe("この観光スポットが載っている一覧");
        expect(sec.getByRole("link", { name: /京都府の寺社の観光スポット/ }).getAttribute("href")).toBe("/spots/theme/temples-shrines/kyoto");
        unmount();
        render(<ToastProvider><SpotGuideClient spot={SPOT} photos={[]} nearby={[]} locationPath={null} /></ToastProvider>);
        expect(screen.queryByTestId("spot-topics")).toBeNull();
    });

    it("🔴 海外のスポットは パンくずに国を入れ、「すべて見る」は国の頁へ（国の一覧の頁へ飛ばさない）", async () => {
        const { SPOTS } = await import("@/lib/data/spots");
        const { spotCountryRef } = await import("@/lib/data/spotTopics");
        const { spotBreadcrumb } = await import("@/lib/data/spotSeo");
        const fr = SPOTS.find((x) => x.region?.country === "フランス" && x.status === "published")!;
        const country = spotCountryRef(fr)!;
        expect(country).toEqual({ href: "/spots/area/overseas/fr", name: "フランス", nameEn: "France" });
        expect(spotBreadcrumb(fr, { slug: "overseas", name: "海外", nameEn: "Outside Japan" } as never, country).map((c) => c.name))
            .toEqual(["ホーム", "観光スポット", "海外", "フランス", fr.name]);
        const OVERSEAS: Spot = { ...SPOT, region: { country: "フランス", prefecture: "イル・ド・フランス" } };
        render(<ToastProvider><SpotGuideClient spot={OVERSEAS} photos={[]} nearby={[]} locationPath={null}
            area={{ slug: "overseas", name: "海外", nameEn: "Outside Japan" }} country={country}
            sameArea={{ label: "フランス", spots: [{ slug: "x", name: "X", region: "パリ" } as never] }} /></ToastProvider>);
        const crumbs = within(screen.getByRole("navigation", { name: "パンくずリスト" })).getAllByRole("link").map((a) => a.getAttribute("href"));
        expect(crumbs).toEqual(["/", "/spots", "/spots/area/overseas", "/spots/area/overseas/fr"]);
        expect(screen.getByRole("link", { name: /フランスの観光スポットをすべて見る/ }).getAttribute("href")).toBe("/spots/area/overseas/fr");
        expect(screen.queryByRole("link", { name: /海外の観光スポットをすべて見る/ })).toBeNull();
    });
});

/**
 * **撮影スポットの一覧・県・季節・テーマの頁の字と節**（2026-10-31 束 2 P1〜P5・iOS の字の段 Display 32／節の見出し 22）。
 * どれも直しを戻すと落ちる
 */
describe("観光スポットの一覧の頁の字と節（束 2）", () => {
    it("P1・P3 切り口の頁: 題は明朝 スマホ32・PC40、関連の節は明朝 22、導入文は 15", () => {
        const view = themeView("temples-shrines", "kyoto")!;
        render(<SpotTopicPage view={view} eyebrow={{ ja: "テーマ", en: "Theme" }} />);
        const h1 = screen.getByRole("heading", { level: 1 });
        expect(h1.className).toContain("text-[32px]");
        expect(h1.className).toContain("lg:text-[40px]");
        expect(screen.getByTestId("topic-lead").style.fontSize).toBe("15px");
        if (view.related.length > 0) {
            const h2 = screen.getByRole("heading", { level: 2, name: view.related[0].heading });
            expect(h2.style.fontSize).toBe("22px");
        }
    });

    it("P4 札の写真は 3:2、名前は明朝 17。写真の上には何も置かない", () => {
        render(<SpotTopicPage view={themeView("temples-shrines", "kyoto")!} eyebrow={{ ja: "テーマ", en: "Theme" }} />);
        const card = screen.getAllByTestId("spot-card")[0];
        const frame = card.querySelector("img")!.parentElement!;
        expect(frame.className).toContain("aspect-[3/2]");
        expect(frame.textContent).toBe("");
        expect((card.querySelector("h2.font-serif") as HTMLElement).style.fontSize).toBe("17px");
    });

    // 2026-11-11（#527）: スポットの名前は見出し（h2）。h1 の下に段を飛ばさない
    it("カードのスポット名は h2（切り口の頁・県の頁）", async () => {
        const view = themeView("temples-shrines", "kyoto")!;
        const { unmount } = render(<SpotTopicPage view={view} eyebrow={{ ja: "テーマ", en: "Theme" }} />);
        // 写真の無い所の行は「写真がまだ無い観光スポット」（h2）の下なので h3
        const names = (level: number) => screen.queryAllByRole("heading", { level }).map((h) => h.textContent);
        const [h2, h3] = [names(2), names(3)];
        for (const c of view.cards) expect(c.cover ? h2 : h3, c.name).toContain(c.name);
        unmount();
        const el = await SpotAreaPage({ params: Promise.resolve({ area: "kyoto" }) });
        const { container } = render(el);
        const cards = container.querySelectorAll('[data-testid="spot-card"]');
        expect(cards.length).toBeGreaterThan(10);
        for (const a of cards) expect(a.querySelector("h2")?.textContent, a.getAttribute("href") ?? "").toBeTruthy();
    });

    it("県の頁は題の下に、その県の台帳から数えた導入文と件数を出す（#527）", async () => {
        const { areaIntro } = await import("@/lib/data/spotTopics");
        const { visibleSpotsInArea } = await import("@/lib/data/spotLink");
        const intro = areaIntro(visibleSpotsInArea("kyoto"));
        expect(intro).toContain("京都府の観光スポットは");
        render(await SpotAreaPage({ params: Promise.resolve({ area: "kyoto" }) }));
        expect(screen.getByText(intro).style.fontSize).toBe("15px");
        expect(screen.getByTestId("spots-count").textContent).toMatch(new RegExp(`^全部で${visibleSpotsInArea("kyoto").length}か所(。写真が|$)`));
    });

    it("P1・P3 県の頁: 題は明朝 32。頭の「← 観光スポットをさがす」は出さない（2026-11-11 owner）", async () => {
        const el = await SpotAreaPage({ params: Promise.resolve({ area: "kyoto" }) });
        render(el);
        expect(screen.getByRole("heading", { level: 1 }).className).toContain("text-[32px]");
        expect(screen.queryByTestId("spots-back")).toBeNull();
        expect(screen.queryByText("← 観光スポットをさがす")).toBeNull();
    });

    // 2026-11-10 案A: 季節・テーマなどの切り口は「季節やテーマで探す」の節の開け閉めの段に畳んだ
    it("P1・P3 入口（/spots）: 題は明朝 スマホ32・PC40、地方・今の季節・季節やテーマ・写真の出典の節は明朝 22", () => {
        render(SpotIndexPage());
        expect(screen.getByRole("heading", { level: 1 }).className).toContain("text-[32px]");
        for (const name of [/^近畿/, /の観光スポット\s*[\d,]+か所$/, "季節やテーマで探す", /^写真の出典/]) {
            expect(screen.getByRole("heading", { level: 2, name }).style.fontSize, String(name)).toBe("22px");
        }
    });
});
