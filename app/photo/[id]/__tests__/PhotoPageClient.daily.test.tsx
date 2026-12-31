import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { act, render, screen, waitFor, fireEvent } from "@testing-library/react";
import type { Photo } from "@/lib/data/photos";

// 写真の「…」から旅と日常を入れ替える（2026-12-31 owner）

const mockShowToast = vi.fn();
const mockUserFetch = vi.fn();

const authState = vi.hoisted(() => ({
    current: { isAuthenticated: false, userId: null as string | null, loading: false },
}));
vi.mock("../../../auth/context", () => ({ useAuth: () => authState.current }));
vi.mock("../../../i18n/context", () => ({
    useLocale: () => ({ locale: "ja", labels: {} }),
}));
vi.mock("../../../../lib/hooks/useToast", () => ({
    useToast: () => ({ showToast: mockShowToast }),
}));
// readApiError は本物を使う（この配線こそが直した対象）。fetch だけ差し替える
vi.mock("../../../../lib/utils/api", async (importOriginal) => ({
    ...(await importOriginal<Record<string, unknown>>()),
    userFetch: (...args: unknown[]) => mockUserFetch(...args),
    publicFetch: vi.fn(async () => ({ ok: false, status: 500, json: async () => ({}) })),
    userPublicFetch: vi.fn(async () => ({ ok: false, status: 500, json: async () => ({}) })),
}));
// 写真ページの脇役は描かない（それぞれ自分のテストを持っている）
vi.mock("../../../components/CommentSection", () => ({ default: () => null }));
vi.mock("../../../components/RelatedPhotos", () => ({ default: () => null }));
vi.mock("../../../components/ProfileLink", () => ({ default: () => null }));
vi.mock("../../../components/MusicCard", () => ({ default: () => null }));
const mockLikeToggle = vi.hoisted(() => vi.fn(async (): Promise<{ ok: boolean; message?: string }> => ({ ok: true })));
vi.mock("../../../../lib/hooks/usePhotoLikes", () => ({
    usePhotoLikes: () => ({ liked: false, count: 0, pending: false, toggle: mockLikeToggle }),
}));
vi.mock("../../../../lib/utils/music", () => ({
    searchSongs: (...a: unknown[]) => mockSearchSongs(...a),
    parseMusicEmbed: () => null,
}));
const mockSearchSongs = vi.hoisted(() => vi.fn());

const PhotoPageClient = (await import("../PhotoPageClient")).default;


const trip = {
    id: "p1", src: "https://cdn.example.com/a.jpg", userId: "me", title: "高屋神社", location: "香川",
    coords: { lat: 34.1, lng: 133.6 }, tags: ["海"], description: "朝の光", groupId: "g1",
} as unknown as Photo;
const ok = (body: unknown) => ({ ok: true, status: 200, json: async () => body });
const puts = () => mockUserFetch.mock.calls.filter(([, o]) => (o as RequestInit | undefined)?.method === "PUT")
    .map(([u, o]) => [u, JSON.parse(String((o as RequestInit).body))]);
const openMenu = (name: string) => {
    fireEvent.click(screen.getByRole("button", { name: "その他" }));
    fireEvent.click(screen.getByRole("menuitem", { name }));
};

beforeEach(() => {
    mockShowToast.mockReset();
    authState.current = { isAuthenticated: true, userId: "me", loading: false };
    mockUserFetch.mockReset().mockImplementation(async (url: string) => (url === "/user/photos?kind=all"
        ? ok([{ id: "p0", src: "s", groupId: "g1" }, trip, { id: "x", src: "s", groupId: "g2" }]) : ok({ success: true })));
});

describe("旅と日常の入れ替え", () => {
    it("日常に移すと、束の写真すべてに送り（見ている1枚は最後）、場所と題を引っ込める。元に戻せる", async () => {
        render(<PhotoPageClient photoId="p1" initialPhoto={trip} single />);
        expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("高屋神社");
        openMenu("日常に移す");
        await waitFor(() => expect(mockShowToast).toHaveBeenCalled());
        expect(puts()).toEqual([["/photos/p0", { kind: "daily" }], ["/photos/p1", { kind: "daily" }]]);
        expect(document.body.textContent).not.toContain("高屋神社");
        expect(document.body.textContent).not.toContain("香川");
        expect(screen.getByText("朝の光")).toBeInTheDocument();
        const [message, , , action] = mockShowToast.mock.calls[0];
        expect(message).toBe("日常に移しました");
        expect(action.label).toBe("元に戻す");
        await act(async () => { action.onSelect(); });
        await waitFor(() => expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("高屋神社"));
        expect(puts().slice(2)).toEqual([["/photos/p0", { kind: "trip" }], ["/photos/p1", { kind: "trip" }]]);
    });
    it("途中で断られたら、理由を言って今の姿のまま", async () => {
        mockUserFetch.mockImplementation(async (url: string) => (url === "/user/photos?kind=all" ? ok([trip])
            : { ok: false, status: 409, json: async () => ({ error: "ほかの保存と重なりました" }) }));
        render(<PhotoPageClient photoId="p1" initialPhoto={trip} single />);
        openMenu("日常に移す");
        await waitFor(() => expect(mockShowToast).toHaveBeenCalledWith("ほかの保存と重なりました", "error"));
        expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("高屋神社");
    });
    it("人の写真には出さない", () => {
        authState.current = { isAuthenticated: true, userId: "other", loading: false };
        render(<PhotoPageClient photoId="p1" initialPhoto={trip} single />);
        fireEvent.click(screen.getByRole("button", { name: "その他" }));
        expect(screen.queryByRole("menuitem", { name: /移す/ })).toBeNull();
    });
    it("日常の頁は構造化データを書かない", () => {
        const { container, unmount } = render(<PhotoPageClient photoId="p1" initialPhoto={trip} />);
        expect(container.querySelectorAll('script[type="application/ld+json"]').length).toBeGreaterThan(0);
        unmount();
        const daily = render(<PhotoPageClient photoId="p1" initialPhoto={{ ...trip, kind: "daily" }} />);
        expect(daily.container.querySelectorAll('script[type="application/ld+json"]')).toHaveLength(0);
    });

    it("日常の写真のカメラ名は、そのカメラの一覧へのリンクにしない（一覧に日常は並ばず、頁が無いこともある）", () => {
        const exif = { camera: "Sony ILCE-7M4" };
        const { unmount } = render(<PhotoPageClient photoId="p1" initialPhoto={{ ...trip, exif } as unknown as Photo} single />);
        expect(document.querySelector('a[href^="/camera/"]')).not.toBeNull();
        unmount();
        render(<PhotoPageClient photoId="p1" initialPhoto={{ ...trip, exif, kind: "daily" } as unknown as Photo} single />);
        expect(screen.getByText("Sony ILCE-7M4")).toBeInTheDocument();
        expect(document.querySelector('a[href^="/camera/"]')).toBeNull();
    });
});
