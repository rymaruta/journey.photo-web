import { describe, it, expect, vi } from "vitest";
import rawLedger from "../../content/spots.json";
import type { Spot } from "../../lib/data/spots";
import { buildSpotBodies, spotBodyJson, toSpotBody } from "../../lib/data/spotBody";
import * as route from "../app/data/spots/[file]/route";
import type { SpotSamplesFile } from "../../lib/data/spotSamples";
import { visitFactSlugs, visitFactsFor, visitView, type FactsFile } from "../../lib/data/spotVisitFacts";

/**
 * **アプリが撮影スポットの画面で読む本文（`/app/data/spots/<slug>.json`）の形を固定する。**
 *
 *   1. 下書きは作らない（確かめていない文をアプリに出さない）
 *   2. 確かめた印を必ず運ぶ——人の確認か、AI 照合の出典と日付（Web の出し分けと同じ）
 *   3. 運ぶ鍵を固定する（人名・製品名・確認者の要る項目を運ばない）
 *   4. 実際の台帳で、公開済みの全件にファイルができる
 */
const ledger = vi.hoisted(() => ({ spots: [] as unknown[] }));
vi.mock("../../lib/data/spots", () => ({ get SPOTS() { return ledger.spots; } }));

function spot(slug: string, over: Partial<Spot> = {}): Spot {
    return {
        spotId: `sp_${slug.padEnd(12, "0").slice(0, 12)}`,
        slug, name: slug, summary: "あ".repeat(40),
        description: "長い説明", highlights: ["見どころ"],
        seasonalGuide: [{ season: "autumn", text: "秋" }],
        timeOfDayGuide: [{ time: "night", text: "夜" }],
        compositionTips: ["構図"],
        region: { country: "日本", prefecture: "京都府", city: "京都市" },
        coords: { lat: 35.03, lng: 135.72 },
        officialWebsiteUrl: "https://example.example/",
        status: "review", draftedAt: "2026-09-24", draftedBy: "claude",
        sources: [{ field: "access", url: "https://example.example/a", checkedAt: "2026-09-24" }],
        createdAt: "2026-09-24T00:00:00.000Z", updatedAt: "2026-09-24T00:00:00.000Z",
        ...over,
    } as Spot;
}

const HUMAN = { status: "published" as const, verifiedBy: "運営", verifiedAt: "2026-09-25" };
const AI = {
    status: "published" as const,
    aiCheck: { checkedAt: "2026-09-26", delegatedBy: "rymaruta", sources: [{ url: "https://ja.wikipedia.org/wiki/x", title: "Wikipedia「x」" }] },
};
const ALLOWED = ["spotId", "slug", "name", "coords", "country", "timeZone", "description", "highlights", "seasonalGuide", "timeOfDayGuide",
    "compositionTips", "officialWebsiteUrl", "check", "cover", "samples", "visit"];

describe("アプリ向けの本文", () => {
    it("下書きは作らない・公開の条件を満たさない行も作らない", () => {
        expect(toSpotBody(spot("draft"))).toBeUndefined();
        // published と書いてあっても、確かめた印が無ければ作らない（出典の無い本文を配らない）
        expect(toSpotBody(spot("nomark", { status: "published" }))).toBeUndefined();
        // 印はあっても、公開の条件（座標など）を満たさない行は作らない（画面にも出ない行）
        expect(toSpotBody(spot("nocoords", { ...HUMAN, coords: undefined }))).toBeUndefined();
    });

    it("人が確かめた行は確認日を、AI 照合の行は出典と日付を運ぶ", () => {
        expect(toSpotBody(spot("h", HUMAN))?.check).toEqual({ kind: "human", verifiedAt: "2026-09-25" });
        expect(toSpotBody(spot("a", AI))?.check).toEqual({
            kind: "ai", checkedAt: "2026-09-26", sources: [{ url: "https://ja.wikipedia.org/wiki/x", title: "Wikipedia「x」" }],
        });
    });

    it("運ぶ鍵が固定されている（人名・製品名・確認者の要る項目を運ばない）", () => {
        for (const body of [toSpotBody(spot("h", HUMAN))!, toSpotBody(spot("a", AI))!]) {
            expect(Object.keys(body).filter((k) => !ALLOWED.includes(k)), body.slug).toEqual([]);
            const json = JSON.stringify(body);
            for (const banned of ["draftedBy", "verifiedBy", "delegatedBy", "claude", "rymaruta", "access", "parking", "運営"]) {
                expect(json, `${banned} を運んでいる`).not.toContain(banned);
            }
        }
    });

    it("国は日本の外の行だけ運ぶ（旅行プランの当日モードが時刻帯を引く）", () => {
        expect(toSpotBody(spot("jp", HUMAN))?.country).toBeUndefined();
        const fr = toSpotBody(spot("fr", { ...HUMAN, region: { country: "フランス", city: "パリ" } }))!;
        expect(fr.country).toBe("フランス");
        const jp2 = toSpotBody(spot("jp2", { ...HUMAN, region: { country: "日本", prefecture: "山形県" } }))!;
        expect("country" in jp2).toBe(false);
    });

    /// 時刻帯（2026-10-07）。台帳に書いた行だけ運ぶ。アプリ・旅行プランは国より先に使う
    it("時刻帯は台帳に書いた行だけ・前後の空白を落として運ぶ", () => {
        const syd = toSpotBody(spot("syd", { ...HUMAN, region: { country: "オーストラリア" }, timeZone: " Australia/Sydney " }))!;
        expect(syd.timeZone).toBe("Australia/Sydney");
        expect("timeZone" in toSpotBody(spot("jp3", HUMAN))!).toBe(false);
    });

    it("空の項目は鍵ごと出さない", () => {
        const body = toSpotBody(spot("e", { ...HUMAN, timeOfDayGuide: [], description: "  ",
            compositionTips: undefined }))!;
        expect(Object.keys(body).sort()).toEqual(["check", "coords", "highlights", "name", "officialWebsiteUrl", "seasonalGuide", "slug", "spotId"]);
    });

    /// Web の地図が、ピンを押したときに読む（2026-12-27）。地図の HTML には写真も出典も載せない
    it("代表写真は大きさと出典を必ず一緒に運び、地図のピンには載せない", () => {
        const body = toSpotBody((rawLedger as unknown as Spot[]).find((s) => s.slug === "tottori-sakyu")!)!;
        expect(body.cover).toMatchObject({ src: "/images/spots/thumb/tottori-sakyu.jpg", alt: "鳥取砂丘", width: expect.any(Number), height: expect.any(Number) });
        expect(body.cover!.credit).toMatchObject({ author: expect.any(String), license: expect.any(String), licenseUrl: expect.any(String), sourceUrl: expect.stringContaining("commons.wikimedia.org") });
        expect("cover" in toSpotBody(spot("nocover", HUMAN))!).toBe(false);
    });

    it("作例（Wikimedia Commons）を足す: 1枚ごとに作者・ライセンス・出典を持ち、無ければ鍵ごと無い", () => {
        const h = spot("h", HUMAN);
        const rec = {
            file: "File:A.jpg", pageUrl: "https://commons.wikimedia.org/wiki/File:A.jpg",
            thumbUrl: "https://upload.wikimedia.org/wikipedia/commons/thumb/a/ab/A.jpg/1280px-A.jpg",
            width: 1280, height: 853, author: "撮った人", license: "CC BY-SA 4.0",
            licenseUrl: "https://creativecommons.org/licenses/by-sa/4.0", pickedBy: "auto",
        };
        const file: SpotSamplesFile = { [h.spotId]: { slug: "h", name: "h", samples: [rec, { ...rec, file: "File:B.jpg", license: "CC BY-NC 2.0" }] } };
        const body = toSpotBody(h, file)!;
        expect(body.samples).toEqual([{
            src: rec.thumbUrl, width: 1280, height: 853, title: "A", author: "撮った人", license: "CC BY-SA 4.0",
            licenseUrl: rec.licenseUrl, sourceUrl: rec.pageUrl,
        }]);
        // 前からある鍵は変わらない（いまのアプリはこの鍵を知らないので読み飛ばす）
        const without = toSpotBody(h, {})!;
        expect("samples" in without).toBe(false);
        const { samples: _s, ...rest } = body;
        void _s;
        expect(rest).toEqual(without);
        // 下書きには付かない（本文ごと作らない）
        expect(toSpotBody(spot("d"), file)).toBeUndefined();
    });

    it("行く前に知りたい事実（visit）を足す: 1行ごとに出典を持ち、読んだ頁の一覧と委任者は運ばず、無ければ鍵ごと無い", () => {
        const h = spot("h", HUMAN);
        const SRC = { url: "https://example.lg.jp/kanko/access.html", title: "アクセス｜例の寺", readAt: "2026-12-23" };
        const facts: FactsFile = { spots: { h: {
            delegatedBy: "rymaruta", readPages: [SRC],
            access: [{ ...SRC, mode: "train", text: "例の駅から歩いて5分" }],
            // 出典の欠けた行と、期限のある行は運ばない（読み込みが落とす）
            fees: [{ ...SRC, text: "大人500円" }, { ...SRC, url: "", text: "子ども200円" }, { ...SRC, text: "2026年は無料" }],
        } } };
        const body = toSpotBody(h, {}, facts)!;
        expect(body.visit).toEqual({
            access: [{ ...SRC, mode: "train", text: "例の駅から歩いて5分" }],
            fees: [{ ...SRC, text: "大人500円" }],
        });
        const json = JSON.stringify(body);
        expect(json).not.toContain("readPages");
        expect(json).not.toContain("delegatedBy");
        expect(json).not.toContain("rymaruta");
        // 前からある鍵は変わらない（いまのアプリはこの鍵を知らないので読み飛ばす）
        const without = toSpotBody(h, {}, { spots: {} })!;
        expect("visit" in without).toBe(false);
        const { visit: _v, ...rest } = body;
        void _v;
        expect(rest).toEqual(without);
        // 下書きには付かない（本文ごと作らない）
        expect(toSpotBody(spot("d"), {}, { spots: { d: facts.spots.h } })).toBeUndefined();
    });

    it("route は force-static・知らない名前は出さない・同じ文字列を JSON で返す", async () => {
        ledger.spots = [spot("h", HUMAN), spot("a", AI), spot("d")];
        expect(route.dynamic).toBe("force-static");
        expect(route.dynamicParams).toBe(false);
        expect(route.generateStaticParams()).toEqual([{ file: "h.json" }, { file: "a.json" }]);
        const res = await route.GET(new Request("https://x/"), { params: Promise.resolve({ file: "a.json" }) });
        expect(res.headers.get("Content-Type")).toContain("application/json");
        expect(await res.text()).toBe(spotBodyJson("a.json"));
        const draft = await route.GET(new Request("https://x/"), { params: Promise.resolve({ file: "d.json" }) });
        expect(draft.status).toBe(404);
        expect(spotBodyJson("a")).toBeUndefined();
    });

    it("公開済みが0件でも仮の1件を返してビルドを落とさない（中身は null）", async () => {
        ledger.spots = [spot("d")];
        const params = route.generateStaticParams();
        expect(params).toHaveLength(1);
        const res = await route.GET(new Request("https://x/"), { params: Promise.resolve(params[0]) });
        expect(res.status).toBe(200);
        expect(await res.text()).toBe("null");
    });
});

describe("実際の台帳で作った本文", () => {
    const ledgerSpots = rawLedger as unknown as Spot[];
    const bodies = buildSpotBodies(ledgerSpots);

    it("公開済みの全件にでき、どれも印を持つ", () => {
        const published = ledgerSpots.filter((s) => s.status === "published").map((s) => s.slug).sort();
        expect(bodies.map((b) => b.slug).sort()).toEqual(published);
        for (const b of bodies) {
            expect(["human", "ai"], b.slug).toContain(b.check.kind);
            if (b.check.kind === "ai") expect(b.check.sources.length, b.slug).toBeGreaterThan(0);
        }
    });

    it("事実のファイルにある全件の本文に visit が入り、中身は Web の頁に渡すものと同じ", () => {
        const bySlug = new Map(bodies.map((b) => [b.slug, b]));
        const slugs = visitFactSlugs();
        expect(slugs.length).toBeGreaterThan(0);
        for (const slug of slugs) {
            const facts = visitFactsFor(slug);
            expect(bySlug.get(slug)?.visit, slug).toEqual(facts ? visitView(facts) : undefined);
        }
        expect(bodies.filter((b) => b.visit).length).toBe(slugs.filter((slug) => visitFactsFor(slug)).length);
    });

    it("1件の大きさが目安に収まり、`**` や製品名が無い", () => {
        for (const b of bodies) {
            const json = JSON.stringify(b);
            expect(Buffer.byteLength(json, "utf8"), b.slug).toBeLessThan(12_000);
            // 写真の作者名は外の人の表記のまま出す（Flickr の「**jpg」さんなど）ので、`**` は作者名を除いて見る
            expect(JSON.stringify(b, (key, value) => (key === "author" ? undefined : value)), b.slug).not.toContain("**");
            expect(json, b.slug).not.toContain("claude");
        }
    });
});
