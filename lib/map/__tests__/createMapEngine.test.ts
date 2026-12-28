import { describe, it, expect, beforeEach, vi } from "vitest";
import { createFallbackEngine, createMapEngine, engineDeps } from "../createMapEngine";
import type { EngineOptions, MapEngine } from "../engine";

/** どちらの描き手で描くか（札 journey.photo-ios#798）。トークンが取れなければ予備の地図 */
const fake = (kind: "mapkit" | "maplibre") => ({ kind }) as MapEngine;
const opts = {} as EngineOptions;
let tokenCalls = 0;
let mapkitCalls = 0;
let maplibreCalls = 0;

beforeEach(() => {
    tokenCalls = 0; mapkitCalls = 0; maplibreCalls = 0;
    engineDeps.mapkit = async () => { mapkitCalls++; return fake("mapkit"); };
    engineDeps.warmUp = () => undefined;
    engineDeps.maplibre = async () => { maplibreCalls++; return fake("maplibre"); };
});
const container = () => document.createElement("div");

describe("描き手を選ぶ", () => {
    it("トークンが取れたら Apple の地図。トークンは地図1つにつき1回だけ取りに行く", async () => {
        engineDeps.requestToken = async () => { tokenCalls++; return { token: "t", expiresAt: Date.now() + 1e6 }; };
        expect((await createMapEngine(container(), opts)).kind).toBe("mapkit");
        expect(tokenCalls).toBe(1);
        expect(maplibreCalls).toBe(0);
    });

    it("トークンが取れない（鍵が無い・上限の日）なら予備の地図。MapKit JS は読み込まない", async () => {
        engineDeps.requestToken = async () => { tokenCalls++; return null; };
        expect((await createMapEngine(container(), opts)).kind).toBe("maplibre");
        expect(mapkitCalls).toBe(0);
    });

    it("MapKit JS が読めない・作れないときも予備の地図（作りかけは消す）", async () => {
        engineDeps.requestToken = async () => ({ token: "t", expiresAt: Date.now() + 1e6 });
        engineDeps.mapkit = vi.fn(async (el: HTMLElement) => { el.appendChild(document.createElement("canvas")); throw new Error("mapkit-timeout"); });
        const el = container();
        expect((await createMapEngine(el, opts)).kind).toBe("maplibre");
        expect(el.childElementCount).toBe(0);
    });

    it("途中で断られたときの描き直しは、トークンを取りに行かずに予備の地図", async () => {
        engineDeps.requestToken = async () => { tokenCalls++; return null; };
        expect((await createFallbackEngine(container(), opts)).kind).toBe("maplibre");
        expect(tokenCalls).toBe(0);
    });
});
