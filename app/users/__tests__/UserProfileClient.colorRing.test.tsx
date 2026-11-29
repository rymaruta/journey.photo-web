import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";

// **顔の周りのプロフィールの色の輪**（2026-11-29 判断・`profileColorRing`。iOS の `ProfileColorRing` と同じ形）。
// 選んだ色の人だけ、写真の縁に直に一色の線。「なし」の人と、黒い地で見えにくい色の人には出さない。

const mockUserFetch = vi.hoisted(() => vi.fn());
const mockPublicFetch = vi.hoisted(() => vi.fn());
const mockUserPublicFetch = vi.hoisted(() => vi.fn());
const mockGetCurrentSession = vi.hoisted(() => vi.fn());

vi.mock("next/dynamic", () => ({ default: () => () => <div data-testid="dynamic-stub" /> }));
vi.mock("../../i18n/context", () => ({ useLocale: () => ({ locale: "ja" }) }));
vi.mock("../../../lib/hooks/useToast", () => ({ useToast: () => ({ showToast: vi.fn() }) }));
vi.mock("../../../lib/auth/cognito", () => {
    const getCurrentSession = mockGetCurrentSession;
    return { getCurrentSession, lookupSession: async () => ({ session: await getCurrentSession(), unreachable: false }) };
});
vi.mock("../../../lib/utils/api", async (importActual) => {
    const actual = await importActual<typeof import("../../../lib/utils/api")>();
    return {
        ...actual,
        publicFetch: (...a: unknown[]) => mockPublicFetch(...a),
        userFetch: (...a: unknown[]) => mockUserFetch(...a),
        userPublicFetch: (...a: unknown[]) => mockUserPublicFetch(...a),
    };
});
vi.mock("@/lib/utils/log", () => ({ log: { warn: vi.fn(), error: vi.fn(), info: vi.fn() } }));

import UserProfileClient from "../UserProfileClient";

const ME = "11111111-1111-4111-8111-111111111111";

beforeEach(() => {
    mockUserFetch.mockReset().mockResolvedValue({ ok: true, json: async () => [] });
    mockPublicFetch.mockReset().mockResolvedValue({ ok: true, json: async () => [] });
    mockUserPublicFetch.mockReset();
    mockGetCurrentSession.mockReset().mockResolvedValue(null);
});

function profileResponse(body: unknown) {
    mockUserPublicFetch.mockResolvedValue({ ok: true, json: async () => body });
}

function ring(container: HTMLElement) {
    return container.querySelector<HTMLElement>("[data-avatar-frame] [data-profile-color-ring]");
}

describe("顔の色の輪", () => {
    it("選んだ色の人は、顔の縁に直にその色の 2px の線", async () => {
        profileResponse({ userId: ME, displayName: "旅人", themeColor: "#34D399" });
        const { container } = render(<UserProfileClient userId={ME} />);
        await screen.findByRole("heading", { level: 1 });
        await waitFor(() => expect(ring(container)).not.toBeNull());
        const el = ring(container)!;
        expect(el.getAttribute("data-profile-color-ring")).toBe("#34d399");
        expect(el.getAttribute("aria-hidden")).toBe("true");
        // jsdom は色を rgb() に直すことがある
        expect(el.style.boxShadow).toMatch(/inset 0 0 0 2px (#34d399|rgb\(52, 211, 153\))/);
    });

    it("「なし」の人には出さない", async () => {
        profileResponse({ userId: ME, displayName: "旅人" });
        const { container } = render(<UserProfileClient userId={ME} />);
        await screen.findByRole("heading", { level: 1 });
        await waitFor(() => expect(container.querySelector("[data-avatar-frame]")).not.toBeNull());
        expect(ring(container)).toBeNull();
    });

    it("黒い地で見えにくい色の人には出さない（暗い線が「見た」のストーリーの輪のすき間に見える）", async () => {
        profileResponse({ userId: ME, displayName: "旅人", themeColor: "#1a1a2e" });
        const { container } = render(<UserProfileClient userId={ME} />);
        await screen.findByRole("heading", { level: 1 });
        await waitFor(() => expect(container.querySelector("[data-avatar-frame]")).not.toBeNull());
        expect(ring(container)).toBeNull();
    });
});
