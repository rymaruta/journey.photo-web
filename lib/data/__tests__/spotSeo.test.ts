import { describe, it, expect } from "vitest";
import { SPOTS, type Spot } from "../spots";
import { spotAreaOf } from "../spotLink";
import { spotBreadcrumb, spotStructuredData, spotSameAs, sameAreaSpots, sameAreaLabel, spotPageUrl, handPickedNearby, nearbySpotsForSpot, SPOT_NEARBY_SPOTS, SPOT_NEARBY_SPOTS_KM } from "../spotSeo";
import { isPublished, visibleSpots } from "../../utils/spotGuide";
import { distanceLabel } from "../../utils/journey";
import { siteConfig } from "../../utils/seo";

/**
 * 公式撮影地ガイドを検索に読ませる形（構造化データ・パンくず・同じ県の導線）。
 * 本物の台帳（`content/spots.json`）で確かめる——作り物だと、公開の門
 * （`publishBlockers`）を通る行を作る手間で肝心の判断がぼやける。
 */

const bySlug = (slug: string): Spot => {
    const s = SPOTS.find((x) => x.slug === slug);
    if (!s) throw new Error(`台帳に ${slug} が無い（テストの前提が崩れた）`);
    return s;
};

const km = (a: { lat: number; lng: number }, b: { lat: number; lng: number }) => {
    const rad = Math.PI / 180;
    const h = Math.sin(((b.lat - a.lat) * rad) / 2) ** 2
        + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(((b.lng - a.lng) * rad) / 2) ** 2;
    return 2 * 6371 * Math.asin(Math.sqrt(h));
};

describe("spotStructuredData", () => {
    it("観光地として名前・URL・画像・住所を書く（座標は書かない）", () => {
        const ginzan = bySlug("ginzan-onsen");
        const data = spotStructuredData(ginzan, { image: "https://example.com/a.jpg" });
        expect(data["@type"]).toBe("TouristAttraction");
        expect(data.name).toBe(ginzan.name);
        expect(data.url).toBe(`${siteConfig.url}/spots/ginzan-onsen`);
        expect(data.image).toBe("https://example.com/a.jpg");
        // 座標は約1km に丸めてあるので書かない（画面も「位置はおおよそ」と断っている）
        expect(data).not.toHaveProperty("geo");
        expect(data.address).toMatchObject({ "@type": "PostalAddress", addressCountry: "JP", addressRegion: "山形県" });
    });

    it("台帳に無い項目は書かない（空で出さない）", () => {
        const bare = {
            ...bySlug("ginzan-onsen"), summary: undefined, nameEn: undefined, coords: undefined, region: undefined,
            aiCheck: undefined, officialWebsiteUrl: undefined,
        };
        const data = spotStructuredData(bare);
        for (const key of ["description", "alternateName", "image", "address", "sameAs"]) {
            expect(data, key).not.toHaveProperty(key);
        }
    });

    it("作例（Wikimedia Commons）があれば ImageObject で足す（作者・ライセンス・出典つき・代表写真が先頭）", () => {
        const ginzan = bySlug("ginzan-onsen");
        const sample = {
            src: "https://upload.wikimedia.org/wikipedia/commons/thumb/a/ab/A.jpg/1280px-A.jpg", width: 1280, height: 853,
            author: "撮った人", license: "CC BY 2.0", licenseUrl: "https://creativecommons.org/licenses/by/2.0",
            sourceUrl: "https://commons.wikimedia.org/wiki/File:A.jpg", title: "A",
        };
        const data = spotStructuredData(ginzan, { image: "https://example.com/a.jpg", samples: [sample] });
        expect(data.image).toEqual(["https://example.com/a.jpg", expect.objectContaining({
            "@type": "ImageObject", contentUrl: sample.src,
            name: "A",
            creator: { "@type": "Person", name: "撮った人" },
            license: sample.licenseUrl, acquireLicensePage: sample.sourceUrl,
            creditText: "撮った人 / CC BY 2.0 / Wikimedia Commons",
        })]);
        // 代表写真が無くても作例だけで書ける。作例が無ければ今までどおり（文字列か、無し）
        expect(spotStructuredData(ginzan, { samples: [sample] }).image).toHaveLength(1);
        expect(spotStructuredData(ginzan, { image: "https://example.com/a.jpg", samples: [] }).image).toBe("https://example.com/a.jpg");
    });

    it("同じ場所を指す外部の頁（Wikipedia・Wikidata・公式サイト）を sameAs に書く（台帳の全行・出典と公式サイトから導いたものと一致）", () => {
        const all = SPOTS.filter((s) => isPublished(s));
        let withSameAs = 0;
        for (const s of all) {
            const data = spotStructuredData(s);
            const expected = [
                ...(s.aiCheck?.sources ?? []).map((x) => x.url).filter((u) => /^https:\/\/([a-z-]+\.)?(wikipedia|wikidata)\.org\//.test(u)),
                ...(s.officialWebsiteUrl?.startsWith("https://") ? [s.officialWebsiteUrl] : []),
            ];
            const uniq = [...new Set(expected)];
            if (uniq.length === 0) {
                expect(data, s.slug).not.toHaveProperty("sameAs");
                continue;
            }
            withSameAs++;
            expect(data.sameAs, s.slug).toEqual(uniq);
            for (const u of data.sameAs as string[]) expect(u, s.slug).toMatch(/^https:\/\//);
        }
        // 見張り: 照合済みの大半に付く（付かなくなったら出典の形が変わった）
        expect(withSameAs, "sameAs の付く行").toBeGreaterThan(all.length * 0.8);
    });

    it("sameAs に自治体の案内など場所そのものでない出典は結ばない・http の公式サイトは結ばない", () => {
        const spot = {
            aiCheck: {
                checkedAt: "2026-11-14", delegatedBy: "x",
                sources: [
                    { url: "https://ja.wikipedia.org/wiki/%E3%83%86%E3%82%B9%E3%83%88", title: "Wikipedia" },
                    { url: "https://www.wikidata.org/wiki/Q1", title: "Wikidata" },
                    { url: "https://www.city.example.lg.jp/kanko/", title: "自治体の案内" },
                    { url: "https://ja.wikipedia.org/wiki/%E3%83%86%E3%82%B9%E3%83%88", title: "重複" },
                ],
            },
            officialWebsiteUrl: "http://example.com/",
        };
        expect(spotSameAs(spot)).toEqual([
            "https://ja.wikipedia.org/wiki/%E3%83%86%E3%82%B9%E3%83%88",
            "https://www.wikidata.org/wiki/Q1",
        ]);
        expect(spotSameAs({})).toEqual([]);
    });

    it("海外は国を ISO の2文字で書く（国しか無い行でも住所が空にならない）", () => {
        const v = bySlug("chateau-de-versailles");
        expect(spotStructuredData(v).address).toMatchObject({ addressCountry: "FR" });
        const countryOnly = { ...v, region: { country: v.region!.country } };
        expect(spotStructuredData(countryOnly).address).toEqual({ "@type": "PostalAddress", addressCountry: "FR" });
    });

    /** 2026-11-25: 本番の海外 60 頁中 19 頁が「アメリカ」など日本語の国名だった。公開の行を全部見る */
    it("🔴 公開のスポットの addressCountry はすべて ISO 3166-1 の2文字（大文字）", () => {
        const bad: string[] = [];
        let overseas = 0;
        for (const s of SPOTS.filter(isPublished)) {
            if (!s.region?.country) continue;
            const addr = spotStructuredData(s).address as { addressCountry?: string } | undefined;
            if (s.region.country !== "日本") overseas++;
            if (!/^[A-Z]{2}$/.test(addr?.addressCountry ?? "")) bad.push(`${s.slug}: ${s.region.country} → ${addr?.addressCountry}`);
        }
        expect(overseas).toBeGreaterThan(0);
        expect(bad).toEqual([]);
    });

    it("アメリカは US、韓国は KR、表に無い国は書かない", () => {
        const v = bySlug("chateau-de-versailles");
        const at = (country: string) => (spotStructuredData({ ...v, region: { country } }).address as { addressCountry?: string } | undefined)?.addressCountry;
        expect(at("アメリカ")).toBe("US");
        expect(at("韓国")).toBe("KR");
        expect(at("日本")).toBe("JP");
        expect(at("どこにも無い国")).toBeUndefined();
    });
});

describe("spotBreadcrumb", () => {
    it("ホーム ＞ 観光スポット ＞ 県 ＞ スポット", () => {
        const ginzan = bySlug("ginzan-onsen");
        const crumbs = spotBreadcrumb(ginzan, spotAreaOf(ginzan));
        expect(crumbs.map((c) => c.name)).toEqual(["ホーム", "観光スポット", "山形県", ginzan.name]);
        expect(crumbs[2].url).toBe(`${siteConfig.url}/spots/area/yamagata`);
        expect(crumbs[3].url).toBe(spotPageUrl(ginzan));
    });

    it("県が引けなければ県の段を飛ばす（在らないページを指さない）", () => {
        const ginzan = bySlug("ginzan-onsen");
        expect(spotBreadcrumb(ginzan, null).map((c) => c.name)).toEqual(["ホーム", "観光スポット", ginzan.name]);
    });
});

describe("sameAreaSpots", () => {
    it("同じ県の、人が確かめたほかのスポットを近い順に6件まで", () => {
        const ginzan = bySlug("ginzan-onsen");
        const list = sameAreaSpots(ginzan);
        expect(list.length).toBeGreaterThan(0);
        expect(list.length).toBeLessThanOrEqual(6);
        const spots = list.map((x) => bySlug(x.slug));
        expect(spots.every((s) => s.region?.prefecture === "山形県")).toBe(true);
        expect(spots.every(isPublished)).toBe(true);
        expect(spots.some((s) => s.spotId === ginzan.spotId)).toBe(false);
        const d = spots.map((s) => km(ginzan.coords!, s.coords!));
        expect(d).toEqual([...d].sort((a, b) => a - b));
        // 画面の「約◯km」に使う距離を一緒に返す（並べた距離と同じ値）
        // 見せる桁に丸めて渡す——**言い方は丸める前と同じ**（2回丸めで変わった）
        list.forEach((x, i) => expect(distanceLabel(x.km!, true), x.slug).toBe(distanceLabel(d[i], true)));
    });

    it("近い順に選ぶ（名前の順ではない）: 選ばれなかった同じ県のスポットは、選んだどれより遠い", () => {
        const ginzan = bySlug("ginzan-onsen");
        const chosen = new Set(sameAreaSpots(ginzan).map((x) => x.slug));
        const farthest = Math.max(...[...chosen].map((slug) => km(ginzan.coords!, bySlug(slug).coords!)));
        const picked = new Set(ginzan.nearbySpotIds ?? []);
        const rest = SPOTS.filter((s) => isPublished(s) && s.region?.prefecture === "山形県"
            && s.spotId !== ginzan.spotId && !picked.has(s.spotId) && !chosen.has(s.slug) && s.coords);
        for (const s of rest) expect(km(ginzan.coords!, s.coords!)).toBeGreaterThanOrEqual(farthest);
    });

    it("手で選んだ近くのスポットとは重ねない", () => {
        const ginzan = bySlug("ginzan-onsen");
        const first = sameAreaSpots(ginzan)[0];
        const withPick = { ...ginzan, nearbySpotIds: [bySlug(first.slug).spotId] };
        expect(sameAreaSpots(withPick).map((x) => x.slug)).not.toContain(first.slug);
    });

    it("海外は同じ国だけ（海外の区画は1つにまとまっているため）", () => {
        const v = bySlug("chateau-de-versailles");
        const spots = sameAreaSpots(v, SPOTS, 1000).map((x) => bySlug(x.slug));
        expect(spots.length).toBeGreaterThan(0);
        expect(spots.every((s) => s.region?.country === v.region!.country)).toBe(true);
    });
});

describe("sameAreaLabel", () => {
    it("国内は県名・海外は国名", () => {
        const ginzan = bySlug("ginzan-onsen");
        const v = bySlug("chateau-de-versailles");
        expect(sameAreaLabel(ginzan, spotAreaOf(ginzan))).toBe("山形県");
        expect(sameAreaLabel(v, spotAreaOf(v))).toBe(v.region!.country);
        expect(spotAreaOf(v)?.slug).toBe("overseas");
    });
});

// 観光スポットの頁の「近くの観光スポット」（2026-12-16・デザインの板 頁25 の案5「近くでつなぐ」）
describe("nearbySpotsForSpot", () => {
    it("金閣寺: 公開済みのほかのスポットを近い順に5件まで・10km の内・距離つき・自分は入れない", () => {
        const k = bySlug("kinkakuji");
        const rows = nearbySpotsForSpot(k);
        expect(rows.length).toBeGreaterThan(0);
        expect(rows.length).toBeLessThanOrEqual(SPOT_NEARBY_SPOTS);
        const spots = rows.map((r) => bySlug(r.slug));
        expect(spots.some((s) => s.spotId === k.spotId)).toBe(false);
        expect(spots.every(isPublished)).toBe(true);
        const d = spots.map((s) => km(k.coords!, s.coords!));
        expect(d).toEqual([...d].sort((a, b) => a - b));
        expect(d.every((x) => x <= SPOT_NEARBY_SPOTS_KM)).toBe(true);
        rows.forEach((r, i) => expect(distanceLabel(r.km!, true), r.slug).toBe(distanceLabel(d[i], true)));
        // となりの龍安寺（約1.4km）が入る（同じ県の6件には入らないことがあった）
        expect(rows.map((r) => r.slug)).toContain("ryoanji");
    });

    it("選ばれなかった公開済みのスポットは、選んだどれより遠い（県の境は見ない）", () => {
        const k = bySlug("kinkakuji");
        const chosen = new Set(nearbySpotsForSpot(k).map((r) => r.slug));
        const farthest = Math.max(...[...chosen].map((slug) => km(k.coords!, bySlug(slug).coords!)));
        const rest = visibleSpots(SPOTS).filter((s) => isPublished(s) && s.coords && s.spotId !== k.spotId && !chosen.has(s.slug));
        for (const s of rest) expect(km(k.coords!, s.coords!), s.slug).toBeGreaterThanOrEqual(farthest);
    });

    it("県の境をまたいで拾う（となりの県でも近ければ出す）", () => {
        const pub = visibleSpots(SPOTS).filter((s) => isPublished(s) && s.coords && s.region?.country === "日本");
        const a = pub[0];
        const other = pub.find((s) => s.region?.prefecture && s.region.prefecture !== a.region?.prefecture)!;
        // 別の県のスポットを、a と同じ座標に置いた台帳で確かめる
        const near = { ...other, coords: { ...a.coords! } } as Spot;
        const spots = [...SPOTS.filter((s) => s.spotId !== other.spotId), near];
        expect(nearbySpotsForSpot(a, spots).map((r) => r.slug)).toContain(other.slug);
    });

    it("手で選んだものを先に、残りを近い順で足す（重ねない）", () => {
        const k = bySlug("kinkakuji");
        const auto = nearbySpotsForSpot(k);
        const last = auto[auto.length - 1];
        const rows = nearbySpotsForSpot({ ...k, nearbySpotIds: [bySlug(last.slug).spotId] } as Spot);
        expect(rows[0].slug).toBe(last.slug);
        expect(rows.filter((r) => r.slug === last.slug)).toHaveLength(1);
        expect(rows.length).toBe(auto.length);
    });

    it("座標が無ければ手で選んだものだけ", () => {
        const k = bySlug("kinkakuji");
        expect(nearbySpotsForSpot({ ...k, coords: undefined } as Spot)).toEqual([]);
    });

    it("同じ県の一覧は、近くの観光スポットに出したものを重ねない", () => {
        const k = bySlug("kinkakuji");
        const nearby = new Set(nearbySpotsForSpot(k).map((r) => r.slug));
        const same = sameAreaSpots(k, SPOTS, 6, nearby).map((r) => r.slug);
        expect(same.length).toBeGreaterThan(0);
        expect(same.filter((slug) => nearby.has(slug))).toEqual([]);
    });
});

// 手で選んだ「近くの撮影スポット」（台帳ではまだ0件だが、書かれたら出る経路）
describe("handPickedNearby", () => {
    const pub = SPOTS.filter(isPublished).filter((s) => s.coords);
    const [a, b, c] = pub;
    it("書かれた順のまま、距離を付けて返す・下書きと在らない id は落とす", () => {
        // 画面に出せない下書き（`visibleSpots` が落とす）
        const draft = { ...b, spotId: "sp_draft_x", slug: "draft-x", status: "review" } as Spot;
        const here = { ...a, nearbySpotIds: [c.spotId, "sp_does_not_exist", draft.spotId, b.spotId] } as Spot;
        const rows = handPickedNearby(here, [...SPOTS, draft]);
        expect(rows.map((r) => r.slug)).toEqual([c.slug, b.slug]);
        expect(distanceLabel(rows[0].km!, true)).toBe(distanceLabel(km(a.coords!, c.coords!), true));
        expect(distanceLabel(rows[1].km!, true)).toBe(distanceLabel(km(a.coords!, b.coords!), true));
    });
    it("座標が無ければ距離を付けない", () => {
        const here = { ...a, coords: undefined, nearbySpotIds: [b.spotId] } as Spot;
        expect(handPickedNearby(here)[0]).not.toHaveProperty("km");
    });
    it("書かれていなければ空", () => {
        expect(handPickedNearby({ ...a, nearbySpotIds: undefined } as Spot)).toEqual([]);
    });
});

// 🔴 **実データ全部で、画面の「約◯km」が丸める前と同じ言い方か。** 2桁に丸めてから画面で
// もう一度丸めていた回は、6,386 行中 98 行で数字が変わっていた（6.445km →「約6.5km」）。
// 違ってよいのは 9.95〜10km（「約10.0km」→「約10km」）だけ
it("実データの同じ県の一覧すべてで、距離の言い方が丸める前と同じ（9.95〜10km を除く）", () => {
    const bad: string[] = [];
    let rows = 0;
    for (const s of visibleSpots(SPOTS).filter((x) => isPublished(x) && x.coords)) {
        for (const r of sameAreaSpots(s)) {
            if (r.km === undefined) continue;
            rows++;
            const raw = km(s.coords!, bySlug(r.slug).coords!);
            if (raw > 9.95 && raw < 10) continue;
            if (distanceLabel(r.km, true) !== distanceLabel(raw, true)) bad.push(`${s.slug}→${r.slug} ${raw}`);
        }
    }
    expect(rows).toBeGreaterThan(1000);
    expect(bad).toEqual([]);
    // 2026-11-09 判断: 約 6,400 行を総当たりするので、混んだ CI で既定の 5 秒を超えて Deploy Site を止めた
    // （run 42580101580）。単独では 1 秒台で通る。中身は緩めず、上限だけ延ばす
}, 30_000);
