import type { Photo } from "../data/photos";
import { WEEK_MS } from "./weeklyPicks";

/**
 * **ホームの最初の画面に、利用者の写真を大きく出す**（2026-12-16 ひゃんさん「できればドカンとユーザの写真とか使いたいね」）。
 *
 * 選ぶ順:
 *   1. **今週、運営が選んだ写真**（`featured` で、この7日に印を付けたもの。「今週の5枚」と同じ見分け方）。いちばん新しく選んだ1枚
 *   2. **いまの季節に撮った公開の写真**（撮った日 `date`、無ければ EXIF の撮影日時の月で見る）。いいねの多い順、同じなら新しく載った順
 *   3. どちらも無ければ `null`（最初の画面は観光スポットの写真に戻る）
 *
 * 季節の合わない写真は使わない（12月の画面に海水浴の写真を出さない）。季節に合う写真が足りない月は、
 * 観光スポットの写真のままにする。
 *
 * 使える写真の決まり:
 *   - 公開の写真だけ（`published === false` は出さない）
 *   - 注意の印（`sensitive`）の付いた写真は出さない（ぼかしの下にある写真を、いちばん大きく出さない）
 *   - 詳細用の小さめの版（`srcAvif`・長い辺 1600 まで）がある写真だけ。無い写真は元の大きなファイルを落とすことになる
 *   - 大きさが分かっていて、長い辺が 1200 に満たない写真は出さない（全面に広げるとぼける）
 */
export type HomeHeroPhoto = {
    photo: Photo;
    /** `hand` 今週運営が選んだ写真／`season` いまの季節の写真 */
    reason: "hand" | "season";
};

export type HeroSeason = "spring" | "summer" | "autumn" | "winter";

/** 月（1〜12）の季節。台帳の `seasonOfMonth` と同じ区切り（台帳は画面に持ち込めないので、ここに同じ式を置く） */
export function seasonOfMonthNumber(month: number): HeroSeason {
    if (month >= 3 && month <= 5) return "spring";
    if (month >= 6 && month <= 8) return "summer";
    if (month >= 9 && month <= 11) return "autumn";
    return "winter";
}

/** 撮った月（1〜12）。`date`、無ければ EXIF の撮影日時（「2024:10:11 10:00:00」の形）。読めなければ 0 */
export function takenMonth(p: Photo): number {
    const raw = String(p.date || p.exif?.dateTimeOriginal || "").trim();
    const m = /^(\d{4})[-:/](\d{2})/.exec(raw);
    const month = m ? Number(m[2]) : 0;
    return month >= 1 && month <= 12 ? month : 0;
}

/** これより小さい写真は大きく出さない（長い辺） */
export const HERO_MIN_LONG_EDGE = 1200;

function timeOf(s: string | undefined): number {
    const t = s ? Date.parse(s) : NaN;
    return Number.isFinite(t) ? t : 0;
}

export function heroUsable(p: Photo): boolean {
    if (!p || p.published === false || p.sensitive === true) return false;
    if (!p.src || !p.srcAvif) return false;
    const w = p.width ?? 0, h = p.height ?? 0;
    if (w > 0 && h > 0 && Math.max(w, h) < HERO_MIN_LONG_EDGE) return false;
    return true;
}

export function homeHeroPhoto(photos: readonly Photo[] | null | undefined, now: number, season: HeroSeason): HomeHeroPhoto | null {
    const usable = (photos ?? []).filter(heroUsable);

    const hand = usable
        .filter((p) => p.featured === true)
        .filter((p) => { const t = timeOf(p.updatedAt); return t > 0 && t <= now && now - t < WEEK_MS; })
        .sort((a, b) => timeOf(b.updatedAt) - timeOf(a.updatedAt) || a.id.localeCompare(b.id));
    if (hand[0]) return { photo: hand[0], reason: "hand" };

    const seasonal = usable
        .filter((p) => { const m = takenMonth(p); return m > 0 && seasonOfMonthNumber(m) === season; })
        .sort((a, b) => (b.likes ?? 0) - (a.likes ?? 0) || timeOf(b.createdAt) - timeOf(a.createdAt) || a.id.localeCompare(b.id));
    if (seasonal[0]) return { photo: seasonal[0], reason: "season" };

    return null;
}

/** 写真を撮った人の名前（写真の上に「写真: 名前」で出す）。名前が無い人は「旅人」 */
export function heroAuthorName(p: Photo, en: boolean): string {
    return (p.displayName || p.uploaderDisplayName || "").trim() || (en ? "Traveler" : "旅人");
}
