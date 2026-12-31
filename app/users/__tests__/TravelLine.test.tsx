import React from "react";
import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import TravelLine from "../TravelLine";
import JapanLineMap from "../../components/JapanLineMap";
import { LINE_MAP_H, LINE_MAP_SHAPES, LINE_MAP_W } from "../../../lib/data/japanLineMap";
import { PREFECTURES } from "../../../lib/data/prefectures";

const text = () => screen.queryByTestId("profile-travel-line")?.textContent;

describe("旅の一行", () => {
    it("自分の頁: 県、国と地域、距離。押すと本棚が開く", () => {
        const onOpen = vi.fn();
        render(<TravelLine prefSlugs={["kagawa", "kyoto", "hokkaido", "yamaguchi"]} countryCount={3} distanceKm={12480.4} isJa onOpen={onOpen} />);
        expect(text()).toBe("4県3つの国と地域12,480 km");
        fireEvent.click(screen.getByRole("button", { name: "旅の記録、4県、3つの国と地域、12,480 km。本棚を開く" }));
        expect(onOpen).toHaveBeenCalledTimes(1);
    });

    it("人の頁: 押せない一文", () => {
        render(<TravelLine countryCount={1} distanceKm={null} isJa />);
        expect(text()).toBe("1つの国と地域");
        expect(screen.queryByRole("button")).toBeNull();
    });

    it("並びは 地図、数、右端に ›。幅に入らなければ数だけを次の行へ送る", () => {
        render(<TravelLine prefSlugs={["kagawa"]} countryCount={3} distanceKm={12480} isJa={false} onOpen={() => {}} />);
        const [map, numbers, chevron] = [...screen.getByTestId("profile-travel-line").children];
        expect(map.className).toContain("w-[33px]");
        expect(numbers.className.split(/\s+/)).toEqual(expect.arrayContaining(["flex-1", "flex-wrap"]));
        expect(chevron.tagName.toLowerCase()).toBe("svg");
    });

    it("自分の頁で記録がまだ無ければ、色のつき方を言う。読んでいる間は骨組みで、読めなければ「もう一度」", () => {
        const onRetry = vi.fn();
        const props = { countryCount: 0, distanceKm: null, isJa: true, onOpen: () => {}, onRetry };
        const { rerender } = render(<TravelLine {...props} />);
        expect(text()).toBe("投稿すると、行った県に色がつきます");
        rerender(<TravelLine {...props} state="loading" />);
        expect(screen.getByRole("status").textContent).toBe("旅の記録、読み込み中");
        expect(screen.queryByRole("button")).toBeNull();
        rerender(<TravelLine {...props} state="failed" />);
        expect(text()).toContain("読み込めませんでした");
        fireEvent.click(screen.getByRole("button", { name: "もう一度" }));
        expect(onRetry).toHaveBeenCalledTimes(1);
    });

    it("10以上に「つ」を付けない。言える事が無ければ行ごと出さない", () => {
        const { rerender } = render(<TravelLine countryCount={12} distanceKm={null} isJa />);
        expect(text()).toBe("12の国と地域");
        rerender(<TravelLine countryCount={0} distanceKm={null} isJa />);
        expect(text()).toBeUndefined();
    });

    it("英語の単数と複数", () => {
        const { rerender } = render(<TravelLine prefSlugs={["kagawa"]} countryCount={1} distanceKm={5} isJa={false} onOpen={() => {}} />);
        expect(text()).toBe("1 prefecture1 country5 km");
        rerender(<TravelLine prefSlugs={["kagawa", "kyoto"]} countryCount={2} distanceKm={5} isJa={false} onOpen={() => {}} />);
        expect(text()).toBe("2 prefectures2 countries5 km");
    });
});

describe("小さい日本地図", () => {
    it("47県を描き、行った県だけ真鍮にする。縦横の比は iOS と同じ", () => {
        const { container } = render(<JapanLineMap visited={new Set(["kagawa", "okinawa"])} />);
        const paths = [...container.querySelectorAll("path")];
        expect(paths).toHaveLength(47);
        expect(paths.filter((p) => p.getAttribute("class") === "fill-accent").map((p) => p.dataset.visited)).toEqual(["kagawa", "okinawa"]);
        expect(LINE_MAP_H / LINE_MAP_W).toBeCloseTo(1.13, 1);
        expect(LINE_MAP_SHAPES.map(([slug]) => slug)).toEqual(PREFECTURES.map((p) => p.slug));
    });
});
