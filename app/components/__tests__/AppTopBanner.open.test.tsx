import React from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, act, cleanup } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

// 2026-12-16（札 journey.photo-ios#545 の第2段・デザインの頁25 案1）: アプリで開ける頁では、
// 上の帯とヘッダーの「アプリ」が App Store ではなくアプリの同じ画面へ飛ぶ。
// テストのホストは本番ではないので、開く先は差し替えて確かめる（道の作り方は openInApp.test.tsx）
const OPEN = "https://www.journey-photo.com/photo/abc?app=save";
let openHref = OPEN;
vi.mock("../../i18n/context", () => ({ useLocale: () => ({ locale: "ja", labels: {} }) }));
vi.mock("../openInApp", () => ({ useAppOpenHereHref: () => openHref }));

const AppTopBanner = (await import("../AppTopBanner")).default;
const HeaderAppLink = (await import("../HeaderAppLink")).default;
const { UA } = await import("../../../lib/utils/__tests__/appBannerUA");

const gtag = vi.fn();
const clicks = () => gtag.mock.calls.filter((c) => c[1] === "app_store_click").map((c) => c[2]);
let uaSpy: ReturnType<typeof vi.spyOn> | undefined;
const mount = async (ui: React.ReactElement) => {
    render(ui);
    await act(async () => { await new Promise((res) => requestAnimationFrame(() => res(null))); });
};

beforeEach(() => {
    openHref = OPEN;
    gtag.mockReset();
    sessionStorage.clear();
    localStorage.clear();
    (window as unknown as { gtag?: unknown }).gtag = gtag;
    uaSpy = vi.spyOn(window.navigator, "userAgent", "get").mockReturnValue(UA.chrome);
    Object.defineProperty(window.navigator, "maxTouchPoints", { value: 5, configurable: true });
});
afterEach(() => {
    cleanup();
    uaSpy?.mockRestore();
    document.documentElement.style.removeProperty("--app-banner-h");
});

describe("アプリで開ける頁", () => {
    it("上の帯は「開く」で、アプリの同じ画面へ", async () => {
        await mount(<AppTopBanner />);
        const link = screen.getByRole("link", { name: "アプリで開く" });
        expect(link.textContent).toBe("開く");
        expect(link.getAttribute("href")).toBe(OPEN);
        link.addEventListener("click", (e) => e.preventDefault());
        await userEvent.setup().click(link);
        expect(clicks()).toEqual([expect.objectContaining({ placement: "top_banner_open" })]);
    });

    it("一言: 観光スポットの頁は、その頁でできること。ほかの頁は今の文", async () => {
        openHref = "https://www.journey-photo.com/spots/abukumado?app=save";
        await mount(<AppTopBanner />);
        expect(screen.getByTestId("app-top-banner").textContent).toContain("写真を重ねて撮れます");
        cleanup();
        openHref = "https://www.journey-photo.com/photo/abc?app=save";
        await mount(<AppTopBanner />);
        expect(screen.getByTestId("app-top-banner").textContent).toContain("旅先でも、アプリで。");
    });

    it("ヘッダーの「アプリ」もアプリの同じ画面へ（文字は「アプリ」のまま）", async () => {
        await mount(<HeaderAppLink />);
        const link = screen.getByTestId("header-app");
        expect(link.textContent).toBe("アプリ");
        expect(link.getAttribute("aria-label")).toBe("アプリで開く");
        expect(link.getAttribute("href")).toBe(OPEN);
        link.addEventListener("click", (e) => e.preventDefault());
        await userEvent.setup().click(link);
        expect(clicks()).toEqual([expect.objectContaining({ placement: "header_open" })]);
    });

    it("開けない頁では、今までどおり App Store へ「入手」", async () => {
        openHref = "";
        await mount(<><AppTopBanner /><HeaderAppLink /></>);
        expect(screen.getByRole("link", { name: "App Storeで入手" }).textContent).toBe("入手");
        expect(screen.getByTestId("header-app").getAttribute("href")).toBe("https://apps.apple.com/jp/app/id6814335283");
    });
});
