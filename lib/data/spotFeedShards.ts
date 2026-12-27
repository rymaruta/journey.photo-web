// lib/data/spotFeedShards.ts（サーバー専用）
//
// **撮影スポットを数千〜数万件に増やすための、分けた置き場**（2026-10-07）。
// 設計は `docs/spot-feed-sharding.md`。
//
//   /app/data/spot-feed/index.json   軽い索引（全件）。地図のピン・名前で探す・季節/時間帯で絞る・
//                                    ホームの段・近くの撮影地の候補に要る最小限だけ
//   /app/data/spot-feed/<区分>.json  区分ごとの詳細。**行は `spots.json` の行と同じ中身**
//                                    （`toSpotFeedItem`）——写真・概要・季節/時間帯の文・時刻帯
//
// 区分の鍵（`shardKey`）は**アプリにとって意味の無い札**として扱わせる（アプリは索引の
// `shards[].key` と、その下の行だけを見る）。区分が大きくなったら、アプリを変えずに
// サーバーだけで割り直せる（2026-11-14 に日本を地方 → 県ごとに割り直した）。
//
// 古いアプリが読む `/app/data/spots.json` は `spotFeed.ts` のまま、**2026-10-07 の公開行に固定**
// （`content/spots-feed-legacy.json`・`legacySpotFeed`）。これ以上は増やさない。
//
// 🔴 台帳（`SPOTS`）を値で読む。**`"use client"` から import しない**。

import { SPOTS, type Spot } from "./spots";
import { SPOT_IMAGES, type SpotImage } from "./spotImages";
import { buildSpotFeed, type SpotFeedItem } from "./spotFeed";
import { prefectureByName } from "./prefectures";
import { spotSights, type SpotSight } from "./seasonWords";
import fameTable from "@/content/spot-fame.json";
import { spotPageHasEditorialPhotos } from "@/lib/server/spotPagePhotos";

/** 索引の形の版。**形を互換なしに変えるときだけ上げる**（アプリは知らない版なら古い `spots.json` に戻る） */
export const SPOT_FEED_VERSION = 1;

/**
 * 国（台帳の `region.country`・日本語表記）→ 区分の鍵（ISO 3166-1 alpha-2 の小文字）。
 * **台帳に出る国だけ**（`sunTimes.ts` の `COUNTRY_TIME_ZONES` と同じ持ち方）。
 * 無い国は `OTHER_KEY` に入る——テスト（`spotFeedShards.test.ts`）が公開行の国を全部見張る
 */
export const COUNTRY_SHARD_KEYS: Readonly<Record<string, string>> = {
    フランス: "fr",
    スペイン: "es",
    フィンランド: "fi",
    イタリア: "it",
    ドイツ: "de",
    チェコ: "cz",
    スイス: "ch",
    ギリシャ: "gr",
    イギリス: "gb",
    オランダ: "nl",
    ポルトガル: "pt",
    クロアチア: "hr",
    バチカン市国: "va",
    オーストリア: "at",
    // 2026-10-07 に台帳へ足した海外の行（確認中・#299）。公開したときに `other` へ落ちないよう先に持つ
    台湾: "tw",
    韓国: "kr",
    タイ: "th",
    アメリカ: "us",
    カナダ: "ca",
    ベトナム: "vn",
    シンガポール: "sg",
    香港: "hk",
    マカオ: "mo",
    中国: "cn",
    インドネシア: "id",
    マレーシア: "my",
    インド: "in",
    スリランカ: "lk",
    トルコ: "tr",
    ヨルダン: "jo",
    アラブ首長国連邦: "ae",
    モロッコ: "ma",
    エジプト: "eg",
    イラン: "ir",
    メキシコ: "mx",
    ペルー: "pe",
    アルゼンチン: "ar",
    オーストラリア: "au",
    ニュージーランド: "nz",
    ジンバブエ: "zw",
    アイスランド: "is",
    ノルウェー: "no",
    デンマーク: "dk",
    スウェーデン: "se",
    アイルランド: "ie",
    ハンガリー: "hu",
    ポーランド: "pl",
    ベルギー: "be",
    スロベニア: "si",
    // 2026-10-08 に台帳へ足したアジアの行（確認中）。公開したときに `other` へ落ちないよう先に持つ
    カンボジア: "kh",
    フィリピン: "ph",
    // 2026-10-08 アジアの撮影スポット第3弾（確認中）
    ラオス: "la",
    ミャンマー: "mm",
    モンゴル: "mn",
    ウズベキスタン: "uz",
    ジョージア: "ge",
    // 2026-10-08 アメリカ大陸・オセアニア・南アジア・中東・アフリカ（確認中）
    ブラジル: "br",
    チリ: "cl",
    ネパール: "np",
    南アフリカ: "za",
    ケニア: "ke",
    タンザニア: "tz",
    // 2026-12-22 海外の第13束で台帳に足した国
    ルクセンブルク: "lu",
    モナコ: "mc",
    マルタ: "mt",
    スロバキア: "sk",
    ルーマニア: "ro",
    ブルガリア: "bg",
    セルビア: "rs",
    モンテネグロ: "me",
    "ボスニア・ヘルツェゴビナ": "ba",
    エストニア: "ee",
    ラトビア: "lv",
    リトアニア: "lt",
    アルメニア: "am",
    ブルネイ: "bn",
    ブータン: "bt",
    チュニジア: "tn",
    ナミビア: "na",
    モーリシャス: "mu",
    ボリビア: "bo",
    キューバ: "cu",
    コスタリカ: "cr",
    フィジー: "fj",
    パラオ: "pw",
};

/** 表に無い国・県の分からない日本の行 */
export const OTHER_KEY = "other";
const JAPAN_UNKNOWN_KEY = "jp-other";

/**
 * アメリカのうち、太平洋の側の州（区分 `us-pacific`）。ほかの州と領は `us`。
 * 2026-12-26: 写真を足して `us` が 520KB になり、区分の上限（500KB）を超えたので2つに割った（約 180KB と 340KB）。
 * 州ごと（40あまり）にしないのは、1州 数件が多く、要求が細かくなりすぎるため
 */
const US_PACIFIC_STATES: ReadonlySet<string> = new Set([
    "カリフォルニア州", "ハワイ州", "アラスカ州", "ワシントン州", "オレゴン州", "ネバダ州",
]);

/**
 * 1行の区分の鍵。日本は県（`jp-<県のスラッグ>`・47区分）、海外は国（アメリカだけ2つ）。
 * 2026-10-07 判断: 日本を県で割ると、そのころは1区分20件前後で要求が細かすぎた（地方・8区分 約130件・約110KB）。
 *
 * **2026-11-14: 地方 → 県に割り直した。** owner の「県ごとに100」（2026-10-30）で国内が増え、観光第9束の
 * 分で `jp-chubu`（9県）が 555KB になり、上限（`SHARD_MAX_BYTES`・500KB）を超えた。県なら1区分 約100件・約100KB。
 * アプリは索引の `shards` に従って読むので、サーバーだけで割り直せた（iOS の `Sources/` は鍵の名前に依存しない）。
 * 県の分からない日本の行は `jp-other`
 */
export function shardKey(item: Pick<SpotFeedItem, "region">): string {
    const country = item.region?.country?.trim();
    if (country === "アメリカ" && US_PACIFIC_STATES.has(item.region?.prefecture?.trim() ?? "")) return "us-pacific";
    if (country && country !== "日本") return COUNTRY_SHARD_KEYS[country] ?? OTHER_KEY;
    const pref = prefectureByName(item.region?.prefecture);
    return pref ? `jp-${pref.slug}` : JAPAN_UNKNOWN_KEY;
}

/**
 * 索引の1行。**文は入れない**（季節・時間帯は「種類」だけ・写真は「有る」と縦横比だけ）。
 * 名前の鍵は `spots.json` の行と同じ（アプリは同じ読み方で読む）
 */
export type SpotIndexRow = {
    spotId: string;
    slug: string;
    name: string;
    nameEn?: string;
    reading?: string;
    /** 別名（`spot-search.json` と同じもの）。アプリの「さがす」が当てる */
    aliases?: string[];
    region: SpotFeedItem["region"];
    coords?: { lat: number; lng: number };
    category?: string;
    stage: SpotFeedItem["stage"];
    /** 季節の案内がある季節（文は詳細） */
    seasons?: string[];
    /** 時間帯の案内がある時間帯（文は詳細） */
    times?: string[];
    /**
     * 見どころ（桜 `sakura`・紅葉 `koyo`・雪景色 `snow`）。季節の案内の文から作る（`spotSights`）。2026-12-24（iOS の札 #807）。
     * アプリの「探す」の札と一覧の絞り込みが読む。無い行は鍵ごと出さない。索引だけに載せる
     */
    sights?: SpotSight[];
    /** 写真（`image`）が詳細にある */
    hasImage?: true;
    /**
     * その写真の縦横比（幅 ÷ 高さ・小数3桁まで・`spotImageRatio`）。2026-12-27。詳細の `image.ar` と同じ値。
     * アプリの観光スポットの頁が、写真の住所が届く前から枠の高さを決めるために読む（届いてから下の字を動かさない）。
     * 分からない行は鍵ごと出さない。鍵を `ar` と短くしたのは、約1万行の索引に載るから
     */
    ar?: number;
    /**
     * 頁に代表写真か作例がある（`spotPageHasEditorialPhotos`・利用者の写真は数えない）。2026-11-29。
     * アプリの「最初の1枚」の誘いが、写真の並ぶ頁に誘わないために読む。**頁の写真の数え方（`spotPageEditorialPhotoCount`）と同じ関数**
     */
    pagePhotos?: true;
    /**
     * どれくらい知られた所か（1〜9・`content/spot-fame.json`・`scripts/spot-fame.mjs`）。2026-12-23。
     * アプリの「AI に聞く」の並びのための印。**数の無い行と 0 の行は鍵ごと出さない**。
     * 索引だけに載せる（詳細の区分に入れると、中身と指紋が変わって全端末が取り直す）
     */
    fame?: number;
};

/**
 * 区分1つ。**索引の行は区分ごとに入れる**（行ごとに区分の名前を書くと 1行 約20バイト重い）。
 * 詳細は `/app/data/spot-feed/<key>.json`
 */
export type SpotShardInfo = {
    key: string;
    /** 行の数 */
    count: number;
    /** 区分のファイルの大きさ（minify・UTF-8 のバイト数） */
    bytes: number;
    /**
     * 区分のファイルの指紋（長さ + FNV-1a 64 ビットの16進。iOS の `ValidatorStore.fingerprint` と同じ式）。
     * **アプリは端末の控えの指紋が同じなら取りに行かない**（区分ごとの 304 の往復も要らない）
     */
    hash: string;
    /** この区分の索引の行（並びは台帳の順） */
    spots: SpotIndexRow[];
};

export type SpotIndexFile = {
    v: number;
    shards: SpotShardInfo[];
};

/** 長さ + FNV-1a（64 ビット）。iOS の `ValidatorStore.fingerprint` と同じ（暗号の強さは要らない） */
export function fingerprint(text: string): string {
    const bytes = Buffer.from(text, "utf8");
    // BigInt のリテラル（`0x…n`）は tsconfig の target（ES2017）で書けないので BigInt() で作る
    let hash = BigInt("0xcbf29ce484222325");
    const prime = BigInt("0x100000001b3");
    const mask = BigInt("0xffffffffffffffff");
    for (const b of bytes) {
        hash ^= BigInt(b);
        hash = (hash * prime) & mask;
    }
    return `${bytes.length}-${hash.toString(16)}`;
}

function compact<T extends object>(obj: T): T {
    return Object.fromEntries(Object.entries(obj).filter(([, v]) => v !== undefined)) as T;
}

const SPOT_FAME: Readonly<Record<string, number>> = fameTable;

/** 詳細の行（`toSpotFeedItem`）と台帳の行から、索引の行 */
export function toSpotIndexRow(item: SpotFeedItem, spot: Spot | undefined): SpotIndexRow {
    const aliases = (spot?.aliases ?? []).map((a) => a.trim()).filter((a) => a);
    const sights = spot ? spotSights(spot) : [];
    return compact({
        spotId: item.spotId,
        slug: item.slug,
        name: item.name,
        nameEn: item.nameEn,
        reading: item.reading,
        aliases: aliases.length ? aliases : undefined,
        region: item.region,
        coords: item.coords,
        category: item.category,
        stage: item.stage,
        seasons: item.seasonalGuide?.length ? item.seasonalGuide.map((g) => g.season) : undefined,
        times: item.timeOfDayGuide?.length ? item.timeOfDayGuide.map((g) => g.time) : undefined,
        sights: sights.length ? sights : undefined,
        hasImage: item.image ? (true as const) : undefined,
        ar: item.image?.ar,
        pagePhotos: spot && spotPageHasEditorialPhotos(spot) ? (true as const) : undefined,
        fame: SPOT_FAME[item.spotId] || undefined,
    });
}

export type SpotShardFeed = {
    index: SpotIndexFile;
    /** 区分の鍵 → 配る文字列（minify） */
    shardJson: Map<string, string>;
};

/** 純関数。テストは固定の台帳を渡す */
export function buildSpotShardFeed(
    spots: readonly Spot[],
    images: Readonly<Record<string, SpotImage>> = SPOT_IMAGES,
): SpotShardFeed {
    const items = buildSpotFeed(spots, images);
    const ledger = new Map(spots.map((s) => [s.spotId, s]));
    const groups = new Map<string, SpotFeedItem[]>();
    for (const item of items) {
        const key = shardKey(item);
        const list = groups.get(key) ?? [];
        list.push(item);
        groups.set(key, list);
    }
    const shardJson = new Map<string, string>();
    const shards: SpotShardInfo[] = [];
    for (const key of [...groups.keys()].sort()) {
        const list = groups.get(key)!;
        const json = JSON.stringify(list);
        shardJson.set(key, json);
        shards.push({
            key, count: list.length, bytes: Buffer.byteLength(json, "utf8"), hash: fingerprint(json),
            spots: list.map((item) => toSpotIndexRow(item, ledger.get(item.spotId))),
        });
    }
    return { index: { v: SPOT_FEED_VERSION, shards }, shardJson };
}

let memo: SpotShardFeed | undefined;
/** 実際に配るもの。ビルドの中で何度も呼ばれるので1回だけ組み立てる */
export function spotShardFeed(): SpotShardFeed {
    memo ??= buildSpotShardFeed(SPOTS);
    return memo;
}

/** 試験用: 組み立てた結果を捨てる（台帳を差し替えた試験のあと） */
export function resetSpotShardFeedMemo(): void {
    memo = undefined;
}

/** 配るファイルの名前（`index.json` と `<区分>.json`） */
export function spotFeedFiles(): string[] {
    return ["index.json", ...[...spotShardFeed().shardJson.keys()].map((k) => `${k}.json`)];
}

/** ファイル名 → 配る文字列。無ければ undefined */
export function spotFeedFileJson(file: string): string | undefined {
    const feed = spotShardFeed();
    if (file === "index.json") return JSON.stringify(feed.index);
    const m = /^([a-z0-9-]+)\.json$/.exec(file);
    return m ? feed.shardJson.get(m[1]) : undefined;
}
