import fs from "node:fs";
import { describe, expect, it } from "vitest";
import { MAP_PINS_URL, packPins, unpackPins } from "../mapPins";
import { spotPins } from "../../data/spotLink";

describe("地図の印を運ぶ形", () => {
    it("詰めて戻すと、台帳の全部が同じ中身になる", () => {
        const pins = spotPins();
        expect(pins.length).toBeGreaterThan(1000);
        expect(unpackPins(JSON.parse(JSON.stringify(packPins(pins))))).toEqual(JSON.parse(JSON.stringify(pins)));
    });

    it("形が違えば null（壊れた物を「0か所」と言わない）", () => {
        for (const bad of [null, [], {}, { regions: [], pins: [["a"]] }, { regions: [], pins: [["a", "b", 0, null, 1, 0]] }]) expect(unpackPins(bad)).toBeNull();
    });

    it("Service Worker が控える場所と同じ（圏外でも一覧が出る）", () => {
        expect(fs.readFileSync("public/sw.js", "utf8")).toContain(`const MAP_PINS_URL = "${MAP_PINS_URL}";`);
    });
});
