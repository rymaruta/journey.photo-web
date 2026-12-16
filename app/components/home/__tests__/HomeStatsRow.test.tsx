import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import React from "react";
import { render, screen } from "@testing-library/react";
import HomeStatsRow, { COUNT_UP_KEY, COUNT_UP_SCRIPT, countAt } from "../HomeStatsRow";

const STATS = { spots: 7250, countries: 63, prefectures: 47 };

/** 台本を、数の行に向けて走らせる（jsdom は React が書いた <script> を走らせない） */
function runScript(dl: Element) {
    const body = COUNT_UP_SCRIPT.replace("(document.currentScript&&document.currentScript.previousElementSibling)", "(arguments[0])");
    new Function(body)(dl);
}

describe("数の行の数え上がる動き（2026-12-16 ひゃんさん「おすすめで」）", () => {
    let reduced = false;
    beforeEach(() => {
        reduced = false;
        sessionStorage.clear();
        vi.stubGlobal("matchMedia", (q: string) => ({ matches: q.includes("reduce") ? reduced : false }));
    });
    afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

    it("HTML には本当の数が入っている（検索エンジンと JS が無い人が読む）", () => {
        render(<HomeStatsRow stats={STATS} locale="ja" />);
        expect(screen.getByTestId("home-stats").textContent).toBe("観光スポット7,250国と地域63都道府県47");
    });

    it("台本: 動かす人だけ 0 にして印を付け、本体が来なければ4秒後に本当の数へ戻す", () => {
        vi.useFakeTimers();
        render(<HomeStatsRow stats={STATS} locale="ja" />);
        const dl = screen.getByTestId("home-stats");
        runScript(dl);
        expect(dl.hasAttribute("data-counting")).toBe(true);
        expect(dl.textContent).toBe("観光スポット0国と地域0都道府県0");
        vi.advanceTimersByTime(4000);
        expect(dl.hasAttribute("data-counting")).toBe(false);
        expect(dl.textContent).toBe("観光スポット7,250国と地域63都道府県47");
    });

    it("台本: 動きを減らす設定の人と、このタブで一度見た人には何もしない", () => {
        render(<HomeStatsRow stats={STATS} locale="ja" />);
        const dl = screen.getByTestId("home-stats");
        reduced = true;
        runScript(dl);
        expect(dl.hasAttribute("data-counting")).toBe(false);
        expect(dl.textContent).toContain("7,250");
        reduced = false;
        sessionStorage.setItem(COUNT_UP_KEY, "1");
        runScript(dl);
        expect(dl.hasAttribute("data-counting")).toBe(false);
        expect(dl.textContent).toContain("7,250");
    });

    it("数え方: 0 から始まり、止まるときは本当の数ちょうど。途中で本当の数を越えない", () => {
        expect(countAt(7250, 0)).toBe(0);
        expect(countAt(7250, 1)).toBe(7250);
        expect(countAt(7250, 2)).toBe(7250);
        let prev = 0;
        for (let t = 0; t <= 1; t += 0.05) {
            const v = countAt(7250, t);
            expect(v).toBeGreaterThanOrEqual(prev);
            expect(v).toBeLessThanOrEqual(7250);
            prev = v;
        }
    });
});
