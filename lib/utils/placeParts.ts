// lib/utils/placeParts.ts
//
// **撮影地の文字列を「見出し」と「どこの」に分け、地域か具体的な場所かを見分ける**（表示専用）。
//
// 2026-09-30 のレビュー:
//   - 「フランス」「パリ」「フランス ヴェルサイユ」が同じ一覧に並び、地域と撮影スポットの違いが伝わらない
//   - 長い住所（「香川県 観音寺市 高屋神社」）がそのままカードの見出しになる
//
// ## 何をするか（データは1文字も変えない）
//
//   - 見出し = いちばん具体的な部分（「高屋神社」「ヴェルサイユ」「オペラ・ガルニエ」）
//   - どこの = その前後の地域（「香川県 観音寺市」「フランス」「パリ」）
//   - 種類   = 国・都道府県・市区町村（地域）か、それより狭い場所か
//
// URL・集約ページのスラッグ・保存済みの場所は**元の文字列のまま**（`collectEntries` の
// `slug`）。ここは画面の字面だけを変えるので、共有 URL も `/location/*` も壊れない。
//
// ## 地域の見分け方
//
// 国と都道府県は下の表、日本の市区町村は語尾（市・区・町・村・郡）、海外の都市と州は
// 撮影スポットの台帳（公開済み）に出てくる地域名の表（`placeName.ts` の `OVERSEAS_AREAS`）で見る。
//
// ## 海外の表はブラウザに載せない（2026-12-30）
//
// 表は gzip 約 26KB あり、写真を並べる公開の頁（トップ・観光スポット・写真の頁）が毎回読んでいた。
// 引くのは、出ている写真の撮影地に出てくる言葉だけなので、ビルドのときに引いた答えの控え
// （`app/data/place-index.json`・`scripts/sync-photos-from-ddb.js` が写真と同じ書き込みで作る）だけを持つ。
//
//   - 控えにある言葉 … 表を引いたのと同じ答え（サーバーの HTML とブラウザの最初の描画も同じ値になる）
//   - 控えに無い言葉 … ビルドのあとに投稿された写真や、フォロワーだけの写真。印（`placeTableMissing`）を立て、
//     `usePlaceTable` が表を後から読んで描き直す。**`placeParts`・`metaPlace`・`photoAltText` を描画で使う
//     クライアントの部品は、必ず `usePlaceTable()` を呼ぶこと**（見張りは `placeIndex.test.ts`）
//   - サーバー（RSC）は `lib/server/photos.ts` が表を丸ごと入れるので、いつも表を引く
//
// **推測で「撮影スポット」とは名乗らない。** 地域と分からなかったものは「場所」（種類 place）
// とするだけで、公式の撮影スポットだとは言わない（それは `spotId` の紐付けだけが言える）。

import PLACE_INDEX from "@/app/data/place-index.json";

/** 国（台帳に出るもの＋よく書かれるもの） */
export const COUNTRIES: readonly string[] = [
    "日本", "フランス", "スペイン", "フィンランド", "イタリア", "ドイツ", "チェコ", "スイス", "ギリシャ", "イギリス", "オランダ", "ポルトガル", "クロアチア", "バチカン市国", "オーストリア", "アメリカ", "アメリカ合衆国", "カナダ", "メキシコ", "ブラジル", "ペルー", "オーストラリア", "ニュージーランド", "韓国", "台湾", "中国", "香港", "マカオ", "タイ", "ベトナム", "シンガポール", "マレーシア", "インドネシア", "フィリピン", "インド", "トルコ", "エジプト", "モロッコ", "アイスランド", "ノルウェー", "スウェーデン", "デンマーク", "ベルギー", "ポーランド", "ハンガリー", "アイルランド", "スコットランド",
    "スロベニア", "スリランカ", "ヨルダン", "アラブ首長国連邦", "イラン", "アルゼンチン", "ジンバブエ", "カンボジア", "ラオス", "ミャンマー", "モンゴル", "ウズベキスタン", "ジョージア", "チリ", "ネパール", "南アフリカ", "ケニア", "タンザニア",
    // 2026-12-22: 海外の第13束で足した国
    "ルクセンブルク", "モナコ", "マルタ", "スロバキア", "ルーマニア", "ブルガリア", "セルビア", "モンテネグロ", "ボスニア・ヘルツェゴビナ", "エストニア", "ラトビア", "リトアニア", "アルメニア", "ブルネイ", "ブータン", "チュニジア", "ナミビア", "モーリシャス", "ボリビア", "キューバ", "コスタリカ", "フィジー", "パラオ",
];

/** 都道府県（語尾つき）。語尾なし（「東京」「大阪」「北海道」）も地域として見る */
export const PREFECTURES: readonly string[] = [
    "北海道", "青森県", "岩手県", "宮城県", "秋田県", "山形県", "福島県", "茨城県", "栃木県", "群馬県", "埼玉県", "千葉県", "東京都", "神奈川県", "新潟県", "富山県", "石川県", "福井県", "山梨県", "長野県", "岐阜県", "静岡県", "愛知県", "三重県", "滋賀県", "京都府", "大阪府", "兵庫県", "奈良県", "和歌山県", "鳥取県", "島根県", "岡山県", "広島県", "山口県", "徳島県", "香川県", "愛媛県", "高知県", "福岡県", "佐賀県", "長崎県", "熊本県", "大分県", "宮崎県", "鹿児島県", "沖縄県",
];

const COUNTRY_SET = new Set(COUNTRIES);
const PREF_SET = new Set([...PREFECTURES, ...PREFECTURES.map((p) => p.replace(/[都府県]$/, "")).filter((p) => p !== "北海")]);

/** 海外の表の答え（`area` はいつでも地域・`context` はほかの地域と並んでいるときだけ地域・`none` は表に無い） */
export type PlaceIndex = { areas: string[]; contextAreas: string[]; others: string[] };
type OverseasHit = "area" | "context" | "none";

function toHits(index: Omit<PlaceIndex, "others"> & Partial<PlaceIndex>): Map<string, OverseasHit> {
    const m = new Map<string, OverseasHit>();
    for (const t of index.others ?? []) m.set(t, "none");
    for (const t of index.contextAreas) m.set(t, "context");
    for (const t of index.areas) m.set(t, "area");
    return m;
}

// **型は明示する。** 写真が無い環境では3つとも空で、TypeScript が `never[]` と読む（`photo-index.json` と同じ）
const INDEX_HITS = toHits(PLACE_INDEX as PlaceIndex);
/** 表を丸ごと入れたあとはこちら（無い言葉は「表に無い」と言い切れる） */
let fullHits: Map<string, OverseasHit> | null = null;
let missing = false;
let recording: Set<string> | null = null;

/** 海外の表を引く。控えにも表にも無ければ「無い」と答え、表が要る印を立てる */
function overseas(token: string): OverseasHit {
    recording?.add(token);
    if (fullHits) return fullHits.get(token) ?? "none";
    const hit = INDEX_HITS.get(token);
    if (hit === undefined) missing = true;
    return hit ?? "none";
}

/** 表を丸ごと入れる（サーバーと、後から読んだブラウザ） */
export function installPlaceTable(areas: readonly string[], contextAreas: readonly string[]): void {
    fullHits = toHits({ areas: [...areas], contextAreas: [...contextAreas] });
    missing = false;
}

export const placeTableInstalled = (): boolean => fullHits !== null;

/** 控えだけでは答えられない言葉を引いたか（表を後から読む合図） */
export const placeTableMissing = (): boolean => missing;

/**
 * `run` のあいだに引いた言葉（控えを作る側だけが使う・`placeIndex.ts`）。
 * **引くのは渡された表。** 前の控えのまま流すと、答えが違って余分な言葉まで引き、同じ写真でも
 * 前の控えしだいで違う控えができる（2026-12-30 の見直し）
 */
export function recordPlaceLookups(areas: readonly string[], contextAreas: readonly string[], run: () => void): string[] {
    const before = fullHits;
    fullHits = toHits({ areas: [...areas], contextAreas: [...contextAreas] });
    recording = new Set();
    try {
        run();
        return [...recording];
    } finally {
        recording = null;
        fullHits = before;
    }
}

/** 試験だけが使う（頁の読み込み直しの代わり） */
export function resetPlaceTableForTest(): void {
    fullHits = null;
    missing = false;
}

/**
 * 日本の市区町村の語尾。「山中湖」「高屋神社」は当たらない。
 * **「市」以外（区・町・村・郡）は、ほかの地域と並んでいるときだけ**地域とみなす
 * （`placeParts` の `inContext`）——「祇園町」「明治村」「城下町」のような1語の地名・施設名を
 * 地域と誤らない。「香川県 観音寺市」「東京都 渋谷区」のように並べば地域
 */
const CITY = /^[^\s]{1,8}市$/;
const MUNICIPALITY = /^[^\s]{1,8}(区|町|村|郡)$/;

export type PlaceKind = "country" | "prefecture" | "municipality" | "place";

export type PlaceParts = {
    /** 見出しにする部分（いちばん具体的なところ） */
    title: string;
    /** どこの（地域）。無ければ空 */
    context: string;
    /** 見出しの種類。`place` 以外は地域 */
    kind: PlaceKind;
};

export function areaKind(token: string, inContext = false): PlaceKind {
    const t = token.trim();
    if (COUNTRY_SET.has(t)) return "country";
    if (PREF_SET.has(t)) return "prefecture";
    if (CITY.test(t)) return "municipality";
    if (inContext && MUNICIPALITY.test(t)) return "municipality";
    const hit = overseas(t);
    if (hit === "area" || (inContext && hit === "context")) return "municipality";
    return "place";
}

/** 地域の広さ（小さいほど広い）。並べ替えで「どこの」を広い順に書く */
const BREADTH: Record<PlaceKind, number> = { country: 0, prefecture: 1, municipality: 2, place: 3 };

/**
 * 撮影地の文字列を分ける。
 *
 *     "香川県 観音寺市 高屋神社"   → 高屋神社 / 香川県 観音寺市 / place
 *     "フランス ヴェルサイユ"       → ヴェルサイユ / フランス / municipality
 *     "パリ, フランス"              → パリ / フランス / municipality
 *     "オペラ・ガルニエ（パリ）"    → オペラ・ガルニエ / パリ / place
 *     "フランス"                    → フランス / "" / country
 *     "山中湖"                      → 山中湖 / "" / place
 */
export function placeParts(label: string): PlaceParts {
    const raw = (label ?? "").trim();
    if (!raw) return { title: "", context: "", kind: "place" };
    // 「X（Y）」「X (Y)」: 括弧の中を「どこの」に
    const paren = raw.match(/^(.+?)\s*[（(]([^（）()]+)[）)]$/);
    if (paren) {
        const inner = placeParts(paren[1]);
        const ctx = [inner.context, paren[2].trim()].filter(Boolean).join(" ");
        return { title: inner.title, context: ctx, kind: inner.kind };
    }
    const tokens = raw.split(/[\s　,、，]+/).filter(Boolean);
    if (tokens.length === 1) return { title: tokens[0], context: "", kind: areaKind(tokens[0]) };
    // 区・町・村・郡は、県か市が並んでいるときだけ地域（1語の「祇園町」は場所）
    const hasAnchor = tokens.some((t) => { const k = areaKind(t); return k === "prefecture" || k === "country" || CITY.test(t); });
    const kinds = tokens.map((t) => areaKind(t, hasAnchor));
    const places = tokens.filter((_, i) => kinds[i] === "place");
    if (places.length > 0) {
        // 地域でない部分が見出し。地域の部分は広い順に「どこの」へ
        const areas = tokens.map((t, i) => ({ t, k: kinds[i], i })).filter((x) => x.k !== "place")
            .sort((a, b) => BREADTH[a.k] - BREADTH[b.k] || a.i - b.i).map((x) => x.t);
        return { title: places.join(" "), context: areas.join(" "), kind: "place" };
    }
    // 全部が地域: いちばん狭いものが見出し（同じ広さなら後ろ＝日本語の書き順で具体的な方）
    let best = 0;
    for (let i = 1; i < tokens.length; i++) {
        if (BREADTH[kinds[i]] >= BREADTH[kinds[best]]) best = i;
    }
    const rest = tokens.map((t, i) => ({ t, k: kinds[i], i })).filter((x) => x.i !== best)
        .sort((a, b) => BREADTH[a.k] - BREADTH[b.k] || a.i - b.i).map((x) => x.t);
    return { title: tokens[best], context: rest.join(" "), kind: kinds[best] };
}

/** 見出しが地域（国・都道府県・市区町村）か */
export function isAreaPlace(label: string): boolean {
    return placeParts(label).kind !== "place";
}

/**
 * カードの2行目の頭（枚数の前）。地域なら「地域」か「フランスの地域」、場所で地域が分かれば「香川県 観音寺市」。
 * 分からなければ空（枚数だけ）。2026-12-02: 枚数との区切りは「・」ではなく余白（描く側が隙間を置く）
 */
export function placeLine(label: string, isJa = true): string {
    const p = placeParts(label);
    // 地域でも「どこの」は残す（「パリ」と「パリ, フランス」が同じ見た目の2枚にならない）
    if (p.kind !== "place") return p.context ? (isJa ? `${p.context}の地域` : `Area in ${p.context}`) : (isJa ? "地域" : "Area");
    return p.context;
}

/** 郵便番号、番地、道路の名前（住所から来た名前に混ざる。見せる字からだけ落とす） */
const ADDRESS_NOISE = /^(〒?\d{3}[-−ー]?\d{4}|\d{4,6}|\d+(?:[-−ー]\d+)+|\d+番地?(?:\d+号?)?|\d+丁目.*|(?:国道|都道|道道|府道|県道|市道)\d+号?線?)$/;

/**
 * **一覧の札、行、チップに出す名前**（題と、その下の小さい地域）。保存された文字列は変えない。
 * 郵便番号、番地、道路名を落とし、住所が「, 」で長く続く名前（外国の地名の検索から来た物）は
 * 先頭を題に、都道府県と市区町村だけを地域にする（都道府県が分からなければ国名）
 *
 *     "兼六園 920-0936"                         → 兼六園 / ""
 *     "ヴェルサイユ, Versailles, 78000, フランス" → ヴェルサイユ / フランス
 *     "兼六園, 金沢市, 石川県, 920-0936, 日本"    → 兼六園 / 石川県 金沢市
 */
export function placeListParts(label: string): PlaceParts {
    const raw = (label ?? "").trim();
    const segments = raw.split(/\s*[,、，]\s*/).filter((s) => s && !ADDRESS_NOISE.test(s));
    // 狭い方から書いた住所だけ（「東京都, 渋谷区, 代々木」は場所の名前が後ろにある）
    if (segments.length > 2 && !["country", "prefecture"].includes(areaKind(segments[0]))) {
        const head = placeListParts(segments[0]);
        const around = segments.slice(1);
        const last = (kind: PlaceKind) => around.filter((s) => areaKind(s, true) === kind && !s.endsWith("郡")).pop();
        const pref = last("prefecture");
        const area = pref ? [pref, last("municipality")] : [last("country")];
        return { ...head, context: [...area, head.context].filter(Boolean).join(" ") };
    }
    const clean = raw.split(/([\s　,、，]+)/).reduce<string[]>((out, t, i, all) => {
        if (i % 2 === 1) return out;
        if (!t || ADDRESS_NOISE.test(t)) return out;
        out.push(out.length ? (all[i - 1] ?? " ") : "", t);
        return out;
    }, []).join("");
    return placeParts(clean || raw);
}

/**
 * **頁の題で、先頭の地域を小さい行に分ける**（「山口県 長門市」＋「元乃隅神社」）。字と順は変えない。
 * 先頭から続く地域だけ（最後の1つは必ず題に残す）。「パリ, フランス」のように場所が先に来る名前は分けない
 */
export function leadingAreas(label: string): { areas: string[]; rest: string } {
    const raw = (label ?? "").trim();
    if (/[,、，（）()]/.test(raw)) return { areas: [], rest: raw };
    const tokens = raw.split(/[\s　]+/).filter(Boolean);
    const areas: string[] = [];
    while (areas.length < tokens.length - 1 && areaKind(tokens[areas.length], true) !== "place") areas.push(tokens[areas.length]);
    return { areas, rest: tokens.slice(areas.length).join(" ") };
}
