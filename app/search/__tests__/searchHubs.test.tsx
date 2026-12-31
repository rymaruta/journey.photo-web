import React from "react";
import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";

const loc = vi.hoisted(() => ({ locale: "ja" }));
vi.mock("../../i18n/context", () => ({ useLocale: () => loc }));

import { PlaceSection, SeasonSection } from "../SearchHubs";
import CompositionSection from "../CompositionSection";
import { homePlaceCards } from "@/lib/data/homePlaceTiles";
import { searchSeasonCards } from "@/lib/data/searchSeasons";

const places = homePlaceCards([["hokkaido", 300], ["tokyo", 200], ["kyoto", 100]]);
const seasons = searchSeasonCards(new Date("2026-12-31T00:00:00Z"));

describe("「探す」の場所、季節、構図の段", () => {
    it("場所: 県の札（写真 3:2、名前と数は写真の下）と、47都道府県、海外の入口、出典", () => {
        render(<PlaceSection cards={places} />);
        const tiles = screen.getAllByTestId("search-hub-tile");
        expect(tiles.length).toBe(places.length);
        for (const t of tiles) {
            const img = t.querySelector("img")!;
            expect(img.className).toContain("aspect-[3/2]");
            expect(img.getAttribute("loading")).toBe("lazy");
            expect(img.nextElementSibling!.className).toContain("font-serif");
            expect(t.textContent).toMatch(/\d+か所$/);
        }
        expect(screen.getByRole("link", { name: "47都道府県から選ぶ" }).getAttribute("href")).toBe("/spots");
        expect(screen.getByRole("link", { name: "海外の国と地域から選ぶ" }).getAttribute("href")).toBe("/spots/area/overseas");
        expect(screen.getByTestId("search-places-credits").textContent).toContain(places[0].credit.author);
    });

    it("季節: 雪景色、桜、紅葉の札。春夏秋冬の頁へのリンク4本も残す", () => {
        render(<SeasonSection cards={seasons} />);
        const hrefs = [...screen.getByTestId("discover-seasons").querySelectorAll("a")].map((a) => a.getAttribute("href"));
        expect(hrefs.slice(0, 3)).toEqual(["/spots/snow", "/spots/sakura", "/spots/momiji"]);
        expect(hrefs).toEqual(expect.arrayContaining(["/spots/season/spring", "/spots/season/summer", "/spots/season/autumn", "/spots/season/winter"]));
        expect(screen.getByTestId("search-seasons-credits")).toBeTruthy();
    });

    it("札を出せなくても、入口は残る", () => {
        render(<><PlaceSection cards={[]} /><SeasonSection cards={[]} /></>);
        expect(screen.queryByTestId("search-hub-tile")).toBeNull();
        expect(screen.getByRole("link", { name: "47都道府県から選ぶ" })).toBeTruthy();
        expect(screen.getByRole("link", { name: "春" })).toBeTruthy();
    });

    it("構図: 三分割、対角線、日の丸、シンメトリーの線の札と「すべて見る」", () => {
        render(<CompositionSection />);
        const links = [...screen.getByTestId("discover-composition").querySelectorAll("a")];
        expect(links).toHaveLength(5);
        expect(links.map((a) => a.getAttribute("href"))).toEqual(["/composition", "/composition#thirds", "/composition#diagonals", "/composition#hinomaru", "/composition#symmetry"]);
        const names = ["三分割", "対角線", "日の丸", "シンメトリー"];
        expect(links.slice(1).map((a, i) => a.textContent!.includes(names[i]) && !!a.querySelector("svg"))).toEqual([true, true, true, true]);
    });

    it("英語の表示", () => {
        loc.locale = "en";
        render(<><PlaceSection cards={places} /><SeasonSection cards={seasons} /></>);
        expect(screen.getByRole("heading", { name: "Browse by place" })).toBeTruthy();
        expect(screen.getByRole("link", { name: "Overseas countries and regions" })).toBeTruthy();
        expect(screen.getByRole("link", { name: "Winter" })).toBeTruthy();
        loc.locale = "ja";
    });
});
