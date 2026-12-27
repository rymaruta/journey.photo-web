import React from "react";
import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";

const play = vi.fn();
const next = vi.fn();
const prev = vi.fn();
vi.mock("../../music/MusicContext", () => ({
    useMusic: () => ({ queueKey: "bgm:u1", index: 0, playing: false, play, next, prev, getAudio: () => null }),
}));
vi.mock("../SmoothProgress", () => ({ default: () => null }));
const MusicCard = (await import("../MusicCard")).default;

const SONGS = [
    { title: "LADY", artist: "米津玄師", previewUrl: "https://audio-ssl.itunes.apple.com/a.m4a" },
    { title: "Lemon", artist: "米津玄師", previewUrl: "https://audio-ssl.itunes.apple.com/b.m4a" },
];

/** 2026-12-26（板 People_profile の 5）: 塗りをやめた低い札。前・再生・次は 44 の印 */
describe("MusicCard の札の行（row）", () => {
    it("眉（何曲目）・曲名・歌い手と、44 の印が3つ。再生は線の丸（真鍮の塗りにしない）", () => {
        render(<MusicCard queueKey="bgm:u1" songs={SONGS} label="マイBGM" locale="ja" row />);
        const r = screen.getByRole("group", { name: "マイBGM" });
        expect(r).toBe(screen.getByTestId("music-row"));
        expect(r.textContent).toContain("マイBGM1/2");
        expect(r.textContent).toContain("LADY");
        expect(r.textContent).toContain("米津玄師");
        for (const name of ["前の曲", "再生する", "次の曲"]) expect(screen.getByRole("button", { name }).className).toContain("h-11 w-11");
        const btn = screen.getByRole("button", { name: "再生する" });
        expect(btn.className).toContain("ring-line-strong");
        expect(btn.className).not.toContain("bg-accent-fill");
        fireEvent.click(btn);
        expect(play).toHaveBeenCalled();
    });

    it("左へ払うと次の曲・右へ払うと前の曲。縦の動きでは送らない", () => {
        render(<MusicCard queueKey="bgm:u1" songs={SONGS} label="マイBGM" locale="ja" row />);
        const r = screen.getByTestId("music-row");
        fireEvent.pointerDown(r, { clientX: 200, clientY: 10 });
        fireEvent.pointerUp(r, { clientX: 100, clientY: 14 });
        expect(next).toHaveBeenCalledTimes(1);
        fireEvent.pointerDown(r, { clientX: 100, clientY: 10 });
        fireEvent.pointerUp(r, { clientX: 200, clientY: 12 });
        expect(prev).toHaveBeenCalledTimes(1);
        fireEvent.pointerDown(r, { clientX: 100, clientY: 10 });
        fireEvent.pointerUp(r, { clientX: 150, clientY: 200 });
        expect(next).toHaveBeenCalledTimes(1);
        expect(prev).toHaveBeenCalledTimes(1);
    });
});
