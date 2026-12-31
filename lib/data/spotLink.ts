// lib/data/spotLink.ts
//
// **公式スポットの台帳から、画面が実際に使う項目だけを取り出す。**
//
// 🔴 台帳（`content/spots.json`）を `"use client"` のファイルが読むと、**全文がクライアントのチャンクに入る**
// （JSON のモジュールは項目単位で落とせない）。**この関数を呼んでよいのはサーバー側だけ**で、
// 解いた結果（下の `SpotLink`）を props で画面へ渡す。
// 見張りは `app/__tests__/spotLedgerClientImport.test.ts`。
// ⚠️ props も HTML に埋め込まれるので、渡す項目は要るものだけにする（見張りは props の経路を見ない）

import { SPOTS, type Spot } from "./spots";
import { visibleSpots, isPublished, usesMapHero, needsVisibleCredit } from "../utils/spotGuide";
import { spotTimeZone } from "../utils/sunTimes";
import {
    PREFECTURES, OVERSEAS_SLUG, OVERSEAS_NAME, OVERSEAS_NAME_EN,
    prefectureByName, type RegionName,
} from "./prefectures";
import { topicCardCover, type TopicCard } from "./spotTopics";
import { hasSpotRowThumb } from "./spotThumbs";

/** 画面がスポットへリンクするのに要る項目**だけ**。足したぶんが写真ページのチャンクに乗る */
export type SpotLink = {
    slug: string;
    name: string;
    /** 「香川県 観音寺市」。無ければ空文字 */
    region: string;
    /** 1〜2行の紹介。**カードで2行に切って出す**（長文の `description` は渡さない） */
    summary?: string;
    coords?: { lat: number; lng: number };
    /**
     * 代表写真。**権利が確認できているものだけ**（判断はサーバー側で済ませる）。
     * `null` なら画面は「写真なし」を出す。
     */
    cover: { src: string; alt: string; credit: string | null } | null;
    /**
     * **運営未確認の下書き（review）か、公開済み（人の確認か AI 照合）か。**
     * 画面はこれで「下書き」の札と「公式」の語を出し分ける（`isPublished` を
     * サーバー側で解いた値。クライアントに台帳の判定を持ち込まない）。
     */
    stage: "review" | "published";
};

/** 台帳の1件を、画面に渡す形へ落とす */
export function toSpotLink(spot: Spot): SpotLink {
    // **出すかどうかの判断はここで済ませる。** 画面に `spotGuide` の判定を
    // 持ち込むと、判断が2か所に散る（このリポジトリが何度も踏んでいる形）
    const cover = usesMapHero(spot) || !spot.coverImage
        ? null
        : {
            src: spot.coverImage.src,
            alt: spot.coverImage.alt,
            credit: needsVisibleCredit(spot)
                ? (spot.coverImage.requiredCreditText || spot.coverImage.credit)
                : null,
        };
    return {
        slug: spot.slug,
        name: spot.name,
        region: [spot.region?.prefecture, spot.region?.city].filter(Boolean).join(" "),
        summary: spot.summary,
        coords: spot.coords,
        cover,
        stage: isPublished(spot) ? "published" : "review",
    };
}

/**
 * 🔴 **索引（`/spots`）が読む形。** props は HTML に埋め込まれ、HTML は `no-cache` で配るので、
 * ここは訪問のたびに落ちるバイトになる
 */
export type SpotIndexItem = Omit<SpotLink, "cover" | "coords"> & {
    category?: string;
    /**
     * 代表写真。**季節・テーマの頁のカードと同じもの**（`topicCardCover`＝`spotCoverImage` のサムネと、
     * CC BY 系の作者・ライセンス・出典）。2026-10-22: 以前は台帳の `coverImage` だけを見ていたので、
     * Commons の代表写真を持つスポットでも県の頁のカードは全部「写真なし」だった
     */
    cover: TopicCard["cover"];
};

/**
 * 写真が指しているスポット。**`spotId` でしか照合しない**（owner の指示書 第11章: `location` の文字列が
 * 似ているだけで紐付けない）
 */
export function spotLinkForPhoto(spotId: string | undefined | null): SpotLink | null {
    if (!spotId) return null;
    const spot = visibleSpots(SPOTS).find((s) => s.spotId === spotId);
    return spot ? toSpotLink(spot) : null;
}

/** 写真が指しているスポットの**時刻帯**。分からなければ `null`。`SpotLink` には足さない（ほかの画面にも乗る） */
export function spotTimeZoneForPhoto(spotId: string | undefined | null): string | null {
    if (!spotId) return null;
    const spot = visibleSpots(SPOTS).find((s) => s.spotId === spotId);
    return spot ? spotTimeZone(spot.timeZone, spot.region?.country) : null;
}

/** 地図に立てる公式スポット。**座標を持つものだけ** */
export type SpotPin = {
    slug: string;
    name: string;
    region: string;
    lat: number;
    lng: number;
    /**
     * 運営未確認の下書き。**公開済みの行には鍵ごと無い**——この型は `/app/data/map-pins.json` の元なので、
     * 全部の行で同じ値は書かない。代表写真と出典も載せず、押したときに1件だけ取りに行く（`useSpotCover`）
     */
    draft?: true;
    /**
     * 一覧の行に出す写真の小さい版が在る（`hasSpotRowThumb`・場所は `spotRowThumbPath(slug)`）。無ければ鍵ごと無い
     */
    thumb?: true;
};

/** 地図に立てられるスポット（ページを建てられる条件を満たし、座標を持つもの） */
export function spotPins(): SpotPin[] {
    const out: SpotPin[] = [];
    for (const spot of visibleSpots(SPOTS)) {
        if (!spot.coords) continue;
        const { slug, name, region, stage } = toSpotLink(spot);
        out.push({
            slug, name, region, ...(stage === "published" ? {} : { draft: true as const }), lat: spot.coords.lat, lng: spot.coords.lng,
            ...(hasSpotRowThumb(spot) ? { thumb: true as const } : {}),
        });
    }
    return out;
}

/**
 * 公開してよいスポットの**名前と地域だけ**を、スラッグで引ける形にして全部返す（行きたい場所の頁）。
 * props は HTML に埋め込まれるので、画面が読まない項目（概要・座標）は入れない（`SpotRef` の注記）
 */
export function spotNamesBySlug(): Record<string, Pick<SpotLink, "name" | "region">> {
    const out: Record<string, Pick<SpotLink, "name" | "region">> = {};
    for (const spot of visibleSpots(SPOTS)) {
        const { name, region } = toSpotLink(spot);
        out[spot.slug] = { name, region };
    }
    return out;
}

/**
 * 公開してよいスポットを、**台帳の鍵（`spotId`）で引ける形**にして全部返す。
 * 旅行プランが保存するのは鍵の方（スラッグは URL に出る綴りで、改名しうる）
 */
export function spotLinksById(): Record<string, SpotLink> {
    const out: Record<string, SpotLink> = {};
    for (const spot of visibleSpots(SPOTS)) out[spot.spotId] = toSpotLink(spot);
    return out;
}

/**
 * 🔴 **旅行プラン（`/trips`）が読む項目だけ**（name と slug）。props は訪問のたびに HTML で落ちる。
 *
 * `noThumb` は小さい写真が**無い**印（画面は知れないので、ビルドのときに調べる）。写真の場所は綴りから
 * 組み立てる（`spotRowThumbPath`）。9割を超える所に写真があるので、少ない方に付けて HTML を増やさない
 */
export type SpotRef = Pick<SpotLink, "slug" | "name"> & { noThumb?: true };

/** 旅行プランに渡す一覧。`spotId` で引ける形で、**名前と綴りと、小さい写真の有無だけ** */
export function spotRefsById(): Record<string, SpotRef> {
    const out: Record<string, SpotRef> = {};
    for (const spot of visibleSpots(SPOTS)) {
        out[spot.spotId] = { slug: spot.slug, name: spot.name, ...(hasSpotRowThumb(spot) ? {} : { noThumb: true as const }) };
    }
    return out;
}

/**
 * 🔴 **`/spots` は都道府県の一覧にする。** 全件を1ページに並べると数MB の HTML になる。
 * この関数が返すのは**県の名前と件数だけ**で、スポットの一覧は `/spots/area/<slug>` に分ける
 */
export type SpotArea = {
    slug: string;
    name: string;
    nameEn: string;
    /** 地方。`null` は海外 */
    region: RegionName | null;
    /** ページを建てている件数（下書きを建てる設定なら下書きを含む） */
    count: number;
    /**
     * 人が確かめた件数。**検索に載せるか（サイトマップ・robots）はこちらで見る**
     * ——下書きしか無い県のページを検索に出さない。
     */
    publishedCount: number;
};

/** 台帳の1件が属する区画のスラッグ。**国内は都道府県・海外は一括** */
function areaSlugOf(spot: Spot): string | null {
    if (spot.region?.country !== "日本") return OVERSEAS_SLUG;
    return prefectureByName(spot.region?.prefecture)?.slug ?? null;
}

/** 区画のページ（`/spots/area/<slug>`）を指すのに要る項目 */
export type SpotAreaRef = { slug: string; name: string; nameEn: string };

/**
 * 台帳の1件が属する区画。**区画のページが在るときだけ返す**（`spotAreas` と同じ数え方
 * ——自分自身が数に入るので、見える1件なら必ず在る）。見えない行・県が引けない行は `null`
 */
export function spotAreaOf(spot: Spot, spots: readonly Spot[] = SPOTS): SpotAreaRef | null {
    if (!visibleIdsOf(spots).has(spot.spotId)) return null;
    const slug = areaSlugOf(spot);
    if (!slug) return null;
    if (slug === OVERSEAS_SLUG) return { slug, name: OVERSEAS_NAME, nameEn: OVERSEAS_NAME_EN };
    const pref = PREFECTURES.find((p) => p.slug === slug);
    return pref ? { slug, name: pref.name, nameEn: pref.nameEn } : null;
}

/**
 * 見える行の spotId の集まり。🔴 **台帳ごとに1回だけ数える**
 * ——呼ばれるたびに全件を回すと、県のページのビルドが 60 秒を超えて落ちる
 */
const visibleIdCache = new WeakMap<readonly Spot[], Set<string>>();
function visibleIdsOf(spots: readonly Spot[]): Set<string> {
    let ids = visibleIdCache.get(spots);
    if (!ids) {
        ids = new Set(visibleSpots(spots).map((s) => s.spotId));
        visibleIdCache.set(spots, ids);
    }
    return ids;
}

/**
 * 同じ区画かどうかを見分ける鍵。**海外は一括の区画なので、国まで入れる。**
 * 区画が無い行と、国の無い海外の行は null（どの行とも同じ区画にならない）
 */
export function sameAreaKey(s: Spot): string | null {
    const slug = areaSlugOf(s);
    if (!slug) return null;
    if (slug !== OVERSEAS_SLUG) return slug;
    return s.region?.country ? `${slug}:${s.region.country}` : null;
}

/** 公開できるスポットが**1件以上ある区画だけ**を、件数つきで返す（押しても何も無いリンクを出さない） */
export function spotAreas(): SpotArea[] {
    const counts = new Map<string, number>();
    const published = new Map<string, number>();
    for (const s of visibleSpots(SPOTS)) {
        const slug = areaSlugOf(s);
        if (!slug) continue;
        counts.set(slug, (counts.get(slug) ?? 0) + 1);
        if (isPublished(s)) published.set(slug, (published.get(slug) ?? 0) + 1);
    }
    const out: SpotArea[] = [];
    for (const p of PREFECTURES) {
        const n = counts.get(p.slug) ?? 0;
        if (n > 0) {
            out.push({
                slug: p.slug, name: p.name, nameEn: p.nameEn, region: p.region,
                count: n, publishedCount: published.get(p.slug) ?? 0,
            });
        }
    }
    const overseas = counts.get(OVERSEAS_SLUG) ?? 0;
    if (overseas > 0) {
        out.push({
            slug: OVERSEAS_SLUG, name: OVERSEAS_NAME, nameEn: OVERSEAS_NAME_EN,
            region: null, count: overseas, publishedCount: published.get(OVERSEAS_SLUG) ?? 0,
        });
    }
    return out;
}

/**
 * その区画の見える行（`spotAreaOf(s)?.slug === slug` と同じ集まり）。
 * **見えるかの判定は1回だけ**——行ごとに `spotAreaOf` を呼ぶと台帳全体を行の数だけ数え直す
 */
export function visibleSpotsInArea(slug: string): Spot[] {
    return visibleSpots(SPOTS).filter((s) => areaSlugOf(s) === slug);
}

/**
 * 区画ごとの見える行（`visibleSpotsInArea` を区画の数だけ呼んだのと同じ中身・同じ並び）。
 * 見えるかの判定（`publishBlockers`）を台帳に**1回だけ**かける。全部の区画を回す所（サイトマップ）が使う
 * （2026-12-10: 区画ごとに台帳全体を数え直していて、サイトマップを1回組むのに1秒近くかかっていた）
 */
export function visibleSpotsByArea(): Map<string, Spot[]> {
    const out = new Map<string, Spot[]>();
    for (const s of visibleSpots(SPOTS)) {
        const slug = areaSlugOf(s);
        if (slug === null) continue;
        const list = out.get(slug);
        if (list) list.push(s); else out.set(slug, [s]);
    }
    return out;
}

/** ホームの地図のシートに出す1件（スラッグ・名前・市区町村だけ。台帳はクライアントへ渡さない） */
export type AreaTopSpot = readonly [slug: string, name: string, city: string];

/**
 * **県ごとの上位の数件**（ホームの日本地図の「県を押すと出る一覧」）。県の頁が見せる行の先頭 `limit` 件で、
 * 並びは「公開済み → 代表写真があるもの → 台帳の並び」。**台帳を1回だけ数える**。国内の県だけ
 */
export function topSpotsByArea(limit: number): Record<string, AreaTopSpot[]> {
    const by = new Map<string, { s: Spot; rank: number }[]>();
    for (const s of visibleSpots(SPOTS)) {
        const slug = areaSlugOf(s);
        if (!slug || slug === OVERSEAS_SLUG) continue;
        const rank = (isPublished(s) ? 0 : 2) + (topicCardCover(s) ? 0 : 1);
        const a = by.get(slug) ?? [];
        a.push({ s, rank });
        by.set(slug, a);
    }
    const out: Record<string, AreaTopSpot[]> = {};
    for (const [slug, rows] of by) {
        // 並べ替えは安定（同じ段は台帳の並びのまま）
        out[slug] = rows
            .map((r, i) => ({ ...r, i }))
            .sort((a, b) => a.rank - b.rank || a.i - b.i)
            .slice(0, limit)
            .map(({ s }): AreaTopSpot => [s.slug, s.name, s.region?.city ?? ""]);
    }
    return out;
}

/** その区画のスポット。索引と同じ軽い形（`/spots/area/<slug>` が読む） */
export function spotIndexItemsForArea(slug: string): SpotIndexItem[] {
    return visibleSpotsInArea(slug).map((s) => {
        // 座標は画面が読まない（地図は出さない）ので運ばない。代表写真は切り口の頁と同じ判断
        const { coords: _coords, cover: _cover, ...link } = toSpotLink(s);
        void _coords; void _cover;
        return { ...link, cover: topicCardCover(s), ...(s.category ? { category: s.category } : {}) };
    });
}
