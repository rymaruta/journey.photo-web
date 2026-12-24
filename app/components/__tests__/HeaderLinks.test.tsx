import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { ROUTES } from "@/lib/routes";

const nav = vi.hoisted(() => ({ pathname: "/" }));
vi.mock("next/navigation", () => ({ usePathname: () => nav.pathname }));
const loc = vi.hoisted(() => ({ locale: "ja" }));
vi.mock("../../i18n/context", () => ({ useLocale: () => ({ locale: loc.locale, labels: {} }) }));
const track = vi.hoisted(() => vi.fn());
vi.mock("../../../lib/utils/analytics", () => ({ track }));

import HeaderLinks, { activeHeaderLink } from "../HeaderLinks";

beforeEach(() => { nav.pathname = "/"; loc.locale = "ja"; track.mockReset(); });
const links = () => Array.from(screen.getByRole("navigation").querySelectorAll("a"));

/** PC の上の帯の行き先4本（2026-12-24 owner 判断） */
describe("上の帯の行き先", () => {
    it("4本が、この並びと行き先で出る", () => {
        render(<HeaderLinks />);
        expect(links().map((a) => [a.textContent, a.getAttribute("href")])).toEqual([
            ["観光スポット", ROUTES.SPOTS], ["探す", ROUTES.SEARCH], ["マップ", ROUTES.MAP], ["写真とカメラの教科書", ROUTES.LEARN],
        ]);
    });

    it("1024px 未満では出さない（下のタブと同時に出さない）", () => {
        render(<HeaderLinks />);
        expect(screen.getByRole("navigation").className.split(/\s+/)).toEqual(expect.arrayContaining(["hidden", "lg:flex"]));
    });

    it("今いる頁の行き先を1本だけ示す。下の頁では aria-current=\"true\"", () => {
        for (const [path, href, current] of [
            [ROUTES.SPOTS, ROUTES.SPOTS, "page"], ["/spots/area/kyoto", ROUTES.SPOTS, "true"], ["/learn/camera-basics", ROUTES.LEARN, "true"],
            [ROUTES.USER_SEARCH, ROUTES.SEARCH, "true"], ["/map/", ROUTES.MAP, "page"],
        ] as const) {
            nav.pathname = path;
            const { unmount } = render(<HeaderLinks />);
            const on = links().filter((a) => a.hasAttribute("aria-current"));
            expect(on.map((a) => [a.getAttribute("href"), a.getAttribute("aria-current")]), path).toEqual([[href, current]]);
            expect(on[0].className.split(/\s+/)).toContain("text-accent");
            unmount();
        }
    });

    it("どの行き先の中でもない頁では、何も示さない（前の字が同じ別の頁も）", () => {
        for (const p of ["/", "/photo/a", "/users/u1", "/spotsx", "/mapping"]) expect(activeHeaderLink(p), p).toBeNull();
    });

    it("押すと nav_click（area=header）を数える", () => {
        render(<HeaderLinks />);
        links().forEach((a) => { a.addEventListener("click", (e) => e.preventDefault()); fireEvent.click(a); });
        expect(track.mock.calls).toEqual(["spots", "search", "map", "learn"].map((dest) => ["nav_click", { area: "header", dest }]));
    });

    it("英語でも4本が出る", () => {
        loc.locale = "en";
        render(<HeaderLinks />);
        expect(links().map((a) => a.textContent)).toEqual(["Photo spots", "Search", "Map", "Photography guides"]);
    });
});
