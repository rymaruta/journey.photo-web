import { describe, it, expect, vi } from "vitest";
import { createRequire } from "node:module";

/** 日常の写真（`api-user/src/dailyKind.ts`）を、台本が旅に混ぜないこと */
vi.stubEnv("PHOTOS_TABLE", "t");
vi.stubEnv("USERS_TABLE", "u");
const require = createRequire(import.meta.url);
const { isOnSite } = require("../sync-photos-from-ddb.js");
const { isPublicPhoto, PUBLIC_FEED_KEY } = require("../add-public-feed-index.js");
const { planTargets } = require("../geocode-locations.js");
const { splitItems } = await import("../link-photos-to-spots");
const { DAILY_KIND, DAILY_FEED_KEY, RESTRICTED_DAILY_FEED_KEY } = await import("../../api-user/src/dailyKind");
const { RESTRICTED_FEED_KEY } = await import("../../api-user/src/publicFeed");

const trip = { id: "t", src: "s", published: true, location: "京都" };
const daily = { ...trip, id: "d", kind: DAILY_KIND };

describe("台本は日常を旅に混ぜない", () => {
    it("photos.json に載せない（検索、サイトマップ、地図、作例はここから作る）", () => {
        expect([trip, daily, { ...trip, audience: "followers" }, { ...trip, published: false }].filter(isOnSite)).toEqual([trip]);
    });
    it("公開一覧の印の埋め直しで、日常と絞った写真を旅の印に書き直さない", () => {
        expect(isPublicPhoto(trip)).toBe(true);
        expect(isPublicPhoto(daily)).toBe(false);
        expect(isPublicPhoto({ ...trip, audience: "followers" })).toBe(false);
    });
    it("座標の補いと、観光スポットへの結びから外す", () => {
        expect(planTargets([trip, daily]).map((x: { id: string }) => x.id)).toEqual(["t"]);
        expect(splitItems([trip, daily]).photos.map((p) => p.id)).toEqual(["t"]);
    });
    it("4つの仕切りの印は全部違う", () => {
        expect(new Set([PUBLIC_FEED_KEY, RESTRICTED_FEED_KEY, DAILY_FEED_KEY, RESTRICTED_DAILY_FEED_KEY]).size).toBe(4);
    });
});
