import type { APIGatewayProxyEventV2, APIGatewayProxyHandlerV2 } from "aws-lambda";
import { PutCommand } from "@aws-sdk/lib-dynamodb";
import { json, jsonError } from "./http";
import { ddb, PHOTOS_TABLE } from "./dynamodb";
import { getRow } from "./getRow";

// 撮影地の位置さがし。OpenStreetMap の Nominatim（無料・キー不要）を
// **サーバー側で**叩いて、候補だけ返す。
//
// **なぜサーバー越しか。** (1) 画面から直接叩くと利用者の IP と閲覧が
// 相手に渡る、(2) Nominatim は「識別できる User-Agent」を求めていて、
// ブラウザからは名乗れない、(3) 打鍵ごとの検索は規約で禁じられているので、
// 「探す」を押したときだけ1回投げる形にしたい。
// 作りは `musicSearch.ts`（iTunes の代理）と同じ。

export type PlaceResult = {
    /** 撮影地の欄に入る字（`placeLabel`）。古いアプリと Web の編集画面はこれだけを読む */
    label: string;
    /** 候補の1行目（「新倉山浅間公園」） */
    name?: string;
    /** 候補の2行目（「山梨県富士吉田市」「パリ、フランス」）。無ければ付けない */
    region?: string;
    lat: number;
    lng: number;
};

/**
 * 検索語の上限。曲検索・ユーザー検索は50だが、こちらは**撮影地名を
 * そのまま渡す**ので、画面の入力上限（`LOCATION_MAX = 200`）に近い値が要る。
 * 200 をそのまま許すと外向きの URL が長くなるだけなので 100 で切る。
 */
const QUERY_MAX = 100;

/**
 * 外向き通信の打ち切り。**この関数のタイムアウトは6秒**（`serverless.yml` に
 * 明示。既定に頼らない——`musicSearch` が「書いていないと、外向きの打ち切りが
 * 何と比べて短いのかコードから読めない」として明示した経緯に倣う）。
 * 残り3秒を JSON の読み取りと整形に残す。
 */
export const FETCH_TIMEOUT_MS = 3000;

/**
 * Nominatim の利用規約: **識別できて、問題があれば連絡が取れる** User-Agent。
 * サイトの URL を入れる（そこから連絡先に辿れる）。`serverless.yml` から
 * `GEOCODE_UA` を渡せば上書きできる。
 */
const UA = process.env.GEOCODE_UA || "journey-photo.com place picker (+https://journey-photo.com/privacy)";

type Locale = "ja" | "en";
type Row = Record<string, unknown>;

const PREFECTURE = /^(北海道|東京都|京都府|大阪府|.{2,3}県|Tokyo|Hokkaido|Kyoto|Osaka|.+ Prefecture)$/;
/** 郵便番号・番地（数字と記号だけの欠片） */
const NUMBER_ONLY = /^[〒\d\s\-−‐–]+$/;

/** Nominatim の1行を「名前」と「どこの（小さい順）」に分ける。郵便番号・番地は入れない。日本は県が書けないときだけ */
function readPlace(r: Row) {
    const a = (r.address ?? {}) as Record<string, string | undefined>;
    const shown = (typeof r.display_name === "string" ? r.display_name : "").split(",").map((s) => s.trim()).filter((s) => s && !NUMBER_ONLY.test(s));
    const name = [r.name, ...shown].find((s): s is string => typeof s === "string" && !!s && !NUMBER_ONLY.test(s));
    const country = a.country ?? shown[shown.length - 1];
    const japan = a.country_code === "jp" || country === "日本" || country === "Japan";
    // 東京だけは都の名前がどこにも無く、番号だけが返る（「渋谷区, 日本」・2026-12-31 に本物の返事で確かめた）
    const tokyo = a["ISO3166-2-lvl4"] === "JP-13" ? (country === "Japan" ? "Tokyo" : "東京都") : undefined;
    const state = japan ? [a.province, a.state, tokyo, ...[...shown].reverse()].find((s) => s && PREFECTURE.test(s)) : a.province ?? a.state ?? a.region;
    const city = a.city ?? a.town ?? a.village ?? a.municipality ?? a.suburb ?? a.county;
    const short = (s?: string) => s?.replace(/ Prefecture$/, "");
    return {
        name, city, state, country, japan,
        /** 同じ市・同じ国の同じ名前を分けるときに足すもの（日本は区、無ければ町名。海外は州） */
        finer: japan ? [a.suburb, a.quarter ?? a.neighbourhood] : [state],
        // 県が分からない所（「九州」）と英語の県そのもの（"Yamanashi Prefecture"）には日本を添える。無いと訪れた国に数えられない
        where: (self: string, extra?: string) => [...new Set((japan ? [extra, city, !state || / Prefecture$/.test(self) ? country : state] : [city, extra, country]).map(short))]
            .filter((s): s is string => !!s && s !== short(self)),
    };
}

/**
 * 撮影地の字。日本語は「富士吉田市（山梨県）」「新倉山浅間公園（富士吉田市 山梨県）」「パリ（フランス）」、
 * 英語は "Fujiyoshida, Yamanashi"。
 *
 * 施設にも「どこの」を付けて保存する。名前だけだと「山梨県」「富士吉田市」のページから外れ、別々に選ばれた
 * 各地の「中央公園」が1つのページに混ざり、訪れた県・国にも数えられない。短く見せるのは画面の側（`name`）。
 *
 * 「山梨県富士吉田市」と続けないのは、撮影地のページ（Web の `photoIsInLocation`・iOS の
 * `LocationMatch.photoIsIn`）が区切りごとに**同じ順で**照らすため。続けた1語は、保存済みの
 * 「富士吉田市, 山梨県, 日本」とまとまらない。括弧の中を「、」で区切らないのは、
 * iOS の共有カードが「、」で住所を割るため。
 */
const placeLabel = (name: string, where: string[], locale: Locale) =>
    where.length === 0 ? name : locale === "en" ? [name, ...where].join(", ") : `${name}（${where.join(" ")}）`;

/**
 * **国・都道府県/州・地方などの広い候補は、その中にある細かい候補が返っているときだけ
 * 後ろへ回す。** 「沖縄」で沖縄県が先頭だと、撮影地として粗い県が選ばれやすく、
 * ホームの人気の撮影地で細かい地名と別に並ぶ元にもなる。沖縄本島・沖縄市を先に見せる。
 *
 * 2026-10-21 判断: 同じ場所の中の細かい候補があるときだけ後ろへ。
 * 落とすと同名の別の場所だけが残り（「カリフォルニア」→ カリフォルニア湾だけ）、
 * 無条件に後ろへ回すと別の場所の下に沈む（「スコットランド」が米国の郡の後ろ）。
 * 「中にある」は、細かい候補の `display_name` を「, 」で区切った2番目以降に、
 * 広い候補の `display_name` の最初の要素がそのまま含まれること
 * （「香港島, 香港」は「香港」の中）。件数は変えない。並びは安定
 * （細かい候補どうし・回した広い候補どうしは元の順、回さない広い候補は元の位置）。
 *
 * 広いの見分けは Nominatim（jsonv2）の `addresstype`（continent / country / state /
 * province / region。日本の都道府県は province・米国の州は state・「北海道地方」は
 * region で返る）か、`place_rank` ≤ 8（国=4・州=8。海・湾などの natural も含む）。
 * 利用者が保存済みの撮影地は変えない。
 */
const BROAD_ADDRESS_TYPES = new Set(["continent", "country", "state", "province", "region"]);
export function isBroadPlace(r: Record<string, unknown>): boolean {
    if (typeof r.addresstype === "string" && BROAD_ADDRESS_TYPES.has(r.addresstype)) return true;
    // `Number(null)` は 0 なので、値が無い行を広いとしないよう先に弾く
    if (r.place_rank === undefined || r.place_rank === null || r.place_rank === "") return false;
    const rank = Number(r.place_rank);
    return Number.isFinite(rank) && rank <= 8;
}

/**
 * 座標は**約1km（小数2桁）に丸める**。アップロードの `sanitizeCoords` と
 * 同じ精度で、地図のピンの粒度もこれに揃えてある。撮影者が選んだ場所でも、
 * 自宅が特定できる細かさでは残さない。
 */
export function mapNominatimResults(json: unknown, locale: Locale = "ja"): PlaceResult[] {
    if (!Array.isArray(json)) return [];
    const rows = json.filter((r): r is Row => {
        if (!r || typeof r !== "object" || typeof r.display_name !== "string") return false;
        const lat = Number(r.lat);
        const lng = Number(r.lon);
        return Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180;
    });
    const all = moveContainingBroadLast(rows).flatMap((r) => {
        const p = readPlace(r);
        return p.name ? [{ ...p, name: p.name, r, parts: p.where(p.name) }] : [];
    });
    const id = (x: { name: string; parts: string[] }) => [x.name, ...x.parts].join("|");
    // 京都市の東山区と伏見区の「八坂神社」のように、まだ同じ字になる別の場所は、区・町名・州のうち違うものを書いて分ける
    const wide = all.map((x) => {
        const extra = x.finer.find((f, i) => f && all.some((y) => id(y) === id(x) && y.finer[i] !== f));
        return extra ? { ...x, parts: x.where(x.name, extra) } : x;
    });
    const unique = wide.filter((x, i) => wide.findIndex((y) => id(y) === id(x)) === i);
    return unique.map(({ name, parts, japan, r }) => {
        const region = locale === "en" ? parts.join(", ") : japan ? [...parts].reverse().join("") : parts.join("、");
        return {
            label: placeLabel(name, parts, locale),
            name,
            ...(region ? { region } : {}),
            lat: Math.round(Number(r.lat) * 100) / 100,
            lng: Math.round(Number(r.lon) * 100) / 100,
        };
    });
}

/** 上の説明の「中にある細かい候補があるときだけ後ろへ」。落とさない・安定 */
function moveContainingBroadLast(rows: Row[]): Row[] {
    const parts = (r: Row) => String(r.display_name).split(", ").map((s) => s.trim());
    // 細かい候補が「どこの中にあるか」（2番目以降の要素）
    const containers = new Set(rows.filter((r) => !isBroadPlace(r)).flatMap((r) => parts(r).slice(1)));
    const moved = rows.filter((r) => isBroadPlace(r) && containers.has(parts(r)[0]));
    return [...rows.filter((r) => !moved.includes(r)), ...moved];
}

/**
 * 結果の控え。**Nominatim の規約は「結果はこちらでキャッシュせよ」と求める**。
 * `Cache-Control` はブラウザ個別にしか効かない（画面は API Gateway を直に
 * 叩く）ので、別の利用者が同じ地名を引けばまた相手に飛んでいた。
 * 写真テーブルに `geocache#v2:<地名>` で置く（`src` を持たないので、一覧・
 * ビルド・掃除のどれにも写真として現れない——`like#`/`notifs#` と同じ扱い）。
 * テーブルに TTL は無いので、古さは読むときに見る。
 * `v2` は返す字と件数を変えた版（2026-12-30）。古い控えはそのまま読まれなくなる。
 */
export const CACHE_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const cacheKey = (q: string) => `geocache#v2:${q.replace(/[\s　]+/g, " ").trim()}`;

async function readCache(q: string): Promise<PlaceResult[] | null> {
    try {
        const item = await getRow<{ results?: unknown; cachedAt?: unknown }>(cacheKey(q));
        if (!item || !Array.isArray(item.results)) return null;
        const at = Number(item.cachedAt);
        if (!Number.isFinite(at) || Date.now() - at > CACHE_TTL_MS || Date.now() < at) return null;
        return item.results as PlaceResult[];
    } catch (e) {
        // 控えが読めなくても探すことはできる。黙らない（ロールの権限漏れに気づくため）
        console.warn("geocodeSearch cache read failed:", e);
        return null;
    }
}

async function writeCache(q: string, results: PlaceResult[]): Promise<void> {
    try {
        await ddb.send(new PutCommand({
            TableName: PHOTOS_TABLE,
            Item: { id: cacheKey(q), results, cachedAt: Date.now() },
        }));
    } catch (e) {
        console.warn("geocodeSearch cache write failed:", e);
    }
}

/**
 * 相手に投げる間隔。規約の「1リクエスト/秒を超えない」を、少なくとも
 * **同じ Lambda インスタンスの中では**守る（並列に起きたインスタンス同士は
 * 揃えられない——そこは上の控えで当たり回数そのものを減らす）。
 */
const MIN_INTERVAL_MS = 1000;
let lastRequestAt = 0;
async function waitForSlot(): Promise<void> {
    const wait = lastRequestAt + MIN_INTERVAL_MS - Date.now();
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    lastRequestAt = Date.now();
}

const localeOf = (event: APIGatewayProxyEventV2): Locale => event.queryStringParameters?.locale === "en" ? "en" : "ja";

export const geocodeSearch: APIGatewayProxyHandlerV2 = async (event) => {
    // 保存した字「富士吉田市（山梨県）」でそのまま探し直せるように、括弧は空白にする
    const q = (event.queryStringParameters?.q ?? "").replace(/[（）()]/g, " ").trim().slice(0, QUERY_MAX);
    if (!q) {
        return jsonError(400, "地名を入力してください");
    }
    const locale = localeOf(event);
    const key = `${locale}:${q}`;
    const cached = await readCache(key);
    if (cached) {
        return json(200, { results: cached }, { "Cache-Control": "public, max-age=600" });
    }
    try {
        await waitForSlot();
        // **URL の組み立ても try の中に置く。** `slice` はサロゲートペアを
        // 割るので、100文字目が絵文字だと `encodeURIComponent` が URIError を
        // 投げる。外に置くと JSON のエラー本文もログも通らず素の例外で落ちる
        const url = `https://nominatim.openstreetmap.org/search?format=jsonv2&limit=10&addressdetails=1&accept-language=${locale}&q=${encodeURIComponent(q)}`;
        const res = await fetch(url, {
            headers: { "User-Agent": UA, Accept: "application/json" },
            signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
        });
        if (!res.ok) {
            return jsonError(502, "位置を探せませんでした");
        }
        const results = mapNominatimResults(await res.json(), locale);
        await writeCache(key, results);
        // 同じ地名の連打を抑える（相手の負荷も減る）
        return json(200, { results }, { "Cache-Control": "public, max-age=600" });
    } catch (e) {
        const timedOut = e instanceof Error && (e.name === "TimeoutError" || e.name === "AbortError");
        console.error(timedOut ? `geocodeSearch timeout (${FETCH_TIMEOUT_MS}ms):` : "geocodeSearch error:", e);
        return jsonError(500, "位置を探せませんでした");
    }
};

/**
 * 座標 → 地名（アップロード時の自動入力）。
 *
 * これまで**利用者のブラウザから直接 Nominatim に座標を送っていた**
 * （`lib/utils/exif.ts` の旧 `reverseGeocode`）。上の位置さがしをサーバー越しに
 * した理由（IP を渡さない・名乗る・回数を抑える）はこちらにもそのまま当てはまる
 * ——しかも送っているのは**撮影した場所の座標**で、地名の文字より重い。
 * 座標は約1km（小数2桁）に丸めてから引き、市区町村レベル（zoom=10）で聞く。
 * 結果は座標ごとに30日控える。
 */
export function placeNameFromReverse(json: unknown, locale: Locale = "ja"): string | null {
    if (!json || typeof json !== "object") return null;
    const p = readPlace(json as Row);
    const name = p.city ?? p.state ?? p.country;
    // 住所の欄が無いとき（海の上など）は名前だけ
    return name && (json as Row).address ? placeLabel(name, p.where(name), locale) : p.name ?? null;
}

export const geocodeReverse: APIGatewayProxyHandlerV2 = async (event) => {
    const lat = Number(event.queryStringParameters?.lat);
    const lng = Number(event.queryStringParameters?.lng);
    const locale = localeOf(event);
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) {
        return jsonError(400, "座標が不正です");
    }
    const rlat = Math.round(lat * 100) / 100;
    const rlng = Math.round(lng * 100) / 100;
    const key = `rev:${locale}:${rlat},${rlng}`;
    // 控え（地名の検索と同じ表・同じ期限）
    try {
        const item = await getRow<{ place?: unknown; cachedAt?: unknown }>(cacheKey(key));
        const at = Number(item?.cachedAt);
        if (item && (typeof item.place === "string" || item.place === null) && Number.isFinite(at) && Date.now() - at <= CACHE_TTL_MS && Date.now() >= at) {
            return json(200, { place: item.place }, { "Cache-Control": "public, max-age=600" });
        }
    } catch (e) {
        console.warn("geocodeReverse cache read failed:", e);
    }
    try {
        await waitForSlot();
        const url = `https://nominatim.openstreetmap.org/reverse?format=json&lat=${rlat}&lon=${rlng}&zoom=10&accept-language=${locale}`;
        const res = await fetch(url, {
            headers: { "User-Agent": UA, Accept: "application/json" },
            signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
        });
        if (!res.ok) {
            return jsonError(502, "地名を引けませんでした");
        }
        const place = placeNameFromReverse(await res.json(), locale);
        try {
            await ddb.send(new PutCommand({ TableName: PHOTOS_TABLE, Item: { id: cacheKey(key), place, cachedAt: Date.now() } }));
        } catch (e) {
            console.warn("geocodeReverse cache write failed:", e);
        }
        return json(200, { place }, { "Cache-Control": "public, max-age=600" });
    } catch (e) {
        const timedOut = e instanceof Error && (e.name === "TimeoutError" || e.name === "AbortError");
        console.error(timedOut ? `geocodeReverse timeout (${FETCH_TIMEOUT_MS}ms):` : "geocodeReverse error:", e);
        return jsonError(500, "地名を引けませんでした");
    }
};
