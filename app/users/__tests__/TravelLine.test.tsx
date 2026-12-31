import React from "react";
import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import TravelLine from "../TravelLine";

const text = () => screen.queryByTestId("profile-travel-line")?.textContent;

describe("旅の一行", () => {
    it("自分の頁: 県、国と地域、距離。押すと本棚が開く", () => {
        const onOpen = vi.fn();
        render(<TravelLine prefCount={4} countryCount={3} distanceKm={12480.4} isJa onOpen={onOpen} />);
        expect(text()).toBe("4県3つの国と地域12,480 km");
        fireEvent.click(screen.getByRole("button", { name: "旅の記録、4県、3つの国と地域、12,480 km。本棚を開く" }));
        expect(onOpen).toHaveBeenCalledTimes(1);
    });

    it("人の頁: 押せない一文", () => {
        render(<TravelLine countryCount={1} distanceKm={null} isJa />);
        expect(text()).toBe("1つの国と地域");
        expect(screen.queryByRole("button")).toBeNull();
    });

    it("幅に入らなければ次の行へ送る。押せる印は最後の数と離さない", () => {
        render(<TravelLine prefCount={4} countryCount={3} distanceKm={12480} isJa={false} onOpen={() => {}} />);
        const row = screen.getByTestId("profile-travel-line");
        expect(row.className).toContain("flex-wrap");
        expect(row.lastElementChild!.textContent).toBe("12,480 km");
        expect(row.lastElementChild!.querySelector("svg")).not.toBeNull();
    });

    it("10以上に「つ」を付けない。言える事が無ければ行ごと出さない", () => {
        const { rerender } = render(<TravelLine countryCount={12} distanceKm={null} isJa />);
        expect(text()).toBe("12の国と地域");
        rerender(<TravelLine countryCount={0} distanceKm={null} isJa />);
        expect(text()).toBeUndefined();
    });

    it("英語の単数と複数", () => {
        const { rerender } = render(<TravelLine prefCount={1} countryCount={1} distanceKm={5} isJa={false} />);
        expect(text()).toBe("1 prefecture1 country or region5 km");
        rerender(<TravelLine prefCount={2} countryCount={2} distanceKm={5} isJa={false} />);
        expect(text()).toBe("2 prefectures2 countries and regions5 km");
    });
});
