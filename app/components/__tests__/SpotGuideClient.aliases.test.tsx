import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import { ToastProvider } from "../../../lib/hooks/useToast";
import type { Spot } from "@/lib/data/spots";

/**
 * 「ほかの呼び名、関連する言葉」を頁の文に出す（2026-12-15）。
 * 台帳の別名は RSC には入っていたが、画面の文には無く、「清水の舞台」で調べても頁に当たらなかった
 */
const auth = vi.hoisted(() => ({ isAuthenticated: false, loading: false }));
vi.mock("../../auth/context", () => ({ useAuth: () => auth }));
vi.mock("../../i18n/context", () => ({ useLocale: () => ({ locale: "ja", labels: {} }) }));
const fetchMock = vi.hoisted(() => vi.fn());
vi.mock("../../../lib/utils/api", () => ({ userFetch: fetchMock }));
vi.mock("../GalleryGrid", () => ({ default: () => <div data-testid="grid" /> }));

import SpotGuideClient from "../SpotGuideClient";

const SPOT: Spot = {
    spotId: "sp_kiyomizu",
    slug: "kiyomizudera",
    name: "清水寺",
    summary: "京都市東山区にある寺院。",
    region: { country: "日本", prefecture: "京都府", city: "京都市" },
    coords: { lat: 34.99, lng: 135.78 },
    highlights: ["本堂の舞台"],
    aliases: ["音羽山 清水寺", "清水の舞台", "音羽の滝", "京都府"],
    status: "published",
    verifiedBy: "運営",
    verifiedAt: "2026-09-25",
    createdAt: "2026-09-24T00:00:00.000Z",
    updatedAt: "2026-09-24T00:00:00.000Z",
};

const view = (spot: Spot) => render(
    <ToastProvider>
        <SpotGuideClient spot={spot} photos={[]} nearby={[]} locationPath={null} />
    </ToastProvider>,
);

beforeEach(() => {
    fetchMock.mockReset();
    fetchMock.mockResolvedValue({ ok: true, json: async () => ({ slugs: [] }) });
});

describe("ほかの呼び名、関連する言葉", () => {
    it("選んだ語を「、」でつないで魅力の節に出す（空白入りの綴りと地名は出さない）", () => {
        view(SPOT);
        const line = screen.getByTestId("spot-aliases");
        expect(line.textContent).toBe("ほかの呼び名、関連する言葉: 清水の舞台、音羽の滝");
        expect(line.closest("section")?.getAttribute("aria-labelledby")).toBe("spot-charm");
        expect(line.textContent).not.toMatch(/[・·]/);
    });

    it("出す語が無ければ行ごと出さない", () => {
        view({ ...SPOT, aliases: ["京都府"] });
        expect(screen.queryByTestId("spot-aliases")).toBeNull();
    });
});
