import { describe, it, expect } from "vitest";

// 2027-01-02: 2026-12 の請求 48.86 ドルのうち 29.01 ドルが Deploy Site の S3 の書き込みだった。
// owner「月30ドルを絶対に超えないようにして」
// eslint-disable-next-line @typescript-eslint/no-require-imports
const d = require("../deploy-static-site.js");

const base = { planned: 15_000, written: 0, spend: 5, isProd: true, isCleanup: false };

describe("料金の止め金", () => {
    it("ふだんの反映は通す", () => expect(d.costGuard(base)).toBeNull());

    it("今月の書き込みが上限を超える回は止める（ちょうどは通す）", () => {
        const limit = d.WRITE_LIMITS.prod.code;
        expect(d.costGuard({ ...base, written: limit - 15_000 })).toBeNull();
        expect(d.costGuard({ ...base, written: limit - 14_999 })).toMatch(/書き込みが上限/);
    });

    it("AWS の実績が上限に近ければ止める。読めないとき（NaN）は書いた数だけで決める", () => {
        expect(d.costGuard({ ...base, spend: 24.99 })).toMatch(/料金が上限/);
        expect(d.costGuard({ ...base, spend: Number.NaN })).toBeNull();
        expect(d.costGuard({ ...base, spend: Number.NaN, written: 10_000_000 })).toMatch(/書き込みが上限/);
    });

    it("消したあとの反映は、上限を広く取るが際限なくは書かない", () => {
        const over = { ...base, written: d.WRITE_LIMITS.prod.code, spend: 26 };
        expect(d.costGuard(over)).not.toBeNull();
        expect(d.costGuard({ ...over, isCleanup: true })).toBeNull();
        expect(d.costGuard({ ...over, isCleanup: true, written: d.WRITE_LIMITS.prod.cleanup })).not.toBeNull();
    });

    it("少しだけ書く回と、了解のある回は通す", () => {
        const over = { ...base, written: 10_000_000, spend: 99 };
        expect(d.costGuard({ ...over, planned: d.SMALL_DEPLOY_WRITES })).toBeNull();
        expect(d.costGuard({ ...over, allowOver: true })).toBeNull();
    });

    it("本番と staging が上限まで書いても、ほかの分（月 約17ドル）と足して 30 ドルに届かない", () => {
        const { prod, other } = d.WRITE_LIMITS;
        expect(17 + (prod.cleanup + other.cleanup) * d.USD_PER_WRITE).toBeLessThan(28);
    });

    it("書いた数は月が替わると 0 から数える。控えに残る", () => {
        const writes = { month: "2027-01", count: 42 };
        expect(d.monthWrites(writes, "2027-01")).toBe(42);
        expect(d.monthWrites(writes, "2027-02")).toBe(0);
        expect(d.monthWrites(undefined, "2027-01")).toBe(0);
        const back = d.decodeDeployState(d.encodeDeployState({ fingerprints: new Map(), staleSince: new Map(), writes }));
        expect(back.writes).toEqual(writes);
    });
});

describe("先読みだけが読むファイルは上げない", () => {
    it.each(["__next._tree.txt", "spots/a/__next.spots.$d$slug.__PAGE__.txt", "spots\\a\\__next._full.txt"])("%s", (f) =>
        expect(d.isSegmentPrefetchFile(f)).toBe(true));
    it.each(["index.html", "index.txt", "spots/a.txt", "robots.txt", "_next/static/x.js"])("残す: %s", (f) =>
        expect(d.isSegmentPrefetchFile(f)).toBe(false));
});

describe("投稿や削除のあとの反映では、JS の名前だけが変わった頁を書かない", () => {
    const id = (c: string) => c.repeat(40);
    const page = (chunk: string, build: string, body = "祐徳稲荷神社") =>
        `<!DOCTYPE html><!--${build.slice(0, 24)}--><script src="/_next/static/chunks/${chunk}.js"></script><p>${body}</p>`
        + `I[1,["/_next/static/chunks/${chunk}.js"],"default"]"b":"${build}"`;

    it("JS の名前とビルドIDの違いは数えず、文と、部品の番号の違いは数える", () => {
        const a = d.pageContentHash(page("0-a~b_c", id("a")), id("a"));
        expect(d.pageContentHash(page("3xyz", id("b")), id("b"))).toBe(a);
        expect(d.pageContentHash(page("3xyz", id("b"), "別の文"), id("b"))).not.toBe(a);
        expect(d.pageContentHash(page("3xyz", id("b")).replace("I[1,", "I[2,"), id("b"))).not.toBe(a);
    });

    it("写真のデータが入った JS の名前は数える（消した写真の入った前の JS を指したままにしない）", () => {
        const data = d.photoDataChunks([
            { name: "a1.js", text: 'x={src:"https://img/1.jpg",title:"題"}' },
            { name: "b2.js", text: 'load("static/chunks/a1.js")' },
            { name: "c3.js", text: 'ids=["p1"]' },
        ], [{ src: "https://img/1.jpg" }, {}]);
        expect([...data]).toEqual(["a1.js", "b2.js"]);
        const hash = (chunk: string) => d.pageContentHash(page(chunk, id("a")), id("a"), new Set(["a1.js", "a9.js"]));
        expect(hash("a1")).not.toBe(hash("a9"));
        expect(hash("c3")).toBe(hash("c4"));
    });

    const plan = (over: object) => d.planUploads(["spots/a.html"], {
        remoteEtags: new Map([["spots/a.html", "old"]]),
        lastFingerprints: new Map([["spots/a.html", d.putParamsFingerprint(d.putParamsFor("spots/a.html"))]]),
        md5Of: () => "new", sameContent: () => true, ...over,
    }).upload;

    it("中身が同じと言われた頁は書かない。S3 に無い頁と、付け方が変わった頁と、全部を書く回は書く", () => {
        expect(plan({})).toEqual([]);
        expect(plan({ sameContent: () => false })).toEqual(["spots/a.html"]);
        expect(plan({ remoteEtags: new Map() })).toEqual(["spots/a.html"]);
        expect(plan({ lastFingerprints: new Map() })).toEqual(["spots/a.html"]);
        expect(plan({ force: true })).toEqual(["spots/a.html"]);
    });

    it("前の JS を指したままにする日数は、前の JS が消える日数の半分より短い", () =>
        expect(d.KEEP_OLD_PAGES_MS).toBeLessThan(d.ASSET_GRACE_MS / 2 + 1));
});
