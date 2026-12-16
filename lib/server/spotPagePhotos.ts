// lib/server/spotPagePhotos.ts
//
// **観光スポットの頁（`/spots/<slug>`）の写真の数と、検索に載せるかの判定（質の基準）。**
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
// 手で戻す印は持たない。
//
// 2026-12-05 判断（Search Console の 2026-12-06 の書き出し・「検出 - インデックス未登録」2,774 件）: 基準を
// 「写真が1枚でもある」から**「質の基準」（`spotPageIndexable`）**へ上げた。写真が Wikimedia Commons の1〜2枚
// （ほかのサイトにも同じ写真がある）で、固有の文が短い頁は、共通の部品が本文の大半になり薄い頁と見られる。
// 基準と数は `spotPageIndexable` の注記。
//
// 頁の `robots`（`app/spots/[slug]/page.tsx`）とサイトマップ（`lib/server/sitemap.ts`）は、どちらも
// `spotPageIndexable` を通す。片方だけ直すと「noindex なのにサイトマップに在る」形に割れる。

import type { Photo } from "@/lib/data/photos";
import type { Spot } from "@/lib/data/spots";
import { spotCoverImage } from "@/lib/data/spotImages";
import { spotSamples } from "@/lib/data/spotSamples";
import { effectiveSpotId } from "@/lib/utils/spotAutoLink";
import { autoLinksFor } from "./spotAutoLinks";

/** 質の基準の数（`spotPageIndexable`）。試験と注記が同じ値を読む */
export const SPOT_INDEX_RULE = {
    /** 文が中くらいでも、写真がこの枚数以上あれば載せる */
    minPhotos: 3,
    /** そのときの固有の文の字数 */
    minText: 250,
    /** 写真が1〜2枚でも、固有の文がこの字数以上あれば載せる */
    longText: 500,
} as const;

/**
 * 頁の**固有の文**の字数（この観光スポットのためだけに書いた文）。
 *
 * 数えるのは画面に出る文だけ: 詳しい概要（無ければ概要）、見どころ、季節ごとの景色、時間帯ごとの撮り方、構図のヒント。
 * 概要（`summary`）は詳しい概要の頭とほぼ同じ文なので、詳しい概要があれば数えない（二重に数えない）。
 * 出典の要る注意（`safetyNotes`）は出典が無いと画面に出ないので数えない。
 * 光の時刻、星空の暦、一覧へのリンクなどの共通の部品は、座標から作る同じ形の文なので数えない
 */
export function spotPageOwnTextLength(spot: Spot): number {
    const texts = [
        spot.description?.trim() || spot.summary?.trim(),
        ...(spot.highlights ?? []),
        ...(spot.seasonalGuide ?? []).map((g) => g.text),
        ...(spot.timeOfDayGuide ?? []).map((g) => g.text),
        ...(spot.compositionTips ?? []),
    ];
    return texts.reduce((n, t) => n + [...(t?.trim() ?? "")].length, 0);
}

/** 頁に並ぶ代表写真と作例の枚数（画面と同じ数え方・作例は代表写真と同じ1枚を除く） */
export function spotPageEditorialPhotoCount(spot: Spot): number {
    const cover = spotCoverImage(spot);
    return (cover?.src ? 1 : 0) + spotSamples(spot, { exclude: [cover?.sourceUrl] }).length;
}

const linkedByLoad = new WeakMap<readonly Photo[], Set<string>>();

/**
 * 利用者の公開写真が1枚以上結ばれた撮影スポットの id（`photosLinkedTo` と同じ数え方: 公開の写真の、
 * 本人が選んだ `spotId`、無ければ自動の結び）。**読み込みごとに1回だけ作る。**
 *
 * 2026-12-10: 観光スポットごとに `photosLinkedTo` で写真を全件なめていたので、サイトマップを1回組むだけで
 * 観光スポット（約 6,500）× 写真（約 1,000）を2回ずつ回していた（手元で1回 1.3 秒、CI で 5 秒の上限を越えた）。
 * 写真を1回だけなめて集合にする。答えは同じ
 */
export function spotIdsWithPhotos(photos: readonly Photo[]): Set<string> {
    const known = linkedByLoad.get(photos);
    if (known) return known;
    const table = autoLinksFor(photos);
    const ids = new Set<string>();
    for (const p of photos) {
        if (p.published === false) continue;
        const id = effectiveSpotId(p, table);
        if (id) ids.add(id);
    }
    linkedByLoad.set(photos, ids);
    return ids;
}

/**
 * 🔴 **観光スポットの頁を検索に載せるか**（`index` とサイトマップ）。頁とサイトマップの両方がこの1つを通す。
 *
 * 2026-12-05 判断（質の基準）。次のどれかを満たせば載せる:
 *   1. このスポットに結ばれた**利用者の公開写真が1枚以上**ある（このサイトにしか無い写真）
 *   2. 代表写真と作例が**3枚以上**で、固有の文（`spotPageOwnTextLength`）が **250 字以上**
 *   3. 代表写真か作例が**1枚以上**で、固有の文が **500 字以上**
 * 満たさない頁は `noindex, follow` でサイトマップの外。頁は建てて 200 を返し、リンクも辿らせる。
 * 利用者の写真が載る、作例や文が増えるなど、基準に届けば次のビルドで自動で戻る（手で戻す印は持たない）。
 *
 * 数（2026-12-05、develop の台帳と本番の公開の写真 61 枚で数えた）: 公開の 6,564 頁のうち、それまでサイトマップに
 * 載せていた写真のある 4,278 頁から、載せるのは 2,344、外すのは 1,934（写真0枚の 2,286 頁は前から外している）。
 * 固有の文は中央値が約 360 字で、写真1〜2枚で文も短い頁が外れる多くを占める
 */
export function spotPageIndexable(spot: Spot, photos: readonly Photo[]): boolean {
    if (spotIdsWithPhotos(photos).has(spot.spotId)) return true;
    const pics = spotPageEditorialPhotoCount(spot);
    if (pics === 0) return false;
    const text = spotPageOwnTextLength(spot);
    if (text >= SPOT_INDEX_RULE.longText) return true;
    return pics >= SPOT_INDEX_RULE.minPhotos && text >= SPOT_INDEX_RULE.minText;
}

/**
 * 頁に**代表写真か作例**があるか（利用者の写真は数えない）。
 *
 * 2026-11-29 判断（集客の計画の案3・journey.photo-ios の「最初の1枚」の誘い）: アプリは利用者の写真を自分で数える
 * （公開の一覧と `spot-photo-links.json`）が、代表写真と作例は数えられない。索引の行の `pagePhotos` でこの答えを渡す
 * （`spotFeedShards.ts`）。アプリは `pagePhotos` のある観光スポットを「写真あり」とし、写真の無い頁にだけ誘う
 */
export function spotPageHasEditorialPhotos(spot: Spot): boolean {
    return spotPageEditorialPhotoCount(spot) > 0;
}
