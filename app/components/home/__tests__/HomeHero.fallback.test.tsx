import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor, cleanup } from "@testing-library/react";
import type { Photo } from "@/lib/data/photos";
import type { HomeHeroData } from "@/lib/data/homeHero";

const dropped = vi.hoisted(() => vi.fn(() => Promise.resolve()));
vi.mock("@/lib/utils/photoCache", () => ({ dropCachedPhoto: dropped }));

import HomeHero from "../HomeHero";

/** トップの大きな写真が読めないとき（2026-12-25「真っ黒で表示されない」） */

const hero: HomeHeroData = {
    season: "winter", href: "/spots/jigokudani-yaen", name: "地獄谷野猿公苑", area: "長野県",
    src: "/images/spots/jigokudani-yaen.jpg", alt: "", credit: null, chips: [],
};
const photo = (id: string) => ({
    id, src: `https://journey-photo.com/uploads/${id}.jpg`, srcAvif: `https://journey-photo.com/uploads/${id}_lg.avif`,
    title: "題", location: "フランス パリ オペラ・ガルニエ", displayName: "旅人A", width: 1920, height: 1280, dominantColor: "#783808",
}) as unknown as Photo;
const draw = (ids: string[]) => render(
    <HomeHero hero={hero} photos={ids.map((id) => ({ photo: photo(id), reason: "fixed" as const }))} stats={null} heading={<h1>見出し</h1>} locale="ja" />);

const link = () => screen.getByTestId("home-hero-photo");
const img = () => link().querySelector("img")!;
const caption = () => screen.getByTestId("home-hero-caption").textContent;

// happy-dom は読んでいない画像も「読み終わったが大きさ 0」と答える。ブラウザと同じ「まだ読んでいない」に揃える
let state: { complete: boolean; width: number };
let decode: () => Promise<void>;
beforeEach(() => {
    state = { complete: false, width: 0 };
    decode = () => Promise.resolve();
    dropped.mockClear();
    vi.spyOn(HTMLImageElement.prototype, "complete", "get").mockImplementation(() => state.complete);
    vi.spyOn(HTMLImageElement.prototype, "naturalWidth", "get").mockImplementation(() => state.width);
    HTMLImageElement.prototype.decode = () => decode();
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe("トップの大きな写真が読めないとき", () => {
    it("AVIF → 元の JPEG → 観光スポットの写真 → 色の面と観光スポットの名前、の順に下がる", () => {
        draw(["p1"]);
        expect(link().querySelector("source")).not.toBeNull();

        fireEvent.error(img());
        expect(link()).toHaveAttribute("data-kind", "user");
        expect(link().querySelector("source")).toBeNull();
        expect(caption()).toContain("オペラ・ガルニエ");

        fireEvent.error(img());
        expect(link()).toHaveAttribute("data-kind", "spot");
        expect(img().getAttribute("src")).toBe(hero.src);
        // 写真が替わったら、下の名前も替わる（別の人の写真として見せない）
        expect(caption()).toBe("地獄谷野猿公苑（長野県）");

        fireEvent.error(img());
        expect(link()).toHaveAttribute("data-kind", "none");
        expect(link().querySelector("img")).toBeNull();
        expect(link().style.background).toContain("linear-gradient");
        expect(caption()).toBe("地獄谷野猿公苑（長野県）");
    });

    it("失敗した写真の端末の控えを捨てる（控えが壊れていると、再読み込みでも直らない）", () => {
        draw(["p1"]);
        fireEvent.error(img());
        expect(dropped).toHaveBeenCalledTimes(1);
    });

    it("React が付く前に失敗し終えていた写真も見つける（error はもう来ない）", () => {
        state = { complete: true, width: 0 };
        draw(["p1"]);
        expect(link()).toHaveAttribute("data-kind", "none");
    });

    it("途中で切れた写真（大きさは分かるが描けない）も見つける", async () => {
        draw(["p1"]);
        state = { complete: true, width: 1600 };
        decode = () => Promise.reject(new Error("EncodingError"));
        fireEvent.load(img());
        await waitFor(() => expect(link().querySelector("source")).toBeNull());
    });

    it("読めた写真はそのまま。控えも捨てない", async () => {
        state = { complete: true, width: 1600 };
        draw(["p1"]);
        await Promise.resolve();
        expect(link().querySelector("source")).not.toBeNull();
        expect(dropped).not.toHaveBeenCalled();
    });

    it("写真が届くまでの面も黒くしない（代表色が黒に近い写真でもグラデーション）", () => {
        render(<HomeHero hero={hero} photos={[{ photo: { ...photo("dark"), dominantColor: "#080808" }, reason: "fixed" }]} stats={null} heading={<h1>見出し</h1>} locale="ja" />);
        expect(link().style.background).toContain("linear-gradient");
    });

    it("ランダム: 失敗した1枚だけが替わり、ほかの候補はそのまま。番号も保つ", () => {
        draw(["p1", "p2"]);
        const second = () => screen.getAllByTestId("home-hero-photo")[1];
        fireEvent.error(second().querySelector("img")!);
        fireEvent.error(second().querySelector("img")!);
        const links = screen.getAllByTestId("home-hero-photo");
        expect(links.map((l) => l.getAttribute("data-kind"))).toEqual(["user", "spot"]);
        expect(links.map((l) => l.closest("figure")!.getAttribute("data-hero-i"))).toEqual(["0", "1"]);
        expect(screen.getAllByTestId("home-hero-caption").map((c) => c.closest("figure")!.getAttribute("data-hero-i"))).toEqual(["0", "1"]);
    });
});

describe("LCP の写真の先読み", () => {
    const preloads = () => [...document.head.querySelectorAll('link[rel="preload"][as="image"]')].map((l) => l.getAttribute("href"));
    beforeEach(() => { document.head.querySelectorAll('link[rel="preload"]').forEach((l) => l.remove()); });

    it("1枚に決まっているときは AVIF を head で急いで読む", () => {
        draw(["only1"]);
        expect(preloads()).toEqual(["https://journey-photo.com/uploads/only1_lg.avif"]);
        const l = document.head.querySelector('link[rel="preload"]')!;
        expect([l.getAttribute("type"), l.getAttribute("fetchpriority")]).toEqual(["image/avif", "high"]);
    });

    it("ランダムのときは出さない（見せない写真まで落とさない）", () => {
        draw(["r1", "r2"]);
        expect(preloads()).toEqual([]);
    });
});
