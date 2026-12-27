import { describe, it, expect } from "vitest";
import { tripDayText, tripPeriodText } from "../tripDates";

describe("旅の日付の言い方", () => {
    const ja = (s?: string, e?: string) => tripPeriodText(s, e, false, 2026);
    it("同じ月なら帰りの月を省き、またげば書く", () => {
        expect(ja("2026-12-24", "2026-12-28")).toBe("12月24日（木）〜28日（月）");
        expect(ja("2026-11-30", "2026-12-01")).toBe("11月30日（月）〜12月1日（火）");
    });
    it("今年でない年は書く。年をまたいだら帰りにも書く", () => {
        expect(ja("2027-01-16", "2027-01-18")).toBe("2027年1月16日（土）〜18日（月）");
        expect(ja("2026-12-30", "2027-01-03")).toBe("12月30日（水）〜2027年1月3日（日）");
    });
    it("片方だけ、同じ日は1日。読めない値は出さない", () => {
        expect(ja("2026-12-24")).toBe("12月24日（木）");
        expect(ja(undefined, "2026-12-24")).toBe("12月24日（木）");
        expect(ja("2026-12-24", "2026-12-24")).toBe("12月24日（木）");
        expect(ja("こわれ", "2026-13-99")).toBe("");
        expect(tripDayText("", false)).toBe("");
    });
    it("英語", () => {
        expect(tripPeriodText("2026-12-24", "2026-12-28", true, 2026)).toBe("Thu, Dec 24 – Mon, Dec 28");
        expect(tripDayText("2027-01-16", true, 2026)).toBe("Sat, Jan 16, 2027");
    });
});
