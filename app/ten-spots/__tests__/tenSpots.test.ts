import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { TEN_SPOTS, jaDay, tenSpotsReady, tenSpotsRules } from "@/lib/data/tenSpots";

describe("10スポットの旅", () => {
    it("主催者の名前か問い合わせ先が欠けていたら公開しない", () => {
        expect(tenSpotsReady({ organizer: "", contact: "a@example.com" })).toBe(false);
        expect(tenSpotsReady({ organizer: "運営", contact: "" })).toBe(false);
        expect(tenSpotsReady({ organizer: "運営", contact: "まだ" })).toBe(false);
        expect(tenSpotsReady({ organizer: "運営", contact: "a@example.com" })).toBe(true);
    });

    it("始まり、終わり、当選の連絡の順", () => {
        expect(TEN_SPOTS.start < TEN_SPOTS.end && TEN_SPOTS.end < TEN_SPOTS.announce).toBe(true);
        expect(jaDay(TEN_SPOTS.end, false)).toBe("2月28日");
    });

    it("応募の決まりの数は設定と同じ", () => {
        const all = tenSpotsRules().map((r) => r.p).join("");
        expect(all).toContain(`${TEN_SPOTS.goal}か所で1口`);
        expect(all).toContain(`1人${TEN_SPOTS.maxEntries}口まで`);
        expect(all).toContain(`${TEN_SPOTS.winners}人が当たり`);
    });

    it("Amazon の決まった書き方と注記2点を守る", () => {
        const src = readFileSync("app/ten-spots/page.tsx", "utf8");
        expect(src).toContain("円分の Amazonギフトカード");
        expect(src).toContain("お問い合わせは Amazon ではお受けしておりません");
        expect(src).toContain("Amazon.com, Inc. またはその関連会社の商標です");
        expect(src).not.toMatch(/ギフト券|アマゾン/);
    });
});
