// @vitest-environment jsdom
// ↑ happy-dom では結果が変わる（原因は未調査。2026-09-30 の切り替えで落ちたもの）。DOM のテストの既定は happy-dom（vitest.config.ts）
import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import type { Photo } from "@/lib/data/photos";
import { resetGuestPromptThrottle } from "../../../../lib/hooks/useGuestPrompt";

/**
 * 写真の頁の並び（板 Photo_detail・2026-12-26）。
 *
 * 見ているのは**並びと、静的HTMLに残すべきものが DOM に残ること**。
 * 押し心地（いいね・保存・フォロー・コメント）は各フックと部品のテストが持つ。
 */
const mockShowToast = vi.fn();
const mockUserFetch = vi.fn(async (..._a: unknown[]) => ({ ok: false, status: 500, json: async () => ({}) }));
vi.mock("../../../auth/context", () => ({ useAuth: () => authState.current }));
const authState = { current: { isAuthenticated: false, userId: null as string | null, loading: false } };
vi.mock("../../../i18n/context", () => ({ useLocale: () => ({ locale: "ja", labels: { category: { names: { landscape: "風景" } } } }) }));
vi.mock("../../../../lib/hooks/useToast", () => ({ useToast: () => ({ showToast: mockShowToast }) }));
vi.mock("../../../../lib/utils/api", async (importOriginal) => ({
    ...(await importOriginal<Record<string, unknown>>()),
    userFetch: (...a: unknown[]) => mockUserFetch(...a),
    publicFetch: vi.fn(async () => ({ ok: false, status: 500, json: async () => ({}) })),
    userPublicFetch: vi.fn(async () => ({ ok: false, status: 500, json: async () => ({}) })),
}));
const likeState = vi.hoisted(() => ({ liked: false, result: { ok: true } as { ok: boolean; requiresAuth?: boolean } }));
vi.mock("../../../../lib/hooks/usePhotoLikes", () => ({
    usePhotoLikes: () => ({ liked: likeState.liked, count: 342, pending: false, toggle: async () => likeState.result }),
}));
const saveState = { current: { saved: false, pending: false, toggle: vi.fn(async () => ({ ok: true })) } };
vi.mock("../../../../lib/hooks/usePhotoSave", () => ({ usePhotoSave: () => saveState.current }));
vi.mock("../../../components/UserAvatar", () => ({ default: ({ userId }: { userId: string }) => <span data-avatar={userId} /> }));
vi.mock("../../../components/FollowButton", () => ({
    FollowAction: ({ targetUserId, variant }: { targetUserId: string; variant?: string }) => <button type="button" data-follow={targetUserId} data-variant={variant}>フォロー</button>,
    default: () => null,
}));
vi.mock("../../../components/CommentSection", () => ({
    default: ({ onCountChange }: { onCountChange?: (n: number) => void }) => (
        <div data-comments>
            <button type="button" onClick={() => onCountChange?.(25)}>コメントが届いた</button>
        </div>
    ),
}));
vi.mock("../../../components/MusicCard", () => ({ default: () => null }));

const PhotoPageClient = (await import("../PhotoPageClient")).default;

const base = {
    id: "p1",
    src: "https://cdn.example.com/uploads/u1/a.jpg",
    userId: "u1",
    displayName: "Haruto",
    uploaderUsername: "haruto_travel",
    title: "夕陽に染まる白い街",
    description: "エーゲ海に沈む夕日が、白い街をやさしくオレンジ色に染めていく。",
    location: "サントリーニ島、ギリシャ",
    coords: { lat: 36.46, lng: 25.37 },
    date: "2024-05-12",
    category: "landscape",
    tags: ["サントリーニ", "ギリシャ"],
    likes: 342,
    commentCount: 24,
    exif: { camera: "Canon EOS R6", lens: "RF24-70mm", aperture: "f/8", exposure: "1/125", iso: 100 },
} as unknown as Photo;

const page = (p: Partial<Photo> = {}) => render(<PhotoPageClient photoId="p1" initialPhoto={{ ...base, ...p } as Photo} />);
const before = (a: Element, b: Element) => !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);

beforeEach(() => {
    resetGuestPromptThrottle();
    mockShowToast.mockReset();
    likeState.result = { ok: true };
    authState.current = { isAuthenticated: false, userId: null, loading: false };
    saveState.current = { saved: false, pending: false, toggle: vi.fn(async () => ({ ok: true })) };
});

describe("写真ページ: 板の並び", () => {
    // コメントは題からの情報のすぐ後（2026-11-15 owner 判断・札 journey.photo-ios#625）。撮影情報の後にカテゴリとタグ
    it("並び（HTML の順）: 写真 → 操作の段 → 題 → 撮影地 → 本文 → 撮った人 → コメント → 撮影地の札 → 撮影情報 → カテゴリとタグ", async () => {
        page();
        await screen.findByText("夕陽に染まる白い街");
        const order = [
            screen.getByAltText(/夕陽に染まる白い街/), screen.getByTestId("photo-like"), screen.getByRole("heading", { level: 1 }), screen.getByTestId("photo-place"),
            screen.getByText(/エーゲ海に沈む夕日/), screen.getByRole("link", { name: "Haruto" }),
            screen.getByRole("heading", { name: "コメント 24件" }), screen.getByTestId("photo-trip"), screen.getByTestId("photo-exif"),
            screen.getByRole("link", { name: "カテゴリ 風景" }), screen.getByRole("link", { name: "#ギリシャ" }),
        ];
        order.slice(1).forEach((el, i) => expect(before(order[i], el), `${i + 1} 番目の並びが違う`).toBe(true));
        expect(screen.queryByTestId("photo-shot-stamp")).toBeNull();
        expect(screen.queryByRole("tablist"), "コメントと関連写真の切り替えは無くした").toBeNull();
    });

    // PC の2列は見た目の置き場所だけで作る（HTML の順は上のまま）。左に写真とカテゴリとコメント、右に題と撮影地
    it("PC は左に写真、カテゴリとタグ、コメント。右に題からの情報と撮影地の札", async () => {
        page();
        await screen.findByText("夕陽に染まる白い街");
        const cell = (id: string) => screen.getByTestId(id).className;
        for (const id of ["photo-comments", "photo-extra"]) expect(cell(id), id).toContain("lg:col-start-1");
        for (const id of ["photo-details", "photo-side"]) expect(cell(id), id).toContain("lg:col-start-2");
        expect(screen.getByTestId("photo-columns").className).toContain("lg:grid-cols-[minmax(0,1fr)_360px]");
    });

    // 写真の上には何も重ねない。撮影地は題の下の行からも行ける
    it("撮影地: 題の下の行と札の行は /location/ へ、「地図で見る」は /map#… へ。写真の中にリンクは無い", async () => {
        page();
        await screen.findByText("夕陽に染まる白い街");
        const place = screen.getByTestId("photo-place-link");
        const open = screen.getByTestId("photo-place-open");
        expect(open.getAttribute("href")).toBe(place.getAttribute("href"));
        expect(open.className).toContain("min-h-[44px]");
        expect(place.getAttribute("href")).toContain("/location/");
        expect(place.textContent).not.toMatch(/[·・]/);
        expect(screen.getByTestId("photo-trip-map").getAttribute("href")).toMatch(/^\/map#/);
        expect(screen.getByTestId("photo-trip").contains(place)).toBe(true);
        expect(document.querySelector("[data-photo-zoom-target] a")).toBeNull();
    });

    it("作者行: アバター・名前・@名・枠線のフォロー。自分の写真にはフォローを出さない", async () => {
        const { container, unmount } = page();
        await screen.findByText("夕陽に染まる白い街");
        expect(container.querySelector("[data-avatar='u1']")).toBeTruthy();
        expect(screen.getByText("@haruto_travel")).toBeTruthy();
        expect(screen.getByRole("button", { name: "フォロー" }).getAttribute("data-variant")).toBe("outline");
        unmount();
        authState.current = { isAuthenticated: true, userId: "u1", loading: false };
        page();
        await screen.findByText("夕陽に染まる白い街");
        expect(screen.queryByRole("button", { name: "フォロー" })).toBeNull();
    });

    it("撮影日時は表示せず、住所の全文も本文の上に出さない", async () => {
        const { unmount } = page();
        await screen.findByText("夕陽に染まる白い街");
        expect(screen.queryByTestId("photo-shot-stamp")).toBeNull();
        expect(screen.getByRole("heading", { level: 1 }).textContent).not.toContain("サントリーニ");
        unmount();
        page({ date: undefined });
        await screen.findByText("夕陽に染まる白い街");
        expect(screen.queryByTestId("photo-shot-stamp")).toBeNull();
    });

    // iOS の `socialBar`: 塗りも枠も無い印の1行
    it("操作の段: 写真のすぐ下に、印と数だけの「いいね」「コメント」「保存」「共有」。当たりは 44、名前は読み上げに残す", async () => {
        page();
        await screen.findByText("夕陽に染まる白い街");
        const bar = screen.getByTestId("photo-actions");
        const buttons = [...bar.querySelectorAll("button")];
        expect(buttons.map((b) => b.getAttribute("aria-label"))).toEqual(["いいねする 342件", "コメント 24件", "保存する", "共有する"]);
        expect(buttons.map((b) => b.textContent)).toEqual(["342", "24", "", ""]);
        for (const b of buttons) {
            expect(b.className).toContain("min-h-[44px] min-w-[44px]");
            expect(b.className).not.toMatch(/(^| )(bg-(primary|accent-fill)|ring-line-strong)( |$)/);
        }
        expect(bar.contains(screen.getByTestId("photo-hero-open")), "写真に重ねない").toBe(false);
    });

    it("数が 0 の操作は数を出さない（「0」が並ぶと空の画面に見える）。コメントの見出しも「コメント」だけ", async () => {
        page({ commentCount: 0 } as Partial<Photo>);
        await screen.findByText("夕陽に染まる白い街");
        const go = screen.getByTestId("photo-go-comments");
        expect(go.textContent).toBe("");
        expect(go.getAttribute("aria-label")).toBe("コメント");
        expect(screen.getByRole("heading", { name: "コメント" }).textContent).toBe("コメント");
    });

    it("保存する前は線の印、保存したあとは塗りの印（aria-pressed）", async () => {
        const mark = () => screen.getByRole("button", { name: "保存する" }).querySelector("svg")!.getAttribute("fill");
        const { unmount } = page();
        await screen.findByText("夕陽に染まる白い街");
        expect(mark()).toBe("none");
        unmount();
        saveState.current = { ...saveState.current, saved: true };
        page();
        await screen.findByText("夕陽に染まる白い街");
        expect(screen.getByRole("button", { name: "保存する" }).getAttribute("aria-pressed")).toBe("true");
        expect(mark()).toBe("currentColor");
    });

    it("保存: 未ログインは「失敗」ではなく案内", async () => {
        saveState.current.toggle = vi.fn(async () => ({ ok: false, requiresAuth: true }));
        page();
        await screen.findByText("夕陽に染まる白い街");
        fireEvent.click(screen.getByRole("button", { name: "保存する" }));
        await waitFor(() => expect(mockShowToast).toHaveBeenCalledWith(
            "写真を保存するにはログインしてください", "info", 6000,
            { label: "新規登録する", href: expect.stringMatching(/^\/signup\?.*via=save/) },
            { label: "ログインする", href: expect.stringMatching(/^\/login\?.*via=save/) }));
    });

    // 2026-11-09: 未ログインのいいねも、赤い失敗ではなく「ログイン」リンク付きの案内（保存・フォロー・コメントと同じ見せ方）
    it("いいね: 未ログインは「ログイン」リンク付きの案内（info・via=like）", async () => {
        likeState.result = { ok: false, requiresAuth: true };
        page();
        await screen.findByText("夕陽に染まる白い街");
        fireEvent.click(screen.getByTestId("photo-like"));
        await waitFor(() => expect(mockShowToast).toHaveBeenCalledWith(
            "いいねするにはログインしてください", "info", 6000,
            { label: "新規登録する", href: expect.stringMatching(/^\/signup\?.*via=like/) },
            { label: "ログインする", href: expect.stringMatching(/^\/login\?.*via=like/) }));
        expect(mockShowToast).not.toHaveBeenCalledWith(expect.stringContaining("保存できませんでした"), "error");
    });

    it("撮影情報は初めから開いていて、機材のリンクが見える", async () => {
        page();
        await screen.findByText("夕陽に染まる白い街");
        expect(screen.getByText(/Canon EOS R6/).closest("a")?.getAttribute("href")).toContain("/camera/");
        expect(screen.getByTestId("photo-exif").querySelector("[hidden], button"), "開閉のボタンは無くした").toBeNull();
    });

    it("🔴 コメントと関連写真は縦に節で（切り替えをやめた）。コメントの数は節の見出しに出る", async () => {
        page();
        await screen.findByText("夕陽に染まる白い街");
        expect(screen.queryAllByRole("tab")).toHaveLength(0);
        expect(document.getElementById("photo-panel-related")).toBeNull();
        const h = screen.getByRole("heading", { name: "コメント 24件" });
        expect(h.textContent).toBe("コメント 24件");
        fireEvent.click(screen.getByText("コメントが届いた"));
        expect(screen.getByRole("heading", { name: "コメント 25件" })).toBeTruthy();
    });

    it("「コメント」を押すとコメントの節へ送る", async () => {
        const scroll = vi.fn();
        Element.prototype.scrollIntoView = scroll;
        page();
        await screen.findByText("夕陽に染まる白い街");
        fireEvent.click(screen.getByTestId("photo-go-comments"));
        expect(scroll).toHaveBeenCalled();
        expect(scroll.mock.contexts[0]).toBe(screen.getByTestId("photo-comments"));
    });

    it("「その他」のメニュー: 共有、リンクのコピー、X、LINE、Google マップ。通報はログイン中の他人の写真だけ", async () => {
        const { unmount } = page();
        await screen.findByText("夕陽に染まる白い街");
        fireEvent.click(screen.getByRole("button", { name: "その他" }));
        expect(screen.getAllByRole("menuitem").map((m) => m.textContent)).toEqual(["共有する", "リンクをコピーする", "X で共有する", "LINE で共有する", "Google マップで開く"]);
        unmount();
        authState.current = { isAuthenticated: true, userId: "viewer", loading: false };
        page();
        await screen.findByText("夕陽に染まる白い街");
        fireEvent.click(screen.getByRole("button", { name: "その他" }));
        expect(screen.getAllByRole("menuitem").map((m) => m.textContent)).toContain("この投稿を通報する");
    });

    it("1枚だけならヒーローにスワイプの手を付けない（縦スクロールを奪わない）", async () => {
        page();
        await screen.findByText("夕陽に染まる白い街");
        const hero = screen.getByTestId("photo-hero-open").parentElement as HTMLElement;
        expect(hero.style.touchAction).toBe("");
    });
});

it("いいねしたあとも名前は「いいねする 342件」のまま、aria-pressed が true", async () => {
    likeState.liked = true;
    try {
        page();
        await screen.findByText("夕陽に染まる白い街");
        const like = screen.getByRole("button", { name: "いいねする 342件" });
        expect(like.getAttribute("aria-pressed")).toBe("true");
        expect(like.querySelector("svg")!.getAttribute("fill"), "塗りの印でない").toBe("currentColor");
    } finally {
        likeState.liked = false;
    }
});
