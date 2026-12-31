import { describe, it, expect } from "vitest";
import type { Photo } from "../../data/photos";
import { asDaily, isDaily, photoHref, popularForProfile } from "../photoKind";
import { TRIP_ONLY_FIELDS } from "../../../api-user/src/dailyKind";

const trip = (i: number, likes = 0, more = {}): Photo => ({ id: `t${i}`, src: "s", createdAt: `2026-01-${String(i + 1).padStart(2, "0")}`, likes, ...more } as Photo);

describe("旅と日常", () => {
    it("日常に移した姿は、サーバーが返さない欄を全部落とす（足し忘れを見張る）", () => {
        const full = Object.fromEntries(TRIP_ONLY_FIELDS.map((f) => [f, "x"]));
        const out = asDaily({ id: "a", src: "s", description: "ひとこと", ...full } as unknown as Photo);
        expect(out).toEqual({ id: "a", src: "s", description: "ひとこと", kind: "daily" });
        expect(isDaily(out)).toBe(true);
    });
    it("日常は実行時の頁へ、旅は今までの頁へ", () => {
        expect(photoHref({ id: "a b", kind: "daily" })).toBe("/daily?id=a%20b");
        expect(photoHref({ id: "zz" })).toBe("/?photo=zz");
    });
});

describe("人気", () => {
    const thirteen = Array.from({ length: 13 }, (_, i) => trip(i, i < 5 ? i + 1 : 0));
    it("いいねの多い順。いいねの無い写真は入れず、同じ数なら新しい順", () => {
        expect(popularForProfile(thirteen).map((p) => p.id)).toEqual(["t4", "t3", "t2", "t1", "t0"]);
        const same = thirteen.map((p) => ({ ...p, likes: 1 }));
        expect(popularForProfile(same).map((p) => p.id)).toEqual(Array.from({ length: 12 }, (_, i) => `t${12 - i}`));
    });
    it("公開の旅が12枚以下、またはいいねの付いた写真が2枚以下なら出さない", () => {
        expect(popularForProfile(thirteen.slice(0, 12))).toEqual([]);
        expect(popularForProfile(thirteen.map((p, i) => ({ ...p, likes: i < 2 ? 9 : 0 })))).toEqual([]);
    });
    it("日常、下書き、公開範囲を絞った写真は、並びにも枚数にも入れない", () => {
        for (const more of [{ kind: "daily" }, { published: false }, { audience: "followers" }]) {
            expect(popularForProfile([...thirteen.slice(0, 12), trip(20, 99, more)])).toEqual([]);
            expect(popularForProfile([...thirteen, trip(20, 99, more)]).some((p) => p.id === "t20")).toBe(false);
        }
    });
});
