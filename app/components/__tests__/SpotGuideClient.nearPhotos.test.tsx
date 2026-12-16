import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import { ToastProvider } from "../../../lib/hooks/useToast";
import type { Spot } from "@/lib/data/spots";
import type { Photo } from "@/lib/data/photos";

/**
 * 観光スポットの頁の「この近くで撮られた写真」（2026-12-16・デザインの板 頁25 の案5）。
 * 写真は GalleryGrid（持ち主の頁を開くだけの並び）で出し、無ければ節ごと出さない。
 */
vi.mock("../../auth/context", () => ({ useAuth: () => ({ isAuthenticated: false, loading: false }) }));
vi.mock("../../i18n/context", () => ({ useLocale: () => ({ locale: "ja", labels: {} }) }));
vi.mock("../../../lib/utils/api", () => ({ userFetch: vi.fn(async () => ({ ok: true, json: async () => ({ slugs: [] }) })) }));
vi.mock("../GalleryGrid", () => ({
    default: ({ photos }: { photos: Photo[] }) => <div data-testid="grid" data-count={photos.length} />,
}));

import SpotGuideClient from "../SpotGuideClient";

const SPOT: Spot = {
    spotId: "sp_000000000002",
    slug: "test-near-photos",
    name: "テストの寺",
    summary: "あ".repeat(40),
    region: { country: "日本", prefecture: "京都府", city: "京都市" },
    coords: { lat: 35.04, lng: 135.73 },
    highlights: ["庭"],
    officialWebsiteUrl: "https://example.example/",
    status: "published",
    verifiedBy: "運営",
    verifiedAt: "2026-10-31",
    createdAt: "2026-10-31T00:00:00.000Z",
    updatedAt: "2026-10-31T00:00:00.000Z",
};
const near = [
    { id: "n1", src: "https://cdn.example.com/n1.webp", title: "近くの1枚" },
    { id: "n2", src: "https://cdn.example.com/n2.webp", title: "近くの2枚" },
] as Photo[];

beforeEach(() => {
    window.history.replaceState(null, "", "/spots/test-near-photos");
});

describe("観光スポットの頁: この近くで撮られた写真", () => {
    it("近くの写真があれば見出しつきで並べる", () => {
        render(
            <ToastProvider>
                <SpotGuideClient spot={SPOT} photos={[]} nearby={[]} nearPhotos={near} locationPath={null} />
            </ToastProvider>,
        );
        const box = screen.getByTestId("spot-near-photos");
        expect(box.textContent).toContain("この近くで撮られた写真");
        expect(box.querySelector("[data-testid='grid']")?.getAttribute("data-count")).toBe("2");
    });

    it("近くの写真が無ければ節を出さない", () => {
        render(
            <ToastProvider>
                <SpotGuideClient spot={SPOT} photos={[]} nearby={[]} locationPath={null} />
            </ToastProvider>,
        );
        expect(screen.queryByTestId("spot-near-photos")).toBeNull();
    });
});

// 配線: 頁が近くの写真を組んで渡す
describe("観光スポットの頁が、近くの写真を渡す", () => {
    it("SpotGuidePage は photosNearPoint の結果を nearPhotos に渡す", async () => {
        const fs = await import("node:fs");
        const src = fs.readFileSync(`${__dirname}/../SpotGuidePage.tsx`, "utf8");
        expect(src).toMatch(/photosNearPoint\(/);
        expect(src).toMatch(/nearPhotos=\{nearPhotos\.map\(slimForGrid\)\}/);
    });
});
