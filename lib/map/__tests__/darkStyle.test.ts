import { describe, it, expect } from "vitest";
import { darkStyle, LABEL_LAYERS, MAP_COLORS } from "../darkStyle";

/** 予備の地図の暗い形（デザインの板「マップ」の色・日本語の地名） */
describe("予備の地図の形", () => {
    it("地名は日本語（name:ja）を先に出す", () => {
        const s = darkStyle("ja");
        for (const id of LABEL_LAYERS) {
            const layer = s.layers.find((l) => l.id === id) as { layout?: Record<string, unknown> };
            expect(layer, id).toBeTruthy();
            expect(layer.layout?.["text-field"]).toEqual(["coalesce", ["get", "name:ja"], ["get", "name"]]);
        }
    });

    it("色は板の黒地の色。真鍮（#C9A66B）は地図の絵に使わない（印だけ）", () => {
        const json = JSON.stringify(darkStyle("ja")).toLowerCase();
        expect(json).not.toContain("#c9a66b");
        expect(MAP_COLORS.water).toBe("#1d2b3c");
        expect(MAP_COLORS.park).toBe("#26392b");
        const bg = darkStyle("ja").layers[0] as { paint?: Record<string, unknown> };
        expect(bg.paint?.["background-color"]).toBe(MAP_COLORS.land);
    });

    it("地図のデータは OpenFreeMap の1つだけ（鍵の要る所・費用の出る所を足さない）", () => {
        const s = darkStyle("ja");
        expect(Object.keys(s.sources)).toEqual(["openmaptiles"]);
        expect(JSON.stringify(s)).not.toMatch(/key=|access_token|api_key/i);
    });
});
