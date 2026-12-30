import { describe, it, expect } from "vitest";
import zlib from "node:zlib";
import rawLedger from "../../../content/spots.json";
import legacyFreeze from "../../../content/spots-feed-legacy.json";
import type { Spot } from "../spots";
import { SPOT_IMAGES, type SpotImage } from "../spotImages";
import { buildSpotFeed, legacySpotFeed, LEGACY_SPOT_IDS, spotImageRatio, toSpotFeedItem } from "../spotFeed";
import {
    buildSpotShardFeed, fingerprint, shardKey, spotFeedFileJson, spotFeedFiles, spotShardFeed,
    COUNTRY_SHARD_KEYS, OTHER_KEY, SPOT_FEED_VERSION,
} from "../spotFeedShards";
import * as route from "../../../app/app/data/spot-feed/[file]/route";

/**
 * **数を増やした撮影スポットの置き場**（`/app/data/spot-feed/`・2026-10-07・`docs/spot-feed-sharding.md`）。
 *
 * 見張るもの:
 *   1. 索引と詳細が食い違わない（索引の全行が、その `shard` の詳細に1回だけ在る・詳細は `spots.json` の行と同じ）
 *   2. 索引に文を入れない（季節・時間帯は種類だけ・写真は有無と縦横比だけ）
 *   3. 大きさの上限（索引の1行・区分の1つ）
 *   4. 古いアプリの `spots.json` は固定した行のまま、今の上限に収まる
 *   5. 区分の指紋が iOS の `ValidatorStore.fingerprint` と同じ式
 */

const ledger = rawLedger as unknown as Spot[];

/** 索引の全行（区分の鍵つき） */
function indexRows(index: { shards: { key: string; spots: { spotId: string; slug: string }[] }[] }) {
    return index.shards.flatMap((s) => s.spots.map((row) => ({ ...row, shard: s.key })));
}

function spot(slug: string, over: Partial<Spot> = {}): Spot {
    return {
        spotId: `sp_${slug.padEnd(12, "0").slice(0, 12)}`,
        slug,
        name: slug,
        nameEn: `${slug} en`,
        reading: "よみ",
        aliases: ["別名", " "],
        summary: "概要の文" + "あ".repeat(40),
        description: "長い説明",
        seasonalGuide: [{ season: "spring", text: "春の文" }, { season: "autumn", text: "秋の文" }],
        timeOfDayGuide: [{ time: "goldenHour", text: "夕日の文" }],
        region: { country: "日本", prefecture: "東京都", city: "千代田区" },
        coords: { lat: 35.68, lng: 139.76 },
        category: "建築",
        highlights: ["見どころ"],
        officialWebsiteUrl: "https://example.example/",
        sources: [{ field: "access", url: "https://example.example/a", checkedAt: "2026-09-24" }],
        status: "published",
        verifiedBy: "運営",
        verifiedAt: "2026-09-25",
        draftedAt: "2026-09-24",
        createdAt: "2026-09-24T00:00:00.000Z",
        updatedAt: "2026-09-24T00:00:00.000Z",
        ...over,
    } as Spot;
}

const image: SpotImage = {
    wikidata: "Q1", file: "File:A.jpg", pageUrl: "https://commons.wikimedia.org/wiki/File:A.jpg",
    thumbUrl: "https://upload.wikimedia.org/a/640px-A.jpg", author: "撮った人", license: "CC BY-SA 4.0",
    licenseUrl: "https://creativecommons.org/licenses/by-sa/4.0", method: "wikidata-P18", fetchedAt: "2026-09-26",
    reviewedBy: "rymaruta", reviewedAt: "2026-09-26",
} as SpotImage;

describe("区分の鍵", () => {
    it("日本は県（jp-<スラッグ>）、海外は国（ISO の2文字）", () => {
        expect(shardKey({ region: { prefecture: "東京都" } })).toBe("jp-tokyo");
        expect(shardKey({ region: { prefecture: "北海道" } })).toBe("jp-hokkaido");
        expect(shardKey({ region: { prefecture: "沖縄県" } })).toBe("jp-okinawa");
        expect(shardKey({ region: { country: "フランス", prefecture: "イヴリーヌ県" } })).toBe("fr");
        expect(shardKey({ region: { country: "日本", prefecture: "京都府" } })).toBe("jp-kyoto");
        // アメリカは2つに割る（2026-12-26・500KB を超えた）
        expect(shardKey({ region: { country: "アメリカ", prefecture: "ハワイ州" } })).toBe("us-pacific");
        expect(shardKey({ region: { country: "アメリカ", prefecture: "ニューヨーク州" } })).toBe("us");
        expect(shardKey({ region: { country: "アメリカ" } })).toBe("us");
    });

    it("表に無い国・県の分からない日本の行も、どこかの区分に入る（落とさない）", () => {
        expect(shardKey({ region: { country: "どこかの国" } })).toBe(OTHER_KEY);
        expect(shardKey({ region: {} })).toBe("jp-other");
    });

    it("鍵は綴り [a-z0-9-] だけ（ファイル名・URL に使う）", () => {
        for (const key of Object.values(COUNTRY_SHARD_KEYS)) expect(key).toMatch(/^[a-z]{2}$/);
        for (const s of spotShardFeed().index.shards) expect(s.key).toMatch(/^[a-z0-9-]+$/);
    });
});

describe("索引と詳細（固定の台帳）", () => {
    const spots = [
        spot("tokyo-a"),
        spot("paris-b", { region: { country: "フランス", prefecture: "パリ", city: "パリ" }, seasonalGuide: [], timeOfDayGuide: [] }),
        spot("kyoto-c", { region: { country: "日本", prefecture: "京都府", city: "京都市" } }),
        spot("draft-d", { status: "review" }),
    ];
    const images = { "kyoto-c": image } as Record<string, SpotImage>;
    const feed = buildSpotShardFeed(spots, images);

    it("索引は配る行の全部。版と区分の表を持つ", () => {
        expect(feed.index.v).toBe(SPOT_FEED_VERSION);
        const slugs = indexRows(feed.index).map((s) => s.slug);
        expect(slugs.sort()).toEqual(buildSpotFeed(spots, images).map((s) => s.slug).sort());
        expect(slugs).not.toContain("draft-d");
        expect(feed.index.shards.map((s) => s.key)).toEqual(["fr", "jp-kyoto", "jp-tokyo"]);
    });

    it("索引の全行が、その区分の詳細に1回だけ在り、詳細の行は spots.json の行と同じ中身", () => {
        for (const row of indexRows(feed.index)) {
            const detail = JSON.parse(feed.shardJson.get(row.shard)!) as { spotId: string }[];
            expect(detail.filter((d) => d.spotId === row.spotId), row.slug).toHaveLength(1);
        }
        const total = [...feed.shardJson.values()].reduce((n, j) => n + JSON.parse(j).length, 0);
        expect(total, "詳細に索引に無い行がある").toBe(indexRows(feed.index).length);
        const kyoto = JSON.parse(feed.shardJson.get("jp-kyoto")!)[0];
        expect(kyoto).toEqual(JSON.parse(JSON.stringify(toSpotFeedItem(spots[2], images))));
    });

    it("区分の表（件数・大きさ・指紋）は配るファイルと合う", () => {
        for (const info of feed.index.shards) {
            const json = feed.shardJson.get(info.key)!;
            expect(info.count).toBe(JSON.parse(json).length);
            expect(info.bytes).toBe(Buffer.byteLength(json, "utf8"));
            expect(info.hash).toBe(fingerprint(json));
            // 索引の行と詳細の行は同じ並び・同じ数
            expect(info.spots.map((r) => r.spotId)).toEqual(JSON.parse(json).map((d: { spotId: string }) => d.spotId));
        }
    });

    /// 時刻帯（`timeZone`・2026-10-07 に台帳へ足した）は**詳細にだけ**載る（光の時刻はスポットの画面で使う）
    it("timeZone は詳細の行に載り、索引には載らない", () => {
        const taipei = spot("taipei-e", { region: { country: "台湾", prefecture: "台北市" }, timeZone: "Asia/Taipei" } as Partial<Spot>);
        const tz = buildSpotShardFeed([taipei], {});
        const key = tz.index.shards[0].key;
        expect(JSON.parse(tz.shardJson.get(key)!)[0].timeZone).toBe("Asia/Taipei");
        expect(JSON.stringify(tz.index)).not.toContain("timeZone");
    });

    it("索引に文を入れない。季節・時間帯は種類、写真は有無、別名は空を落とす", () => {
        const tokyo = feed.index.shards.find((s) => s.key === "jp-tokyo")!.spots.find((s) => s.slug === "tokyo-a")!;
        expect(tokyo).toEqual({
            spotId: "sp_tokyo-a00000", slug: "tokyo-a", name: "tokyo-a", nameEn: "tokyo-a en", reading: "よみ",
            aliases: ["別名"], region: { prefecture: "東京都", city: "千代田区" }, coords: { lat: 35.68, lng: 139.76 },
            category: "建築", stage: "published", seasons: ["spring", "autumn"], times: ["goldenHour"],
        });
        const rows = feed.index.shards.flatMap((s) => s.spots);
        expect(rows.find((s) => s.slug === "kyoto-c")!.hasImage).toBe(true);
        expect("hasImage" in tokyo, "写真の無い行に有ると書いている").toBe(false);
        const paris = rows.find((s) => s.slug === "paris-b")!;
        expect("seasons" in paris || "times" in paris || "hasImage" in paris, "空の種類を鍵ごと出している").toBe(false);
        const json = JSON.stringify(feed.index);
        for (const banned of ["春の文", "夕日の文", "概要の文", "summary", "image\"", "draftedAt", "verifiedAt", "長い説明"]) {
            expect(json, `${banned} が索引に乗っている`).not.toContain(banned);
        }
    });
});

describe("ar（写真の縦横比・2026-12-27 アプリの頭の写真を切らずに見せる）", () => {
    const sized = (width: number, height: number) =>
        ({ ...image, local: { src: "/images/spots/x.jpg", width, height } }) as SpotImage;

    it("幅 ÷ 高さを小数3桁に丸める。寸法が無い・0・負・数でないものは出さない", () => {
        expect(spotImageRatio(sized(960, 640))).toBe(1.5);
        expect(spotImageRatio(sized(960, 720))).toBe(1.333);
        expect(spotImageRatio(sized(640, 960))).toBe(0.667);
        expect(spotImageRatio(image), "サイトに置いていない写真").toBeUndefined();
        expect(spotImageRatio(undefined)).toBeUndefined();
        for (const [w, h] of [[0, 640], [960, 0], [-960, 640], [NaN, 640], [Infinity, 640]]) {
            expect(spotImageRatio(sized(w, h)), `${w}x${h}`).toBeUndefined();
        }
    });

    it("索引（hasImage の隣）と詳細（image の中）に同じ値で載る。分からない行は鍵ごと出さない", () => {
        const built = buildSpotShardFeed([spot("has-a"), spot("bare-b"), spot("none-c")],
            { "has-a": sized(960, 720), "bare-b": image });
        const rows = built.index.shards.flatMap((s) => s.spots);
        const detail = [...built.shardJson.values()].flatMap((j) => JSON.parse(j) as { slug: string; image?: { ar?: number } }[]);
        const has = rows.find((r) => r.slug === "has-a")!;
        expect([has.hasImage, has.ar]).toEqual([true, 1.333]);
        expect(detail.find((r) => r.slug === "has-a")!.image!.ar).toBe(1.333);
        const bare = rows.find((r) => r.slug === "bare-b")!;
        expect(bare.hasImage).toBe(true);
        expect("ar" in bare).toBe(false);
        expect("ar" in detail.find((r) => r.slug === "bare-b")!.image!).toBe(false);
        expect("ar" in rows.find((r) => r.slug === "none-c")!).toBe(false);
    });

    it("本番の索引: サイトに置いた写真のある行は全部、元の寸法どおりの縦横比を持つ", () => {
        const rows = spotShardFeed().index.shards.flatMap((s) => s.spots);
        expect(rows.filter((r) => r.hasImage && SPOT_IMAGES[r.slug]?.local && !r.ar).map((r) => r.slug), "写真を置いたのに寸法が無い").toEqual([]);
        expect(rows.filter((r) => r.ar).length).toBeGreaterThan(1000);
        expect(rows.filter((r) => !r.hasImage && r.ar !== undefined)).toEqual([]);
        for (const r of rows) {
            if (!r.ar) continue;
            const { width, height } = SPOT_IMAGES[r.slug].local!;
            expect(Math.abs(r.ar - width / height), r.slug).toBeLessThanOrEqual(0.0005001);
        }
    });

    /** 前の版のアプリが読む `spots.json` は形を変えない（上限 1,000KB に迫っている） */
    it("古い spots.json には載せない", () => {
        expect(legacySpotFeed(buildSpotFeed(ledger)).filter((s) => s.image && "ar" in s.image)).toEqual([]);
    });
});

describe("pagePhotos（頁に代表写真か作例がある・2026-11-29 アプリの「最初の1枚」の誘い）", () => {
    it("頁の判定と同じ関数で付ける。代表写真のある行だけ true、無い行は鍵ごと出さない", () => {
        const cover = spot("cover-a", {
            coverImage: { src: "/images/spots/cover-a.jpg", alt: "a", credit: "運営", license: "owner", checkedAt: "2026-09-25", verifiedPlace: true },
        } as Partial<Spot>);
        const bare = spot("bare-b");
        const built = buildSpotShardFeed([cover, bare], {});
        const rows = built.index.shards.flatMap((s) => s.spots);
        expect(rows.find((r) => r.slug === "cover-a")!.pagePhotos).toBe(true);
        expect("pagePhotos" in rows.find((r) => r.slug === "bare-b")!, "写真の無い頁に有ると書いている").toBe(false);
        // 詳細（区分のファイル）には載せない（索引だけの印）
        expect([...built.shardJson.values()].join("")).not.toContain("pagePhotos");
    });

    it("本番の索引: 代表写真か作例のある公開行に付く（アプリが「古い索引」と見分けられる数）", () => {
        const rows = spotShardFeed().index.shards.flatMap((s) => s.spots);
        const marked = rows.filter((r) => r.pagePhotos).length;
        expect(marked).toBeGreaterThan(100);
        expect(marked).toBeLessThan(rows.length);
    });
});

describe("指紋（iOS の ValidatorStore.fingerprint と同じ式）", () => {
    it("長さ + FNV-1a 64 ビットの16進", () => {
        // FNV-1a 64 の公開されている検査値
        expect(fingerprint("")).toBe("0-cbf29ce484222325");
        expect(fingerprint("a")).toBe("1-af63dc4c8601ec8c");
        expect(fingerprint("foobar")).toBe("6-85944171f73967e8");
        // 長さは UTF-8 のバイト数（iOS は Data の長さ）
        expect(fingerprint("春").startsWith("3-")).toBe(true);
    });
});

describe("実際の台帳", () => {
    const feed = spotShardFeed();
    const indexJson = JSON.stringify(feed.index);
    const published = ledger.filter((s) => s.status === "published");

    it("公開済みの全行が索引に載り、国の分からない区分に落ちた行は無い", () => {
        const rows = indexRows(feed.index);
        expect(rows.map((s) => s.spotId).sort()).toEqual(published.map((s) => s.spotId).sort());
        const lost = (rows as unknown as { shard: string; slug: string; region: { country?: string; prefecture?: string } }[]).filter((s) => s.shard === OTHER_KEY || s.shard === "jp-other").map((s) => `${s.slug}(${s.region.country ?? s.region.prefecture})`);
        expect(lost, "COUNTRY_SHARD_KEYS に国を足す・県の綴りを直す").toEqual([]);
    });

    /** 確認中の行も含め、台帳に出る国は全部区分の鍵を持つ（公開した日に `other` に落ちない） */
    it("台帳に出る国は全部 COUNTRY_SHARD_KEYS にある", () => {
        const missing = [...new Set(ledger.map((s) => s.region?.country?.trim()).filter((c): c is string => !!c && c !== "日本"))]
            .filter((c) => !COUNTRY_SHARD_KEYS[c]);
        expect(missing, "COUNTRY_SHARD_KEYS に国を足す").toEqual([]);
        expect(new Set(Object.values(COUNTRY_SHARD_KEYS)).size, "鍵が重なっている").toBe(Object.keys(COUNTRY_SHARD_KEYS).length);
    });

    /**
     * 索引の1行の目安は 400 バイト（minify）。2026-10-07 の実測は約 360 バイト（gzip 込みで約 80 バイト）。
     * 1万件で約 3.6MB（gzip 約 0.8MB）。超えるなら項目を見直すか、索引も地域で割る（設計の文書）
     * 2026-12-06: 海外の行は国名・地域名・読みが長く、平均が 400 バイトを超えた（7,250 件で 400.15）。
     * 1行の目安を 420 バイトに上げた。1万件で約 4.2MB だが、索引そのものの上限（下）と gzip の上限は別の検査で守る
     * 2026-12-25: 公開が1万件を超えたので、索引そのものの上限を 4MB → 4.5MB に上げた（gzip は約 0.75MB）。
     * 地域で割るのは、版 2 を読めるアプリが行き渡ってから（先に割ると、古いアプリの一覧が 1,079件に戻る）
     */
    it("索引の1行あたりの大きさが目安に収まる", () => {
        const perRow = Buffer.byteLength(indexJson, "utf8") / indexRows(feed.index).length;
        expect(perRow, `索引が1行 ${perRow.toFixed(0)} バイト`).toBeLessThan(420);
        expect(Buffer.byteLength(indexJson, "utf8"), "索引そのものの上限（4.5MB）").toBeLessThan(4_500_000);
        expect(zlib.gzipSync(indexJson).length).toBeLessThan(1_000_000);
    });

    /** 区分1つの上限は 500KB（minify）。超えたら区分を割る（日本は地方 → 県・`shardKey`） */
    it("区分の1つが上限に収まる", () => {
        for (const s of feed.index.shards) {
            expect(s.bytes, `${s.key} が ${s.bytes} バイト。区分を割る（shardKey）`).toBeLessThan(500_000);
        }
    });

    it("配るファイルの一覧と中身が route と合う（索引・各区分・無い名前は 404）", async () => {
        expect(route.dynamic).toBe("force-static");
        expect(route.generateStaticParams().map((p) => p.file)).toEqual(spotFeedFiles());
        expect(spotFeedFiles()).toContain("index.json");
        for (const file of spotFeedFiles()) {
            const res = await route.GET(new Request("https://x.example"), { params: Promise.resolve({ file }) });
            expect(res.headers.get("Content-Type")).toContain("application/json");
            expect(await res.text()).toBe(spotFeedFileJson(file));
        }
        const missing = await route.GET(new Request("https://x.example"), { params: Promise.resolve({ file: "nope.json" }) });
        expect(missing.status).toBe(404);
        expect(spotFeedFileJson("../spots.json")).toBeUndefined();
    });
});

describe("古いアプリの spots.json（2026-10-07 に固定）", () => {
    const items = buildSpotFeed(ledger);

    /** 🔴 **一覧を増やさない。** 増やすと古いアプリの索引が上限（950KB）を超える */
    it("固定した行は 1,079 件のまま", () => {
        expect((legacyFreeze as { frozenAt: string }).frozenAt).toBe("2026-10-07");
        expect(LEGACY_SPOT_IDS.size).toBe(1079);
    });

    it("固定した行のうち配っているものは全部載り、それ以外は載らない。今の上限に収まる", () => {
        const legacy = legacySpotFeed(items);
        expect(legacy.every((s) => LEGACY_SPOT_IDS.has(s.spotId))).toBe(true);
        expect(legacy.map((s) => s.spotId).sort()).toEqual(items.filter((s) => LEGACY_SPOT_IDS.has(s.spotId)).map((s) => s.spotId).sort());
        // 2026-10-11: 950KB → 1,000KB。作例から代表写真を埋め、固定の行で写真の出る行が 787 → 936 に
        // なった（924KB → 966KB・gzip 247KB → 255KB）。増えたのは意図した中身（今のアプリが読む写真）
        expect(Buffer.byteLength(JSON.stringify(legacy), "utf8")).toBeLessThan(1_000_000);
    });
});
