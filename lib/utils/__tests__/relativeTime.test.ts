import { describe, it, expect } from "vitest";
import { calendarDaysAgo, elapsedTime, pastDay, relativeTime, timeSince } from "../relativeTime";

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

// 2026-11-30 判断: 「何分前」を作るのは `elapsedTime` だけ。答えは iOS の `NotificationText.elapsed` と同じ
describe("elapsedTime", () => {
    it("iOS の NotificationText.elapsed と同じ答え", () => {
        const min = 60_000;
        const cases: [number, string, string][] = [
            [-5 * min, "たった今", "just now"],
            [30_000, "たった今", "just now"],
            [30 * min, "30分前", "30m ago"],
            [59 * min, "59分前", "59m ago"],
            [3 * 60 * min, "3時間前", "3h ago"],
            [23 * 60 * min, "23時間前", "23h ago"],
            [48 * 60 * min, "2日前", "2d ago"],
        ];
        for (const [ms, ja, en] of cases) {
            expect(elapsedTime(ms, "ja")).toBe(ja);
            expect(elapsedTime(ms, "en")).toBe(en);
        }
    });
});

// ストーリーの時刻（前の `lib/stories.ts` の `timeAgo`）。英語は「now」「2d」から iOS と同じ「just now」「2d ago」へ
describe("timeSince", () => {
    const NOW = Date.parse("2026-07-04T12:00:00Z");
    it("転がる時間で数える（暦の日をまたいでも「昨日」にしない・iOS の StoryPlayback.ago）", () => {
        expect(timeSince("2026-07-04T11:59:40Z", "ja", NOW)).toBe("たった今");
        expect(timeSince("2026-07-04T11:59:40Z", "en", NOW)).toBe("just now");
        expect(timeSince("2026-07-04T11:30:00Z", "ja", NOW)).toBe("30分前");
        expect(timeSince("2026-07-04T09:00:00Z", "ja", NOW)).toBe("3時間前");
        expect(timeSince("2026-07-04T09:00:00Z", "en", NOW)).toBe("3h ago");
        expect(timeSince("2026-07-03T16:00:00Z", "ja", NOW)).toBe("20時間前");
        expect(timeSince("2026-07-02T12:00:00Z", "en", NOW)).toBe("2d ago");
    });

    it("読めない値は空", () => {
        expect(timeSince("invalid", "ja", NOW)).toBe("");
    });
});

describe("pastDay", () => {
    const now = at(2026, 11, 30, 12, 0);
    it("昨日、6日前まで、それより前は日付（去年より前は年を付ける）", () => {
        expect(pastDay(at(2026, 11, 29), 1, "ja", now)).toBe("昨日");
        expect(pastDay(at(2026, 11, 24), 6, "ja", now)).toBe("6日前");
        expect(pastDay(at(2026, 11, 23), 7, "ja", now)).toBe("11月23日");
        expect(pastDay(at(2026, 10, 9), 52, "en", now)).toBe("October 9");
        expect(pastDay(at(2025, 10, 9), 417, "ja", now)).toBe("2025年10月9日");
        expect(pastDay(at(2025, 10, 9), 417, "en", now)).toBe("October 9, 2025");
    });
});
