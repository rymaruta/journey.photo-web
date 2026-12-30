import { describe, it, expect } from "vitest";
import rawLedger from "../../../content/spots.json";
import { leadingAreas, placeListParts, placeParts, placeLine, areaKind, COUNTRIES, PREFECTURES, installPlaceTable } from "../placeParts";
import { OVERSEAS_AREAS, OVERSEAS_AREAS_IN_CONTEXT } from "../placeName";

// ここで見るのは表の答え（サーバーと同じ形）。ブラウザの控えとの突き合わせは `placeIndex.test.ts`
installPlaceTable(OVERSEAS_AREAS, OVERSEAS_AREAS_IN_CONTEXT);

/**
 * 撮影地の文字列を「見出し／どこの／地域か」に分ける（表示専用・データは変えない）。
 * 2026-09-30 のレビュー: 「フランス」「パリ」「フランス ヴェルサイユ」が同じ一覧に並ぶ・
 * 長い住所がそのまま見出しになる。
 */
describe("placeParts", () => {
    it("長い住所は、具体的な場所を見出しに・地域を「どこの」に", () => {
        expect(placeParts("香川県 観音寺市 高屋神社")).toEqual({ title: "高屋神社", context: "香川県 観音寺市", kind: "place" });
        expect(placeParts("茨城県 ひたちなか市 国営ひたち海浜公園")).toEqual({ title: "国営ひたち海浜公園", context: "茨城県 ひたちなか市", kind: "place" });
    });

    it("国・都市は地域と分かる（どちらの書き順でも）", () => {
        expect(placeParts("フランス")).toEqual({ title: "フランス", context: "", kind: "country" });
        expect(placeParts("パリ")).toEqual({ title: "パリ", context: "", kind: "municipality" });
        expect(placeParts("フランス ヴェルサイユ")).toEqual({ title: "ヴェルサイユ", context: "フランス", kind: "municipality" });
        expect(placeParts("パリ, フランス")).toEqual({ title: "パリ", context: "フランス", kind: "municipality" });
        expect(placeParts("北海道").kind).toBe("prefecture");
        expect(placeParts("東京").kind).toBe("prefecture");
        expect(placeParts("福岡").kind).toBe("prefecture");
    });

    it("括弧の中は「どこの」", () => {
        expect(placeParts("オペラ・ガルニエ（パリ）")).toEqual({ title: "オペラ・ガルニエ", context: "パリ", kind: "place" });
        expect(placeParts("金閣寺 (京都府)")).toEqual({ title: "金閣寺", context: "京都府", kind: "place" });
    });

    it("地域と分からないものは「場所」——観光スポットだとは名乗らない", () => {
        expect(placeParts("山中湖")).toEqual({ title: "山中湖", context: "", kind: "place" });
        expect(areaKind("高屋神社")).toBe("place");
        expect(areaKind("観音寺市")).toBe("municipality");
    });

    // 1語の「〜町」「〜村」は地名・施設名のことが多い（祇園町・明治村）。並んだときだけ地域
    it("区・町・村は、県か市と並んでいるときだけ地域", () => {
        expect(placeParts("祇園町").kind).toBe("place");
        expect(placeParts("明治村").kind).toBe("place");
        expect(placeParts("東京都 渋谷区")).toEqual({ title: "渋谷区", context: "東京都", kind: "municipality" });
        expect(placeParts("観音寺市").kind).toBe("municipality");
    });

    it("カードの2行目: 地域でも「どこの」を残す（「パリ」と「パリ, フランス」を見分ける）", () => {
        // 枚数との区切りは描く側の余白（「・」で終わらない・2026-12-02）
        expect(placeLine("パリ")).toBe("地域");
        expect(placeLine("パリ, フランス")).toBe("フランスの地域");
        expect(placeLine("香川県 観音寺市 高屋神社")).toBe("香川県 観音寺市");
        expect(placeLine("山中湖")).toBe("");
    });

    it("空は空", () => {
        expect(placeParts("  ")).toEqual({ title: "", context: "", kind: "place" });
    });

    /// 台帳に地域が増えたら表を足す（増えた地域を「場所」と誤って名乗らない）
    it("台帳（公開済み）の国・都道府県・海外の地域名は、すべて地域と分かる", () => {
        const rows = (rawLedger as Array<{ status: string; region?: { country?: string; prefecture?: string; city?: string } }>)
            .filter((r) => r.status === "published");
        const missing = new Set<string>();
        for (const r of rows) {
            const g = r.region ?? {};
            if (g.country && !COUNTRIES.includes(g.country)) missing.add(g.country);
            if (g.country === "日本") {
                if (g.prefecture && !PREFECTURES.includes(g.prefecture)) missing.add(g.prefecture);
            } else {
                for (const v of [g.prefecture, g.city]) if (v && !COUNTRIES.includes(v) && !OVERSEAS_AREAS.includes(v) && !OVERSEAS_AREAS_IN_CONTEXT.includes(v)) missing.add(v);
            }
        }
        expect([...missing], "placeName.ts（国は placeParts.ts）の表に足すこと").toEqual([]);
    });
    /// 短い名前・一般的な名前は「並んでいるときだけ」地域（1語の撮影地を地域と誤読しない・2026-10-11）
    it("OVERSEAS_AREAS_IN_CONTEXT の名前は、1語なら場所のまま・国と並べば地域", () => {
        expect(OVERSEAS_AREAS_IN_CONTEXT.length).toBeGreaterThan(0);
        for (const name of OVERSEAS_AREAS_IN_CONTEXT) {
            // 1語: 表に足す前と同じ（場所・2行目は空）＝ユーザーの撮影地の見え方が変わらない
            expect(areaKind(name), name).toBe("place");
            expect(placeParts(name), name).toEqual({ title: name, context: "", kind: "place" });
            expect(placeLine(name), name).toBe("");
        }
        expect(placeParts("スリランカ 南部州")).toEqual({ title: "南部州", context: "スリランカ", kind: "municipality" });
        expect(placeParts("ゴール, スリランカ")).toEqual({ title: "ゴール", context: "スリランカ", kind: "municipality" });
        expect(placeParts("ゴール")).toEqual({ title: "ゴール", context: "", kind: "place" });
    });

    it("短い名前・方角だけの名前は OVERSEAS_AREAS に入れない（OVERSEAS_AREAS_IN_CONTEXT へ）", () => {
        const generic = /^(北|南|東|西|中|中央|北西|北東|南西|南東|中部|北部|南部|東部|西部)(部)?(州|県|地方|区|地域|郡)$/;
        // 2026-12-04: 「市」で終わる名前は1語でも市区町村と読まれる（`areaKind` の CITY）ので、短くても足してよい（フエ市・南京市）
        // 2026-10-11 より前に入っていた名前（北区・南区・中区など）は対象外——今回の範囲で増やさない見張り
        const added = OVERSEAS_AREAS.slice(OVERSEAS_AREAS.indexOf("ラージャスターン州"));
        expect(added.length).toBeGreaterThan(0);
        expect(added.filter((n) => ([...n].length <= 3 && !/市$/.test(n)) || generic.test(n))).toEqual([]);
        expect(OVERSEAS_AREAS_IN_CONTEXT.filter((n) => OVERSEAS_AREAS.includes(n))).toEqual([]);
    });
});

describe("一覧に出す名前（`placeListParts`）", () => {
    it.each([
        ["石川県 金沢市 兼六園 920-0936", "兼六園", "石川県 金沢市"],
        ["石川県 志賀町 世界一長いベンチ 国道249号 925-0499", "世界一長いベンチ", "石川県 志賀町"],
        ["ヴェルサイユ, Versailles, Yvelines, イル＝ド＝フランス地域圏, フランス・メトロポリテーヌ, 78000, フランス", "ヴェルサイユ", "フランス"],
        ["香川県 観音寺市 高屋神社", "高屋神社", "香川県 観音寺市"],
        // 住所が長く続く日本の名前は「日本」だけにせず、県と市まで（本番にある書き方）
        ["兼六園, 金沢市, 石川県, 920-0936, 日本", "兼六園", "石川県 金沢市"],
        ["ひろめ市場, 追手筋, 追手筋一丁目, 廿代町, 高知市, 高知県, 780-8571, 日本", "ひろめ市場", "高知県 高知市"],
        ["アクアイグニス, 1, 大羽根園青葉町, 菰野町, 三重郡, 三重県, 510-1233, 日本", "アクアイグニス", "三重県 菰野町"],
        ["瀋陽市, 遼寧省, 中国", "瀋陽市", "中国"],
        // 広い方から書いた名前は、場所の名前を落とさない
        ["東京都, 渋谷区, 代々木公園", "代々木公園", "東京都 渋谷区"],
        ["パリ, フランス", "パリ", "フランス"],
        ["オペラ・ガルニエ（パリ）", "オペラ・ガルニエ", "パリ"],
        // 数字の入った名前は住所と取り違えない
        ["豊川稲荷 1000本のぼり", "豊川稲荷 1000本のぼり", ""],
        // 落とすと何も残らない名前は、そのまま出す
        ["920-0936", "920-0936", ""],
    ])("%s", (label, title, context) => {
        const p = placeListParts(label);
        expect([p.title, p.context]).toEqual([title, context]);
    });
});

describe("題の先頭の地域を分ける（`leadingAreas`）", () => {
    it.each([
        ["山口県 長門市 元乃隅神社", ["山口県", "長門市"], "元乃隅神社"],
        ["長野県 南木曽町 妻籠宿", ["長野県", "南木曽町"], "妻籠宿"],
        ["フランス ヴェルサイユ", ["フランス"], "ヴェルサイユ"],
        ["山口県", [], "山口県"],
        ["パリ, フランス", [], "パリ, フランス"],
        ["オペラ・ガルニエ（パリ）", [], "オペラ・ガルニエ（パリ）"],
    ])("%s", (label, areas, rest) => {
        expect(leadingAreas(label)).toEqual({ areas, rest });
        // 字と順は変わらない（h1 の文を変えない）
        expect([...areas, rest].join(" ")).toBe(label);
    });
});
