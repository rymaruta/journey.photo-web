import { describe, it, expect } from "vitest";
import type { Photo } from "../../data/photos";
import { arrangedForProfile } from "../photoOrder";
import table from "./photoArrange.cases.json";

describe("プロフィールの並び（答えの表はアプリと同じ）", () => {
    it.each(table.cases.map((c) => [c.why, c] as const))("%s", (_why, c) => {
        expect(arrangedForProfile(c.photos as Photo[], c.pinned).map((p) => p.id)).toEqual(c.expect);
    });
});
