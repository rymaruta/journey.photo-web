// lib/server/spotPagePhotos.ts
//
// **観光スポットの頁（`/spots/<slug>`）に写真が1枚でもあるか。**
//
// 2026-11-29 判断（札 journey.photo-ios#701 の案1・owner 承認）: 写真が0枚の頁は、写真が入るまで
// 検索に載せない（`noindex, follow`）で、サイトマップからも外す。Google の 11 月のコアアップデートのあと、
// 順位が約11位 → 20位に落ちた。写真の無い公開スポットの頁（約870頁）が薄い頁として
// サイト全体の評価を下げている見込みのため。頁そのものは今までどおり建てて 200 を返し、リンクも辿らせる。
//
// 数えるのは**画面に出す写真と同じもの**（`SpotGuidePage`）:
//   - 代表写真（`spotCoverImage`）
//   - 作例（`spotSamples`・代表写真と同じ1枚は除く）
//   - このスポットに結ばれた利用者の公開写真（`photosLinkedTo`。本人が選んだ `spotId` と自動の結び）
// どれかが入れば、次のビルド（写真の公開で API が頼む再ビルドか、台帳・作例を変えた push）で自動で index に戻る。
// 手で戻す印は持たない。題・説明・h1 は変えない（案2「4週間変えない」）。
//
// 頁の `robots`（`app/spots/[slug]/page.tsx`）とサイトマップ（`lib/server/sitemap.ts`）は、どちらもこの関数を通す。
// 片方だけ直すと「noindex なのにサイトマップに在る」形に割れる。

import type { Photo } from "@/lib/data/photos";
import type { Spot } from "@/lib/data/spots";
import { spotCoverImage } from "@/lib/data/spotImages";
import { spotSamples } from "@/lib/data/spotSamples";
import { photosLinkedTo } from "@/lib/utils/spotAutoLink";
import { autoLinksFor } from "./spotAutoLinks";

export function spotPageHasPhotos(spot: Spot, photos: readonly Photo[]): boolean {
    if (spotPageHasEditorialPhotos(spot)) return true;
    return photosLinkedTo(photos, spot.spotId, autoLinksFor(photos)).photos.length > 0;
}

/**
 * 頁に**代表写真か作例**があるか（利用者の写真を除いた `spotPageHasPhotos`）。
 *
 * 2026-11-29 判断（集客の計画の案3・journey.photo-ios の「最初の1枚」の誘い）: アプリは利用者の写真を自分で数える
 * （公開の一覧と `spot-photo-links.json`）が、代表写真と作例は数えられない。索引の行の `pagePhotos` でこの答えを渡す
 * （`spotFeedShards.ts`）。アプリは `pagePhotos` のある観光スポットを「写真あり」とし、写真の無い頁にだけ誘う
 */
export function spotPageHasEditorialPhotos(spot: Spot): boolean {
    const cover = spotCoverImage(spot);
    if (cover?.src) return true;
    return spotSamples(spot, { exclude: [cover?.sourceUrl] }).length > 0;
}
