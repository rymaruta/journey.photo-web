// @vitest-environment jsdom
// ↑ happy-dom では <img> の属性（loading・srcset・src）が jsdom と違う値になる。DOM のテストの既定は happy-dom（vitest.config.ts）
import React from "react";
import { describe, it, expect } from "vitest";
import { render, screen, within, fireEvent } from "@testing-library/react";
import { renderToString } from "react-dom/server";
import type { Photo } from "@/lib/data/photos";
import HomeMosaic from "../HomeMosaic";
import { ROUTES } from "@/lib/routes";
import { MOSAIC_HERO_SIZES } from "../gridSizes";

/**
 * ホームの写真の並び（iOS の `HomeMosaic`・板 01c）。
 * 並べ方の規則そのものは `lib/utils/__tests__/editorialLayout.test.ts` が見る。
 * ここは「画面にどう出るか」。
 */
const photo = (id: string, over: Partial<Photo> = {}): Photo => ({
    id, src: `https://cdn/${id}.jpg`, title: `題${id}`, category: "travel", tags: [],
    displayName: "丸田", location: "パリ, フランス", likes: 3, createdAt: new Date(Date.now() - 2 * 86400000).toISOString(),
    ...over,
} as Photo);

const tiles = (c: HTMLElement) => Array.from(c.querySelectorAll<HTMLAnchorElement>("a[data-photo-id]"));
/**
 * 読み上げの名前（Testing Library の `getByRole` と同じ計算＝ブラウザの名前の決め方）。
 * 名前の照合に関数を渡すと、計算した名前を受け取れる。空白は1つに畳む
 */
const nameOf = (a: HTMLElement) => {
    let got = "";
    within(a.parentElement!).getByRole("link", { name: (n, el) => { if (el === a) got = n; return el === a; } });
    return got.replace(/\s+/g, " ").trim();
};

describe("HomeMosaic", () => {
    /** スマホの何段目か・PC の何段目か・幅 */
    const at = (c: HTMLElement) => Array.from(c.querySelector("ol")!.children as HTMLCollectionOf<HTMLElement>)
        .map((li) => [li.style.getPropertyValue("--r"), li.style.getPropertyValue("--p"), !!li.style.getPropertyValue("--w")]);

    it("大きく1枚 → 2枚 → 2枚 の順に並ぶ（1枚ずつの項目。2枚の段は同じ段に左右から入る）", () => {
        const { container } = render(<HomeMosaic photos={["a", "b", "c", "d", "e", "f"].map((i) => photo(i))} locale="ja" />);
        expect(at(container)).toEqual([["1", "1", false], ["2", "1", true], ["2", "1", true], ["3", "2", true], ["3", "2", true], ["4", "3", false]]);
        const lis = Array.from(container.querySelector("ol")!.children);
        expect(lis.map((li) => li.className.includes("justify-self-end"))).toEqual([false, false, true, false, true, false]);
    });

    it("🔴 小さい2枚も切らない。高さがそろうように、幅を写真の形で分ける", () => {
        const { container } = render(<HomeMosaic locale="ja" photos={[photo("a"), photo("b", { width: 3000, height: 2000 } as Partial<Photo>), photo("c", { width: 2000, height: 3000 } as Partial<Photo>)]} />);
        const [, b, c] = Array.from(container.querySelector("ol")!.children as HTMLCollectionOf<HTMLElement>);
        const shape = (li: HTMLElement) => {
            const m = li.style.getPropertyValue("--w").match(/calc\(([\d.]+)% - ([\d.]+)px\)/)!;
            const ar = Number((li.querySelector("a")!.firstElementChild as HTMLElement).style.aspectRatio.split("/")[0]);
            return { ar, w: Number(m[1]) * 3.58 - Number(m[2]), contain: li.querySelector("img")!.className.includes("object-contain") };
        };
        const [x, y] = [shape(b), shape(c)];
        expect([x.ar, y.ar]).toEqual([1.5, 0.6667]);
        expect([x.contain, y.contain]).toEqual([false, false]);
        expect(Math.abs(x.w / x.ar - y.w / y.ar), "2枚の高さが違う").toBeLessThan(1);
        expect(x.w + y.w + 12).toBeGreaterThan(357);
        expect(x.w + y.w + 12).toBeLessThanOrEqual(358);
    });

    it("先頭が縦長なら、PC の左右の幅を入れ替える（右の下を空けない）", () => {
        const cols = (over: Partial<Photo>) => { const { container, unmount } = render(<HomeMosaic photos={[photo("a", over), photo("b"), photo("c")]} locale="ja" />); const c = container.querySelector("ol")!.className; unmount(); return c; };
        expect(cols({ width: 3000, height: 2000 } as Partial<Photo>)).toContain("lg:grid-cols-[minmax(0,662fr)_minmax(0,442fr)]");
        expect(cols({ width: 3000, height: 4000 } as Partial<Photo>)).toContain("lg:grid-cols-[minmax(0,442fr)_minmax(0,662fr)]");
    });

    it("一覧が1枚ずれても、ほかの写真を作り直さない（段ごとの key だと全部作り直していた）", () => {
        const all = ["a", "b", "c", "d", "e", "f"].map((i) => photo(i));
        const { container, rerender } = render(<HomeMosaic photos={all} locale="ja" />);
        const before = new Map(tiles(container).map((t) => [t.dataset.photoId, t]));
        rerender(<HomeMosaic photos={all.slice(1)} locale="ja" />);
        for (const t of tiles(container)) expect(t, t.dataset.photoId).toBe(before.get(t.dataset.photoId));
    });

    it("同じ写真が2回入っても、2枚の段に穴を空けない（大きい1枚は何番目かで決める）", () => {
        const a = photo("a"), b = photo("b"), c = photo("c");
        const { container } = render(<HomeMosaic photos={[a, a, b, c]} locale="ja" />);
        // editorialRows: [a] 大 → (a,b) 2枚 → [c] 大
        expect(at(container).map((x) => x[2])).toEqual([false, true, true, false]);
    });

    it("最初に読むのは3枚（大きい1枚＋最初の2枚の段）。同じ段の右だけ遅れない", () => {
        render(<HomeMosaic photos={["a", "b", "c", "d"].map((i) => photo(i))} locale="ja" />);
        const imgs = screen.getAllByRole("img");
        expect(imgs.map((i) => i.getAttribute("loading"))).toEqual(["eager", "eager", "eager", "lazy"]);
    });

    // 🔴 **名前は中身から組む**（`aria-label` を付けない）。別の文を `aria-label` に書いていたので、
    // 見えている文字（撮影地・名前・数）と読み上げの名前が食い違い、Lighthouse の
    // label-content-name-mismatch がトップの全タイルで落ちていた（2026-09-30 本番で実測）
    it("読み上げの名前は見えている文字をそのまま含む（写真の説明 → 撮影地 → 撮った人 → 何枚の投稿か → いいね）", () => {
        const { container } = render(<HomeMosaic
            photos={[photo("a", { extraImages: [{ src: "https://cdn/x.jpg" }] } as Partial<Photo>)]} locale="ja" />);
        const a = tiles(container)[0];
        expect(a.hasAttribute("aria-label"), "中身と違う名前を上書きしている").toBe(false);
        const name = nameOf(a);
        // 画面に見えている文字（撮影地・名前と時期・数）が、見えている順のまま名前に入る
        const visible = ["パリ", "丸田 2日前", "3"];
        let at = 0;
        for (const v of visible) { const i = name.indexOf(v, at); expect(i, `${v} が名前に無い: ${name}`).toBeGreaterThanOrEqual(0); at = i + v.length; }
        expect(name.startsWith("題a")).toBe(true);        // 先頭は写真の説明（題）
        expect(name).toMatch(/2枚の投稿 ?、いいね 3件$/);
    });

    it("サーバーが入れた「無題」は読まない・英語の1件は単数", () => {
        const { container } = render(<HomeMosaic photos={[photo("a", { title: "無題", likes: 1 })]} locale="en" />);
        const label = nameOf(tiles(container)[0]);
        expect(label).not.toContain("無題");
        expect(label).toMatch(/, 1 like$/);
    });

    it("スマホでも本文の幅に収め、角は 14（端から端まで出すのは、最初の画面の写真とフォロー中の投稿だけ）", () => {
        const { container } = render(<HomeMosaic photos={[photo("a")]} locale="ja" />);
        expect(container.querySelector("ol")!.className).not.toContain("-mx-4");
        expect(tiles(container)[0].firstElementChild!.className).toContain("rounded-xl");
    });

    it("大きい1枚は写真の比のまま全体を見せる（縦長 3:4 と横長 1.91:1 を越える写真だけ枠を止める）", () => {
        const ratioOf = (w: number, h: number) => {
            const { container, unmount } = render(<HomeMosaic photos={[photo("a", { width: w, height: h } as Partial<Photo>)]} locale="ja" />);
            const box = tiles(container)[0].firstElementChild as HTMLElement;
            const got = [Number(box.style.aspectRatio.split("/")[0]), box.querySelector("img")!.className.includes("object-contain!")];
            unmount();
            return got;
        };
        expect(ratioOf(3000, 2000)).toEqual([1.5, false]);
        expect(ratioOf(3000, 4000)).toEqual([0.75, false]);
        expect(ratioOf(1000, 2000)).toEqual([0.75, true]);
        expect(ratioOf(4000, 1000)).toEqual([1.91, true]);
    });

    it("🔴 写真の上には何も重ねない（明るい写真でも字が読める）", () => {
        const { container } = render(<HomeMosaic photos={[photo("a", { extraImages: [{ src: "https://cdn/x.jpg" }] } as Partial<Photo>), photo("b")]} locale="ja" firstPostIds={new Set(["a"])} />);
        for (const a of tiles(container)) {
            const box = a.firstElementChild as HTMLElement;
            expect(box.textContent).toBe("");
            expect(box.querySelectorAll("svg")).toHaveLength(0);
        }
    });

    it("各1枚は写真ページへのリンク。題・撮影地・撮った人・いいねの数を読み上げる", () => {
        const { container } = render(<HomeMosaic photos={[photo("a")]} locale="ja" />);
        const a = tiles(container)[0];
        expect(a.getAttribute("href")).toBe(ROUTES.PHOTO("a"));
        const label = nameOf(a);
        for (const part of ["題a", "パリ", "丸田"]) expect(label).toContain(part);
        expect(label).toMatch(/、いいね 3件$/);
    });

    it("写真の下に撮影地（最初の区切りまで）と「名前 ◯日前」（「·」で区切らない）。小さい札にも同じ物を出す", () => {
        const { container } = render(<HomeMosaic photos={["a", "b", "c"].map((i) => photo(i))} locale="ja" />);
        const [hero, pair] = tiles(container);
        expect(hero.textContent).toContain("パリ");
        expect(hero.textContent).not.toContain("フランス");
        expect(hero.textContent).toContain("丸田 2日前");
        expect(hero.textContent, "名前と時期を「·」で区切っている").not.toContain("·");
        expect(pair.textContent).toContain("丸田");
        expect(pair.textContent).toContain("2日前");
    });

    it("撮影地が無い写真は題の行ごと出さないが、誰の写真かは出す", () => {
        const { container } = render(<HomeMosaic photos={[photo("a", { location: "" })]} locale="ja" />);
        expect(tiles(container)[0].querySelector(".font-serif")).toBeNull();
        expect(nameOf(tiles(container)[0])).toContain("丸田");
    });

    it("「◯日前」は静的HTMLに焼かない（ビルドの翌日以降に水和が食い違う）", () => {
        const html = renderToString(<HomeMosaic photos={[photo("a")]} locale="ja" />);
        expect(html).not.toContain("日前");
    });

    it("写真の下にいいねの数と「2枚の投稿」。いいねが 0 なら数もハートも出さない", () => {
        const { container } = render(<HomeMosaic
            photos={[photo("a", { likes: 12, extraImages: [{ src: "https://cdn/x.jpg" }] } as Partial<Photo>), photo("b")]}
            locale="ja" />);
        const [first, second] = tiles(container);
        expect(first.querySelector("[aria-hidden].tabular-nums")?.textContent).toBe("12");
        expect(first.textContent).toContain("2枚の投稿");
        expect(second.textContent).not.toContain("枚の投稿");
        const { container: zero } = render(<HomeMosaic photos={[photo("z", { likes: 0 })]} locale="ja" />);
        expect(zero.querySelectorAll("svg")).toHaveLength(0);
        expect(zero.textContent).not.toContain("いいね");
    });

    it("画像の大きさの申告は段の種類で分ける", () => {
        // 縮小版（派生）が無い写真には `Thumb` が申告を付けないので、派生を持たせる
        const withDerivs = (i: string) => photo(i, { thumbSm: `https://cdn/${i}-256.webp`, thumbSrc: `https://cdn/${i}-512.webp` } as Partial<Photo>);
        render(<HomeMosaic photos={["a", "b", "c"].map(withDerivs)} locale="ja" />);
        const imgs = screen.getAllByRole("img");
        const sizes = imgs.map((i) => i.getAttribute("sizes") ?? i.closest("picture")?.querySelector("source")?.getAttribute("sizes"));
        expect(sizes[0]).toBe(MOSAIC_HERO_SIZES);
        // 大きさの分からない2枚は半分ずつ（PC は右の列 442 の半分から、間 12 の半分を引く）
        expect(sizes[1]).toMatch(/, 215px$/);
        expect(sizes[1]).toContain("(max-width:39.99rem) calc(50vw - 22px)");
    });

    // alt は「題（撮影地）」の形で撮影地を含む。重ねた撮影地も読ませると、同じ地名が続けて二度読まれた
    it("写真の説明が撮影地を含むなら、下の撮影地は読ませない（同じ地名を二度読まない）", () => {
        const { container } = render(<HomeMosaic photos={[photo("a"), photo("b", { alt: "夕日の港" } as Partial<Photo>)]} locale="ja" />);
        const [a, b] = tiles(container);
        const nameA = nameOf(a);
        expect(nameA.split("パリ").length - 1, nameA).toBe(1);
        // 説明が撮影地を含まない写真は、下の撮影地を読ませる
        expect(nameOf(b)).toContain("パリ");
    });

    // 読み込みに失敗すると `Thumb` は <img> ごと外す。名前を中身から組むので、題が消えないように
    it("画像を読めなかったときも、写真の説明は名前に残る", () => {
        const { container } = render(<HomeMosaic photos={[photo("a")]} locale="ja" />);
        fireEvent.error(container.querySelector("img")!);
        expect(container.querySelector("img[src*='cdn']"), "画像が残っている（前提が崩れた）").toBeNull();
        expect(nameOf(tiles(container)[0]).startsWith("題a")).toBe(true);
    });

    it("いいねの読み上げ文は画面に出さない（sr-only）・見える数字は読ませない", () => {
        const { container } = render(<HomeMosaic photos={[photo("a")]} locale="ja" />);
        const said = Array.from(tiles(container)[0].querySelectorAll("span")).find((s) => s.textContent === "、いいね 3件")!;
        expect(said.className.split(/\s+/)).toContain("sr-only");
        expect(tiles(container)[0].querySelector(".tabular-nums")!.getAttribute("aria-hidden")).toBe("true");
    });

    it("はじめての投稿の印（札 journey.photo-ios#537 案1）: 渡した写真だけに出て、読み上げの名前にも入る。静的 HTML には焼かない", () => {
        const photos = ["a", "b", "c"].map((i) => photo(i));
        const { container } = render(<HomeMosaic photos={photos} locale="ja" firstPostIds={new Set(["b"])} />);
        const marks = container.querySelectorAll('[data-testid="home-first-post"]');
        expect(marks.length).toBe(1);
        const [, b, c] = tiles(container);
        expect(b.contains(marks[0])).toBe(true);
        expect(nameOf(b)).toContain("はじめての投稿");
        expect(nameOf(c)).not.toContain("はじめての投稿");
        // 時刻で決まるので、サーバーで描いた HTML には出さない（水和が食い違わない）
        expect(renderToString(<HomeMosaic photos={photos} locale="ja" firstPostIds={new Set(["b"])} />)).not.toContain("はじめての投稿");
    });

    it("はじめての投稿の印は写真の下の真鍮の字（写真の上のガラスの札をやめた・2026-12-26）", () => {
        const { container } = render(<HomeMosaic photos={[photo("a")]} locale="ja" firstPostIds={new Set(["a"])} />);
        const mark = container.querySelector('[data-testid="home-first-post"]') as HTMLElement;
        expect(mark.className).toContain("text-accent");
        expect(mark.textContent).toBe("はじめての投稿");
    });
});

describe("HomeMosaic: 写真を開く動きの印", () => {
    it("どの札も写真の箱を PhotoZoomSource で包み、その写真の印を持つ", () => {
        const { container } = render(<HomeMosaic photos={["a", "b", "c"].map((i) => photo(i))} locale="ja" />);
        for (const a of tiles(container)) {
            const box = a.querySelector("[data-photo-zoom-source]");
            expect(box?.getAttribute("data-photo-zoom-source"), a.dataset.photoId).toBe(a.dataset.photoId);
            expect(box?.querySelector("img")).not.toBeNull();
        }
    });
});
