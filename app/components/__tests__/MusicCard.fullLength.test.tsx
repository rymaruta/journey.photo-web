import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";

const play = vi.fn();
const stop = vi.fn();
vi.mock("../../music/MusicContext", () => ({
    useMusic: () => ({ queueKey: "bgm:u1", index: 0, playing: true, play, stop, next: vi.fn(), prev: vi.fn(), getAudio: () => null }),
}));
vi.mock("../SmoothProgress", () => ({ default: () => null }));
const MusicCard = (await import("../MusicCard")).default;

const PREVIEW = "https://audio-ssl.itunes.apple.com/a.m4a";

/**
 * 2026-12-16 owner「今のもできるし、フル尺もできる」: 1曲まるごとの動画（YouTube）を付けた曲は、行から聴ける。
 * 2026-12-26 の板で、行の下に動画を開く形から、曲名を押すと YouTube を開く形に変えた
 */
describe("MusicCard の札の行の1曲まるごと", () => {
    beforeEach(() => { play.mockClear(); stop.mockClear(); });
    const row = (song: Record<string, unknown>) =>
        <MusicCard queueKey="bgm:u1" songs={[{ title: "LADY", previewUrl: PREVIEW, ...song }]} label="マイBGM" locale="ja" row />;

    it("曲名の側は、流し始めの位置から YouTube を開くリンク。押したら試聴を止める（2つを同時に鳴らさない）", () => {
        render(row({ artist: "米津玄師", youtubeId: "dQw4w9WgXcQ", youtubeStart: 72 }));
        const link = screen.getByRole("link", { name: "LADY　米津玄師。この曲を最後まで聴く（YouTube を開く）" });
        expect(link.getAttribute("href")).toMatch(/^https:\/\/www\.youtube\.com\/watch\?v=dQw4w9WgXcQ&t=72/);
        expect(link.getAttribute("target")).toBe("_blank");
        link.addEventListener("click", (e) => e.preventDefault());
        fireEvent.click(link);
        expect(stop).toHaveBeenCalledTimes(1);
        expect(document.querySelector("iframe")).toBeNull();
    });

    it("動画の無い曲や、形の崩れた ID ではリンクにしない", () => {
        const { rerender } = render(row({}));
        expect(screen.queryByRole("link")).toBeNull();
        rerender(row({ youtubeId: "<script>" }));
        expect(screen.queryByRole("link")).toBeNull();
    });
});
