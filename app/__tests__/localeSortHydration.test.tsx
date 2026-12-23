import React from "react";
import { readFileSync } from "node:fs";
import { describe, it, expect, vi, afterEach } from "vitest";
import { renderToString } from "react-dom/server";

/**
 * 書き出し（英語の設定の Node）と日本語のブラウザで、同じ並びになるか（2026-12-23）。
 *
 * `localeCompare` は言葉を省くと実行環境の言葉で並べる。「城」と「渓谷」は英語と日本語で順が逆なので、
 * 同数の札が入れ替わり、水和が失敗していた（React #418・本番の県の頁 47 県すべて）。
 * 省いたときの言葉だけを差し替えて、2つの環境を1つの試験の中で作る。
 */
vi.mock("next/link", () => ({
    default: ({ href, children }: { href: string; children: React.ReactNode }) => <a href={href}>{children}</a>,
}));

// 英語では「城 → 渓谷」、日本語では「渓谷 → 城」
const WORDS = ["城", "渓谷"];

import { LocaleProvider } from "../i18n/context";
import SpotIndexClient from "../components/SpotIndexClient";
import { collectEntries, labelForSlug } from "../../lib/utils/collections";
import { spotFacts } from "../../lib/utils/spot";
import type { Photo } from "../../lib/data/photos";
import type { SpotIndexItem } from "../../lib/data/spotLink";

const original = String.prototype.localeCompare;
function inLocale<T>(locale: string, run: () => T): T {
    const spy = vi.spyOn(String.prototype, "localeCompare").mockImplementation(
        function (this: string, that: string, locales?: Intl.LocalesArgument, options?: Intl.CollatorOptions) {
            return original.call(this, that, (locales ?? locale) as string, options);
        });
    try { return run(); } finally { spy.mockRestore(); }
}
afterEach(() => { vi.restoreAllMocks(); });

describe("書き出しとブラウザで並びが同じ", () => {
    it("前提: 言葉を省いた並べ替えは、英語と日本語で順が変わる", () => {
        const sort = () => [...WORDS].sort((a, b) => a.localeCompare(b)).join();
        expect(inLocale("en", sort)).not.toBe(inLocale("ja", sort));
    });

    it("県の一覧のカテゴリの札", () => {
        const items = WORDS.map((c, i) => ({ slug: `s${i}`, name: `スポット${i}`, category: c, region: "埼玉県", summary: "あ", stage: "published", cover: null }) as unknown as SpotIndexItem);
        const html = () => renderToString(<LocaleProvider><SpotIndexClient spots={items} area={{ name: "埼玉県", nameEn: "Saitama" }} /></LocaleProvider>);
        const en = inLocale("en", html);
        expect(en).toContain("渓谷");
        expect(inLocale("ja", html)).toBe(en);
    });

    it("「探す」の撮影地（枚数が同じ撮影地の順。上位だけを切り出すので、順が変わると顔ぶれも変わる）", () => {
        const photos = WORDS.map((w, i) => ({ id: `p${i}`, src: "x", location: w })) as unknown as Photo[];
        for (const type of ["location", "tag"] as const) {
            const list = photos.map((p, i) => ({ ...p, tags: [WORDS[i]] })) as unknown as Photo[];
            const order = () => collectEntries(list, type).map((e) => e.slug).join();
            expect(inLocale("ja", order), type).toBe(inLocale("en", order));
        }
    });

    it("タグの頁の代表の名前（同数の表記が2つ）", () => {
        // 「建物」と「建築」は同じ頁（architecture）に入り、英語と日本語で順が逆
        const two = [["建物"], ["建築"]].map((tags, i) => ({ id: `p${i}`, src: "x", tags })) as unknown as Photo[];
        const label = () => labelForSlug(two, "tag", "architecture");
        expect(inLocale("ja", label)).toBe(inLocale("en", label));
    });

    it("撮影地の頁のタグの札は、飛び先のタグの頁と同じ名前（書き出しは英語の設定で動く）", () => {
        const two = [["建物"], ["建築"]].map((tags, i) => ({ id: `p${i}`, src: "x", tags })) as unknown as Photo[];
        const [chip, page] = inLocale("en", () => [spotFacts(two).tags[0], labelForSlug(two, "tag", "architecture")] as const);
        expect(chip.slug).toBe("architecture");
        expect(chip.label).toBe(page);
    });
});

describe("ログインの頁の写真の帯", () => {
    it("外枠では描かない（頁の `AuthPhotoBand` の裏に隠れて、余分に落とすだけになる）", () => {
        const src = readFileSync("app/login/layout.tsx", "utf8");
        expect(src).not.toMatch(/<img|loadAllPhotos/);
    });
});
