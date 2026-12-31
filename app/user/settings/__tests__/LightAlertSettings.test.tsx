import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

// **設定の「通知」の節と、「旅と写真」の予報の行**（光と天気の知らせ・2026-10-11 owner）。
// - Pro でない人（自分のプロフィールの `pro` が偽）・読めなかったときは**節ごと出さない**
//   （Web では何も売らない＝入口も見せない）
// - Pro の人には一覧（/user/light）への行と「前の晩に知らせる」の入切
// - 入切は `PUT /user/profile` に `{ lightAlert }` だけを送る。失敗したら元に戻す

const mockUserFetch = vi.hoisted(() => vi.fn());
vi.mock("../../../../lib/utils/api", async (importActual) => ({
    ...(await importActual<typeof import("../../../../lib/utils/api")>()),
    userFetch: (...a: unknown[]) => mockUserFetch(...a),
}));

vi.mock("../../../i18n/context", () => ({ useLocale: () => ({ locale: "ja" }) }));
import { LightForecastRow, NotificationSettings } from "../LightAlertSettings";
import { useOwnSettings } from "../ownSettings";

/** 画面（`page.tsx`）と同じく、値は `useOwnSettings` が1回だけ読んで渡す */
const Harness = () => {
    const own = useOwnSettings();
    return <><NotificationSettings locale="ja" own={own} /><LightForecastRow locale="ja" own={own} /></>;
};

const profile = (body: Record<string, unknown>, put: { ok: boolean; status?: number } = { ok: true }) =>
    mockUserFetch.mockImplementation(async (url: string, init?: RequestInit) => {
        if (init?.method === "PUT") return { ok: put.ok, status: put.status ?? 200, json: async () => ({}) };
        return { ok: true, status: 200, json: async () => body };
    });

beforeEach(() => { mockUserFetch.mockReset(); localStorage.clear(); });

describe("設定: 光と天気の知らせ（Pro だけ）", () => {
    it("Pro でない人には行を出さない", async () => {
        profile({ userId: "u1", pro: false, lightAlert: true });
        const { container } = render(<Harness />);
        await waitFor(() => expect(mockUserFetch).toHaveBeenCalledWith("/user/profile"));
        await new Promise((r) => setTimeout(r, 0));
        expect(container.innerHTML).toBe("");
    });

    it("プロフィールが読めなければ出さない", async () => {
        mockUserFetch.mockResolvedValue({ ok: false, status: 500, json: async () => ({}) });
        const { container } = render(<Harness />);
        await waitFor(() => expect(mockUserFetch).toHaveBeenCalled());
        await new Promise((r) => setTimeout(r, 0));
        expect(container.innerHTML).toBe("");
    });

    it("Pro の人には一覧への行と入切（今の値）を出す", async () => {
        profile({ userId: "u1", pro: true, lightAlert: false });
        render(<Harness />);
        const link = await screen.findByRole("link", { name: /^朝焼けと夕焼けの予報/ });
        expect(link.getAttribute("href")).toBe("/user/light");
        // 題は iOS のメニューの1行に収まる短い名前。「行きたい場所の」は説明で補う（2026-12-21）
        expect(link.textContent).toContain("行きたい場所の今週の予報を見ます。");
        const sw = screen.getByRole("switch", { name: "朝焼けの前の晩に知らせる" });
        expect(sw.getAttribute("aria-checked")).toBe("false");
        expect(sw.className).toMatch(/min-h-\[44px\]/);
    });

    it("入切を押すと lightAlert だけを送る", async () => {
        profile({ userId: "u1", pro: true, lightAlert: true });
        render(<Harness />);
        const sw = await screen.findByRole("switch", { name: "朝焼けの前の晩に知らせる" });
        expect(sw.getAttribute("aria-checked")).toBe("true");
        await userEvent.click(sw);
        await waitFor(() => expect(mockUserFetch).toHaveBeenCalledWith("/user/profile", { method: "PUT", body: JSON.stringify({ lightAlert: false }) }));
        await waitFor(() => expect(sw.getAttribute("aria-checked")).toBe("false"));
    });

    it("送れなければ元に戻して理由を出す", async () => {
        profile({ userId: "u1", pro: true, lightAlert: true }, { ok: false, status: 500 });
        render(<Harness />);
        const sw = await screen.findByRole("switch", { name: "朝焼けの前の晩に知らせる" });
        await userEvent.click(sw);
        expect(await screen.findByRole("alert")).toBeTruthy();
        expect(sw.getAttribute("aria-checked")).toBe("true");
    });

    // 2026-12-26 板 Settings 7: 後から2行が入ると下の行が動くので、前に Pro と読めた端末では読む前から場所を取る
    it("前に Pro と読めた端末では、読む前から2行の場所を取る（入切はまだ出さない）", async () => {
        profile({ userId: "u1", pro: true, lightAlert: true });
        const first = render(<Harness />);
        await screen.findByRole("switch");
        first.unmount();

        mockUserFetch.mockReturnValue(new Promise(() => {}));
        render(<Harness />);
        expect(screen.getByRole("link", { name: /^朝焼けと夕焼けの予報/ })).toBeInTheDocument();
        expect(screen.getByText("朝焼けの前の晩に知らせる")).toBeInTheDocument();
        expect(screen.queryByRole("switch"), "値が分からないまま切り替えさせている").toBeNull();
    });

    it("控えがあっても、Pro でなくなっていれば出さず、控えも消す", async () => {
        localStorage.setItem("settings.pro.v1", "1");
        profile({ userId: "u1", pro: false });
        const { container } = render(<Harness />);
        await waitFor(() => expect(container.innerHTML).toBe(""));
        expect(localStorage.getItem("settings.pro.v1")).toBeNull();
    });
});
