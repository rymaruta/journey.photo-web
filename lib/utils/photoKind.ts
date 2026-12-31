import type { Photo } from "../data/photos";
import { readAudience } from "./audience";
import { ROUTES } from "../routes";
import { sortForCollection } from "./photoOrder";

/**
 * **旅と日常**（2026-12-31 owner）。日常の写真は `kind: "daily"` を持つ。無ければ旅。
 * サーバーは頼まれない限り日常を返さず、静的なサイト（`photos.json`）にも入れない（`api-user/src/dailyKind.ts`）。
 */
export type PhotoKind = "trip" | "daily";

export const isDaily = (p: { kind?: unknown } | null | undefined): boolean => p?.kind === "daily";

/** 日常が持たない欄（`api-user/src/dailyKind.ts` の `TRIP_ONLY_FIELDS` と対） */
const TRIP_ONLY = ["title", "location", "coords", "geoApprox", "category", "tags", "spotId", "spotAuto", "inspiredBy"] as const;

/** 日常に移した写真を、読み直さずに日常の姿で見せる */
export function asDaily(p: Photo): Photo {
    const out: Photo = { ...p, kind: "daily" };
    for (const f of TRIP_ONLY) delete out[f];
    return out;
}

/** 写真の頁。日常には静的な頁が無いので、実行時に読む `/daily` へ */
export const photoHref = (p: { id: string; kind?: unknown }): string =>
    isDaily(p) ? ROUTES.DAILY(p.id) : ROUTES.PHOTO(p.id);

/** 「人気」に並べる枚数 */
export const POPULAR_MAX = 12;
const POPULAR_MIN_PUBLIC = 13;
const POPULAR_MIN_LIKED = 3;

/**
 * マイページと人のページの「人気」。誰でも見られる旅の写真を、いいねの多い順に12枚まで（同じ数なら新しい順）。
 * 公開の旅が13枚以上、いいねの付いた写真が3枚以上のときだけ。足りなければ空（札を出さない）。
 */
export function popularForProfile(photos: readonly Photo[]): Photo[] {
    const open = photos.filter((p) => !isDaily(p) && p.published !== false
        && readAudience((p as { audience?: unknown }).audience) === "everyone");
    const liked = open.filter((p) => (p.likes ?? 0) > 0);
    if (open.length < POPULAR_MIN_PUBLIC || liked.length < POPULAR_MIN_LIKED) return [];
    return sortForCollection(liked, "popular").slice(0, POPULAR_MAX);
}
