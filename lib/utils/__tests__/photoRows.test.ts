import { describe, it, expect } from "vitest";
import { pairFrames, placeInRows, rowsOf, type RowSpec, type RowSpot } from "../photoRows";
import { HOME_COLUMN_ROWS, HOME_ROWS, PICK_ROWS, SEARCH_ROWS, SPOT_ROWS, WEEKLY_ROWS } from "../../../app/components/gridSizes";

/** 本番の新しい順の比（2026-12-28 に公開の一覧から写した） */
const LIVE = [0.75, 0.75, 1.33, 1.33, 1.33, 1.33, 1.33, 1.33, 0.75, 1.33, 0.96, 1.33, 0.75, 1.33, 0.75, 1.33, 1.33, 1.33, 0.75, 0.75, 0.75, 1.33,
    0.75, 1.33, 1.33, 1.5, 1.33, 0.75, 1.33, 1.5, 0.75, 0.56, 1.5, 0.75, 1.33, 1.33, 1.33, 1.33, 1.33, 0.67, 1.5, 1.5, 1.5, 0.96, 1.5, 1.5, 1.5, 1.5,
    1.5, 1.5, 1.5, 0.85, 1.5, 1.5, 1.5, 1.42, 1.33, 1.5, 1.5, 1.5, 1.5, 1.5, 1.5, 1.5, 1.5, 1.5, 1.5];
/** 極端な形（細長い物、横に長い物）も混ぜる */
const WILD = [3, 0.5, 0.5, 3, 3, 1, 0.5, 2.4, 1.9, 0.5, 0.5, 0.5, 3];

type Placed = { w: number; h: number };
/** ブラウザの折り返しと同じに、幅を足して箱を越えたら次の段（小数の足し算の誤差は越えたと数えない。ブラウザは 1/64px で切り捨てる） */
function flow(frames: readonly number[], spots: readonly RowSpot[], box: number, gap: number): Placed[][] {
    const rows: Placed[][] = [];
    let used = Infinity;
    spots.forEach((s, i) => {
        const w = s.share * box - s.px;
        const all = w + (s.rest ? s.rest.share * box - s.rest.px : 0);
        if (used + gap + all > box + 1e-6) { rows.push([]); used = -gap; }
        rows[rows.length - 1].push({ w, h: w / frames[i] });
        used += gap + all;
    });
    return rows;
}
const LAYOUTS: [string, RowSpec, readonly number[], number[]][] = ([
    ["探す", SEARCH_ROWS], ["みんなの写真", SPOT_ROWS], ["ホーム", HOME_ROWS], ["ホームの 640 の列", HOME_COLUMN_ROWS], ["今週の小さい枠", WEEKLY_ROWS], ["おすすめ", PICK_ROWS],
] as const).flatMap(([name, l]) => (["sp", "md", "lg"] as const).flatMap((k) => {
    const spec = (l as { md?: RowSpec; lg?: RowSpec; sp: RowSpec })[k];
    return spec ? [[`${name}（${k}）`, spec, l.chunks, k === "sp" ? [288, 358, 592, 640, 719] : [spec.width * 0.8, spec.width]] as [string, RowSpec, readonly number[], number[]]] : [];
}));

describe("写真を切らずに高さをそろえた段に組む", () => {
    it.each(LAYOUTS)("🔴 %s: どの幅でも、段の中の高さがそろい、右の端まで埋まり、計算した段のとおりに折り返す", (_n, spec, chunks, boxes) => {
        for (const frames of [LIVE, WILD, LIVE.slice(0, 7), [1.5, 1.5], [0.67, 0.67, 0.67]]) {
            const spots = placeInRows(frames, spec, chunks);
            const want = flow(frames, spots, spec.width, spec.gap).map((r) => r.length);
            for (const box of boxes) {
                const rows = flow(frames, spots, box, spec.gap);
                expect(rows.map((r) => r.length), `箱 ${box}`).toEqual(want);
                for (const r of rows) {
                    const hs = r.map((x) => x.h);
                    expect(Math.max(...hs) - Math.min(...hs), `箱 ${box} の段の高さ`).toBeLessThan(1);
                    expect(r.length).toBeLessThanOrEqual(spec.max);
                }
            }
            // 右が空くのは、高さの上限で止めた段だけ
            let i = 0;
            for (const r of flow(frames, spots, spec.width, spec.gap)) {
                const total = r.reduce((a, x) => a + x.w, 0) + spec.gap * (r.length - 1);
                i += r.length;
                if (!spots[i - 1].rest) expect(total).toBeGreaterThan(spec.width - 2);
                else expect(r[0].h).toBeCloseTo(spec.maxHeight!, -1);
            }
        }
    });

    it("続きを足しても、前に並んだ写真は動かない（段を枚数ごとに閉じる）", () => {
        const long = [...LIVE, ...LIVE];
        for (const l of [SEARCH_ROWS, HOME_ROWS]) {
            const cut = l.chunks[0];
            expect(placeInRows(long, l.lg!, l.chunks).slice(0, cut)).toEqual(placeInRows(long.slice(0, cut), l.lg!, l.chunks));
        }
    });

    it("字の入る並びは、字の入らない細い札を作らない（極端な形を除く本番の比）", () => {
        for (const [l, k] of [[SPOT_ROWS, "sp"], [SPOT_ROWS, "md"], [SPOT_ROWS, "lg"]] as const) {
            const spec = l[k]!;
            const rows = flow(LIVE, placeInRows(LIVE, spec, l.chunks), spec.width, spec.gap);
            expect(Math.min(...rows.flat().map((x) => x.w)), k).toBeGreaterThan(spec.minWidth! - 12);
        }
    });

    it("スマホの先頭: 奇数枚で横長なら大きく1枚。偶数枚や縦長なら並べる。1枚だけなら幅いっぱい", () => {
        const firstRow = (frames: number[]) => flow(frames, placeInRows(frames, SPOT_ROWS.sp, [60]), 358, 12)[0].length;
        expect(firstRow([1.5, 1.5, 1.5])).toBe(1);
        expect(firstRow([1.5, 1.5, 1.5, 1.5])).toBe(2);
        expect(firstRow([0.67, 1.5, 1.5])).toBe(2);
        expect(placeInRows([1.5], SPOT_ROWS.sp, [60])[0]).toMatchObject({ share: 1, px: 0 });
    });

    it("「探す」のスマホ: 先頭が横長なら偶数枚でも大きく1枚、あとは1段に2枚か3枚（iOS の listRows）", () => {
        const rowsIn = (frames: number[]) => flow(frames, placeInRows(frames, SEARCH_ROWS.sp, [60]), 390, 2).map((r) => r.length);
        expect(rowsIn([1.5, 1.5, 1.5, 1.5, 0.67, 0.67, 0.67, 1.5, 0.67])[0]).toBe(1);
        expect(rowsIn([1.5, 1.5, 1.5, 0.75, 0.75, 0.75])).toEqual([1, 2, 3]);
        expect(rowsIn([0.75, 0.75, 0.75])).toEqual([3]);
    });

    it("🔴 `sizes` は、その画面の幅で描かれる幅と合う", () => {
        /** 画面の幅 → 箱の幅（`next dev` を実ブラウザで開いて読んだ・2026-12-28） */
        const search: [number, "sp" | "md" | "lg", number][] = [[320, "sp", 320], [390, "sp", 390], [640, "sp", 640], [768, "md", 768], [1023, "md", 1023], [1024, "lg", 960], [1183, "lg", 1119], [1184, "lg", 1120], [1536, "lg", 1120]];
        const spot: typeof search = [[320, "sp", 288], [390, "sp", 358], [640, "sp", 592], [768, "md", 720], [1023, "md", 975], [1024, "lg", 520], [1183, "lg", 679], [1184, "lg", 680], [1536, "lg", 680]];
        for (const [layout, table] of [[SEARCH_ROWS, search], [SPOT_ROWS, spot]] as const) {
            const cells = rowsOf(LIVE, layout);
            for (const [vw, k, box] of table) {
                const spots = placeInRows(LIVE, layout[k]!, layout.chunks);
                cells.forEach((c, i) => {
                    const part = c.sizes.split(", ").find((p) => { const m = p.match(/max-width:([\d.]+)rem/); return !m || vw <= Number(m[1]) * 16; })!;
                    const m = part.match(/calc\(([\d.]+)vw - ([\d.]+)px\)$/);
                    const declared = m ? (Number(m[1]) / 100) * vw - Number(m[2]) : Number(part.match(/([\d.]+)px$/)![1]);
                    expect(Math.abs(declared - (spots[i].share * box - spots[i].px)), `${vw}px ${i}枚目 ${part}`).toBeLessThan(2);
                });
            }
        }
    });

    it("2枚の段: ふつうの形はそのまま。狭い方が 26% を切るときだけ、横長の枠を縮める", () => {
        expect(pairFrames(1.5, 0.67)).toEqual([1.5, 0.67]);
        const [a, b] = pairFrames(3, 0.5);
        expect(b).toBe(0.5);
        expect(b / (a + b)).toBeCloseTo(0.26, 5);
    });
});
