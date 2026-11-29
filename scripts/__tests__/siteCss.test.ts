import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";

/**
 * **サイトの CSS は名前を変えない `/styles/site.css`**（2026-11-29 判断・料金を抑えるため）。
 *
 * `app/layout.tsx` が `import "./globals.css"` していた間は、turbopack が中身の指紋の名前で書き出し、その名前が全頁の
 * HTML と txt に入っていた。Tailwind の CSS はサイトで1枚なので、新しい class を1つ足すだけで全頁（約3.5万件）が
 * S3 に書き直されていた。ここで縛るのは:
 *  - 配り方（`no-cache`・変わった回だけ CloudFront から消す）
 *  - 作り方（turbopack と同じ組み合わせ・版の印）
 * 頁の HTML に CSS の中身から決まるものが入らないことは、`app/__tests__/siteCssLink.test.tsx` が見る。
 */
// eslint-disable-next-line @typescript-eslint/no-require-imports
const deploy = require("../deploy-static-site.js") as {
    cacheControlFor: (key: string) => string;
    isRevalidatedEachTime: (key: string) => boolean;
    isInvalidatable: (key: string) => boolean;
    invalidationPathsFor: (keys: string[]) => string[];
    deletesImmediately: (key: string) => boolean;
};
// eslint-disable-next-line @typescript-eslint/no-require-imports
const build = require("../build-site-css.js") as {
    compileSiteCss: () => Promise<string>;
    withVersionMarker: (css: string) => { css: string; version: string };
    VERSION_PROPERTY: string;
};

describe("サイトの CSS の配り方", () => {
    it("HTML と同じく no-cache（開くたびに確かめる。名前が同じまま中身が変わるので、長く控えさせない）", () => {
        expect(deploy.isRevalidatedEachTime("styles/site.css")).toBe(true);
        expect(deploy.cacheControlFor("styles/site.css")).toBe("no-cache");
    });

    it("変わった回は CloudFront から消す（ほかの no-cache の物と違い、全頁が同じ1枚を読む）", () => {
        expect(deploy.isInvalidatable("styles/site.css")).toBe(true);
        expect(deploy.invalidationPathsFor(["styles/site.css"])).toEqual(["/styles/site.css"]);
        // HTML は今までどおり消さない
        expect(deploy.isInvalidatable("index.html")).toBe(false);
    });

    it("毎回のビルドにあるので、古い物として消される扱いにならない（猶予なしで消す物に入れない）", () => {
        expect(deploy.deletesImmediately("styles/site.css")).toBe(false);
    });

    it("作ったファイルはリポジトリに入れない（.gitignore）", () => {
        expect(readFileSync(".gitignore", "utf8")).toMatch(/^\/public\/styles\/site\.css$/m);
    });
});

describe("サイトの CSS の作り方", () => {
    it("版の印は中身で決まり、中身が違えば違う", () => {
        const a = build.withVersionMarker(".a{color:red}");
        expect(a.version).toMatch(/^[0-9a-f]{16}$/);
        expect(a.css).toContain(`:root{${build.VERSION_PROPERTY}:"${a.version}"}`);
        expect(build.withVersionMarker(".a{color:red}").version).toBe(a.version);
        expect(build.withVersionMarker(".a{color:blue}").version).not.toBe(a.version);
    });

    it("turbopack と同じ形で書き出す（版の注記なし・メディアクエリは min-width・Tailwind の class が入る）", async () => {
        const css = await build.compileSiteCss();
        expect(css.startsWith("/*!")).toBe(false);
        expect(css).not.toMatch(/@media \(width>=/);
        expect(css).toMatch(/@media \(min-width:40rem\)/);
        // globals.css のトークンと、layout が使う class
        expect(css).toContain("--color-bg:#000");
        expect(css).toMatch(/\.min-h-screen\{/);
        expect(css).toMatch(/\.bg-bg\{/);
    }, 30_000);

    it("layout の `#site-styles` は、開発中だけ globals.css・本番では CSS の無いモジュールを指す（本番の HTML に Tailwind の塊を入れない）", () => {
        const pkg = JSON.parse(readFileSync("package.json", "utf8")) as { imports?: Record<string, Record<string, string>> };
        expect(pkg.imports?.["#site-styles"]).toEqual({ development: "./app/globals.css", default: "./lib/noStyles.js" });
        expect(readFileSync("lib/noStyles.js", "utf8")).not.toMatch(/^\s*(import|require)/m);
        const layout = readFileSync("app/layout.tsx", "utf8");
        expect(layout).toMatch(/^import "#site-styles";$/m);
        expect(layout).not.toMatch(/^import "\.\/globals\.css";$/m);
    });

    it("npm run build は next build の前に CSS を作る", () => {
        const src = readFileSync("scripts/prepare-static-build.js", "utf8").replace(/^\s*\/\/.*$/gm, "");
        const css = src.indexOf("build-site-css.js");
        expect(css).toBeGreaterThan(-1);
        expect(css).toBeLessThan(src.indexOf('execSync("npx next build"'));
    });
});
