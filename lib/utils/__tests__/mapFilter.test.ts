import { describe, it, expect } from "vitest";
import type { Photo } from "@/lib/data/photos";
import {
    expandBounds,
    sortByViewport,
    matchesMapQuery,
    mapCategories,
    matchesMapCategory,
    filterMapPhotos,
    isInBounds,
    normalizeBounds,
    photosInBounds,
} from "@/lib/utils/mapFilter";

const p = (id: string, extra: Partial<Photo> = {}): Photo => ({
    id, src: `https://cdn/${id}.jpg`, userId: "u1", published: true,
    createdAt: "2026-01-01T00:00:00.000Z", ...extra,
} as Photo);

describe("matchesMapQuery", () => {
    it("空の語は全部通す（絞り込みを始めていない状態）", () => {
        expect(matchesMapQuery(p("a", { location: "パリ" }), "")).toBe(true);
        expect(matchesMapQuery(p("a", { location: "パリ" }), "   ")).toBe(true);
    });

    it("撮影地に当たる", () => {
        expect(matchesMapQuery(p("a", { location: "パリ, フランス" }), "パリ")).toBe(true);
        expect(matchesMapQuery(p("a", { location: "パリ, フランス" }), "ベルリン")).toBe(false);
    });

    it("題にも当たる（ja / en のどちらでも）", () => {
        const photo = p("a", { title: { ja: "雲海", en: "Sea of clouds" } });
        expect(matchesMapQuery(photo, "雲海")).toBe(true);
        expect(matchesMapQuery(photo, "clouds")).toBe(true);
    });

    it("大文字小文字は区別しない", () => {
        expect(matchesMapQuery(p("a", { location: "Helsinki" }), "HELSINKI")).toBe(true);
    });

    // 集約ページの404救済は `/location/<スラッグ>` を検索に振り替える。
    // スラッグは空白がハイフンなので、生の includes だけだと必ず0件になる。
    it("ハイフンで繋いだスラッグでも当たる", () => {
        expect(matchesMapQuery(p("a", { location: "フランス ヴェルサイユ" }), "フランス-ヴェルサイユ")).toBe(true);
    });

    // `includes("")` は常に真。スラッグが空に落ちる語で全件一致にしない
    it("スラッグが空に落ちる語で全件一致にしない", () => {
        expect(matchesMapQuery(p("a", { location: "パリ" }), "###")).toBe(false);
        expect(matchesMapQuery(p("a", { location: "パリ" }), "-")).toBe(false);
    });

    // **説明・タグは当てない。** 地図の欄は場所を探す欄で、説明に地名が
    // 出てくるだけの写真を「そこで撮れる」と読ませない
    it("説明文やタグには当てない", () => {
        const photo = p("a", {
            location: "札幌",
            description: "パリで見た景色を思い出した",
            tags: ["paris"],
        });
        expect(matchesMapQuery(photo, "パリ")).toBe(false);
        expect(matchesMapQuery(photo, "paris")).toBe(false);
    });
});

describe("mapCategories", () => {
    it("多い順に返し、別名は同じスラッグに畳む", () => {
        const photos = [
            p("a", { category: "風景" }), p("b", { category: "landscape" }),
            p("c", { category: "建築" }), p("d", { category: "建物" }), p("e", { category: "建築" }),
        ];
        expect(mapCategories(photos)).toEqual([
            { slug: "architecture", count: 3 },
            { slug: "landscape", count: 2 },
        ]);
    });

    it("カテゴリの無い写真は数えない", () => {
        expect(mapCategories([p("a"), p("b", { category: "  " })])).toEqual([]);
    });

    it("同数なら slug の順（入力順で並びが変わらない）", () => {
        const a = mapCategories([p("1", { category: "nature" }), p("2", { category: "animal" })]);
        const b = mapCategories([p("1", { category: "animal" }), p("2", { category: "nature" })]);
        expect(a).toEqual(b);
        expect(a.map((c) => c.slug)).toEqual(["animal", "nature"]);
    });
});

describe("matchesMapCategory", () => {
    it("`all` と空は全部通す", () => {
        expect(matchesMapCategory(p("a", { category: "風景" }), "all")).toBe(true);
        expect(matchesMapCategory(p("a", { category: "風景" }), "")).toBe(true);
    });
    it("別名で保存された写真も同じチップで拾う", () => {
        expect(matchesMapCategory(p("a", { category: "建物" }), "architecture")).toBe(true);
        expect(matchesMapCategory(p("a", { category: "建築" }), "architecture")).toBe(true);
        expect(matchesMapCategory(p("a", { category: "風景" }), "architecture")).toBe(false);
    });
});

describe("filterMapPhotos", () => {
    it("語とチップの両方を通す（AND）", () => {
        const photos = [
            p("a", { location: "パリ", category: "建築" }),
            p("b", { location: "パリ", category: "風景" }),
            p("c", { location: "京都", category: "建築" }),
        ];
        expect(filterMapPhotos(photos, { query: "パリ", category: "architecture" }).map((x) => x.id))
            .toEqual(["a"]);
    });
    it("既定では何も落とさない", () => {
        const photos = [p("a"), p("b")];
        expect(filterMapPhotos(photos).map((x) => x.id)).toEqual(["a", "b"]);
    });
});

describe("isInBounds", () => {
    const b = { south: 35, west: 139, north: 36, east: 140 };
    it("中は真、外は偽", () => {
        expect(isInBounds({ lat: 35.5, lng: 139.5 }, b)).toBe(true);
        expect(isInBounds({ lat: 34.9, lng: 139.5 }, b)).toBe(false);
        expect(isInBounds({ lat: 35.5, lng: 141 }, b)).toBe(false);
    });
    it("辺の上は中に数える", () => {
        expect(isInBounds({ lat: 35, lng: 139 }, b)).toBe(true);
        expect(isInBounds({ lat: 36, lng: 140 }, b)).toBe(true);
    });
    // `worldCopyJump` で中心が ±180 を越えると west > east になる
    it("日付変更線をまたぐ範囲でも数えられる", () => {
        const across = { south: -10, west: 170, north: 10, east: -170 };
        expect(isInBounds({ lat: 0, lng: 179 }, across)).toBe(true);
        expect(isInBounds({ lat: 0, lng: -179 }, across)).toBe(true);
        expect(isInBounds({ lat: 0, lng: 0 }, across)).toBe(false);
    });
    it("南北が入れ替わって渡されても壊れない", () => {
        expect(isInBounds({ lat: 35.5, lng: 139.5 }, { south: 36, west: 139, north: 35, east: 140 })).toBe(true);
    });
    it("有限でない座標は外", () => {
        expect(isInBounds({ lat: NaN, lng: 139.5 }, b)).toBe(false);
    });
});

describe("photosInBounds", () => {
    const photos = [
        { id: "a", coords: { lat: 35.5, lng: 139.5 } },
        { id: "b", coords: { lat: 10, lng: 10 } },
    ];
    it("範囲が無ければ全部（「このエリアを検索」を押す前）", () => {
        expect(photosInBounds(photos, null).map((x) => x.id)).toEqual(["a", "b"]);
    });
    it("範囲の中だけ残す", () => {
        expect(photosInBounds(photos, { south: 35, west: 139, north: 36, east: 140 }).map((x) => x.id))
            .toEqual(["a"]);
    });
});

// **地図は経度を ±180 に丸めない。** 世界を跨ぐと
// `west=169 / east=189` のような値が返る。そのまま `isInBounds` に渡すと
// `west <= east` の枝に入り、日付変更線の west 寄りの写真が落ちる
// ——太平洋を見ているときだけ 0 件になる
describe("normalizeBounds", () => {
    it("普通の範囲はそのまま", () => {
        expect(normalizeBounds({ south: 35, west: 139, north: 36, east: 140 }))
            .toEqual({ south: 35, west: 139, north: 36, east: 140 });
    });

    it("180 を越えた east を畳み、またいでいる形（west > east）に直す", () => {
        const b = normalizeBounds({ south: -10, west: 169, north: 10, east: 189 });
        expect(b.west).toBe(169);
        expect(b.east).toBeCloseTo(-171, 6);
        // 畳んだあとは `isInBounds` のまたぎの枝で拾える
        expect(isInBounds({ lat: 0, lng: 175 }, b)).toBe(true);
        expect(isInBounds({ lat: 0, lng: -175 }, b)).toBe(true);
        expect(isInBounds({ lat: 0, lng: 0 }, b)).toBe(false);
    });

    it("-180 を下回った west も畳む", () => {
        const b = normalizeBounds({ south: -10, west: -189, north: 10, east: -171 });
        expect(b.west).toBeCloseTo(171, 6);
        expect(isInBounds({ lat: 0, lng: 178 }, b)).toBe(true);
    });

    it("幅が 360 度以上なら世界全部", () => {
        expect(normalizeBounds({ south: -85, west: -200, north: 85, east: 200 }))
            .toEqual({ south: -85, west: -180, north: 85, east: 180 });
    });

    it("南北が入れ替わっていても直す", () => {
        expect(normalizeBounds({ south: 36, west: 139, north: 35, east: 140 }))
            .toMatchObject({ south: 35, north: 36 });
    });

    it("読めない値なら世界全部に倒す（0件にしない）", () => {
        expect(normalizeBounds({ south: 0, west: Number.NaN, north: 1, east: 10 }))
            .toEqual({ south: 0, west: -180, north: 1, east: 180 });
    });
});

// 2026-12-02 owner「左の一覧はあいうえお順ではなく、見えている範囲の中を近い順に」
describe("sortByViewport（一覧を地図の近い順に）", () => {
    const at = (p: { lat: number; lng: number }) => p;
    const tokyo = { name: "東京", lat: 35.68, lng: 139.76 };
    const yokohama = { name: "横浜", lat: 35.44, lng: 139.64 };
    const osaka = { name: "大阪", lat: 34.69, lng: 135.5 };
    const sapporo = { name: "札幌", lat: 43.06, lng: 141.35 };
    const vp = { center: { lat: 35.6, lng: 139.7 }, bounds: { south: 34, west: 134, north: 37, east: 141 } };

    it("見えている範囲の中を近い順、外は後ろ（消さない）", () => {
        expect(sortByViewport([sapporo, osaka, yokohama, tokyo], at, vp).map((x) => x.name)).toEqual(["東京", "横浜", "大阪", "札幌"]);
    });

    it("地図をまだ作っていなければ、渡された順のまま", () => {
        expect(sortByViewport([sapporo, osaka], at, null).map((x) => x.name)).toEqual(["札幌", "大阪"]);
    });

    it("日付変更線をまたいで近さを測る", () => {
        const fiji = { name: "フィジー", lat: -17, lng: 179 };
        const samoa = { name: "サモア", lat: -14, lng: -172 };
        const far = { name: "遠く", lat: -17, lng: 100 };
        const pacific = { center: { lat: -16, lng: -178 }, bounds: { south: -30, west: 170, north: 0, east: -160 } };
        expect(sortByViewport([far, samoa, fiji], at, pacific).map((x) => x.name)).toEqual(["フィジー", "サモア", "遠く"]);
    });
});

describe("expandBounds（地図の印を立てる範囲）", () => {
    it("上下左右に幅と高さの半分ずつ広げる", () => {
        expect(expandBounds({ south: 34, west: 135, north: 35, east: 136 }, 0.5))
            .toEqual({ south: 33.5, west: 134.5, north: 35.5, east: 136.5 });
    });
    it("緯度は ±90 で止める", () => {
        const b = expandBounds({ south: -80, west: 0, north: 80, east: 10 }, 0.5);
        expect(b.south).toBe(-90);
        expect(b.north).toBe(90);
    });
    it("広げて 360 度に届けば世界全部", () => {
        expect(expandBounds({ south: 0, west: -100, north: 10, east: 100 }, 0.5)).toMatchObject({ west: -180, east: 180 });
    });
    it("日付変更線をまたぐ範囲も広げる（west > east のまま）", () => {
        const b = expandBounds({ south: 0, west: 170, north: 10, east: -170 }, 0.5);
        expect(b).toEqual({ south: -5, west: 160, north: 15, east: -160 });
    });
    it("日付変更線の手前の範囲が広げてまたいだら、west > east に畳む", () => {
        const b = expandBounds({ south: 0, west: 160, north: 10, east: 176 }, 0.5);
        expect(b).toEqual({ south: -5, west: 152, north: 15, east: -176 });
    });
});
