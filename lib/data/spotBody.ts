// lib/data/spotBody.ts（サーバー専用）
//
// **アプリ（iOS）が撮影スポットの画面で読む本文。** 場所ごとに1ファイル
// （`out/app/data/spots/<slug>.json`・`app/app/data/spots/[file]/route.ts`）。
// 索引（`spotFeed.ts`）に全部の本文を入れると約 700KB になるので、開いた場所の
// 分だけ取りに行く形にした（1件 約 2KB）。
//
// ## 載せるもの（2026-09-27）
//
//   name・coords（2026-09-30・Web の投稿画面がスポットを引き継ぐため）・country・
//   timeZone（台帳に書いた行だけ・2026-10-07・光の時刻の時計）・
//   description・highlights・seasonalGuide・timeOfDayGuide・compositionTips・
//   officialWebsiteUrl と、**確かめた印**（`check`）:
//     - 人が確かめた行   → { kind: "human", verifiedAt }（画面は「情報の最終確認（運営）」）
//     - AI 照合の行      → { kind: "ai", checkedAt, sources }（画面は「出典: …（AI 照合 日付）」）
//   Web の `SpotGuideClient` と同じ出し分け。**出典の無い本文は配らない。**
//
//   **代表写真**（`cover`・2026-12-27）: 写真・大きさ・出典。Web の地図のシートが読む
//
//   **作例**（`samples`・2026-10-03）: Wikimedia Commons の自由に使える写真（最大6枚・
//   `lib/data/spotSamples.ts`）。1枚ごとに作者・ライセンス・出典（Commons のページ）を
//   必ず持つ——アプリは写真の下にこの3つを出す。**後から足した項目**なので、知らない
//   アプリ（いまの iOS）は読み飛ばす。無いスポットは鍵ごと出さない
//
// ## 載せないもの
//
//   下書き（`isPublished` でない行）はファイルごと作らない——確かめていない文を
//   アプリに出さない。台帳のアクセス・駐車場・注意点（確認者つきの出典が要る項目）、
//   draftedBy（製品名）、verifiedBy（人名）も運ばない。
//
// ## 行く前に知りたい事実（`visit`・2026-12-23）
//
//   公式サイトの頁で読んだ事実（見頃・行き方・駐車場・時間・料金・撮影の決まり）。置き場は
//   `content/spot-visit-facts.json`、形は Web の頁に渡すものと同じ（`visitView`）——**1行ごとに
//   出典（頁の URL・題・読んだ日）を持つ**。アプリは「公式サイトより・〇月〇日確認」と出典のリンクを
//   必ず一緒に出すこと（2026-11-11 owner 承認の条件）。読んだ頁の一覧と委任者は運ばない。
//   台帳の `access`・`parking`（人の確認者つき）とは別物で、そちらは今も運ばない。
//   **後から足した項目**なので、知らないアプリは読み飛ばす。事実の無いスポットは鍵ごと出さない
//
// 🔴 このモジュールは台帳（`SPOTS`）を値で読む。**`"use client"` から import しない**。

import { SPOTS, type Spot } from "./spots";
import { visibleSpots, isVerified, isPublished, hasAiCheck } from "../utils/spotGuide";
import { spotSamples, type SpotSample, type SpotSamplesFile } from "./spotSamples";
import { spotCoverImage, spotCoverSize } from "./spotImages";
import { topicCardCover, type TopicCard } from "./spotTopics";
import { visitFactsFor, visitView, type FactsFile, type SpotVisitFactsView } from "./spotVisitFacts";

export type SpotBodyCheck =
    | { kind: "human"; verifiedAt: string }
    | { kind: "ai"; checkedAt: string; sources: { url: string; title: string }[] };

export type SpotBody = {
    spotId: string;
    slug: string;
    /**
     * 名前と座標（約1km精度・台帳のまま）。**Web の投稿画面が読む**——スポットの画面から
     * 投稿するとき、画面に出す名前と送る `spotId` を同じ1本から取り、写真がその近くで
     * 撮られたかを確かめる（`lib/utils/spotUpload.ts`）。索引（約 865KB）は重いので読まない
     */
    name: string;
    coords?: { lat: number; lng: number };
    /**
     * 国（台帳の `region.country`）。**日本の外の行だけ**——旅行プランの当日モードが、光の時刻を
     * その土地の時計で言うのに使う（`timeZoneForCountry`）。日本の行は持たない（無ければ日本）
     */
    country?: string;
    /**
     * 時刻帯（台帳の行の `timeZone`・IANA 名・2026-10-07）。**台帳に書いた行だけ**。アプリと旅行プランは
     * これを国より先に使う（`spotTimeZone`）。後から足した項目なので、知らないアプリは読み飛ばす
     */
    timeZone?: string;
    description?: string;
    highlights?: string[];
    seasonalGuide?: { season: string; text: string }[];
    timeOfDayGuide?: { time: string; text: string }[];
    compositionTips?: string[];
    officialWebsiteUrl?: string;
    check: SpotBodyCheck;
    /**
     * 代表写真と出典（作者・ライセンス・出典の頁）。Web の地図が、ピンを押したときに1件だけ読む（`useSpotCover`・2026-12-27）。
     * 出すときは出典を必ず一緒に。無ければ鍵ごと無い。後から足した項目なので、知らないアプリは読み飛ばす
     */
    cover?: NonNullable<TopicCard["cover"]> & { width: number; height: number };
    /** 作例（Wikimedia Commons・作者とライセンスと出典つき）。無ければ鍵ごと無い */
    samples?: SpotSample[];
    /**
     * 行く前に知りたい事実（公式サイトの頁で読んだもの・1行ごとに出典つき）。無ければ鍵ごと無い。
     * 形は `SpotVisitFactsView`（`spotVisitFactsCore.ts`）
     */
    visit?: SpotVisitFactsView;
};

function compact<T extends object>(obj: T): T {
    return Object.fromEntries(Object.entries(obj).filter(([, v]) => v !== undefined)) as T;
}

function nonEmpty<T>(list: T[] | undefined): T[] | undefined {
    return list && list.length > 0 ? list : undefined;
}

function coverOf(spot: Spot): SpotBody["cover"] {
    const cover = topicCardCover(spot);
    const size = spotCoverSize(spot);
    return cover && size ? { ...cover, ...size } : undefined;
}

/** 台帳の1件を本文の形へ。**公開済みでなければ undefined**（下書きは配らない） */
export function toSpotBody(spot: Spot, samplesFile?: Readonly<SpotSamplesFile>, factsFile?: FactsFile): SpotBody | undefined {
    if (!isPublished(spot)) return undefined;
    let check: SpotBodyCheck;
    if (isVerified(spot) && spot.verifiedAt) {
        check = { kind: "human", verifiedAt: spot.verifiedAt };
    } else if (hasAiCheck(spot) && spot.aiCheck) {
        check = {
            kind: "ai",
            checkedAt: spot.aiCheck.checkedAt,
            sources: spot.aiCheck.sources.map((s) => ({ url: s.url, title: s.title })),
        };
    } else {
        // 公開済みなのに印が無い行は作らない（出典の無い本文を配らない）
        return undefined;
    }
    const visit = visitFactsFor(spot.slug, factsFile);
    return compact({
        spotId: spot.spotId,
        slug: spot.slug,
        name: spot.name,
        coords: spot.coords ? { lat: spot.coords.lat, lng: spot.coords.lng } : undefined,
        country: spot.region?.country && spot.region.country.trim() !== "日本" ? spot.region.country.trim() : undefined,
        timeZone: spot.timeZone?.trim() || undefined,
        description: spot.description?.trim() ? spot.description : undefined,
        highlights: nonEmpty(spot.highlights),
        seasonalGuide: nonEmpty(spot.seasonalGuide)?.map((g) => ({ season: g.season, text: g.text })),
        timeOfDayGuide: nonEmpty(spot.timeOfDayGuide)?.map((g) => ({ time: g.time, text: g.text })),
        compositionTips: nonEmpty(spot.compositionTips),
        officialWebsiteUrl: spot.officialWebsiteUrl || undefined,
        check,
        cover: coverOf(spot),
        // 代表写真と同じ1枚は除く（2026-10-11 レビュー: 作例から上げた代表写真が作例の先頭にも出ていた。
        // 画面の `SpotGuidePage` と同じ）
        samples: nonEmpty(spotSamples(spot, { file: samplesFile, exclude: [spotCoverImage(spot)?.sourceUrl] })),
        visit: visit ? visitView(visit) : undefined,
    });
}

/** 純関数。テストは固定の台帳を渡す。**母集合は `visibleSpots`**（画面と同じ） */
export function buildSpotBodies(spots: readonly Spot[], samplesFile?: Readonly<SpotSamplesFile>): SpotBody[] {
    return visibleSpots(spots).flatMap((s) => {
        const body = toSpotBody(s, samplesFile);
        return body ? [body] : [];
    });
}

/**
 * 台帳の配列ごとの本文と、綴りから引く表。**配列ごとに1回だけ作る**（`publishedVisibleOf` などと同じ形）。
 *
 * 2026-12-22: `spotBodyJson` が1件返すたびに全件を作り直していて、本番のビルド（7,250 件）が
 * 件数の2乗で遅くなっていた（1件 約0.3 秒）
 */
type BodyIndex = { list: readonly SpotBody[]; bySlug: ReadonlyMap<string, SpotBody> };
const bodyIndexCache = new WeakMap<readonly Spot[], BodyIndex>();
function bodyIndexOf(spots: readonly Spot[]): BodyIndex {
    let index = bodyIndexCache.get(spots);
    if (!index) {
        const list = buildSpotBodies(spots);
        const bySlug = new Map<string, SpotBody>();
        // 同じ綴りが2件あれば先の行（前の `find` と同じ）
        for (const b of list) if (!bySlug.has(b.slug)) bySlug.set(b.slug, b);
        index = { list, bySlug };
        bodyIndexCache.set(spots, index);
    }
    return index;
}

/** 実際に配る本文 */
export function spotBodies(): readonly SpotBody[] {
    return bodyIndexOf(SPOTS).list;
}

/** ファイル名（`<slug>.json`）から配る文字列。無ければ undefined。**minify** */
export function spotBodyJson(file: string): string | undefined {
    if (!file.endsWith(".json")) return undefined;
    const body = bodyIndexOf(SPOTS).bySlug.get(file.slice(0, -".json".length));
    return body ? JSON.stringify(body) : undefined;
}
