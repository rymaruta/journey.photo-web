import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
// 控え（DynamoDB）は差し替える。**規約は「結果はこちらでキャッシュせよ」**と
// 求めるので、当たれば相手に投げない・外れれば投げて控える、を固定する
const mockDdbSend = vi.hoisted(() => vi.fn());
vi.mock("../dynamodb", () => ({ ddb: { send: mockDdbSend }, PHOTOS_TABLE: "photos-test" }));

import { photoIsInLocation } from "../../../lib/utils/related";
import { countryOfText } from "../badges";
import { geocodeSearch, geocodeReverse, mapNominatimResults, isBroadPlace, placeNameFromReverse, FETCH_TIMEOUT_MS, CACHE_TTL_MS } from "../geocodeSearch";

// 撮影地の位置さがし（Nominatim の代理）。
// **画面から直接叩かない**——利用者の IP を相手に渡さず、規約が求める
// User-Agent をこちらで名乗る。打鍵ごとではなく「探す」を押したときだけ。

type Result = { statusCode: number; body: string; headers?: Record<string, string> };
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const invoke = (q?: string): Promise<Result> => (geocodeSearch as any)({ queryStringParameters: q === undefined ? undefined : { q } });

const fetchMock = vi.fn();
let prevFetch: typeof globalThis.fetch;

/**
 * **時計を握る。**
 *
 * `waitForSlot` は Nominatim の規約（1リクエスト/秒）を守るために
 * `lastRequestAt + 1000 - Date.now()` だけ**実時間で眠る**。
 * その結果、相手に投げる経路のテストが**1本あたりきっかり 1000ms** 払っていた
 * ——実測でこのファイルだけで **12秒**（スイート全体 118秒の10%・2位の3倍）。
 *
 * `Date.now` を進めれば、待ち時間の計算は同じまま**眠らずに済む**。
 * 規約を守る仕組み自体は下の「1秒の間隔」で別に確かめる。
 * 台帳の前例: `2a90081e`（上限のテストが実時間で5秒待っていた。7.2 → 2.3秒）。
 */
let nowMs = 1_700_000_000_000;
let prevNow: typeof Date.now;

beforeEach(() => {
    prevFetch = globalThis.fetch; globalThis.fetch = fetchMock as unknown as typeof globalThis.fetch; fetchMock.mockReset();
    // 前のテストが「いま投げた」ことになっているので、十分に進めてから始める
    nowMs += 60_000;
    prevNow = Date.now;
    Date.now = () => nowMs;
    // 既定: 控えは空（Get → Item 無し、Put → 成功）
    mockDdbSend.mockReset().mockResolvedValue({});
});
afterEach(() => { globalThis.fetch = prevFetch; Date.now = prevNow; });

/** 「福岡市, 福岡県, 日本」の返り */
const FUKUOKA = { label: "福岡市（福岡県）", name: "福岡市", region: "福岡県", lat: 33.59, lng: 130.4 };

const ok = (rows: unknown) => ({ ok: true, json: async () => rows });

describe("mapNominatimResults", () => {
    // **約1km（小数2桁）に丸める。** アップロードの `sanitizeCoords` と同じ精度で、
    // 地図のピンの粒度もこれに揃えてある。本人が選んだ場所でも、
    // 自宅が特定できる細かさでは残さない
    it("座標を約1kmに丸め、表示名を添える", () => {
        expect(mapNominatimResults([{ lat: "33.5901838", lon: "130.4016888", display_name: "福岡市, 福岡県, 日本", addresstype: "city" }]))
            .toEqual([FUKUOKA]);
    });

    it("読めない行・名前の無い行・範囲外は落とす", () => {
        expect(mapNominatimResults([
            null,
            { lat: "abc", lon: "1", display_name: "x" },
            { lat: "91", lon: "1", display_name: "極地の外" },
            { lat: "1", lon: "2" },                       // 名前が無い
            { lat: "35.68", lon: "139.76", display_name: "東京都, 日本" },
        ])).toEqual([{ label: "東京都", name: "東京都", lat: 35.68, lng: 139.76 }]);
    });

    it("配列でなければ空", () => {
        expect(mapNominatimResults({ results: [] })).toEqual([]);
        expect(mapNominatimResults(null)).toEqual([]);
    });
});

// 2026-10-21 判断: 同じ場所の中の細かい候補があるときだけ、広い候補（国・都道府県/州・
// 地方・海や湾）を後ろへ回す。落とさない。例は本物の Nominatim の形（2026-10-21）に寄せる
describe("広い候補は、その中の細かい候補があるときだけ後ろへ回す", () => {
    const row = (display_name: string, category: string, type: string, addresstype: string, place_rank: number) =>
        ({ lat: "35", lon: "135", display_name, category, type, addresstype, place_rank, address: { state: /, (\S+州), /.exec(display_name)?.[1] } });
    const labels = (json: unknown) => mapNominatimResults(json).map((r) => r.label);

    it("沖縄: 沖縄県は、中にある沖縄本島・沖縄市の後ろへ回る", () => {
        expect(labels([
            row("沖縄県, 日本", "boundary", "administrative", "province", 8),
            row("沖縄本島, 沖縄県, 日本", "place", "island", "island", 17),
            row("沖縄市, 沖縄県, 日本", "boundary", "administrative", "city", 16),
        ])).toEqual(["沖縄本島（沖縄県）", "沖縄市（沖縄県）", "沖縄県"]);
    });

    it("香港: 香港は、中にある香港島の後ろへ回る", () => {
        expect(labels([
            row("香港, 中国", "boundary", "administrative", "country", 4),
            row("香港島, 香港, 中国", "place", "island", "island", 17),
        ])).toEqual(["香港島（中国）", "香港（中国）"]);
    });

    it("スコットランド: 同名の郡が先に返っても、本体は元の位置に残る（郡の中ではない）", () => {
        expect(labels([
            row("スコットランド郡, ミズーリ州, アメリカ合衆国", "boundary", "administrative", "county", 12),
            row("スコットランド郡, ノースカロライナ州, アメリカ合衆国", "boundary", "administrative", "county", 12),
            row("スコットランド, イギリス", "boundary", "administrative", "state", 8),
        ])).toEqual(["スコットランド郡（ミズーリ州 アメリカ合衆国）", "スコットランド郡（ノースカロライナ州 アメリカ合衆国）", "スコットランド（イギリス）"]);
    });

    it("スコットランド: 本体が先頭に返った形でも、同名の郡の後ろへ沈めない", () => {
        expect(labels([
            row("スコットランド, イギリス", "boundary", "administrative", "state", 8),
            row("スコットランド郡, ミズーリ州, アメリカ合衆国", "boundary", "administrative", "county", 12),
        ])).toEqual(["スコットランド（イギリス）", "スコットランド郡（アメリカ合衆国）"]);
    });

    it("シンガポール: 中にある細かい候補が無ければ元の位置", () => {
        expect(labels([
            row("シンガポール", "boundary", "administrative", "country", 4),
            row("シンガポール, ミシガン州, アメリカ合衆国", "place", "hamlet", "hamlet", 20),
        ])).toEqual(["シンガポール", "シンガポール（アメリカ合衆国）"]);
    });

    it("北海道: 同じ字になる島と道は1つ。北海道地方は元の位置", () => {
        const rows = [
            row("北海道, 日本", "place", "island", "island", 17),
            row("北海道, 日本", "boundary", "administrative", "province", 8),
            row("北海道地方, 日本", "boundary", "administrative", "region", 6),
        ];
        expect(labels(rows)).toEqual(["北海道", "北海道地方（日本）"]);
        expect(isBroadPlace(rows[1])).toBe(true);
        expect(isBroadPlace(rows[2])).toBe(true);
    });

    it("カリフォルニア: 州も湾（natural/sea）も全件残り、元の位置", () => {
        const rows = [
            row("カリフォルニア州, アメリカ合衆国", "boundary", "administrative", "state", 8),
            row("カリフォルニア湾", "natural", "sea", "sea", 4),
            row("カリフォルニア, ペンシルベニア州, アメリカ合衆国", "place", "town", "town", 16),
        ];
        expect(labels(rows)).toEqual(["カリフォルニア州（アメリカ合衆国）", "カリフォルニア湾", "カリフォルニア（アメリカ合衆国）"]);
        expect(isBroadPlace(rows[1])).toBe(true);
    });

    it("並びは安定: 細かい候補どうし・回した広い候補どうしは元の順、回さない広い候補は元の位置", () => {
        expect(labels([
            row("フランス", "boundary", "administrative", "country", 4),
            row("長野県, 日本", "boundary", "administrative", "province", 8),
            row("パリ, イル＝ド＝フランス, フランス", "boundary", "administrative", "city", 12),
            row("アメリカ合衆国", "boundary", "administrative", "country", 4),
            row("上高地, 松本市, 長野県, 日本", "place", "locality", "locality", 25),
        ])).toEqual([
            "パリ（フランス）",
            "アメリカ合衆国",
            "上高地（長野県）",
            "フランス",
            "長野県",
        ]);
    });

    it("見分け: addresstype か place_rank ≤ 8（natural も）。手掛かりの無い行は広くない", () => {
        expect(isBroadPlace({ addresstype: "region" })).toBe(true);
        expect(isBroadPlace({ category: "natural", addresstype: "sea", place_rank: 4 })).toBe(true);
        expect(isBroadPlace({ place_rank: "8" })).toBe(true);
        expect(isBroadPlace({ addresstype: "city", place_rank: 12 })).toBe(false);
        expect(isBroadPlace({ place_rank: null })).toBe(false);
        // 控えから読み直す行
        expect(isBroadPlace({})).toBe(false);
    });

    it("返す結果と控えにも、同じ並びで全件入る", async () => {
        fetchMock.mockResolvedValueOnce(ok([
            { lat: "22.35", lon: "114.18", display_name: "香港, 中国", addresstype: "country", place_rank: 4 },
            { lat: "22.2635", lon: "114.1883", display_name: "香港島, 香港, 中国", addresstype: "island", place_rank: 17 },
        ]));
        const res = await invoke("香港");
        const want = [{ label: "香港島（中国）", name: "香港島", region: "中国", lat: 22.26, lng: 114.19 }, { label: "香港（中国）", name: "香港", region: "中国", lat: 22.35, lng: 114.18 }];
        expect(JSON.parse(res.body).results).toEqual(want);
        const put = mockDdbSend.mock.calls.map((c) => c[0]).find((cmd) => cmd?.input?.Item);
        expect(put.input.Item.results).toEqual(want);
    });
});

// 2026-12-30: 「富士吉田市, 山梨県, 403-8601, 日本」が読みづらい（owner）
describe("撮影地の字", () => {
    it("🔴 東京は都の名前が無く番号だけで返る（2026-12-31 の本物の返事の形）。東京都を補う", () => {
        const tokyo = { "ISO3166-2-lvl4": "JP-13", country_code: "jp" };
        const at = { lat: "35.66", lon: "139.70" };
        expect(mapNominatimResults([
            { ...at, name: "渋谷区", display_name: "渋谷区, 日本", address: { city: "渋谷区", country: "日本", ...tokyo } },
            { ...at, name: "東京タワー", display_name: "東京タワー, 芝公園四丁目, 芝公園, 港区, 105-0011, 日本", address: { city: "港区", country: "日本", ...tokyo } },
        ]).map((x) => [x.label, x.region])).toEqual([["渋谷区（東京都）", "東京都"], ["東京タワー（港区 東京都）", "東京都港区"]]);
        const shibuya = { display_name: "Shibuya, Japan", name: "Shibuya", address: { city: "Shibuya", country: "Japan", ...tokyo } };
        expect(placeNameFromReverse(shibuya, "en")).toBe("Shibuya, Tokyo");
        expect(placeNameFromReverse({ display_name: "渋谷区, 日本", name: "渋谷区", address: { city: "渋谷区", country: "日本", ...tokyo } })).toBe("渋谷区（東京都）");
    });

    const row = (addresstype: string, display_name: string, address: Record<string, string>) =>
        ({ lat: "35.49", lon: "138.8", addresstype, name: display_name.split(", ")[0], display_name, address });
    const JP = { country: "日本", country_code: "jp" };
    const fuji = { city: "富士吉田市", province: "山梨県", postcode: "403-8601", ...JP };
    const pick = (rows: unknown[], locale?: "en") => mapNominatimResults(rows, locale).map((r) => [r.label, r.name, r.region]);

    it("「名前（どこの）」。候補の2行目（region）は大きい方から", () => {
        expect(pick([
            row("city", "富士吉田市, 山梨県, 403-8601, 日本", fuji),
            row("leisure", "新倉山浅間公園, 浅間二丁目, 富士吉田市, 山梨県, 403-0011, 日本", fuji),
            row("suburb", "東山区, 京都市, 京都府, 日本", { suburb: "東山区", city: "京都市", province: "京都府", ...JP }),
            // 東京都は address に県の欄が無いことがある
            row("man_made", "東京タワー, 4, 芝公園四丁目, 港区, 東京都, 105-0011, 日本", { city: "港区", ...JP }),
            row("city", "パリ, イル＝ド＝フランス, フランス", { city: "パリ", state: "イル＝ド＝フランス", country: "フランス" }),
            row("tourism", "ルーヴル美術館, パリ, 75001, フランス", { city: "パリ", country: "フランス" }),
        ])).toEqual([
            ["富士吉田市（山梨県）", "富士吉田市", "山梨県"],
            ["新倉山浅間公園（富士吉田市 山梨県）", "新倉山浅間公園", "山梨県富士吉田市"],
            ["東山区（京都市 京都府）", "東山区", "京都府京都市"],
            ["東京タワー（港区 東京都）", "東京タワー", "東京都港区"],
            ["パリ（フランス）", "パリ", "フランス"],
            ["ルーヴル美術館（パリ フランス）", "ルーヴル美術館", "パリ、フランス"],
        ]);
    });

    it("英語は小さい方から。Prefecture と Japan は出さない", () => {
        const en = { country: "Japan", country_code: "jp" };
        expect(pick([
            row("city", "Fujiyoshida, Yamanashi Prefecture, 403-8601, Japan", { city: "Fujiyoshida", province: "Yamanashi Prefecture", ...en }),
            row("city", "Kyoto, Kyoto Prefecture, Japan", { city: "Kyoto", province: "Kyoto Prefecture", ...en }),
            row("tourism", "Louvre Museum, Paris, France", { city: "Paris", country: "France" }),
        ], "en")).toEqual([
            ["Fujiyoshida, Yamanashi", "Fujiyoshida", "Yamanashi"],
            ["Kyoto", "Kyoto", undefined],
            ["Louvre Museum, Paris, France", "Louvre Museum", "Paris, France"],
        ]);
    });

    it("県が分からない所と英語の県そのものは、日本を添える（訪れた国に数える）", () => {
        const en = { country: "Japan", country_code: "jp" };
        const ja = pick([row("region", "九州, 日本", JP), row("province", "山梨県, 日本", { province: "山梨県", ...JP }), row("country", "日本", JP)]);
        expect(ja.map((r) => r[0])).toEqual(["九州（日本）", "山梨県", "日本"]);
        const english = pick([
            row("province", "Yamanashi Prefecture, Japan", { province: "Yamanashi Prefecture", ...en }),
            row("island", "Kyushu, Japan", en),
        ], "en");
        expect(english.map((r) => r[0])).toEqual(["Yamanashi Prefecture, Japan", "Kyushu, Japan"]);
        for (const [label] of [...ja, ...english]) expect(countryOfText(label), label).toBe("日本");
    });

    it("同じ名前の別の場所は字でも分ける。名前と地域が同じなら1つ", () => {
        const park = (city: string, province: string) => row("leisure", `中央公園, ${city}, ${province}, 日本`, { city, province, ...JP });
        expect(pick([park("甲府市", "山梨県"), park("札幌市", "北海道"), park("甲府市", "山梨県")]).map((r) => r[0]))
            .toEqual(["中央公園（甲府市 山梨県）", "中央公園（札幌市 北海道）"]);
        const yasaka = (suburb: string) => row("historic", `八坂神社, ${suburb}, 京都市, 京都府, 日本`, { suburb, city: "京都市", province: "京都府", ...JP });
        expect(pick([yasaka("東山区"), yasaka("伏見区")]).map((r) => r[0]))
            .toEqual(["八坂神社（東山区 京都市 京都府）", "八坂神社（伏見区 京都市 京都府）"]);
        // 区の無い町や村は、町名で分ける
        const inari = (quarter: string) => row("historic", `稲荷神社, ${quarter}, 富士河口湖町, 山梨県, 日本`, { quarter, town: "富士河口湖町", province: "山梨県", ...JP });
        expect(pick([inari("船津"), inari("大石"), inari("船津")]).map((r) => r[0]))
            .toEqual(["稲荷神社（船津 富士河口湖町 山梨県）", "稲荷神社（大石 富士河口湖町 山梨県）"]);
    });

    it("保存済みの住所の形の写真と、撮影地のページでまとまる", () => {
        for (const [saved, label] of [
            ["富士吉田市, 山梨県, 日本", "富士吉田市（山梨県）"],
            ["富士吉田市, 山梨県, 403-8601, 日本", "富士吉田市（山梨県）"],
            ["新倉山浅間公園, 浅間二丁目, 富士吉田市, 山梨県, 403-0011, 日本", "新倉山浅間公園（富士吉田市 山梨県）"],
            // 候補から選んだ施設も、保存済みの市と県のページに載る
            ["新倉山浅間公園（富士吉田市 山梨県）", "富士吉田市, 山梨県, 403-8601, 日本"],
            ["山中湖村, 南都留郡, 山梨県, 401-0501, 日本", "山中湖村（山梨県）"],
            ["山中湖村（山梨県）", "山中湖村, 山梨県, 日本"],
            ["パリ, イル＝ド＝フランス, フランス", "パリ（フランス）"],
            ["東山区, 京都市, 京都府, 日本", "東山区（京都市 京都府）"],
            ["パリ, フランス", "パリ（フランス）"],
            ["Fujiyoshida, Yamanashi Prefecture, Japan", "Fujiyoshida, Yamanashi"],
        ]) expect(photoIsInLocation(saved, label), `${saved} → ${label}`).toBe(true);
        expect(photoIsInLocation("府中市, 広島県, 日本", "府中市（東京都）")).toBe(false);
        // 続けた1語はまとまらない（この形にしない理由）
        expect(photoIsInLocation("富士吉田市, 山梨県, 日本", "山梨県富士吉田市")).toBe(false);
    });

    it("保存した字でそのまま探し直せる（括弧は空白にして投げる）", async () => {
        fetchMock.mockResolvedValue(ok([]));
        await invoke("富士吉田市（山梨県）");
        expect(decodeURIComponent(fetchMock.mock.calls[0][0] as string)).toMatch(/q=富士吉田市 山梨県$/);
    });

    it("locale=en は英語で引き、控えも分ける", async () => {
        fetchMock.mockResolvedValue(ok([]));
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        await (geocodeSearch as any)({ queryStringParameters: { q: "Kyoto", locale: "en" } });
        expect(fetchMock.mock.calls[0][0]).toContain("accept-language=en");
        expect(mockDdbSend.mock.calls.map((c) => c[0].input.Key?.id ?? c[0].input.Item.id)).toEqual(["geocache#v2:en:Kyoto", "geocache#v2:en:Kyoto"]);
    });
});

describe("geocodeSearch", () => {
    it("地名が無ければ 400（外に投げない）", async () => {
        const res = await invoke("   ");
        expect(res.statusCode).toBe(400);
        expect(fetchMock).not.toHaveBeenCalled();
    });

    it("候補を返す。相手には名乗り、打ち切りを付ける", async () => {
        fetchMock.mockResolvedValue(ok([{ lat: "33.59", lon: "130.40", display_name: "福岡市, 福岡県, 日本", addresstype: "city" }]));
        const res = await invoke("福岡");
        expect(res.statusCode).toBe(200);
        expect(JSON.parse(res.body).results).toEqual([FUKUOKA]);

        const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit & { headers: Record<string, string> }];
        expect(decodeURIComponent(url)).toContain("q=福岡");
        expect(decodeURIComponent(url)).toContain("limit=10");
        // Nominatim の規約: 識別できる User-Agent
        expect(init.headers["User-Agent"]).toMatch(/journey-photo/);
        expect(init.signal, "外向き通信に打ち切りが無い").toBeTruthy();
    });

    it("長すぎる地名は切ってから投げる", async () => {
        fetchMock.mockResolvedValue(ok([]));
        await invoke("あ".repeat(300));
        // **生の URL で見る。** `decodeURIComponent` してから数えると、
        // `encodeURIComponent` を外しても同じ結果になって素通りする
        const url = fetchMock.mock.calls[0][0] as string;
        expect(url.split("q=")[1]).toBe(encodeURIComponent("あ".repeat(100)));
    });

    // **値だけをエンコードする。** 生のまま繋ぐと、地名に `&limit=50` と
    // 書くだけで相手に別のパラメータを渡せる
    it("地名は値としてエンコードして渡す（パラメータを割り込ませない）", async () => {
        fetchMock.mockResolvedValue(ok([]));
        await invoke("福岡&limit=50#x");
        const url = fetchMock.mock.calls[0][0] as string;
        expect(url).toContain("q=%E7%A6%8F%E5%B2%A1%26limit%3D50%23x");
        expect(url.split("limit=").length, "limit が2つ入っている").toBe(2);
    });

    // 100文字目がサロゲートペアの途中だと `encodeURIComponent` が投げる。
    // URL の組み立てが try の外にあると、JSON のエラー本文もログも通らずに落ちる
    it("100文字目が絵文字でも、素の例外で落ちない", async () => {
        fetchMock.mockResolvedValue(ok([]));
        const q = "あ".repeat(99) + "🌸" + "い".repeat(50);
        const res = await invoke(q);
        expect([200, 500]).toContain(res.statusCode);
        expect(() => JSON.parse(res.body), "本文が JSON でない").not.toThrow();
    });

    it("相手が 5xx なら 502（理由を伝える）", async () => {
        fetchMock.mockResolvedValue({ ok: false, status: 503 });
        const res = await invoke("福岡");
        expect(res.statusCode).toBe(502);
        expect(JSON.parse(res.body).error).toBeTruthy();
    });

    it("打ち切りに掛かっても 500 で畳む（Lambda を握ったままにしない）", async () => {
        fetchMock.mockRejectedValue(Object.assign(new Error("timeout"), { name: "TimeoutError" }));
        const res = await invoke("福岡");
        expect(res.statusCode).toBe(500);
    });

    // **秒数は `serverless.yml` から読む**（`musicSearch.test.ts` と同じ手）。
    // 両方に書いた数字は必ずずれるので、実物を見て突き合わせる。
    // ベタ書きの 6000 と比べていた頃は、yml を `timeout: 3` に縮めても緑だった
    it("打ち切りは Lambda のタイムアウトより十分手前", () => {
        const yml = readFileSync(join(__dirname, "..", "..", "serverless.yml"), "utf8");
        const block = /^ {2}geocodeSearch:$([\s\S]*?)(?=^ {2}\w+:$)/m.exec(yml);
        expect(block, "geocodeSearch のブロックが見つからない").not.toBeNull();
        const t = /^ {4}timeout:\s*(\d+)\s*$/m.exec(block![1].replace(/^\s*#.*$/gm, ""));
        expect(t, "geocodeSearch に timeout が明示されていない").not.toBeNull();

        const lambdaMs = Number(t![1]) * 1000;
        expect(FETCH_TIMEOUT_MS).toBeLessThan(lambdaMs);
        // JSON の読み取りと整形のぶんを残す
        expect(lambdaMs - FETCH_TIMEOUT_MS, "残り時間が短すぎる").toBeGreaterThanOrEqual(2000);
    });

});

describe("結果の控え（Nominatim の規約: キャッシュせよ）", () => {
    const putCalls = () => mockDdbSend.mock.calls.map((c) => c[0]).filter((cmd) => cmd?.constructor?.name === "PutCommand");
    const cached = (ageMs: number) => ({
        Item: { id: "geocache#v2:ja:福岡", results: [FUKUOKA], cachedAt: Date.now() - ageMs },
    });

    it("控えがあれば、相手に投げずにそれを返す", async () => {
        mockDdbSend.mockImplementation(async (cmd: { constructor: { name: string } }) =>
            cmd.constructor.name === "GetCommand" ? cached(60_000) : {});
        const res = await invoke("福岡");
        expect(res.statusCode).toBe(200);
        expect(JSON.parse(res.body).results).toEqual([FUKUOKA]);
        expect(fetchMock, "控えがあるのに相手に投げている").not.toHaveBeenCalled();
    });

    it("控えが無ければ投げて、結果を控える", async () => {
        fetchMock.mockResolvedValue(ok([{ lat: "33.59", lon: "130.40", display_name: "福岡市, 福岡県, 日本", addresstype: "city" }]));
        await invoke("福岡");
        expect(fetchMock).toHaveBeenCalledTimes(1);
        const puts = putCalls();
        expect(puts, "結果を控えていない").toHaveLength(1);
        expect((puts[0] as { input: { Item: Record<string, unknown> } }).input.Item).toMatchObject({
            id: "geocache#v2:ja:福岡",
            results: [FUKUOKA],
        });
    });

    it("古い控えは使わない（30日）", async () => {
        mockDdbSend.mockImplementation(async (cmd: { constructor: { name: string } }) =>
            cmd.constructor.name === "GetCommand" ? cached(CACHE_TTL_MS + 1) : {});
        fetchMock.mockResolvedValue(ok([]));
        await invoke("福岡");
        expect(fetchMock, "古い控えを使っている").toHaveBeenCalledTimes(1);
    });

    // 表記ゆれで別の控えにしない（「福岡　」と「福岡」は同じ地名）
    it("空白の違いは同じ控えに寄せる", async () => {
        fetchMock.mockResolvedValue(ok([]));
        await invoke("  福岡　 ");
        expect((putCalls()[0] as { input: { Item: { id: string } } }).input.Item.id).toBe("geocache#v2:ja:福岡");
    });

    it("控えが読めなくても・書けなくても、探すことはできる", async () => {
        mockDdbSend.mockRejectedValue(new Error("AccessDenied"));
        fetchMock.mockResolvedValue(ok([{ lat: "33.59", lon: "130.40", display_name: "福岡市, 福岡県, 日本", addresstype: "city" }]));
        const res = await invoke("福岡");
        expect(res.statusCode).toBe(200);
        expect(JSON.parse(res.body).results).toHaveLength(1);
    });
});

// 応答そのものを照らす（共通の関数に寄せたときの付け忘れの見張り、2026-12-10）。
// 成功は同じ地名の連打を抑える 10 分のキャッシュ、失敗は {"error"} だけ
describe("位置さがしの応答の形", () => {
    const J = { "Content-Type": "application/json" };
    const CACHED = { ...J, "Cache-Control": "public, max-age=600" };
    const err = (statusCode: number, error: string) => ({ statusCode, headers: J, body: JSON.stringify({ error }) });
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const rev = (qs?: Record<string, string>): Promise<Result> => (geocodeReverse as any)({ queryStringParameters: qs });
    const quiet = () => vi.spyOn(console, "error").mockImplementation(() => undefined);

    it("geocodeSearch: 投げた答えも控えの答えも 10 分のキャッシュ", async () => {
        fetchMock.mockResolvedValue(ok([{ lat: "33.59", lon: "130.40", display_name: "福岡市, 福岡県, 日本", addresstype: "city" }]));
        const results = [FUKUOKA];
        expect(await invoke("福岡")).toStrictEqual({ statusCode: 200, headers: CACHED, body: JSON.stringify({ results }) });
        mockDdbSend.mockImplementation(async (cmd: { constructor: { name: string } }) =>
            cmd.constructor.name === "GetCommand" ? { Item: { id: "geocache#v2:ja:福岡", results, cachedAt: Date.now() - 1000 } } : {});
        expect(await invoke("福岡")).toStrictEqual({ statusCode: 200, headers: CACHED, body: JSON.stringify({ results }) });
    });

    it("geocodeSearch: 失敗は {\"error\"} だけ（400、502、500）", async () => {
        expect(await invoke("   ")).toStrictEqual(err(400, "地名を入力してください"));
        fetchMock.mockResolvedValueOnce({ ok: false, status: 503 });
        expect(await invoke("福岡")).toStrictEqual(err(502, "位置を探せませんでした"));
        const q = quiet();
        fetchMock.mockRejectedValueOnce(new Error("down"));
        try {
            expect(await invoke("札幌")).toStrictEqual(err(500, "位置を探せませんでした"));
        } finally {
            q.mockRestore();
        }
    });

    it("geocodeReverse: 投げた答えも控えの答えも 10 分のキャッシュ", async () => {
        fetchMock.mockResolvedValue(ok({ address: { city: "京都市", state: "京都府", country: "日本" } }));
        const body = JSON.stringify({ place: "京都市（京都府）" });
        expect(await rev({ lat: "35.01", lng: "135.77" })).toStrictEqual({ statusCode: 200, headers: CACHED, body });
        mockDdbSend.mockImplementation(async (cmd: { constructor: { name: string } }) =>
            cmd.constructor.name === "GetCommand"
                ? { Item: { id: "geocache#v2:rev:ja:35.01,135.77", place: "京都市（京都府）", cachedAt: Date.now() - 1000 } }
                : {});
        expect(await rev({ lat: "35.01", lng: "135.77" })).toStrictEqual({ statusCode: 200, headers: CACHED, body });
    });

    it("geocodeReverse: 失敗は {\"error\"} だけ（400、502、500）", async () => {
        expect(await rev({ lat: "abc", lng: "1" })).toStrictEqual(err(400, "座標が不正です"));
        fetchMock.mockResolvedValueOnce({ ok: false, status: 503 });
        expect(await rev({ lat: "35", lng: "135" })).toStrictEqual(err(502, "地名を引けませんでした"));
        const q = quiet();
        fetchMock.mockRejectedValueOnce(new Error("down"));
        try {
            expect(await rev({ lat: "36", lng: "136" })).toStrictEqual(err(500, "地名を引けませんでした"));
        } finally {
            q.mockRestore();
        }
    });
});

// 座標 → 地名（アップロード時の自動入力）。これまで**ブラウザから直接**
// Nominatim に撮影地の座標を送っていた。地名さがしと同じ理由でサーバー越しに引く
// （利用者の IP を相手に渡さず、規約が求める User-Agent をこちらで名乗る）
describe("geocodeReverse", () => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const rev = (qs?: Record<string, string>): Promise<Result> => (geocodeReverse as any)({ queryStringParameters: qs });

    it("検索と同じ形で地名を組む（番地と日本は入れない）", () => {
        expect(placeNameFromReverse({ address: { city: "京都市", state: "京都府", country: "日本", road: "烏丸通" } })).toBe("京都市（京都府）");
        expect(placeNameFromReverse({ address: { village: "山中湖村", state: "山梨県", country: "日本" } })).toBe("山中湖村（山梨県）");
        expect(placeNameFromReverse({ address: { city: "パリ", state: "イル＝ド＝フランス", country: "フランス" } })).toBe("パリ（フランス）");
        expect(placeNameFromReverse({ address: { city: "Fujiyoshida", province: "Yamanashi Prefecture", country: "Japan" } }, "en")).toBe("Fujiyoshida, Yamanashi");
        expect(placeNameFromReverse({ display_name: "どこか" })).toBe("どこか");
        expect(placeNameFromReverse({})).toBeNull();
        expect(placeNameFromReverse(null)).toBeNull();
    });

    it("座標が読めなければ 400（外に投げない）", async () => {
        expect((await rev({ lat: "abc", lng: "1" })).statusCode).toBe(400);
        expect((await rev({ lat: "91", lng: "1" })).statusCode).toBe(400);
        expect((await rev()).statusCode).toBe(400);
        expect(fetchMock).not.toHaveBeenCalled();
    });

    it("約1kmに丸めてから引き、市区町村レベル（zoom=10）で聞く", async () => {
        fetchMock.mockResolvedValue(ok({ address: { city: "京都市", state: "京都府", country: "日本" } }));
        const res = await rev({ lat: "35.011636", lng: "135.768029", locale: "ja" });
        expect(res.statusCode).toBe(200);
        expect(JSON.parse(res.body).place).toBe("京都市（京都府）");
        const url = fetchMock.mock.calls[0][0] as string;
        expect(url).toContain("lat=35.01&lon=135.77");   // 小数2桁
        expect(url).toContain("zoom=10");
        expect(url).not.toContain("35.011636");           // 生の座標を送らない
        const init = fetchMock.mock.calls[0][1] as { headers: Record<string, string>; signal: unknown };
        expect(init.headers["User-Agent"]).toMatch(/journey-photo/);
        expect(init.signal, "外向き通信に打ち切りが無い").toBeTruthy();
    });

    it("同じ座標は控えから返し、相手に投げない", async () => {
        mockDdbSend.mockImplementation(async (cmd: { constructor: { name: string } }) =>
            cmd.constructor.name === "GetCommand"
                ? { Item: { id: "geocache#v2:rev:ja:35.01,135.77", place: "京都市（京都府）", cachedAt: Date.now() - 1000 } }
                : {});
        const res = await rev({ lat: "35.014", lng: "135.766" });
        expect(JSON.parse(res.body).place).toBe("京都市（京都府）");
        expect(fetchMock).not.toHaveBeenCalled();
    });

    it("「地名が無い」も控える（無い座標を毎回引き直さない）", async () => {
        fetchMock.mockResolvedValue(ok({}));
        await rev({ lat: "0", lng: "0" });
        const put = mockDdbSend.mock.calls.map((c) => c[0]).find((cmd) => cmd?.constructor?.name === "PutCommand") as { input: { Item: Record<string, unknown> } };
        expect(put.input.Item).toMatchObject({ id: "geocache#v2:rev:ja:0,0", place: null });
    });

    it("相手が返らなければ 500 で畳む", async () => {
        fetchMock.mockRejectedValue(Object.assign(new Error("timeout"), { name: "TimeoutError" }));
        expect((await rev({ lat: "35", lng: "135" })).statusCode).toBe(500);
    });
});

/**
 * **規約の1リクエスト/秒を、実際に守っているか。**
 *
 * `waitForSlot` は在るのに、**それを確かめるテストが1本も無かった**
 * （この周の「対テストの入口を数える」でこのファイルを見ていて気づいた）。
 * 外すと Nominatim に遮断され、**撮影地さがしも自動入力も丸ごと死ぬ**
 * ——しかも落ちるのは相手の判断なので、こちらのログには「502」としか出ない。
 *
 * **実時間では待たない。** `setTimeout` に渡された待ち時間を記録して、
 * 呼び出しは 0ms で通す。確かめたいのは「いくつ待とうとしたか」。
 */
describe("Nominatim の規約: 同じインスタンスからは1秒に1回まで", () => {
    /** `setTimeout` に頼まれた待ち時間を集める（実際には待たない） */
    function captureDelays(): { delays: number[]; restore: () => void } {
        const delays: number[] = [];
        const orig = globalThis.setTimeout;
        globalThis.setTimeout = ((fn: () => void, ms?: number, ...rest: unknown[]) => {
            if (typeof ms === "number" && ms > 0) delays.push(ms);
            return (orig as unknown as (f: () => void, m?: number, ...r: unknown[]) => number)(fn, 0, ...rest);
        }) as unknown as typeof globalThis.setTimeout;
        return { delays, restore: () => { globalThis.setTimeout = orig; } };
    }

    it("続けて投げると、2回目は1秒まで待つ", async () => {
        const { delays, restore } = captureDelays();
        try {
            fetchMock.mockResolvedValue(ok([{ lat: "1", lon: "2", display_name: "A" }]));
            await invoke("ひとつめ");
            // 時計を進めない＝「たった今投げた」状態のまま2回目
            await invoke("ふたつめ");
        } finally { restore(); }
        const waits = delays.filter((d) => d >= 900 && d <= 1000);
        expect(waits.length, `1秒の間隔を空けていない（頼んだ待ち: ${delays.join(", ")}）`).toBeGreaterThanOrEqual(1);
    });

    it("1秒以上あいていれば待たない", async () => {
        const { delays, restore } = captureDelays();
        try {
            fetchMock.mockResolvedValue(ok([{ lat: "1", lon: "2", display_name: "A" }]));
            await invoke("ひとつめ");
            nowMs += 1500;      // 1.5秒たった
            await invoke("ふたつめ");
        } finally { restore(); }
        expect(delays.filter((d) => d >= 900), `あいているのに待っている: ${delays.join(", ")}`).toEqual([]);
    });

    // 控えに当たった回は相手に投げないので、待つ必要も無い
    it("控えに当たった回は待たない", async () => {
        const { delays, restore } = captureDelays();
        try {
            fetchMock.mockResolvedValue(ok([{ lat: "1", lon: "2", display_name: "A" }]));
            await invoke("ひとつめ");
            mockDdbSend.mockReset().mockResolvedValue({
                Item: { id: "geocache#v2:ja:ふたつめ", results: [{ label: "B", lat: 1, lng: 2 }], cachedAt: nowMs },
            });
            await invoke("ふたつめ");
        } finally { restore(); }
        expect(delays.filter((d) => d >= 900), `控えに当たったのに待っている: ${delays.join(", ")}`).toEqual([]);
    });
});

