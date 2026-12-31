import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { searchSeasonCards, searchSeasonOrder } from "../searchSeasons";
import { HOME_PLACE_TILES } from "../homePlaceTiles";
import { MAP_FILTER_KEY } from "../../utils/mapFilter";

const ROOT = path.resolve(__dirname, "../../..");

describe("「季節で探す」の札", () => {
    it("次に見頃が来る順に並ぶ", () => {
        expect(searchSeasonOrder(1)).toEqual(["snow", "sakura", "momiji"]);
        expect(searchSeasonOrder(4)).toEqual(["sakura", "momiji", "snow"]);
        expect(searchSeasonOrder(8)).toEqual(["momiji", "snow", "sakura"]);
    });

    it("月は日本時間で決める（UTC の2月末の夜は、日本では3月）", () => {
        expect(searchSeasonCards(new Date("2026-02-28T20:00:00Z"))[0].key).toBe("sakura");
    });

    it("行き先、件数、写真、出典がそろう。写真はサイトの中の縮小版で、場所の札と同じスポットを使わない", () => {
        const cards = searchSeasonCards(new Date("2026-12-31T00:00:00Z"));
        expect(cards.map((c) => c.href)).toEqual(["/spots/snow", "/spots/sakura", "/spots/momiji"]);
        for (const c of cards) {
            expect(c.count).toBeGreaterThan(0);
            expect(existsSync(path.join(ROOT, "public", c.src)), c.src).toBe(true);
            expect(c.credit.sourceUrl).toMatch(/^https:\/\/commons\.wikimedia\.org\/wiki\/File:/);
            expect(HOME_PLACE_TILES.map((t) => t.spot)).not.toContain(c.spot);
        }
    });

    it("地図へ語を渡す鍵は、地図の頁の鍵と同じ", () => {
        const map = readFileSync(path.join(ROOT, "app/map/MapPageClient.tsx"), "utf8");
        expect(map.includes(`"${MAP_FILTER_KEY}"`) || /import \{[^}]*MAP_FILTER_KEY[^}]*\}/.test(map)).toBe(true);
    });
});
