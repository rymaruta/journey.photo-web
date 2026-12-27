import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";

/**
 * 束 1（#420・2026-10-31）: ホーム・写真の詳細・さがす・人のページを iOS にそろえた所のうち、
 * 画面の部品のテストでは見えない「つなぎ」（CSS・見出しの印・スモーク）を見る
 */
const read = (p: string) => fs.readFileSync(path.join(__dirname, "..", "..", p), "utf8");

// 2026-12-26 owner: スマホでも上の帯を出す（写真の頁に続き、人の頁も）。外す仕組みごと無くした
describe("サイトの見出しは、どの頁でもスマホで出す", () => {
    it("見出しを外す印と CSS が残っていない", () => {
        for (const f of ["app/globals.css", "app/users/UserProfileClient.tsx", "app/photo/[id]/PhotoPageClient.tsx", "scripts/e2e-smoke.mjs"]) {
            expect(read(f), f).not.toContain("chromeless");
        }
        // 見出しの高さを測る側（ホームの日本地図）の印は残す
        expect(read("app/layout.tsx")).toMatch(/<header[\s\S]{0,200}data-site-header=""/);
    });

    it("スモークは人のページと写真の頁のスマホで、帯のメニューが使えることを見る", () => {
        const smoke = read("scripts/e2e-smoke.mjs");
        for (const label of ["プロフィール", "写真ページ", "個別ページ"]) {
            expect(smoke).toContain(`await expectMenuWorks(page, \`[\${eng}] ${label}\`)`);
        }
        expect(smoke).toContain("await expectMenuWorks(dpage, `[${eng}] プロフィール(デスクトップ)`)");
        expect(smoke).toContain("await expectMenuWorks(dpage, `[${eng}] 写真ページ(デスクトップ)`)");
        // 札は `role=tab`。`aria-pressed` で探すと1つも見つからず、検査が黙って飛ぶ
        expect(smoke).toContain("button[data-profile-tab][aria-selected]");
    });
});

describe("U6: 人のページの訪れた場所のチップは外し、マップの札へ", () => {
    it("チップの節（visited-places）を描かない・マップの札を持つ", () => {
        const src = read("app/users/UserProfileClient.tsx");
        expect(src).not.toContain('data-testid="visited-places"');
        expect(src).toContain('const VISITOR_TABS: TabKey[] = ["posts", "map", "trips"];');
        expect(src).toContain("<ProfileMapTab photos={visiblePhotos}");
    });
});

describe("S1: スモークのさがすは、対象の「写真」でチップを出してからカテゴリで絞る", () => {
    it("発見の面の丸や札（aria-pressed）を絞り込みのチップと取り違えない", () => {
        const smoke = read("scripts/e2e-smoke.mjs");
        expect(smoke).toContain('[data-testid="search-scope"] [data-scope="photos"]');
        expect(smoke).toContain('await tapOrClick(page, `[data-testid="search-category-chips"] button[aria-pressed="false"]`);');
    });
});

describe("束 1 の確かめの直し", () => {
    it("本人のページにもマップの札（訪れた場所を見る手立てを失わない）", () => {
        expect(read("app/users/UserProfileClient.tsx")).toContain('const OWNER_TABS: TabKey[] = ["posts", "trips", "wishlist", "favorites"];');
    });
    it("消した useBlurColors を注記が指したままにしない", () => {
        expect(read("lib/color/buckets.ts")).not.toMatch(/画面は `useBlurColors` が決めたぶんだけ差し替えて渡す/);
    });
});
