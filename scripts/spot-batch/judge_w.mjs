// 海外の束の機械の照合（docs/spot-batch-runbook.md の第15章）。国内の judge.mjs の海外版。
//   SPOT_BATCH_DIR=… node scripts/spot-batch/judge_w.mjs out/A.json out/B.json …   → judged.json と問題の一覧
// 組のファイルを全部渡す（組の間の重なりも見るため）。
// 国内との違い:
//   - 県の照合の代わりに、国名（と呼び名）・州や県の名前・都市の名前が記事に出てくるかを見る
//   - 国は表（state/world-countries.json）にあり、台帳のテストの KNOWN_COUNTRIES にもあること
//   - 国の時刻帯の表（lib/utils/sunTimes.ts の COUNTRY_TIME_ZONES）に無い国は timeZone（IANA 名）が要る。経度との食い違いも見る
//   - 金額（ドル・ユーロ・ウォンなど）・政情や治安や渡航情報の語は、記事に無ければ問題にする
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { numericClaims, articleHasNumber, placeNames, sameSubject, subjectKey } from "../check-spot-wikipedia.mjs";
const HERE = path.dirname(fileURLToPath(import.meta.url));
const PG = path.join(HERE, "..", "..");
const DIR = process.env.SPOT_BATCH_DIR;
if (!DIR) throw new Error("SPOT_BATCH_DIR に作業用フォルダを渡す");
const at = (f) => path.join(DIR, f);
const arts = JSON.parse(fs.readFileSync(at("articles.json"), "utf8"));
const ledger = JSON.parse(fs.readFileSync(at("ledger_base.json"), "utf8"));
const L = JSON.parse(fs.readFileSync(at("ledger_index.json"), "utf8"));
const ledgerQ = new Set(L.qids), ledgerSlugs = new Set(L.slugs);
const ledgerNames = new Set(); for (const s of ledger) { ledgerNames.add(subjectKey(s.name)); for (const a of s.aliases ?? []) ledgerNames.add(subjectKey(a)); }
const raw = JSON.parse(fs.readFileSync(at("cands_raw.json"), "utf8"));
const countriesOf = new Map(); for (const [c, items] of Object.entries(raw)) for (const it of items) { if (!countriesOf.has(it.qid)) countriesOf.set(it.qid, new Set()); countriesOf.get(it.qid).add(c); }
const TABLE = Object.fromEntries(JSON.parse(fs.readFileSync(path.join(HERE, "state", "world-countries.json"), "utf8")).map((c) => [c.name, c]));
const testSrc = fs.readFileSync(path.join(PG, "lib", "data", "__tests__", "spotsLedger.test.ts"), "utf8");
const KNOWN = new Set([...testSrc.slice(testSrc.indexOf("const KNOWN_COUNTRIES"), testSrc.indexOf("]);", testSrc.indexOf("const KNOWN_COUNTRIES"))).matchAll(/"([^"]+)"/g)].map((m) => m[1]));
const tzSrc = fs.readFileSync(path.join(PG, "lib", "utils", "sunTimes.ts"), "utf8");
const tzBlock = tzSrc.slice(tzSrc.indexOf("COUNTRY_TIME_ZONES"), tzSrc.indexOf("};", tzSrc.indexOf("COUNTRY_TIME_ZONES")));
const COUNTRY_TZ = new Set([...tzBlock.matchAll(/^\s*"?([^":\s]+)"?:\s*"[A-Za-z_\/]+"/gm)].map((m) => m[1]));
const files = process.argv.slice(2).map((f) => path.resolve(DIR, f));
const rows = files.flatMap((f) => JSON.parse(fs.readFileSync(f, "utf8")).rows.map((r) => ({ ...r, _file: f })));
const SEASONS = new Set(["spring", "summer", "autumn", "winter"]), TIMES = new Set(["dawn", "morning", "day", "goldenHour", "dusk", "night"]);
const LATEST_TRIGGER = /閉鎖|閉館|休館|休止|運休|規制|立入禁止|立ち入り禁止|通行止め|工事|再整備|更新事業|予約|拝観|開洞|開門|閉門|開館|開園|料金|有料|定休|廃止|休園|不定期|年現在|時点|現在/;
const DESIG = ["世界遺産", "世界文化遺産", "世界自然遺産", "複合遺産", "ユネスコ", "国立公園", "国定公園", "国定記念物", "国家歴史登録財", "国定歴史建造物", "国宝", "重要文化財", "百選", "百景", "日本一", "世界一", "最大", "最古", "最長", "最高", "最も", "唯一", "随一", "屈指", "有数", "代表する", "知られ", "名所", "三大", "七不思議", "聖地", "最大級", "特別"];
const POLITICAL = ["治安", "渡航", "外務省", "危険情報", "テロ", "紛争", "内戦", "戦争", "領有", "独立運動", "政情", "デモ", "占領"];
const BANNED = ["撮りどき", "撮影地", "この場所", "ガイド", "捨て", "**"];
const MONEY = /\d[\d,.]*\s*(ドル|ユーロ|ポンド|元|ウォン|バーツ|ルピー|ペソ|フラン|クローナ|クローネ|リラ|ディルハム|レアル|円)/;
const SUFFIX = /(州|省|県|地域圏|地方|自治区|特別市|直轄市|特別行政区|郡|管区|県|領)$/;
const SUBJECT_OK = new Set(JSON.parse(fs.readFileSync(at("subject_ok.json"), "utf8")));
const REGION_OK = new Set(fs.existsSync(at("region_ok.json")) ? JSON.parse(fs.readFileSync(at("region_ok.json"), "utf8")) : []);
const CITY_OK = new Set(fs.existsSync(at("city_ok.json")) ? JSON.parse(fs.readFileSync(at("city_ok.json"), "utf8")) : []);
function offsetHours(tz) {
    const d = new Date(Date.UTC(2026, 0, 15, 12, 0, 0));
    const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: tz, hourCycle: "h23", year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric" }).formatToParts(d).map((x) => [x.type, x.value]));
    return (Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute) - d.getTime()) / 3600000;
}
function validTz(tz) { try { new Intl.DateTimeFormat("en-US", { timeZone: tz }); return /^[A-Za-z][A-Za-z0-9_+\-]*(\/[A-Za-z0-9_+\-]+)+$/.test(tz); } catch { return false; } }
const guideTexts = new Map();
for (const r of rows) for (const g of [...(r.seasonalGuide ?? []), ...(r.timeOfDayGuide ?? [])]) guideTexts.set(g.text, (guideTexts.get(g.text) ?? 0) + 1);
const seenSlug = new Set(), seenQ = new Set(), seenName = new Set();
const out = [], outside = [];
for (const r of rows) {
    const p = [];
    const a = arts[r.qid];
    if (!a) { p.push("記事の控えに無い qid"); out.push({ r, p }); continue; }
    // 「1798-1799年」は両方の年が記事にあると読む
    // 「2010年4月7日」のように年のすぐ後に数字が続くと照合が年を拾わないので、間に区切りを入れる
    const text = a.extract.replace(/(\d{3,4})\s*[-–〜~]\s*(\d{3,4})年/g, "$1年-$2年").replace(/(\d{4})年(?=\d{1,2}月)/g, "$1年・");
    for (const k of ["slug", "name", "nameEn", "reading", "address", "region", "category", "summary", "description", "highlights", "compositionTips"]) if (!r[k] || (Array.isArray(r[k]) && !r[k].length)) p.push(`${k} が無い`);
    if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(r.slug ?? "")) p.push("slug の形");
    if (ledgerSlugs.has(r.slug) || seenSlug.has(r.slug)) p.push("slug が重なる"); seenSlug.add(r.slug);
    if (ledgerQ.has(r.qid) || seenQ.has(r.qid)) p.push("QID が台帳・束の中で重なる"); seenQ.add(r.qid);
    for (const n of [r.name, ...(r.aliases ?? [])]) { const k = subjectKey(n); if (ledgerNames.has(k)) p.push(`名前・別名「${n}」が台帳と同じ`); if (seenName.has(k)) p.push(`名前・別名「${n}」が束の中で重なる`); }
    for (const n of [r.name, ...(r.aliases ?? [])]) seenName.add(subjectKey(n));
    if (a.disambig) p.push("曖昧さ回避の記事");
    if (!SUBJECT_OK.has(r.slug) && !sameSubject({ name: r.name }, a.title)) p.push(`記事の題「${a.title}」と名前「${r.name}」が合わない`);
    const country = r.region?.country;
    if (!country || country === "日本") p.push("国が日本か空（海外の束は日本の行を書かない）");
    else {
        if (!(countriesOf.get(r.qid) ?? new Set([a.pref])).has(country)) p.push("国が候補と違う");
        if (!KNOWN.has(country)) p.push(`国「${country}」が台帳のテストの KNOWN_COUNTRIES に無い（テストと COUNTRY_TIME_ZONES へ先に足す）`);
        if (!r.region?.prefecture?.trim() && r.region?.country !== "シンガポール") p.push("州・県などの欄（prefecture）が空");
        const pref = r.region?.prefecture ?? "";
        const forms = [...(TABLE[country]?.aliases ?? [country]), pref, pref.replace(SUFFIX, "")].filter((s) => s && s.length >= 2);
        if (!REGION_OK.has(r.slug) && !forms.some((n) => text.includes(n))) p.push(`記事に国名・州や県の名が無い（${forms.join("・")}）`);
        const cities = placeNames(r.region?.city);
        if (cities.length && !CITY_OK.has(r.slug) && !cities.some((n) => text.includes(n))) p.push(`記事に都市「${r.region?.city}」が無い`);
        const tz = r.timeZone;
        if (tz !== undefined && !validTz(tz)) p.push(`timeZone「${tz}」が IANA 名として読めない`);
        else if (tz === undefined && !COUNTRY_TZ.has(country)) p.push(`国「${country}」は国の時刻帯の表に無い（複数の時刻帯の国）: timeZone（IANA 名）を書く`);
        if (tz && validTz(tz)) { const lng = a.cand?.lng; if (typeof lng === "number" && Math.abs(offsetHours(tz) - lng / 15) > 3.6) p.push(`timeZone「${tz}」が経度 ${lng} と合わない`); }
    }
    if ((r.summary ?? "").length < 40) p.push(`紹介文が40字未満(${(r.summary ?? "").length})`);
    if ((r.description ?? "").length < 60) p.push(`説明が60字未満(${(r.description ?? "").length})`);
    const sg = r.seasonalGuide ?? [], tg = r.timeOfDayGuide ?? [];
    // 2026-12-22 第13束: 季節・時間帯の案内は、記事に固有のことがある欄だけ書く（無ければ空のまま）。2つ以上を必須にしていた間は、
    // 名前を差し込んだだけの型の文（「〇〇の外観の外観を」「眺めの形がゆがみにくく」）で埋まり、確かめ役が 105 行中 57 行を戻した。
    // 同じ文が別の行にもあるもの（型の文）は、ここで問題にする
    for (const g of sg) { if (!SEASONS.has(g.season)) p.push(`季節の値 ${g.season}`); if ((g.text ?? "").length < 12) p.push(`季節の案内が12字未満: ${g.text}`); }
    for (const g of tg) { if (!TIMES.has(g.time)) p.push(`時間帯の値 ${g.time}`); if ((g.text ?? "").length < 12) p.push(`時間帯の案内が12字未満: ${g.text}`); }
    for (const g of [...sg, ...tg]) if (guideTexts.get(g.text) > 1) p.push(`季節・時間帯の文が別の行と同じ（型の文）: ${g.text}`);
    for (const m of [r.summary, r.description, ...(r.highlights ?? []), ...sg.map((g) => g.text), ...tg.map((g) => g.text), ...(r.compositionTips ?? [])]) {
        const d = (m ?? "").match(/([一-鿿ァ-ヶー]{2,})の\1/); if (d) p.push(`同じ語の繰り返し「${d[0]}」`);
    }
    if (!r.officialWebsiteUrl && (r.description ?? "").includes("公式サイトでご確認")) p.push("公式サイトの欄が無いのに、公式サイトを案内している");
    if (new Set(sg.map((g) => g.season)).size !== sg.length) p.push("季節が重なる");
    if (new Set(tg.map((g) => g.time)).size !== tg.length) p.push("時間帯が重なる");
    const all = [r.summary, r.description, ...(r.highlights ?? []), ...sg.map((g) => g.text), ...tg.map((g) => g.text), ...(r.compositionTips ?? [])].filter(Boolean).join("\n");
    // 記事のほかの出典（extraSources）で確かめた数は問題にせず、確かめ役が見る一覧に出す
    for (const c of numericClaims(all)) if (!articleHasNumber(text, c)) (r.extraSources?.length ? outside : p).push(r.extraSources?.length ? `${r.slug}「${c.raw}」` : `数「${c.raw}」が記事に無い`);
    // 指定・登録・順位の語も数と同じ。ほかの出典がある行は、確かめ役が見る一覧に回す（第15束: 英語版で確かめた「最も」「国の史跡」など）
    for (const w of DESIG) if (all.includes(w) && !text.includes(w)) (r.extraSources?.length ? outside : p).push(r.extraSources?.length ? `${r.slug}「${w}」` : `語「${w}」が記事に無い`);
    for (const w of POLITICAL) if (all.includes(w) && !text.includes(w)) p.push(`政情・治安・渡航の語「${w}」が記事に無い（書かない）`);
    for (const w of BANNED) if (all.includes(w)) p.push(`使わない語「${w}」`);
    const m = all.match(MONEY); if (m) p.push(`金額「${m[0]}」（金額は書かない）`);
    if (LATEST_TRIGGER.test(all) && !(r.description ?? "").includes("※最新の情報は")) p.push("最新の情報の注記が無い（説明の末尾に「※最新の情報は〇〇でご確認ください。」）");
    if (/[A-Za-z]/.test(all)) p.push("本文に英字");
    if (/[一-鿿]/.test(all) && /[简们这个说时对为]/.test(all)) p.push("簡体字の疑い");
    if (r.officialWebsiteUrl && !/^https:\/\//.test(r.officialWebsiteUrl)) p.push("公式サイトが https でない");
    if (/[぀-ヿ一-鿿]/.test(r.nameEn ?? "")) p.push("nameEn に日本語が混じる");
    out.push({ r, p });
}
fs.writeFileSync(at("judged.json"), JSON.stringify(out, null, 1));
const bad = out.filter((x) => x.p.length);
console.log(`rows ${out.length}・問題あり ${bad.length}`);
for (const x of bad) console.log(`${path.basename(x.r._file)} ${x.r.slug} (${x.r.qid}): ${x.p.join(" / ")}`);
if (outside.length) console.log(`記事に無く、ほかの出典で確かめた数: ${outside.join("・")}`);
