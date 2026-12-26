import { describe, it, expect } from "vitest";
import { renderToString } from "react-dom/server";
import { render, screen } from "@testing-library/react";
import HomeMoreRows from "../HomeMoreRows";
import { pickOfWeek, weeklyThemeFor, THEME_MIN_PHOTOS } from "@/lib/utils/weeklyTheme";
import type { HomeFirstSeats } from "@/lib/data/homeHero";

/** 今週のお題は、写真が足りない週には出さない（2026-12-25 owner・開いた先に1枚しか無かった） */

const theme = weeklyThemeFor();
const photos = (n: number) => Array.from({ length: n }, () => ({ tags: [theme.tag] }));
const seat = (slug: string, name: string) => ({ slug, name, region: "長野県", src: "", alt: "", credit: null });
const seats = { season: "winter", seasonJa: "冬", seasonEn: "Winter", spots: [seat("a", "上高地"), seat("b", "白川郷"), seat("c", "兼六園")] } as unknown as HomeFirstSeats;
const row = () => screen.queryByTestId("home-theme-row");

describe("ホームの「今週のお題」", () => {
    it("お題のタグの写真が8枚あれば、そのお題を出す", () => {
        expect(THEME_MIN_PHOTOS).toBe(8);
        render(<HomeMoreRows map={null} signedIn={false} photos={photos(8)} firstSeats={seats} />);
        expect(row()!.getAttribute("href")).toBe(`/search?tags=${encodeURIComponent(theme.tag)}`);
        expect(row()!.textContent).toContain(theme.title.ja);
        expect(row()!.textContent).toContain(theme.prompt.ja);
    });
    it("7枚なら、まだ写真の無い観光スポットのお題に替わる", () => {
        render(<HomeMoreRows map={null} signedIn={false} photos={[...photos(7), { tags: ["ほか"] }, {}]} firstSeats={seats} />);
        const s = pickOfWeek(seats.spots)!;
        expect(row()!.getAttribute("href")).toBe(`/spots/${s.slug}`);
        expect(row()!.textContent).toContain(`今週のお題「${s.name}」`);
        expect(row()!.textContent).toContain("最初の1枚を募集中");
        expect(row()!.textContent).not.toMatch(/[・·]/);
    });
    it("替わりの観光スポットも無ければ、行を出さない", () => {
        render(<HomeMoreRows map={null} signedIn photos={photos(1)} />);
        expect(row()).toBeNull();
        expect(screen.getByTestId("home-swipe-row")).toBeTruthy();
    });
    it("静的な HTML では、どの週かを決めない", () => {
        const html = renderToString(<HomeMoreRows map={null} signedIn={false} photos={photos(8)} firstSeats={seats} />);
        expect(html).toContain("みんなで同じテーマを撮る");
        expect(html).not.toContain(theme.title.ja);
    });
    it("替わりの観光スポットは同じ週なら同じ、週が替わると次へ。1周する", () => {
        const week = (n: number) => pickOfWeek(seats.spots, new Date(Date.UTC(2026, 11, 21 + 7 * n, 3)))!.slug;
        expect(pickOfWeek(seats.spots, new Date("2026-12-27T14:00:00Z"))!.slug).toBe(week(0));
        expect(new Set([week(0), week(1), week(2)]).size).toBe(3);
        expect(week(3)).toBe(week(0));
    });
});
