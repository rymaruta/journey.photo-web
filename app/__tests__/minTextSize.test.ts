import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";

/**
 * **字は 12px 以上**（2026-12-26 の板: いちばん小さい字を 12 に。眉ラベルも下のタブの名前も）。
 * 以前は眉ラベルの 11 と下のタブの 10 を許していた。
 */
const ROOT = process.cwd();

function walk(dir: string, out: string[] = []): string[] {
    for (const name of readdirSync(dir)) {
        if (name === "node_modules" || name === "__tests__" || name.startsWith(".")) continue;
        const p = join(dir, name);
        if (statSync(p).isDirectory()) walk(p, out);
        else if (/\.(tsx|ts)$/.test(name) && !/\.test\./.test(name)) out.push(p);
    }
    return out;
}

const SMALL = /text-\[(?:9|1[01])(?:\.\d+)?px\]|fontSize: "(?:9|1[01])(?:\.\d+)?px"|fontSize: (?:9|1[01])\b/;
const CSS_SMALL = /font-size:\s*(?:9|1[01])(?:\.\d+)?px/;

describe("字は 12px 以上", () => {
    it("9〜11px を直に書いた所が無い", () => {
        const bad: string[] = [];
        for (const abs of [...walk(join(ROOT, "app")), ...walk(join(ROOT, "lib"))]) {
            readFileSync(abs, "utf8").split("\n").forEach((line, i) => {
                if (!SMALL.test(line) || /^\s*(\/\/|\*|\/\*|\{\/\*)/.test(line)) return;
                bad.push(`${relative(ROOT, abs)}:${i + 1} ${line.trim().slice(0, 90)}`);
            });
        }
        expect(bad).toEqual([]);
    });

    it("globals.css にも無い（眉ラベル `eyebrow` を含む）", () => {
        const css = readFileSync(join(ROOT, "app/globals.css"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
        expect(css.split("\n").filter((l) => CSS_SMALL.test(l))).toEqual([]);
    });
});
