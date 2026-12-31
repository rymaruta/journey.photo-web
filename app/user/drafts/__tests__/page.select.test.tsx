import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";

// 格子とリストの切り替え、まとめて選んで消す（iOS の下書きと同じ）。
// 消す口は1枚ずつの `DELETE /photos/{id}` だけなので、途中で落ちた回に「全部消えた」と言わない

const mockUserFetch = vi.fn();
const mockShowToast = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }) }));
vi.mock("../../../auth/context", () => ({
    useAuth: () => ({ isAuthenticated: true, isAdminUser: false, isGeneralUser: true, loading: false, userId: "u1" }),
}));
vi.mock("../../../i18n/context", () => ({ useLocale: () => ({ locale: "ja" }) }));
vi.mock("../../../../lib/utils/api", () => ({ userFetch: (...args: unknown[]) => mockUserFetch(...args) }));
vi.mock("@/lib/hooks/useToast", () => ({ useToast: () => ({ showToast: mockShowToast }) }));
vi.mock("@/lib/utils/log", () => ({ log: { warn: vi.fn(), error: vi.fn(), info: vi.fn() } }));

const DraftsPage = (await import("../page")).default;

const ROWS = [
    { id: "a", src: "https://cdn/a.jpg", published: false, title: "朝の港" },
    { id: "b", src: "https://cdn/b.jpg", published: false, title: "夜の橋", keptFrom: "s1" },
    { id: "c", src: "https://cdn/c.jpg", published: false, title: "雪の道" },
];
/** 消す要求の応答を id ごとに決める（既定は成功） */
const serve = (status: Record<string, number> = {}) => mockUserFetch.mockImplementation(async (path: string, init?: { method?: string }) => {
    if (init?.method !== "DELETE") return { ok: true, json: async () => ROWS };
    const s = status[path.split("/")[2].split("?")[0]] ?? 200;
    return { ok: s === 200, status: s, json: async () => ({}) };
});
const deletes = () => mockUserFetch.mock.calls.filter((c) => (c[1] as { method?: string } | undefined)?.method === "DELETE").map((c) => c[0]);

beforeEach(() => { mockUserFetch.mockReset(); mockShowToast.mockReset(); localStorage.clear(); });

describe("下書き: 格子とリスト", () => {
    it("格子から始まり、リストにすると次も同じ見せ方で開く", async () => {
        serve();
        const { unmount } = render(<DraftsPage />);
        const list = await screen.findByRole("list");
        expect(list.dataset.layout).toBe("grid");
        // 格子でも、押す物の名前に題が残る
        expect(screen.getByRole("link", { name: /朝の港/ })).toHaveAttribute("href", expect.stringContaining("a"));
        fireEvent.click(screen.getByRole("button", { name: "リストで表示" }));
        expect(list.dataset.layout).toBe("rows");
        unmount();
        render(<DraftsPage />);
        await waitFor(() => expect(screen.getByRole("list").dataset.layout).toBe("rows"));
        expect(screen.getByRole("button", { name: "リストで表示" })).toHaveAttribute("aria-pressed", "true");
    });
});

describe("下書き: 選んで消す", () => {
    const pickAll = async () => {
        render(<DraftsPage />);
        fireEvent.click(await screen.findByRole("button", { name: "選ぶ" }));
        expect(screen.getByRole("button", { name: "キャンセル" })).toHaveFocus();
        expect(screen.getByRole("button", { name: "削除" })).toBeDisabled();
        fireEvent.click(screen.getByRole("button", { name: "すべて" }));
        fireEvent.click(screen.getByRole("button", { name: "3件を削除" }));
    };

    it("確かめるまでは1件も消さない。消したら件数を言って一覧から外す", async () => {
        serve();
        render(<DraftsPage />);
        fireEvent.click(await screen.findByRole("button", { name: "選ぶ" }));
        expect(screen.queryByRole("link", { name: /朝の港/ }), "選んでいる間に編集へ飛ぶ").toBeNull();
        fireEvent.click(screen.getByRole("button", { name: /朝の港/ }));
        fireEvent.click(screen.getByRole("button", { name: /夜の橋/ }));
        fireEvent.click(screen.getByRole("button", { name: "2件を削除" }));
        const sheet = await screen.findByRole("dialog");
        expect(sheet.textContent).toContain("元のストーリーは残ります。");
        expect(deletes()).toEqual([]);
        fireEvent.click(within(sheet).getByRole("button", { name: "2件を削除する" }));
        await waitFor(() => expect(mockShowToast).toHaveBeenCalledWith("2件を削除しました", "success"));
        // ストーリーから作った1枚は、写真だけを消す印を付ける
        expect(deletes()).toEqual(["/photos/a", "/photos/b?withStory=0"]);
        expect(screen.queryByText("朝の港")).toBeNull();
        expect(screen.getByRole("link", { name: /雪の道/ })).toBeInTheDocument();
    });

    it("一部だけ消せなかったら、消せた数と残りを言い分け、残りは選んだまま", async () => {
        serve({ b: 500, c: 404 });
        await pickAll();
        fireEvent.click(await screen.findByRole("button", { name: "3件を削除する" }));
        expect(await screen.findByText("2件を削除しました。残りの1件は削除できませんでした。もう一度お試しください。")).toBeInTheDocument();
        expect(mockShowToast).not.toHaveBeenCalled();
        expect(screen.getByText("1件を選択")).toBeInTheDocument();
        expect(screen.getByText("夜の橋")).toBeInTheDocument();
        expect(screen.queryByText("朝の港")).toBeNull();
    });

    it("通信が切れたら、続きを送らずに止める", async () => {
        serve();
        await pickAll();
        mockUserFetch.mockRejectedValue(new Error("offline"));
        fireEvent.click(await screen.findByRole("button", { name: "3件を削除する" }));
        expect(await screen.findByText("削除できませんでした。もう一度お試しください。")).toBeInTheDocument();
        expect(deletes()).toHaveLength(1);
        expect(screen.getByText("朝の港")).toBeInTheDocument();
    });
});
