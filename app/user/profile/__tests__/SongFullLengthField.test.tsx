import React from "react";
import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import SongFullLengthField from "../SongFullLengthField";

/** 2026-12-16 owner: 編集の曲の行で、YouTube のリンクと流し始めを決める */
describe("SongFullLengthField", () => {
    it("リンクを貼ると ID と、リンクに付いた開始位置を返す。時刻を打つと開始位置が変わる", () => {
        const onChange = vi.fn();
        const { rerender } = render(<SongFullLengthField title="LADY" artist="米津玄師" locale="ja" onChange={onChange} />);
        fireEvent.click(screen.getByRole("button", { name: "1曲まるごと流す（YouTube のリンクを足す）" }));
        expect(screen.getByRole("link", { name: "YouTube でこの曲を探す" }).getAttribute("href")).toContain("youtube.com/results");
        fireEvent.change(screen.getByLabelText("YouTube のリンク"), { target: { value: "https://youtu.be/dQw4w9WgXcQ?t=72" } });
        expect(onChange).toHaveBeenLastCalledWith("dQw4w9WgXcQ", 72);
        rerender(<SongFullLengthField title="LADY" locale="ja" youtubeId="dQw4w9WgXcQ" youtubeStart={72} onChange={onChange} />);
        expect(screen.getByDisplayValue("1:12")).toBeTruthy();
        fireEvent.change(screen.getByDisplayValue("1:12"), { target: { value: "2:05" } });
        expect(onChange).toHaveBeenLastCalledWith("dQw4w9WgXcQ", 125);
        // 下見は勝手に鳴らさない
        expect(document.querySelector("iframe")!.getAttribute("src")).toContain("autoplay=0");
    });

    it("YouTube でないリンクは知らせて保存しない。外すと両方消す", () => {
        const onChange = vi.fn();
        render(<SongFullLengthField title="LADY" locale="ja" youtubeId="dQw4w9WgXcQ" onChange={onChange} />);
        fireEvent.click(screen.getByRole("button", { name: "1曲まるごと: 頭から" }));
        fireEvent.change(screen.getByLabelText("YouTube のリンク"), { target: { value: "https://example.com/x" } });
        expect(screen.getByRole("alert").textContent).toContain("YouTube の動画のリンクではない");
        expect(onChange).not.toHaveBeenCalled();
        fireEvent.click(screen.getByRole("button", { name: "リンクを外す" }));
        expect(onChange).toHaveBeenLastCalledWith(undefined, undefined);
    });
});
