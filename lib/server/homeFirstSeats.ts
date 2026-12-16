// lib/server/homeFirstSeats.ts
//
// **ホームの「最初の1枚の席」**（2026-12-16・デザインの板 頁27 の 27c）。
//
// いまの季節に向く観光スポットのうち、**利用者の公開写真がまだ1枚も結ばれていない**所を並べ、
// 「最初の1枚を載せる」から投稿の画面（その観光スポットを選んだ形）へつなぐ。
// 数え方は観光スポットの頁と同じ（`spotIdsWithPhotos`: 本人が選んだ観光スポットと、自動の結び）。
// 誰かが載せると、公開で API が頼む再ビルドでこの並びから外れる。
//
// ホームの上の方とかぶらないように、最初の画面の写真（`homeHero`）と、季節の観光スポットの行
// （`homeSeasonalSpots` の先頭 6 件）に出る所は外す。台帳はクライアントへ渡さない（渡すのは名前、県、写真、出典だけ）
import type { Photo } from "@/lib/data/photos";
import { SPOTS, type Spot } from "@/lib/data/spots";
import { homeSeasonalSpots, SEASON_JA, SEASON_EN } from "@/lib/data/spotTopics";
import type { HomeFirstSeats } from "@/lib/data/homeHero";
import { spotIdsWithPhotos } from "./spotPagePhotos";

export const HOME_FIRST_SEATS_MAX = 8;
/** 季節の観光スポットの行に出る件数（`app/page.tsx` の `homeSeasonalSpots(now)` の既定と同じ） */
const SEASONAL_ROW = 6;


export function homeFirstSeats(
    now: Date,
    photos: readonly Photo[],
    { spots = SPOTS, skip = [], limit = HOME_FIRST_SEATS_MAX }: { spots?: readonly Spot[]; skip?: readonly string[]; limit?: number } = {},
): HomeFirstSeats | null {
    const all = homeSeasonalSpots(now, spots, Number.MAX_SAFE_INTEGER);
    if (!all) return null;
    const bySlug = new Map(spots.map((s) => [s.slug, s]));
    const withPhotos = spotIdsWithPhotos(photos);
    const skipped = new Set([...skip, ...all.spots.slice(0, SEASONAL_ROW).map((s) => s.slug)]);
    const seats = all.spots.filter((c) => {
        if (skipped.has(c.slug)) return false;
        const spot = bySlug.get(c.slug);
        return !!spot && !withPhotos.has(spot.spotId);
    }).slice(0, limit);
    if (seats.length === 0) return null;
    return { season: all.season, seasonJa: SEASON_JA[all.season], seasonEn: SEASON_EN[all.season], spots: seats };
}
