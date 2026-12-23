import { describe, expect, it } from "vitest";
import { readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { createRequire } from "node:module";

const { PATH_PATTERNS, planBehaviors } = createRequire(import.meta.url)("../fix-cdn-static-behavior.js");

// 2つを同じ型にする。`none` の Items を never[] と読ませると、付け直す試験が型で落ちる
type Associations = { Quantity: number; Items: { EventType: string; LambdaFunctionARN: string }[] };
const edge: Associations = { Quantity: 1, Items: [{ EventType: "viewer-request", LambdaFunctionARN: "arn:x" }] };
const none: Associations = { Quantity: 0, Items: [] };
const base = { TargetOriginId: "site", CachePolicyId: "p", Compress: true };

/** 頁（`page.*`）の URL のパス（先頭の / は無し）。グループ（丸かっこ）と並行の枠（@）は URL に出ないので飛ばす */
function pagePaths(paths: string[]): string[] {
    return paths
        .filter((p) => /(^|[\\/])page\.(tsx|ts|jsx|js|mdx)$/.test(p))
        .map((p) => p.split(/[\\/]/).slice(0, -1).filter((seg) => !/^\(.*\)$/.test(seg) && !seg.startsWith("@")).join("/"));
}
/** 置き場所のうち、`public` に実体がある画像の分（`/_next/static` はビルドが作り、`/app/data` は経路が書き出す） */
const IMAGE_PATTERNS = ["/images/*", "/flags/*", "/badges/*"];
const cfg = () => ({
    DefaultCacheBehavior: { ...base, LambdaFunctionAssociations: edge, FunctionAssociations: none },
    CacheBehaviors: { Quantity: 3, Items: [
        { ...base, PathPattern: "/_next/static/*", LambdaFunctionAssociations: none },
        { ...base, PathPattern: "/uploads/*", TargetOriginId: "uploads", LambdaFunctionAssociations: none },
        { ...base, PathPattern: "/api/*", TargetOriginId: "api", LambdaFunctionAssociations: none },
    ] },
});

/** 画像の要求にもエッジの処理が動き、画像の多い頁で 503 になっていた（2026-12-23） */
describe("画像と CSS/JS からエッジの処理を外す", () => {
    it("画像の置き場所を足し、エッジの処理は付けない。元の設定は引き継ぐ", () => {
        const plan = planBehaviors(cfg());
        expect(plan.added).toEqual(["/images/*", "/flags/*", "/badges/*", "/app/data/*"]);
        for (const b of plan.items.filter((x: { PathPattern: string }) => plan.added.includes(x.PathPattern))) {
            expect(b).toMatchObject({ ...base, LambdaFunctionAssociations: none, FunctionAssociations: none });
        }
    });

    it("既にある動作の順番と中身、頁の書き換え（既定の動作）は変えない", () => {
        const before = cfg();
        const plan = planBehaviors(before);
        expect(plan.items.slice(0, 3)).toEqual(cfg().CacheBehaviors.Items);
        expect(before).toEqual(cfg());
    });

    it("もう一度流しても変えない。付き直していたら外す", () => {
        const done = cfg();
        done.CacheBehaviors.Items = planBehaviors(done).items;
        expect(planBehaviors(done)).toMatchObject({ added: [], cleaned: [] });
        done.CacheBehaviors.Items[0] = { ...done.CacheBehaviors.Items[0], LambdaFunctionAssociations: edge };
        const again = planBehaviors(done);
        expect(again.cleaned).toEqual(["/_next/static/*"]);
        expect(again.items[0].LambdaFunctionAssociations).toEqual(none);
    });

    // 頁の置き場所を入れると、拡張子の無い URL の書き換えが効かず 404 になる
    it("画像の置き場所は、public の中の画像だけ", () => {
        // 表に足した置き場所を、どの試験も見ていない、を作らない
        expect([...PATH_PATTERNS].sort()).toEqual(["/_next/static/*", "/app/data/*", ...IMAGE_PATTERNS].sort());
        for (const p of IMAGE_PATTERNS) {
            const files = readdirSync(`public${p.replace("/*", "")}`, { recursive: true, withFileTypes: true }).filter((f) => f.isFile());
            expect(files.length, p).toBeGreaterThan(0);
            expect(files.filter((f) => !/\.(jpg|webp|svg|png|avif)$/.test(f.name)).map((f) => f.name), p).toEqual([]);
        }
    });

    // アプリは束を同時に読む。本番で 133 個を同時に取ると 82 個が 503 だった（2026-12-23）
    it("アプリ向けのデータの置き場所は、JSON を書き出す経路だけ", () => {
        const dir = "app/app/data";
        const files = readdirSync(dir, { recursive: true, encoding: "utf8" }).filter((p) => statSync(join(dir, p)).isFile());
        expect(files.length).toBeGreaterThan(5);
        // 名前に .json が付く経路（固定の名前）か、[file] で名前ごと決める経路。頁（page.*）やほかの物は置かない
        expect(files.filter((p) => !/\.json[\\/]route\.ts$/.test(p) && !/[\\/]\[file\][\\/]route\.ts$/.test(p))).toEqual([]);
    });

    // 同じ名前で始まる頁を作ると、その頁は既定の動作を通らなくなり、拡張子の無い URL が 404 になる
    it("同じ名前で始まる頁を app に作っていない", () => {
        const prefixes: string[] = PATH_PATTERNS.map((p: string) => p.replace(/^\//, "").replace(/\*$/, "")).filter((p: string) => !p.startsWith("_next/"));
        expect(prefixes).toEqual(["images/", "flags/", "badges/", "app/data/"]);
        const under = (pages: string[]) => pages.filter((u) => prefixes.some((pre) => `${u}/`.startsWith(pre)));
        const pages = pagePaths(readdirSync("app", { recursive: true, encoding: "utf8" }));
        expect(pages.length).toBeGreaterThan(50);
        expect(under(pages)).toEqual([]);
        // 見張りが見ている形: グループの中の頁も拾う。途中の名前（/user/badges）、頁でないファイル、/app そのものは拾わない
        expect(under(pagePaths(["badges/[id]/page.tsx", "(site)/flags/page.tsx", "user/badges/page.tsx", "images/a.json/route.ts",
            "app/data/x/page.tsx", "app/page.tsx"]))).toEqual(["badges/[id]", "flags", "app/data/x"]);
    });
});
