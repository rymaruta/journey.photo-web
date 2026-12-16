import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

// 管理画面の「トップの大きな写真」。固定とランダムを切り替えて、利用者 API の口に送る
const mockShowToast = vi.hoisted(() => vi.fn());
const mockUserFetch = vi.hoisted(() => vi.fn());
vi.mock("../../i18n/context", () => ({ useLocale: () => ({ locale: "ja" }) }));
vi.mock("../../../lib/hooks/useToast", () => ({ useToast: () => ({ showToast: mockShowToast }) }));
vi.mock("../../../lib/utils/api", async (importActual) => ({
    ...(await importActual<typeof import("../../../lib/utils/api")>()),
    userFetch: (...a: unknown[]) => mockUserFetch(...a),
}));

const SiteHeroPanel = (await import("../SiteHeroPanel")).default;

const choice = (id: string, title: string) => ({ id, thumb: `https://cdn/${id}.webp`, title, location: "", width: 2400, height: 1600 });
const ok = (body: unknown) => ({ ok: true, status: 200, json: async () => body });
const GET = { setting: { mode: "fixed", photoId: "a" }, updatedAt: null, current: choice("a", "棚田"), choices: [choice("a", "棚田"), choice("b", "海")] };

beforeEach(() => {
    mockShowToast.mockReset();
    mockUserFetch.mockReset();
});

describe("SiteHeroPanel", () => {
    it("いまの設定を見せ、変えるまで保存は押せない", async () => {
        mockUserFetch.mockResolvedValue(ok(GET));
        render(<SiteHeroPanel />);
        expect(await screen.findByText("いま: 固定「棚田」")).toBeTruthy();
        expect((screen.getByRole("button", { name: "保存する" }) as HTMLButtonElement).disabled).toBe(true);
        expect(screen.getByRole("button", { name: "棚田" }).getAttribute("aria-pressed")).toBe("true");
    });

    it("別の写真を選んで保存すると、その写真の固定を送る", async () => {
        mockUserFetch.mockResolvedValueOnce(ok(GET)).mockResolvedValueOnce(ok({ rebuild: true })).mockResolvedValue(ok(GET));
        render(<SiteHeroPanel />);
        await userEvent.click(await screen.findByRole("button", { name: "海" }));
        await userEvent.click(screen.getByRole("button", { name: "保存する" }));
        await waitFor(() => expect(mockUserFetch).toHaveBeenCalledTimes(3));
        const [path, init] = mockUserFetch.mock.calls[1];
        expect(path).toBe("/user/admin/site-hero");
        expect(init.method).toBe("PUT");
        expect(JSON.parse(init.body)).toEqual({ mode: "fixed", photoId: "b" });
        expect(mockShowToast).toHaveBeenCalledWith("保存しました。数分でトップに出ます", "success");
    });

    it("ランダムに切り替えて範囲を選ぶと、その範囲を送る（ownerId は送らない）", async () => {
        mockUserFetch.mockResolvedValueOnce(ok(GET)).mockResolvedValueOnce(ok({ rebuild: false })).mockResolvedValue(ok(GET));
        render(<SiteHeroPanel />);
        await userEvent.click(await screen.findByRole("radio", { name: "ランダム" }));
        await userEvent.click(screen.getByRole("radio", { name: "いまの季節" }));
        await userEvent.click(screen.getByRole("button", { name: "保存する" }));
        await waitFor(() => expect(mockUserFetch).toHaveBeenCalledTimes(3));
        expect(JSON.parse(mockUserFetch.mock.calls[1][1].body)).toEqual({ mode: "random", scope: "season" });
        expect(mockShowToast).toHaveBeenCalledWith("保存しました。次にサイトを作り直したときにトップに出ます", "success");
    });

    it("読めなかったら「もう一度」を出し、空の一覧に見せない", async () => {
        mockUserFetch.mockResolvedValueOnce({ ok: false, status: 500, json: async () => ({}) }).mockResolvedValue(ok(GET));
        render(<SiteHeroPanel />);
        expect(await screen.findByText("設定を読み込めませんでした")).toBeTruthy();
        expect(screen.queryByText(/大きく出せる写真がまだありません/)).toBeNull();
        await userEvent.click(screen.getByRole("button", { name: "もう一度" }));
        expect(await screen.findByText("いま: 固定「棚田」")).toBeTruthy();
    });
});
