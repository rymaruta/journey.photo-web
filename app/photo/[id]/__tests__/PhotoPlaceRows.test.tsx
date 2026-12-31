import React from "react";
import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import type { SpotLink } from "@/lib/data/spotLink";

/** 題の下の場所の行（iOS の `placeRows` と `PhotoTrip.wishSlots`）。「行きたい」の中身は `SaveSpotButton` のテストが見る */
vi.mock("../../../components/SaveSpotButton", () => ({
    default: ({ slug, kind = "location", variant }: { slug: string; kind?: string; variant?: string }) => (
        <button type="button" data-testid="wish" data-kind={kind} data-variant={variant}>{slug}</button>
    ),
}));
const { default: PhotoPlaceRows, placeSharesSpotName } = await import("../PhotoPlaceRows");

const SPOT: SpotLink = { slug: "ginzan-onsen", name: "銀山温泉", region: "山形県 尾花沢市", cover: null, stage: "published" };
const row = (name: string, spot: SpotLink | null, href: string | null = "/location/x") =>
    render(<PhotoPlaceRows place={{ name, region: "" }} placeHref={href} placeSlug="x" spot={spot} locale="ja" />);

describe("PhotoPlaceRows", () => {
    it("観光スポットの無い写真: 撮影地の頁へのリンクと、撮影地の「行きたい」", () => {
        row("尾花沢", null);
        expect(screen.getByTestId("photo-place-open").getAttribute("href")).toBe("/location/x");
        const wish = screen.getByTestId("wish");
        expect([wish.dataset.kind, wish.dataset.variant, wish.textContent]).toEqual(["location", "pill", "x"]);
        expect(wish.closest("a"), "リンクの中に入れない").toBeNull();
    });

    it("名前が違う観光スポット: 2行に分け、「行きたい」は観光スポットの行だけ", () => {
        row("尾花沢", SPOT);
        const spot = screen.getByTestId("photo-place-spot");
        expect(spot.getAttribute("href")).toBe("/spots/ginzan-onsen");
        expect(spot.textContent).toBe("観光スポット銀山温泉");
        const wish = screen.getByTestId("wish");
        expect(wish.dataset.kind).toBe("spot");
        expect(wish.parentElement).toBe(spot.parentElement);
        expect(screen.getByTestId("photo-place").children).toHaveLength(2);
    });

    it("同じ名前なら1行に寄せる（リンクは2つとも残し、名前はくり返さない）", () => {
        row("銀山温泉", SPOT);
        expect(screen.getByTestId("photo-place").children).toHaveLength(1);
        expect(screen.getByTestId("photo-place").querySelectorAll("a")).toHaveLength(2);
        expect(screen.getByRole("link", { name: "観光スポット: 銀山温泉" }).textContent).toBe("観光スポット");
        expect(screen.getByTestId("wish").dataset.kind).toBe("spot");
    });

    it("日常の写真（撮影地の頁に載らない）は字だけ。撮影地も観光スポットも無ければ何も出さない", () => {
        const { unmount } = row("尾花沢", null, null);
        expect(screen.getByTestId("photo-place").textContent).toBe("尾花沢");
        expect(screen.getByTestId("photo-place").querySelector("a, button")).toBeNull();
        unmount();
        expect(row("", null).container.innerHTML).toBe("");
    });

    it("同じ名前かは、全角と半角、空白、かっこの後ろを無視して見る", () => {
        expect(placeSharesSpotName("ＵＳＪ（大阪）", "usj")).toBe(true);
        expect(placeSharesSpotName("金閣寺・京都", "金閣寺")).toBe(true);
        expect(placeSharesSpotName("銀閣寺", "金閣寺")).toBe(false);
        expect(placeSharesSpotName("", "")).toBe(false);
    });
});
