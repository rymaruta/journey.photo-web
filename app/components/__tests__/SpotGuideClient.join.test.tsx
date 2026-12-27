import React from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, within, waitFor, fireEvent } from "@testing-library/react";
import { ToastProvider } from "../../../lib/hooks/useToast";
import type { Spot } from "@/lib/data/spots";
import type { Photo } from "@/lib/data/photos";

/**
 * 観光スポットの頁の投稿の誘いに、Apple・Google ですぐ登録する形が入っていること（2026-11-29 判断・`SpotPostJoin`）。
 * 写真が0枚の誘いの札の中と、写真がある頁の一覧の下の両方。部品の動きは `SpotPostJoin.test.tsx` が見る
 */
const json = (body: unknown) => ({ ok: true, status: 200, json: async () => body }) as unknown as Response;
vi.mock("../../auth/context", () => ({ useAuth: () => ({ isAuthenticated: false, loading: false, loginWithTicket: vi.fn() }) }));
vi.mock("../../i18n/context", () => ({ useLocale: () => ({ locale: "ja", labels: {} }) }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("../../../lib/utils/api", async (orig) => ({
    ...(await orig<typeof import("../../../lib/utils/api")>()),
    userFetch: vi.fn(async () => json({ slugs: [] })),
    userPublicFetch: vi.fn(async (path: string) => json(
        path === "/auth/apple/status" ? { available: true, webClientId: "com.journeyphoto.web" } : { available: false },
    )),
}));
vi.mock("../../../lib/auth/federated", async (orig) => ({
    ...(await orig<typeof import("../../../lib/auth/federated")>()),
    loadScript: () => Promise.resolve(),
}));
vi.mock("../GalleryGrid", () => ({ default: () => <div data-testid="grid" /> }));

import SpotGuideClient from "../SpotGuideClient";

const SPOT: Spot = {
    spotId: "sp_92dc681b0f47",
    slug: "ginzan-onsen",
    name: "銀山温泉",
    summary: "あ".repeat(40),
    region: { country: "日本", prefecture: "山形県", city: "尾花沢市" },
    coords: { lat: 38.58, lng: 140.53 },
    highlights: ["木造多層の旅館"],
    officialWebsiteUrl: "https://example.example/",
    status: "published",
    verifiedBy: "運営",
    verifiedAt: "2026-09-23",
    createdAt: "2026-09-23T00:00:00.000Z",
    updatedAt: "2026-09-23T00:00:00.000Z",
};

const realIO = window.IntersectionObserver;
class NearIO {
    constructor(private cb: (e: Array<{ isIntersecting: boolean }>) => void, private opts?: { rootMargin?: string }) {}
    observe() { if (this.opts?.rootMargin === "600px 0px") this.cb([{ isIntersecting: true }]); }
    unobserve() {}
    disconnect() {}
    takeRecords() { return []; }
}
beforeEach(() => {
    localStorage.clear();
    window.history.replaceState(null, "", "/spots/ginzan-onsen");
    (window as unknown as { IntersectionObserver: unknown }).IntersectionObserver = NearIO;
    (window as unknown as { AppleID: unknown }).AppleID = { auth: { init: () => {}, signIn: async () => ({}) } };
});
afterEach(() => {
    (window as unknown as { IntersectionObserver: unknown }).IntersectionObserver = realIO;
    delete (window as unknown as { AppleID?: unknown }).AppleID;
});

const view = (photos: Photo[] = []) => render(
    <ToastProvider>
        <SpotGuideClient spot={SPOT} photos={photos} nearby={[]} locationPath={null} />
    </ToastProvider>,
);

describe("観光スポットの頁の投稿の誘い（未ログイン）", () => {
    // 2026-12-02 判断: 0枚の行は説明のすぐ下（最初の画面の中）にあるので、読み込みのあとに差し替えない。押したら行の下へ段を開く
    it("🔴 写真が0枚: 「まだ写真がありません ｜ 最初の1枚を投稿する」の札は崩さず、押すと札の中の下に「Apple で続ける」とメールの道", async () => {
        view();
        const invite = screen.getByTestId("spot-photos-invite");
        await waitFor(() => expect(within(invite).getByTestId("spot-post-join").querySelector("button")).toBeTruthy());
        const panel = within(invite).getByTestId("spot-post-join-panel");
        // 設定を読み終えても、行はそのまま・段は見せない（高さ 0 で隠す）
        expect(panel.dataset.open).toBeUndefined();
        expect(panel.hasAttribute("inert")).toBe(true);
        const link = within(invite).getByRole("link", { name: "最初の1枚を投稿する" });
        expect(within(invite).getByText("まだ写真がありません")).toBeTruthy();
        // 出せる宛先が届くと、行のボタンが「開く」ボタンとして名乗る（それまで待つ）
        await waitFor(() => expect(link.getAttribute("aria-expanded")).toBe("false"));
        fireEvent.click(link);
        expect(panel.dataset.open).toBe("true");
        expect(within(invite).getByRole("button", { name: "Apple で続ける" })).toBeTruthy();
        expect(within(invite).getByRole("link", { name: "メールアドレスで登録する" }).getAttribute("href"))
            .toBe(`/signup?next=${encodeURIComponent("/user/upload?spot=ginzan-onsen")}&via=upload`);
        expect(within(invite).getByRole("link", { name: "ログインする" }).getAttribute("href"))
            .toBe(`/login?next=${encodeURIComponent("/user/upload?spot=ginzan-onsen")}&via=upload`);
        // 行のボタンは消えない
        expect(within(invite).getByRole("link", { name: "最初の1枚を投稿する" })).toBe(link);
    });

    it("写真がある頁: 一覧の下に同じ形", async () => {
        view([{ id: "p1", src: "/uploads/a.jpg", title: "a", spotId: SPOT.spotId } as Photo]);
        expect(await screen.findByRole("button", { name: "Apple で続ける" })).toBeTruthy();
        expect(screen.queryByRole("link", { name: "写真を投稿する" })).toBeNull();
    });
});
