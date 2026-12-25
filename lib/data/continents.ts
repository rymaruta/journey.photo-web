// lib/data/continents.ts
//
// 海外の国を大陸に分ける表（ホームの国の並び `homeSpotEntry.ts` と、海外の頁 `overseasView` が使う）

/** 大陸の分け。並びはこの順（国は渡した順のまま）。表に無い国は最後の「その他の国と地域」に落とす */
export const CONTINENTS: ReadonlyArray<{ key: string; name: string; nameEn: string; codes: readonly string[] }> = [
    { key: "europe", name: "ヨーロッパ", nameEn: "Europe", codes: [
        "fr", "es", "fi", "it", "de", "cz", "ch", "gr", "gb", "nl", "pt", "hr", "va", "at",
        "is", "no", "dk", "se", "ie", "hu", "pl", "be", "si", "ge",
        // 2026-12-22: 海外の第13束で足した国（アルメニアはジョージアと同じ組に置く）
        "ro", "bg", "lt", "ee", "ba", "mt", "rs", "lv", "am", "me", "sk", "lu", "mc",
    ] },
    { key: "asia", name: "アジア", nameEn: "Asia", codes: [
        "tw", "kr", "th", "vn", "sg", "hk", "mo", "cn", "id", "my", "in", "lk", "kh", "ph", "la", "mm", "mn", "uz", "np",
        "bn", "bt",
    ] },
    { key: "americas", name: "北米と中南米", nameEn: "The Americas", codes: ["us", "ca", "mx", "pe", "ar", "br", "cl", "bo", "cu", "cr"] },
    { key: "oceania", name: "オセアニア", nameEn: "Oceania", codes: ["au", "nz", "pw", "fj"] },
    { key: "mea", name: "中東とアフリカ", nameEn: "Middle East & Africa", codes: ["tr", "jo", "ae", "ma", "eg", "ir", "zw", "za", "ke", "tz", "tn", "na", "mu"] },
];

/** 表に無い国が出たときの置き場（リンクを落とさない。`homeSpotEntry.test.ts` が空であることを見張る） */
export const OTHER_CONTINENT_NAME = "その他の国と地域";

/** 国を大陸ごとに分ける（国のある大陸だけ・大陸の中は渡した順）。表に無い国は最後の1つにまとめ、リンクを落とさない */
export function groupByContinent<T extends { code: string }>(countries: readonly T[]): Array<{ key: string; name: string; nameEn: string; countries: T[] }> {
    const placed = new Set(CONTINENTS.flatMap((k) => k.codes));
    return [
        ...CONTINENTS.map((k) => ({ key: k.key, name: k.name, nameEn: k.nameEn, countries: countries.filter((c) => k.codes.includes(c.code)) })),
        { key: "other", name: OTHER_CONTINENT_NAME, nameEn: "Other", countries: countries.filter((c) => !placed.has(c.code)) },
    ].filter((g) => g.countries.length > 0);
}
