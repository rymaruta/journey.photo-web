import React from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, act } from "@testing-library/react";
import type { Photo } from "@/lib/data/photos";

/** PC の2列の組み方を、描いたあとの高さで直す所（`photoPageColumns.ts` の見積もりが外れたとき） */
const auth = vi.hoisted(() => ({ current: { isAuthenticated: false, userId: null as string | null, loading: false } }));
vi.mock("../../../auth/context", () => ({ useAuth: () => auth.current }));
vi.mock("../../../i18n/context", () => ({ useLocale: () => ({ locale: "ja", labels: { category: { names: {} } } }) }));
vi.mock("../../../../lib/hooks/useToast", () => ({ useToast: () => ({ showToast: vi.fn() }) }));
vi.mock("../../../../lib/utils/api", async (importOriginal) => ({
    ...(await importOriginal<Record<string, unknown>>()),
    userFetch: vi.fn(async () => ({ ok: false, status: 500, json: async () => ({}) })),
    publicFetch: vi.fn(async () => ({ ok: false, status: 500, json: async () => ({}) })),
    userPublicFetch: vi.fn(async () => ({ ok: false, status: 500, json: async () => ({}) })),
}));
vi.mock("../../../components/CommentSection", () => ({ default: () => null }));
vi.mock("../../../components/MusicCard", () => ({ default: () => null }));

const PhotoPageClient = (await import("../PhotoPageClient")).default;

const photo = { id: "p1", src: "https://cdn.example.com/a.jpg", userId: "u1", displayName: "Haruto", title: "題", width: 3000, height: 2250 } as unknown as Photo;
const heights: Record<string, number> = { "photo-details": 600, "photo-extra": 200 };
let wide = false;
let watchers: { cb: () => void; on: Element[] }[] = [];
const resize = () => act(() => watchers.forEach((w) => w.cb()));
const columns = () => screen.getByTestId("photo-columns").dataset.columns;

beforeEach(() => {
    wide = false;
    watchers = [];
    auth.current = { isAuthenticated: false, userId: null, loading: false };
    vi.stubGlobal("ResizeObserver", class {
        on: Element[] = [];
        constructor(cb: () => void) { watchers.push({ cb, on: this.on }); }
        observe(e: Element) { this.on.push(e); }
        disconnect() { watchers = watchers.filter((w) => w.on !== this.on); }
    });
    vi.stubGlobal("matchMedia", (q: string) => ({ matches: wide && q.includes("min-width"), addEventListener() {}, removeEventListener() {} }));
    vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockImplementation(function (this: HTMLElement) {
        return heights[this.dataset.testid ?? ""] ?? 500;
    });
});
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe("写真の頁: PC の2列の組み方", () => {
    it("狭い画面で開いてから PC の幅になっても、測った高さで組み直す", async () => {
        await act(async () => { render(<PhotoPageClient photoId="p1" initialPhoto={{ ...photo, tags: ["海"] } as Photo} />); });
        resize();
        expect(columns()).toBe("short");
        wide = true;   // 端末を横にした
        resize();
        expect(columns()).toBe("middle");
    });

    it("本人の曲の欄が後から出たら、その欄も見張る", async () => {
        wide = true;
        const el = () => <PhotoPageClient photoId="p1" initialPhoto={photo} />;
        const view = render(el());
        await act(async () => {});
        resize();
        expect(columns(), "左の下の段がまだ無い").toBe("tall");
        auth.current = { isAuthenticated: true, userId: "u1", loading: false };
        await act(async () => { view.rerender(el()); });
        const extra = screen.getByTestId("photo-extra");
        expect(watchers.some((w) => w.on.includes(extra))).toBe(true);
        resize();
        expect(columns()).toBe("middle");
    });
});
