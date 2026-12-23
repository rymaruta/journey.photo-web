#!/usr/bin/env node
// 確かめを通った行だけを content/spot-visit-facts.json に足す。既にある行は変えない。
import { readFileSync, writeFileSync, existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { ROOT } from "./fetchlib.mjs";
import { rowsOf, check } from "./check_out.mjs";
const REPO = process.cwd(), FILE = join(REPO, "content/spot-visit-facts.json");
const DRY = process.argv.includes("--dry");
const file = JSON.parse(readFileSync(FILE, "utf8"));
const before = JSON.stringify(file.spots);
const cands = JSON.parse(readFileSync(join(ROOT, "candidates.json"), "utf8"));
const meta = (dir, slug) => { const m = new Map(); const d = join(ROOT, dir, slug); if (!existsSync(d)) return m;
    for (const f of readdirSync(d).filter((x) => x.endsWith(".txt"))) { const t = readFileSync(join(d, f), "utf8").slice(0, 3000); m.set(/^URL: (.*)$/m.exec(t)[1], { title: /^TITLE: (.*)$/m.exec(t)[1].trim(), readAt: /^FETCHED: (.*)$/m.exec(t)[1].slice(0, 10) }); } return m; };
const reviews = {}; const mech = {};
for (const f of readdirSync(join(ROOT, "review"))) { const j = JSON.parse(readFileSync(join(ROOT, "review", f), "utf8")); Object.assign(f.endsWith(".mech.json") ? mech : reviews, j); }
// 取りまとめ役が外す行（確かめ役の判定に上乗せ）
const FORCE = {
    "kanazawa-21st-museum": [["hours", "頁に長期休館の予告があり、休館に入ると古くなる（期限のある事実）"], ["fees", "同上"]],
    "horyuji": [["photoRules.notes", "頁の文言どおりだが「境内は撮影禁止」と強く読める。確かめ役も注意を付けた"]],
    "awashima": [["hours", "頁の末尾の「雨天は休む場合がある」が参拝時間に掛かる読み方を消せない（確かめ役が迷った行）"]],
    "kawachi-fujien": [["hours", "最終入園の時刻が文に無い（確かめ役が迷った行。紅葉の行は同じ理由で落ちている）"]],
    "tsutenkaku-shinsekai": [["hours", "頁に日付つきの時間の表があり、切り替えの予告かどうか読み切れない（確かめ役が迷った行）"]],
    "ryugado": [["fees", "料金表がいつの時点のものか頁から確かめられない（確かめ役が迷った行）"]],
    "murouji": [["fees", "工事中の料金の扱いを確かめられていない（確かめ役が迷った行）"]],
    "enkoji": [["hours", "頁が「一年中同じ時刻」と明言していないのに opens/closes が付いている（確かめ役が迷った行）"]],
    "zentsuji": [],
};
const log = { added: [], skipped: [], dropped: [] }; let rowsAdded = 0;
const ENTITY = /&(#x?[0-9a-f]+|[a-z][a-z0-9]*);/i;
for (const c of cands) {
    const slug = c.slug; if (file.spots[slug]) continue;
    const out = join(ROOT, "out", slug + ".json");
    if (!existsSync(out)) { log.skipped.push([slug, c.name, existsSync(join(ROOT, "crawl", slug, "_index.json")) && !JSON.parse(readFileSync(join(ROOT, "crawl", slug, "_index.json"))).pages[0].ok ? "公式サイトを開けなかった（" + JSON.parse(readFileSync(join(ROOT, "crawl", slug, "_index.json"))).pages[0].note + "）" : "書き手の出力が無い"]); continue; }
    const f = JSON.parse(readFileSync(out, "utf8"));
    if (f.skip) { log.skipped.push([slug, c.name, "書き手が見送り: " + f.skip]); continue; }
    if (check(slug).length) { log.skipped.push([slug, c.name, "書き手の出力が機械の検査を通らない"]); continue; }
    const rv = reviews[slug] ?? {}, mc = mech[slug] ?? {};
    const re = meta("recheck", slug), first = new Map([...meta("crawl", slug), ...meta("extra", slug)]);
    const mechBad = new Set((mc.problems ?? []).map((p) => /^[^.]+\.([^:]+):/.exec(p)?.[1]).filter(Boolean));
    const keep = (where, r) => {
        const v = rv[where]; let why = null;
        const forced = (FORCE[slug] ?? []).find(([k]) => where.startsWith(k));
        if (forced) why = "取りまとめ: " + forced[1];
        else if (!v) why = "確かめ役の判定が無い"; else if (v.verdict !== "ok") why = "確かめ役: " + (v.reason ?? "drop");
        else if (mechBad.has(where)) why = "開き直した頁に quote が無い";
        else if (!re.get(r.url)) why = "頁を開き直せなかった";
        else if (!re.get(r.url).title || ENTITY.test(re.get(r.url).title)) why = "頁の題が取れない";
        if (why) { log.dropped.push([slug, where, r.text, why]); return null; }
        const { quote: _q, url, text, ...rest } = r; void _q;
        return { text: text.trim(), url, title: re.get(url).title, readAt: re.get(url).readAt, ...rest };
    };
    const list = (k) => { const xs = (f[k] ?? []).map((r, i) => keep(`${k}[${i}]`, r)).filter(Boolean); return xs.length ? xs : undefined; };
    const o = { delegatedBy: process.env.VISIT_FACTS_DELEGATED_BY ?? (() => { throw new Error("委任した人の名前を VISIT_FACTS_DELEGATED_BY で渡す"); })(), readPages: [] };
    o.bestSeasons = list("bestSeasons"); o.access = list("access");
    o.parking = f.parking ? keep("parking", f.parking) ?? undefined : undefined;
    o.hours = list("hours"); o.fees = list("fees");
    // 時間の行が減って1行になっても、opens/closes は書き手が付けた行にしか無いのでそのまま。逆に、行が2つ以上残るなら付いていない
    if (f.photoRules) { const pr = {}; for (const k of ["tripod", "selfieStick", "drone"]) if (f.photoRules[k]) { const x = keep(`photoRules.${k}`, f.photoRules[k]); if (x) pr[k] = x; }
        const notes = (f.photoRules.notes ?? []).map((r, i) => keep(`photoRules.notes[${i}]`, r)).filter(Boolean); if (notes.length) pr.notes = notes; if (Object.keys(pr).length) o.photoRules = pr; }
    for (const k of Object.keys(o)) if (o[k] === undefined) delete o[k];
    const kept = rowsOf(o);
    if (!kept.length) { log.skipped.push([slug, c.name, "確かめで全部の行が落ちた"]); continue; }
    // 時間の行を落とした結果、残った1行だけでは誤解を招く（季節の片方だけ）ことを防ぐ: 時間・料金は、書き手の行が1つでも落ちたら欄ごと落とす
    for (const k of ["hours", "fees"]) if (o[k] && o[k].length !== (f[k] ?? []).length) { for (const r of o[k]) log.dropped.push([slug, k, r.text, "同じ欄の別の行が落ちたので、欄ごと載せない"]); delete o[k]; }
    if (!rowsOf(o).length) { log.skipped.push([slug, c.name, "確かめで全部の行が落ちた"]); continue; }
    // 読んだ頁: 事実の出典（開き直した日）＋最初に読んだ頁（題のあるもの）
    const seen = new Set();
    for (const [, r] of rowsOf(o)) if (!seen.has(r.url)) { seen.add(r.url); o.readPages.push({ url: r.url, title: r.title, readAt: r.readAt }); }
    for (const [url, m] of first) if (!seen.has(url) && m.title && !ENTITY.test(m.title) && !m.title.includes("撮影スポット") /* 使わないと決めた呼び名（placeTermWording.test.ts）。出典に使っていない頁なので一覧から外す */ && /^https:\/\/\S+$/.test(url)) { seen.add(url); o.readPages.push({ url, title: m.title, readAt: m.readAt }); }
    file.spots[slug] = o; log.added.push([slug, c.name, rowsOf(o).length]); rowsAdded += rowsOf(o).length;
}
// 既にある行は変えていない
const after = JSON.stringify(Object.fromEntries(Object.entries(file.spots).slice(0, Object.keys(JSON.parse(before)).length)));
if (after !== before) throw new Error("既にある行が変わった");
writeFileSync(join(ROOT, "merge-log.json"), JSON.stringify(log, null, 1));
if (!DRY) writeFileSync(FILE, JSON.stringify(file, null, 1));
console.log(`足したか所 ${log.added.length}・事実 ${rowsAdded} 行・見送り ${log.skipped.length} か所・落とした行 ${log.dropped.length}・全体 ${Object.keys(file.spots).length} か所`);
