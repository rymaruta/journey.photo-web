import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync, statSync } from "fs";
import path from "path";

/**
 * 地図の出所の表示を隠さない（札 journey.photo-ios#798）。
 *
 *   - Apple の地図（MapKit JS）: 著作の表示とロゴ（`.mk-` で始まる部品）を隠す・変えるのは利用の決まりに反する。
 *     こちらの CSS は `.mk-` の部品に触らない
 *   - 予備の地図（OpenFreeMap）: © OpenMapTiles・Data from OpenStreetMap の表示が要る（公式の頁）。
 *     MapLibre の出所の帯（`.maplibregl-ctrl-attrib`）は色だけ替え、消さない
 */
const ROOT = process.cwd();
const css = readFileSync(path.join(ROOT, "app", "globals.css"), "utf-8");

function sources(dir: string): string[] {
    const out: string[] = [];
    for (const name of readdirSync(dir)) {
        if (name === "node_modules" || name.startsWith(".") || name === "__tests__") continue;
        const p = path.join(dir, name);
        if (statSync(p).isDirectory()) out.push(...sources(p));
        else if (/\.(tsx?|css)$/.test(name)) out.push(p);
    }
    return out;
}

describe("地図の出所の表示", () => {
    it("Apple の地図の部品（.mk-）に CSS を当てない", () => {
        for (const f of [...sources(path.join(ROOT, "app")), ...sources(path.join(ROOT, "lib"))]) {
            const src = readFileSync(f, "utf-8");
            expect(src, path.relative(ROOT, f)).not.toMatch(/\.mk-[a-z]/);
        }
    });

    it("予備の地図の出所の帯は消さない（display・visibility・opacity を触らない）", () => {
        const rules = [...css.matchAll(/([^{}]*maplibregl-ctrl-attrib[^{}]*)\{([^}]*)\}/g)];
        expect(rules.length).toBeGreaterThan(0);
        for (const [, , body] of rules) {
            expect(body).not.toMatch(/display:\s*none|visibility:\s*hidden|opacity:\s*0(?![.\d])/);
        }
    });

    it("予備の地図は出所の帯を出す（attributionControl を切らない）", () => {
        const src = readFileSync(path.join(ROOT, "lib", "map", "maplibreEngine.ts"), "utf-8");
        expect(src).toMatch(/attributionControl: \{ compact: true \}/);
        expect(src).not.toMatch(/attributionControl:\s*false/);
    });
});
