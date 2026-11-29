import { describe, it, expect } from "vitest";
import { profileColorRing, profileColorRingShadow, isHardToSeeOnBlack, isThemeColor, isNearBrass, colorDistance, isHiddenFromRing, RING_HIDDEN_NOTICE } from "../profileColorRing";

// 顔の周りのプロフィールの色の輪（2026-11-29 判断・iOS の `ProfileColorRingTests` と同じ答え）
describe("プロフィールの色の輪", () => {
    it("「なし」と読めない値には輪を出さない", () => {
        for (const v of [undefined, null, "", "   ", "red", "#12345", "#gggggg", 0x34d399]) {
            expect(profileColorRing(v), String(v)).toBeNull();
        }
    });

    it("選んだ色はそのまま（大文字・前後の空白は保存の形にそろえる）", () => {
        expect(profileColorRing("#34D399")).toBe("#34d399");
        expect(profileColorRing(" #38bdf8\n")).toBe("#38bdf8");
        expect(profileColorRing("#ffffff")).toBe("#ffffff");
        expect(profileColorRing("#f0565a")).toBe("#f0565a");
    });

    it("黒い地で見えにくい色は出さない（iOS の `isHardToSeeOnBlack` と同じ線引き）", () => {
        for (const hex of ["#000000", "#1a1a2e", "#202020", "#3b0a0a", "#1A1A2E"]) {
            expect(isHardToSeeOnBlack(hex.toLowerCase()), hex).toBe(true);
            expect(profileColorRing(hex), hex).toBeNull();
        }
    });

    it("真鍮に近い色は出さない（未見のストーリーの輪と見分けがつかない・iOS と同じ線引き）", () => {
        for (const hex of ["#c9a66b", "#C9A66B", "#e0c38c", "#bfa77a", "#e5c07b", "#f2a66b", "#a0826d"]) {
            expect(isNearBrass(hex.toLowerCase()), hex).toBe(true);
            expect(profileColorRing(hex), hex).toBeNull();
        }
        for (const hex of ["#d4af37", "#b8860b", "#fbbf24", "#ffd700", "#c0c0c0", "#ffffff", "#34d399"]) {
            expect(isNearBrass(hex), hex).toBe(false);
            expect(profileColorRing(hex), hex).toBe(hex);
        }
    });

    it("色の差の式（CIE76・iOS の `BrandPalette.colorDistance` と同じ値）", () => {
        expect(colorDistance("#c9a66b", "#c9a66b")).toBeCloseTo(0, 4);
        expect(colorDistance("#000000", "#ffffff")).toBeCloseTo(100, 0);
        expect(Math.abs(colorDistance("#c9a66b", "#d4af37") - 28.1)).toBeLessThan(0.2);
    });

    it("一言は輪に出ない色（暗い色と真鍮に近い色）のときだけ。輪の線引きと割れない", () => {
        for (const hex of ["#000000", "#1a1a2e", "#c9a66b", "#C9A66B", "#e0c38c", "#f2a66b"]) expect(isHiddenFromRing(hex), hex).toBe(true);
        for (const v of ["", "garbage", undefined, null, "#34d399", "#ffffff", "#d4af37", "#38bdf8"]) expect(isHiddenFromRing(v), String(v)).toBe(false);
        for (const hex of ["#000000", "#1a1a2e", "#3b0a0a", "#c9a66b", "#e0c38c", "#bfa77a", "#a0826d", "#34d399", "#ffffff", "#d4af37", "#fbbf24", "#f0565a", "#38bdf8"]) {
            expect(profileColorRing(hex) === null, hex).toBe(isHiddenFromRing(hex));
        }
    });

    it("一言の文（iOS の `ThemeColor.ringHiddenNotice` と同じ）。「・」で区切らない", () => {
        expect(RING_HIDDEN_NOTICE.ja).toBe("この色は顔の周りの輪には出ません。このままでも保存できます");
        expect(RING_HIDDEN_NOTICE.en).toBe("This color won't show as a ring around your photo. You can still save it.");
        expect(RING_HIDDEN_NOTICE.ja).not.toContain("・");
    });

    it("線は写真の縁に直に 2px の一色", () => {
        expect(profileColorRingShadow("#34d399")).toBe("inset 0 0 0 2px #34d399");
    });

    it("保存の形の判定（編集画面と同じ・大文字も読める）", () => {
        expect(isThemeColor("#34d399")).toBe(true);
        expect(isThemeColor("#34D399")).toBe(true);
        for (const v of ["", "#12345", " #34d399", "34d399", null, 1]) expect(isThemeColor(v), String(v)).toBe(false);
    });
});
