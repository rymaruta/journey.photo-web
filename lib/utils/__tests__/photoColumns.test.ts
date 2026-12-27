import { describe, it, expect } from "vitest";
import { captionHeight, columnFrame, placeInColumns, titleLines } from "../photoColumns";

const box = (frame: number, caption = 40) => ({ frame, caption });
const at = (s: { col: number }[]) => s.map((x) => x.col);

describe("いちばん短い列へ順に置く", () => {
    it("同じ高さなら左から。低い列が次を受け取る", () => {
        // 横長（低い）、縦長（高い）、横長、横長 → 3枚目は1列目、4枚目も1列目
        expect(at(placeInColumns([box(1.5), box(0.5), box(1.5), box(1.5)], 2, 20, 173))).toEqual([0, 1, 0, 0]);
        expect(at(placeInColumns(Array.from({ length: 8 }, () => box(1.5)), 4, 28, 265))).toEqual([0, 1, 2, 3, 0, 1, 2, 3]);
    });

    it("足しても、もう置いた写真は動かない（60枚の続き）", () => {
        const all = Array.from({ length: 130 }, (_, i) => box([1.5, 0.75, 1, 1.78][i % 4], [48, 66, 26][i % 3]));
        expect(placeInColumns(all, 4, 28, 265).slice(0, 60)).toEqual(placeInColumns(all.slice(0, 60), 4, 28, 265));
    });

    it("余白は、上にある写真の比の和と、字と隙間の和", () => {
        const s = placeInColumns([box(2, 48), box(0.5, 48), box(1, 48), box(1, 48)], 2, 20, 173);
        expect(s[2]).toEqual({ col: 0, ratio: 0.5, px: 68 });
        expect(s[3]).toEqual({ col: 0, ratio: 1.5, px: 136 });
    });
});

describe("字の高さの見積もり", () => {
    it("題の行数、カテゴリ、投稿者の行を足す。字が無ければ 0", () => {
        expect(captionHeight({ lines: 1, meta: true, credit: true })).toBe(8 + 22 + 18 + 20);
        // 明朝の題の並び（保存した写真）: 題 24、ほかの行は 20
        expect(captionHeight({ lines: 2, meta: true, credit: true, detail: true })).toBe(8 + 48 + 20 + 20);
        expect(captionHeight({ lines: 0, meta: false, credit: false })).toBe(0);
        expect(titleLines("", 10)).toBe(0);
        expect(titleLines("夕暮れの橋", 10)).toBe(1);
        expect(titleLines("青い海へのびる角島大橋を渡る夏の午後の光", 10)).toBe(2);
        expect(titleLines("Sunset", 10)).toBe(1);
    });
    it("写真の比はそのまま。大きさの分からない写真だけ 4:3", () => {
        expect(columnFrame({ width: 3000, height: 2000 })).toEqual({ frame: 1.5, exact: true });
        expect(columnFrame({}).exact).toBe(false);
        expect(columnFrame({}).frame).toBeCloseTo(4 / 3);
    });
});
