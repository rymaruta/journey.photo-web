import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor, fireEvent } from "@testing-library/react";

/**
 * **コメントの入力欄を画面の下に貼る**（2026-10-21・iOS の写真の詳細と同じ）。
 *
 * - 入力欄は一覧の**後ろ**に置き、`sticky` で下に留める（上に置いたままの sticky は下に貼り付かない）
 * - 留める高さは下の案内（`BottomNav`）の実寸 `--bottom-bar-h` のすぐ上——案内と重ならない
 * - ログインしていない人にも同じ場所に、案内の1行と「新規登録」「ログイン」（戻り先つき・当たり 44）
 */
const auth = vi.hoisted(() => ({ value: { isAuthenticated: false, userId: null as string | null, loading: false } }));
const mockUserPublicFetch = vi.hoisted(() => vi.fn());

vi.mock("../../../lib/utils/api", async () => {
    const actual = await vi.importActual<typeof import("../../../lib/utils/api")>("../../../lib/utils/api");
    return {
        ...actual,
        userFetch: (...a: unknown[]) => mockUserPublicFetch(...a),
        userPublicFetch: (...a: unknown[]) => mockUserPublicFetch(...a),
        publicFetch: (...a: unknown[]) => mockUserPublicFetch(...a),
    };
});
vi.mock("../../auth/context", () => ({ useAuth: () => auth.value }));
vi.mock("../../../lib/hooks/useToast", () => ({ useToast: () => ({ showToast: vi.fn() }) }));
vi.mock("../UserAvatar", () => ({ default: () => <div /> }));

import CommentSection from "../CommentSection";

beforeEach(() => {
    mockUserPublicFetch.mockReset().mockResolvedValue({
        ok: true,
        json: async () => ({ items: [{ id: "c1", uid: "u1", name: "旅人", text: "きれい", t: "2026-10-01T00:00:00Z" }], count: 1 }),
    });
    auth.value = { isAuthenticated: false, userId: null, loading: false };
});

describe("コメントの入力欄（下に貼る）", () => {
    it("ログインしていない人には案内と「新規登録」「ログイン」を下の案内のすぐ上に貼る", async () => {
        window.history.replaceState(null, "", "/photo/p1");
        render(<CommentSection photoId="p1" locale="ja" />);
        await screen.findByText("きれい");
        const bar = screen.getByTestId("comment-composer");
        expect(bar.className).toContain("sticky");
        expect(bar.style.bottom).toContain("--bottom-bar-h");
        // 再生バー（MiniPlayer）が出ている間はそのぶん上がる（同じ所に重なっていた・2026-10-21）
        expect(bar.style.bottom).toContain("--mini-player-h");
        // 一覧の後ろ（sticky の bottom は、上に置くと貼り付かない）
        const list = screen.getByText("きれい").closest("ul")!;
        expect(list.compareDocumentPosition(bar) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
        const login = screen.getByTestId("comment-login");
        const signup = screen.getByTestId("comment-signup");
        expect(bar.textContent).toBe("ログインするとコメントできます新規登録ログイン");
        for (const [link, path] of [[signup, "/signup"], [login, "/login"]] as const) {
            expect(link.getAttribute("href")).toMatch(new RegExp(`^${path}\\?next=.*via=comment$`));
            expect(link.className).toContain("min-h-[44px]");
        }
        expect(bar.querySelectorAll("a, button")).toHaveLength(2);
    });

    it("ログインしている人は入力欄と送信が下に貼られる（丸い欄 44 と白い丸 44）", async () => {
        auth.value = { isAuthenticated: true, userId: "me", loading: false };
        render(<CommentSection photoId="p1" locale="ja" />);
        await waitFor(() => expect(screen.getByText("きれい")).toBeTruthy());
        const bar = screen.getByTestId("comment-composer");
        const box = bar.querySelector("textarea")!;
        expect(box.style.minHeight).toBe("44px");
        expect(box.placeholder).toBe("コメントを書く");
        expect(box.getAttribute("aria-label")).toBe("コメント");
        const send = screen.getByRole("button", { name: "送信する" });
        expect(send.className).toMatch(/h-11 w-11 .*rounded-full bg-primary/);
        expect(send.textContent, "印だけ").toBe("");
        expect(screen.queryByTestId("comment-login")).toBeNull();
    });
});

describe("ひとことの候補（iOS の `CommentSuggestions`）", () => {
    const open = async (ownerId = "owner") => {
        auth.value = { isAuthenticated: true, userId: "me", loading: false };
        render(<CommentSection photoId="p1" photoOwnerId={ownerId} locale="ja" />);
        await screen.findByText("きれい");
    };

    it("人の写真で欄が空のときだけ4つ。押すと欄に入るだけで送らない", async () => {
        await open();
        const chips = [...screen.getByTestId("comment-suggestions").querySelectorAll("button")];
        expect(chips.map((c) => c.textContent)).toEqual(["行ってみたいです", "どこから撮りましたか？", "何時ごろですか？", "すてきな色です"]);
        const calls = mockUserPublicFetch.mock.calls.length;
        fireEvent.click(chips[1]);
        const box = screen.getByRole("textbox", { name: "コメント" }) as HTMLTextAreaElement;
        expect(box.value).toBe("どこから撮りましたか？");
        expect(document.activeElement).toBe(box);
        expect(mockUserPublicFetch.mock.calls.length, "送ってしまった").toBe(calls);
        expect(screen.queryByTestId("comment-suggestions")).toBeNull();
    });

    it("返信中には出さない", async () => {
        await open();
        fireEvent.click(screen.getByRole("button", { name: "旅人さんに返信する" }));
        expect(screen.queryByTestId("comment-suggestions")).toBeNull();
        fireEvent.click(screen.getByRole("button", { name: "返信をやめる" }));
        expect(screen.getByTestId("comment-suggestions")).toBeTruthy();
    });

    it("自分の写真には出さない", async () => {
        await open("me");
        expect(screen.queryByTestId("comment-suggestions")).toBeNull();
    });
});

it("コメントの行: 線は親の上だけ、「返信」は短い字で読み上げは相手の名前つき", async () => {
    mockUserPublicFetch.mockResolvedValue({ ok: true, json: async () => ({ items: [
        { id: "c1", uid: "u1", name: "旅人", text: "きれい", t: "2026-10-01T00:00:00Z" },
        { id: "c2", uid: "u2", name: "けん", text: "ほんとに", t: "2026-10-02T00:00:00Z", replyTo: { id: "c1", uid: "u1", name: "旅人" } },
    ], count: 2 }) });
    auth.value = { isAuthenticated: true, userId: "me", loading: false };
    render(<CommentSection photoId="p1" locale="ja" />);
    await screen.findByText("きれい");
    expect(document.getElementById("comment-c1")!.className).toContain("border-t");
    expect(document.getElementById("comment-c2")!.className).not.toContain("border-t");
    expect(screen.getByRole("button", { name: "旅人さんに返信する" }).textContent).toBe("返信");
});
