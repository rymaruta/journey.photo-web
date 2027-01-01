import { describe, it, expect } from "vitest";
import { photoFrameAspect, shortPlace } from "../editorialLayout";

describe("photoFrameAspect（写真の枠の比）", () => {
    it("写真の比のまま。細長すぎる物だけ収め、分からない物は 4:3", () => {
        expect(photoFrameAspect({ aspectRatio: 0.75 }, 0.5, 3)).toEqual({ frame: 0.75, exact: true });
        expect(photoFrameAspect({ width: 300, height: 200 }, 0.5, 3)).toEqual({ frame: 1.5, exact: true });
        expect(photoFrameAspect({ aspectRatio: 5 }, 0.5, 3)).toEqual({ frame: 3, exact: false });
        expect(photoFrameAspect({ aspectRatio: 0.2 }, 0.5, 3)).toEqual({ frame: 0.5, exact: false });
        for (const p of [{}, { aspectRatio: 0 }, { aspectRatio: NaN }, { width: 100, height: 0 }]) expect(photoFrameAspect(p)).toEqual({ frame: 4 / 3, exact: false });
    });
});

describe("shortPlace（iOS の HomeTileText.place と同じ）", () => {
    it.each([
        ["パリ, フランス", "パリ"],
        ["京都、日本", "京都"],
        ["東京，日本", "東京"],
        ["  山中湖  ", "山中湖"],
        ["", ""],
        [undefined, ""],
    ])("%s → %s", (input, out) => {
        expect(shortPlace(input as string | undefined)).toBe(out);
    });
});
