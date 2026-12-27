// @vitest-environment jsdom
// ↑ happy-dom では結果が変わる（原因は未調査。2026-09-30 の切り替えで落ちたもの）。DOM のテストの既定は happy-dom（vitest.config.ts）
import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import GalleryGrid from "../GalleryGrid";
import { GRID_SIZES_5XL, COLUMNS_LEAD_SIZES, COLUMNS_SIZES, COLUMNS_SINGLE_SIZES, MINI_GRID_SIZES, GRID_SIZES_6XL, GRID_SIZES_SEARCH, SEARCH_PLACE_SIZES, MOSAIC_HERO_SIZES, MOSAIC_PAIR_SIZES, EDITORIAL_HERO_SIZES, EDITORIAL_PAIR_SIZES,
    COLUMN_HERO_SIZES, COLUMN_PAIR_SIZES, FEED_SIZES, HOME_GRID_SIZES, HOME_GRID_COLUMN_SIZES } from "../gridSizes";
import type { Photo } from "@/lib/data/photos";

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

/**
 * Chromium で実測した箱の幅（画面幅 → px）。**ブラウザの既定フォントは 16px。**
 *
 * 以前は `@media (max-width:639px)` で `html{font-size:14px}` を当てていて、
 * 640px 未満の root が 14px だった（実測 179.25 ＝ `(390 - 28 - 3.5) / 2`）。2026-10-30（束 0a）に外したので、
 * 640px 未満も root 16px（余白16・隙間4）。640px 未満は `next dev` を配って取り直した（320→142・390→177・639→301.5）。取り直すときは `out/` を配って
 * `img.getBoundingClientRect().width` を読むこと。
 */
const MEASURED_5XL: Array<[number, number]> = [
    [320, 142], [390, 177], [639, 301.5], [640, 193], [641, 194], [768, 231], [1024, 236], [1280, 236], [1536, 236],
];
const MEASURED_6XL: Array<[number, number]> = [
    [320, 142], [390, 177], [639, 301.5], [640, 199], [641, 199], [768, 241], [1024, 244], [1280, 276], [1536, 276],
];
/** 「探す」の写真の札（正方形・2026-12-26 の板）。Chromium で `next dev` を配って読んだ（2026-12-26） */
const MEASURED_SEARCH: Array<[number, number]> = [
    [320, 138], [390, 173], [639, 297.5], [640, 290], [641, 290.5], [767, 353.5], [768, 232],
    [1023, 317], [1024, 228], [1151, 259.75], [1183, 267.75], [1184, 268], [1280, 268], [1536, 268],
];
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
const MEASURED_MOSAIC_PAIR: Array<[number, number]> = [
    [320, 138], [390, 173], [531, 243.5], [640, 290], [768, 290], [1023, 290],
    [1024, 183.61], [1100, 198.52], [1183, 214.8], [1184, 215], [1280, 215], [1536, 215],
];
const MEASURED_COLUMN_HERO: Array<[number, number]> = [[390, 358], [768, 592], [1024, 576], [1100, 640], [1280, 640], [1536, 640]];
const MEASURED_COLUMN_PAIR: Array<[number, number]> = [[390, 173], [768, 290], [1024, 282], [1100, 314], [1280, 314], [1536, 314]];
/** フォロー中の投稿。スマホは画面の端から端まで */
const MEASURED_FEED: Array<[number, number]> = [[320, 320], [390, 390], [768, 592], [1024, 576], [1100, 640], [1280, 640]];
/** 詰めた格子。ログイン前は PC 6列、ログイン後は3列のまま */
const MEASURED_HOME_GRID: Array<[number, number]> = [
    [320, 93.33], [390, 116.66], [531, 163.66], [640, 194.66], [1023, 194.66], [1024, 156.66], [1183, 183.16], [1280, 183.33], [1536, 183.33],
];
const MEASURED_HOME_GRID_COLUMN: Array<[number, number]> = [[390, 116.66], [768, 194.66], [1024, 189.33], [1100, 210.66], [1280, 210.66], [1536, 210.66]];

const TOLERANCE = 0.02; // 実測との差は2%まで（式を実測に合わせたので絞れる）

/**
 * 保存した写真とお気に入りの並び（`GalleryGrid` の `layout="editorial"`・2026-10-31 束 2）。
 * `next dev` を配って当時の `/tag/finland` の `[data-layout=editorial] a[data-photo-id]` の幅を読んだ
 */
const MEASURED_EDITORIAL_HERO: Array<[number, number]> = [
    [320, 300], [390, 370], [767, 747], [768, 363], [1024, 491], [1151, 554.5], [1152, 555], [1280, 555], [1536, 555],
];
const MEASURED_EDITORIAL_PAIR: Array<[number, number]> = [
    [320, 145], [390, 180], [767, 368.5], [768, 176.5], [1024, 240.5], [1151, 272.25], [1152, 272.5], [1280, 272.5], [1536, 272.5],
];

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

    it.each(MEASURED_5XL)("max-w-5xl の画面: 画面幅 %ipx で実測 %ipx に合う", (vw, actual) => {
        const declared = resolveSizes(GRID_SIZES_5XL, vw);
        expect(declared).not.toBeNull();
        expect(Math.abs(declared! - actual) / actual).toBeLessThanOrEqual(TOLERANCE);
    });

    it.each(MEASURED_6XL)("max-w-6xl の画面: 画面幅 %ipx で実測 %ipx に合う", (vw, actual) => {
        const declared = resolveSizes(GRID_SIZES_6XL, vw);
        expect(declared).not.toBeNull();
        expect(Math.abs(declared! - actual) / actual).toBeLessThanOrEqual(TOLERANCE);
    });

    it.each(MEASURED_SEARCH)("さがす: 画面幅 %ipx で実測 %ipx に合う", (vw, actual) => {
        const declared = resolveSizes(GRID_SIZES_SEARCH, vw);
        expect(declared).not.toBeNull();
        expect(Math.abs(declared! - actual) / actual).toBeLessThanOrEqual(TOLERANCE);
    });

    it.each(MEASURED_EDITORIAL_HERO)("お気に入りの大きい1枚: 画面幅 %ipx で実測 %ipx に合う", (vw, actual) => {
        const declared = resolveSizes(EDITORIAL_HERO_SIZES, vw);
        expect(declared).not.toBeNull();
        expect(Math.abs(declared! - actual) / actual).toBeLessThanOrEqual(TOLERANCE);
    });

    it.each(MEASURED_EDITORIAL_PAIR)("お気に入りの2枚の段: 画面幅 %ipx で実測 %ipx に合う", (vw, actual) => {
        const declared = resolveSizes(EDITORIAL_PAIR_SIZES, vw);
        expect(declared).not.toBeNull();
        expect(Math.abs(declared! - actual) / actual).toBeLessThanOrEqual(TOLERANCE);
    });

    it.each([
        ["探すの撮影地の札", SEARCH_PLACE_SIZES, MEASURED_SEARCH_PLACE],
        ["ログイン後の列の大きい1枚", COLUMN_HERO_SIZES, MEASURED_COLUMN_HERO],
        ["ログイン後の列の2枚の段", COLUMN_PAIR_SIZES, MEASURED_COLUMN_PAIR],
        ["フォロー中の投稿", FEED_SIZES, MEASURED_FEED],
        ["ホームの詰めた格子", HOME_GRID_SIZES, MEASURED_HOME_GRID],
        ["ログイン後の詰めた格子", HOME_GRID_COLUMN_SIZES, MEASURED_HOME_GRID_COLUMN],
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

    it.each(MEASURED_MOSAIC_PAIR)("ホームの2枚の段: 画面幅 %ipx で実測 %ipx に合う", (vw, actual) => {
        const declared = resolveSizes(MOSAIC_PAIR_SIZES, vw);
        expect(declared).not.toBeNull();
        expect(Math.abs(declared! - actual) / actual).toBeLessThanOrEqual(TOLERANCE);
    });

    /**
     * **柱を置いたのに `sizes` を据え置く**のがいちばん起きやすい間違い
     * （容器と列数だけ直して申告を忘れる）。その形を通すと落ちること。
     */
    // 2026-10-31 束 1: 柱をやめたので「柱のぶん」の自己確認を、**以前の柱つきの式では今の幅に合わない**ことに替えた
    it("以前の柱つき・3列の式は、今のさがすの幅で落ちる（判定の自己確認）", () => {
        const OLD = "(max-width:39.99rem) calc(50vw - 1.125rem), (max-width:47.99rem) calc(33.33vw - 1.25rem), (max-width:63.99rem) calc(33.33vw - 1.583rem), (max-width:71.99rem) calc(33.33vw - 7.41667rem), 16.58333rem";
        const bad = MEASURED_SEARCH.filter(([vw, actual]) => {
            const d = resolveSizes(OLD, vw);
            return d === null || Math.abs(d - actual) / actual > TOLERANCE;
        });
        // 640〜767（3 列 → 2 列に変えた幅）と 1024（柱が無くなり 4 列になった幅）は以前の式では合わない
        // （768 以上の 3 列と、箱が頭打ちになる幅は、たまたま以前の式とほぼ同じ幅になる）
        expect(bad.map(([vw]) => vw), "以前の式でも通る＝この判定は空回りしている").toEqual(expect.arrayContaining([640, 641, 767, 1024]));
    });

    // **この判定が空回りしていないこと。** 直す前の式を通すと落ちるはず。
    //
    // 旧式は容器の余白も段の隙間も無視していたので、**どの画面幅でもずれている**
    // （320px でも 160px と申告して実際は 144px＝11%）。ただし**選ばれる候補が
    // 実際に変わったのは** 256/512 の境目をまたぐ 640 / 1024 / 1280 / 1536 の
    // ところ（実測: そこだけ 512w → 256w になった）。
    it("直す前の式は全部の幅で落ちる（判定の自己確認）", () => {
        const OLD = "(max-width:640px) 50vw, (max-width:1024px) 33vw, 25vw";
        const bad = MEASURED_5XL.filter(([vw, actual]) => {
            const d = resolveSizes(OLD, vw);
            return d === null || Math.abs(d - actual) / actual > TOLERANCE;
        });
        expect(bad.map(([vw]) => vw)).toEqual(MEASURED_5XL.map(([vw]) => vw));
        // いちばんひどいのは画面が広いとき（容器が頭打ちなのに vw で伸び続ける）
        expect(resolveSizes(OLD, 1536)! / 236).toBeGreaterThan(1.5);
    });

    // **容器に上限があるので、いちばん広いときは vw で申告してはいけない。**
    it.each([["5xl", GRID_SIZES_5XL], ["6xl", GRID_SIZES_6XL], ["さがす", GRID_SIZES_SEARCH], ["ホームの大きい1枚", MOSAIC_HERO_SIZES], ["ホームの2枚の段", MOSAIC_PAIR_SIZES], ["お気に入りの大きい1枚", EDITORIAL_HERO_SIZES], ["お気に入りの2枚の段", EDITORIAL_PAIR_SIZES], ["タグなどの頁の先頭", COLUMNS_LEAD_SIZES], ["タグなどの頁の残り", COLUMNS_SIZES], ["1枚だけの頁", COLUMNS_SINGLE_SIZES], ["小さい格子", MINI_GRID_SIZES]])("%s: 最後の受け皿は固定px（vw ではない）", (_n, sizes) => {
        const last = splitTop(sizes).pop()!.trim();
        // 固定幅の計算（rem と px だけの calc）も可。vw を含むものは不可
        expect(last).toMatch(/^([\d.]+(px|rem)|calc\(\s*[\d.]+(px|rem)\s+-\s+[\d.]+(px|rem)\s*\))$/);   // `-` の前後は空白が要る（無いと CSS として無効）
    });

    // **境界は Tailwind に合わせて手前で切る。** `sm:` は 640px **から**効くのに
    // `(max-width:640px)` も 640 を含むので、ちょうど 640px で食い違っていた。
    it.each([["5xl", GRID_SIZES_5XL], ["6xl", GRID_SIZES_6XL], ["さがす", GRID_SIZES_SEARCH], ["ホームの大きい1枚", MOSAIC_HERO_SIZES], ["ホームの2枚の段", MOSAIC_PAIR_SIZES], ["お気に入りの大きい1枚", EDITORIAL_HERO_SIZES], ["お気に入りの2枚の段", EDITORIAL_PAIR_SIZES], ["タグなどの頁の先頭", COLUMNS_LEAD_SIZES], ["タグなどの頁の残り", COLUMNS_SIZES], ["1枚だけの頁", COLUMNS_SINGLE_SIZES], ["小さい格子", MINI_GRID_SIZES]])("%s: 境界に 640px / 1024px を素で使わない", (_n, sizes) => {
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
    it("渡した max-w-5xl の式が、全部の <source> に出る", () => {
        const { container } = render(<GalleryGrid photos={[photo("a")]} locale="ja" sizes={GRID_SIZES_5XL} />);
        const all = Array.from(container.querySelectorAll("source"));
        expect(all.length).toBeGreaterThanOrEqual(2);
        expect(all.map((s) => s.getAttribute("sizes"))).toEqual(all.map(() => GRID_SIZES_5XL));
    });

    /**
     * **`sizes` は必須。既定値を置かない。**
     *
     * 置いていた頃、「集約ページが `GRID_SIZES_6XL` を渡すのをやめる」変異が
     * テストを**素通りした**——容器が広いのに狭い方の式が黙って使われ、
     * 箱 276px に 236px と申告して**小さすぎる候補を選ぶ**（ぼやける）。
     *
     * ここは `tsc` が守る。任意に戻すと「使われていない
     * `@ts-expect-error`」で**型検査が落ちる**（`npm run verify` が拾う）。
     */
    it("sizes を省くと型検査が落ちる（既定値を置かない）", () => {
        const omitted = () => (
            // @ts-expect-error sizes は必須（省略できてはいけない）
            <GalleryGrid photos={[photo("z")]} locale="ja" />
        );
        expect(typeof omitted).toBe("function");
    });

    it("渡された式をそのまま出す", () => {
        const { container } = render(<GalleryGrid photos={[photo("b")]} locale="ja" sizes={GRID_SIZES_6XL} />);
        const all = Array.from(container.querySelectorAll("source"));
        expect(all.length).toBeGreaterThanOrEqual(2);
        expect(all.map((s) => s.getAttribute("sizes"))).toEqual(all.map(() => GRID_SIZES_6XL));
    });

    it("写真が出ている（描画そのものが壊れていない）", () => {
        render(<GalleryGrid photos={[photo("c")]} locale="ja" sizes={GRID_SIZES_5XL} />);
        expect(screen.getAllByRole("img").length).toBeGreaterThan(0);
    });
});
