import { PUBLIC_FEED_KEY, RESTRICTED_FEED_KEY } from "./publicFeed";

/**
 * **日常の写真**（2026-12-31 owner）。写真の行の `kind: "daily"`。無ければ旅（今までの写真は書き直さない）。
 *
 * 公開の一覧の索引では、旅と別の仕切りに入れる。頼まれない限りどの一覧にも出ないので、古い版と、
 * 旅の写真を数える所（地図、メダル、硬貨、検索など）は日常を知らないまま動く。
 * `api` と `api-user` の両方が使う（環境変数を読まない葉のファイルに置くこと）
 */
export const DAILY_KIND = "daily";

/** 公開の日常の印 */
export const DAILY_FEED_KEY = "daily";
/** 公開範囲を絞った日常の印 */
export const RESTRICTED_DAILY_FEED_KEY = "restricted-daily";

export const isDaily = (row: { kind?: unknown } | null | undefined): boolean => row?.kind === DAILY_KIND;

/** 公開中の写真の `publicFeed` の値。**書く所は全部これを通す**（直に `"1"` を書くと、日常が旅の一覧に混ざる） */
export const feedKeyOf = (restricted: boolean, daily: boolean): string => (daily
    ? (restricted ? RESTRICTED_DAILY_FEED_KEY : DAILY_FEED_KEY)
    : (restricted ? RESTRICTED_FEED_KEY : PUBLIC_FEED_KEY));

/** 送られた `kind` を読む。無い、空、null は旅。**読めない値は null**（日常のつもりの写真を旅に出さないよう、呼ぶ側が断る） */
export function parseKind(v: unknown): "trip" | "daily" | null {
    if (v === undefined || v === null || v === "" || v === "trip") return "trip";
    return v === DAILY_KIND ? "daily" : null;
}

/** 旅だけが持つ欄。日常では受け取らず、外へも返さない */
export const TRIP_ONLY_FIELDS = ["title", "location", "coords", "geoApprox", "category", "tags", "spotId", "spotAuto", "inspiredBy"] as const;

/** 送られた本文から、旅だけの欄を捨てる（渡した物を書き換える） */
export function dropTripFields(body: Record<string, unknown>): void {
    for (const f of TRIP_ONLY_FIELDS) delete body[f];
}

/**
 * 外へ返す行。日常なら旅だけの欄を落とす（写しを返す。旅はそのまま）。旅から移した写真は、旅へ戻せるように
 * 撮影地と座標を行に残しているので、**写真の行を返す口はどれもこれを通す**
 */
export function hideTripFields<T extends object>(row: T): T {
    if (!isDaily(row as { kind?: unknown })) return row;
    const out = { ...row };
    dropTripFields(out as Record<string, unknown>);
    return out;
}
