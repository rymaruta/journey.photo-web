import { describe, expect, it } from "vitest";
import { readdirSync } from "node:fs";
import { createRequire } from "node:module";

const { PATH_PATTERNS, planBehaviors } = createRequire(import.meta.url)("../fix-cdn-static-behavior.js");

// 2つを同じ型にする。`none` の Items を never[] と読ませると、付け直す試験が型で落ちる
type Associations = { Quantity: number; Items: { EventType: string; LambdaFunctionARN: string }[] };
const edge: Associations = { Quantity: 1, Items: [{ EventType: "viewer-request", LambdaFunctionARN: "arn:x" }] };
const none: Associations = { Quantity: 0, Items: [] };
const base = { TargetOriginId: "site", CachePolicyId: "p", Compress: true };

/** 頁（`page.*`）の URL の、最初の区切りまでの名前。グループ（丸かっこ）と並行の枠（@）は URL に出ないので飛ばす */
function pageRoots(paths: string[]): string[] {
    return paths
        .filter((p) => /(^|[\\/])page\.(tsx|ts|jsx|js|mdx)$/.test(p))
        .map((p) => p.split(/[\\/]/).slice(0, -1).filter((seg) => !/^\(.*\)$/.test(seg) && !seg.startsWith("@"))[0] ?? "");
}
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
        expect(plan.added).toEqual(["/images/*", "/flags/*", "/badges/*"]);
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
    it("対象は public の中の、画像だけの置き場所", () => {
        for (const p of PATH_PATTERNS.filter((x: string) => x !== "/_next/static/*")) {
            const files = readdirSync(`public${p.replace("/*", "")}`, { recursive: true, withFileTypes: true }).filter((f) => f.isFile());
            expect(files.length, p).toBeGreaterThan(0);
            expect(files.filter((f) => !/\.(jpg|webp|svg|png|avif)$/.test(f.name)).map((f) => f.name), p).toEqual([]);
        }
    });

    // 同じ名前で始まる頁を作ると、その頁は既定の動作を通らなくなり、拡張子の無い URL が 404 になる
    it("同じ名前で始まる頁を app に作っていない", () => {
        const roots = PATH_PATTERNS.map((p: string) => p.split("/")[1]).filter((seg: string) => seg !== "_next");
        expect(roots).toContain("badges");
        const pages = pageRoots(readdirSync("app", { recursive: true, encoding: "utf8" }));
        expect(pages.length).toBeGreaterThan(50);
        expect(pages.filter((seg) => roots.includes(seg))).toEqual([]);
        // 見張りが見ている形: グループの中の頁も拾う。途中の名前（/user/badges）と、頁でないファイルは拾わない
        expect(pageRoots(["badges/[id]/page.tsx", "(site)/flags/page.tsx", "user/badges/page.tsx", "images/a.json/route.ts"]))
            .toEqual(["badges", "flags", "user"]);
    });
});
