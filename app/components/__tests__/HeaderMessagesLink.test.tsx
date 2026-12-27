import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";

/**
 * 上のバーのメッセージ（ふきだし・札 journey.photo-ios#796・2026-12-02）。
 * ログインしている人だけ。行き先は Web に会話の画面ができるまで「メッセージの使い方」。
 * 未読の数は `GET /dm` の `unread`（リクエストは数えない）を件数バッジで出し、読み上げの名前に入れる。引けなければ数を出さない
 */
const authState = vi.hoisted(() => ({ current: { isAuthenticated: true, userId: "me" as string | null } }));
vi.mock("../../auth/context", () => ({ useAuth: () => authState.current }));
vi.mock("../../i18n/context", () => ({ useLocale: () => ({ locale: "ja" }) }));
vi.mock("@/lib/utils/log", () => ({ log: { warn: vi.fn(), error: vi.fn(), info: vi.fn() } }));
const dm = vi.hoisted(() => ({ status: 200, body: {} as unknown, calls: 0 }));
vi.mock("../../../lib/utils/api", () => ({
    userFetch: vi.fn(async () => { dm.calls++; return new Response(JSON.stringify(dm.body), { status: dm.status }); }),
}));
const { resetDmInbox } = await import("../../../lib/hooks/useDmInbox");
const HeaderMessagesLink = (await import("../HeaderMessagesLink")).default;

beforeEach(() => {
    authState.current = { isAuthenticated: true, userId: "me" };
    dm.status = 200;
    dm.calls = 0;
    dm.body = { unread: 2, items: [{ id: "a", name: "A", excerpt: "x", unread: 1, state: "accepted" }, { id: "r", name: "R", excerpt: "y", unread: 1, state: "request" }] };
    resetDmInbox();
});

describe("HeaderMessagesLink", () => {
    it("未読の会話の数を件数バッジで出し、名前でも言う。行き先はメッセージの使い方", async () => {
        render(<HeaderMessagesLink />);
        const link = await screen.findByRole("link", { name: "メッセージ 未読 2件、iPhone のアプリで読めます" });
        expect(link.getAttribute("href")).toBe("/help/messages");
        expect(screen.getByTestId("header-messages-badge").textContent).toBe("2");
        expect(screen.getByTestId("header-messages-badge").className).toContain("bg-accent");
    });

    // 押す前に行き先を言う（板 Dm の2）。札はマウスとキーボードの画面だけ・ふだんは描かない（幅を取らない）
    it("PC の小さな札が行き先を言う（読み上げには二度出さない）。100件以上は 99+ を右へずらす", async () => {
        dm.body = { unread: 120, items: [] };
        render(<HeaderMessagesLink />);
        const badge = await screen.findByTestId("header-messages-badge");
        expect(badge.textContent).toBe("99+");
        expect(badge.style.left).toBe("22px");
        const tip = screen.getByTestId("header-messages-tip");
        expect(tip).toHaveTextContent("未読 120件iPhone のアプリで読めます");
        expect(tip.getAttribute("aria-hidden")).toBe("true");
        expect(tip.className.split(/\s+/)).toEqual(expect.arrayContaining(["hidden", "lg:group-hover:flex", "lg:group-focus-visible:flex"]));
    });

    it("2つ描いても受信箱は1回だけ引く（ヘッダーと PC の柱で分け合う）", async () => {
        render(<><HeaderMessagesLink /><HeaderMessagesLink /></>);
        await waitFor(() => expect(screen.getAllByTestId("header-messages-badge")).toHaveLength(2));
        expect(dm.calls).toBe(1);
    });

    it("引けなかったら数を出さない（0 と言い切らない）", async () => {
        dm.status = 500;
        render(<HeaderMessagesLink />);
        await waitFor(() => expect(dm.calls).toBe(1));
        expect(screen.getByRole("link", { name: "メッセージ、iPhone のアプリで読めます" })).toBeTruthy();
        expect(screen.queryByTestId("header-messages-badge")).toBeNull();
    });

    it("読めなかったあとは、組み直したときにもう一度引く（失敗の答えを使い回さない）", async () => {
        dm.status = 500;
        const first = render(<HeaderMessagesLink />);
        await waitFor(() => expect(dm.calls).toBe(1));
        first.unmount();
        dm.status = 200;
        render(<HeaderMessagesLink />);
        await screen.findByRole("link", { name: "メッセージ 未読 2件、iPhone のアプリで読めます" });
        expect(dm.calls).toBe(2);
    });

    it("ログインしていなければ出さない・引かない", () => {
        authState.current = { isAuthenticated: false, userId: null };
        const { container } = render(<HeaderMessagesLink />);
        expect(container.innerHTML).toBe("");
        expect(dm.calls).toBe(0);
    });
});
