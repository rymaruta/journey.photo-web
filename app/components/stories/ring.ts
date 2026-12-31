/**
 * ストーリーの輪の色。`StoriesBar`（トップ・24時間で消える束）と
 * `HighlightsRow`（マイページ・ハイライト）が同じ輪を描く——2か所に
 * 書くと、片方だけ色を直したときに静かにずれる。
 */

/**
 * 未読リング＝**真鍮の金属の光**（2026-10-15・iOS v2 の `WebTheme.accentMetal`・板の `.ring`）。
 * 暗い端 → 明るい端 → 真鍮 → 暗い端 を円周に回す（`conic-gradient(from 210deg, …)`）。
 * v1 は真鍮の単色（`--color-accent`）、その前は Instagram のブランドグラデーションだった。
 * 光の両端は輪・メダル・Pro の印だけに使う色で、字には使わない。
 * 値は `globals.css` の `@theme` だけが持つ（ここに写さない）
 */
export const RING_UNSEEN =
    "conic-gradient(from 210deg, var(--color-accent-lo), var(--color-accent-hi), var(--color-accent), var(--color-accent-lo))";
/** 既読リング（`--color-outline`）。ハイライトは既読・未読を持たないのでこちら */
export const RING_SEEN = "var(--color-outline)";
/** ホームの列の、見終えた輪（iOS の `StoryRing` と同じ白 22%）。名前の色でも見分けられる */
export const RING_SEEN_ROW = "rgb(255 255 255 / 0.22)";

/**
 * 輪を本数ぶんに切る覆い（上から時計回り、切れ目 4px、外径 64・線 2 の中心の円周で数える）。
 * 1本なら切れ目なし＝覆いも要らない
 */
export function ringMask(count: number): string | undefined {
    if (count <= 1) return undefined;
    const step = 360 / count;
    const half = (4 / (2 * Math.PI * 31)) * 360 / 2;
    const deg = (n: number) => `${n.toFixed(2)}deg`;
    return `repeating-conic-gradient(transparent 0deg ${deg(half)}, #000 ${deg(half)} ${deg(step - half)}, transparent ${deg(step - half)} ${deg(step)})`;
}
