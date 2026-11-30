import { describe, it, expect } from "vitest";
import { calendarDaysAgo, relativeTime } from "../relativeTime";

/** 端末の時刻帯で組む（暦の日は端末の時計で数える） */
const at = (y: number, m: number, d: number, hh = 12, mm = 0) => new Date(y, m - 1, d, hh, mm).getTime();
const iso = (t: number) => new Date(t).toISOString();

// 2026-11-30 判断: iOS の `NotificationText.ago` と同じ決まり（コメントの時刻）
describe("relativeTime", () => {
    const now = at(2026, 11, 30, 1, 0);   // 午前1時

    it("今日は分と時間で言う", () => {
        expect(relativeTime(iso(now - 10_000), "ja", now)).toBe("たった今");
        expect(relativeTime(iso(now - 5 * 60_000), "ja", now)).toBe("5分前");
        expect(relativeTime(iso(now - 5 * 60_000), "en", now)).toBe("5m ago");
        expect(relativeTime(iso(at(2026, 11, 30, 0, 0)), "ja", now)).toBe("1時間前");
    });

    it("昨日は暦の日で数える（2時間前でも日付が変わっていれば昨日）", () => {
        expect(relativeTime(iso(at(2026, 11, 29, 23, 0)), "ja", now)).toBe("昨日");
        expect(relativeTime(iso(at(2026, 11, 29, 23, 0)), "en", now)).toBe("yesterday");
    });

    it("6日前までは「N日前」、それより前は日付（今年は年を省く）", () => {
        expect(relativeTime(iso(at(2026, 11, 24)), "ja", now)).toBe("6日前");
        expect(relativeTime(iso(at(2026, 11, 23)), "ja", now)).toBe("11月23日");
        expect(relativeTime(iso(at(2026, 9, 12)), "en", now)).toBe("September 12");
        expect(relativeTime(iso(at(2025, 9, 12)), "ja", now)).toBe("2025年9月12日");
        expect(relativeTime(iso(at(2025, 9, 12)), "en", now)).toBe("September 12, 2025");
    });

    it("先の時刻は「たった今」、読めない値は出さない", () => {
        expect(relativeTime(iso(now + 60 * 60_000), "ja", now)).toBe("たった今");
        expect(relativeTime("きのう", "ja", now)).toBe("");
    });
});

describe("calendarDaysAgo", () => {
    it("日付が何回変わったかで数える", () => {
        expect(calendarDaysAgo(at(2026, 11, 29, 23, 59), at(2026, 11, 30, 0, 1))).toBe(1);
        expect(calendarDaysAgo(at(2026, 11, 30, 0, 1), at(2026, 11, 30, 23, 59))).toBe(0);
    });
});
