// @vitest-environment jsdom
// ↑ happy-dom では結果が変わる（原因は未調査。2026-09-30 の切り替えで落ちたもの）。DOM のテストの既定は happy-dom（vitest.config.ts）
import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import GalleryGrid from "../GalleryGrid";
import { COLLECTION_ROWS, HOME_ROWS, PROFILE_ROWS, SAVED_ROWS, SEARCH_ROWS } from "../gridSizes";
import type { Photo } from "@/lib/data/photos";
import { rowsOf } from "@/lib/utils/photoRows";

/**
 * **`sizes` は「実際に描かれる幅」を申告する。** 段の1枚ずつの幅との突き合わせは `lib/utils/__tests__/photoRows.test.ts`。
 * ここは書き方の決まりと、`<source>` までの配線
 */
describe("段の箱の書き方", () => {
    const ALL = Object.entries({ HOME_ROWS, SEARCH_ROWS, SAVED_ROWS, COLLECTION_ROWS, PROFILE_ROWS });

    // **容器に上限があるので、いちばん広いときは vw で申告してはいけない。**
    it.each(ALL)("%s: 最後の受け皿は固定px（vw ではない）", (_n, layout) => {
        expect(rowsOf([1], layout)[0].sizes.split(", ").pop()).toMatch(/^\d+px$/);
    });

    // **境界は Tailwind に合わせて手前で切る。** `sm:` は 640px **から**効くのに `(max-width:640px)` も 640 を含む
    it.each(ALL)("%s: 境界に 640px / 1024px を素で使わない", (_n, layout) => {
        const { sizes } = rowsOf([1], layout)[0];
        expect(sizes).not.toMatch(/max-width:\s*(640|768|1024|1152|1200)(px|rem)/);
        expect(sizes).not.toMatch(/max-width:\s*(40|48|64|72)rem/);
    });
});

/** **派生を持たせる。** 無いと `Thumb` は `<picture>` を出さないので `sizes` も出ない */
const photo = (id: string): Photo => {
    const b = `https://journey-photo.com/uploads/${id}`;
    return {
        id, src: `${b}.jpg`, title: "題", description: "", category: "landscape", tags: [], published: true,
        thumbSrc: `${b}_thumb.webp`, thumbSm: `${b}_thumb_sm.webp`,
        thumbAvif: `${b}_thumb.avif`, thumbSmAvif: `${b}_thumb_sm.avif`,
    } as unknown as Photo;
};

describe("配線", () => {
    // **`<source>` は AVIF と WebP の2本ある。** 片方だけ見ていると、もう片方が
    // `sizes` を失っても緑になる（WebP しか出ない端末で効かなくなる）。
    it("段の組みから出した式が、全部の <source> に出る", () => {
        const { container } = render(<GalleryGrid photos={[photo("a")]} locale="ja" rows={SEARCH_ROWS} />);
        const all = Array.from(container.querySelectorAll("source"));
        expect(all.length).toBeGreaterThanOrEqual(2);
        expect(all.map((s) => s.getAttribute("sizes"))).toEqual(all.map(() => rowsOf([4 / 3], SEARCH_ROWS)[0].sizes));
    });

    // 既定値を置くと、容器の違う画面に足したときに黙って間違った `sizes` が使われる。`tsc` が守る
    it("rows を省くと型検査が落ちる（既定値を置かない）", () => {
        const omitted = () => (
            // @ts-expect-error rows は必須（省略できてはいけない）
            <GalleryGrid photos={[photo("z")]} locale="ja" />
        );
        expect(typeof omitted).toBe("function");
    });

    it("写真が出ている（描画そのものが壊れていない）", () => {
        render(<GalleryGrid photos={[photo("c")]} locale="ja" rows={SEARCH_ROWS} />);
        expect(screen.getAllByRole("img").length).toBeGreaterThan(0);
    });
});
