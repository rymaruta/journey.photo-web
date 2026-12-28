import { describe, it, expect, beforeEach } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { MAPKIT_LIBRARIES, MAPKIT_SCRIPT_URL, loadMapkit, mapkitLoaderDeps, resetMapkitLoader } from "../mapkitLoader";
import { OPENFREEMAP_GLYPHS, OPENFREEMAP_TILEJSON } from "../darkStyle";

/**
 * **課金されない守り**（札 journey.photo-ios#798・2026-12-02 owner「無料の範囲のみで絶対に課金されないように」）。
 *
 *   - Apple の地図の呼び出し（service calls・無料は1日 25,000 回）を **0 回**にする。Web は地図を描くだけで、
 *     検索・住所を引く・道順・周りの店の部品（`services`）を読み込まない。それらを呼ぶコードも無い
 *   - 予備の地図は OpenFreeMap だけ。費用が出る地図の業者は、無料の枠があっても使わない
 */
const ROOT = process.cwd();

function sources(dir: string): string[] {
    const out: string[] = [];
    for (const name of readdirSync(dir)) {
        if (name === "node_modules" || name.startsWith(".") || name === "__tests__") continue;
        const p = path.join(dir, name);
        if (statSync(p).isDirectory()) out.push(...sources(p));
        else if (/\.(tsx?|jsx?|mjs)$/.test(name)) out.push(p);
    }
    return out;
}
const WEB = [...sources(path.join(ROOT, "app")), ...sources(path.join(ROOT, "lib"))];
const read = (f: string) => readFileSync(f, "utf8");
/** 注記を落としたコード（注記の中の名前は呼び出しではない） */
const code = (f: string) => read(f).replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "").replace(/\s\/\/ .*$/gm, "");

describe("Apple の地図の呼び出しは 0 回", () => {
    it("読み込む部品は map と annotations だけ（services・full-map・user-location・look-around を読まない）", () => {
        expect([...MAPKIT_LIBRARIES]).toEqual(["map", "annotations"]);
    });

    it("呼び出しの機能（Search・Geocoder・Directions・PointsOfInterestSearch など）を呼ぶコードが無い", () => {
        const banned = /\b(?:Search|SearchAutocomplete|Geocoder|Directions|PointsOfInterestSearch|PlaceLookup|LookAround|LookAroundPreview|ImportGeoJSON|Snapshot)\s*\(/;
        const bannedNs = /\b(?:mapkit|mk)\s*\.\s*(?:Search|SearchAutocomplete|Geocoder|Directions|PointsOfInterestSearch|PlaceLookup|LookAround|importGeoJSON|load)\b/;
        const bad: string[] = [];
        for (const f of WEB) {
            const src = code(f);
            if (!/mapkit|apple-mapkit/i.test(read(f))) continue;
            if (banned.test(src) || bannedNs.test(src)) bad.push(path.relative(ROOT, f));
            if (/["'`]services["'`]/.test(src) || /showsUserLocation:\s*true/.test(src)) bad.push(`${path.relative(ROOT, f)}（services／現在地）`);
        }
        expect(bad).toEqual([]);
    });

    it("MapKit JS を読み込む所は1か所だけ（mapkitLoader.ts）", () => {
        const at = WEB.filter((f) => code(f).includes("https://cdn.apple-mapkit.com/")).map((f) => path.relative(ROOT, f));
        expect(at).toEqual([path.join("lib", "map", "mapkitLoader.ts")]);
        expect(MAPKIT_SCRIPT_URL).toBe("https://cdn.apple-mapkit.com/mk/5.x.x/mapkit.core.js");
    });

    describe("読み込みの札（script）", () => {
        const added: HTMLScriptElement[] = [];
        beforeEach(() => {
            added.length = 0;
            resetMapkitLoader();
            const win: Record<string, unknown> = {};
            mapkitLoaderDeps.win = () => win;
            mapkitLoaderDeps.doc = () => ({
                querySelector: () => null,
                createElement: () => {
                    const attrs: Record<string, string> = {};
                    const s = { dataset: attrs, addEventListener: () => {} } as unknown as HTMLScriptElement;
                    return s;
                },
                head: { appendChild: (s: HTMLScriptElement) => { added.push(s); } },
            }) as unknown as Document;
        });

        it("data-libraries に map と annotations だけを書く。頁ごとに1回だけ読む", () => {
            void loadMapkit().catch(() => {});
            void loadMapkit().catch(() => {});
            expect(added).toHaveLength(1);
            expect(added[0].src).toBe(MAPKIT_SCRIPT_URL);
            expect(added[0].dataset.libraries).toBe("map,annotations");
            resetMapkitLoader();
        });
    });
});

describe("予備の地図は費用の出ない OpenFreeMap だけ", () => {
    it("地図のデータと字は tiles.openfreemap.org から取る", () => {
        expect(OPENFREEMAP_TILEJSON).toBe("https://tiles.openfreemap.org/planet");
        expect(OPENFREEMAP_GLYPHS.startsWith("https://tiles.openfreemap.org/fonts/")).toBe(true);
    });

    it("費用が出る地図の業者（CARTO・Stadia・MapTiler・Mapbox・Google の地図）と、OSM の画像の置き場を使わない", () => {
        const paid = /basemaps\.cartocdn\.com|tiles\.stadiamaps\.com|api\.maptiler\.com|api\.mapbox\.com|maps\.googleapis\.com|tile\.openstreetmap\.org/;
        // プライバシーポリシーは「使っていない」ことを書く頁ではないので、コード（app と lib の .ts・.tsx）だけを見る
        const bad = WEB.filter((f) => paid.test(code(f))).map((f) => path.relative(ROOT, f));
        expect(bad).toEqual([]);
    });
});
