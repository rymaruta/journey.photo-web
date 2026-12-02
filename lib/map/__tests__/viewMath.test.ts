import { describe, it, expect } from "vitest";
import { fitView, regionForView, viewForRegion } from "../viewMath";
import { JAPAN_BOUNDS } from "../../utils/mapView";

/** 見ている所（ズーム）と、Apple の地図の見える範囲の読み替え */
describe("見ている所と見えている範囲", () => {
    const size = { width: 390, height: 520 };

    it("行って戻ると同じ所・同じズーム（描き手を替えても広げ具合を保つ）", () => {
        for (const v of [{ lat: 35.68, lng: 139.76, zoom: 12 }, { lat: 43.06, lng: 141.35, zoom: 5.5 }, { lat: -33.9, lng: 151.2, zoom: 9 }]) {
            const back = viewForRegion(regionForView(v, size), size);
            expect(back.lat).toBeCloseTo(v.lat, 6);
            expect(back.lng).toBeCloseTo(v.lng, 6);
            expect(back.zoom).toBeCloseTo(v.zoom, 6);
        }
    });

    it("ズームが1上がると幅は半分", () => {
        const a = regionForView({ lat: 35, lng: 135, zoom: 8 }, size);
        const b = regionForView({ lat: 35, lng: 135, zoom: 9 }, size);
        expect(b.lngDelta).toBeCloseTo(a.lngDelta / 2, 9);
        expect(b.latDelta).toBeLessThan(a.latDelta);
    });

    it("日本全体が枠に収まる（スマホの幅で 3〜5 のズーム）", () => {
        const v = fitView(JAPAN_BOUNDS, size, { padding: 8, maxZoom: 12, minZoom: 2 });
        expect(v.zoom).toBeGreaterThan(3);
        expect(v.zoom).toBeLessThan(5);
        const r = regionForView(v, size);
        expect(v.lng - r.lngDelta / 2).toBeLessThanOrEqual(JAPAN_BOUNDS.west);
        expect(v.lng + r.lngDelta / 2).toBeGreaterThanOrEqual(JAPAN_BOUNDS.east);
    });

    it("寄る上限・引く下限で止める。日付変更線をまたぐ範囲も測れる", () => {
        expect(fitView({ south: 35, west: 139, north: 35.0001, east: 139.0001 }, size, { padding: 0, maxZoom: 12, minZoom: 2 }).zoom).toBe(12);
        expect(fitView({ south: -80, west: -179, north: 80, east: 179 }, size, { padding: 0, maxZoom: 12, minZoom: 2 }).zoom).toBe(2);
        const pacific = fitView({ south: -20, west: 170, north: 0, east: -170 }, size, { padding: 0, maxZoom: 12, minZoom: 2 });
        expect(Math.abs(pacific.lng)).toBeGreaterThan(170);
        expect(pacific.zoom).toBeGreaterThan(3);
    });
});
