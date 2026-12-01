import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor, act } from "@testing-library/react";

// 認証状態を切り替えられるモック
const authState = vi.hoisted(() => ({ current: { isAuthenticated: false, userId: null as string | null } }));
vi.mock("../../../auth/context", () => ({ useAuth: () => authState.current }));
vi.mock("../../../i18n/context", () => ({ useLocale: () => ({ locale: "ja" }) }));
vi.mock("../../../../lib/hooks/useToast", () => ({ useToast: () => ({ showToast: vi.fn() }) }));
vi.mock("@/lib/utils/log", () => ({ log: { warn: vi.fn(), error: vi.fn(), info: vi.fn() } }));

// /stories 取得（ユーザーAPI）をモック
const mockUserFetch = vi.hoisted(() => vi.fn());
vi.mock("../../../../lib/utils/api", async () => {
    const actual = await vi.importActual<typeof import("../../../../lib/utils/api")>("../../../../lib/utils/api");
    return {
        userFetch: (...a: unknown[]) => mockUserFetch(...a),
        authenticatedFetch: vi.fn(),
        publicFetch: vi.fn(),
        readApiError: actual.readApiError,
        // 本物を使う（サーバー由来の 404 だけを「もう無い」と読む判定そのもの）
        isGoneResponse: actual.isGoneResponse,
    };
});

import StoriesBar from "../StoriesBar";
import { setOwnName } from "../../../../lib/utils/ownName";

beforeEach(() => {
    authState.current = { isAuthenticated: true, userId: "me" };
    mockUserFetch.mockReset();
    mockUserFetch.mockResolvedValue({ ok: true, json: async () => [] });
    localStorage.clear();
    setOwnName(null);
});

/** 自分の枠（「ストーリーを追加」か「自分のストーリーを見る」）の顔の頭文字 */
const ownInitial = (label: string) =>
    screen.getAllByRole("button", { name: label })
        .map((b) => b.querySelector("[data-face-initial]")?.getAttribute("data-face-initial"))
        .find((v) => v != null) ?? null;

/**
 * 🔴 自分の顔にも名前を渡す（顔写真の無い人は頭文字。2026-12-01 確かめ役の指摘で、自分だけ人型のままだった）。
 * 名前のためだけに `GET /user/profile` を増やさず、読んである自分の名前（`ownName`）を使う
 */
describe("StoriesBar - 自分の顔の頭文字", () => {
    it("ストーリーが無いときは、読んである自分の名前から頭文字を出す", async () => {
        setOwnName({ userId: "me", displayName: "＠みなと", username: "minato" });
        render(<StoriesBar />);
        await screen.findByText("あなた");
        expect(ownInitial("ストーリーを追加")).toBe("み");
        expect(mockUserFetch).not.toHaveBeenCalledWith("/user/profile");
    });

    it("表示名が無ければ @ユーザー名から", async () => {
        setOwnName({ userId: "me", displayName: null, username: "sora" });
        render(<StoriesBar />);
        await screen.findByText("あなた");
        expect(ownInitial("ストーリーを追加")).toBe("S");
    });

    it("ほかの人の名前は使わない（ログインの人が替わった）", async () => {
        setOwnName({ userId: "someone-else", displayName: "さくら", username: "sakura" });
        render(<StoriesBar />);
        await screen.findByText("あなた");
        expect(ownInitial("ストーリーを追加")).toBeNull();
    });

    it("自分のストーリーがあれば、その名前から", async () => {
        mockUserFetch.mockResolvedValue({
            ok: true,
            json: async () => [
                { id: "s1", src: "https://cdn/a.jpg", userId: "me", displayName: "Kai", createdAt: "2098-01-01T00:00:00Z", expiresAt: "2099-01-01T00:00:00Z" },
            ],
        });
        render(<StoriesBar />);
        await waitFor(() => expect(ownInitial("自分のストーリーを見る")).toBe("K"));
    });

    it("名前を読んだら、あとからでも頭文字に替わる", async () => {
        render(<StoriesBar />);
        await screen.findByText("あなた");
        expect(ownInitial("ストーリーを追加")).toBeNull();
        act(() => setOwnName({ userId: "me", displayName: "はる", username: null }));
        expect(ownInitial("ストーリーを追加")).toBe("は");
    });
});
