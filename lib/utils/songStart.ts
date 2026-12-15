/**
 * 曲の「好きな部分」＝30秒の試聴の中で鳴らし始める位置（秒）。未指定・範囲外は 0（頭から）、29 まで。
 * サーバーの `safeSongStartSec`（`api-user/src/mediaHosts.ts`）と同じ丸め。
 * ストーリーの曲とマイページの曲で同じ値（2026-12-15 からマイページの曲も持つ）
 */
export function songStartSec(startSec: unknown): number {
    const n = typeof startSec === "number" ? startSec : Number(startSec);
    if (!Number.isFinite(n) || n <= 0) return 0;
    return Math.min(29, Math.round(n));
}
