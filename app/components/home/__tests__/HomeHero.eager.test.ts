import { describe, it, expect, afterEach } from "vitest";
import { HERO_EAGER_SCRIPT, HERO_PICK_SCRIPT } from "../HomeHero";

/**
 * トップの大きな写真を「ランダム」にしたとき（2026-12-21）。候補は全部 lazy で描くので、見せる1枚が決まったら
 * その1枚だけを eager と high に替える。隠した候補は lazy のまま（読まない）
 */
function heroSection(n: number): HTMLElement {
    const section = document.createElement("section");
    section.setAttribute("data-hero-n", String(n));
    for (let i = 0; i < n; i++) {
        const a = document.createElement("a");
        a.setAttribute("data-hero-i", String(i));
        const img = document.createElement("img");
        img.setAttribute("loading", "lazy");
        a.appendChild(img);
        section.appendChild(a);
    }
    document.body.appendChild(section);
    return section;
}

/** 描く前のスクリプトを、その section の中に置いたときと同じ形で走らせる */
const runIn = (section: HTMLElement, script: string) =>
    new Function("document", script)({ currentScript: { parentNode: section } });

afterEach(() => { document.body.innerHTML = ""; });

describe("HERO_EAGER_SCRIPT", () => {
    it("選んだ1枚だけを eager と high にし、ほかは lazy のまま", () => {
        const section = heroSection(3);
        section.setAttribute("data-hero-pick", "1");
        runIn(section, HERO_EAGER_SCRIPT);
        const imgs = [...section.querySelectorAll("img")];
        expect(imgs.map((i) => i.getAttribute("loading"))).toEqual(["lazy", "eager", "lazy"]);
        expect(imgs.map((i) => i.getAttribute("fetchpriority"))).toEqual([null, "high", null]);
    });

    it("選ぶスクリプトのあとに走らせると、選ばれた番号の写真が急いで読まれる", () => {
        const section = heroSection(4);
        runIn(section, HERO_PICK_SCRIPT);
        runIn(section, HERO_EAGER_SCRIPT);
        const pick = section.getAttribute("data-hero-pick");
        expect(pick).toMatch(/^[0-3]$/);
        const eager = [...section.querySelectorAll('img[loading="eager"]')];
        expect(eager).toHaveLength(1);
        expect(eager[0].parentElement!.getAttribute("data-hero-i")).toBe(pick);
    });

    it("番号が付いていなければ（選ぶスクリプトが走っていない）何も替えない", () => {
        const section = heroSection(2);
        runIn(section, HERO_EAGER_SCRIPT);
        expect(section.querySelectorAll('img[loading="eager"]')).toHaveLength(0);
    });
});
