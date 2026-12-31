import React from "react";
import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import type { Photo } from "@/lib/data/photos";

/** 撮った人のほかの写真: 作者の行のすぐ下に4枚、残りは下の節（内部リンクの数を減らさない） */
vi.mock("../../../auth/context", () => ({ useAuth: () => ({ isAuthenticated: false, userId: null, loading: false }) }));
vi.mock("../../../i18n/context", () => ({ useLocale: () => ({ locale: "ja", labels: {} }) }));
vi.mock("../../../../lib/hooks/useToast", () => ({ useToast: () => ({ showToast: vi.fn() }) }));
vi.mock("../../../../lib/utils/api", async (importOriginal) => ({
    ...(await importOriginal<Record<string, unknown>>()),
    publicFetch: vi.fn(() => new Promise(() => undefined)),
    userFetch: vi.fn(async () => ({ ok: false, status: 500, json: async () => ({}) })),
    userPublicFetch: vi.fn(async () => ({ ok: false, status: 500, json: async () => ({}) })),
}));
vi.mock("../../../components/CommentSection", () => ({ default: () => null }));
vi.mock("../../../components/MusicCard", () => ({ default: () => null }));

const PhotoPageClient = (await import("../PhotoPageClient")).default;
const photo = { id: "p1", src: "/uploads/a.webp", title: "朝の湖", userId: "alice", displayName: "アリス" } as unknown as Photo;
const show = (n: number) => render(<PhotoPageClient photoId="p1" initialPhoto={photo}
    initialAuthorShelf={{ total: 42, places: ["香川県", "愛媛県"], more: true }}
    initialRelated={{ author: Array.from({ length: n }, (_, i) => ({ id: `a${i}`, src: `/uploads/${i}.webp` }) as Photo), location: [], prev: null, next: null, nearby: [] }} />);
const ids = (testId: string) => [...screen.getByTestId(testId).querySelectorAll("[data-photo-id]")].map((a) => a.getAttribute("data-photo-id"));

describe("写真の頁: 撮った人のほかの写真", () => {
    it("作者の行のすぐ下に4枚と「すべて見る」と枚数。残り4枚のリンクは下に残し、見出しは1つだけ", () => {
        show(8);
        const top = screen.getByTestId("photo-author-more");
        expect(screen.getByTestId("photo-author").nextElementSibling).toBe(top);
        expect(ids("photo-author-more")).toEqual(["a0", "a1", "a2", "a3"]);
        expect(ids("photo-author-rest")).toEqual(["a4", "a5", "a6", "a7"]);
        expect(top.querySelector("a")!.textContent).toBe("すべて見る");
        expect(top.textContent).toContain("香川県、愛媛県などで 42枚");
        expect(screen.getAllByRole("heading", { level: 2 }).filter((h) => h.textContent!.includes("アリスさん")).map((h) => h.textContent)).toEqual(["アリスさんのほかの写真"]);
    });

    it("4枚までなら下の節を立てない", () => {
        show(3);
        expect(ids("photo-author-more")).toHaveLength(3);
        expect(screen.queryByTestId("photo-author-rest")).toBeNull();
        expect(screen.queryByTestId("photo-related")).toBeNull();
    });

    it("格子は外側だけ丸く、すき間 2。見出しは 18", () => {
        show(8);
        const link = screen.getByTestId("photo-author-more").querySelector("[data-photo-id]")!;
        expect(link.className).not.toMatch(/rounded/);
        expect(link.parentElement!.className).toContain("gap-[2px]");
        expect(link.parentElement!.className).toContain("overflow-hidden");
        expect(document.getElementById("photo-author-photos-heading")!.className).toContain("text-[18px]");
    });
});
