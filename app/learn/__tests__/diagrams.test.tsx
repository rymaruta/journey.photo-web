import "react";
import { describe, expect, it } from "vitest";
import { render } from "@testing-library/react";
import { Diagram } from "../_parts/Diagrams";
import { DIAGRAM_IDS, type DiagramId } from "@/lib/data/learn/diagramIds";

/** 図の中身の検算（2026-12-26 の組み直し）。絵の大きさ・向きが、書いてある数字と合っているか */
const draw = (id: DiagramId) => render(<Diagram id={id} caption="説明" />).container;
const num = (el: Element, name: string) => Number(el.getAttribute(name));

describe("教科書の図", () => {
    it("どの図も、読み上げの名前（role=img）が1つで、横に動かす入れ物を持たない", () => {
        for (const id of DIAGRAM_IDS) {
            const c = draw(id);
            const imgs = c.querySelectorAll("[role=img]");
            expect(imgs.length, id).toBe(1);
            expect(imgs[0].getAttribute("aria-label")!.length, id).toBeGreaterThan(10);
            expect(c.querySelector("[class*=overflow-x]"), id).toBeNull();
            // 絵の中に字を置かない（狭い画面で 12px を下回るため）
            expect(c.querySelector("svg text"), id).toBeNull();
        }
    });

    it("絞りの穴の直径は F値に反比例する（1段ごとに面積が半分）", () => {
        const holes = Array.from(draw("aperture-sizes").querySelectorAll("[data-f]"));
        expect(holes.map((h) => num(h, "data-f"))).toEqual([1.4, 2, 2.8, 4, 5.6, 8, 11, 16]);
        for (const h of holes) {
            const ratio = Number(/\* ([\d.]+)/.exec(h.querySelector("span")!.style.width)![1]);
            expect(ratio * num(h, "data-f")).toBeCloseTo(1.4, 1);
        }
    });

    it("ピントの合う帯は、どちらも被写体（中央）を含み、深い方が広く、奥に長い", () => {
        const [shallow, deep] = Array.from(draw("depth-of-field").querySelectorAll("[data-band]")).map((b) => b.getAttribute("data-band")!.split(",").map(Number));
        for (const [left, width] of [shallow, deep]) {
            expect(left).toBeLessThan(50);
            expect(left + width).toBeGreaterThan(50);
        }
        expect(deep[1]).toBeGreaterThan(shallow[1] * 3);
        expect(deep[0] + deep[1] - 50).toBeGreaterThan(50 - deep[0]);
    });

    it("棒の長さは値に比例する（手持ちの目安は焦点距離に比例、星の秒数は 500 ÷ 焦点距離）", () => {
        const bars = (id: DiagramId) => Array.from(draw(id).querySelectorAll("[data-bar]")).map((b) => num(b, "data-bar"));
        const hand = bars("handheld-rule");
        const star = bars("star-trail-rule");
        expect(hand.length).toBe(4);
        for (let i = 1; i < hand.length; i++) expect(hand[i] / hand[i - 1]).toBeCloseTo(2, 0);
        for (let i = 1; i < star.length; i++) expect(star[i]).toBeLessThan(star[i - 1]);
        expect(star[0] / star[star.length - 1]).toBeCloseTo(50 / 14, 0);
    });

    it("料理の図の「真上」は丸い皿、斜めと真横は順につぶれる", () => {
        const plates = Array.from(draw("shooting-angle").querySelectorAll("[data-plate]")).map((p) => num(p, "ry") / num(p, "rx"));
        expect(plates[0]).toBe(1);
        expect(plates[1]).toBeLessThan(plates[0]);
        expect(plates[2]).toBeLessThan(plates[1]);
    });
});
