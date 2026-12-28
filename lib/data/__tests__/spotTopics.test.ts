import { describe, it, expect } from "vitest";
import { SPOTS, type Spot, type SpotSeason } from "../spots";
import { peakSeasonsOf } from "../spotPeakMonths";
import { THEME_TEXT_TRIAL } from "../searchTextTrial";
import { visitFactsFor } from "../spotVisitFacts";
import {
    CATEGORY_SLUGS, REGION_SLUGS, MIN_TOPIC_SPOTS, MIN_INDEXABLE_COUNTRY, SEASONS,
    topicSpots, countryTopics, themeTopics, seasonTopics, cityTopics, seasonThemeTopics, momijiTopics, momijiView, hasSeasonKeyword, MOMIJI_TOP_CARDS,
    featureTopics, featureView, FEATURE_KEYS, FEATURES, type FeatureKey,
    countryView, themeView, seasonView, overseasView, cityView, seasonThemeView, cityLinksForPrefecture,
    topicStructuredData, topicTitle, topicMetadata, topicLinksForSpot, spotIndexTopics,
    homeSeasonalSpots, hasSeasonHighlight, seasonOfMonth, SEASON_TOP_CARDS, spotTopicSitemapEntries, themePath, seasonPath, areaIntro,
    themeBreakdown, THEME_TITLE_MAX, THEME_DESCRIPTION_MAX, TOPIC_OG_MIN_WIDTH,
    withPhotoWord, areaTitle, areaDescriptionLead, topicCards, type TopicCard,
} from "../spotTopics";
import { prefectureByName, OVERSEAS_SLUG } from "../prefectures";
import { siteConfig, INDEXABLE_ROBOTS } from "../../utils/seo";
import { titleWidth } from "../../utils/titleWidth";

/**
 * **撮影スポットの切り口の頁（国・テーマ・季節）**（2026-10-11）。
 * 本物の台帳で確かめる（`spotSeo.test.ts` と同じ理由）。作り物が要る所は、
 * 公開済みの行を写して項目だけ変える（公開の門を通る行を一から作らない）。
 */

const shown = topicSpots();
const inSeason = (s: Spot, season: SpotSeason) => peakSeasonsOf(s, visitFactsFor(s.slug)?.bestSeasons ?? []).has(season);
const jp = (s: Spot) => s.region?.country === "日本";

/** 公開済みの行を写して、鍵・綴りと指定の項目だけ変える */
let seq = 0;
function clone(base: Spot, patch: Partial<Spot>): Spot {
    seq++;
    return { ...base, spotId: `sp_test${String(seq).padStart(8, "0")}`, slug: `test-topic-${seq}`, ...patch };
}
const kyotoBase = shown.find((s) => s.region?.prefecture === "京都府")!;

describe("前提", () => {
    it("台帳に公開済みの行がある（無いとこのファイルの全部が素通りする）", () => {
        expect(shown.length).toBeGreaterThan(100);
        expect(kyotoBase).toBeTruthy();
    });
});

describe("カテゴリと地方の綴り", () => {
    it("頁になる件数のカテゴリは、全部 URL の綴りを持つ（表に無いと頁が黙って消える）", () => {
        // 表を使わずに数える: 県・地方・国の組で MIN_TOPIC_SPOTS 件以上になるカテゴリ
        const counts = new Map<string, number>();
        for (const s of shown) {
            const c = s.category?.trim();
            if (!c) continue;
            const pref = jp(s) ? prefectureByName(s.region?.prefecture) : null;
            const keys = jp(s) ? [pref?.name, pref?.region] : [s.region?.country];
            for (const k of keys) if (k) counts.set(`${c}|${k}`, (counts.get(`${c}|${k}`) ?? 0) + 1);
        }
        const needed = new Set([...counts].filter(([, n]) => n >= MIN_TOPIC_SPOTS).map(([k]) => k.split("|")[0]));
        const missing = [...needed].filter((c) => !CATEGORY_SLUGS[c]);
        expect(missing).toEqual([]);
        expect(needed.size).toBeGreaterThan(10);
    });

    it("綴りは重ならず、URL にそのまま使える形", () => {
        const slugs = Object.values(CATEGORY_SLUGS);
        expect(new Set(slugs).size).toBe(slugs.length);
        for (const s of [...slugs, ...Object.values(REGION_SLUGS)]) expect(s).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
    });
});

describe("テーマ（カテゴリ × 地域）", () => {
    const themes = themeTopics();

    it("どの頁も MIN_TOPIC_SPOTS 件以上・中身は全部そのカテゴリ（薄い頁を作らない）", () => {
        expect(themes.length).toBeGreaterThan(20);
        for (const t of themes) {
            expect(t.spots.length, themePath(t)).toBeGreaterThanOrEqual(MIN_TOPIC_SPOTS);
            for (const s of t.spots) expect(s.category).toBe(t.category);
        }
    });

    it("4件の組は頁にならず、5件で頁になる", () => {
        const four = Array.from({ length: 4 }, () => clone(kyotoBase, { category: "灯台" }));
        expect(themeTopics([...four]).some((t) => t.category === "灯台")).toBe(false);
        const five = [...four, clone(kyotoBase, { category: "灯台" })];
        const got = themeTopics(five).filter((t) => t.category === "灯台").map((t) => themePath(t));
        expect(got).toContain("/spots/theme/lighthouses/kyoto");
    });

    it("URL が重ならない（地方と県が同じ顔ぶれ＝北海道は地方の側を作らない）", () => {
        const paths = themes.map(themePath);
        expect(new Set(paths).size).toBe(paths.length);
        const hokkaido = Array.from({ length: 5 }, () => clone(shown.find((s) => s.region?.prefecture === "北海道")!, { category: "灯台" }));
        const got = themeTopics(hokkaido).map(themePath);
        expect(got).toEqual(["/spots/theme/lighthouses/hokkaido"]);
    });

    it("🔴 どの頁も同じスポットを2回数えない（北海道は県と地方の綴りが同じ）", () => {
        for (const t of themes) {
            const ids = t.spots.map((s) => s.spotId);
            expect(new Set(ids).size, themePath(t)).toBe(ids.length);
        }
        // 北海道の灯台が3件なら、県の頁も地方の頁も作らない（2回数えると6件になって頁ができていた）
        const base = shown.find((s) => s.region?.prefecture === "北海道")!;
        const three = Array.from({ length: 3 }, () => clone(base, { category: "灯台" }));
        expect(themeTopics(three).map(themePath)).toEqual([]);
        const five = [...three, clone(base, { category: "灯台" }), clone(base, { category: "灯台" })];
        const got = themeTopics(five);
        expect(got.map(themePath)).toEqual(["/spots/theme/lighthouses/hokkaido"]);
        expect(got[0].spots).toHaveLength(5);
        expect(got[0].place.kind).toBe("prefecture");
    });

    it("1県だけで埋まる地方の頁は作らない（京都府だけの近畿の灯台＝県の頁と同じ顔ぶれ）", () => {
        const five = Array.from({ length: 5 }, () => clone(kyotoBase, { category: "灯台" }));
        expect(themeTopics(five).map(themePath)).toEqual(["/spots/theme/lighthouses/kyoto"]);
        // 2県にまたがれば地方の頁もできる
        const nara = shown.find((s) => s.region?.prefecture === "奈良県")!;
        const mixed = [...five, clone(nara, { category: "灯台" })];
        expect(themeTopics(mixed).map(themePath)).toEqual(["/spots/theme/lighthouses/kyoto", "/spots/theme/lighthouses/kinki"]);
    });

    it("県・地方・国の3段がそろう（京都府の寺社・近畿の寺社・フランスの教会）", () => {
        const paths = themes.map(themePath);
        expect(paths).toContain("/spots/theme/temples-shrines/kyoto");
        expect(paths).toContain("/spots/theme/temples-shrines/kinki");
        expect(paths).toContain("/spots/theme/churches/fr");
    });

    it("頁の題・導入文はデータの事実（件数と先頭のスポット名）", () => {
        const v = themeView("temples-shrines", "kyoto")!;
        const n = shown.filter((s) => s.category === "寺社" && s.region?.prefecture === "京都府").length;
        expect(v.heading).toBe("京都府の寺社の観光スポット");
        // 2026-11-11（#527）: 題の後ろに載っている名所の名前（並びの先頭から・全角33以内）
        // 2026-11-23（#701）: 写真のある組は題に「写真と」
        expect(v.cards.some((c) => c.cover)).toBe(true);
        expect(topicTitle(v).startsWith(`京都府の寺社の写真と観光スポット${n}選｜${v.cards[0].name}`)).toBe(true);
        expect(v.intro).toContain(`${n}件`);
        expect(v.intro).toContain(v.cards[0].name);
        // パンくずは県の一覧を通る
        expect(v.crumbs).toEqual([{ name: "京都府", nameEn: "Kyoto", href: "/spots/area/kyoto" }]);
        expect(v.headingEn).toBe("Temples & shrines photo spots in Kyoto");
    });

    it("在らない組は null（頁を作らない）", () => {
        expect(themeView("temples-shrines", "nowhere")).toBeNull();
        expect(themeView("no-such-category", "kyoto")).toBeNull();
    });
});

describe("国", () => {
    const countries = countryTopics();

    it("海外の公開済みの行は、ちょうど1つの国の頁に入る", () => {
        const overseas = shown.filter((s) => !jp(s));
        expect(countries.reduce((n, c) => n + c.spots.length, 0)).toBe(overseas.length);
        const ids = countries.flatMap((c) => c.spots.map((s) => s.spotId));
        expect(new Set(ids).size).toBe(ids.length);
    });

    it("🔴 `/spots/area/overseas` は国の一覧で、スポットのカードを積まない（814件 1.3MB に戻さない）", () => {
        const v = overseasView();
        expect(v.cards).toEqual([]);
        expect(v.related[0].links.length).toBe(countries.length);
        expect(v.related[0].links[0]).toMatchObject({ href: `/spots/area/overseas/${countries[0].code}`, count: countries[0].spots.length });
        // 構造化データは並べている国のリンク
        const { itemList } = topicStructuredData(v);
        expect(itemList?.itemListElement.length).toBe(countries.length);
    });

    // 2026-12-04: 海外の第6束で、1件だけの国が台帳から無くなった（香港・マカオが2件以上になった）。1件の国が無い間はこの項を飛ばす
    const HAS_ONE_SPOT_COUNTRY = countries.some((c) => c.spots.length < MIN_INDEXABLE_COUNTRY);
    it.skipIf(!HAS_ONE_SPOT_COUNTRY)("1件の国は頁を建てるが検索に出さない（noindex・サイトマップ外）", () => {
        const one = countries.find((c) => c.spots.length < MIN_INDEXABLE_COUNTRY);
        expect(one, "1件の国が台帳から消えたらこの項は別の作り物で確かめる").toBeTruthy();
        const v = countryView(one!.code)!;
        expect(v.indexable).toBe(false);
        expect(topicMetadata(v).robots).toEqual({ index: false, follow: true });
        expect(spotTopicSitemapEntries().map((e) => e.url)).not.toContain(`${siteConfig.url}/spots/area/overseas/${one!.code}`);
        const big = countryView("fr")!;
        expect(big.indexable).toBe(true);
        expect(topicMetadata(big).robots).toEqual(INDEXABLE_ROBOTS);
        expect(topicMetadata(big).alternates?.canonical).toBe(`${siteConfig.url}/spots/area/overseas/fr`);
    });

    // 2026-11-11（札 journey.photo-ios#527）: 1件の国の頁は noindex なので、そこからしか張られていない
    // スポットの頁が検索から見て孤立していた（本番の全 URL を辿って3件）。一覧から直にスポットへ張る
    it.skipIf(!HAS_ONE_SPOT_COUNTRY)("1件の国は、海外の一覧からその1件のスポットの頁へ直に張る（構造化データもスポットの名前）", () => {
        const ones = countries.filter((c) => c.spots.length < MIN_INDEXABLE_COUNTRY);
        expect(ones.length).toBeGreaterThan(0);
        const v = overseasView();
        const { itemList } = topicStructuredData(v);
        for (const c of ones) {
            const l = v.related[0].links.find((x) => x.label === c.name)!;
            expect(l, c.code).toBeTruthy();
            expect(l.href).toBe(`/spots/${c.spots[0].slug}`);
            expect(l.count).toBe(1);
            expect(itemList!.itemListElement.find((x) => x.url === `${siteConfig.url}/spots/${c.spots[0].slug}`)?.name).toBe(c.spots[0].name);
        }
        // 検索に出す国（2件以上）は今までどおり国の頁へ
        const fr = v.related[0].links.find((x) => x.label === "フランス")!;
        expect(fr.href).toBe("/spots/area/overseas/fr");
        expect(itemList!.itemListElement.find((x) => x.url.endsWith("/spots/area/overseas/fr"))?.name).toBe("フランスの観光スポット");
        // 海外のスポットはどれも、検索に出る頁（海外の一覧か、2件以上の国の頁）から張られている
        const indexableHrefs = new Set(v.related[0].links.map((x) => x.href));
        for (const c of countries) {
            // 国の頁は国ごとに1回だけ作る（スポットごとに作ると件数の2乗で、海外が4千件を超えた所で時間切れになった）
            const cards = c.spots.length >= MIN_INDEXABLE_COUNTRY ? new Set(countryView(c.code)!.cards.map((x) => x.slug)) : null;
            for (const sp of c.spots) {
                const reached = cards
                    ? indexableHrefs.has(`/spots/area/overseas/${c.code}`) && cards.has(sp.slug)
                    : indexableHrefs.has(`/spots/${sp.slug}`);
                expect(reached, sp.slug).toBe(true);
            }
        }
    });

    it("国の頁のパンくずは 海外 → 国", () => {
        const { breadcrumb } = topicStructuredData(countryView("fr")!);
        expect(breadcrumb.itemListElement.map((x) => x.name)).toEqual(["ホーム", "観光スポット", "海外", "フランスの観光スポット"]);
    });
});

describe("季節", () => {
    const seasons = seasonTopics();

    it("載るのは見頃の月がその季節に入るスポットだけ・地方別は MIN_TOPIC_SPOTS 件以上", () => {
        expect(seasons.filter((t) => t.area === null).map((t) => t.season)).toEqual([...SEASONS]);
        for (const t of seasons) {
            for (const s of t.spots) expect(inSeason(s, t.season), `${seasonPath(t)} ${s.slug}`).toBe(true);
            if (t.area) expect(t.spots.length).toBeGreaterThanOrEqual(MIN_TOPIC_SPOTS);
        }
        expect(seasons.map(seasonPath)).toContain("/spots/season/autumn/kinki");
    });

    it("季節の案内の無い行は、どの季節の頁にも載らない", () => {
        const none = clone(kyotoBase, { seasonalGuide: undefined });
        const one = clone(kyotoBase, { seasonalGuide: [{ season: "winter", text: "雪" }] });
        const got = seasonTopics([none, one]);
        expect(got.map((t) => [t.season, t.spots.map((s) => s.slug)])).toEqual([["winter", [one.slug]]]);
    });

    it("🔴 全体の頁は並べる数を絞る（600KB に戻さない）が、どの行もどこかの季節の頁に載る", () => {
        for (const season of SEASONS) {
            const top = seasonView(season, null)!;
            const all = seasons.find((t) => t.season === season && t.area === null)!;
            const subs = seasons.filter((t) => t.season === season && t.area !== null);
            const onSub = new Set(subs.flatMap((t) => t.spots.map((s) => s.slug)));
            const orphans = all.spots.filter((s) => !onSub.has(s.slug)).length;
            expect(top.cards.length, season).toBeLessThanOrEqual(Math.max(SEASON_TOP_CARDS, orphans));
            const reachable = new Set([...onSub, ...top.cards.map((c) => c.slug)]);
            expect(all.spots.filter((s) => !reachable.has(s.slug)).map((s) => s.slug), season).toEqual([]);
            if (all.spots.length > top.cards.length) expect(top.intro).toContain(`${all.spots.length}件あります`);
        }
    });

    it("🔴 季節の語は、その季節の案内の中だけを数える（春の案内の「紅葉」を秋に数えない）", () => {
        const kinki = Array.from({ length: 5 }, () => clone(kyotoBase, { seasonalGuide: [{ season: "autumn", text: "落ち着いた色" }] }));
        const wrongSeason = clone(kyotoBase, { seasonalGuide: [{ season: "autumn", text: "静か" }, { season: "spring", text: "紅葉の若葉" }] });
        const right = clone(kyotoBase, { seasonalGuide: [{ season: "autumn", text: "紅葉が見事" }] });
        const v = seasonView("autumn", "kinki", [...kinki, wrongSeason, right])!;
        expect(v.intro).toContain("うち1件は秋の案内に「紅葉」の記述があります");
    });

    it("🔴 全体の頁の並びは、季節の語のある行が先で、地方を均す（読み順の先頭にしない）", () => {
        const v = seasonView("autumn", null)!;
        const all = seasons.find((t) => t.season === "autumn" && t.area === null)!;
        const bySlug = new Map(all.spots.map((s) => [s.slug, s]));
        const firstSix = v.cards.slice(0, 6).map((c) => bySlug.get(c.slug)!);
        // 先頭の6件は、写真があり「紅葉」の案内のある行（地方ごとに1件ずつ回すので、地方が重ならない）
        for (const s of firstSix) expect(s.seasonalGuide!.some((g) => g.season === "autumn" && g.text.includes("紅葉")), s.slug).toBe(true);
        const regionOf = (s: Spot) => (s.region?.country === "日本" ? prefectureByName(s.region?.prefecture)?.region : "海外");
        expect(new Set(firstSix.map(regionOf)).size).toBe(6);
        // OGP は代表写真（サムネではない）。2026-11-18: サイトに置いた版（横 960px）。外の画像（Commons）にしない
        expect(v.ogImage?.src).toBeTruthy();
        expect(v.ogImage!.src).not.toContain("/images/spots/thumb/");
        expect(v.ogImage!.src).toMatch(/^\/images\/spots\//);
        expect(v.ogImage!.width).toBeGreaterThanOrEqual(TOPIC_OG_MIN_WIDTH);
        const abs = v.ogImage!.src.startsWith("http") ? v.ogImage!.src : `${siteConfig.url}${v.ogImage!.src}`;
        expect(topicMetadata(v).openGraph?.images?.[0].url).toBe(abs);
    });

    it("秋の導入文は「紅葉」の記述の件数を数える（題には使わない）", () => {
        const v = seasonView("autumn", "kinki")!;
        expect(v.heading).toBe("近畿地方（関西）の秋の観光スポット");
        expect(v.intro).toMatch(/うち\d+件は秋の案内に「紅葉」の記述があります/);
        expect(v.crumbs).toEqual([{ name: "秋の観光スポット", nameEn: "Autumn photo spots", href: "/spots/season/autumn" }]);
    });
});

describe("説明（description）", () => {
    it("🔴 決まり文句（見どころ・季節・時間帯の撮影ガイドつき）を足さない・時間帯の件数は数えた分だけ", () => {
        for (const v of [themeView("temples-shrines", "kyoto")!, countryView("fr")!, seasonView("autumn", "kinki")!, overseasView()]) {
            const d = topicMetadata(v).description!;
            expect(d).not.toContain("撮影ガイドつき");
            // テーマ（#527）・季節（2026-11-18）の頁は自分の説明。ほかは導入文の頭のまま
            if (v.path.startsWith("/spots/theme/") || v.path.startsWith("/spots/season/")) expect(d).toBe(v.description);
            else expect(d.startsWith(v.intro.slice(0, 40))).toBe(true);
        }
        const v = countryView("fr")!;
        const n = shown.filter((s) => s.region?.country === "フランス" && (s.timeOfDayGuide ?? []).length > 0).length;
        if (n > 0) expect(v.descriptionExtra).toBe(`時間帯ごとの撮影の案内があるのは${n}件です。`);
        else expect(v.descriptionExtra).toBeUndefined();
    });

    it("海外の区画の頁の題・説明は国の一覧のもの（814選と名乗らない）", async () => {
        const { generateMetadata } = await import("../../../app/spots/area/[area]/page");
        const m = await generateMetadata({ params: Promise.resolve({ area: "overseas" }) });
        expect(m.title).toBe("海外の観光スポット");
        expect(String(m.description)).toContain("の国と地域に分けています");
    });
});

describe("並べ方・構造化データ", () => {
    it("代表写真のあるカードが先・ItemList は画面と同じ順と URL", () => {
        const v = themeView("temples-shrines", "kinki")!;
        const firstNoCover = v.cards.findIndex((c) => !c.cover);
        if (firstNoCover >= 0) expect(v.cards.slice(firstNoCover).every((c) => !c.cover)).toBe(true);
        expect(v.cards.some((c) => c.cover)).toBe(true);
        const { itemList } = topicStructuredData(v);
        expect(itemList?.itemListElement.map((x) => x.url)).toEqual(v.cards.map((c) => `${siteConfig.url}/spots/${c.slug}`));
    });

    it("CC BY 系の写真は作者とライセンスの文字を持つ", () => {
        const withCredit = themeView("temples-shrines", "kinki")!.cards.filter((c) => c.cover?.credit);
        expect(withCredit.length).toBeGreaterThan(0);
        for (const c of withCredit) {
            const cr = c.cover!.credit!;
            expect(cr.author || cr.text, c.slug).toBeTruthy();
            if (cr.license) expect(cr.license, c.slug).toMatch(/CC|Public|PD/i);
        }
        // ライセンス名のある写真は、文面への URL を持つ（スポットの頁と同じ中身）
        expect(withCredit.some((c) => c.cover!.credit!.license && c.cover!.credit!.licenseUrl?.startsWith("https://creativecommons.org/"))).toBe(true);
    });
});

describe("内部リンク（スポットの頁 → 切り口）", () => {
    it("リンク先の頁は、そのスポットを本当に載せている", () => {
        const sample = shown.filter((_, i) => i % 37 === 0);
        let total = 0;
        // 同じ頁へのリンクは何度も出る（約 960 本のうち別の頁は約 390）。頁ごとに1回だけ組む（2026-12-10:
        // 毎回組んでいて CI で 5 秒の上限を越えた）。照らす中身は同じ
        const cardsOf = new Map<string, string[] | undefined>();
        for (const spot of sample) {
            for (const l of topicLinksForSpot(spot)) {
                total++;
                if (cardsOf.has(l.href)) {
                    expect(cardsOf.get(l.href), `${spot.slug} → ${l.href}`).toContain(spot.slug);
                    continue;
                }
                const m = /^\/spots\/(?:area\/overseas\/([a-z]+)|theme\/([a-z0-9-]+)\/([a-z0-9-]+)|city\/([a-z0-9-]+)\/([^/]+)|season\/([a-z]+)\/theme\/([a-z0-9-]+)|season\/([a-z]+)(?:\/([a-z0-9-]+))?|(momiji|sakura|snow)(?:\/([a-z0-9-]+))?)$/.exec(l.href);
                expect(m, l.href).toBeTruthy();
                const view = m![10] ? featureView(m![10] as FeatureKey, m![11] ?? null)
                    : m![1] ? countryView(m![1])
                    : m![2] ? themeView(m![2], m![3])
                        : m![4] ? cityView(m![4], decodeURIComponent(m![5]))
                            : m![6] ? seasonThemeView(m![6], m![7])
                                : seasonView(m![8], m![9] ?? null);
                cardsOf.set(l.href, view?.cards.map((c) => c.slug));
                expect(cardsOf.get(l.href), `${spot.slug} → ${l.href}`).toContain(spot.slug);
            }
        }
        expect(total).toBeGreaterThan(20);
    });

    it("京都府の寺社のスポットは県と地方のテーマへ、海外の行は国へ張る", () => {
        const kyotoTemple = shown.find((s) => s.category === "寺社" && s.region?.prefecture === "京都府")!;
        const hrefs = topicLinksForSpot(kyotoTemple).map((l) => l.href);
        expect(hrefs).toEqual(expect.arrayContaining(["/spots/theme/temples-shrines/kyoto", "/spots/theme/temples-shrines/kinki"]));
        const fr = shown.find((s) => s.region?.country === "フランス")!;
        expect(topicLinksForSpot(fr)[0]).toMatchObject({ href: "/spots/area/overseas/fr", label: "フランスの観光スポット" });
    });

    it("公開済みでない行には張らない", () => {
        const draft = { ...kyotoBase, status: "review" as const, verifiedBy: undefined, aiCheck: undefined };
        expect(topicLinksForSpot(draft, [draft])).toEqual([]);
    });
});

describe("`/spots` の入口・サイトマップ", () => {
    it("季節4つとテーマの全部へのリンクを持つ", () => {
        const { seasons, themes } = spotIndexTopics();
        expect(seasons.map((l) => l.href)).toEqual(SEASONS.map((s) => `/spots/season/${s}`));
        expect(themes.flatMap((g) => g.links).length).toBe(themeTopics().length);
    });

    it("サイトマップは国（2件以上）・テーマ・季節を全部持ち、日付はビルドの時刻ではなくスポットの更新日", () => {
        const entries = spotTopicSitemapEntries("https://x.test");
        const urls = entries.map((e) => e.url);
        expect(new Set(urls).size).toBe(urls.length);
        expect(urls).toContain("https://x.test/spots/theme/temples-shrines/kyoto");
        expect(urls).toContain("https://x.test/spots/season/autumn/kinki");
        expect(urls).toContain("https://x.test/spots/area/overseas/fr");
        expect(entries.length).toBe(
            countryTopics().filter((c) => c.spots.length >= MIN_INDEXABLE_COUNTRY).length + themeTopics().length + seasonTopics().length
            + cityTopics().length + seasonThemeTopics().length
            + FEATURE_KEYS.reduce((n, f) => n + featureTopics(f).length, 0));
        const fr = entries.find((e) => e.url.endsWith("/overseas/fr"))!;
        const latest = countryTopics().find((c) => c.code === "fr")!.spots.map((s) => s.updatedAt).sort().pop();
        expect(fr.lastModified).toBe(latest);
    });

    it("`lib/server/sitemap.ts` が切り口の頁を載せている", async () => {
        const sitemap = (await import("../../server/sitemap")).allSitemapEntries;
        const urls = (await sitemap()).map((e) => e.url);
        expect(urls).toContain(`${siteConfig.url}/spots/theme/temples-shrines/kyoto`);
        expect(urls).toContain(`${siteConfig.url}/spots/season/spring`);
    }, 30_000); // サイトマップは写真・台帳を全部読む（`mapMetadata.test.ts` は develop でも5秒前後）
});

describe("ホーム: いまの季節の観光スポット", () => {
    it("月で季節が決まる（日本時間）", () => {
        expect([1, 2, 3, 5, 6, 8, 9, 11, 12].map(seasonOfMonth)).toEqual(
            ["winter", "winter", "spring", "spring", "summer", "summer", "autumn", "autumn", "winter"]);
        // 9/30 15:00 UTC は日本の 10/1 0:00＝秋。8/31 14:59 UTC は日本の 8/31＝夏
        expect(homeSeasonalSpots(new Date("2026-08-31T14:59:00Z"))?.season).toBe("summer");
        expect(homeSeasonalSpots(new Date("2026-11-30T15:00:00Z"))?.season).toBe("winter");
    });

    it("その季節の案内と代表写真がある行だけ・南半球は外す・同じ月なら同じ顔ぶれ", () => {
        const now = new Date("2026-10-11T00:00:00Z");
        const h = homeSeasonalSpots(now)!;
        expect(h.season).toBe("autumn");
        expect(h.href).toBe("/spots/season/autumn");
        expect(h.spots.length).toBe(6);
        for (const x of h.spots) {
            const s = shown.find((y) => y.slug === x.slug)!;
            expect(s.seasonalGuide?.some((g) => g.season === "autumn")).toBe(true);
            expect(x.src).toMatch(/^\/images\/spots\//);
            expect(s.coords?.lat ?? 1).toBeGreaterThan(0);
        }
        expect(homeSeasonalSpots(new Date("2026-10-30T00:00:00Z"))!.spots).toEqual(h.spots);
        // 南半球の行は、秋の案内と写真があっても出ない
        const withPhoto = shown.find((s) => h.spots[0].slug === s.slug)!;
        const south = clone(withPhoto, { coords: { lat: -33.9, lng: 151.2 }, slug: withPhoto.slug });
        expect(homeSeasonalSpots(now, [south])).toBeNull();
    });

    it("その季節ならではの見どころ（雪、紅葉、桜、花火など）がある観光スポットを先に並べる", () => {
        // 2026-12-15 のレビュー: 冬の棚にハワイの島や博物館が並んでいた（冬の案内が「空気が澄む」だけの行）
        for (const [iso, season] of [["2026-12-15T00:00:00Z", "winter"], ["2026-10-11T00:00:00Z", "autumn"], ["2026-04-01T00:00:00Z", "spring"], ["2026-07-20T00:00:00Z", "summer"]] as const) {
            const h = homeSeasonalSpots(new Date(iso))!;
            expect(h.season).toBe(season);
            for (const x of h.spots) {
                const s = shown.find((y) => y.slug === x.slug)!;
                expect(hasSeasonHighlight(s, season), `${season} ${x.slug}`).toBe(true);
            }
        }
    });

    it("見どころの語は、その季節の案内だけを見て、固有名詞（大雪山など）は数えない", () => {
        const base = shown.find((s) => s.seasonalGuide?.length)!;
        const one = (season: "winter" | "spring", text: string) => clone(base, { seasonalGuide: [{ season, text }] as Spot["seasonalGuide"] });
        expect(hasSeasonHighlight(one("winter", "冬は空気が澄んで遠くまで見えます。"), "winter")).toBe(false);
        expect(hasSeasonHighlight(one("winter", "雪をかぶった山が見られます。"), "winter")).toBe(true);
        expect(hasSeasonHighlight(one("winter", "大雪山の眺めが広がります。"), "winter")).toBe(false);
        expect(hasSeasonHighlight(one("spring", "雪をかぶった山が見られます。"), "winter")).toBe(false);
        expect(hasSeasonHighlight(one("spring", "桜島の眺めが広がります。"), "spring")).toBe(false);
    });

    it("渡すのは名前・場所・写真の場所だけ（台帳の本文を積まない）", () => {
        const h = homeSeasonalSpots(new Date("2026-10-11T00:00:00Z"))!;
        for (const x of h.spots) expect(Object.keys(x).sort()).toEqual(["alt", "credit", "name", "region", "slug", "src"]);
        expect(JSON.stringify(h).length).toBeLessThan(3000);
    });
});

describe("区画（`/spots/area/<x>`）との関係", () => {
    it("海外の区画の綴りは国の頁の親", () => {
        expect(countryView("fr")!.path.startsWith(`/spots/area/${OVERSEAS_SLUG}/`)).toBe(true);
    });

    it("全体の頁の数（報告に使う）が台帳の伸びに比べて大きくなりすぎない", () => {
        const pages = countryTopics().length + themeTopics().length + seasonTopics().length;
        // 2026-10-11: 国54・テーマ115（北海道の二重数えを直した後）・季節36＝205枚（スポットの頁は約1,800枚）
        expect(pages).toBeLessThan(shown.length / 4);
    });
});

void SPOTS;

describe("市区町村の頁（2026-11-05）", () => {
    it("頁は日本の市区町村で MIN_TOPIC_SPOTS 件以上・中身は全部その県その市区町村（薄い頁を作らない）", () => {
        const all = cityTopics();
        expect(all.length).toBeGreaterThan(20);
        for (const t of all) {
            expect(t.spots.length, `${t.prefName}${t.city}`).toBeGreaterThanOrEqual(MIN_TOPIC_SPOTS);
            for (const s of t.spots) {
                expect(jp(s)).toBe(true);
                expect(s.region?.city).toBe(t.city);
                expect(prefectureByName(s.region?.prefecture)?.slug).toBe(t.prefSlug);
            }
        }
    });

    it("同じ名前の市が別の県にあっても混ぜない（県＋市区町村で1つ）・URL が重ならない", () => {
        const urls = cityTopics().map((t) => t.prefSlug + "/" + t.city);
        expect(new Set(urls).size).toBe(urls.length);
        // 4件の市は頁にならない（件数の線）
        const base = shown.find((s) => s.region?.prefecture === "京都府")!;
        const fake = Array.from({ length: 4 }, () => clone(base, { region: { country: "日本", prefecture: "京都府", city: "架空市" } }));
        expect(cityTopics([...shown, ...fake]).some((t) => t.city === "架空市")).toBe(false);
        expect(cityTopics([...shown, ...fake, clone(base, { region: { country: "日本", prefecture: "京都府", city: "架空市" } })]).some((t) => t.city === "架空市")).toBe(true);
    });

    it("頁の題は「N選」・導入文はデータの事実・パンくずは県", () => {
        const t = cityTopics()[0];
        const v = cityView(t.prefSlug, t.city)!;
        expect(v.heading).toBe(`${t.prefName}${t.city}の観光スポット`);
        // 2026-11-24（#701）: 題は「〇〇市の写真と観光スポットN選｜名所ほか」（見出しはそのまま）
        expect(topicTitle(v)).toMatch(new RegExp(`^${t.prefName}${t.city}の(写真と)?観光スポット${v.cards.length}選`));
        expect(v.intro).toContain(`${t.spots.length}件`);
        expect(v.crumbs[0].href).toBe(`/spots/area/${t.prefSlug}`);
        expect(v.cards.map((c) => c.slug).sort()).toEqual(t.spots.map((s) => s.slug).sort());
        expect(cityView("kyoto", "存在しない市")).toBeNull();
    });

    it("県の頁へ張る市区町村のリンクは、頁がある市区町村だけ", () => {
        const t = cityTopics()[0];
        const links = cityLinksForPrefecture(t.prefSlug);
        expect(links.map((l) => l.href)).toContain(`/spots/city/${t.prefSlug}/${encodeURIComponent(t.city)}`);
        expect(links.length).toBe(cityTopics().filter((x) => x.prefSlug === t.prefSlug).length);
    });
});

describe("季節 × 種類の頁（2026-11-05）", () => {
    it("頁は見頃の月がその季節に入る行のうち、そのカテゴリの MIN_TOPIC_SPOTS 件以上", () => {
        const all = seasonThemeTopics();
        expect(all.length).toBeGreaterThan(20);
        for (const t of all) {
            expect(t.spots.length).toBeGreaterThanOrEqual(MIN_TOPIC_SPOTS);
            for (const s of t.spots) {
                expect(s.category).toBe(t.category);
                expect(inSeason(s, t.season)).toBe(true);
            }
        }
    });

    it("題は「春の寺社の観光スポットN選」の形・URL は季節/theme/カテゴリ・同じ頁が2枚にならない", () => {
        const t = seasonThemeTopics()[0];
        const v = seasonThemeView(t.season, t.categorySlug)!;
        expect(v.path).toBe(`/spots/season/${t.season}/theme/${t.categorySlug}`);
        // 2026-11-24（#701）: 「春の寺社の写真と観光スポットN選｜名所ほか」
        expect(topicTitle(v)).toMatch(/^[春夏秋冬]の.+の(写真と)?観光スポット\d+選(｜.+ほか)?$/);
        const paths = seasonThemeTopics().map((x) => x.season + "/" + x.categorySlug);
        expect(new Set(paths).size).toBe(paths.length);
        expect(seasonThemeView("autumn", "zzz")).toBeNull();
    });

    it("季節の全体の頁と入口から、種類の頁に辿れる", () => {
        const t = seasonThemeTopics()[0];
        const top = seasonView(t.season, null)!;
        expect(top.related.flatMap((g) => g.links.map((l) => l.href))).toContain(`/spots/season/${t.season}/theme/${t.categorySlug}`);
        expect(spotIndexTopics().seasonThemes.length).toBe(seasonThemeTopics().length);
        expect(spotIndexTopics().cities.length).toBe(cityTopics().length);
    });
});

describe("紅葉の頁（2026-11-06）", () => {
    it("まとめ1枚＋地方・県。載るのは日本の、秋の案内に「紅葉」の語があるスポットだけ", () => {
        const all = momijiTopics();
        expect(all.filter((t) => t.place === null).length).toBe(1);
        const hub = all.find((t) => t.place === null)!;
        expect(hub.spots.length).toBeGreaterThan(30);
        for (const s of hub.spots) {
            expect(jp(s)).toBe(true);
            expect(hasSeasonKeyword(s, "autumn")).toBe(true);
        }
        // 地方・県の頁は MIN_TOPIC_SPOTS 件以上・まとめの部分集合
        const hubIds = new Set(hub.spots.map((s) => s.spotId));
        for (const t of all.filter((x) => x.place)) {
            expect(t.spots.length, t.place!.name).toBeGreaterThanOrEqual(MIN_TOPIC_SPOTS);
            for (const s of t.spots) expect(hubIds.has(s.spotId)).toBe(true);
        }
    });

    it("綴りが重ならない（北海道は県と地方が同じ綴り＝県だけ）", () => {
        const slugs = momijiTopics().filter((t) => t.place).map((t) => t.place!.slug);
        expect(new Set(slugs).size).toBe(slugs.length);
    });

    it("🔴 まとめの頁は並べる数を絞る（600KB に戻さない）が、地方・県の頁が無い行は全部載せ、どの行もどこかの紅葉の頁に載る", () => {
        const hubView = momijiView(null)!;
        const all = momijiTopics();
        const subs = all.filter((t) => t.place);
        const inSub = new Set(subs.flatMap((t) => t.spots.map((s) => s.slug)));
        const hub = all.find((t) => t.place === null)!;
        const orphans = hub.spots.filter((s) => !inSub.has(s.slug));
        expect(hubView.cards.length).toBeLessThanOrEqual(Math.max(MOMIJI_TOP_CARDS, orphans.length));
        const shown = new Set(hubView.cards.map((c) => c.slug));
        for (const s of orphans) expect(shown.has(s.slug), s.slug).toBe(true);
    });

    it("題は「紅葉の見頃に行きたい名所N か所」・導入文は数えた事実・見頃の日付は書かない", () => {
        const v = momijiView(null)!;
        expect(v.heading).toBe("紅葉の観光スポット");
        const total = momijiTopics().find((t) => t.place === null)!.spots.length;
        expect(topicTitle(v)).toBe(`紅葉の見頃に行きたい名所${total}か所｜全国の観光スポット`);
        // まとめの頁は一部だけ並べる＝全体の数と、並べた数（題の「N選」）を分けて言う（2026-11-11・#527）
        const n = momijiTopics().find((t) => t.place === null)!.spots.length;
        expect(v.cards.length).toBeLessThan(n);
        expect(v.intro).toContain(`「紅葉」の記述があるスポットは${n}件あります。`);
        expect(v.intro).toContain(`${v.cards.length}件を載せ`);
        // 「見頃」は年や場所で前後するとだけ言う。月・旬・例年の日付は台帳に無いので書かない（2026-11-18）
        expect(v.intro).toContain("紅葉の見頃は年や場所で前後します。");
        expect(v.intro + (v.description ?? "")).not.toMatch(/\d+月|例年|上旬|中旬|下旬/);
        const sub = momijiTopics().find((t) => t.place)!;
        const sv = momijiView(sub.place!.slug)!;
        expect(sv.heading).toBe(`${sub.place!.name}の紅葉の観光スポット`);
        expect(sv.crumbs[0].href).toBe("/spots/momiji");
        expect(sv.cards.map((c) => c.slug).sort()).toEqual(sub.spots.map((s) => s.slug).sort());
        expect(momijiView("nowhere")).toBeNull();
    });

    it("入口（/spots）とサイトマップに出る", () => {
        expect(spotIndexTopics().momiji.length).toBe(momijiTopics().length);
        const urls = spotTopicSitemapEntries("https://x.test").map((e) => e.url);
        expect(urls).toContain("https://x.test/spots/momiji");
    });
});

// 桜（春）・雪景色（冬）は紅葉と同じ作り（2026-11-07）。紅葉の組み立てを共通にしたので、3つ全部に同じ決まりを掛ける
describe.each([
    ["sakura", "spring", "桜", "桜の観光スポット", "/spots/sakura"],
    ["snow", "winter", "雪", "雪景色の観光スポット", "/spots/snow"],
    ["momiji", "autumn", "紅葉", "紅葉の観光スポット", "/spots/momiji"],
] as const)("見どころ別の頁: %s", (key, season, kw, hubHeading, hubPath) => {
    it("載るのは日本の、その季節の案内にその語があるスポットだけ。地方・県は MIN_TOPIC_SPOTS 件以上の部分集合", () => {
        expect(FEATURES[key].season).toBe(season);
        expect(FEATURES[key].keyword).toBe(kw);
        const all = featureTopics(key);
        const hub = all.find((t) => t.place === null)!;
        expect(all.filter((t) => t.place === null).length).toBe(1);
        expect(hub.spots.length).toBeGreaterThan(30);
        for (const s of hub.spots) {
            expect(jp(s)).toBe(true);
            expect(hasSeasonKeyword(s, season)).toBe(true);
            // **その季節の項目の本文**にある（別の季節の項目の「雪」「桜」では拾わない）
            expect((s.seasonalGuide ?? []).some((g) => g.season === season && g.text.includes(kw))).toBe(true);
        }
        const hubIds = new Set(hub.spots.map((s) => s.spotId));
        for (const t of all.filter((x) => x.place)) {
            expect(t.spots.length, t.place!.name).toBeGreaterThanOrEqual(MIN_TOPIC_SPOTS);
            for (const s of t.spots) expect(hubIds.has(s.spotId)).toBe(true);
        }
        const slugs = all.filter((t) => t.place).map((t) => t.place!.slug);
        expect(new Set(slugs).size).toBe(slugs.length);
    });

    it("題・道・パンくず・導入文（見頃や積雪・開花の日付は書かない）", () => {
        const v = featureView(key, null)!;
        expect(v.heading).toBe(hubHeading);
        expect(v.path).toBe(hubPath);
        const total = featureTopics(key).find((t) => t.place === null)!.spots.length;
        expect(topicTitle(v)).toBe(`${FEATURES[key].hubLead}${total}か所｜全国の観光スポット`);
        expect(v.intro).toContain(v.cards.length < total ? `「${kw}」の記述があるスポットは${total}件あります。` : `「${kw}」の記述があるスポットを`);
        expect(v.intro + (v.description ?? "")).not.toMatch(/\d+月|例年|上旬|中旬|下旬|撮りどき|注目スポット|撮影地ガイド/);
        expect(v.intro.endsWith(FEATURES[key].peakNote)).toBe(true);
        const sub = featureTopics(key).find((t) => t.place)!;
        const sv = featureView(key, sub.place!.slug)!;
        expect(sv.path).toBe(`${hubPath}/${sub.place!.slug}`);
        expect(sv.heading).toBe(`${sub.place!.name}の${hubHeading}`);
        expect(sv.crumbs[0].href).toBe(hubPath);
        expect(sv.cards.map((c) => c.slug).sort()).toEqual(sub.spots.map((s) => s.slug).sort());
        expect(featureView(key, "nowhere")).toBeNull();
    });

    it("まとめの頁は並べる数を絞るが、地方・県の頁が無い行は全部載せる", () => {
        const all = featureTopics(key);
        const inSub = new Set(all.filter((t) => t.place).flatMap((t) => t.spots.map((s) => s.slug)));
        const orphans = all.find((t) => t.place === null)!.spots.filter((s) => !inSub.has(s.slug));
        const hubView = featureView(key, null)!;
        expect(hubView.cards.length).toBeLessThanOrEqual(Math.max(MOMIJI_TOP_CARDS, orphans.length));
        const shown = new Set(hubView.cards.map((c) => c.slug));
        for (const s of orphans) expect(shown.has(s.slug), s.slug).toBe(true);
    });

    it("入口（/spots）・サイトマップ・スポットの頁からのリンクに出る", () => {
        expect(spotIndexTopics()[key].length).toBe(featureTopics(key).length);
        const urls = spotTopicSitemapEntries("https://x.test").map((e) => e.url);
        expect(urls).toContain(`https://x.test${hubPath}`);
        const spot = featureTopics(key).find((t) => t.place === null)!.spots[0];
        expect(topicLinksForSpot(spot).map((l) => l.href).some((h) => h === hubPath || h.startsWith(`${hubPath}/`))).toBe(true);
    });
});

describe("見どころ別の頁どうし", () => {
    it("3つの見どころは別の綴り・別の題で、まとめの頁から互いに行き来できる", () => {
        const heads = FEATURE_KEYS.map((k) => featureView(k, null)!.heading);
        expect(new Set(heads).size).toBe(FEATURE_KEYS.length);
        const sakura = featureView("sakura", null)!;
        const hrefs = sakura.related.flatMap((g) => g.links.map((l) => l.href));
        expect(hrefs).toEqual(expect.arrayContaining(["/spots/momiji", "/spots/snow"]));
    });

    it("紅葉の頁は従来のまま（URL・題・パンくず）", () => {
        expect(momijiView(null)!.path).toBe("/spots/momiji");
        expect(momijiView(null)!.headingEn).toBe("Autumn foliage photo spots");
        expect(momijiView(null)!.crumbs).toEqual([]);
    });
});

describe("季節の語の判定（固有名詞で拾わない・2026-11-07）", () => {
    const withGuide = (season: "spring" | "winter" | "autumn", text: string) => ({ ...kyotoBase, seasonalGuide: [{ season, text }] });
    it("桜島・若桜・桜井・芝桜・大雪山だけの案内は、桜・雪の語として数えない。桜・雪そのものは数える", () => {
        for (const t of ["桜島を望む朝の海岸です。", "若桜の町並みを歩きます。", "桜井の町から登ります。", "芝桜の丘が広がります。"]) {
            expect(hasSeasonKeyword(withGuide("spring", t), "spring"), t).toBe(false);
        }
        expect(hasSeasonKeyword(withGuide("winter", "大雪山の稜線を歩きます。"), "winter")).toBe(false);
        expect(hasSeasonKeyword(withGuide("spring", "桜島を背に桜が咲きます。"), "spring")).toBe(true);
        expect(hasSeasonKeyword(withGuide("winter", "大雪山の稜線は雪に覆われます。"), "winter")).toBe(true);
        // 別の季節の項目では拾わない
        expect(hasSeasonKeyword(withGuide("autumn", "桜の木が紅葉します。"), "spring")).toBe(false);
    });
});

/**
 * **見どころの頁（紅葉・桜・雪景色）の題と説明**（2026-11-11・札 rymaruta/journey.photo-ios#527）。
 * 本番の HTML で見つけた2つ: 説明に時間帯の件数が2回並ぶ（「うち93件は時間帯ごとの…。時間帯ごとの…のは93件です。」）、
 * 題は「36選」なのに説明は「149件まとめました」。
 */
describe("見どころの頁の題と説明が食い違わない（#527）", () => {
    const views = FEATURE_KEYS.flatMap((k) => featureTopics(k).map((t) => featureView(k, t.place?.slug ?? null)!));

    it("前提: 一部だけ並べる頁と全部並べる頁の両方がある", () => {
        expect(views.length).toBeGreaterThan(FEATURE_KEYS.length);
        expect(views.some((v) => /件を載せ/.test(v.intro))).toBe(true);
        expect(views.some((v) => /件まとめました/.test(v.intro))).toBe(true);
    });

    it("説明に時間帯の件数は1回だけ", () => {
        for (const v of views) {
            const d = topicMetadata(v).description as string;
            expect(d.split("時間帯ごとの撮影の案内").length - 1, v.path).toBeLessThanOrEqual(1);
        }
    });

    it("題の数は、説明の「名所N か所」と導入文の数と同じ（まとめは全体の数・地方と県は並べた数＝全体）", () => {
        // 2026-11-18: 題は「紅葉の見頃に行きたい名所170か所」「京都府の紅葉の名所7選」。並べた数と全体の数を取り違えない
        for (const v of views) {
            const title = topicTitle(v);
            const d = topicMetadata(v).description as string;
            const n = Number((title.match(/名所(\d+)(?:か所|選)/) ?? [])[1]);
            expect(d, `${v.path}: ${title} / ${d}`).toContain(`の名所${n}か所。`);
            const said = Number(v.intro.match(/(\d+)件まとめました/)?.[1] ?? v.intro.match(/スポットは(\d+)件あります/)?.[1]);
            expect(said, `${v.path}: ${title} / ${v.intro}`).toBe(n);
            if (/選/.test(title)) expect(v.cards.length, v.path).toBe(n);
        }
    });
});

describe("県の頁の導入文（areaIntro・#527）", () => {
    // 2026-12-02（owner「言葉を揃えるをしよう」）: 数を「・」で並べた文をやめ、1〜2文のふつうの文に。数はチップに任せる
    it("台帳から多い種類・市区町村・季節を、数を並べずにふつうの文で書く（京都府）", () => {
        const spots = shown.filter((s) => s.region?.prefecture === "京都府");
        const intro = areaIntro(spots);
        expect(intro.startsWith("京都府の観光スポットは")).toBe(true);
        expect(intro).toContain("寺社");
        // 区は市にまとめる（「京都市と京都市左京区」と並べない）
        expect(intro).toContain("京都市");
        expect(intro).not.toContain("左京区");
        expect(intro).not.toMatch(/\d+件|[・·]/);
        expect(intro.split("。").filter(Boolean).length).toBeLessThanOrEqual(2);
        expect(intro).not.toMatch(/撮りどき|見頃|例年|撮影地ガイド/);
    });

    it("県ごとに違う文になる（決まり文句にしない）・2件未満は空", () => {
        const byPref = new Map<string, Spot[]>();
        for (const s of shown.filter(jp)) {
            const p = s.region!.prefecture!;
            byPref.set(p, [...(byPref.get(p) ?? []), s]);
        }
        const intros = [...byPref.values()].filter((l) => l.length >= 2).map((l) => areaIntro(l));
        expect(intros.length).toBeGreaterThan(30);
        expect(new Set(intros).size).toBe(intros.length);
        expect(areaIntro(shown.slice(0, 1))).toBe("");
    });

    it("1件だけの市区町村は「多い」に入れない", () => {
        const a = clone(kyotoBase, { region: { ...kyotoBase.region!, city: "テスト市" }, category: "寺社" });
        const b = clone(kyotoBase, { region: { ...kyotoBase.region!, city: "テスト町" }, category: "寺社" });
        const intro = areaIntro([a, b]);
        expect(intro).not.toContain("テスト市");
        expect(intro).not.toContain("多く集まって");
        expect(intro).toContain("寺社が中心です。");
    });
});


describe("テーマの頁の題・説明・導入文（2026-11-11・#527 GSC: 8〜13位で押されていない）", () => {
    const themes = themeTopics();
    const views = themes.map((t) => themeView(t.categorySlug, t.place.slug)!);
    const len = (t: string) => [...t].length;

    it("題はサイト名を付けない完全な形（absolute）・全角33以内・載っている名所の名前を入れる", () => {
        // イタリアの教会は題の実験の頁（`searchTextTrial.ts`）なので、ドイツで見る
        const v = themeView("churches", "de")!;
        const m = topicMetadata(v);
        // 以前は「イタリアの教会の観光スポット54選 | Journey Photo 旅フォトギャラリー」（どの教会かが題に無い）
        expect(m.title).toEqual({ absolute: `ドイツの教会の写真と観光スポット${v.cards.length}選｜${v.cards[0].name}ほか` });
        expect((m.openGraph as { title?: string }).title).toBe(topicTitle(v));
        for (const x of views.filter((y) => !(y.path in THEME_TEXT_TRIAL))) {
            const t = topicTitle(x);
            const head = `${withPhotoWord(x.heading, x.cards)}${x.cards.length}選`;
            expect(t.startsWith(head), x.path).toBe(true);
            // 名前が入らない長さのときは「見出し＋N選」だけ（それより短くは削らない）
            if (t !== head) expect(titleWidth(t), `${x.path}: ${t}`).toBeLessThanOrEqual(THEME_TITLE_MAX);
            expect(t, x.path).not.toMatch(/Journey Photo|撮りどき/);
        }
        // 名前の入った題が大半（全部が「N選」止まりなら組み方が効いていない）
        expect(views.filter((x) => topicTitle(x).includes("｜")).length / views.length).toBeGreaterThan(0.8);
    });

    it("説明は名所の名前で始まり、件数・多い市（州・県）・案内の件数を数えた値で書く（決まり文句の2文を足さない）", () => {
        const t = themes.find((x) => x.categorySlug === "churches" && x.place.slug === "it")!;
        const v = themeView("churches", "it")!;
        const d = topicMetadata(v).description as string;
        expect(d.startsWith(`${v.cards[0].name}、${v.cards[1].name}、${v.cards[2].name}など、イタリアの教会の観光スポット${t.spots.length}か所を写真で紹介。`)).toBe(true);
        const rome = t.spots.filter((s) => s.region?.city === "ローマ").length;
        expect(rome).toBeGreaterThanOrEqual(2);
        expect(d).toContain(`ローマ${rome}か所`);
        const seasonal = t.spots.filter((s) => (s.seasonalGuide ?? []).length > 0).length;
        // 台帳に季節の案内が無い組では書かない（無いものを数えない）
        if (seasonal > 0) expect(d).toContain(`${seasonal === t.spots.length ? "全か所" : `${seasonal}か所`}に季節ごとの撮影の案内`);
        else expect(d).not.toContain("季節ごとの撮影の案内");
        // 以前の決まり文句
        expect(d).not.toMatch(/うち\d+件は季節ごとの撮影の案内があります|時間帯ごとの撮影の案内があるのは/);
        for (const x of views) {
            const dx = topicMetadata(x).description as string;
            expect(len(dx), x.path).toBeLessThanOrEqual(THEME_DESCRIPTION_MAX);
            expect(dx, x.path).toMatch(/。$/);
            expect(dx, x.path).not.toContain("撮りどき");
        }
        // 頁ごとに違う文（同じ説明の頁が2つ無い）
        expect(new Set(views.map((x) => topicMetadata(x).description)).size).toBe(views.length);
    });

    it("内訳: 国は市と州・県のうち多く言える方、2件以上の所だけ（アメリカの火山はハワイ州）", () => {
        const us = themes.find((x) => x.categorySlug === "volcanoes" && x.place.slug === "us")!;
        const hawaii = us.spots.filter((s) => s.region?.prefecture === "ハワイ州").length;
        expect(themeBreakdown(us)[0]).toEqual(["ハワイ州", hawaii]);
        for (const t of themes) for (const [, k] of themeBreakdown(t)) expect(k).toBeGreaterThanOrEqual(2);
        // 地方の頁は県ごと
        const kinki = themes.find((x) => x.categorySlug === "old-townscapes" && x.place.slug === "kinki")!;
        for (const [name] of themeBreakdown(kinki)) expect(name).toMatch(/[都道府県]$/);
    });

    it("導入文に、その組の台帳から数えた事実（季節ごと・撮り方のこつ・世界遺産の記述）を足す", () => {
        const t = themes.find((x) => x.categorySlug === "churches" && x.place.slug === "it")!;
        const v = themeView("churches", "it")!;
        const autumn = t.spots.filter((s) => (s.seasonalGuide ?? []).some((g) => g.season === "autumn")).length;
        if (autumn > 0) expect(v.intro).toContain(`秋${autumn}件`);
        else expect(v.intro).not.toContain("秋0件");
        const heritage = t.spots.filter((s) => /世界遺産/.test(`${s.summary ?? ""}${s.description ?? ""}`)).length;
        if (heritage > 0) expect(v.intro).toContain(`「世界遺産」とあるのは${heritage}件`);
        const tips = t.spots.filter((s) => (s.compositionTips ?? []).length > 0).length;
        expect(v.intro).toContain(tips === t.spots.length ? "撮り方のこつは全件に" : `撮り方のこつは${tips}件に`);
        // 組ごとに違う導入文
        expect(new Set(views.map((x) => x.intro)).size).toBe(views.length);
    });

    it("カードに撮り方のこつ（台帳の compositionTips の1つ目）・国と県の一覧へのリンク", () => {
        const t = themes.find((x) => x.categorySlug === "churches" && x.place.slug === "it")!;
        const v = themeView("churches", "it")!;
        const first = t.spots.find((s) => s.slug === v.cards[0].slug)!;
        expect(v.cards[0].tip).toBe(first.compositionTips![0]);
        expect(v.placeLink?.href).toBe("/spots/area/overseas/it");
        expect(v.placeLink?.count).toBe(countryTopics().find((c) => c.code === "it")!.spots.length);
        expect(themeView("temples-shrines", "kyoto")!.placeLink?.href).toBe("/spots/area/kyoto");
        expect(themeView("temples-shrines", "kinki")!.placeLink).toBeUndefined();
        // テーマの頁以外のカードには付けない（頁の重さを変えない）
        expect(countryView("it")!.cards.some((c) => c.tip)).toBe(false);
    });
});

/**
 * **検索の題に「写真と」**（2026-11-23・owner OK・札 #701）。11-13 に題の「撮影スポット」を
 * 「観光スポット」に替えた日から平均の順位が約11位 → 20〜22位に落ちた。検索語の約17%（表示）が
 * 「写真」「撮影」を含み、「観光」は約3%。画面の見出しは「観光スポット」のまま、題と説明だけ変える
 */
describe("県とテーマの頁の題に「写真と」（2026-11-23・#701）", () => {
    const card = (name: string, photo: boolean): TopicCard => ({
        slug: name, name, region: "",
        cover: photo ? { src: `/images/spots/${name}.jpg`, alt: name, credit: null } : null,
    });

    it("県の題: 写真があれば「〇〇の写真と観光スポットN選｜A、Bほか」・サイト名は付けない長さに収める", () => {
        const cards = [card("備中松山城", true), card("醍醐桜", true), card("吹屋ふるさと村", false)];
        expect(areaTitle("岡山県", 55, cards)).toBe("岡山県の写真と観光スポット55選｜備中松山城、醍醐桜ほか");
        // 収まらなければ名前を1つに、それも駄目なら名前なし（文の途中で切らない）
        const long = [card("あ".repeat(12), true), card("い".repeat(12), true)];
        expect(areaTitle("岡山県", 55, long)).toBe(`岡山県の写真と観光スポット55選｜${"あ".repeat(12)}ほか`);
        expect(areaTitle("岡山県", 55, [card("あ".repeat(30), true), card("い", true)])).toBe("岡山県の写真と観光スポット55選");
    });

    it("写真が1枚も無い組は「写真と」「を写真で紹介」と名乗らない", () => {
        const cards = [card("八代城跡群", false), card("熊本城", false), card("通潤橋", false)];
        expect(areaTitle("熊本県", 3, cards)).toBe("熊本県の観光スポット3選｜八代城跡群、熊本城ほか");
        expect(areaDescriptionLead("熊本県", 3, cards)).toBe("熊本県の観光スポット3か所。八代城跡群、熊本城、通潤橋。");
        expect(withPhotoWord("京都府の寺社の観光スポット", cards)).toBe("京都府の寺社の観光スポット");
    });

    it("県の説明の頭: 「〇〇の観光スポットN か所を写真で紹介。A、B、Cなど。」", () => {
        const cards = [card("備中松山城", true), card("醍醐桜", true), card("吹屋ふるさと村", false), card("後楽園", false)];
        expect(areaDescriptionLead("岡山県", 55, cards)).toBe("岡山県の観光スポット55か所を写真で紹介。備中松山城、醍醐桜、吹屋ふるさと村など。");
    });

    it("🔴 名前の区切りは「、」（名前の中の「・」——チンクエ・テッレ——と見分ける）", () => {
        for (const t of themeTopics()) {
            const v = themeView(t.categorySlug, t.place.slug)!;
            const title = topicTitle(v);
            const [a, b] = v.cards.map((c) => c.name);
            if (a && b && title.includes(b) && !(v.path in THEME_TEXT_TRIAL)) expect(title, v.path).toContain(`｜${a}、${b}`);
            expect(String(topicMetadata(v).description), v.path).not.toMatch(/\d+か所・/);
        }
    });

    it("実データの県の頁: 題は「写真と」・absolute、説明は「を写真で紹介」と名所の名前で始まる", async () => {
        const { spotAreas, visibleSpotsInArea } = await import("../spotLink");
        const { generateMetadata } = await import("../../../app/spots/area/[area]/page");
        const areas = spotAreas().filter((a) => a.slug !== OVERSEAS_SLUG && a.publishedCount >= 2);
        expect(areas.length).toBeGreaterThan(10);
        let withPhoto = 0;
        for (const a of areas) {
            const cards = topicCards(visibleSpotsInArea(a.slug));
            const m = await generateMetadata({ params: Promise.resolve({ area: a.slug }) });
            const title = (m.title as { absolute?: string }).absolute;
            expect(title, a.slug).toBe(areaTitle(a.name, a.publishedCount, cards));
            expect(title, a.slug).not.toMatch(/Journey Photo/);
            expect(String(m.description).startsWith(areaDescriptionLead(a.name, a.publishedCount, cards)), a.slug).toBe(true);
            expect(String(m.description), a.slug).not.toContain("日の出と日の入り");
            if (cards.some((c) => c.cover)) {
                withPhoto++;
                expect(title, a.slug).toContain(`${a.name}の写真と観光スポット${a.publishedCount}選`);
            }
        }
        // 写真のある県が大半（全部が「写真と」無しなら組み方が効いていない）
        expect(withPhoto / areas.length).toBeGreaterThan(0.8);
    }, 60_000);
});

describe("市区町村・季節×種類・国の頁の検索の題（2026-11-24・#701）", () => {
    const check = (view: ReturnType<typeof cityView>) => {
        expect(view).not.toBeNull();
        const v = view!;
        const t = topicTitle(v);
        const meta = topicMetadata(v);
        // サイト名の template を外した完全な形（県・テーマの頁と同じ）
        expect(meta.title).toEqual({ absolute: t });
        expect(titleWidth(t)).toBeLessThanOrEqual(Math.max(THEME_TITLE_MAX, titleWidth(`${v.heading}${v.cards.length}選`)));
        expect(t).toContain(`${v.cards.length}選`);
        // 写真のある組は「の写真と観光スポット」、写真の無い組は「写真と」と名乗らない
        if (v.cards.some((c) => c.cover)) expect(t).toContain("の写真と観光スポット");
        else expect(t).not.toContain("写真と");
        // 画面の見出しは「観光スポット」のまま
        expect(v.heading).toMatch(/の観光スポット$/);
    };
    it("市区町村の頁", () => {
        const all = cityTopics();
        expect(all.length).toBeGreaterThan(0);
        for (const t of all) check(cityView(t.prefSlug, t.city));
    });
    it("季節 × 種類の頁", () => {
        const all = seasonThemeTopics();
        expect(all.length).toBeGreaterThan(0);
        for (const t of all) check(seasonThemeView(t.season, t.categorySlug));
    });
    it("国の頁（検索に出す国だけ題を組む）", () => {
        for (const t of countryTopics()) {
            const v = countryView(t.code)!;
            if (t.spots.length >= MIN_INDEXABLE_COUNTRY) check(v);
            else expect(v.title).toBeUndefined();
        }
    });
});

/**
 * 地方の英語名（2026-12-02）: 近畿は「Kinki」。アプリの `PrefectureAreas`（英語の表示）と `/spots` の9地方の表に合わせた
 * （以前は「Kansai」で、同じ地方の英語名が画面ごとに割れていた）。「九州・沖縄」の頁は8地方の鍵なので「Kyushu & Okinawa」のまま
 */
describe("地方の英語名", async () => {
    const { REGION_EN, placeEn, seasonHeadingEn } = await import("../spotTopics");
    const { PREFECTURE_AREAS } = await import("../prefectures");

    it("🔴 近畿は Kinki（アプリと /spots の表と同じ）", () => {
        expect(REGION_EN["近畿"]).toBe("Kinki");
        expect(REGION_EN["近畿"]).toBe(PREFECTURE_AREAS.find((a) => a.name === "近畿")!.nameEn);
        expect(REGION_EN["九州・沖縄"]).toBe("Kyushu & Okinawa");
        expect(Object.values(REGION_EN).join(" ")).not.toContain("Kansai");
    });

    it("🔴 英語の題も Kinki（地方の切り口と季節の地方別）", () => {
        expect(placeEn({ kind: "region", region: "近畿", name: "近畿地方（関西）", slug: "kinki" })).toBe("Kinki");
        expect(seasonHeadingEn({ season: "autumn", area: "kinki" })).toBe("Autumn photo spots in Kinki");
        expect(themeView("temples-shrines", "kinki")!.headingEn).toBe("Temples & shrines photo spots in Kinki");
    });
});
