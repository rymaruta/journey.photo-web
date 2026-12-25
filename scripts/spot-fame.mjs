#!/usr/bin/env node
// scripts/spot-fame.mjs
//
// 観光スポットが「どれくらい知られた所か」を 1〜9 の段にして `content/spot-fame.json` に書く（2026-12-23）。
// アプリの「AI に聞く」の並び（`AskSearch.richness`）のための印で、**サイトの画面には出さない**。
// 索引（`/app/data/spot-feed/index.json`）の行の `fame` に載る（`lib/data/spotFeedShards.ts`）。
//
// 材料は `scripts/spot-batch/state/spot-wikipedias.json`（spotId → [Wikidata の番号, Wikipedia の言語版の数]）。
// 数をそのまま並びに使えない理由と、直し方:
//   1. 自治体（町・村・都市）は小さくても数が多い（フランスの小さな町が 60〜97）→ 0.4 倍・段は5まで
//   2. 島 0.6 倍、山・湖・海岸・町並みなどの地名の類 0.75 倍（地理の記事は機械で作られた言語版が多い）
//   3. 国で水準が違う（日本の上位1割は 12、イタリアは 60 前後）→ 国ごとの上位1割の線で 0.9〜2 倍にそろえる
//   4. 番号の相手が違う行（「魚津 蜃気楼」は蜃気楼という現象の記事）→ `spot-fame-notes.json` の表で外す・直す
// 最後に対数に近い目盛り（`STEPS`・隣との比が約 1.6）で段にする。1段目に届かない行は書かない。
//
// あわせて、自治体そのものの行の一覧 `content/spot-towns.json` も書く（`townIds`・写真の自動の結びが読む）。
//
// 使い方（ネットには出ない）:
//   node scripts/spot-fame.mjs                        作り直す
//   node scripts/spot-fame.mjs --add <数の表.json>    数を足してから作り直す（{ spotId: { qid, wikipedias } }）
//   node scripts/spot-fame.mjs --top 50               作り直して、上から50件を出す

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
export const LEDGER_PATH = path.join(ROOT, "content", "spots.json");
export const FAME_PATH = path.join(ROOT, "content", "spot-fame.json");
export const COUNTS_PATH = path.join(ROOT, "scripts", "spot-batch", "state", "spot-wikipedias.json");
export const NOTES_PATH = path.join(ROOT, "scripts", "spot-batch", "state", "spot-fame-notes.json");

/** 直した数がこの値以上なら1段目・2段目…9段目 */
export const STEPS = [3, 5, 8, 13, 21, 34, 55, 80, 120];
/**
 * 自治体の段の上限（首都や大都市は数がいくら多くても、国の代表の名所と同じ段には置かない）。
 * 6 では数 85 前後の町が代表の名所と並び、フィンランドの段6が自治体11か所で埋まった（2026-12-23 の読み直し）
 */
export const TOWN_MAX = 5;

/** 自治体そのものの行（`townIds`）。写真の自動の結び（`lib/utils/spotAutoLink.ts` の決まり 4b）が読む */
export const TOWNS_PATH = path.join(ROOT, "content", "spot-towns.json");

const TOWN = 0.4;
const ISLAND = 0.6;
const PLACE = 0.75;
/** 大きな物の一部の行（駅の階段・神社の参道）。数は全体のもの */
const PART = 0.5;

/** 種類が地名・地形の行 */
const PLACE_CATEGORIES = new Set([
    "町並み", "街並み", "集落", "農村", "温泉街", "山岳", "火山", "高原", "湖沼", "湖", "池", "海岸", "岬", "湾", "海峡", "森林", "草原", "渓谷",
]);
const ISLAND_CATEGORIES = new Set(["島", "諸島"]);
/** 遺跡や寺が主役で、今は町や村でもある所（ルンビニ・ハンピ）を自治体に数えない */
const HERITAGE_CATEGORIES = new Set(["遺跡", "寺院", "史跡", "教会", "宮殿", "城", "城跡"]);
const HERITAGE_WORDS = /古代|かつて|遺跡|聖地|世界遺産|仏教|生まれ|寺院/;

/** 概要の1文目が「〜の町です」「〜の州都で、」の形か */
const TOWN_SENTENCE =
    /(都市|町|村|の街|古都|首都|州都|県都|県庁所在地|自治体|コミューン|集落|保養地|リゾート地|温泉地)(です|で、|で。|であり|とされ|、)/;
/**
 * 名前がこの字で終わる行は町ではない（「松本市と安曇野市で、」のような所在地の書き方を拾わない）。
 * 「〜温泉」は「〜町にある温泉地」のような文の書き方で段が割れるので、名前で外す
 */
const NOT_TOWN_NAME =
    /(湖|沼|池|山|岳|岬|島|島々|公苑|公園|宮殿|城|城塞|城跡|寺|修道院|教会|大聖堂|シナゴーグ|モスク|神社|大社|峠|橋|塔|博物館|美術館|広場|通り|大通り|ビーチ|遺跡|遺跡群|駅|館|地区|地下都市|運河|滝|温泉|棚田|丘|灯台|大仏|ニューハウン|スコゥガル)$/;

/** 町・村・都市そのものの行か */
export function isTown(spot) {
    const name = spot.name.replace(/（.*?）|\(.*?\)/g, "").trim();
    if (NOT_TOWN_NAME.test(name)) return false;
    const first = `${(spot.summary ?? "").replace(/（.*?）|\(.*?\)/g, "").split("。")[0]}。`.replace(/です。$/, "です");
    if (!TOWN_SENTENCE.test(first)) return /[市町村]$/.test(name) && spot.category === "町並み";
    return !(HERITAGE_CATEGORIES.has(spot.category) && HERITAGE_WORDS.test(first));
}

function factor(spot, note) {
    if (note?.kind === "part") return PART;
    if (note?.kind === "town" || (note?.kind !== "place" && isTown(spot))) return TOWN;
    if (ISLAND_CATEGORIES.has(spot.category)) return ISLAND;
    return PLACE_CATEGORIES.has(spot.category) ? PLACE : 1;
}

const countryOf = (spot) => spot.region?.country?.trim() || "日本";

/** 国ごとの倍率。20行に満たない国は、線が1〜2行で決まってしまうのでそろえない */
export function countryScale(rows) {
    const by = new Map();
    for (const r of rows) by.set(r.country, [...(by.get(r.country) ?? []), r.value]);
    const line = (list) => list.sort((a, b) => a - b)[Math.floor(list.length * 0.9)];
    const base = 50;
    return new Map([...by].map(([c, list]) => [
        c, list.length < 20 ? 1 : Math.min(2, Math.max(0.9, Math.sqrt(base / Math.max(1, line(list))))),
    ]));
}

/**
 * 純関数。台帳・数の表・直しの表から { spotId: 段 }（0 の行は無い）
 * @returns {Record<string, number>}
 */
export function buildFame(spots, counts, notes) {
    const rows = [];
    for (const spot of spots) {
        const note = notes[spot.spotId];
        if (spot.status !== "published" || note?.kind === "drop") continue;
        const n = note?.wikipedias ?? counts[spot.spotId]?.[1];
        if (note?.kind === "fixed") { rows.push({ id: spot.spotId, fixed: note.fame }); continue; }
        if (!n) continue;
        const f = factor(spot, note);
        rows.push({ id: spot.spotId, country: countryOf(spot), value: n * f, town: f === TOWN });
    }
    const scale = countryScale(rows.filter((r) => r.fixed === undefined));
    /** @type {Record<string, number>} */
    const out = {};
    for (const r of rows.sort((a, b) => (a.id < b.id ? -1 : 1))) {
        const value = r.value * (scale.get(r.country) ?? 1);
        const step = r.fixed ?? STEPS.filter((s) => value >= s).length;
        const fame = r.town ? Math.min(step, TOWN_MAX) : step;
        if (fame > 0) out[r.id] = fame;
    }
    return out;
}

/** 地域の名前を比べる形（括弧の中・空白・中黒と、末尾の市町村を落とす） */
const placeKey = (v) => (v ?? "").normalize("NFKC").replace(/\(.*?\)/g, "").replace(/[\s・]/g, "").replace(/(?<=..)[市町村]$/, "");

/**
 * 純関数。自治体そのものの公開行の spotId（並びは id の順）。写真の自動の結びで名所に譲る行なので、
 * 段の計算（`isTown` だけ）より狭く取る: 直しの表に `kind: town` がある行か、`isTown` で、**行の名前が
 * 同じ国の台帳の行の地域（県・市区町村）の欄にある**行だけ（「上島古墳」「先斗町」を自治体に数えない）
 * @returns {string[]}
 */
export function townIds(spots, notes) {
    const regions = new Set(spots.flatMap((s) => [s.region?.prefecture, s.region?.city]
        .filter(Boolean).map((r) => `${countryOf(s)}/${placeKey(r)}`)));
    return spots.filter((s) => {
        if (s.status !== "published") return false;
        const kind = notes[s.spotId]?.kind;
        if (kind === "town" || kind === "place") return kind === "town";
        return isTown(s) && regions.has(`${countryOf(s)}/${placeKey(s.name)}`);
    }).map((s) => s.spotId).sort();
}

/** 数も直しの表の行も無い公開行（アプリは段の無い行を 0 と読むので、有名どころが混ざっていないか見る） */
export function missingRows(spots, counts, notes) {
    return spots.filter((s) => s.status === "published" && !counts[s.spotId] && !notes[s.spotId]);
}

const read = (p) => JSON.parse(fs.readFileSync(p, "utf8"));

function main(argv) {
    const spots = read(LEDGER_PATH);
    const counts = fs.existsSync(COUNTS_PATH) ? read(COUNTS_PATH) : {};
    const add = argv.indexOf("--add");
    if (add >= 0) {
        for (const [id, v] of Object.entries(read(argv[add + 1]))) counts[id] = [v.qid, v.wikipedias];
        // 1行に1か所（差分を読めるように）
        const lines = Object.keys(counts).sort().map((id) => ` ${JSON.stringify(id)}: ${JSON.stringify(counts[id])}`);
        fs.writeFileSync(COUNTS_PATH, `{\n${lines.join(",\n")}\n}\n`);
    }
    const notes = read(NOTES_PATH).spots;
    const fame = buildFame(spots, counts, notes);
    fs.writeFileSync(FAME_PATH, `${JSON.stringify(fame, null, 2)}\n`);
    fs.writeFileSync(TOWNS_PATH, `${JSON.stringify(townIds(spots, notes), null, 1)}\n`);
    const tally = Array(10).fill(0);
    for (const v of Object.values(fame)) tally[v]++;
    console.log(`書いた ${Object.keys(fame).length} 行 / 段ごと ${tally.slice(1).map((n, i) => `${i + 1}:${n}`).join(" ")}`);
    const missing = missingRows(spots, counts, notes);
    console.log(`数の無い公開行 ${missing.length}（直しの表にある行は除く）`);
    // 国内は文化庁の指定の行などが大半。海外は有名どころが混ざるので名前を出す（直しの表に手で段を付ける）
    const abroad = missing.filter((s) => countryOf(s) !== "日本");
    if (abroad.length) console.log(`  うち海外: ${abroad.map((s) => `${s.name}（${countryOf(s)}・${s.spotId}）`).join("、")}`);
    const top = argv.indexOf("--top");
    if (top >= 0) {
        const byId = new Map(spots.map((s) => [s.spotId, s]));
        for (const [id, v] of Object.entries(fame).sort((a, b) => b[1] - a[1]).slice(0, Number(argv[top + 1]))) {
            console.log(v, byId.get(id).name, counts[id]?.[1] ?? "-");
        }
    }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main(process.argv.slice(2));
