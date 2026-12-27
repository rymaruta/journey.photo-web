import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

// 設定の「Google などの検索に出さない」（2026-11-11 owner 承認・journey.photo-ios#526。呼び名は 2026-12-10 に iOS とそろえた）。
// 既定はオフ（表示する）。入切は `PUT /user/profile` に `{ searchHidden }` だけを送る。失敗したら元に戻す。

const mockUserFetch = vi.hoisted(() => vi.fn());
vi.mock("../../../../lib/utils/api", async (importActual) => ({
    ...(await importActual<typeof import("../../../../lib/utils/api")>()),
    userFetch: (...a: unknown[]) => mockUserFetch(...a),
}));

vi.mock("../../../i18n/context", () => ({ useLocale: () => ({ locale: "ja" }) }));
import SearchHiddenSetting from "../SearchHiddenSetting";
import { useOwnSettings } from "../ownSettings";

/** 画面（`page.tsx`）と同じく、値は `useOwnSettings` が1回だけ読んで渡す */
const Harness = () => <SearchHiddenSetting locale="ja" own={useOwnSettings()} />;

const LABEL = "Google などの検索に出さない";
const profile = (body: Record<string, unknown>, put: { ok: boolean; status?: number } = { ok: true }) =>
    mockUserFetch.mockImplementation(async (_url: string, init?: RequestInit) => {
        if (init?.method === "PUT") return { ok: put.ok, status: put.status ?? 200, json: async () => ({}) };
        return { ok: true, status: 200, json: async () => body };
    });

beforeEach(() => { mockUserFetch.mockReset(); localStorage.clear(); });

describe("設定: Google などの検索に出さない", () => {
    it("既定（項目が無い）はオフ", async () => {
        profile({ userId: "u1" });
        render(<Harness />);
        const sw = await screen.findByRole("switch", { name: LABEL });
        expect(sw.getAttribute("aria-checked")).toBe("false");
        expect(sw.className).toMatch(/min-h-\[44px\]/);
    });

    it("読めたら「プライバシー」の節として描く（iOS の設定と同じ呼び名）", async () => {
        profile({ userId: "u1" });
        render(<Harness />);
        const sw = await screen.findByRole("switch", { name: LABEL });
        expect(sw.closest("section")?.querySelector("h2")?.textContent).toBe("プライバシー");
    });

    it("押すと searchHidden: true だけを送る", async () => {
        profile({ userId: "u1", searchHidden: false });
        render(<Harness />);
        const sw = await screen.findByRole("switch", { name: LABEL });
        await userEvent.click(sw);
        const put = mockUserFetch.mock.calls.find((c) => (c[1] as RequestInit | undefined)?.method === "PUT");
        expect(JSON.parse(String((put![1] as RequestInit).body))).toEqual({ searchHidden: true });
        expect(sw.getAttribute("aria-checked")).toBe("true");
    });

    it("送れなければ元に戻して知らせる", async () => {
        profile({ userId: "u1", searchHidden: true }, { ok: false, status: 500 });
        render(<Harness />);
        const sw = await screen.findByRole("switch", { name: LABEL });
        await userEvent.click(sw);
        await waitFor(() => expect(sw.getAttribute("aria-checked")).toBe("true"));
        // 隠せたのかどうかが、文だけで分かる
        expect((await screen.findByRole("alert")).textContent).toContain("設定は前のままです。");
    });

    // 2026-12-26 板 Settings 7: 前は節ごと消えて、訳も次の一手も分からなかった
    it("読めなければ節を残し、入切の代わりに「もう一度読み込む」を出す。読み直すと戻る", async () => {
        mockUserFetch.mockResolvedValue({ ok: false, status: 500, json: async () => ({}) });
        render(<Harness />);
        const retry = await screen.findByRole("button", { name: "もう一度読み込む" });
        expect(screen.getByRole("heading", { name: "プライバシー" })).toBeInTheDocument();
        expect(screen.getByText(/今の設定を読み込めませんでした。/)).toBeInTheDocument();
        expect(screen.queryByRole("switch"), "今の値が分からないまま切り替えさせている").toBeNull();

        profile({ userId: "u1", searchHidden: true });
        await userEvent.click(retry);
        expect((await screen.findByRole("switch", { name: LABEL })).getAttribute("aria-checked")).toBe("true");
    });

    it("読む前から節の場所を取る（入切はまだ出さない）", () => {
        mockUserFetch.mockReturnValue(new Promise(() => {}));
        render(<Harness />);
        expect(screen.getByText(LABEL)).toBeInTheDocument();
        expect(screen.queryByRole("switch")).toBeNull();
    });
});
