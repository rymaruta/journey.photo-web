import { describe, it, expect, vi } from "vitest";
import { execFileSync } from "node:child_process";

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
    nextBrowserTargets: (load?: () => unknown) => string[];
    FALLBACK_TARGETS: string[];
};
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { buildWithApiAside } = require("../prepare-static-build.js") as {
    buildWithApiAside: (steps: Record<string, () => void>) => number;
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

    it("作ったファイルはリポジトリに入れない（git が無視する）", () => {
        // 無視されていれば終了コード 0（投げない）。
        // 2026-11-29 判断: Deploy Site は container の中で流れ、作業場所の持ち主が違うので、git が
        // 「dubious ownership」で止まった（run 46246166822）。この1回だけ safe.directory を渡す（グローバルの設定は変えない）
        expect(() => execFileSync("git", ["-c", "safe.directory=*", "check-ignore", "-q", "public/styles/site.css"])).not.toThrow();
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

    it("Next の既定の対象ブラウザを読めなければ、控えの値に倒して警告を出す", () => {
        const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
        expect(build.nextBrowserTargets(() => { throw new Error("Cannot find module"); })).toEqual(build.FALLBACK_TARGETS);
        expect(build.nextBrowserTargets(() => ({ not: "a list" }))).toEqual(build.FALLBACK_TARGETS);
        expect(warn).toHaveBeenCalledTimes(2);
        warn.mockRestore();
        // 今の Next からは読める（控えの値と同じ）
        expect(build.nextBrowserTargets()).toEqual(build.FALLBACK_TARGETS);
    });

    it("`#site-styles` は、開発中（development の条件）だけ globals.css、本番では CSS の無いモジュールに解決される", () => {
        const resolve = (args: string[]) =>
            execFileSync(process.execPath, [...args, "-e", "process.stdout.write(require.resolve('#site-styles'))"], { encoding: "utf8" });
        expect(resolve(["--conditions=development"])).toMatch(/app\/globals\.css$/);
        const prod = resolve([]);
        expect(prod).toMatch(/lib\/noStyles\.js$/);
        // 本番の方は、読んでも何も持ち込まない
        expect(execFileSync(process.execPath, ["-e", "const m=require('#site-styles');process.stdout.write(JSON.stringify(m))"], { encoding: "utf8" })).toBe("{}");
    });
});

describe("npm run build の順番（prepare-static-build.js の buildWithApiAside）", () => {
    const record = (fail?: string) => {
        const calls: string[] = [];
        const step = (name: string) => () => {
            calls.push(name);
            if (name === fail) throw Object.assign(new Error(`${name} failed`), { status: 3 });
        };
        const steps = Object.fromEntries(["moveApiAside", "buildSiteCss", "nextBuild", "stabilizeBuildId", "restoreApi"].map((n) => [n, step(n)]));
        return { calls, steps };
    };

    it("app/api を退避してから CSS を作り、そのあとに next build・ビルドIDの置き換え・app/api を戻す", () => {
        const { calls, steps } = record();
        expect(buildWithApiAside(steps)).toBe(0);
        expect(calls).toEqual(["moveApiAside", "buildSiteCss", "nextBuild", "stabilizeBuildId", "restoreApi"]);
    });

    it("CSS を作れなければ next build に進まず、app/api は戻して失敗で終わる", () => {
        const { calls, steps } = record("buildSiteCss");
        vi.spyOn(console, "error").mockImplementation(() => undefined);
        expect(buildWithApiAside(steps)).toBe(3);
        expect(calls).toEqual(["moveApiAside", "buildSiteCss", "restoreApi"]);
        vi.restoreAllMocks();
    });
});
