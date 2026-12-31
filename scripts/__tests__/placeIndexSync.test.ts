import { describe, it, expect } from "vitest";
import { execFileSync } from "node:child_process";
import committed from "../../app/data/place-index.json";

/**
 * 同期（`sync-photos-from-ddb.js`・素の node）が、撮影地の言葉の控えを実際に作れること（2026-12-30）。
 * 中身は頁と同じ TypeScript を tsx で読み込んで作る。読み込めないと本番のビルドが止まるので、
 * vitest の変換を通さず、本番と同じく node で流して確かめる
 */
describe("place-index.json を作る口", () => {
    it("素の node から流して、コミット済みの控えと同じ物ができる", () => {
        const out = execFileSync(process.execPath, ["-e", `
            const s = require("./scripts/sync-photos-from-ddb.js");
            process.stdout.write(JSON.stringify(s.placeIndexOf(require("./app/data/photos.json"))));
        `], { cwd: process.cwd(), encoding: "utf8", env: { ...process.env, PHOTOS_TABLE: "unused", NODE_OPTIONS: "" } });
        expect(JSON.parse(out)).toEqual(committed);
    }, 60_000);
});
