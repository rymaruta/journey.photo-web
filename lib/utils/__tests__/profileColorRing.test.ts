import { describe, it, expect } from "vitest";
import { profileColorRing, profileColorRingShadow, isHardToSeeOnBlack } from "../profileColorRing";

// 顔の周りのプロフィールの色の輪（2026-11-29 判断・iOS の `ProfileColorRingTests` と同じ答え）
describe("プロフィールの色の輪", () => {
    it("「なし」と読めない値には輪を出さない", () => {
        for (const v of [undefined, null, "", "   ", "red", "#12345", "#gggggg", 0x34d399]) {
            expect(profileColorRing(v), String(v)).toBeNull();
        }
    });

    it("選んだ色はそのまま（大文字・前後の空白は保存の形にそろえる）", () => {
        expect(profileColorRing("#34D399")).toEqual({ hex: "#34d399", outlined: false });
        expect(profileColorRing(" #38bdf8\n")).toEqual({ hex: "#38bdf8", outlined: false });
        expect(profileColorRing("#c9a66b")).toEqual({ hex: "#c9a66b", outlined: false });
    });

    it("黒い地で見えにくい色は、色を変えずに白い線を添える", () => {
        for (const hex of ["#000000", "#1a1a2e", "#202020", "#3b0a0a"]) {
            expect(isHardToSeeOnBlack(hex), hex).toBe(true);
            expect(profileColorRing(hex), hex).toEqual({ hex, outlined: true });
        }
        for (const hex of ["#ffffff", "#34d399", "#f0565a"]) {
            expect(profileColorRing(hex)?.outlined, hex).toBe(false);
        }
    });

    it("線は写真の縁に直に 2px（見えにくい色は外に白 35% の 1px を添え、色は 2px のまま）", () => {
        expect(profileColorRingShadow({ hex: "#34d399", outlined: false })).toBe("inset 0 0 0 2px #34d399");
        expect(profileColorRingShadow({ hex: "#1a1a2e", outlined: true }))
            .toBe("inset 0 0 0 1px rgba(255,255,255,0.35), inset 0 0 0 3px #1a1a2e");
    });
});
