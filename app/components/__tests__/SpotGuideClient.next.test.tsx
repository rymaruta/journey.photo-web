import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, within } from "@testing-library/react";
import { ToastProvider } from "../../../lib/hooks/useToast";
import type { Spot } from "@/lib/data/spots";

/**
 * 撮影スポット詳細の「次へ」（2026-11-09 owner「任せる」・デザイナーの提案書の案C）。
 *
 *  - 県・近く・季節の一覧への文字リンクとアプリの札が、説明文（summary）のすぐ下（行動3つの下）にある
 *  - **リンクの集合は従来と同じ（増えない）。** 従来の頁の `href` の集合は、この変更の前の部品を同じ材料で描いて
 *    取った値を `BASELINE_HREFS` に固定してある
 *  - 元の置き場（右の柱）から**移した**ので、国・テーマ・季節の一覧と「すべて見る」は1頁に1回だけ
 *  - パンくずは押せる高さ（44px）
 *  - `nav_click`（area=spot_next）と `app_store_click`（placement=spot_detail）
 *  - 禁止語（「撮りどき」「この場所」「注目スポット」）を新しい文に使わない
 */
const auth = vi.hoisted(() => ({ isAuthenticated: true, loading: false }));
vi.mock("../../auth/context", () => ({ useAuth: () => auth }));
vi.mock("../../i18n/context", () => ({ useLocale: () => ({ locale: "ja", labels: {} }) }));
vi.mock("../../../lib/utils/api", () => ({ userFetch: vi.fn(async () => ({ ok: true, json: async () => ({ slugs: [] }) })) }));
vi.mock("../GalleryGrid", () => ({ default: () => <div data-testid="grid" /> }));

import SpotGuideClient from "../SpotGuideClient";

const gtag = vi.fn();
beforeEach(() => {
    gtag.mockReset();
    sessionStorage.clear();
    (window as unknown as { gtag?: unknown }).gtag = gtag;
});
const events = (name: string) => gtag.mock.calls.filter((c) => c[1] === name).map((c) => c[2]);

const SPOT: Spot = {
    spotId: "sp_goryokaku",
    slug: "goryokaku",
    name: "五稜郭",
    summary: "江戸時代末期に築かれた星形の城郭。".repeat(2),
    description: "春は桜、冬は雪景色。",
    region: { country: "日本", prefecture: "北海道", city: "函館市" },
    coords: { lat: 41.79, lng: 140.75 },
    highlights: ["星形の堀"],
    status: "published",
    verifiedBy: "運営",
    verifiedAt: "2026-09-23",
    createdAt: "2026-09-23T00:00:00.000Z",
    updatedAt: "2026-09-23T00:00:00.000Z",
};
const AREA = { slug: "hokkaido", name: "北海道", nameEn: "Hokkaido" };
const NEARBY = [{ slug: "hakodate-yama", name: "函館山" }, { slug: "komagatake", name: "北海道駒ヶ岳" }];
const SAME = { label: "北海道", spots: [{ slug: "otaru-unga", name: "小樽運河" }] };
const TOPICS = [
    { href: "/spots/season/spring", label: "春の観光スポット", count: 120 },
    { href: "/spots/season/winter", label: "冬の観光スポット", count: 90 },
    { href: "/spots/theme/castle/hokkaido", label: "北海道の城", count: 4 },
];

const view = (props: Partial<React.ComponentProps<typeof SpotGuideClient>> = {}) => render(
    <ToastProvider>
        <SpotGuideClient spot={SPOT} photos={[]} nearby={NEARBY} sameArea={SAME} locationPath="/location/hakodate"
            pageUrl="https://journey-photo.com/spots/goryokaku" area={AREA} topics={TOPICS} {...props} />
    </ToastProvider>,
);

const hrefs = (root: ParentNode) => Array.from(root.querySelectorAll("a[href]")).map((a) => a.getAttribute("href")!);
const before = (a: Element, b: Element) => !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);

/**
 * 変更前の部品を同じ材料（上の SPOT・NEARBY・SAME・TOPICS・AREA）で描いて取った、頁の中のリンクの集合（重複を除き並べ替え）。
 * 変更前: 右の柱の「すべて見る」（県）と「この撮影スポットが載っている一覧」がここにあった。
 */
const BASELINE_HREFS: string[] = ["/", "/location/hakodate", "/map#14/41.79/140.75", "/spots", "/spots/area/hokkaido", "/spots/hakodate-yama", "/spots/komagatake", "/spots/otaru-unga", "/spots/season/spring", "/spots/season/winter", "/spots/theme/castle/hokkaido", "/user/upload"];

describe("観光スポット詳細の「次へ」", () => {
    it("説明文（summary）・行動3つ・みんなの写真の下で、魅力・近くの節より前にある", () => {
        const { container } = view();
        const next = screen.getByTestId("spot-next");
        const summary = screen.getByText(SPOT.summary!);
        const mapTile = screen.getByRole("link", { name: "地図で見る" });
        expect(before(summary, next)).toBe(true);
        expect(before(mapTile, next)).toBe(true);
        expect(before(container.querySelector("#spot-photos")!, next)).toBe(true);
        for (const id of ["spot-charm", "spot-nearby", "spot-same-area", "spot-map"]) {
            const el = container.querySelector(`#${id}`);
            expect(el, id).not.toBeNull();
            expect(before(next, el!), `${id} より前`).toBe(true);
        }
    });

    // 2026-12-02 判断（案の模型）: 基本情報 → 行動3つ → 説明 → みんなの写真 → 次へ → 本文の2段組
    it("兄弟の並びで見る: 基本情報 → 行動3つ → 説明（summary）→ みんなの写真 → 次へ → 本文の2段組（魅力・右の柱）", () => {
        const { container } = view({ photos: [{ id: "p1", src: "https://cdn/p1.jpg", title: "t" } as never] });
        const next = screen.getByTestId("spot-next");
        const siblings = Array.from(next.parentElement!.children);
        const i = siblings.indexOf(next);
        expect(siblings[i - 4].tagName).toBe("HEADER");
        expect(siblings[i - 4].textContent).not.toContain(SPOT.summary!);
        expect(siblings[i - 3].contains(screen.getByRole("link", { name: "地図で見る" }))).toBe(true);
        expect(siblings[i - 2].textContent).toBe(SPOT.summary!);
        expect(siblings[i - 1].contains(container.querySelector("#spot-photos"))).toBe(true);
        const grid = siblings[i + 1];
        for (const id of ["spot-charm", "spot-nearby"]) expect(grid.contains(container.querySelector(`#${id}`)), id).toBe(true);
    });

    it("県の一覧・近くの節への行き・季節などの一覧・アプリの札が、すべてこの中にある", () => {
        view();
        const next = screen.getByTestId("spot-next");
        expect(within(next).getByRole("link", { name: /北海道の観光スポットをすべて見る/ }).getAttribute("href")).toBe("/spots/area/hokkaido");
        expect(within(next).getByRole("link", { name: "近くの観光スポット" }).getAttribute("href")).toBe("#spot-nearby");
        for (const t of TOPICS) expect(within(next).getByRole("link", { name: new RegExp(t.label) }).getAttribute("href")).toBe(t.href);
        expect(within(next).getByTestId("app-install-card").getAttribute("data-placement")).toBe("spot_detail");
    });

    it("リンクの集合は従来と同じ（増えない・減らない）", () => {
        const { container } = view();
        // サイト内の URL だけ見る。外へ出る App Store のリンク（アプリの札）は新しい導線で、フッターの札からこちらへ移したもの
        const now = Array.from(new Set(hrefs(container).filter((h) => !h.startsWith("#") && !h.startsWith("http")))).sort();
        expect(now).toEqual(BASELINE_HREFS);
        // 2026-12-21（最高の案「新しい案」6）: 「ここへの経路」（Google マップ）を「次へ」に足した。座標のある頁だけ
        expect(hrefs(container).filter((h) => h.startsWith("http"))).toEqual([
            "https://www.google.com/maps/dir/?api=1&destination=41.79,140.75",
            "https://apps.apple.com/jp/app/id6814335283",
        ]);
    });

    it("移したものを複製しない: 季節などの一覧と県の「すべて見る」は頁に1回だけ", () => {
        const { container } = view();
        const all = hrefs(container);
        for (const t of TOPICS) expect(all.filter((h) => h === t.href), t.href).toHaveLength(1);
        expect(container.querySelectorAll('[data-testid="spot-topics"]')).toHaveLength(1);
        expect(screen.getAllByRole("link", { name: /北海道の観光スポットをすべて見る/ })).toHaveLength(1);
        expect(container.querySelectorAll('[data-testid="app-install-card"]')).toHaveLength(1);
    });

    it("近くの節の ID と、行の頁内リンクの行き先が一致する（空振りしない）", () => {
        const { container } = view();
        const target = within(screen.getByTestId("spot-next")).getByRole("link", { name: "近くの観光スポット" }).getAttribute("href")!.slice(1);
        expect(container.querySelector(`#${target}`)).not.toBeNull();
    });

    it("近くが無いときは近くの行を出さず、県も国も無いときは県の行を出さない（空の行を作らない）", () => {
        view({ nearby: [], area: null, country: null, topics: [], spot: { ...SPOT, coords: undefined } });
        const next = screen.getByTestId("spot-next");
        expect(within(next).queryAllByRole("link")).toHaveLength(1);   // アプリの札のボタンだけ（座標が無いので経路も無い）
        expect(screen.queryByTestId("spot-topics")).toBeNull();
    });

    // 2026-12-21（最高の案「新しい案」6・ひゃんさん「まかせる」）
    it("「ここへの経路」は Google マップの経路を新しいタブで開く。座標が無ければ出さない", () => {
        const { unmount } = view();
        const link = within(screen.getByTestId("spot-next")).getByTestId("spot-next-directions");
        expect(link.getAttribute("href")).toBe("https://www.google.com/maps/dir/?api=1&destination=41.79,140.75");
        expect(link.getAttribute("target")).toBe("_blank");
        expect(link.getAttribute("rel")).toContain("noopener");
        expect(link.getAttribute("aria-label")).toBe("ここへの経路（Google マップ）");
        unmount();
        view({ spot: { ...SPOT, coords: undefined } });
        expect(screen.queryByTestId("spot-next-directions")).toBeNull();
    });

    it("「アクセス、時間と料金」はアクセスの節へ飛ぶ。節が無い頁には出さない", () => {
        const { container, unmount } = view({ spot: { ...SPOT, address: "北海道函館市五稜郭町44" } });
        const row = within(screen.getByTestId("spot-next")).getByTestId("spot-next-access");
        expect(row.getAttribute("href")).toBe("#spot-access");
        expect(container.querySelector("#spot-access")).not.toBeNull();
        unmount();
        view();
        expect(screen.queryByTestId("spot-next-access")).toBeNull();
    });

    it("海外は国の一覧へ", () => {
        view({ area: { slug: "overseas", name: "海外", nameEn: "Outside Japan" }, country: { href: "/spots/area/overseas/fr", name: "フランス", nameEn: "France" } });
        expect(within(screen.getByTestId("spot-next")).getByRole("link", { name: /フランスの観光スポットをすべて見る/ }).getAttribute("href")).toBe("/spots/area/overseas/fr");
    });

    it("パンくずのリンクは押せる高さ（44px）", () => {
        view();
        const crumbs = within(screen.getByRole("navigation", { name: "パンくずリスト" })).getAllByRole("link");
        expect(crumbs.length).toBeGreaterThanOrEqual(3);
        for (const a of crumbs) expect(a.className).toContain("min-h-[44px]");
    });

    it("押すと nav_click（area=spot_next・dest）を送る。URL・slug は送らない", () => {
        view();
        const next = screen.getByTestId("spot-next");
        const stop = (e: Event) => e.preventDefault();
        next.addEventListener("click", stop);
        fireEvent.click(within(next).getByRole("link", { name: /北海道の観光スポットをすべて見る/ }));
        fireEvent.click(within(next).getByRole("link", { name: "近くの観光スポット" }));
        fireEvent.click(within(next).getByRole("link", { name: /春の観光スポット/ }));
        expect(events("nav_click")).toEqual([
            expect.objectContaining({ area: "spot_next", dest: "area" }),
            expect.objectContaining({ area: "spot_next", dest: "nearby" }),
            expect.objectContaining({ area: "spot_next", dest: "topic" }),
        ]);
        expect(JSON.stringify(gtag.mock.calls)).not.toMatch(/hokkaido|season|spring/);
    });

    it("アプリの札を押すと app_store_click（placement=spot_detail）", () => {
        view();
        const card = within(screen.getByTestId("spot-next")).getByTestId("app-install-card");
        const link = within(card).getByRole("link");
        link.addEventListener("click", (e) => e.preventDefault());
        fireEvent.click(link);
        expect(events("app_store_click")).toEqual([expect.objectContaining({ placement: "spot_detail" })]);
    });

    // 2026-11-29 判断（集客の計画の案4）: アプリの札はこの頁の強み（作例を重ねて撮るカメラ）を言い、iPhone は「アプリで開く」
    const SAMPLE = {
        src: "https://upload.wikimedia.org/wikipedia/commons/thumb/a/ab/A.jpg/1280px-A.jpg", width: 1280, height: 853,
        author: "Romain Pontida", license: "CC BY-SA 2.0", licenseUrl: "https://creativecommons.org/licenses/by-sa/2.0",
        sourceUrl: "https://commons.wikimedia.org/wiki/File:A.jpg", title: "A",
    };
    it("🔴 作例のある頁: アプリの札は「写真を重ねて、同じ構図で撮れます」（「作例」は出さない・2026-12-05）。作例の無い頁は今の文", () => {
        const { unmount } = view({ samples: [SAMPLE] });
        const card = within(screen.getByTestId("spot-next")).getByTestId("app-install-card");
        expect(card.textContent).toContain("アプリで撮る");
        expect(card.textContent).toContain("写真を重ねて、同じ構図で撮れます");
        expect(card.textContent).toContain("この観光スポットの写真を、アプリのカメラに薄く重ねます。行く前に、経路と時間も分かります。");
        expect(card.textContent).not.toContain("作例");
        expect(card.textContent).not.toContain("行きたい場所の保存と");
        // 作例の絵は札に載せない（作者とライセンスの表示は作例の節が持つ）
        expect(card.querySelector("img")!.getAttribute("src")).toBe("/logo-aperture.png");
        unmount();
        view();
        const plain = within(screen.getByTestId("spot-next")).getByTestId("app-install-card");
        expect(plain.textContent).toContain("行きたい場所の保存と、観光スポットの地図。");
        expect(plain.textContent).not.toContain("写真を重ねて");
    });

    it("🔴 iPhone で見ている人のボタンは「無料アプリで開く」（もう一方のホストのこの頁へ・同じタブ）。ほかは App Store", () => {
        const pc = view({ samples: [SAMPLE] });
        const store = within(screen.getByTestId("spot-next")).getByTestId("app-install-action");
        expect(store.textContent).toBe("App Storeで入手");
        expect(store.getAttribute("href")).toBe("https://apps.apple.com/jp/app/id6814335283");
        expect(store.getAttribute("target")).toBe("_blank");
        pc.unmount();
        const ua = vi.spyOn(window.navigator, "userAgent", "get").mockReturnValue("Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1");
        try {
            view({ samples: [SAMPLE] });
            const open = within(screen.getByTestId("spot-next")).getByTestId("app-install-action");
            expect(open.textContent).toBe("無料アプリで開く");
            // テストの頁のホストは本番ではないので、App Store へ直に（本番のホストは `appOpenHref` の試験が見る）
            expect(open.getAttribute("href")).toBe("https://apps.apple.com/jp/app/id6814335283");
            expect(open.getAttribute("target")).toBeNull();
            open.addEventListener("click", (e) => e.preventDefault());
            fireEvent.click(open);
            // アプリで開いた数は App Store へ直に行った数（spot_detail）と分ける
            expect(events("app_store_click")).toEqual([expect.objectContaining({ placement: "spot_open_app" })]);
        } finally { ua.mockRestore(); }
    });

    it("🔴 iPhone で同じ行き先のボタンを2つ並べない（頁の上の「アプリで保存」は出さず、札の「アプリで開く」だけ）", () => {
        const ua = vi.spyOn(window.navigator, "userAgent", "get").mockReturnValue("Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1");
        try {
            view({ samples: [SAMPLE] });
            expect(screen.queryByTestId("open-in-app")).toBeNull();
            expect(screen.queryByText("アプリで保存")).toBeNull();
            expect(screen.getAllByRole("link", { name: "無料アプリで開く" })).toHaveLength(1);
        } finally { ua.mockRestore(); }
    });

    it("新しい文に禁止語（撮りどき・この場所・注目スポット）を使わない", () => {
        view();
        const text = screen.getByTestId("spot-next").textContent!;
        for (const w of ["撮りどき", "この場所", "注目スポット"]) expect(text).not.toContain(w);
    });
});
