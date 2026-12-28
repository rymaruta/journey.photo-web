import type { SpotPin } from "../data/spotLink";

/**
 * **地図の印を運ぶ形**（`/app/data/map-pins.json`・2026-12-28 owner「Appleの地図が重い」）。
 *
 * 以前は全部（1万か所あまり）を `/map` の HTML に入れていて、頁が 1.7MB あった。電話はそれを読み終わるまで
 * 頁の用意が終わらず、地図を作り始めるのも遅れていた。印は別のファイルで取り、同じ地域の名前は1回だけ書く。
 */
export type PackedPins = {
    /** 地域の名前（行は番号で指す） */
    regions: string[];
    /** [スラッグ, 名前, 地域の番号, 緯度, 経度, 印（1: 小さい写真がある、2: 下書き）] */
    pins: [string, string, number, number, number, number][];
};

/** 地図の印のファイル。取る側（`useSpotPins`）、先に読ませる側（頁）、`public/sw.js` の `MAP_PINS_URL` で同じ */
export const MAP_PINS_URL = "/app/data/map-pins.json";

const THUMB = 1;
const DRAFT = 2;

export function packPins(pins: readonly SpotPin[]): PackedPins {
    const at = new Map<string, number>();
    const rows = pins.map((p): PackedPins["pins"][number] => {
        let r = at.get(p.region);
        if (r === undefined) { r = at.size; at.set(p.region, r); }
        return [p.slug, p.name, r, p.lat, p.lng, (p.thumb ? THUMB : 0) | (p.draft ? DRAFT : 0)];
    });
    return { regions: [...at.keys()], pins: rows };
}

/** 形が違えば null（読めなかったものとして扱う） */
export function unpackPins(raw: unknown): SpotPin[] | null {
    const d = raw as Partial<PackedPins> | null;
    if (!d || !Array.isArray(d.regions) || !Array.isArray(d.pins)) return null;
    const out: SpotPin[] = [];
    for (const row of d.pins) {
        if (!Array.isArray(row)) return null;
        const [slug, name, region, lat, lng, flags] = row;
        if (typeof slug !== "string" || typeof name !== "string" || !Number.isFinite(lat) || !Number.isFinite(lng)) return null;
        out.push({
            slug, name, region: d.regions[region] ?? "", lat, lng,
            ...(flags & DRAFT ? { draft: true as const } : {}), ...(flags & THUMB ? { thumb: true as const } : {}),
        });
    }
    return out;
}
