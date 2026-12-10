// lib/server/spotListIndexable.ts
//
// **観光スポットの一覧の頁（テーマ、季節、市区町村、国、県、紅葉・桜・雪景色、`/spots`）を検索に載せるかの判定。**
//
// 2026-12-06 判断（観光スポットの頁の質の基準 `spotPageIndexable` の続き・2026-12-05）: 一覧の頁も、
// **質の基準に届く観光スポットが `MIN_INDEXABLE_LIST_SPOTS`（3）件以上並ぶときだけ**検索に載せ、サイトマップに入れる。
// 届かない頁は `noindex, follow` でサイトマップの外。頁は今までどおり建てて 200 を返し、リンクも辿らせる。
// 並ぶ観光スポットの多くが noindex の一覧は、noindex の頁への入口の寄せ集めで、一覧そのものも薄い頁と見られるため。
//
// 🔴 頁の `robots`（`topicPageMetadata`・県の頁・`/spots`）とサイトマップ（`lib/server/sitemap.ts` の areas と hubs）は、
// どれもこの `spotListIndexable` を通す。片方だけ直すと「noindex なのにサイトマップに在る」形に割れる
// （見張りは `app/__tests__/spotListQuality.test.ts`）。
// 利用者の写真が載る、作例や文が増えるなどで観光スポットが基準に届けば、次のビルドで自動で戻る（手で戻す印は持たない）。
//
// 今までの件数の線（国は2件以上、県は公開2件以上、`/spots` は公開3件以上）は、この判定に含まれる
// （質の基準に届く公開の観光スポットが3件以上なら、どれも満たす）。

import type { Photo } from "@/lib/data/photos";
import type { Spot } from "@/lib/data/spots";
import { visibleSpotsInArea } from "@/lib/data/spotLink";
import { OVERSEAS_SLUG } from "@/lib/data/prefectures";
import { overseasView, topicMetadata, type TopicView } from "@/lib/data/spotTopics";
import { isPublished } from "@/lib/utils/spotGuide";
import { pageRobots } from "@/lib/utils/seo";
import { loadAllPhotos } from "./photos";
import { spotPageIndexable } from "./spotPagePhotos";

/** 一覧の頁を検索に載せる、質の基準に届く観光スポットの最小の件数 */
export const MIN_INDEXABLE_LIST_SPOTS = 3;

/**
 * 写真の読み込みごとに、観光スポットごとの答えを覚える。一覧の頁は約1,000枚あり、同じ観光スポットが
 * 何枚もの一覧に並ぶので、毎回 `spotPageIndexable`（写真の結びを全件見る）をやり直さない
 */
const memo = new WeakMap<readonly Photo[], WeakMap<Spot, boolean>>();
/** 観光スポットの頁を検索に載せるか（公開済みで、質の基準 `spotPageIndexable` に届く）。写真の読み込みごとに覚える */
export function indexableSpot(spot: Spot, photos: readonly Photo[]): boolean {
    let bySpot = memo.get(photos);
    if (!bySpot) memo.set(photos, (bySpot = new WeakMap()));
    let v = bySpot.get(spot);
    if (v === undefined) {
        // スポットの頁の robots（`app/spots/[slug]/page.tsx`）と同じ条件: 公開済みで、質の基準に届く
        v = isPublished(spot) && spotPageIndexable(spot, photos);
        bySpot.set(spot, v);
    }
    return v;
}

/** 一覧に並ぶ観光スポットのうち、検索に載る（質の基準に届く公開の）観光スポットの件数 */
export function indexableSpotCount(members: readonly Spot[], photos: readonly Photo[]): number {
    let n = 0;
    for (const s of members) if (indexableSpot(s, photos)) n++;
    return n;
}

/**
 * 🔴 **一覧の頁を検索に載せるか**（`index` とサイトマップ）。頁とサイトマップの両方がこの1つを通す。
 * `members` はその頁に並ぶ観光スポット（切り口の頁は `TopicView.members`、県の頁は `areaListMembers`）
 */
export function spotListIndexable(members: readonly Spot[], photos: readonly Photo[]): boolean {
    return indexableSpotCount(members, photos) >= MIN_INDEXABLE_LIST_SPOTS;
}

/**
 * 県の頁（`/spots/area/<県>`）に並ぶ観光スポット。海外（`/spots/area/overseas`）は国の一覧の頁なので、
 * その頁の中身（`overseasView`）と同じ行を返す（頁の robots とサイトマップで同じ集合を数える）
 */
export function areaListMembers(slug: string, inArea: (slug: string) => readonly Spot[] = visibleSpotsInArea): readonly Spot[] {
    return slug === OVERSEAS_SLUG ? overseasView().members : inArea(slug);
}

/** 切り口の頁（テーマ、季節、市区町村、国、紅葉・桜・雪景色、海外の一覧）の metadata。robots は `spotListIndexable` で決める */
export async function topicPageMetadata(view: TopicView | null) {
    if (!view) return topicMetadata(null);
    const photos = await loadAllPhotos();
    return topicMetadata(view, view.indexable && spotListIndexable(view.members, photos));
}

/** 県の頁と `/spots` の robots（`spotListIndexable`） */
export async function spotListRobots(members: readonly Spot[]) {
    return pageRobots(spotListIndexable(members, await loadAllPhotos()));
}
