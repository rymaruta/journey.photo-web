import { describe, it, expect } from "vitest";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import ts from "typescript";

/**
 * **Lambda の入口は、引数を2つまでにする**（`event, context`）。
 *
 * Lambda の Node 24 からは callback 形式が無くなり、引数を3つ持つ関数を**呼ぶ前に断る**。手元の試験は関数を直接呼ぶので
 * 全部通り、反映して初めて 500 になる（2026-12-22、App Store の課金の知らせの受け口で踏んだ。本番へ出す前に staging で見つけた）。
 * `serverless*.yml` に書いた入口を全部読み、引数の数を数える
 */
const ROOT = join(__dirname, "..", "..");

/** `export const name = (…) => …`・`export function name(…)` の引数の数。包んだ関数などで数えられなければ null */
export function paramCount(source: string, name: string): number | null {
    const file = ts.createSourceFile("x.ts", source, ts.ScriptTarget.Latest, true);
    let found: number | null = null;
    file.forEachChild((node) => {
        if (ts.isFunctionDeclaration(node) && node.name?.text === name) found = node.parameters.length;
        if (!ts.isVariableStatement(node)) return;
        for (const d of node.declarationList.declarations) {
            if (!ts.isIdentifier(d.name) || d.name.text !== name || !d.initializer) continue;
            if (ts.isArrowFunction(d.initializer) || ts.isFunctionExpression(d.initializer)) found = d.initializer.parameters.length;
        }
    });
    return found;
}

const handlers = ["api", "api-user"].flatMap((dir) =>
    readdirSync(join(ROOT, dir)).filter((f) => /^serverless(\.[\w-]+)?\.yml$/.test(f)).flatMap((f) =>
        [...readFileSync(join(ROOT, dir, f), "utf8").matchAll(/^\s+handler:\s*(src\/[\w/-]+)\.(\w+)\s*$/gm)]
            .map((m) => ({ where: `${dir}/${f}`, path: join(ROOT, dir, `${m[1]}.ts`), name: m[2] }))));

describe("Lambda の入口の引数の数", () => {
    it("どの入口も2つまで", () => {
        const counted = handlers.filter((h) => existsSync(h.path))
            .map((h) => ({ ...h, n: paramCount(readFileSync(h.path, "utf8"), h.name) }));
        expect(counted.length).toBeGreaterThan(80);
        // 読み方が壊れて全部 null になれば、見張りが黙って空になる
        expect(counted.filter((h) => h.n !== null).length).toBeGreaterThan(counted.length * 0.8);
        expect(counted.filter((h) => (h.n ?? 0) > 2).map((h) => `${h.where}: ${h.name}（${h.n}）`)).toEqual([]);
    });

    it("3つ書いた形を見つける", () => {
        expect(paramCount("export const a: H = async (event, context, callback) => 1;", "a")).toBe(3);
        expect(paramCount("export async function b(event) {}", "b")).toBe(1);
        expect(paramCount("export const c = wrap(d);", "c")).toBeNull();
    });
});
