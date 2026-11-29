import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { render, act } from "@testing-library/react";

/**
 * **サイトの CSS は名前を変えない `/styles/site.css` を layout から `<link>` で読む**（2026-11-29 判断）。
 *
 * 新しい class を足しても、頁の HTML は変わらない（HTML に入る CSS の名前が変わらない）ことと、
 * 開いたままのタブが頁を切り替えたとき、配っている CSS が新しければ足すこと（`SiteCssRefresh`）を見る。
 */

vi.mock("next/font/google", () => ({
    Shippori_Mincho_B1: () => ({ variable: "--font-mincho" }),
    Yusei_Magic: () => ({ variable: "--font-marker" }),
    Yomogi: () => ({ variable: "--font-scribble" }),
}));

let pathname = "/";
vi.mock("next/navigation", () => ({
    usePathname: () => pathname,
    useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn(), back: vi.fn() }),
    useSearchParams: () => new URLSearchParams(),
    notFound: () => { throw new Error("notFound"); },
}));

describe("layout の CSS の読み方", () => {
    afterEach(() => { vi.unstubAllEnvs(); vi.resetModules(); });

    /** 本番のビルドと同じ `NODE_ENV` で layout を読み、`<head>` を描く */
    async function productionHead() {
        vi.stubEnv("NODE_ENV", "production");
        vi.resetModules();
        const { default: RootLayout } = await import("../layout");
        const html = renderToStaticMarkup(RootLayout({ children: null }));
        return html.slice(0, html.indexOf("</head>"));
    }

    // 新しい class を足すと変わるのは CSS の中身だけ。HTML に入るのは変わらない名前だけなので、HTML は変わらない
    // （CSS のファイルがビルドIDの指紋に入らないことは `scripts/__tests__/stableBuildId.test.ts` が見る）
    it("本番では /styles/site.css を head で読み（React の先読みのすぐあと。頁ごとの CSS の塊はこれより前に入る）、中身の指紋の付いた CSS の名前を HTML に入れない", async () => {
        const head = await productionHead();
        // 先頭にあるのは React が上げる先読み（ロゴ）だけで、その次がサイトの CSS
        expect(head).toMatch(/^<html[^>]*><head>(<link rel="preload"[^>]*\/>)*<link rel="stylesheet" href="\/styles\/site\.css"\/>/);
        expect(head.match(/rel="stylesheet"/g)).toHaveLength(1);
        expect(head).not.toMatch(/_next\/static\/[^"]*\.css/);
    });

    it("開発中（next dev）は今までどおり globals.css を読み込み、/styles/site.css は出さない", async () => {
        vi.stubEnv("NODE_ENV", "development");
        vi.resetModules();
        const { default: RootLayout } = await import("../layout");
        const html = renderToStaticMarkup(RootLayout({ children: null }));
        expect(html).not.toContain("/styles/site.css");
    });
});

describe("SiteCssRefresh（開いたままのタブの CSS を新しくする）", () => {
    const fetchMock = vi.fn();
    let now = 1_000_000;

    /** 読み込んである CSS の版（`:root` の変数）を、印を持つ `<style>` で立てる */
    function applyVersion(v: string) {
        const style = document.createElement("style");
        style.textContent = `:root{--jp-site-css:"${v}"}`;
        document.head.appendChild(style);
    }

    beforeEach(() => {
        document.head.innerHTML = "";
        pathname = "/";
        now = 1_000_000;
        vi.spyOn(Date, "now").mockImplementation(() => now);
        fetchMock.mockReset();
        vi.stubGlobal("fetch", fetchMock);
    });
    afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

    async function mount() {
        const { default: SiteCssRefresh } = await import("../components/SiteCssRefresh");
        const view = render(<SiteCssRefresh />);
        const navigate = async (to: string, after: number) => {
            now += after;
            pathname = to;
            await act(async () => { view.rerender(<SiteCssRefresh />); });
            await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
        };
        return { navigate };
    }
    const added = () => Array.from(document.querySelectorAll<HTMLLinkElement>("link[data-site-css-refresh]"));

    it("最初の表示では確かめない（HTML と一緒に今の CSS を読んでいる）", async () => {
        applyVersion("aaaaaaaaaaaaaaaa");
        await mount();
        expect(fetchMock).not.toHaveBeenCalled();
    });

    it("頁を切り替えて、配っている CSS の版が違えば、新しい CSS を足す", async () => {
        applyVersion("aaaaaaaaaaaaaaaa");
        fetchMock.mockResolvedValue(new Response(`.x{}:root{--jp-site-css:"bbbbbbbbbbbbbbbb"}`, { status: 200 }));
        const { navigate } = await mount();
        await navigate("/spots/a", 61_000);
        expect(fetchMock).toHaveBeenCalledWith("/styles/site.css", { cache: "no-cache" });
        expect(added().map((l) => l.getAttribute("href"))).toEqual(["/styles/site.css?v=bbbbbbbbbbbbbbbb"]);
    });

    it("頁の中のリンクを押し始めた時点で確かめる（新しい頁が描かれる前に新しい CSS を取りに行く）", async () => {
        applyVersion("aaaaaaaaaaaaaaaa");
        fetchMock.mockResolvedValue(new Response(`:root{--jp-site-css:"bbbbbbbbbbbbbbbb"}`, { status: 200 }));
        await mount();
        const link = (href: string) => {
            const a = document.createElement("a");
            a.href = href;
            a.innerHTML = "<span>行き先</span>";
            document.body.appendChild(a);
            return a.firstElementChild!;
        };
        now += 61_000;
        // 同じ頁・ほかのサイトへのリンクでは聞かない
        link("/").dispatchEvent(new Event("pointerdown", { bubbles: true }));
        link("https://example.com/x").dispatchEvent(new Event("pointerdown", { bubbles: true }));
        expect(fetchMock).not.toHaveBeenCalled();
        // 別の頁へのリンク（中の字を押しても）。URL はまだ変わっていない
        await act(async () => {
            link("/spots/a").dispatchEvent(new Event("pointerdown", { bubbles: true }));
            await new Promise((r) => setTimeout(r, 0));
        });
        expect(fetchMock).toHaveBeenCalledTimes(1);
        expect(added().map((l) => l.getAttribute("href"))).toEqual(["/styles/site.css?v=bbbbbbbbbbbbbbbb"]);
        document.body.innerHTML = "";
    });

    it("版が同じなら何も足さない", async () => {
        applyVersion("aaaaaaaaaaaaaaaa");
        fetchMock.mockResolvedValue(new Response(`:root{--jp-site-css:"aaaaaaaaaaaaaaaa"}`, { status: 200 }));
        const { navigate } = await mount();
        await navigate("/spots/a", 61_000);
        expect(fetchMock).toHaveBeenCalledTimes(1);
        expect(added()).toHaveLength(0);
    });

    it("前に確かめてから60秒たつまでは、切り替えても配信元に聞かない（要求の料金を増やさない）", async () => {
        applyVersion("aaaaaaaaaaaaaaaa");
        fetchMock.mockResolvedValue(new Response(`:root{--jp-site-css:"aaaaaaaaaaaaaaaa"}`, { status: 200 }));
        const { navigate } = await mount();
        await navigate("/a", 30_000);
        expect(fetchMock).not.toHaveBeenCalled();
        await navigate("/b", 31_000);
        expect(fetchMock).toHaveBeenCalledTimes(1);
        await navigate("/c", 10_000);
        expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it("読み込んである CSS に版の印が無い（開発中など）なら、聞かない", async () => {
        const { navigate } = await mount();
        await navigate("/spots/a", 61_000);
        expect(fetchMock).not.toHaveBeenCalled();
    });

    it("確かめに失敗しても、今の CSS のまま（何も足さない・投げない）", async () => {
        applyVersion("aaaaaaaaaaaaaaaa");
        fetchMock.mockRejectedValue(new TypeError("offline"));
        const { navigate } = await mount();
        await navigate("/spots/a", 61_000);
        expect(added()).toHaveLength(0);
    });
});
