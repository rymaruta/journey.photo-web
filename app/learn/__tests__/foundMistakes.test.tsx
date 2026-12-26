import "react";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";

vi.mock("@/app/i18n/context", () => ({ useLocale: () => ({ locale: "ja", labels: {} }) }));

import ChapterPage from "../[slug]/page";
import { CHAPTERS } from "@/lib/data/learn/chapters";
import { Diagram } from "../_parts/Diagrams";

/**
 * 教科書の中身の間違い2つ（2026-12-23）。
 * - 図「露出の梯子」は「右ほど明るく写る」と書いてあるのに、シャッターと ISO の並びが逆だった
 * - 「よくある失敗」「まとめ」「撮影の手引き」は、印の色と字下げだけあって印そのものが出ていなかった
 *   （Tailwind の初期化が `ul` の印を消すので、印の指定を書かないと出ない）。印は真鍮の短い線（`globals.css` の `list-dash`）
 */
describe("図「露出の梯子」", () => {
    /** 図に出ている順（左から右）に、その行の値を取り出す */
    const row = (texts: string[], re: RegExp) => texts.filter((t) => re.test(t));
    /** 1/125 → 1/125 秒 */
    const seconds = (t: string) => 1 / Number(t.slice(2));

    it("どの行も、右へ1つ動くと光の量が約2倍になる（図の案内と同じ向き）", () => {
        const { container } = render(<Diagram id="exposure-ladder" caption="" />);
        const texts = Array.from(container.querySelectorAll("svg text")).map((t) => t.textContent ?? "");
        expect(texts.some((t) => /左ほど暗い.*右ほど明るく写る/.test(t))).toBe(true);

        const light = {
            // 光の量は F値の2乗に反比例、シャッターの秒数と ISO には比例
            F値: row(texts, /^F[\d.]+$/).map((t) => 1 / Number(t.slice(1)) ** 2),
            シャッター: row(texts, /^1\/\d+$/).map(seconds),
            ISO: row(texts, /^\d+$/).map(Number),
        };
        for (const [name, vals] of Object.entries(light)) {
            expect(vals, name).toHaveLength(5);
            for (let i = 1; i < vals.length; i++) {
                const ratio = vals[i] / vals[i - 1];
                expect(ratio, `${name} の ${i} 番目から ${i + 1} 番目`).toBeGreaterThan(1.8);
                expect(ratio, `${name} の ${i} 番目から ${i + 1} 番目`).toBeLessThan(2.2);
            }
        }
    });
});

/** 印を外す（`list-none`）と書いていない `ul` は箇条書き。真鍮の線の指定（`list-dash`）が無い物を集める */
const withoutMark = (root: HTMLElement) =>
    Array.from(root.querySelectorAll("main ul, article ul, section ul"))
        .filter((u) => !u.classList.contains("list-none") && !u.classList.contains("list-dash"))
        .map((u) => u.textContent?.slice(0, 24));

describe("箇条書きの印", () => {
    it("印は真鍮の線で、読み上げが一覧と分かる形（`list-style-type`）で出す", () => {
        const css = readFileSync(join(process.cwd(), "app/globals.css"), "utf-8");
        const rule = css.slice(css.indexOf("@utility list-dash"), css.indexOf("@utility eyebrow {"));
        expect(rule).toContain('list-style-type: "—"');
        expect(rule).toMatch(/::marker \{\s*color: var\(--color-accent\)/);
    });

    it("全部の章で、字下げした箇条書きに印が付く", async () => {
        for (const c of CHAPTERS) {
            const { container, unmount } = render(await ChapterPage({ params: Promise.resolve({ slug: c.slug }) }));
            expect(container.querySelectorAll("ul.list-dash").length, c.slug).toBeGreaterThan(0);
            expect(withoutMark(container), c.slug).toEqual([]);
            unmount();
        }
    });

    it("第1章（カメラの使い方）も同じ", async () => {
        const { default: BasicsPage } = await import("../camera-basics/page");
        const { container } = render(await BasicsPage());
        expect(screen.getAllByTestId("learn-lesson").length).toBeGreaterThan(0);
        expect(container.querySelectorAll("ul.list-dash").length).toBeGreaterThan(0);
        expect(withoutMark(container)).toEqual([]);
    });
});
