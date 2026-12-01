import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { FACE_INITIAL_SIZE_RATIO, faceInitial } from "../faceInitial";

/**
 * 顔写真の無い人の顔を名前の頭文字にする（2026-12-01 owner「推奨でお願い」・案の頁の案A）。
 * 答えの表 `faceInitial.cases.json` はアプリの `Tests/Fixtures/face-initials.json` と同じもの
 * （アプリの `FaceInitialTests` が同じ表を読む。Web とアプリで同じ名前から同じ字が出る）
 */
type Case = { why: string; displayName: string | null; username: string | null; expect: string | null };
const table = JSON.parse(readFileSync(join(process.cwd(), "lib/utils/__tests__/faceInitial.cases.json"), "utf8")) as { cases: Case[] };
const segmenter = new Intl.Segmenter(undefined, { granularity: "grapheme" });

describe("顔の頭文字", () => {
    it("表が十分ある", () => {
        expect(table.cases.length).toBeGreaterThanOrEqual(20);
    });

    it.each(table.cases.map((c) => [c.why, c] as const))("%s", (_why, c) => {
        const got = faceInitial(c.displayName, c.username);
        expect(got).toBe(c.expect);
        if (got) expect(Array.from(segmenter.segment(got)).length).toBe(1);
    });

    it("字の大きさは丸の幅の比（72 で約 30、32 で約 14）。アプリと同じ", () => {
        expect(FACE_INITIAL_SIZE_RATIO).toBe(0.42);
        expect(Math.abs(72 * FACE_INITIAL_SIZE_RATIO - 30)).toBeLessThan(0.5);
        expect(Math.abs(32 * FACE_INITIAL_SIZE_RATIO - 14)).toBeLessThan(0.7);
    });
});
