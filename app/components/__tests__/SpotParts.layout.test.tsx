import React from "react";
import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { Head } from "../SpotParts";
import { SpotLineRows } from "../SpotRows";
import { SpotLightSection } from "../SpotGuideLight";
import type { Spot } from "@/lib/data/spots";

/** 観光スポットの頁の寸法のうち、実ブラウザで崩れて直したもの（jsdom は配置を計算しないので、組の名前で見張る） */
describe("観光スポットの頁の寸法", () => {
    it("節の題は、頁内のリンクで飛んだときに貼り付いたヘッダーの裏に隠れない", () => {
        render(<Head id="spot-access" eyebrow="行く前に">アクセス</Head>);
        expect(document.getElementById("spot-access")!.className).toMatch(/scroll-mt-\[calc\(var\(--header-h\)/);
    });

    it("県の一覧は 1024 では2列、1280 から3列（3列だと1024 で名前が切れる）", () => {
        const { container } = render(<SpotLineRows rows={[{ slug: "a", name: "高麗村石器時代住居跡" }]} isJa />);
        const list = container.querySelector("ul")!.className.split(" ");
        expect(list).toContain("lg:grid-cols-2");
        expect(list).toContain("xl:grid-cols-3");
    });

    it("朝と夕の札で名前と時刻を横に並べるのは 1280 から（1024 では途中で折れる）", () => {
        const spot = { slug: "x", name: "x", coords: { lat: 35, lng: 135 }, region: { country: "日本" } } as unknown as Spot;
        render(<SpotLightSection spot={spot} zone="Asia/Tokyo" light={null} sky={null} todayPref={null} isJa />);
        const rows = screen.getAllByTestId("spot-today-light-row");
        expect(rows.length).toBeGreaterThan(0);
        for (const r of rows) {
            expect(r.className).not.toMatch(/\blg:flex/);
            expect(r.className).toMatch(/\bxl:flex/);
        }
    });
});
