import type { CSSProperties } from "react";

/**
 * **写真を切らずに、高さをそろえた段に組む**（2026-12-28 owner・iOS の `EditorialLayout.listRows` と同じ考え）。
 *
 * 1段の高さはどの写真も同じで、幅を写真の形で分ける。順番は変えない。何枚で段を切るかは写真の比だけで決まるので、
 * 読み込んでも動かない。画面の幅ごと（スマホ・768px から・1024px から）に段の切り方を先に計算し、幅を CSS の変数で
 * 渡す（JS が動く前の HTML から同じ形・写真1枚は1つの要素のまま）。
 *
 * 比は `columnFrame`（`photoColumns.ts`）。大きさの分からない写真は 4:3 の枠に全体を収める。
 */
export type RowSpec = {
    /** 段の切り方を決めるときの箱の幅（その画面の代表の幅） */
    width: number;
    gap: number;
    /** 目ざす段の高さ */
    height: number;
    /** 1段の枚数の上限 */
    max: number;
    /** 並べる写真の幅の下限（写真の下に字を出す並び） */
    minWidth?: number;
    /** 段の高さの上限。1枚だけの頁や縦長で、箱いっぱいに広げない（右は空く） */
    maxHeight?: number;
    /**
     * 先頭が横長（か正方形）なら、1枚で大きく出す。偶数枚なら並べて終われるので出さない（最後にも1枚だけ大きく残る）。
     * `"always"` は偶数枚でも出す（1段3枚まで並べる「探す」。残りがどの枚数でも組める）
     */
    lead?: boolean | "always";
};

export type RowSpot = {
    /** 箱の幅の何倍か */
    share: number;
    /** すき間のぶん引く px */
    px: number;
    /** 段の右に残す空き（段の最後の1枚だけ・次の写真が上がってこないように） */
    rest?: { share: number; px: number };
};

const down = (n: number) => Math.floor(n * 10000) / 10000;

/** 段の切り方。目ざす高さからの離れ方（比の対数の2乗）の和がいちばん小さい組を選ぶ */
function breakRows(frames: readonly number[], spec: RowSpec): number[] {
    const best = [0];
    const size = [0];
    for (let end = 1; end <= frames.length; end++) {
        best[end] = Infinity;
        let sum = 0;
        let narrowest = Infinity;
        for (let n = 1; n <= Math.min(spec.max, end); n++) {
            const f = frames[end - n];
            sum += f;
            narrowest = Math.min(narrowest, f);
            const h = (spec.width - spec.gap * (n - 1)) / sum;
            const tooNarrow = n > 1 && !!spec.minWidth && narrowest * h < spec.minWidth;
            const cost = best[end - n] + Math.log(h / spec.height) ** 2 + (tooNarrow ? 4 : 0);
            if (cost < best[end]) { best[end] = cost; size[end] = n; }
        }
    }
    const rows: number[] = [];
    for (let end = frames.length; end > 0; end -= size[end]) rows.unshift(size[end]);
    return rows;
}

function placeRow(frames: readonly number[], spec: RowSpec, maxHeight = spec.maxHeight ?? Infinity): RowSpot[] {
    const sum = frames.reduce((a, b) => a + b, 0);
    const gaps = spec.gap * (frames.length - 1);
    const fit = Math.min(1, (maxHeight * sum) / (spec.width - gaps));
    return frames.map((f, i) => {
        // 切り捨てる（四捨五入だと合わせて箱を越え、最後の1枚が次の段へ落ちることがある）
        const share = down((f / sum) * fit);
        return { share, px: Math.ceil(share * gaps * 100) / 100, ...(i === frames.length - 1 && fit < 1 ? { rest: { share: down(1 - fit), px: Math.ceil((1 - fit) * gaps * 100) / 100 } } : {}) };
    });
}

/**
 * `chunks` 枚ごとに段を閉じる（最後の数字を繰り返す）。続きを足しても、前に並んだ写真は動かない
 */
export function placeInRows(frames: readonly number[], spec: RowSpec, chunks: readonly number[]): RowSpot[] {
    const out: RowSpot[] = [];
    let at = 0;
    for (let c = 0; at < frames.length; c++) {
        let part = frames.slice(at, at + chunks[Math.min(c, chunks.length - 1)]);
        at += part.length;
        if (c === 0 && spec.lead && part.length > 2 && (spec.lead === "always" || part.length % 2 === 1) && part[0] >= 1) {
            out.push(...placeRow([part[0]], spec, Infinity));
            part = part.slice(1);
        }
        let from = 0;
        for (const n of breakRows(part, spec)) { out.push(...placeRow(part.slice(from, from + n), spec)); from += n; }
    }
    return out;
}

/** 箱の幅（`upTo` は `max-width`。最後の1つは持たない）。`vw` 倍の画面の幅から `minus` px を引く。`vw` 0 は決まった幅（`px`） */
export type RowBox = { upTo?: string; at: "sp" | "md" | "lg"; vw?: number; minus?: number; px?: number };

export type RowsLayout = { sp: RowSpec; md?: RowSpec; lg?: RowSpec; chunks: readonly number[]; boxes: readonly RowBox[] };

const num = (n: number, digits: number) => Number(n.toFixed(digits));

/** 1枚の `sizes`（描かれる幅の申告） */
export function rowSizes(spots: Partial<Record<"sp" | "md" | "lg", RowSpot>>, boxes: readonly RowBox[]): string {
    return boxes.map((b) => {
        const { share, px } = (spots[b.at] ?? spots.sp)!;
        const w = b.px !== undefined
            ? `${num(share * b.px - px, 0)}px`
            : `calc(${num(share * (b.vw ?? 1) * 100, 1)}vw - ${num(share * (b.minus ?? 0) + px, 0)}px)`;
        return b.upTo ? `(max-width:${b.upTo}) ${w}` : w;
    }).join(", ");
}

/** 幅の CSS。`px` が 0 なら割合だけ */
const cssWidth = ({ share, px }: { share: number; px: number }) => {
    const pct = `${num(share * 100, 2)}%`;
    return px ? `calc(${pct} - ${px}px)` : pct;
};

/** 段の並びの箱（すき間は `RowSpec.gap` と同じ値を呼ぶ側が付ける） */
export const ROW_LIST = "flex flex-wrap items-start";
/** 段の1枚。幅の変数は `rowsOf` が渡す */
export const ROW_ITEM = "min-w-0 flex-none w-(--s) md:w-[var(--m,var(--s))] lg:w-[var(--l,var(--m,var(--s)))]"
    + " mr-[var(--sr,0px)] md:mr-[var(--mr,var(--sr,0px))] lg:mr-[var(--lr,var(--mr,var(--sr,0px)))]";

/** 並び全体を1度に組む。返すのは写真1枚ごとの CSS の変数と `sizes` */
export function rowsOf(frames: readonly number[], layout: RowsLayout): { style: CSSProperties; sizes: string }[] {
    const place = (spec?: RowSpec) => spec && placeInRows(frames, spec, layout.chunks);
    const sp = place(layout.sp)!, md = place(layout.md), lg = place(layout.lg);
    return frames.map((_, i) => {
        const spots = { sp: sp[i], md: md?.[i], lg: lg?.[i] };
        const blank = !!(spots.sp.rest || spots.md?.rest || spots.lg?.rest);
        const vars: Record<string, string> = {};
        for (const [key, s] of [["s", spots.sp], ["m", spots.md], ["l", spots.lg]] as const) {
            if (!s) continue;
            vars[`--${key}`] = cssWidth(s);
            // どこかの幅で空きがあるときだけ、全部の幅の空きを言う（ほかの幅の値を引き継がせない）
            if (blank) vars[`--${key}r`] = s.rest ? cssWidth(s.rest) : "0px";
        }
        return { style: vars as CSSProperties, sizes: rowSizes(spots, layout.boxes) };
    });
}

/** 並べる2枚で、狭い方の幅の割合の下限。それより差があるときだけ、横長の方の枠を縮めて全体を中へ収める */
const PAIR_MIN_SHARE = 0.26;

/** ホームの2枚の段の枠の比 */
export function pairFrames(a: number, b: number): [number, number] {
    const widest = Math.min(a, b) * (1 - PAIR_MIN_SHARE) / PAIR_MIN_SHARE;
    return [Math.min(a, widest), Math.min(b, widest)];
}
