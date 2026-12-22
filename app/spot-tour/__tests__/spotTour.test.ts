import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { SPOT_TOUR, jaDay, spotTourReady, spotTourRules } from "@/lib/data/spotTour";

describe("20スポットの旅", () => {
    it("主催者の名前か問い合わせ先が欠けていたら公開しない", () => {
        expect(spotTourReady({ organizer: "", contact: "a@example.com" })).toBe(false);
        expect(spotTourReady({ organizer: "運営", contact: "" })).toBe(false);
        expect(spotTourReady({ organizer: "運営", contact: "まだ" })).toBe(false);
        expect(spotTourReady({ organizer: "運営", contact: "a@example.com" })).toBe(true);
    });

    it("始まり、終わり、当選の連絡の順", () => {
        expect(SPOT_TOUR.start < SPOT_TOUR.end && SPOT_TOUR.end < SPOT_TOUR.announce).toBe(true);
        expect(jaDay(SPOT_TOUR.end, false)).toBe("2月28日");
    });

    it("応募の決まりの数は設定と同じ", () => {
        const all = spotTourRules().map((r) => r.p).join("");
        expect(all).toContain(`${SPOT_TOUR.goal}か所そろえた人の中から、${SPOT_TOUR.winners}人`);
        // 1人1口。口数が増える決まりを書かない
        expect(all).toContain("1人1口");
        expect(all + readFileSync("app/spot-tour/page.tsx", "utf8")).not.toMatch(/口.{0,4}増え|もう1口/);
    });

    it("Amazon の決まった書き方と注記2点を守る", () => {
        const src = readFileSync("app/spot-tour/page.tsx", "utf8");
        expect(src).toContain("円分の Amazonギフトカード");
        expect(src).toContain("お問い合わせは Amazon ではお受けしておりません");
        expect(src).toContain("Amazon.com, Inc. またはその関連会社の商標です");
        expect(src).not.toMatch(/ギフト券|アマゾン/);
    });
});
