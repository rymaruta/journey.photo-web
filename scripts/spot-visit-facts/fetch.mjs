#!/usr/bin/env node
// 使い方: node fetch.mjs <出力の場所> <URL>...   頁ごとに <sha>.json（url・title・text・links）と <sha>.txt（本文）を書く
import { writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { getPage, sha } from "./fetchlib.mjs";
const [out, ...urls] = process.argv.slice(2);
if (!out || !urls.length) { console.error("usage: fetch.mjs <outDir> <url>..."); process.exit(2); }
mkdirSync(out, { recursive: true });
for (const u of urls) {
    const p = await getPage(u);
    const id = sha(u);
    writeFileSync(join(out, id + ".json"), JSON.stringify(p));
    if (p.ok) writeFileSync(join(out, id + ".txt"), `URL: ${p.url}\nTITLE: ${p.title}\nFETCHED: ${p.fetchedAt}\n\n${p.text}\n`);
    console.log(p.ok ? `OK   ${p.url}\n     題: ${p.title}\n     本文: ${join(out, id + ".txt")}（${p.text.length} 字）・リンク一覧: ${join(out, id + ".json")}` : `NG   ${u}\n     理由: ${p.note}（この頁は出典にできない）`);
}
