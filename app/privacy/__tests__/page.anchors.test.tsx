import React from "react";
import { describe, it, expect, vi } from "vitest";
import { render } from "@testing-library/react";
import { readFileSync } from "fs";
import { join } from "path";

// **節の見出しに `id="section-<番号>"` が付いているか（2026-12-10）。**
//
// iPhone アプリの「くわしく ›」は `/privacy#section-5` のように、当たる節へ直接飛ぶ。
// 印が無い、番号とずれる、2つ重なると、飛んだ先が頁の頭になり、どこを読めばよいか分からない。
// 印は `Section` が題の頭の番号から作るので、ここでは描いた頁で、題と印が1つずつ合っているかを見る。

vi.mock("next/link", () => ({
    default: ({ href, children }: { href: string; children: React.ReactNode }) =>
        <a href={href}>{children}</a>,
}));

/** 本文に書いてある節の数（`<Section title="N. …">` の数） */
const sectionCount = [...readFileSync(join(process.cwd(), "app/privacy/page.tsx"), "utf-8")
    .matchAll(/<Section title="(\d+)\. /g)].length;

describe("プライバシーポリシーの節の印", () => {
    it("すべての節の見出しに、題の番号と同じ section-<番号> が付いている", async () => {
        const Page = (await import("../page")).default;
        render(<Page />);
        const headings = Array.from(document.querySelectorAll("main h2"));
        expect(headings.length, "節が読めない").toBeGreaterThan(0);
        expect(headings.length, "描いた節の数が本文と違う").toBe(sectionCount);
        for (const h of headings) {
            const n = /^(\d+)\. /.exec(h.textContent ?? "")?.[1];
            expect(n, `番号の無い見出しがある: ${h.textContent}`).toBeDefined();
            expect(h.id, `「${h.textContent}」の印が番号と違う`).toBe(`section-${n}`);
        }
        const ids = headings.map((h) => h.id);
        expect(new Set(ids).size, "同じ印が2つある").toBe(ids.length);
    });

    // アプリの「くわしく ›」が飛ぶ先（2026-12-10 の案）。節の中身が動いたら、アプリの飛び先も直す
    it("アプリが飛ぶ節に、その話が書いてある", async () => {
        const Page = (await import("../page")).default;
        render(<Page />);
        const text = (id: string) => document.getElementById(id)?.closest("section")?.textContent ?? "";
        expect(text("section-3"), "3節が位置情報の節でない").toContain("写真の位置情報");
        expect(text("section-5"), "5節にすれちがいが無い").toContain("すれちがい（iPhone アプリ）");
        expect(text("section-5"), "5節に端末の中だけの機能が無い").toContain("端末の中だけで動く機能");
        expect(text("section-9"), "9節に AI の委託先が無い").toContain("Amazon Bedrock");
    });
});
