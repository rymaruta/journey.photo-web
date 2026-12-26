import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import type { Photo } from "@/lib/data/photos";
import type { SpotLink } from "@/lib/data/spotLink";

/** 写真の頁の撮影情報、撮影地の札の行、「この近くで撮られた写真」（板 Photo_detail・2026-12-26） */
const auth = vi.hoisted(() => ({ isAuthenticated: false, userId: null as string | null, loading: false }));
vi.mock("../../../auth/context", () => ({ useAuth: () => auth }));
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
vi.mock("../../../../lib/hooks/usePhotoLikes", () => ({
    usePhotoLikes: () => ({ liked: false, count: 0, pending: false, toggle: vi.fn() }),
}));

const PhotoPageClient = (await import("../PhotoPageClient")).default;

const BASE = {
    id: "p1", src: "https://cdn.example.com/uploads/alice/a.webp", title: "朝の湖", userId: "alice",
    displayName: "アリス", location: "銀山温泉",
} as unknown as Photo;

beforeEach(() => {
    auth.isAuthenticated = false;
    auth.userId = null;
});

const EXIF = { camera: "Canon EOS R6", lens: "RF24-70mm", aperture: "f/8", exposure: "1/125s", iso: 100, focalLength: "24mm" };
const NEAR = { id: "n1", src: "https://cdn.example.com/uploads/bob/n.webp", title: "近くの橋" } as unknown as Photo;
const related = (nearby: Photo[]) => ({ author: [], location: [], prev: null, next: null, nearby });

describe("写真ページ: 撮影情報", () => {
    it("初めから開いていて、4つの値（焦点距離、絞り、シャッター速度、ISO感度）と、カメラ・レンズの行が出る（同じ項目は二度出さない）", async () => {
        render(<PhotoPageClient photoId="p1" initialPhoto={{ ...BASE, exif: EXIF } as Photo} />);
        const cells = await screen.findByTestId("photo-exif-cells");
        expect([...cells.querySelectorAll("dt")].map((d) => d.textContent)).toEqual(["焦点距離", "絞り", "シャッター速度", "ISO感度"]);
        expect([...cells.querySelectorAll("dd")].map((d) => d.textContent)).toEqual(["24mm", "f/8", "1/125秒", "100"]);
        // 値を切らない（以前はスマホで「1/3…」になっていた）
        for (const dd of cells.querySelectorAll("dd")) expect(dd.className).not.toContain("truncate");
        const card = screen.getByTestId("photo-exif");
        expect(card.querySelector("[hidden], button")).toBeNull();
        expect(card.textContent).toContain("Canon EOS R6");
        expect(card.textContent).toContain("RF24-70mm");
        expect(card.textContent!.match(/シャッター速度/g)).toHaveLength(1);
    });

    it("撮影設定の無い写真は升を出さず、機種の行だけ", async () => {
        render(<PhotoPageClient photoId="p1" initialPhoto={{ ...BASE, exif: { camera: "X-T5" } } as Photo} />);
        await screen.findByText("朝の湖");
        expect(screen.queryByTestId("photo-exif-cells")).toBeNull();
        expect(screen.getByTestId("photo-exif").textContent).toContain("X-T5");
    });

    it("値が1つも無ければ節ごと出さない", async () => {
        render(<PhotoPageClient photoId="p1" initialPhoto={BASE} />);
        await screen.findByText("朝の湖");
        expect(screen.queryByTestId("photo-exif")).toBeNull();
    });
});

describe("写真ページ: 撮影地の札の行", () => {
    it("観光スポットが引けない写真は、撮影地の写真の一覧へ", async () => {
        render(<PhotoPageClient photoId="p1" initialPhoto={BASE} />);
        await screen.findByText("朝の湖");
        const link = screen.getByTestId("photo-place-link");
        expect(link.getAttribute("href")).toContain("/location/");
        expect(link.textContent).toContain("銀山温泉");
    });

    it("台帳の観光スポットを指す写真は、観光スポットの頁へ（行は1つだけ）。題の下も観光スポットの名前と県、市", async () => {
        render(<PhotoPageClient photoId="p1" initialPhoto={{ ...BASE, location: "尾花沢" } as Photo}
                                spotLink={{ slug: "ginzan-onsen", name: "銀山温泉", region: "山形県 尾花沢市" } as unknown as SpotLink} />);
        await screen.findByText("朝の湖");
        const row = screen.getByTestId("photo-spot-guide");
        expect(row.getAttribute("href")).toBe("/spots/ginzan-onsen");
        expect(row.textContent).toBe("観光スポット銀山温泉山形県 尾花沢市");
        expect(screen.queryByTestId("photo-place-link")).toBeNull();
        expect(screen.getByTestId("photo-place").textContent).toBe("銀山温泉山形県 尾花沢市");
    });
});

describe("写真ページ: この近くで撮られた写真", () => {
    it("近くの写真があれば、見出しと写真へのリンク・地図で見る（正確な座標のとき）", async () => {
        render(<PhotoPageClient photoId="p1" initialPhoto={{ ...BASE, coords: { lat: 38.58, lng: 140.53 } } as Photo}
                                initialRelated={related([NEAR])} />);
        const section = await screen.findByTestId("photo-nearby");
        expect(section.textContent).toContain("この近くで撮られた写真");
        expect(section.querySelector("a[data-photo-id='n1']")?.getAttribute("href")).toContain("n1");
        for (const map of screen.getAllByRole("link", { name: "地図で見る" })) expect(map.getAttribute("href")).toMatch(/^\/map#/);
        expect(section.textContent).toContain("地図で見る");
    });

    it("近くに1枚も無ければ節ごと出さない", async () => {
        render(<PhotoPageClient photoId="p1" initialPhoto={BASE} initialRelated={related([])} />);
        await screen.findByText("朝の湖");
        expect(screen.queryByTestId("photo-nearby")).toBeNull();
    });
});
