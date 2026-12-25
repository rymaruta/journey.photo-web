#!/usr/bin/env node
// 確かめ役の道具。束のか所ごとに、事実が出典にした頁を**もう一度開いて**（VF/recheck/<slug>/）、
// quote が今の頁の本文に在るかを機械で見る。使い方: node recheck.mjs <束の名前（b01 など）>
import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { join } from "node:path";
import { getPage, sha, ROOT } from "./fetchlib.mjs";
import { check, rowsOf } from "./check_out.mjs";
const batch = process.argv[2];
const spots = JSON.parse(readFileSync(join(ROOT, "batches", batch + ".json"), "utf8"));
const report = {};
for (const s of spots) {
    const file = join(ROOT, "out", s.slug + ".json");
    if (!existsSync(file)) { report[s.slug] = { state: "none" }; console.log(`-- ${s.slug}: 書き手の出力が無い`); continue; }
    const f = JSON.parse(readFileSync(file, "utf8"));
    if (f.skip) { report[s.slug] = { state: "skip", reason: f.skip }; console.log(`-- ${s.slug}: 書き手が見送り（${f.skip}）`); continue; }
    const dir = join(ROOT, "recheck", s.slug); mkdirSync(dir, { recursive: true });
    const urls = [...new Set(rowsOf(f).map(([, r]) => r.url))]; const pages = {};
    for (const u of urls) {
        const id = sha(u), txt = join(dir, id + ".txt");
        if (!existsSync(txt)) { const p = await getPage(u); // <title> の無い頁は「頁の見出し｜場所の名前」を題にする（本文にその名前が在るときだけ）
            if (p.ok && p.titleFrom === "h1") p.title = p.title && p.text.includes(s.name) ? `${p.title}｜${s.name}` : "";
            if (p.ok) writeFileSync(txt, `URL: ${u}\nFINAL: ${p.url}\nTITLE: ${p.title}\nFETCHED: ${p.fetchedAt}\n\n${p.text}\n`); else { pages[u] = { ok: false, note: p.note }; continue; } }
        pages[u] = { ok: true, file: txt };
    }
    const problems = check(s.slug, ["recheck"]);
    report[s.slug] = { state: "written", pages, problems };
    console.log(`== ${s.slug}（${s.name}）`);
    for (const [u, p] of Object.entries(pages)) console.log(p.ok ? `   開き直した頁: ${u}\n     → ${p.file}` : `   開けなかった頁: ${u}（${p.note}）→ この頁の行は全部 drop`);
    for (const p of problems) console.log(`   機械の指摘: ${p}`);
}
mkdirSync(join(ROOT, "review"), { recursive: true });
writeFileSync(join(ROOT, "review", batch + ".mech.json"), JSON.stringify(report, null, 1));
