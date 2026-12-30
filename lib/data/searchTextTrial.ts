// lib/data/searchTextTrial.ts
//
// **検索結果の題と説明文の実験**（2026-12-28・owner「いいよ、この案で進めて」）。
//
// Search Console（過去3か月）で、検索に出ているのに押されていない21頁だけ、検索結果に出る文を替える。
//   - テーマの頁 11: 題を「スペインの町並み43選｜フリヒリアーナ、カダケスなどの写真と撮り方」の形に（こつの少ない頁は「…などの写真」）
//   - スポットの頁 10: 説明だけ。題は 2026-12-21 に替えたばかりで、また替えると効き目を分けて見られない
// 画面の見出し・URL・構造化データは変えない。ほかの頁は今までの決まりのまま（比べる相手）。
// `descriptionTrial.ts`（札 #987）の5頁は別の実験の途中なので、ここに入れない（試験が見張る）。
// 書くのは台帳（`content/spots.json`）にあることだけ。日付で古くなることは書かない。
//
// **やめるとき**: このファイルと試験を消し、`themeView`・`themeDescription`・`spotPageDescription` の分岐を消す

/** 「・」を含む名前。文の区切りと見分けるため、名前だけを分けて書く（`wordingRules.test.tsx` の表に載せた名前） */
const ROBINSON_CRUSOE = "ロビンソン・クルーソー";

export type ThemeTextTrial = {
    /** 題で使う種類の言葉（検索で打たれる形。「湖沼」ではなく「湖と湖畔」——ほとりの町や公園も載っているので「湖」とは言い切らない） */
    word: string;
    /** 題に出す名所の名前（その頁に載っている物だけ） */
    names: readonly string[];
    /** 説明の頭で使う言葉（題と違う書き方で探す人のため）。無ければ説明は替えない */
    descriptionWord?: string;
};

/** テーマの頁の道 → 題（と説明の頭） */
export const THEME_TEXT_TRIAL: Readonly<Record<string, ThemeTextTrial>> = {
    "/spots/theme/old-townscapes/es": { word: "町並み", names: ["フリヒリアーナ", "カダケス"], descriptionWord: "街並み" },
    "/spots/theme/old-townscapes/de": { word: "町並み", names: ["バンベルク", "ゴスラー"], descriptionWord: "街並み" },
    "/spots/theme/old-townscapes/nl": { word: "町並み", names: ["ザーンセ・スカンス"] },
    "/spots/theme/churches/it": { word: "教会", names: ["シエナ大聖堂"] },
    "/spots/theme/churches/es": { word: "教会", names: ["サグラダ・ファミリア"] },
    "/spots/theme/churches/at": { word: "教会", names: ["シュテファン大聖堂"] },
    "/spots/theme/volcanoes/us": { word: "火山", names: ["ダイヤモンドヘッド"] },
    "/spots/theme/islands/de": { word: "島", names: ["マイナウ島", "ジルト島"] },
    "/spots/theme/lakes-ponds/ca": { word: "湖と湖畔", names: ["モレーン湖", "ボウ湖"] },
    "/spots/theme/lakes-ponds/nz": { word: "湖と湖畔", names: ["テカポ湖"] },
    "/spots/theme/palaces/de": { word: "宮殿", names: ["サンスーシ宮殿"] },
};

/** スポットの頁の道 → 説明の全文。`{n}` は載っている写真の枚数 */
export const SPOT_DESCRIPTION_TRIAL: Readonly<Record<string, string>> = {
    "/spots/hormuz-island": "ホルムズ島は、イランのホルモズガーン州、ペルシア湾のホルムズ海峡にある島。面積は約42平方キロメートル、いちばん高い所は海抜約186メートルです。写真{n}枚と、14世紀からの歴史、撮り方を載せています。",
    "/spots/osorno-volcano": "チリ中南部にある標高2,660mの火山。富士山に似た円錐形で日本人には「チリ富士」とも呼ばれます。ジャンキウェ湖の岸から湖面と山を一緒に入れ、夕方は赤く染まる山頂を狙います。写真{n}枚。",
    "/spots/hollywood-walk-of-fame": "ハリウッド大通りとヴァイン通り沿いの歩道に、芸能界で活躍した人の名を刻んだピンクの星形プレートが並びます。写真{n}枚と、低い位置から星を奥へ並べる撮り方を紹介。",
    "/spots/parinacota-volcano": "チリとボリビアの国境にそびえる、標高約6,380メートルの円錐形の雪山。チュンガラ湖の岸から湖面越しに、または隣のポメラペ山と二つ並べて撮ります。写真{n}枚。",
    "/spots/juan-fernandez-islands": `チリの沖合い約670キロメートルに浮かぶ3つの島。小説『${ROBINSON_CRUSOE}』のモデルと考えられている人物が、4年間一人で生き延びた場所です。海から切り立つ岩山と、湾や高台からの撮り方。写真{n}枚。`,
    "/spots/tokyo-international-forum": "丸の内にある、船を題材にしたガラスの吹き抜けホール。内部では船の骨組みに似た構造が見え、建物の曲線は山手線の線路の曲線と平行です。曲線に沿って奥行きを出す撮り方と写真{n}枚。",
    "/spots/mount-tambora": "1815年に、記録に残るなかで人類史上最大の噴火を起こしたインドネシアの火山。標高は2,851メートル、山頂には直径約6キロメートルのカルデラがあります。写真{n}枚と、カルデラの縁や山麓からの撮り方。",
    "/spots/yokohama-akarenga": "1911年と1913年に完成した2棟の赤レンガ倉庫。煉瓦の壁は望遠で寄り、建物だけなら人の少ない時間に撮ります。赤レンガパークからは横浜三塔をすべて見渡せます。写真{n}枚と日の入りの時刻。",
    "/spots/aydar-lake": "ウズベキスタンで2番目に大きい湖。1969年の洪水で、低地に水が流れ込んでできました。ペリカンなどの鳥が生息し、ゲル体験やラクダのりも楽しめます。湖面は広角、鳥は望遠で撮ります。写真{n}枚。",
    "/spots/choshi-dentetsu": "銚子駅から外川駅まで6.4km、約20分の路線の撮影地。ポルトガルの城を模した犬吠駅から、犬吠埼灯台までは歩いて7分ほどです。走る電車を止めて写すシャッター速度や、駅舎の露出の決め方も紹介。",
};

/** 実験の頁なら題。`n` は載っている件数、`tips` は撮り方のこつがある件数（半分に届かない頁は「撮り方」と言わない）。ほかの頁は undefined */
export function themeTrialTitle(path: string, place: string, n: number, tips: number): string | undefined {
    const t = Object.hasOwn(THEME_TEXT_TRIAL, path) ? THEME_TEXT_TRIAL[path] : undefined;
    return t && `${place}の${t.word}${n}選｜${t.names.join("、")}などの写真${tips * 2 >= n ? "と撮り方" : ""}`;
}

/** 実験の頁なら説明の頭で使う言葉 */
export function themeTrialDescriptionWord(path: string): string | undefined {
    return Object.hasOwn(THEME_TEXT_TRIAL, path) ? THEME_TEXT_TRIAL[path].descriptionWord : undefined;
}

/** 実験の頁なら説明の全文。写真が無くなった頁は、写真があると言わないよう今までの形に戻す */
export function spotTrialDescription(path: string, photos: number): string | undefined {
    if (photos < 1 || !Object.hasOwn(SPOT_DESCRIPTION_TRIAL, path)) return undefined;
    return SPOT_DESCRIPTION_TRIAL[path].replace("{n}", String(photos));
}
