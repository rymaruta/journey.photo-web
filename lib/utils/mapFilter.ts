/**
 * 撮影地マップ（/map）の絞り込み。**純関数だけ**を置く。
 *
 * 地図（Apple の地図・予備の MapLibre）は jsdom では描けない。絞り込みの
 * 規則をここに出しておけば、「打った語で何が残るか」「チップに何が出るか」を
 * 地図を建てずにテストできる（`lib/utils/mapClusters.ts` と同じ理由）。
 *
 * **検索の当たり先は撮影地と題だけ。** モックの欄は「撮影地・都市・スポットを
 * 検索」——場所を探す欄で、説明文・タグ・機材まで当てるホームの検索
 * （`useGallery`）とは目的が違う。あちらの haystack を持ち込むと、
 * 「パリ」と打って**撮影地がパリでない写真**（説明文にパリと書いた別の街の
 * 写真）が地図に残り、地図の上では「そこで撮れる」と読めてしまう。
 */

import type { Photo } from "../data/photos";
import { getLocalized } from "../data/photos";
import { normalizeForSearch, slugify } from "./collections";
import { normalizeSpotName } from "./spots";

/** 地図の表示範囲（地図の `getBounds()` を素の数で受ける） */
export type MapBounds = { south: number; west: number; north: number; east: number };

/** 座標を持つ写真（`PhotoMap` の `MapPhoto` と同じ形。循環 import を避けて再掲） */
type WithCoords = { coords: { lat: number; lng: number } };

/**
 * 検索語に当たるか。撮影地 → 題（ja/en）の順に見る。
 *
 * **両側に同じ正規化をかける。** 生の `includes` だけだと
 * `"フランス ヴェルサイユ".includes("フランス-ヴェルサイユ")` が false になり、
 * 集約ページの404救済（`/location/<スラッグ>` → 検索）から流れてきた
 * ハイフン入りの語が必ず0件になる（`useGallery` が先に踏んだ穴）。
 *
 * **空に落ちる語ではスラッグ比較をしない。** `-` `#` `...` は
 * `normalizeForSearch` が空文字を返し、`includes("")` は常に真——
 * 全件一致で絞り込みが効かなくなる。
 */
export function matchesMapQuery(photo: Photo, query: string, locale: "ja" | "en" = "ja"): boolean {
    const q = (query ?? "").trim().toLowerCase();
    if (!q) return true;
    const location = (photo.location ?? "").toString();
    const titleJa = getLocalized(photo.title, "ja");
    const titleEn = getLocalized(photo.title, "en");
    const haystack = `${location} ${titleJa} ${titleEn}`.toLowerCase();
    if (haystack.includes(q)) return true;
    const qSlug = normalizeForSearch(q);
    if (!qSlug) return false;
    // locale は将来 haystack の並びを変えるときのため（今はどちらの題も入れる）
    void locale;
    return normalizeForSearch(haystack).includes(qSlug);
}

/** カテゴリのチップ1つぶん。`slug` は集約ページと同じ鍵（`/category/<slug>`） */
export type MapCategory = { slug: string; count: number };

/**
 * 地図に載っている写真のカテゴリを、多い順に。
 *
 * **決め打ちで並べない。** モックのチップ（風景・街並み・グルメ・建築・自然）は
 * 絵で、実データに無い種別を出すと押しても0件の欄になる。ここは
 * **いま地図に在る写真のカテゴリだけ**を返す。
 *
 * 鍵は `slugify(_, "category")`——別名表で「建物」と「建築」が同じ
 * `architecture` に畳まれる（集約ページと同じ物差し）。
 */
export function mapCategories(photos: readonly Photo[]): MapCategory[] {
    const counts = new Map<string, number>();
    for (const p of photos) {
        const slug = slugify((p.category ?? "").toString(), "category");
        if (!slug) continue;
        counts.set(slug, (counts.get(slug) ?? 0) + 1);
    }
    return [...counts.entries()]
        .map(([slug, count]) => ({ slug, count }))
        // 同数の決着まで書く（書かないと Map の挿入順＝入力順という
        // 書いていない規則でチップの並びが決まる）
        .sort((a, b) => b.count - a.count || a.slug.localeCompare(b.slug));
}

/** そのカテゴリの写真か（`mapCategories` と同じ物差しで比べる） */
export function matchesMapCategory(photo: Photo, categorySlug: string): boolean {
    if (!categorySlug || categorySlug === "all") return true;
    return slugify((photo.category ?? "").toString(), "category") === categorySlug;
}

/** 検索語とカテゴリの両方を通す */
export function filterMapPhotos<T extends Photo>(
    photos: readonly T[],
    { query = "", category = "all", locale = "ja" as "ja" | "en" } = {},
): T[] {
    return photos.filter((p) => matchesMapCategory(p, category) && matchesMapQuery(p, query, locale));
}

/**
 * その範囲の中にあるか。
 *
 * **経度は日付変更線をまたぐ形を通す。** 地図を横に回すと
 * 中心が ±180 を越えうるので、`west > east` のとき（例: west=170・east=-170）は
 * 「170 以上 **または** -170 以下」で見る。素直に `west <= lng <= east` と
 * 書くと、太平洋を見ているときだけ 0 件になる。
 */
export function isInBounds(point: { lat: number; lng: number }, b: MapBounds): boolean {
    if (!Number.isFinite(point.lat) || !Number.isFinite(point.lng)) return false;
    if (point.lat < Math.min(b.south, b.north) || point.lat > Math.max(b.south, b.north)) return false;
    return b.west <= b.east
        ? point.lng >= b.west && point.lng <= b.east
        : point.lng >= b.west || point.lng <= b.east;
}

/**
 * 地図の `getBounds()` を、`isInBounds` が読める形に直す。
 *
 * **地図は経度を ±180 に丸めない**（MapLibre も、もとの Leaflet も）。世界を跨いで
 * 動かすと `west=169 / east=189` のような値が返る。そのまま渡すと
 * `west <= east` の枝に入り、`east > 180` の側にある写真（日付変更線の
 * west 寄り）が落ちる——**太平洋を見ているときだけ 0 件**になる。
 *
 * - 幅が 360 度以上なら世界全部
 * - そうでなければ両端を ±180 に畳む。日付変更線をまたいでいれば
 *   `west > east` になり、`isInBounds` のもう一方の枝が拾う
 */
export function normalizeBounds(b: MapBounds): MapBounds {
    const south = Math.min(b.south, b.north);
    const north = Math.max(b.south, b.north);
    if (!Number.isFinite(b.west) || !Number.isFinite(b.east) || b.east - b.west >= 360) {
        return { south, west: -180, north, east: 180 };
    }
    const wrap = (lng: number) => (lng >= -180 && lng <= 180 ? lng : ((((lng + 180) % 360) + 360) % 360) - 180);
    return { south, west: wrap(b.west), north, east: wrap(b.east) };
}

/**
 * 範囲を、上下左右にその幅と高さの `ratio` 倍ずつ広げる（地図の印を立てる範囲・`PhotoMap`）。
 *
 * 緯度は ±90 で止める。経度の幅が 360 度に届けば世界全部（`west -180 / east 180`）。日付変更線をまたぐ範囲
 * （`west > east`）もそのまま広げ、`normalizeBounds` で ±180 に畳む
 */
export function expandBounds(b: MapBounds, ratio: number): MapBounds {
    const n = normalizeBounds(b);
    const latPad = (n.north - n.south) * ratio;
    const lngSpan = n.west <= n.east ? n.east - n.west : n.east + 360 - n.west;
    const lngPad = lngSpan * ratio;
    const south = Math.max(-90, n.south - latPad);
    const north = Math.min(90, n.north + latPad);
    if (lngSpan + lngPad * 2 >= 360) return { south, west: -180, north, east: 180 };
    return normalizeBounds({ south, west: n.west - lngPad, north, east: n.west + lngSpan + lngPad });
}

/** 表示範囲に入っている写真だけ */
export function photosInBounds<T extends WithCoords>(photos: readonly T[], b: MapBounds | null): T[] {
    if (!b) return [...photos];
    return photos.filter((p) => isInBounds(p.coords, b));
}


/** 地図に立てる公式スポット（`SpotPin` のうち絞り込みが読むところ。循環 import を避けて再掲） */
type MapSpotLike = { slug: string; name: string; region: string; lat: number; lng: number };

/**
 * **公式スポットを、写真と同じ語と範囲で絞る**（2026-09-30 のレビュー）。
 *
 * 以前は語と「このエリアを検索」が写真だけに効き、スポットの一覧とピンは
 * 全件（1,079件）のまま残っていた——「銀山温泉」と打っても、地図は全国のピンで埋まる。
 *
 *   - **語**: 名前と地域（県・市、海外は国）。正規化は撮影スポットの名前の突き合わせと同じ
 *     （`normalizeSpotName`・全角半角・空白・括弧の揺れを落とす）
 *   - **カテゴリ**: 効かせない。チップは**写真の分類**（風景・建物…）で、台帳の分類（温泉街・神社…）とは
 *     別の持ち物。絞るのは写真だけにして、スポットは残す（iOS と同じ・journey.photo-ios#876）
 *   - **範囲**: 写真と同じ `isInBounds`
 */
export function filterMapSpots<T extends MapSpotLike>(
    spots: readonly T[],
    {
        query = "", area = null as MapBounds | null,
        /** 名前の索引（`searchSpotRows`）で当たった綴り。読み・英語名・別名でも当てるため（届く前は無し） */
        indexMatches = null as ReadonlySet<string> | null,
    } = {},
): T[] {
    const q = normalizeSpotName(query);
    return spots.filter((s) => {
        const hit = !q || normalizeSpotName(s.name).includes(q) || normalizeSpotName(s.region).includes(q)
            || !!indexMatches?.has(s.slug);
        return hit && (!area || isInBounds({ lat: s.lat, lng: s.lng }, area));
    });
}

/** 地図がいま見ている所（中心と範囲）。一覧の並びに使う */
export type MapViewport = { center: { lat: number; lng: number }; bounds: MapBounds };

/**
 * **一覧を、地図の見えている範囲の中を近い順に並べる**（2026-12-02 owner「左の一覧はあいうえお順ではなく、
 * 見えている範囲の中を近い順に」）。
 *
 * 見えている範囲の中のものを先に、中心から近い順。範囲の外のものは消さずに後ろへ（近い順）——消すと件数の行
 * （「位置情報のある写真 N枚」）と一覧の数が合わなくなり、地図を操作できない人の経路も細る。
 * 地図をまだ作っていない（`viewport` が無い）間は渡された順のまま。距離は経度を緯度で縮めた近似で足りる
 * （並べるだけ。日付変更線は回り込んで測る）
 */
export function sortByViewport<T>(items: readonly T[], at: (item: T) => { lat: number; lng: number }, viewport: MapViewport | null): T[] {
    if (!viewport) return [...items];
    const { lat: cLat, lng: cLng } = viewport.center;
    const k = Math.cos((cLat * Math.PI) / 180);
    const keyed = items.map((item, i) => {
        const p = at(item);
        let dLng = Math.abs(p.lng - cLng) % 360;
        if (dLng > 180) dLng = 360 - dLng;
        const d = (p.lat - cLat) ** 2 + (dLng * k) ** 2;
        return { item, i, inView: isInBounds(p, viewport.bounds), d: Number.isFinite(d) ? d : Infinity };
    });
    keyed.sort((a, b) => (Number(b.inView) - Number(a.inView)) || (a.d - b.d) || (a.i - b.i));
    return keyed.map((x) => x.item);
}

/** 下の控えの鍵（`MapPageClient` の同じ名前の値と同じ。「探す」の0件から語を渡すのに使う） */
export const MAP_FILTER_KEY = "photo-map:filter";

/** 地図の画面で選んでいるもの（戻ったときに戻す控え・`useReturnState`）。地図の見ている所そのものは `mapView.ts` が控える */
export type MapFilterState = {
    query: string;
    category: string;
    view: "map" | "list";
    /** 一覧のどちらのタブか */
    tab: "spots" | "photos";
    area: MapBounds | null;
    /** 一覧の並び（見えている範囲の中を近い順）を、地図を作る前から同じにする */
    viewport: MapViewport | null;
};

const finite = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

function parseBounds(v: unknown): MapBounds | null {
    const b = v as Partial<MapBounds> | null | undefined;
    return b && finite(b.south) && finite(b.west) && finite(b.north) && finite(b.east)
        ? { south: b.south, west: b.west, north: b.north, east: b.east }
        : null;
}

/** 控えを読む。**形の合わない項目は既定に倒す**（`sessionStorage` の中身は前の版のものかもしれない） */
export function parseMapFilterState(raw: unknown): MapFilterState | null {
    if (!raw || typeof raw !== "object") return null;
    const o = raw as Record<string, unknown>;
    const vp = o.viewport as { center?: { lat?: unknown; lng?: unknown }; bounds?: unknown } | null | undefined;
    const bounds = parseBounds(vp?.bounds);
    const lat = vp?.center?.lat;
    const lng = vp?.center?.lng;
    return {
        query: typeof o.query === "string" ? o.query : "",
        category: typeof o.category === "string" && o.category ? o.category : "all",
        view: o.view === "list" ? "list" : "map",
        tab: o.tab === "photos" ? "photos" : "spots",
        area: parseBounds(o.area),
        viewport: bounds && finite(lat) && finite(lng) ? { center: { lat, lng }, bounds } : null,
    };
}
