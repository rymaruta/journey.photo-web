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

/** 2026-12-16 owner「今のもできるし、フル尺もできる」: フル尺（YouTube）を付けた曲は、行から動画で聴ける */
describe("MusicCard の札の行のフル尺", () => {
    beforeEach(() => { play.mockClear(); stop.mockClear(); });

    it("フル尺を押すと試聴を止め、流し始めの位置から動画を開く。もう一度押すと閉じる", () => {
        render(<MusicCard queueKey="bgm:u1" songs={[{ title: "LADY", previewUrl: PREVIEW, youtubeId: "dQw4w9WgXcQ", youtubeStart: 72 }]} label="マイBGM" locale="ja" row />);
        const btn = screen.getByRole("button", { name: "フル尺で聴く（1:12 から）" });
        expect(screen.queryByTestId("music-full-length")).toBeNull();
        fireEvent.click(btn);
        expect(stop).toHaveBeenCalledTimes(1);
        const frame = screen.getByTestId("music-full-length").querySelector("iframe")!;
        expect(frame.getAttribute("src")).toContain("https://www.youtube.com/embed/dQw4w9WgXcQ?");
        expect(frame.getAttribute("src")).toContain("start=72");
        fireEvent.click(screen.getByRole("button", { name: "フル尺を閉じる" }));
        expect(screen.queryByTestId("music-full-length")).toBeNull();
    });

    it("試聴を流すと動画を閉じる（2つを同時に鳴らさない）", () => {
        render(<MusicCard queueKey="bgm:u1" songs={[{ title: "LADY", previewUrl: PREVIEW, youtubeId: "dQw4w9WgXcQ" }]} label="マイBGM" locale="ja" row />);
        fireEvent.click(screen.getByRole("button", { name: "フル尺で聴く" }));
        expect(screen.getByTestId("music-full-length")).toBeTruthy();
        fireEvent.click(screen.getByRole("button", { name: "一時停止" }));
        expect(play).toHaveBeenCalled();
        expect(screen.queryByTestId("music-full-length")).toBeNull();
    });

    it("フル尺の無い曲や、形の崩れた ID ではボタンを出さない", () => {
        const { rerender } = render(<MusicCard queueKey="bgm:u1" songs={[{ title: "LADY", previewUrl: PREVIEW }]} label="マイBGM" locale="ja" row />);
        expect(screen.queryByTestId("music-full-length-toggle")).toBeNull();
        rerender(<MusicCard queueKey="bgm:u1" songs={[{ title: "LADY", previewUrl: PREVIEW, youtubeId: "<script>" }]} label="マイBGM" locale="ja" row />);
        expect(screen.queryByTestId("music-full-length-toggle")).toBeNull();
    });
});
