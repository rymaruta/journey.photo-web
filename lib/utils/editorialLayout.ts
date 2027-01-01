/**
 * **写真を1枚で見せる枠の比**（幅 ÷ 高さ・2026-12-26 の板「切り抜かず全体」）。写真の比のまま、細長すぎる物だけ
 * `min`〜`max` に収める（枠からはみ出す分は切らずに、枠の中へ全体を収めて出す）。高さを先に取るので、読み込んでも跳ねない。
 * 大きさの分からない古い写真は 4:3 の枠に全体を収める
 */
export function photoFrameAspect(
    photo: { width?: number; height?: number; aspectRatio?: number }, min = 0.8, max = 1.91,
): { frame: number; exact: boolean } {
    const raw = photo.aspectRatio ?? (photo.width && photo.height ? photo.width / photo.height : NaN);
    if (!Number.isFinite(raw) || raw <= 0) return { frame: 4 / 3, exact: false };
    const frame = Math.min(max, Math.max(min, raw));
    return { frame, exact: frame === raw };
}

/**
 * 写真の下に出す撮影地の短い名前（iOS の `HomeTileText.place`）。**最初の区切りまで**
 * （「パリ, フランス」→「パリ」）。無ければ空。
 */
export function shortPlace(location: string | null | undefined): string {
    const trimmed = (location ?? "").trim();
    const head = trimmed.split(/[,、，]/)[0] ?? trimmed;
    return head.trim();
}
