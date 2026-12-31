import { describe, it, expect } from "vitest";
import type { Photo } from "@/lib/data/photos";
import type { Trip } from "../tripBook";
import { kanjiMonth, shelfYears, spineHeight, spineName, spineTitle, spineWidth, tripYearMonth } from "../tripSpine";

// 本棚の背。寸法はアプリ（`TripBookshelf`）と同じ数
const trip = (id: string, day: string, locations: (string | undefined)[], place = locations[0] ?? ""): Trip => {
    const start = Date.parse(`${day}T00:00:00Z`) / 86_400_000;
    return { id, place, start, end: start, photos: locations.map((location, i) => ({ id: `${id}${i}`, location }) as Photo) } as unknown as Trip;
};

describe("背の寸法", () => {
    it("厚みは枚数で 40〜54、高さは日数で 200〜220。範囲の外でも突き抜けない", () => {
        expect([0, 2, 30, 60, 500].map(spineWidth)).toEqual([40, 40, 47, 54, 54]);
        expect([0, 1, 2, 5, 30].map(spineHeight)).toEqual([200, 200, 205, 220, 220]);
    });
});

describe("背の字", () => {
    it("県（短い形）→ 国 → 場所 → 「旅」の順", () => {
        expect(spineName(trip("a", "2026-01-01", ["香川県 観音寺市 高屋神社", "香川県 観音寺市 高屋神社", "京都府 京都市"]))).toBe("香川");
        expect(spineName(trip("b", "2026-01-01", ["東京都 港区"]))).toBe("東京");
        expect(spineName(trip("c", "2026-01-01", ["京都府 京都市 清水寺"]))).toBe("京都");
        expect(spineName(trip("d", "2026-01-01", ["北海道 富良野市"]))).toBe("北海道");
        expect(spineName(trip("e", "2026-01-01", ["パリ, フランス"]))).toBe("フランス");
        expect(spineName(trip("f", "2026-01-01", ["どこかの入り江"]))).toBe("どこかの入り江");
        expect(spineName(trip("g", "2026-01-01", [undefined]))).toBe("旅");
        // 県だけの撮影地と、短い名でも県になる
        expect(spineName(trip("h", "2026-01-01", ["東京タワー, 東京, 日本"]))).toBe("東京");
    });

    it("英語の画面では県も国も英語で、何も無ければ Trip", () => {
        const en = (l: string | undefined) => spineName(trip("a", "2026-01-01", [l]), false);
        expect([en("香川県 観音寺市"), en("Paris, France"), en("ニュージーランド"), en(undefined)]).toEqual(["Kagawa", "France", "New Zealand", "Trip"]);
    });

    it("6字まで。長ければ5字と「…」", () => {
        expect(spineTitle("オーストリア")).toBe("オーストリア");
        expect(spineTitle("オーストラリア")).toBe("オーストラ…");
        expect(spineTitle(" 香川 ")).toBe("香川");
    });

    it("月は漢数字", () => {
        expect([1, 10, 12].map(kanjiMonth)).toEqual(["一月", "十月", "十二月"]);
    });
});

describe("棚の段", () => {
    it("新しい年から。年の中は始まりの新しい順。元の並びは変えない", () => {
        const list = [trip("old", "2024-03-01", ["x"]), trip("spring", "2026-04-01", ["x"]), trip("autumn", "2026-10-01", ["x"])];
        expect(shelfYears(list).map((y) => [y.year, y.trips.map((t) => t.id)])).toEqual([[2026, ["autumn", "spring"]], [2024, ["old"]]]);
        expect(list.map((t) => t.id)).toEqual(["old", "spring", "autumn"]);
        expect(tripYearMonth(list[0])).toEqual({ year: 2024, month: 3 });
    });
});
