// @vitest-environment jsdom
// ↑ happy-dom では結果が変わる（原因は未調査。2026-09-30 の切り替えで落ちたもの）。DOM のテストの既定は happy-dom（vitest.config.ts）
import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import GalleryGrid from "../GalleryGrid";
import { COLUMNS_LEAD_SIZES, COLUMNS_SIZES, COLUMNS_SINGLE_SIZES, MINI_GRID_SIZES, SEARCH_PLACE_SIZES, SEARCH_ROWS, MOSAIC_HERO_SIZES, MOSAIC_TALL_HERO_SIZES,
    COLUMN_HERO_SIZES, FEED_SIZES } from "../gridSizes";
import type { Photo } from "@/lib/data/photos";
import { rowsOf } from "@/lib/utils/photoRows";

/**
 * **`sizes` は「実際に描かれる幅」を申告する。**
 *
 * ずれるとブラウザが選ぶ候補が変わる。以前は `GalleryGrid` が
 * `"(max-width:640px) 50vw, (max-width:1024px) 33vw, 25vw"` を決め打ちして
 * いて、**256px の候補が一度も選ばれなかった**（実測・トップページ30枚）:
 *
 *     画面 1280px DPR1  箱 236px  256w 0件 / 512w 30件   ← 236px の箱に 512px
 *     ちょうど 640px    箱 193px  256w 0件 / 512w 30件
 *
 * 直したあと:
 *
 *     画面 1280px DPR1  箱 236px  256w 30件 / 512w 0件
 *     画面 1280px DPR2  箱 236px  256w  0件 / 512w 30件  ← DPR2 は 512 が正しいので不変
 *
 * jsdom はレイアウトを計算しないので、**Chromium で測った箱の幅を表にして**
 * 式がそれと合うかを見る。表を取り直すときは、`out/` を配って
 * `img.getBoundingClientRect().width` を画面幅ごとに読むこと。
 */

/** `sizes` の式を、指定の画面幅で解く（ブラウザがやることの最小版） */
const ROOT_PX = 16; // `sizes` の rem は**ブラウザの既定**で解かれる（実測）

/** 括弧の外の「,」だけで切る（`min(640px, calc(…))` を割らない） */
function splitTop(sizes: string): string[] {
    const out = [""];
    let depth = 0;
    for (const c of sizes) {
        if (c === "(") depth++;
        if (c === ")") depth--;
        if (c === "," && depth === 0) out.push("");
        else out[out.length - 1] += c;
    }
    return out;
}

function resolveSizes(sizes: string, viewport: number): number | null {
    const unit = (n: string, u: string) =>
        u === "vw" ? (parseFloat(n) / 100) * viewport : u === "rem" ? parseFloat(n) * ROOT_PX : parseFloat(n);
    const len = (raw: string): number | null => {
        const s = raw.trim();
        const min = s.match(/^min\((.+),\s*(calc\(.+\)|[^,]+)\)$/);
        if (min) return Math.min(len(min[1])!, len(min[2])!);
        const calc = s.match(/^calc\(\s*([\d.]+)(vw|rem|px)\s*-\s*([\d.]+)(vw|rem|px)\s*\)$/);
        if (calc) return unit(calc[1], calc[2]) - unit(calc[3], calc[4]);
        const one = s.match(/^([\d.]+)(vw|rem|px)$/);
        return one ? unit(one[1], one[2]) : null;
    };
    for (const part of splitTop(sizes)) {
        const t = part.trim();
        const m = t.match(/^\(max-width:\s*([\d.]+)(px|rem)\)\s+(.+)$/);
        if (!m) return len(t);              // 条件なし＝最後の受け皿
        if (viewport <= unit(m[1], m[2])) return len(m[3]);
    }
    return null;
}

/** 「探す」の撮影地の札（3:2）とおすすめ（3:4）。スマホは固定の幅で横に送る */
const MEASURED_SEARCH_PLACE: Array<[number, number]> = [[320, 156], [1023, 156], [1024, 143], [1151, 164.16], [1183, 169.5], [1184, 169.66], [1536, 169.66]];

/**
 * ホームの写真の並び。Chromium で `next dev` を配って `img` の幅を読んだ（2026-12-26 の板の形で取り直し）。
 * 640px 未満は本文の幅、640〜1023px は 592 の1列、1024px 以上は
 * ログイン前（page）が大きい1枚の右に小さい4枚、ログイン後（column）が 640 の列（柱 352 を引いた残りで頭打ち）
 */
const MEASURED_MOSAIC_HERO: Array<[number, number]> = [
    [320, 288], [390, 358], [531, 499], [640, 592], [768, 592], [1023, 592],
    [1024, 564.77], [1100, 610.95], [1183, 661.39], [1184, 662], [1280, 662], [1536, 662],
];
/** 大きい1枚が縦長のとき（左 442） */
const MEASURED_TALL_HERO: Array<[number, number]> = [[390, 358], [768, 592], [1024, 377.95], [1183, 441.6], [1184, 442], [1536, 442]];
const MEASURED_COLUMN_HERO: Array<[number, number]> = [[390, 358], [768, 592], [1024, 576], [1100, 640], [1280, 640], [1536, 640]];
/** フォロー中の投稿。スマホは画面の端から端まで */
const MEASURED_FEED: Array<[number, number]> = [[320, 320], [390, 390], [768, 592], [1024, 576], [1100, 640], [1280, 640]];
const TOLERANCE = 0.02; // 実測との差は2%まで（式を実測に合わせたので絞れる）

/** タグ、カテゴリ、カメラの頁の並び（`PhotoColumns`）と小さい格子（`PhotoMiniGrid`）。`next dev` を実ブラウザで開いて読んだ幅（2026-12-26） */
const MEASURED_COLUMNS: Array<[string, string, Array<[number, number]>]> = [
    ["先頭の1枚", COLUMNS_LEAD_SIZES, [[360, 360], [390, 390], [700, 700], [1024, 225], [1280, 265], [1600, 265]]],
    ["残り", COLUMNS_SIZES, [[360, 158], [390, 173], [700, 320], [1024, 225], [1280, 265], [1600, 265]]],
    ["1枚だけの頁", COLUMNS_SINGLE_SIZES, [[360, 360], [390, 390], [700, 700], [1024, 680], [1280, 680], [1600, 680]]],
    ["小さい格子", MINI_GRID_SIZES, [[360, 106.7], [390, 116.7], [700, 214.7], [1024, 156.7], [1280, 183.3], [1600, 183.3]]],
];

describe("グリッドの sizes が実際の幅と合っている", () => {
    it.each(MEASURED_COLUMNS)("タグなどの頁の%s", (_n, sizes, rows) => {
        for (const [vw, actual] of rows) {
            const declared = resolveSizes(sizes, vw);
            expect(declared, `${vw}px`).not.toBeNull();
            expect(Math.abs(declared! - actual) / actual, `${vw}px`).toBeLessThanOrEqual(TOLERANCE);
        }
    });

    it.each([
        ["探すの撮影地の札", SEARCH_PLACE_SIZES, MEASURED_SEARCH_PLACE],
        ["ログイン後の列の大きい1枚", COLUMN_HERO_SIZES, MEASURED_COLUMN_HERO],
        ["ホームの大きい1枚（縦長）", MOSAIC_TALL_HERO_SIZES, MEASURED_TALL_HERO],
        ["フォロー中の投稿", FEED_SIZES, MEASURED_FEED],
    ])("%s: どの画面幅でも実測に合う", (_name, sizes, measured) => {
        const off = measured.filter(([vw, actual]) => {
            const d = resolveSizes(sizes, vw);
            return d === null || Math.abs(d - actual) / actual > TOLERANCE;
        });
        expect(off).toEqual([]);
    });

    it.each(MEASURED_MOSAIC_HERO)("ホームの大きい1枚: 画面幅 %ipx で実測 %ipx に合う", (vw, actual) => {
        const declared = resolveSizes(MOSAIC_HERO_SIZES, vw);
        expect(declared).not.toBeNull();
        expect(Math.abs(declared! - actual) / actual).toBeLessThanOrEqual(TOLERANCE);
    });

    // **この判定が空回りしていないこと。** 直す前の式を通すと落ちるはず。
    //
    it("直す前の式は全部の幅で落ちる（判定の自己確認）", () => {
        const OLD = "(max-width:640px) 50vw, (max-width:1024px) 33vw, 25vw";
        const bad = MEASURED_MOSAIC_HERO.filter(([vw, actual]) => {
            const d = resolveSizes(OLD, vw);
            return d === null || Math.abs(d - actual) / actual > TOLERANCE;
        });
        expect(bad.map(([vw]) => vw)).toEqual(MEASURED_MOSAIC_HERO.map(([vw]) => vw));
    });

    // **容器に上限があるので、いちばん広いときは vw で申告してはいけない。**
    it.each([["ホームの大きい1枚", MOSAIC_HERO_SIZES], ["タグなどの頁の先頭", COLUMNS_LEAD_SIZES], ["タグなどの頁の残り", COLUMNS_SIZES], ["1枚だけの頁", COLUMNS_SINGLE_SIZES], ["小さい格子", MINI_GRID_SIZES]])("%s: 最後の受け皿は固定px（vw ではない）", (_n, sizes) => {
        const last = splitTop(sizes).pop()!.trim();
        // 固定幅の計算（rem と px だけの calc）も可。vw を含むものは不可
        expect(last).toMatch(/^([\d.]+(px|rem)|calc\(\s*[\d.]+(px|rem)\s+-\s+[\d.]+(px|rem)\s*\))$/);   // `-` の前後は空白が要る（無いと CSS として無効）
    });

    // **境界は Tailwind に合わせて手前で切る。** `sm:` は 640px **から**効くのに
    // `(max-width:640px)` も 640 を含むので、ちょうど 640px で食い違っていた。
    it.each([["ホームの大きい1枚", MOSAIC_HERO_SIZES], ["タグなどの頁の先頭", COLUMNS_LEAD_SIZES], ["タグなどの頁の残り", COLUMNS_SIZES], ["1枚だけの頁", COLUMNS_SINGLE_SIZES], ["小さい格子", MINI_GRID_SIZES]])("%s: 境界に 640px / 1024px を素で使わない", (_n, sizes) => {
        expect(sizes).not.toMatch(/max-width:\s*(640|768|1024|1152)(px|rem)/);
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
        const want = rowsOf([4 / 3], SEARCH_ROWS)[0].sizes;
        expect(all.map((s) => s.getAttribute("sizes"))).toEqual(all.map(() => want));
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
