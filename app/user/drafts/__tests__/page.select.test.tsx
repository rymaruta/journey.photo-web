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
vi.mock("../../../../lib/utils/api", () => ({
    userFetch: (...args: unknown[]) => mockUserFetch(...args),
    readApiError: async (r: { json: () => Promise<{ error?: string }> }, fallback: string) => (await r.json()).error ?? fallback,
    sessionErrorMessage: () => null,
}));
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
        const view = render(<DraftsPage />);
        fireEvent.click(await screen.findByRole("button", { name: "選ぶ" }));
        expect(screen.getByRole("button", { name: "キャンセル" })).toHaveFocus();
        expect(screen.getByRole("button", { name: "削除" })).toBeDisabled();
        fireEvent.click(screen.getByRole("button", { name: "すべて" }));
        fireEvent.click(screen.getByRole("button", { name: "3件を削除" }));
        return view;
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
        mockUserFetch.mockImplementation(async (_path: string, init?: { method?: string }) => {
            if (init?.method === "DELETE") throw new Error("offline");
            return { ok: true, json: async () => ROWS };
        });
        fireEvent.click(await screen.findByRole("button", { name: "3件を削除する" }));
        expect(await screen.findByText("削除できませんでした。もう一度お試しください。")).toBeInTheDocument();
        expect(deletes()).toHaveLength(1);
        expect(screen.getByText("朝の港")).toBeInTheDocument();
    });

    it("🔴 開いた後に公開した写真は消さない。残した件数を言う", async () => {
        serve();
        await pickAll();
        mockUserFetch.mockImplementation(async (_path: string, init?: { method?: string }) => ({
            ok: true, status: 200, json: async () => (init?.method === "DELETE" ? {} : ROWS.map((r) => (r.id === "b" ? { ...r, published: true } : r))),
        }));
        fireEvent.click(await screen.findByRole("button", { name: "3件を削除する" }));
        await waitFor(() => expect(mockShowToast).toHaveBeenCalledWith("2件を削除しました。1件は公開済みなので、削除しませんでした", "success", expect.any(Number)));
        expect(deletes()).toEqual(["/photos/a", "/photos/c"]);
        expect(screen.queryByText("夜の橋"), "公開した写真が下書きに残っている").toBeNull();
    });

    it("🔴 一覧を読み直せなければ、1件も消さない", async () => {
        serve();
        await pickAll();
        mockUserFetch.mockResolvedValue({ ok: false, status: 500, json: async () => ({}) });
        fireEvent.click(await screen.findByRole("button", { name: "3件を削除する" }));
        expect(await screen.findByText(/1件も削除していません/)).toBeInTheDocument();
        expect(deletes()).toEqual([]);
        expect(screen.getByText("3件を選択")).toBeInTheDocument();
    });

    it("消している間は進みを出し、「やめる」で次の1件の前に止まる", async () => {
        serve();
        await pickAll();
        let release = () => {};
        mockUserFetch.mockImplementation(async (_path: string, init?: { method?: string }) => {
            if (init?.method !== "DELETE") return { ok: true, json: async () => ROWS };
            await new Promise<void>((r) => { release = r; });
            return { ok: true, status: 200, json: async () => ({}) };
        });
        fireEvent.click(await screen.findByRole("button", { name: "3件を削除する" }));
        expect(await screen.findByText("3件中0件")).toBeInTheDocument();
        release();
        expect(await screen.findByText("3件中1件")).toBeInTheDocument();
        await waitFor(() => expect(deletes()).toHaveLength(2));
        fireEvent.click(screen.getByRole("button", { name: "やめる" }));
        release();
        await waitFor(() => expect(mockShowToast).toHaveBeenCalledWith("2件を削除しました。残りの1件はそのままです", "success", expect.any(Number)));
        expect(deletes()).toHaveLength(2);
        expect(screen.queryByRole("dialog")).toBeNull();
        expect(screen.getByText("1件を選択")).toBeInTheDocument();
    });

    it("「削除する」の2度押しの2回目は「やめる」に数えない。頁を離れたら続きは送らない", async () => {
        serve();
        const view = await pickAll();
        let release = () => {};
        mockUserFetch.mockImplementation(async (_path: string, init?: { method?: string }) => {
            if (init?.method !== "DELETE") return { ok: true, json: async () => ROWS };
            await new Promise<void>((r) => { release = r; });
            return { ok: true, status: 200, json: async () => ({}) };
        });
        fireEvent.click(await screen.findByRole("button", { name: "3件を削除する" }), { detail: 1 });
        expect(screen.getByRole("dialog", { name: "下書きを削除しています" })).toBeInTheDocument();
        fireEvent.click(screen.getByRole("button", { name: "やめる" }), { detail: 2 });
        await waitFor(() => expect(deletes()).toHaveLength(1));
        view.unmount();
        release();
        await waitFor(() => expect(mockShowToast).toHaveBeenCalledWith("1件を削除しました。残りの2件はそのままです", "success", expect.any(Number)));
        expect(deletes()).toHaveLength(1);
    });

    it("個別の頁が残るときは、そのことも言う。断られた理由はそのまま出す", async () => {
        serve();
        await pickAll();
        mockUserFetch.mockImplementation(async (path: string, init?: { method?: string }) => {
            if (init?.method !== "DELETE") return { ok: true, json: async () => ROWS };
            return path.startsWith("/photos/c")
                ? { ok: false, status: 500, json: async () => ({ error: "画像の削除を完了できませんでした" }) }
                : { ok: true, status: 200, json: async () => ({ staticStale: true }) };
        });
        fireEvent.click(await screen.findByRole("button", { name: "3件を削除する" }));
        const alert = await screen.findByRole("alert");
        expect(alert.textContent).toContain("次のサイト更新まで残ることがあります");
        expect(alert.textContent).toContain("残りの1件は削除できませんでした。\n画像の削除を完了できませんでした");
    });

    it("全部消したら、フォーカスは頁の題へ移る", async () => {
        serve();
        await pickAll();
        fireEvent.click(await screen.findByRole("button", { name: "3件を削除する" }));
        expect(await screen.findByText("下書きはまだありません")).toBeInTheDocument();
        expect(screen.getByRole("heading", { level: 1 })).toHaveFocus();
    });

    it("署名の期限切れで取り直す間も、一覧と選んだ物を残す。無くなった物は選びから外す", async () => {
        const src = "https://cdn/a.jpg?Expires=1000&Signature=x&Key-Pair-Id=k";
        mockUserFetch.mockImplementation(async () => ({ ok: true, json: async () => ROWS.map((r) => (r.id === "a" ? { ...r, src } : r)) }));
        render(<DraftsPage />);
        fireEvent.click(await screen.findByRole("button", { name: "選ぶ" }));
        fireEvent.click(screen.getByRole("button", { name: "すべて" }));
        let answer: (v: unknown) => void = () => {};
        mockUserFetch.mockImplementation(() => new Promise((r) => { answer = r; }));
        const before = mockUserFetch.mock.calls.length;
        fireEvent.error([...document.querySelectorAll("img")].find((i) => i.src.includes("Expires"))!);
        await waitFor(() => expect(mockUserFetch.mock.calls.length).toBe(before + 1));
        expect(screen.getByText("3件を選択"), "一覧が骨組みに替わっている").toBeInTheDocument();
        answer({ ok: true, json: async () => ROWS.slice(0, 2) });
        expect(await screen.findByText("2件を選択")).toBeInTheDocument();
    });
});
