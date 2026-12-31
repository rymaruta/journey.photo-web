import { describe, it, expect } from "vitest";
import {
    BADGE_THRESHOLDS, tierFor, nextThreshold, countBadges, mergeBadges, badgeProgress,
    prefectureOfText, nearestPrefecture, prefectureOfPhoto, countryOfText, seasonOf, yearMonthOf,
    lightOf, shotInstant, wallClockToInstant, sunriseSunset, countBooks, countWish, isCountablePhoto,
    PREFECTURE_NAMES, timeZoneOfPhoto, countSeasons,
} from "../badges";
import { COUNTED_BADGE_KEYS, sanitizeBadges } from "../badgeKeys";
import type { Photo } from "../types";

let seq = 0;
const photo = (over: Partial<Photo> & Record<string, unknown> = {}): Photo =>
    ({ id: `p${++seq}`, src: "https://example.com/a.jpg", userId: "u1", ...over }) as Photo;
const pref = (name: string) => PREFECTURE_NAMES.indexOf(name);

// 台帳に実在するスポット（`content/spots.json`）。網走の流氷（北海道）
const ABASHIRI = { spotId: "sp_391f85dded70", slug: "abashiri-ryuhyo" };

describe("段の線", () => {
    it("線ちょうどで上がり、1つ手前では上がらない", () => {
        for (const key of COUNTED_BADGE_KEYS) {
            const lines = BADGE_THRESHOLDS[key];
            lines.forEach((line, i) => {
                expect(tierFor(key, line - 1), `${key} ${line - 1}`).toBe(i);
                expect(tierFor(key, line), `${key} ${line}`).toBe(i + 1);
            });
            expect(tierFor(key, 0)).toBe(0);
            expect(tierFor(key, 1_000_000)).toBe(lines.length);
        }
    });

    it("決めた線のとおり（owner の決定）", () => {
        expect(BADGE_THRESHOLDS).toEqual({
            first: [1], photos: [10, 30, 100, 500], spots: [10, 30, 80, 200],
            books: [3, 10, 20, 30], wish: [3, 10, 20, 30],
            morning: [10, 50, 100, 200], evening: [10, 50, 100, 200], night: [10, 50, 100, 200],
            seasons: [2, 3, 4, 12], months: [3, 6, 9, 12], place: [1, 3, 5, 10],
            prefectures: [10, 20, 35, 47], countries: [3, 10, 20, 30], ends: [1, 2, 3, 4],
            mountain: [3, 10, 20, 30], coast: [3, 10, 20, 30], water: [3, 10, 20, 30],
            island: [3, 10, 20, 30], castle: [3, 10, 20, 30], shrine: [3, 10, 20, 30],
        });
    });

    it("次の線。最上段なら null", () => {
        expect(nextThreshold("prefectures", 0)).toBe(10);
        expect(nextThreshold("prefectures", 10)).toBe(20);
        expect(nextThreshold("prefectures", 35)).toBe(47);
        expect(nextThreshold("prefectures", 47)).toBeNull();
        expect(nextThreshold("first", 0)).toBe(1);
        expect(nextThreshold("first", 5)).toBeNull();
    });
});

describe("数えてよい写真", () => {
    it("下書き・ストーリー・実体の無い行は数えない", () => {
        expect(isCountablePhoto(photo())).toBe(true);
        expect(isCountablePhoto(photo({ published: false }))).toBe(false);
        expect(isCountablePhoto(photo({ story: true }))).toBe(false);
        expect(isCountablePhoto(photo({ src: "" }))).toBe(false);
        expect(countBadges([photo({ published: false }), photo({ story: true })], []).first).toBe(0);
        expect(countBadges([photo()], []).first).toBe(1);
    });
});

describe("都道府県", () => {
    // 県の表・日の出の式が Web と同じことは `scripts/__tests__/badgeParity.test.ts` が見る
    // （ここから `lib/` を import すると api-user の型検査の rootDir を越える）

    it("撮影地の文字: 正式名・短い名・英語", () => {
        expect(prefectureOfText("香川県 観音寺市 高屋神社")).toBe(pref("香川県"));
        expect(prefectureOfText("大阪")).toBe(pref("大阪府"));
        expect(prefectureOfText("北海道")).toBe(pref("北海道"));
        expect(prefectureOfText("Kyoto, Japan")).toBe(pref("京都府"));
        expect(prefectureOfText("TOKYO")).toBe(pref("東京都"));
        expect(prefectureOfText("茨城県 ひたちなか市 国営ひたち海浜公園")).toBe(pref("茨城県"));
    });

    it("「東京都」を京都と読まない", () => {
        expect(prefectureOfText("東京都渋谷区")).toBe(pref("東京都"));
        expect(prefectureOfText("東京")).toBe(pref("東京都"));
        expect(prefectureOfText("東京駅")).toBe(pref("東京都"));
        expect(prefectureOfText("京都 嵐山")).toBe(pref("京都府"));
    });

    it("いちばん前に書かれた県を採る", () => {
        expect(prefectureOfText("長野 → 岐阜")).toBe(pref("長野県"));
    });

    it("英語は単語として（premier に mie を当てない）", () => {
        expect(prefectureOfText("premier")).toBeNull();
        expect(prefectureOfText("Mie")).toBe(pref("三重県"));
    });

    it("県名の無い地名は当てない（山中湖・パリ）", () => {
        expect(prefectureOfText("山中湖")).toBeNull();
        expect(prefectureOfText("パリ")).toBeNull();
        expect(prefectureOfText("")).toBeNull();
        expect(prefectureOfText(undefined)).toBeNull();
    });

    it("座標はいちばん近い台帳のスポットの県（日本の外・遠すぎるときは null）", () => {
        expect(nearestPrefecture(35.68, 139.76)).toBe(pref("東京都"));     // 東京駅
        expect(nearestPrefecture(43.06, 141.35)).toBe(pref("北海道"));     // 札幌
        expect(nearestPrefecture(26.21, 127.68)).toBe(pref("沖縄県"));     // 那覇
        expect(nearestPrefecture(34.99, 135.76)).toBe(pref("京都府"));     // 京都駅
        expect(nearestPrefecture(48.86, 2.35)).toBeNull();                 // パリ
        expect(nearestPrefecture(30.0, 150.0)).toBeNull();                 // 枠の中だが海の上
        expect(nearestPrefecture(Number.NaN, 139)).toBeNull();
    });

    it("写真の県: スポット → 撮影地の文字 → 座標 の順", () => {
        expect(prefectureOfPhoto(photo({ spotId: ABASHIRI.spotId, location: "東京" }))).toBe(pref("北海道"));
        expect(prefectureOfPhoto(photo({ location: "大阪", coords: { lat: 43.06, lng: 141.35 } }))).toBe(pref("大阪府"));
        expect(prefectureOfPhoto(photo({ location: "山中湖", coords: { lat: 35.42, lng: 138.87 } }))).toBe(pref("山梨県"));
        expect(prefectureOfPhoto(photo({ location: "山中湖" }))).toBeNull();
    });

    it("10県で銅", () => {
        const names = ["北海道", "青森", "岩手", "宮城", "秋田", "山形", "福島", "茨城", "栃木", "群馬"];
        const photos = names.map((n) => photo({ location: n }));
        expect(countBadges(photos.slice(0, 9), []).prefectures).toBe(9);
        expect(countBadges(photos, []).prefectures).toBe(10);
        // 同じ県を何枚撮っても1
        expect(countBadges([...photos, photo({ location: "北海道 富良野" })], []).prefectures).toBe(10);
    });
});

describe("国（iOS の VisitedCountries と同じ）", () => {
    it("書かれている国だけ。地名から当てない", () => {
        expect(countryOfText("パリ, フランス")).toBe("フランス");
        expect(countryOfText("Reykjavik, Iceland")).toBe("アイスランド");
        expect(countryOfText("パリ")).toBeNull();
        expect(countryOfText("ケープタウン 南アフリカ")).toBe("南アフリカ");
    });

    it("県の名前があれば日本（撮影地の候補の字は「日本」を書かない・2026-12-30）", () => {
        for (const s of ["富士吉田市（山梨県）", "Fujiyoshida, Yamanashi", "Kyoto"]) expect(countryOfText(s), s).toBe("日本");
        expect(countryOfText("Nara Lodge")).toBeNull();
    });

    it("3か国で銅（同じ国は1）", () => {
        const photos = ["パリ, フランス", "フランス ヴェルサイユ", "バルセロナ スペイン", "日本"].map((l) => photo({ location: l }));
        expect(countBadges(photos, []).countries).toBe(3);
        expect(tierFor("countries", countBadges(photos, []).countries)).toBe(1);
    });
});

describe("季節", () => {
    it("北半球: 3〜5 春・6〜8 夏・9〜11 秋・12〜2 冬", () => {
        expect([3, 4, 5].map((m) => seasonOf(m, false))).toEqual([0, 0, 0]);
        expect([6, 7, 8].map((m) => seasonOf(m, false))).toEqual([1, 1, 1]);
        expect([9, 10, 11].map((m) => seasonOf(m, false))).toEqual([2, 2, 2]);
        expect([12, 1, 2].map((m) => seasonOf(m, false))).toEqual([3, 3, 3]);
    });

    it("南半球は入れ替える（1月は夏）", () => {
        expect(seasonOf(1, true)).toBe(1);
        expect(seasonOf(7, true)).toBe(3);
    });

    it("撮影日 → EXIF の順で年月を読む", () => {
        expect(yearMonthOf(photo({ date: "2024-10-12" }))).toEqual({ y: 2024, m: 10 });
        expect(yearMonthOf(photo({ exif: { dateTimeOriginal: "2023:06:21 05:00:00" } }))).toEqual({ y: 2023, m: 6 });
        expect(yearMonthOf(photo())).toBeNull();
    });

    it("四季の数: そろう前はいちばん多い年の季節の数、そろったら3年ぶんの合計", () => {
        expect(countSeasons([])).toBe(0);
        expect(countSeasons([1, 1, 1])).toBe(1);        // 1つずつ3年では銅にもならない
        expect(countSeasons([3, 3])).toBe(3);
        expect(countSeasons([4])).toBe(4);
        expect(countSeasons([4, 2, 3, 1])).toBe(9);     // 多い順に3年。あと3つの季節で虹
        expect(countSeasons([4, 4, 3])).toBe(11);
        expect(countSeasons([4, 4, 4, 4])).toBe(12);
        expect(tierFor("seasons", countSeasons([2, 1]))).toBe(1);
        expect(tierFor("seasons", countSeasons([3]))).toBe(2);
        expect(tierFor("seasons", countSeasons([4, 3, 3]))).toBe(3);
        expect(tierFor("seasons", countSeasons([4, 4, 4]))).toBe(4);
    });

    it("写真から四季を数える", () => {
        const y2024 = ["2024-01-05", "2024-04-05", "2024-07-05", "2024-10-05"].map((d) => photo({ date: d }));
        const y2025 = ["2025-01-05", "2025-04-05", "2025-07-05"].map((d) => photo({ date: d }));
        expect(countBadges(y2025, []).seasons).toBe(3);
        expect(countBadges([...y2024, ...y2025], []).seasons).toBe(7);
        expect(countBadges([...y2024, ...y2025, photo({ date: "2025-12-24" })], []).seasons).toBe(7);   // 冬を足しても秋が無い
        expect(countBadges([...y2024, ...y2025, photo({ date: "2025-10-24" })], []).seasons).toBe(8);
    });

    it("南半球の写真は季節を入れ替えて数える", () => {
        const syd = { lat: -33.87, lng: 151.21 };
        // 南半球の 1月=夏・4月=秋・7月=冬・10月=春
        const photos = ["2024-01-05", "2024-04-05", "2024-07-05", "2024-10-05"].map((d) => photo({ date: d, coords: syd }));
        expect(countBadges(photos, []).seasons).toBe(4);
        // 北の夏（7月）と南の冬（7月）を混ぜると、夏が2回で冬が無い
        const mixed = [
            photo({ date: "2024-04-05" }), photo({ date: "2024-07-05" }), photo({ date: "2024-10-05" }),
            photo({ date: "2024-01-05", coords: syd }),   // 南の1月＝夏
        ];
        expect(countBadges(mixed, []).seasons).toBe(3);
    });
});

describe("光（日の出・日の入り）", () => {
    // 東京・2024-06-21: 日の出 4:25・日の入り 19:00（JST・国立天文台の暦とおおむね同じ）
    const tokyo = { coords: { lat: 35.68, lng: 139.76 }, location: "東京" };
    const at = (dt: string, extra: Record<string, unknown> = tokyo) => photo({ ...extra, exif: { dateTimeOriginal: dt } });

    it("白夜・極夜は時刻が無い", () => {
        expect(sunriseSunset(2024, 6, 21, 69.65, 18.96)).toBeNull();   // トロムソの夏至
    });

    it("日の出の前後1時間は朝", () => {
        expect(lightOf(at("2024-06-21T04:30:00"))).toBe("morning");
        expect(lightOf(at("2024-06-21T03:30:00"))).toBe("morning");   // 出の55分前
        expect(lightOf(at("2024-06-21T05:20:00"))).toBe("morning");
        expect(lightOf(at("2024-06-21T05:40:00"))).toBeNull();        // 出の1時間15分後
        expect(lightOf(at("2024-06-21T12:00:00"))).toBeNull();
    });

    it("日の入りから翌日の日の出の1時間前までは夜", () => {
        expect(lightOf(at("2024-06-21T18:50:00"))).toBe("evening");    // 入りの前
        expect(lightOf(at("2024-06-21T19:10:00"))).toBe("night");
        expect(lightOf(at("2024-06-21T23:59:00"))).toBe("night");
        expect(lightOf(at("2024-06-22T02:00:00"))).toBe("night");
        expect(lightOf(at("2024-06-22T03:15:00"))).toBe("night");       // 次の出の1時間10分前
    });

    it("夕方は日の入りの前1時間。入りの時刻は夜で、朝・夕・夜の窓は重ならない", () => {
        const { rise, set } = sunriseSunset(2024, 6, 21, tokyo.coords.lat, tokyo.coords.lng)!;
        const next = sunriseSunset(2024, 6, 22, tokyo.coords.lat, tokyo.coords.lng)!;
        const HOUR = 3_600_000;
        // 秒より細かい時刻は書けないので、境目の前後1秒で見る
        const kind = (ms: number) => lightOf(at(new Date(Math.ceil(ms / 1000) * 1000).toISOString().replace(".000", "")));
        expect(kind(set - HOUR - 1000)).toBeNull();
        expect(kind(set - HOUR)).toBe("evening");
        expect(kind(set - 1000)).toBe("evening");
        expect(kind(set)).toBe("night");
        expect(kind(next.rise - HOUR - 1000)).toBe("night");
        expect(kind(next.rise - HOUR)).toBe("morning");
        expect(kind(rise + HOUR + 1000)).toBeNull();
        // 入りがちょうど秒の切れ目に来る日で、入りの時刻そのものを見る（10年に数日ある）
        const exact = Array.from({ length: 3650 }, (_, i) => new Date(Date.UTC(2020, 0, 1 + i)))
            .map((d) => sunriseSunset(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate(), tokyo.coords.lat, tokyo.coords.lng)!.set)
            .filter((ms) => ms % 1000 === 0);
        expect(exact.length).toBeGreaterThan(0);
        for (const ms of exact) expect(kind(ms)).toBe("night");
        const counts = countBadges([at("2024-06-21T18:30:00"), at("2024-06-21T19:30:00"), at("2024-06-21T04:30:00")], []);
        expect([counts.morning, counts.evening, counts.night]).toEqual([1, 1, 1]);
    });

    it("ゾーンが書いてあれば、それで瞬間にする", () => {
        // 2024-06-20T19:30Z ＝ JST 6/21 4:30
        expect(shotInstant(at("2024-06-20T19:30:00Z"))).toBe(Date.UTC(2024, 5, 20, 19, 30));
        expect(lightOf(at("2024-06-21T04:30:00+09:00"))).toBe("morning");
        expect(lightOf(at("2024-06-20T19:30:00Z", { coords: tokyo.coords }))).toBe("morning");
    });

    it("座標・撮影時刻が無い写真は数えない", () => {
        expect(lightOf(photo({ location: "東京", exif: { dateTimeOriginal: "2024-06-21T04:30:00" } }))).toBeNull();
        expect(lightOf(photo({ ...tokyo, date: "2024-06-21" }))).toBeNull();        // 日付だけ
    });

    it("時刻帯を決められない壁時計は数えない（パリの座標だけ・撮影地なし）", () => {
        expect(lightOf(at("2024-06-21T05:50:00", { coords: { lat: 48.86, lng: 2.35 } }))).toBeNull();
        // 撮影地に国が書いてあれば、その国の時刻帯（夏時間込み）で直す。パリの出は 5:47
        expect(lightOf(at("2024-06-21T05:50:00", { coords: { lat: 48.86, lng: 2.35 }, location: "パリ, フランス" }))).toBe("morning");
        // 時刻帯が複数ある国（アメリカ）は決めない
        expect(timeZoneOfPhoto(photo({ location: "ニューヨーク アメリカ" }))).toBeNull();
    });

    it("撮影日（date）に時刻が入っていれば、それも読む", () => {
        expect(lightOf(photo({ ...tokyo, date: "2024-06-21T19:30:00" }))).toBe("night");
    });

    it("南半球（シドニー 1月・出 5:50 頃 AEDT）", () => {
        const syd = { coords: { lat: -33.87, lng: 151.21 }, location: "シドニー オーストラリア" };
        // オーストラリアは時刻帯が複数あるので表に無い → スポット・県が無ければ決めない
        expect(lightOf(at("2024-01-10T05:50:00", syd))).toBeNull();
        expect(lightOf(at("2024-01-09T18:50:00Z", { coords: syd.coords }))).toBe("morning");
    });

    it("壁時計 → 瞬間（夏時間の前後）", () => {
        expect(wallClockToInstant(Date.UTC(2024, 0, 15, 12), "Europe/Paris")).toBe(Date.UTC(2024, 0, 15, 11));
        expect(wallClockToInstant(Date.UTC(2024, 6, 15, 12), "Europe/Paris")).toBe(Date.UTC(2024, 6, 15, 10));
        expect(wallClockToInstant(Date.UTC(2024, 6, 15, 12), "Asia/Tokyo")).toBe(Date.UTC(2024, 6, 15, 3));
        expect(wallClockToInstant(Date.UTC(2024, 6, 15, 12), "Not/AZone")).toBeNull();
    });

    it("10枚で朝の銅", () => {
        const mornings = Array.from({ length: 10 }, (_, i) => at(`2024-06-${String(i + 1).padStart(2, "0")}T04:30:00`));
        const counts = countBadges(mornings, []);
        expect(counts.morning).toBe(10);
        expect(counts.night).toBe(0);
        expect(tierFor("morning", counts.morning)).toBe(1);
    });
});

describe("旅の一冊（iOS の TripBook.groupTrips と同じ規則）", () => {
    const book = (g: string, ...dates: (string | undefined)[]) => dates.map((d) => photo({ groupId: g, date: d }));

    it("trip- の束・撮影日のある2枚以上・30日以内だけ1冊", () => {
        expect(countBooks(book("trip-a", "2024-05-01", "2024-05-03"))).toBe(1);
        expect(countBooks(book("trip-b", "2024-05-01"))).toBe(0);                          // 1枚
        expect(countBooks(book("trip-c", "2024-05-01", "2024-06-15"))).toBe(0);            // 45日
        expect(countBooks(book("trip-d", "2024-05-01", "2024-05-31"))).toBe(1);            // ちょうど30日
        expect(countBooks(book("plain-group", "2024-05-01", "2024-05-02"))).toBe(0);       // 旅の束でない
        expect(countBooks(book("trip-e", "2024-05-01", undefined, "2024-02-30"))).toBe(0); // 撮影日のある1枚だけ
        expect(countBooks(book(" trip-f ", "2024-05-01", "2024-05-02"))).toBe(1);          // 前後の空白は落とす
    });

    it("3冊で銅", () => {
        const photos = [
            ...book("trip-1", "2024-01-01", "2024-01-02"),
            ...book("trip-2", "2024-02-01", "2024-02-02"),
            ...book("trip-3", "2024-03-01", "2024-03-02"),
        ];
        expect(countBadges(photos, []).books).toBe(3);
        // 下書きの写真は数えない（公開している写真だけ）
        photos[5] = { ...photos[5], published: false };
        expect(countBadges(photos, []).books).toBe(2);
    });
});

describe("行けた場所", () => {
    it("SPOT-<スラッグ> を台帳で spotId に結び、その spotId の写真があれば1", () => {
        const photos = [photo({ spotId: ABASHIRI.spotId })];
        expect(countWish(photos, [`SPOT-${ABASHIRI.slug}`])).toBe(1);
        expect(countWish(photos, [ABASHIRI.slug])).toBe(0);                // 撮影地のスラッグ（台帳のスポットではない）
        expect(countWish(photos, ["SPOT-no-such-spot"])).toBe(0);
        expect(countWish([], [`SPOT-${ABASHIRI.slug}`])).toBe(0);
        // 同じスポットを何枚撮っても1
        expect(countWish([...photos, photo({ spotId: ABASHIRI.spotId })], [`SPOT-${ABASHIRI.slug}`])).toBe(1);
    });
});

describe("場所のメダル（写真に付けた観光スポット）", () => {
    const at = (spotId: string, over: Record<string, unknown> = {}) => photo({ spotId, ...over });

    it("分類ごとに、異なるスポットの数を数える", () => {
        const c = countBadges([
            at("sp_f7e83b7cf59b"), at("sp_f7e83b7cf59b"), at("sp_ed2ba60dc59c"),    // 安達太良山（2枚）・大涌谷
            at("sp_ba2eb196c961"), at("sp_7a373f71aa80"),                            // 海岸・灯台
            at("sp_814e922dec18"), at("sp_a772be00696a"), at("sp_38b1a9740ce6"),     // 滝・湖沼・峡谷
            at("sp_fa03bcbb81ed"),                                                   // 島
            at("sp_5299c84ae246"), at("sp_5e2affd3b6bb"),                            // 城・城跡
            at("sp_266bdc374b1e"), at("sp_2b60d57eca34"), at("sp_d41c6b8e7025"),     // 寺社・寺院・神社
            at("sp_3b2a3c4971d8"),                                                   // 公園（どれでもない）
        ], []);
        expect([c.mountain, c.coast, c.water, c.island, c.castle, c.shrine]).toEqual([2, 2, 3, 1, 2, 3]);
        expect(c.spots).toBe(14);
        expect(c.photos).toBe(15);
        expect(c.ends).toBe(0);
    });

    it("本土の四つの端（岬なので海辺にも数える）", () => {
        const ends = ["sp_00594206ab2d", "sp_1645945a4891", "sp_15791ebe3d97", "sp_524bf2864197"].map((id) => at(id));
        const c = countBadges([...ends, at("sp_00594206ab2d")], []);
        expect(c.ends).toBe(4);
        expect(tierFor("ends", c.ends)).toBe(4);
        expect(c.coast).toBe(4);
    });

    it("同じ場所の四季は年をまたいでよい。3つの季節では数えない", () => {
        const id = "sp_f7e83b7cf59b";
        const three = ["2022-04-01", "2023-07-01", "2024-10-01"].map((date) => at(id, { date }));
        expect(countBadges(three, []).place).toBe(0);
        expect(countBadges([...three, at("sp_ed2ba60dc59c", { date: "2024-01-01" })], []).place).toBe(0);   // 別の場所の冬
        expect(countBadges([...three, at(id, { date: "2025-01-01" })], []).place).toBe(1);
    });

    it("南半球の場所は、座標の無い写真が混ざっても同じ月を2つの季節に数えない", () => {
        const id = "sp_000000000001";
        const south = { lat: -33.87, lng: 151.21 };
        // 1月と4月と10月だけ（夏・秋・春）。座標の無い1月を北半球の冬と数えると、四季がそろって見える
        const photos = [at(id, { date: "2024-01-05", coords: south }), at(id, { date: "2025-01-05" }),
            at(id, { date: "2024-04-05", coords: south }), at(id, { date: "2024-10-05", coords: south })];
        expect(countBadges(photos, []).place).toBe(0);
        expect(countBadges([...photos, at(id, { date: "2024-07-05" })], []).place).toBe(1);
    });

    it("十二か月は、1つの暦年のうち撮った月の数のいちばん多い年", () => {
        const c = countBadges(["2024-01-05", "2024-01-20", "2024-02-05", "2025-03-05", "2025-04-05", "2025-05-05"].map((date) => photo({ date })), []);
        expect(c.months).toBe(3);
        expect(countBadges([], []).months).toBe(0);
    });
});

describe("保存済みに重ねる", () => {
    const AT0 = "2026-01-01T00:00:00.000Z";
    const NOW = "2026-10-09T00:00:00.000Z";
    const counts = (over: Partial<Record<string, number>>) =>
        ({ ...Object.fromEntries(COUNTED_BADGE_KEYS.map((k) => [k, 0])), ...over }) as Parameters<typeof mergeBadges>[1];

    it("上がった段だけ at を今にし、通知に回す", () => {
        const r = mergeBadges({ first: { tier: 1, at: AT0 } }, counts({ first: 3, morning: 50 }), NOW);
        expect(r.badges).toEqual({ first: { tier: 1, at: AT0 }, morning: { tier: 2, at: NOW } });
        expect(r.upgraded).toEqual([{ key: "morning", tier: 2 }]);
    });

    it("段は下げない（写真を消しても残る）", () => {
        const r = mergeBadges({ prefectures: { tier: 2, at: AT0 } }, counts({ prefectures: 3 }), NOW);
        expect(r.badges.prefectures).toEqual({ tier: 2, at: AT0 });
        expect(r.upgraded).toEqual([]);
    });

    it("数えないメダル（earlyUser）はそのまま残る", () => {
        const r = mergeBadges({ earlyUser: { tier: 1, at: AT0 } }, counts({}), NOW);
        expect(r.badges).toEqual({ earlyUser: { tier: 1, at: AT0 } });
    });

    it("進み具合: 持っている段・次の線・earlyUser", () => {
        const p = badgeProgress(counts({ prefectures: 12, first: 1 }), { earlyUser: { tier: 1, at: AT0 }, morning: { tier: 1, at: AT0 } });
        expect(p.prefectures).toEqual({ count: 12, tier: 1, next: 20 });
        expect(p.first).toEqual({ count: 1, tier: 1, next: null });
        // 写真が減って数が線を割っても、持っている段は下げない。次の線は持っている段の次（10 ではなく 50）
        expect(p.morning).toEqual({ count: 0, tier: 1, next: 50 });
        expect(p.earlyUser).toEqual({ count: 1, tier: 1, next: null });
        expect(badgeProgress(counts({}), undefined).earlyUser).toEqual({ count: 0, tier: 0, next: null });
    });

    it("進み具合: 最上段を持っていれば、数が減っても次の線は無い", () => {
        const p = badgeProgress(counts({ wish: 2 }), sanitizeBadges({ wish: { tier: 3, at: AT0 } }));
        // 3段の頃の白金（段3・取った日が古い）は、数が減っていても虹のまま。知らせも出さない
        expect(p.wish).toEqual({ count: 2, tier: 4, next: null });
        const r = mergeBadges({ wish: { tier: 3, at: AT0 } }, counts({ wish: 2 }), NOW);
        expect(r).toEqual({ badges: { wish: { tier: 4, at: AT0 } }, upgraded: [] });
    });

    it("4段になってから付いた段3は金。虹までの数を出し、届けば上がる", () => {
        const at = "2026-12-24T00:00:00.000Z";
        expect(badgeProgress(counts({ morning: 120 }), { morning: { tier: 3, at } }).morning).toEqual({ count: 120, tier: 3, next: 200 });
        expect(mergeBadges({ morning: { tier: 3, at } }, counts({ morning: 200 }), NOW).upgraded).toEqual([{ key: "morning", tier: 4 }]);
    });
});
