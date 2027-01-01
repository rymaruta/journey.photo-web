import { describe, it, expect } from "vitest";
import { placeInRows, rowsOf, type RowSpec, type RowSpot } from "../photoRows";
import { COLLECTION_ROWS, HOME_ROWS, PICK_ROWS, PROFILE_ROWS, SAVED_ROWS, SEARCH_ROWS } from "../../../app/components/gridSizes";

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
    ["一覧", SEARCH_ROWS], ["ホーム", HOME_ROWS], ["今週の5枚", PICK_ROWS],
] as const).flatMap(([name, l]) => (["sp", "md", "lg"] as const).flatMap((k) => {
    const spec = (l as { md?: RowSpec; lg?: RowSpec; sp: RowSpec })[k];
    return spec ? [[`${name}（${k}）`, spec, l.chunks, k === "sp" ? [320, 390, 576, 640, 719] : [spec.width * 0.8, spec.width]] as [string, RowSpec, readonly number[], number[]]] : [];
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

    it("続きを足しても、前に並んだ写真は動かない（段を 60 枚ごとに閉じる）", () => {
        const long = [...LIVE, ...LIVE];
        for (const k of ["sp", "md", "lg"] as const) {
            expect(placeInRows(long, SEARCH_ROWS[k]!, SEARCH_ROWS.chunks).slice(0, 60)).toEqual(placeInRows(long.slice(0, 60), SEARCH_ROWS[k]!, SEARCH_ROWS.chunks));
        }
    });

    it("スマホは1段に2枚か3枚（横長が余ったときだけ1枚）。今週の5枚だけは、先頭が横長なら1枚で大きく出す", () => {
        const rowsIn = (frames: number[], l = HOME_ROWS) => flow(frames, placeInRows(frames, l.sp, l.chunks), 390, 4).map((r) => r.length);
        expect(rowsIn([0.75, 0.75, 0.75])).toEqual([3]);
        expect(rowsIn([1.5, 1.5, 1.5, 1.5])).toEqual([2, 2]);
        expect(rowsIn(LIVE).filter((n) => n === 1).length).toBeLessThanOrEqual(2);
        expect(Math.max(...rowsIn(LIVE))).toBe(3);
        expect(rowsIn([1.5, 1.5, 1.5, 0.75, 0.75], PICK_ROWS)[0]).toBe(1);
        expect(rowsIn([0.75, 1.5, 1.5, 0.75, 0.75], PICK_ROWS)[0]).toBeGreaterThan(1);
    });

    it("縦長が1枚だけでも、画面より高くならない（右を空ける）", () => {
        const [one] = placeInRows([0.75], HOME_ROWS.sp, HOME_ROWS.chunks);
        expect((one.share * 390 - one.px) / 0.75).toBeLessThanOrEqual(312);
        expect(one.rest).toBeDefined();
    });

    it("🔴 `sizes` は、その画面の幅で描かれる幅と合う", () => {
        /** 画面の幅 → 箱の幅（`next dev` を Chromium で開いて読んだ・2026-12-31） */
        type Table = [number, "sp" | "md" | "lg", number][];
        const home: Table = [[320, "sp", 320], [390, "sp", 390], [607, "sp", 607], [639, "sp", 608], [768, "sp", 576], [1280, "sp", 640]];
        const padded: Table = [[320, "sp", 320], [390, "sp", 390], [640, "sp", 592], [768, "md", 704]];
        const search: Table = [...padded, [1024, "lg", 960], [1280, "lg", 1088]];
        const saved: Table = [...padded, [1024, "lg", 960], [1280, "lg", 960]];
        const profile: Table = [...padded, [1024, "lg", 960], [1199, "lg", 1135], [1280, "lg", 1136]];
        const collection: Table = [[320, "sp", 320], [390, "sp", 390], [640, "sp", 608], [768, "md", 736], [1024, "lg", 992], [1280, "lg", 1120]];
        for (const [layout, table] of [[HOME_ROWS, home], [SEARCH_ROWS, search], [SAVED_ROWS, saved], [PROFILE_ROWS, profile], [COLLECTION_ROWS, collection]] as const) {
            const cells = rowsOf(LIVE, layout);
            for (const [vw, k, box] of table) {
                const spots = placeInRows(LIVE, layout[k]!, layout.chunks);
                cells.forEach((c, i) => {
                    const part = c.sizes.split(", ").find((p) => { const m = p.match(/max-width:([\d.]+)(rem|px)/); return !m || vw <= Number(m[1]) * (m[2] === "rem" ? 16 : 1); })!;
                    const m = part.match(/calc\(([\d.]+)vw - ([\d.]+)px\)$/);
                    const declared = m ? (Number(m[1]) / 100) * vw - Number(m[2]) : Number(part.match(/([\d.]+)px$/)![1]);
                    expect(Math.abs(declared - (spots[i].share * box - spots[i].px)), `${vw}px ${i}枚目 ${part}`).toBeLessThan(2);
                });
            }
        }
    });
});
