import type { TripItem, TripPlan } from "../../lib/hooks/useTripPlans";
import type { SpotRef } from "../../lib/data/spotLink";
import { ROUTES } from "../../lib/routes";
import { collectionPath } from "../../lib/utils/collections";
import { spotRowThumbPath } from "../../lib/utils/spotThumbPath";

export type SpotRefs = Record<string, SpotRef>;

/** `spot:sp_xxx` / `location:パリ` を種別と ID に割る */
export function splitChoice(value: string): ["spot" | "location" | null, string] {
    const i = value.indexOf(":");
    if (i < 0) return [null, ""];
    const kind = value.slice(0, i);
    const id = value.slice(i + 1);
    if (!id) return [null, ""];
    return kind === "spot" || kind === "location" ? [kind, id] : [null, ""];
}

/**
 * 項目に出す名前。**引けないときは ID をそのまま出す**
 * ——「不明な場所」のような、こちらで作った言葉を置かない
 * （`/saved-spots` と同じ判断）。
 */
export function itemLabel(item: TripItem, spots: SpotRefs): string {
    if (item.kind === "spot") return spots[item.spotId]?.name || item.spotId;
    try {
        return decodeURIComponent(item.slug);
    } catch {
        return item.slug;
    }
}

/**
 * 項目の頁。**頁があると分かるものだけ**リンクにする（`/saved-spots` と同じ判断）——台帳から下りた
 * 観光スポットと、写真が1枚も無くなった撮影地は、押した先に頁が無い
 */
export function itemHref(item: TripItem, spots: SpotRefs, locations: ReadonlyMap<string, unknown>): string | null {
    if (item.kind === "spot") {
        const slug = spots[item.spotId]?.slug;
        return slug ? `${ROUTES.SPOTS}/${encodeURIComponent(slug)}` : null;
    }
    const slug = itemLabel(item, spots);   // 保存した鍵は `%E3…` の形のことがある
    return locations.has(slug) ? collectionPath("location", slug) : null;
}

/** 観光スポットの小さい写真（同梱）。無い所と撮影地は undefined で、画面は印を出す */
export function itemThumb(item: TripItem | undefined, spots: SpotRefs): string | undefined {
    if (item?.kind !== "spot") return undefined;
    const spot = spots[item.spotId];
    return spot && !spot.noThumb ? spotRowThumbPath(spot.slug) : undefined;
}

/** プランの最初の場所（日をまたいで、いちばん先に置いた物） */
export function firstItem(plan: Pick<TripPlan, "days">): TripItem | undefined {
    return plan.days.find((d) => d.items.length > 0)?.items[0];
}
