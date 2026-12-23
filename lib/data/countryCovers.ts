// lib/data/countryCovers.ts（サーバー専用）
//
// **国の代表の観光スポット**（海外の頁と `/spots` の国の札の写真・2026-12-23）。選び方はここ1か所。
//
// 表の slug は、写真を見て「その国と分かる物」を選んだ（2026-12-23・85 の国と地域）。アプリの `CountryTable.swift` と同じ値で、
// 食い違いはアプリ側の検査（`Tools/check-api-parity.py`）が知らせる。
// 表に無い国・代表の写真が無くなった国は、下の決まりで選ぶ（札が空にならない）

import type { Spot } from "./spots";
import { topicCardCover, type TopicCard } from "./spotTopics";

/** 国の2文字 → 代表の観光スポットの slug（並びはアプリの地域の表と同じ） */
export const COUNTRY_COVERS: Readonly<Record<string, string>> = {
    fr: "eiffel-tower",
    it: "colosseum",
    es: "sagrada-familia",
    gb: "tower-bridge",
    de: "neuschwanstein-castle",
    gr: "parthenon",
    ch: "matterhorn",
    at: "hallstatt",
    pt: "pena-palace",
    nl: "kinderdijk",
    be: "grand-place-brussels",
    cz: "charles-bridge",
    hu: "hungarian-parliament-building",
    hr: "dubrovnik",
    pl: "malbork-castle",
    ie: "cliffs-of-moher",
    si: "lake-bled",
    va: "st-peters-basilica",
    no: "lofoten",
    se: "stockholm-city-hall",
    dk: "nyhavn",
    fi: "helsinki-cathedral",
    is: "skogafoss",
    mt: "grand-harbour-malta",
    mc: "princes-palace-of-monaco",
    lu: "grand-ducal-palace-luxembourg",
    ee: "tallinn-old-town",
    lv: "vecriga-old-riga",
    lt: "trakai-island-castle",
    sk: "spis-castle",
    ro: "bran-castle",
    bg: "rila-monastery",
    me: "bay-of-kotor",
    ba: "stari-most-mostar",
    rs: "studenica-monastery",
    us: "statue-of-liberty",
    ca: "moraine-lake",
    mx: "chichen-itza",
    au: "sydney-opera-house",
    nz: "milford-sound",
    fj: "ovalau-island",
    pw: "jellyfish-lake-palau",
    br: "sugarloaf-mountain",
    pe: "machu-picchu",
    ar: "perito-moreno-glacier",
    cl: "torres-del-paine-national-park",
    bo: "laguna-colorada",
    cu: "castillo-de-san-pedro-de-la-roca",
    cr: "arenal-volcano",
    tr: "hagia-sophia",
    eg: "great-pyramid-of-giza",
    ma: "chefchaouen",
    jo: "petra",
    ae: "burj-al-arab",
    ge: "gergeti-trinity-church",
    uz: "registan",
    ir: "naqsh-e-rustam",
    za: "cape-of-good-hope",
    ke: "amboseli-national-park",
    tz: "mount-kilimanjaro",
    zw: "victoria-falls",
    tn: "byrsa-hill-carthage",
    am: "noravank-monastery",
    mu: "aapravasi-ghat",
    na: "namib-naukluft-national-park",
    tw: "taipei-101",
    kr: "gyeongbokgung",
    th: "wat-phra-kaew",
    vn: "ha-long-bay",
    sg: "marina-bay-sands",
    hk: "international-commerce-centre",
    mo: "ruins-of-st-pauls-macau",
    cn: "forbidden-city",
    in: "taj-mahal",
    id: "borobudur",
    my: "petronas-twin-towers",
    ph: "vigan",
    kh: "angkor-wat",
    la: "pha-that-luang",
    mm: "shwedagon-pagoda",
    np: "phewa-lake",
    lk: "sigiriya",
    mn: "erdene-zuu-monastery",
    bt: "paro-taktsang",
    bn: "omar-ali-saifuddien-mosque",
};

/** 表の代表が使えないときに先に選ぶ種類（ひと目でその国と分かりやすい順・アプリの `CountryCover.categories` と同じ） */
const CATEGORIES = ["宮殿", "城", "遺跡", "教会", "寺院", "町並み", "史跡", "建築", "橋", "山岳", "滝", "湖沼", "海岸", "島"];

export type CountryCover = { spot: Spot; cover: NonNullable<TopicCard["cover"]> };

/** `spots` は1つの国の公開中の行。写真のある行が無ければ `null`（札は国旗だけにする） */
export function countryCover(code: string, spots: readonly Spot[]): CountryCover | null {
    const of = (s: Spot | undefined): CountryCover | null => {
        const cover = s ? topicCardCover(s) : null;
        return s && cover ? { spot: s, cover } : null;
    };
    const named = of(spots.find((s) => s.slug === COUNTRY_COVERS[code]));
    if (named) return named;
    const rank = (s: Spot) => { const i = CATEGORIES.indexOf(s.category ?? ""); return i < 0 ? CATEGORIES.length : i; };
    const rows = [...spots].sort((a, b) => rank(a) - rank(b) || (a.slug < b.slug ? -1 : 1));
    for (const s of rows) { const hit = of(s); if (hit) return hit; }
    return null;
}
