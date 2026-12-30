import React from "react";
import { describe, it, expect, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";

/** ホームの部品の英語の表示（2026-12-02 札 journey.photo-ios#796 の確かめ役）。日本語が混ざらないこと */
vi.mock("../../i18n/context", () => ({ useLocale: () => ({ locale: "en", labels: {} }) }));
const HomeMoreRows = (await import("../home/HomeMoreRows")).default;
const PlaceTiles = (await import("../home/PlaceTiles")).default;
const { homePlaceCards } = await import("../../../lib/data/homePlaceTiles");

const hasJa = (t: string) => /[぀-ヿ一-鿿]/.test(t);

describe("英語の表示", () => {
    it("下の行（地図・スワイプ・お題）と読み上げの名前", () => {
        render(<HomeMoreRows map={null} signedIn={false} photos={[]} locale="en" />);
        const nav = screen.getByRole("navigation", { name: "More ways to explore" });
        expect(hasJa(nav.textContent ?? ""), nav.textContent ?? "").toBe(false);
    });

    it("場所の札の県の名前と読み上げ", () => {
        render(<PlaceTiles cards={homePlaceCards([["hokkaido", 75], ["kyoto", 93]])} locale="en" />);
        const tiles = screen.getAllByTestId("home-place-tile");
        expect(tiles.map((t) => t.getAttribute("aria-label"))).toEqual(["Hokkaido, 75 spots", "Kyoto, 93 spots"]);
        expect(within(tiles[0]).getByText("Hokkaido")).toBeTruthy();
        expect(screen.getByRole("link", { name: /All prefectures/ })).toBeTruthy();
    });
});
