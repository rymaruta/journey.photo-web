// lib/data/spotSeo.ts
//
// **公式撮影地ガイド（`/spots/<slug>`）を検索に読ませるための形。**
//
// - 構造化データ（JSON-LD）: 観光地（`TouristAttraction`）とパンくず（`BreadcrumbList`）
// - 同じ県のほかのスポット（ページどうしをつなぐ内部リンク）
//
// 台帳（`SPOTS`）を読むので**サーバー側だけで呼ぶ**（`spotLink.ts` の冒頭と同じ理由）。

import { SPOTS, type Spot } from "./spots";
import { hasSpotRowThumb } from "./spotThumbs";
import { sameAreaAs, type SpotAreaRef, type SpotArea } from "./spotLink";
import { visibleSpots, isPublished } from "../utils/spotGuide";
import { siteConfig, generateItemListStructuredData, publicImageUrl } from "../utils/seo";
import { sortByNewest } from "../utils/photoOrder";
import type { Photo } from "./photos";
import { ROUTES } from "../routes";
import { haversineKm, kmForLabel } from "../utils/journey";
import { sampleImageObject, type SpotSample, type coverImageObject } from "./spotSamples";
import { COUNTRY_SHARD_KEYS } from "./spotFeedShards";
import { inAreaOrder } from "./prefectures";

/**
 * `/spots`（地域の索引）の一覧の構造化データ（ItemList）。
 *
 * 画面に並べている**地域のリンク**（`/spots/area/<slug>`）と同じものを渡す——
 * 個々のスポットは画面に無いので載せない。並びは**画面と同じ**（2026-12-02: 9地方の表 `groupByArea` を平らにした順・
 * 中部は北陸、甲信越、東海の順。海外が最後）。以前は `spotAreas()` の県の順（JIS の順）のままで、中部の中が画面と食い違った
 */
export function spotAreaItemList(areas: readonly Pick<SpotArea, "slug" | "name" | "region">[]) {
    return generateItemListStructuredData(
        "観光スポットの地域",
        inAreaOrder(areas, (a) => (a.region === null ? null : a.slug)).map((a) => ({ name: `${a.name}の観光スポット`, url: `${siteConfig.url}${ROUTES.SPOT_AREA(a.slug)}` })),
    );
}

/** スポットのページの URL（canonical と同じ形） */
export function spotPageUrl(spot: Pick<Spot, "slug">): string {
    return `${siteConfig.url}/spots/${spot.slug}`;
}

/**
 * パンくず: ホーム ＞ 撮影スポット ＞ 県 ＞ スポット。
 * **区画が引けないときは県を飛ばす**（在らないページを指さない）
 */
export function spotBreadcrumb(
    spot: Spot, area: SpotAreaRef | null, country: { name: string; href: string } | null = null,
): Array<{ name: string; url: string }> {
    return [
        { name: "ホーム", url: siteConfig.url },
        { name: "観光スポット", url: `${siteConfig.url}${ROUTES.SPOTS}` },
        ...(area ? [{ name: area.name, url: `${siteConfig.url}${ROUTES.SPOT_AREA(area.slug)}` }] : []),
        // 海外は国の頁を間に入れる（`/spots/area/overseas` は国の一覧で、スポットは国の頁にある・2026-10-11）
        ...(country ? [{ name: country.name, url: `${siteConfig.url}${country.href}` }] : []),
        { name: spot.name, url: spotPageUrl(spot) },
    ];
}

/**
 * 住所の `addressCountry`。schema.org の勧めどおり ISO 3166-1 の2文字（大文字）で書く。
 * 書かないと「イル・ド・フランス」だけの、どの国か分からない住所になる
 * （国しか無い行では住所そのものが空になる: pompeii・matterhorn など）。
 *
 * 2026-11-25: 以前は海外を台帳の国名（「アメリカ」など日本語表記）のまま書いていた（本番の海外 60 頁中 19 頁）。
 * 国名から2文字への表は、索引の区分と同じ `COUNTRY_SHARD_KEYS` を使う（台帳に出る国はすべて載っている。
 * `spotSeo.test.ts` が公開の行を全部見張る）。表に無い国は書かない（日本語の国名を出さない）
 */
function countryOf(spot: Spot): string | undefined {
    const c = spot.region?.country;
    if (!c) return undefined;
    if (c === "日本") return "JP";
    const code = COUNTRY_SHARD_KEYS[c];
    return code ? code.toUpperCase() : undefined;
}

/**
 * **同じ場所を指す外部の頁**（schema.org の `sameAs`・2026-11-14）。検索エンジンが、このページの場所と
 * Wikipedia・Wikidata の項目を同じものとして結びつけやすくする。
 *
 * 結ぶのは**照合した出典（`aiCheck.sources`）のうち Wikipedia・Wikidata の頁**と、**公式サイト**
 * （`officialWebsiteUrl`）だけ。どれも `https`。台帳の出典のそのほかの頁（自治体の案内など）は、
 * 場所そのものを指す頁とは限らないので結ばない。重複は1つにする
 */
export function spotSameAs(spot: Pick<Spot, "aiCheck" | "officialWebsiteUrl">): string[] {
    const isEntity = (u: string) => /^https:\/\/([a-z-]+\.)?(wikipedia|wikidata)\.org\//.test(u);
    const urls = [
        ...(spot.aiCheck?.sources ?? []).map((x) => x.url).filter(isEntity),
        ...(spot.officialWebsiteUrl && spot.officialWebsiteUrl.startsWith("https://") ? [spot.officialWebsiteUrl] : []),
    ];
    return [...new Set(urls)];
}

/**
 * 観光地の構造化データ。**台帳に在る項目だけ書く**（無い項目を空で出さない）。
 *
 * - **座標（`geo`）は書かない。** 台帳の座標は約1km に丸めてあり、画面も「位置はおおよそ」と
 *   断っている。構造化データに書くと、ずれたピンを正確な地点として渡すことになる（住所で足りる）
 * - 画像は**表に出せる代表写真があるときだけ**（`generateMetadata` の OGP と同じ判断）
 * - **作例（Wikimedia Commons）があれば `ImageObject` で足す**（2026-10-03）。作者（`creator`）・
 *   ライセンス（`license`）・出典（`acquireLicensePage`）・表示の文字（`creditText`）を必ず書く。
 *   作例があるときだけ `image` が配列になる（代表写真の URL が先頭）
 */
export function spotStructuredData(
    spot: Spot,
    // 2026-10-11: 代表写真は作者・ライセンスつきの `ImageObject` でも渡せる（`coverImageObject`）
    // 2026-10-22: `lead` は検索に代表として渡す作例（`spotSeoImage` が作例を選んだとき）。代表写真より前に置く
    // ——代表写真が横 1,200px に届かず、届く作例があるとき、その1枚を先頭にする
    opts: { image?: string | ReturnType<typeof coverImageObject>; samples?: SpotSample[]; lead?: SpotSample } = {},
) {
    const all = opts.samples ?? [];
    const lead = opts.lead && all.includes(opts.lead) ? opts.lead : undefined;
    const samples = all.filter((s) => s !== lead).map(sampleImageObject);
    const cover = opts.image ? [opts.image] : [];
    const image = lead
        ? [sampleImageObject(lead), ...cover, ...samples]
        : samples.length > 0 ? [...cover, ...samples] : opts.image;
    const region = spot.region;
    const address = (region?.prefecture || region?.city || region?.country)
        ? {
            "@type": "PostalAddress",
            ...(countryOf(spot) ? { addressCountry: countryOf(spot) } : {}),
            ...(region?.prefecture ? { addressRegion: region.prefecture } : {}),
            ...(region?.city ? { addressLocality: region.city } : {}),
        }
        : undefined;
    const sameAs = spotSameAs(spot);
    return {
        "@context": "https://schema.org",
        "@type": "TouristAttraction",
        name: spot.name,
        ...(spot.nameEn ? { alternateName: spot.nameEn } : {}),
        ...(spot.summary ? { description: spot.summary } : {}),
        url: spotPageUrl(spot),
        ...(image ? { image } : {}),
        ...(address ? { address } : {}),
        ...(sameAs.length > 0 ? { sameAs } : {}),
    };
}

/**
 * **このスポットに結ばれた利用者の公開写真の1枚**（新しい順の先頭。無ければ undefined）——2026-10-31・#432。
 *
 * 台帳の代表写真・場所を確かめた作例のどちらも無いスポットで、検索・共有のカードに出す1枚。
 * 拾うのは `spotId` がこのスポットの写真だけ（運営が確かめた紐付けか、撮った本人がスポットから選んだもの。
 * `SpotGuidePage` の `photosForSpot` と同じ線）。撮影地の文字列の一致では拾わない。
 *
 * 🔴 **非公開・公開範囲を絞った写真は出さない。** ビルドの `photos.json` が既に落としているが
 * （`scripts/sync-photos-from-ddb.js`）、ここでも `published === false` と `audience` を落とす（二重の守り）
 */
export function spotLinkedPhoto(
    spot: Pick<Spot, "spotId" | "name">,
    photos: readonly Photo[],
): { url: string; width?: number; height?: number; alt: string } | undefined {
    const linked = photos.filter((p) => p.spotId === spot.spotId && p.src
        && p.published !== false && !(p as { audience?: unknown }).audience);
    const first = sortByNewest(linked)[0];
    if (!first?.src) return undefined;
    return {
        url: publicImageUrl(first.src),
        ...(first.width && first.height ? { width: first.width, height: first.height } : {}),
        alt: spot.name,
    };
}

/** `km` はこのスポットからの距離（両方に座標があるときだけ・画面の「約◯km」） */
export type SameAreaSpot = {
    slug: string; name: string; region?: string; km?: number;
    /** 一覧の丸い印に出す写真の小さい版が在る（`hasSpotRowThumb`・場所は `spotRowThumbPath(slug)`・2026-11-04）。無ければ鍵ごと無い */
    thumb?: true;
};

/** 一覧の1行の形（同じ県の一覧と、手で選んだ近くのスポットで共用） */
function toRow(s: Spot, here: Spot["coords"]): SameAreaSpot {
    return {
        slug: s.slug,
        name: s.name,
        region: [s.region?.prefecture, s.region?.city].filter(Boolean).join(" ") || undefined,
        ...(here && s.coords ? { km: kmForLabel(haversineKm(here, s.coords)) } : {}),
        ...(hasSpotRowThumb(s) ? { thumb: true as const } : {}),
    };
}

/**
 * **手で選んだ「近くの撮影スポット」**（`nearbySpotIds` の順のまま）。
 * 画面に出してよいもの（`visibleSpots`）だけ。距離は両方に座標があるときだけ付く
 */
export function handPickedNearby(spot: Spot, spots: readonly Spot[] = SPOTS): SameAreaSpot[] {
    const shown = visibleSpots(spots);
    return (spot.nearbySpotIds ?? [])
        .map((id) => shown.find((s) => s.spotId === id))
        .filter((s): s is Spot => Boolean(s))
        .map((s) => toRow(s, spot.coords));
}

/** 観光スポットの頁の「近くの観光スポット」に出す件数と、近いと呼ぶ距離（km）（2026-12-16） */
export const SPOT_NEARBY_SPOTS = 5;
export const SPOT_NEARBY_SPOTS_KM = 10;

/**
 * **観光スポットの頁の「近くの観光スポット」**（2026-12-16・デザインの板 頁25 の案5「近くでつなぐ」・owner 承認）。
 *
 * - 先に**手で選んだもの**（`handPickedNearby`・書かれた順のまま。台帳ではまだ0件）。
 * - 残りを**座標で近い順**に `limit` 件まで足す。半径 `maxKm` の内だけ。**県や国の境は見ない**
 *   （金閣寺から龍安寺のように、となりの名所が同じ県の一覧の6件に入らないことがあった）。
 * - 足すのは**人が確かめたか AI 照合で公開したものだけ**（`publishedVisibleOf`）。自分自身は除く。
 * - 距離は「約◯km」で出す（`toRow`）。スポットどうしの距離で、台帳の座標は公開の値（約1km に丸めてある）。
 *   写真ページの `nearbySpotsForPhoto` が距離を出さないのは写真の場所を守るためで、ここでは要らない
 * - 見出しは「近くの観光スポット」で、関係があるとは名乗らない（近い順に並べるだけ）
 */
export function nearbySpotsForSpot(
    spot: Spot,
    spots: readonly Spot[] = SPOTS,
    limit = SPOT_NEARBY_SPOTS,
    maxKm = SPOT_NEARBY_SPOTS_KM,
): SameAreaSpot[] {
    const picked = handPickedNearby(spot, spots);
    const here = spot.coords;
    if (picked.length >= limit || !here || !Number.isFinite(here.lat) || !Number.isFinite(here.lng)) return picked;
    const taken = new Set([spot.slug, ...picked.map((r) => r.slug)]);
    // 先に緯度と経度の幅で粗く絞る（全頁 × 全台帳で測るので、距離の計算を減らす）
    const dLat = maxKm / 111;
    const dLng = maxKm / (111 * Math.max(Math.cos((here.lat * Math.PI) / 180), 0.01));
    const near = publishedVisibleOf(spots)
        .filter((s) => s.coords && !taken.has(s.slug) && s.spotId !== spot.spotId
            && Math.abs(s.coords.lat - here.lat) <= dLat && Math.abs(s.coords.lng - here.lng) <= dLng)
        .map((s) => ({ s, d: haversineKm(here, s.coords!) }))
        .filter((x) => x.d <= maxKm)
        .sort((x, y) => x.d - y.d || x.s.name.localeCompare(y.s.name, "ja"))
        .slice(0, limit - picked.length)
        .map(({ s }) => toRow(s, here));
    return [...picked, ...near];
}

/** 写真ページの「近くの撮影スポット」に出す件数と、近いと呼ぶ距離（km） */
export const PHOTO_NEARBY_SPOTS = 4;
export const PHOTO_NEARBY_SPOTS_KM = 30;

/**
 * **写真ページの「近くの撮影スポット」**（2026-10-22）。写真の場所から近い順に、公開済みの撮影地ガイドを数件。
 *
 * - 基準の場所: 写真が撮影スポット（`spotId`）を指していればその座標、無ければ写真の座標
 *   （約1km に丸めた公開の値・地名から引いた推定 `geoApprox` を含む）。どちらも無ければ出さない
 * - **人が確かめたか AI 照合で公開したものだけ**（`publishedVisibleOf`）。写真が指すスポット自身は除く
 *   （そちらは写真の下の札で出ている）
 * - 🔴 **距離は出さない。** 写真の座標からの距離を並べると、数件の距離から写真の場所を細かく割り出せる。
 *   並びが近い順なだけで、行には名前と地域だけを出す
 */
export function nearbySpotsForPhoto(
    photo: { spotId?: string | null; coords?: { lat: number; lng: number } | null },
    spots: readonly Spot[] = SPOTS,
    limit = PHOTO_NEARBY_SPOTS,
    maxKm = PHOTO_NEARBY_SPOTS_KM,
): SameAreaSpot[] {
    const shown = publishedVisibleOf(spots);
    const own = photo.spotId ? visibleSpots(spots).find((s) => s.spotId === photo.spotId) : undefined;
    const here = own?.coords ?? photo.coords ?? null;
    if (!here || !Number.isFinite(here.lat) || !Number.isFinite(here.lng)) return [];
    return shown
        .filter((s) => s.coords && s.spotId !== photo.spotId)
        .map((s) => ({ s, d: haversineKm(here, s.coords!) }))
        .filter((x) => x.d <= maxKm)
        .sort((x, y) => x.d - y.d || x.s.name.localeCompare(y.s.name, "ja"))
        .slice(0, limit)
        .map(({ s }) => toRow(s, undefined));
}

/**
 * 母集合ごとの「ページを建てられて公開済み」の行（`visibleSpots` ＋ `isPublished`）。
 * **配列ごとに1回だけ数える。** `sameAreaSpots` はページごと（＝全スポットぶん）呼ばれ、
 * 毎回 `publishBlockers` を全行に掛け直すと件数の2乗で遅くなる（2026-10-08: 約 2,700 行の
 * 公開でテストが 5 秒を超えた）。台帳の配列は作り直さないので、同じ配列なら結果も同じ
 */
const publishedVisibleCache = new WeakMap<readonly Spot[], Spot[]>();
function publishedVisibleOf(spots: readonly Spot[]): Spot[] {
    let rows = publishedVisibleCache.get(spots);
    if (!rows) {
        rows = visibleSpots(spots).filter(isPublished);
        publishedVisibleCache.set(spots, rows);
    }
    return rows;
}

/**
 * **同じ県（海外は同じ国）のほかのスポット。** 近い順に `limit` 件。
 *
 * 「近くの撮影スポット」（手で選んだ `nearbySpotIds`）とは**別の節**で、関係があるとは
 * 名乗らない——見出しは「◯◯の撮影スポット」。近い順に並べるのは owner の判断
 * （2026-09-29「近くのスポットを座標から自動で出す」を了承）。手で選んだ節は残し、重ねない。
 *
 * - **人が確かめたもの（`published`）だけ**を指す（下書きへ検索の導線を張らない）
 * - 手で選んだ近くのスポットと重ねない
 * - 座標の無いものは最後に、名前の順で
 */
export function sameAreaSpots(
    spot: Spot, spots: readonly Spot[] = SPOTS, limit = 6,
    /** 同じ頁の「近くの観光スポット」に出した slug（重ねて出さない・2026-12-16） */
    exclude: ReadonlySet<string> = new Set(),
): SameAreaSpot[] {
    const handPicked = new Set(spot.nearbySpotIds ?? []);
    const here = spot.coords;
    return publishedVisibleOf(spots)
        .filter((s) => s.spotId !== spot.spotId && !handPicked.has(s.spotId) && !exclude.has(s.slug)
            && sameAreaAs(spot, s))
        .map((s) => ({ s, d: here && s.coords ? haversineKm(here, s.coords) : Number.POSITIVE_INFINITY }))
        .sort((x, y) => x.d - y.d || x.s.name.localeCompare(y.s.name, "ja"))
        .slice(0, limit)
        .map(({ s }) => toRow(s, here));
}

/** 同じ県の節の見出しに使う名前。**海外は区画名（海外）ではなく国名** */
export function sameAreaLabel(spot: Spot, area: SpotAreaRef | null): string | null {
    if (!area) return null;
    return spot.region?.country && spot.region.country !== "日本" ? spot.region.country : area.name;
}

