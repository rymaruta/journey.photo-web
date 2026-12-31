import React from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

/** 自分のアルバムの中（`/user/albums/view?id=`）。招待リンクが無くても、作った人は中の写真を見られる */
const mockFetch = vi.hoisted(() => vi.fn());
const q = vi.hoisted(() => ({ id: "alb-1" }));
const gate = vi.hoisted(() => ({ current: "ok" }));
vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams(q.id ? `id=${q.id}` : "") }));
vi.mock("../../../../i18n/context", () => ({ useLocale: () => ({ locale: "ja" }) }));
vi.mock("../../../../../lib/hooks/useMemberGate", () => ({ useMemberGate: () => gate.current }));
vi.mock("../../../../../lib/utils/api", async (importOriginal) => ({
    ...(await importOriginal<Record<string, unknown>>()),
    userFetch: (...a: unknown[]) => mockFetch(...a),
}));

const Page = (await import("../page")).default;
const { metadata } = await import("../layout");

const photo = (id: string) => ({ id, src: `https://cdn/${id}.jpg`, thumbSrc: `https://cdn/t-${id}.jpg` });
const body = (photos: unknown[], next?: string) => ({ ok: true, status: 200, json: async () => ({ album: { id: "alb-1", title: "北欧の冬", createdAt: "", memberCount: 2 }, photos, next }) });

beforeEach(() => {
    q.id = "alb-1";
    gate.current = "ok";
    mockFetch.mockReset().mockResolvedValue(body([photo("p1"), photo("p2")]));
});

describe("自分のアルバムの中", () => {
    it("題、人数と枚数、写真、足す口。検索結果には出さない", async () => {
        render(<Page />);
        expect(await screen.findByRole("heading", { level: 1, name: "北欧の冬" })).toBeInTheDocument();
        expect(mockFetch).toHaveBeenCalledWith("/albums/alb-1");
        expect(screen.getByText("2人").parentElement!.textContent).toBe("2人2枚");
        expect(screen.getAllByRole("img", { name: /アルバムの写真/ })).toHaveLength(2);
        // 個別の頁がまだ無い写真でも開ける形
        expect(screen.getByRole("img", { name: "アルバムの写真 1枚目" }).closest("a")).toHaveAttribute("href", "/?photo=p1");
        const add = screen.getAllByRole("link", { name: "写真を足す" });
        for (const a of add) {
            expect(a).toHaveAttribute("href", "/user/upload?album=alb-1");
            expect(a.className).toContain("bg-primary");
        }
        expect(metadata.robots).toMatchObject({ index: false });
    });

    it("続きがある間は枚数を言わず、続きは重ねずに足す。だめなら読み直せる", async () => {
        mockFetch.mockResolvedValueOnce(body([photo("p1"), photo("p2")], "p2"));
        render(<Page />);
        await screen.findByText("2人");
        expect(screen.queryByText("2枚")).toBeNull();
        mockFetch.mockRejectedValueOnce(new Error("offline"));
        await userEvent.click(screen.getByRole("button", { name: "もっと見る" }));
        mockFetch.mockResolvedValueOnce(body([photo("p2"), photo("p3")]));
        await userEvent.click(await screen.findByRole("button", { name: "もう一度読み込む" }));
        expect(await screen.findByText("3枚")).toBeInTheDocument();
        expect(mockFetch).toHaveBeenLastCalledWith("/albums/alb-1?before=p2");
        expect(screen.queryByRole("button", { name: "もっと見る" })).toBeNull();
    });

    it("空なら、何が無いかと、最初の1枚を足す口（真鍮）", async () => {
        mockFetch.mockResolvedValue(body([]));
        render(<Page />);
        expect(await screen.findByRole("heading", { name: "まだ写真がありません" })).toBeInTheDocument();
        expect(screen.getAllByRole("link", { name: "最初の写真を足す" })[0].className).toContain("bg-accent-fill");
        expect(screen.queryByText("0枚")).toBeNull();
    });

    it("開けないアルバムと、読めなかっただけを混ぜない。どちらも読み直せる", async () => {
        mockFetch.mockResolvedValueOnce({ ok: false, status: 404 });
        const { unmount } = render(<Page />);
        expect(await screen.findByRole("alert")).toHaveTextContent(/アルバムを\s*開けませんでした/);
        unmount();
        mockFetch.mockResolvedValueOnce({ ok: false, status: 503 });
        render(<Page />);
        expect(await screen.findByRole("alert")).toHaveTextContent(/写真を\s*読み込めませんでした/);
        await userEvent.click(screen.getByRole("button", { name: "もう一度読み込む" }));
        expect(await screen.findByRole("heading", { level: 1, name: "北欧の冬" })).toBeInTheDocument();
    });

    it("ログインしていない人には案内だけ（読みに行かない）", () => {
        gate.current = "anonymous";
        render(<Page />);
        expect(screen.getByTestId("guest-notice")).toBeInTheDocument();
        expect(mockFetch).not.toHaveBeenCalled();
    });
});
