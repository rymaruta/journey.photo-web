import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";

// 2026-11-18: ビルドIDがコミットの sha だと、データも JS も同じでも全ページの HTML と txt が毎回変わり、
// Deploy Site が約5.2万件を S3 に書き直していた（札 journey.photo-ios#638）。
// ここで固定するのは「画面の JS が同じなら同じビルドID・JS が違えば違うビルドID」と、置き換えの漏れで止まること。
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { applyStableBuildId, clientBuildHash } = require("../lib/stableBuildId.js") as {
    applyStableBuildId: (outDir: string, buildId: string, options?: { nextDir?: string }) => {
        from: string; to: string; files: number; mode: "route" | "all"; reason?: string; privateModules?: number;
    };
    clientBuildHash: (outDir: string, buildId: string) => string;
};
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { canonicalSource, pageUrlOf, clientRefsIn } = require("../lib/routeChunks.js") as {
    canonicalSource: (source: string) => string;
    pageUrlOf: (rel: string) => string | null;
    clientRefsIn: (text: string) => [string, string][] | null;
};

const SHA_A = "a".repeat(39) + "1";
const SHA_B = "b".repeat(39) + "2";

let root: string;
beforeEach(() => { root = mkdtempSync(join(tmpdir(), "stable-build-id-")); });
afterEach(() => { rmSync(root, { recursive: true, force: true }); });

function put(out: string, rel: string, body: string) {
    const full = join(out, rel);
    mkdirSync(dirname(full), { recursive: true });
    writeFileSync(full, body);
}

/** next の静的出力の形（`<!--ID24-->`・RSC の "b"・`_next/static/<ID>/`）をまねた out/ */
function fakeOut(name: string, sha: string, { js = "console.log(1)", data = "京都" } = {}) {
    const out = join(root, name);
    const head = sha.slice(0, 24);
    put(out, "index.html", `<!DOCTYPE html><!--${head}--><html><script src="/_next/static/chunks/app-1.js"></script><script>self.__next_f.push([1,"0:{\\"P\\":null,\\"b\\":\\"${sha}\\"}"])</script>${data}</html>`);
    put(out, "spots/kyoto.txt", `0:{"P":null,"b":"${sha}","c":["","spots","kyoto"]}\n1:"${data}"`);
    put(out, "_next/static/chunks/app-1.js", js);
    put(out, `_next/static/${sha}/_buildManifest.js`, "self.__BUILD_MANIFEST={}");
    put(out, "images/a.jpg", "\xff\xd8binary");
    return out;
}

describe("applyStableBuildId（ビルドIDを画面の JS の指紋にする）", () => {
    it("コミットが違っても、JS が同じならビルドIDは同じ・HTML も txt も同じ中身になる", () => {
        const a = fakeOut("a", SHA_A);
        const b = fakeOut("b", SHA_B);
        const ra = applyStableBuildId(a, SHA_A);
        const rb = applyStableBuildId(b, SHA_B);
        expect(ra.to).toBe(rb.to);
        expect(ra.to).toMatch(/^[0-9a-f]{40}$/);
        expect(readFileSync(join(a, "index.html"), "utf8")).toBe(readFileSync(join(b, "index.html"), "utf8"));
        expect(readFileSync(join(a, "spots/kyoto.txt"), "utf8")).toBe(readFileSync(join(b, "spots/kyoto.txt"), "utf8"));
    });

    it("JS が違えばビルドIDも違う（古い JS の端末は今までどおり丸ごと読み直す）", () => {
        const a = fakeOut("a", SHA_A);
        const b = fakeOut("b", SHA_B, { js: "console.log(2)" });
        expect(applyStableBuildId(a, SHA_A).to).not.toBe(applyStableBuildId(b, SHA_B).to);
    });

    it("データだけ違っても、ビルドIDは同じ（データは JS の指紋に入れない）", () => {
        const a = fakeOut("a", SHA_A);
        const b = fakeOut("b", SHA_B, { data: "奈良" });
        expect(applyStableBuildId(a, SHA_A).to).toBe(applyStableBuildId(b, SHA_B).to);
    });

    it("RSC の b・HTML の頭のコメント（24文字）・置き場の名前を全部置き換え、旧IDを残さない", () => {
        const a = fakeOut("a", SHA_A);
        const { to } = applyStableBuildId(a, SHA_A);
        const html = readFileSync(join(a, "index.html"), "utf8");
        expect(html.startsWith(`<!DOCTYPE html><!--${to.slice(0, 24)}-->`)).toBe(true);
        expect(html).toContain(`\\"b\\":\\"${to}\\"`);
        expect(readFileSync(join(a, "spots/kyoto.txt"), "utf8")).toContain(`"b":"${to}"`);
        expect(existsSync(join(a, `_next/static/${to}/_buildManifest.js`))).toBe(true);
        expect(existsSync(join(a, `_next/static/${SHA_A}`))).toBe(false);
        expect(html).not.toContain(SHA_A.slice(0, 24));
    });

    it("ビルドIDの置き場（_next/static/<ID>/）は指紋に入れない（入れると sha が指紋に混ざる）", () => {
        expect(clientBuildHash(fakeOut("a", SHA_A), SHA_A)).toBe(clientBuildHash(fakeOut("b", SHA_B), SHA_B));
    });

    it("置き換えられない所に旧IDが残っていたら止める", () => {
        const a = fakeOut("a", SHA_A);
        // 置き換えの組に無い形（頭の24文字だけ・コメントの形でない）で入っている
        put(a, "odd.html", `<p>${SHA_A.slice(0, 24)}</p>`);
        expect(() => applyStableBuildId(a, SHA_A)).toThrow(/旧ID/);
    });

    it("画像の中のバイトが偶然一致しても止めない（中身を見るのは文字のファイルだけ）", () => {
        const a = fakeOut("a", SHA_A);
        put(a, "images/spots/thumb/x.jpg", `\xff${SHA_A.slice(0, 24)}\xd9`);
        expect(() => applyStableBuildId(a, SHA_A)).not.toThrow();
    });

    it("想定の形でないビルドIDは止める", () => {
        expect(() => applyStableBuildId(fakeOut("a", SHA_A), "short")).toThrow(/想定の形/);
    });
});

// ─────────────────────────────────────────────────────────────────────────────
// 2026-11-29 判断: 1つの頁の型（route）だけが読むモジュールは、ビルドIDの指紋に入れない（`scripts/lib/routeChunks.js`）。
// 1頁のコードを変えただけで、ビルドIDの入った全頁（約3.5万件）が S3 に書き直されていた。
// ─────────────────────────────────────────────────────────────────────────────

/** turbopack の塊の形（`TURBOPACK.push([塊, 番号, 作る関数, …])`） */
const chunk = (...mods: [number, string][]) =>
    `(globalThis.TURBOPACK||(globalThis.TURBOPACK=[])).push(["object"==typeof document?document.currentScript:void 0,${mods.map(([id, body]) => `${id},${body}`).join(",")}]);`;

type Site = {
    layout?: string; spot?: string; help?: string; shared3InSpot?: string; shared3InHelp?: string;
    lazyRef?: boolean; lazy?: string; helpReadsLazy?: boolean; spotExport?: string; spotCss?: string; css2?: string; polyfill?: string; extraPage?: [string, string];
    manifest?: boolean;
};

/**
 * 頁の型が3つ（`/`・`/spots/[slug]`・`/help`）ある out/ と .next/。
 *  - layout.js（番号 1）: 全頁が読む
 *  - spot.js（番号 2）: `/spots/*` だけ。番号 3 も写されている
 *  - help.js（番号 4）: `/help` だけ。番号 3 も写されている（同じモジュールが別の塊に）
 *  - spot.css: `/spots/*` だけ ・ common.css: 全頁
 */
function site(name: string, sha: string, o: Site = {}) {
    const dir = join(root, name);
    const out = join(dir, "out");
    const head = sha.slice(0, 24);
    // `ref`: 頁が指すクライアント参照（番号と export 名）。HTML の中では `\"` に包まれる
    const page = (rel: string, chunks: string[], ref: [number, string] = [1, "default"]) => {
        const refs = chunks.map((c) => `"/_next/static/chunks/${c}"`).join(",");
        const escaped = chunks.map((c) => `\\"/_next/static/chunks/${c}\\"`).join(",");
        put(out, `${rel}.html`, `<!DOCTYPE html><!--${head}--><html>${chunks.map((c) => `<script src="/_next/static/chunks/${c}"></script>`).join("")}<script>self.__next_f.push([1,"0:{\\"b\\":\\"${sha}\\"}\\n1:I[${ref[0]},[${escaped}],\\"${ref[1]}\\",1]"])</script></html>`);
        put(out, `${rel}.txt`, `0:{"b":"${sha}"}\n1:I[${ref[0]},[${refs}],"${ref[1]}",1]\n:HL["/_next/static/chunks/common.css","style"]`);
    };
    page("index", ["layout.js"]);
    page("spots/a", ["layout.js", "spot.js", "spot.css"], [2, o.spotExport ?? "default"]);
    page("spots/b", ["layout.js", "spot.js", "spot.css"], [2, o.spotExport ?? "default"]);
    put(out, "spots/a/__next.spots.$d$slug.__PAGE__.txt", `0:{"b":"${sha}"}\n1:I[9,["/_next/static/chunks/spot.js"],"default"]`);
    page("help", ["layout.js", "help.js", ...(o.helpReadsLazy ? ["lazy.js"] : [])]);
    if (o.extraPage) put(out, o.extraPage[0], o.extraPage[1]);
    const lazyRef = o.lazyRef ? `,e.l("static/chunks/lazy.js")` : "";
    put(out, "_next/static/chunks/layout.js", chunk([1, `e=>{${o.layout ?? "let t=1;e.v(t)"}${lazyRef}}`]));
    put(out, "_next/static/chunks/spot.js", chunk([2, `e=>{${o.spot ?? "let n=2;e.v(n)"}}`], [3, `e=>{${o.shared3InSpot ?? "let a=3;e.v(a)"}}`]));
    put(out, "_next/static/chunks/help.js", chunk([4, `e=>{${o.help ?? "e.v(4)"}}`], [3, `e=>{${o.shared3InHelp ?? "let a=3;e.v(a)"}}`]));
    put(out, "_next/static/chunks/lazy.js", chunk([5, `e=>{${o.lazy ?? "e.v(5)"}}`]));
    put(out, "_next/static/chunks/spot.css", o.spotCss ?? ".spot{color:red}");
    put(out, "_next/static/chunks/common.css", o.css2 ?? ".a{color:blue}");
    put(out, "_next/static/chunks/polyfill.js", o.polyfill ?? "!function(){var t=1}()");
    put(out, `_next/static/${sha}/_buildManifest.js`, "self.__BUILD_MANIFEST={}");
    put(out, "styles/site.css", ".x{color:red}");
    const routes: Record<string, { srcRoute: string }> = {
        "/": { srcRoute: "/" }, "/spots/a": { srcRoute: "/spots/[slug]" }, "/spots/b": { srcRoute: "/spots/[slug]" }, "/help": { srcRoute: "/help" },
    };
    if (o.manifest !== false) put(dir, ".next/prerender-manifest.json", JSON.stringify({ version: 4, routes }));
    return { out, nextDir: join(dir, ".next") };
}

/** 2回のビルドのビルドID（2回目はコミットが違う） */
function ids(a: Site, b: Site) {
    const x = site("x", SHA_A, a);
    const y = site("y", SHA_B, b);
    const rx = applyStableBuildId(x.out, SHA_A, { nextDir: x.nextDir });
    const ry = applyStableBuildId(y.out, SHA_B, { nextDir: y.nextDir });
    return { rx, ry, x, y };
}

describe("ビルドIDは、2つ以上の頁の型が読むものだけの指紋（2026-11-29）", () => {
    it("1つの頁の型だけが読むモジュールが変わっても、ビルドIDは変わらず、ほかの型の頁の HTML と txt は同じ中身になる", () => {
        const { rx, ry, x, y } = ids({}, { spot: "let n=22;e.v(n)" });
        expect(rx.mode).toBe("route");
        expect(rx.to).toBe(ry.to);
        for (const rel of ["index.html", "index.txt", "help.html", "help.txt"]) {
            expect(readFileSync(join(y.out, rel), "utf8"), rel).toBe(readFileSync(join(x.out, rel), "utf8"));
        }
    });

    it("1つの頁の型だけが読む CSS の塊が変わっても、ビルドIDは変わらない", () => {
        const { rx, ry } = ids({}, { spotCss: ".spot{color:green}" });
        expect(rx.to).toBe(ry.to);
    });

    it("全頁が読む（共通の）モジュールが変わったら、ビルドIDが変わる", () => {
        const { rx, ry } = ids({}, { layout: "let t=2;e.v(t)" });
        expect(rx.mode).toBe("route");
        expect(rx.to).not.toBe(ry.to);
    });

    it("2つの型の塊に写されたモジュールは、片方の塊の中で変わってもビルドIDが変わる（番号で数える）", () => {
        // spot.js も help.js も、それぞれ1つの型だけが読む塊。でも番号 3 は2つの型が読む
        const { rx, ry } = ids({}, { shared3InSpot: "let a=33;e.v(a)" });
        expect(rx.to).not.toBe(ry.to);
    });

    it("縮めたときの名前だけが違う共通のモジュールは、同じものとして数える", () => {
        const { rx, ry } = ids({}, { layout: "let q=1;e.v(q)", shared3InHelp: "let z=3;e.v(z)" });
        expect(rx.to).toBe(ry.to);
    });

    it("共通の CSS が変わったら、ビルドIDが変わる", () => {
        const { rx, ry } = ids({}, { css2: ".a{color:navy}" });
        expect(rx.to).not.toBe(ry.to);
    });

    it("読めない形の JS（polyfill など）は、共通として中身まるごと数える", () => {
        const { rx, ry } = ids({}, { polyfill: "!function(){var t=2}()" });
        expect(rx.to).not.toBe(ry.to);
    });

    it("共通の塊から動的に読まれる塊は、共通として数える", () => {
        const { rx, ry } = ids({ lazyRef: true }, { lazyRef: true, lazy: "e.v(55)" });
        expect(rx.to).not.toBe(ry.to);
    });

    it("1つの型だけが直に読む塊でも、共通の塊から動的に読まれるなら共通として数える（塊から塊へたどる）", () => {
        const { rx, ry } = ids({ lazyRef: true, helpReadsLazy: true }, { lazyRef: true, helpReadsLazy: true, lazy: "e.v(55)" });
        expect(rx.to).not.toBe(ry.to);
    });

    it("1つの型だけのモジュールでも、頁が指す export 名が変わったらビルドIDが上がる（開いたままのタブが部品を見つけられずに落ちない）", () => {
        const { rx, ry } = ids({}, { spotExport: "SpotCard" });
        expect(rx.mode).toBe("route");
        expect(rx.to).not.toBe(ry.to);
    });

    it("HTML の中の（\\\" に包まれた）クライアント参照も数える", () => {
        const x = site("x", SHA_A);
        const y = site("y", SHA_B);
        // txt を消して、HTML だけに参照を残す
        for (const out of [x.out, y.out]) for (const f of ["spots/a.txt", "spots/b.txt"]) rmSync(join(out, f));
        put(y.out, "spots/b.html", readFileSync(join(y.out, "spots/b.html"), "utf8").replace('\\"default\\"', '\\"SpotCard\\"'));
        expect(applyStableBuildId(x.out, SHA_A, { nextDir: x.nextDir }).to).not.toBe(applyStableBuildId(y.out, SHA_B, { nextDir: y.nextDir }).to);
    });

    it("番号が文字のクライアント参照（I[\"abc\",…]）も拾い、引用符を外してモジュールの番号とそろえる", () => {
        // スポットの頁の参照を、番号 "2" を文字で指す形に替える（HTML は消して txt だけで数える）。
        // export 名が変われば、数字の形と同じくビルドIDが上がる
        const quoted = (name: string) => {
            const t = site(`q-${name}`, name === "default" ? SHA_A : SHA_B);
            for (const rel of ["spots/a", "spots/b"]) {
                rmSync(join(t.out, `${rel}.html`));
                put(t.out, `${rel}.txt`, readFileSync(join(t.out, `${rel}.txt`), "utf8").replace('I[2,', 'I["2",').replace('"default"', `"${name}"`));
            }
            return applyStableBuildId(t.out, name === "default" ? SHA_A : SHA_B, { nextDir: t.nextDir });
        };
        const rx = quoted("default");
        expect(rx.mode).toBe("route");
        expect(rx.to).not.toBe(quoted("SpotCard").to);
        expect(clientRefsIn('13:I[68027,["$d"],"default",1]\n14:I["abc",["$d"],"",1]')).toEqual([["68027", "default"], ["abc", ""]]);
        expect(clientRefsIn('self.__next_f.push([1,"14:I[\\"abc\\",[\\"$d\\"],\\"Foo\\",1]\\n"])')).toEqual([["abc", "Foo"]]);
    });

    it("クライアント参照の行の形が読めなければ、全部の指紋に倒す（拾い漏れたまま指紋を作らない）", () => {
        const odd: [string, string] = ["spots/c.txt", `0:{"b":"x"}\n1:I[{"id":2},["/_next/static/chunks/spot.js"],"default"]`];
        const x = site("x", SHA_A, { extraPage: odd });
        const r = applyStableBuildId(x.out, SHA_A, { nextDir: x.nextDir });
        expect(r.mode).toBe("all");
        expect(r.reason).toMatch(/クライアント参照の形が読めない/);
    });

    it("どこからも参照の見つからない塊は、共通として数える（迷うときは指紋に入れる）", () => {
        const { rx, ry } = ids({}, { lazy: "e.v(55)" });
        expect(rx.to).not.toBe(ry.to);
    });

    it("頁の型の分からない頁（404.html など）が読む塊は、共通として数える", () => {
        const page404: [string, string] = ["404.html", `<script src="/_next/static/chunks/spot.js"></script>`];
        const { rx, ry } = ids({ extraPage: page404 }, { extraPage: page404, spot: "let n=22;e.v(n)" });
        expect(rx.to).not.toBe(ry.to);
    });

    it("頁でないファイル（sw.js など）だけが読む塊も、共通として数える", () => {
        const sw: [string, string] = ["sw.js", `importScripts("/_next/static/chunks/lazy.js")`];
        const { rx, ry } = ids({ extraPage: sw }, { extraPage: sw, lazy: "e.v(55)" });
        expect(rx.mode).toBe("route");
        expect(rx.to).not.toBe(ry.to);
    });

    it("サイトの CSS（styles/site.css・名前を変えない）は指紋に入れない", () => {
        const x = site("x", SHA_A);
        const y = site("y", SHA_B);
        put(y.out, "styles/site.css", ".x{color:red}.new{color:blue}");
        expect(applyStableBuildId(x.out, SHA_A, { nextDir: x.nextDir }).to).toBe(applyStableBuildId(y.out, SHA_B, { nextDir: y.nextDir }).to);
    });

    it("頁の型が分からない（manifest が無い）ときは全部の指紋に戻り、1つの型だけの変更でもビルドIDが変わる", () => {
        const { rx, ry } = ids({ manifest: false }, { manifest: false, spot: "let n=22;e.v(n)" });
        expect(rx.mode).toBe("all");
        expect(rx.reason).toMatch(/prerender-manifest/);
        expect(rx.to).not.toBe(ry.to);
        expect(rx.to).toBe(clientBuildHash(site("z", SHA_A, { manifest: false }).out, SHA_A));
    });

    it(".next の場所を渡さないときも全部の指紋", () => {
        const x = site("x", SHA_A);
        expect(applyStableBuildId(x.out, SHA_A).mode).toBe("all");
    });

    it("置き換えは今までどおり全部の頁に入る（区切りの先読みの txt も）", () => {
        const { rx, x } = ids({}, {});
        expect(readFileSync(join(x.out, "spots/a/__next.spots.$d$slug.__PAGE__.txt"), "utf8")).toContain(`"b":"${rx.to}"`);
        expect(readFileSync(join(x.out, "spots/a.html"), "utf8").startsWith(`<!DOCTYPE html><!--${rx.to.slice(0, 24)}-->`)).toBe(true);
    });
});

describe("routeChunks の部品", () => {
    it("頁のファイルから URL を出す", () => {
        expect(pageUrlOf("index.html")).toBe("/");
        expect(pageUrlOf("__next._tree.txt")).toBe("/");
        expect(pageUrlOf("spots/abukumado.html")).toBe("/spots/abukumado");
        expect(pageUrlOf("spots/abukumado.txt")).toBe("/spots/abukumado");
        expect(pageUrlOf("spots/abukumado/__next.spots.$d$slug.__PAGE__.txt")).toBe("/spots/abukumado");
        expect(pageUrlOf("_next/static/chunks/a.js")).toBeNull();
        expect(pageUrlOf("app/data/spots.json")).toBeNull();
    });

    it("名前をそろえても、外の名前・プロパティ・文字列・略記のキーの違いは残す", () => {
        const same = (a: string, b: string) => canonicalSource(a) === canonicalSource(b);
        expect(same("e=>{let t=e.i(1);return t.x}", "e=>{let n=e.i(1);return n.x}")).toBe(true);
        expect(same("e=>{let t=e.i(1);return t.x}", "e=>{let t=e.i(1);return t.y}")).toBe(false);
        expect(same("e=>window.a", "e=>document.a")).toBe(false);
        expect(same('e=>"t"', 'e=>"n"')).toBe(false);
        expect(same("(e,t)=>t", "(e,t)=>e")).toBe(false);
        // 略記: `{i}` はキー i、`{i:n}` と同じ
        expect(same("(e,i)=>({i})", "(e,n)=>({i:n})")).toBe(true);
        expect(same("(e,i)=>({i})", "(e,n)=>({n})")).toBe(false);
        // 既定値つきの略記（分割代入）: `{a=1}` はキー a。`{b=1}` とは別物、`{a:t=1}` とは同じ
        expect(same("e=>{let{a=1}=e;return a}", "e=>{let{b=1}=e;return b}")).toBe(false);
        expect(same("e=>{let{a=1}=e;return a}", "e=>{let{a:t=1}=e;return t}")).toBe(true);
    });
});
