import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";

// ホームの上の「日常」（2026-12-31 owner）。1枚も無ければ字を出さない

const userFetch = vi.hoisted(() => vi.fn());
vi.mock("next/dynamic", () => ({ default: () => () => null }));
vi.mock("@/lib/utils/api", async (o) => ({ ...(await o<Record<string, unknown>>()), userFetch, publicFetch: vi.fn() }));
vi.mock("@/lib/hooks/useToast", () => ({ useToast: () => ({ showToast: vi.fn() }) }));
vi.mock("@/lib/hooks/useSavedSpots", () => ({ useSavedSpots: () => ({ slugs: [], pending: false, failed: false }) }));
vi.mock("../../TimelineFeed", () => ({ default: () => <div data-testid="following" /> }));
vi.mock("../HomeMoreRows", () => ({ default: () => null }));

import MemberHome from "../MemberHome";

const daily = (id: string) => ({ id, src: "s", kind: "daily", displayName: "mio" });
const show = (onScope = vi.fn()) => {
    render(<MemberHome locale="ja" userId="me" scope="following" onScope={onScope} recommended={[]} allPhotos={[]} loaded failed={false}
        onRetry={vi.fn()} placeCards={[]} seasonal={null} map={null} firstPostIds={new Set()} featured={null} offlineBand={null} />);
    return onScope;
};
const answer = (...pages: unknown[]) => {
    for (const p of pages) userFetch.mockResolvedValueOnce({ ok: true, status: 200, json: async () => p });
};
const tabs = () => screen.getAllByRole("tab").map((t) => t.textContent);

beforeEach(() => { userFetch.mockReset(); window.sessionStorage.clear(); });

describe("ホームの日常", () => {
    it("日常があれば札が出て、押すと日常だけが並ぶ。ほかの札へ戻れる", async () => {
        answer({ items: [daily("d1"), { id: "t1", src: "s" }], nextCursor: null });
        const onScope = show();
        fireEvent.click(await screen.findByRole("tab", { name: "日常" }));
        const links = [...screen.getByTestId("home-daily").querySelectorAll("a")].map((a) => a.getAttribute("href"));
        expect(links).toEqual(["/daily?id=d1"]);
        expect(onScope).not.toHaveBeenCalled();
        fireEvent.click(screen.getByRole("tab", { name: "フォロー中" }));
        expect(screen.getByTestId("following")).toBeInTheDocument();
        expect(onScope).toHaveBeenCalledWith("following");
    });
    it("1枚も無い、読めない回は、字を出さない", async () => {
        answer({ items: [], nextCursor: null });
        show();
        await waitFor(() => expect(userFetch).toHaveBeenCalledTimes(1));
        expect(tabs()).toEqual(["フォロー中", "おすすめ"]);
    });
    it("空なのに続きがある回は、続きを読んで決める", async () => {
        answer({ items: [], nextCursor: "c1" }, { items: [daily("d2")], nextCursor: null });
        show();
        await waitFor(() => expect(tabs()).toEqual(["フォロー中", "おすすめ", "日常"]));
        expect(userFetch.mock.calls[1][0]).toContain("cursor=c1");
    });
});
