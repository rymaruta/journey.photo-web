#!/usr/bin/env node
// 書いた事実の機械の検査。使い方: node check_out.mjs <slug>...   問題が0なら「OK」
import { readFileSync, existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
const ROOT = process.env.VISIT_FACTS_WORK ?? (() => { throw new Error("作業場所を VISIT_FACTS_WORK で渡す（リポジトリの外）"); })();
const DATED = /(1[89]|20)\d\d年|(令和|平成)[元\d０-９]+年|\d{4}[-/.]\d{1,2}[-/.]\d{1,2}|今年|来年|昨年|今季|今シーズン|期間限定/;
const NOT_OFFICIAL = ["wikipedia.org", "minnacamera.com", "jalan.net", "tripadvisor", "google.", "goo.gl", "instagram.com", "facebook.com", "x.com", "twitter.com", "youtube.com", "tiktok.com", "ameblo.jp", "note.com", "retty.me", "tabelog.com", "rurubu", "jorudan", "navitime", "travel.rakuten", "asoview.com", "walkerplus.com", "4travel.jp", "tenki.jp", "yahoo.co.jp", "hotpepper.jp", "veltra.com", "klook.com", "mapple.net", "enjoytokyo.jp"];
const ROW_KEYS = new Set(["url", "text", "quote", "subject", "mode", "available", "opens", "closes", "status"]);
const norm = (s) => s.normalize("NFKC").replace(/\s+/g, "");
export function pagesFor(slug, dirs = ["crawl", "extra"]) {
    const m = new Map();
    for (const d of dirs) { const dir = join(ROOT, d, slug); if (!existsSync(dir)) continue;
        for (const f of readdirSync(dir).filter((x) => x.endsWith(".txt"))) { const t = readFileSync(join(dir, f), "utf8"); const url = /^URL: (.*)$/m.exec(t)[1], title = /^TITLE: (.*)$/m.exec(t)[1]; m.set(url, { title, text: t.slice(t.indexOf("\n\n") + 2), file: join(dir, f) }); } }
    return m;
}
export function rowsOf(f) {
    return [...(f.bestSeasons ?? []).map((r, i) => [`bestSeasons[${i}]`, r]), ...(f.access ?? []).map((r, i) => [`access[${i}]`, r]), ...(f.parking ? [["parking", f.parking]] : []),
        ...(f.hours ?? []).map((r, i) => [`hours[${i}]`, r]), ...(f.fees ?? []).map((r, i) => [`fees[${i}]`, r]),
        ...["tripod", "selfieStick", "drone"].filter((k) => f.photoRules?.[k]).map((k) => [`photoRules.${k}`, f.photoRules[k]]), ...(f.photoRules?.notes ?? []).map((r, i) => [`photoRules.notes[${i}]`, r])];
}
export function check(slug, dirs) {
    const p = []; const file = join(ROOT, "out", slug + ".json");
    if (!existsSync(file)) return [`${slug}: out/${slug}.json が無い`];
    let f; try { f = JSON.parse(readFileSync(file, "utf8")); } catch (e) { return [`${slug}: JSON として読めない ${e.message}`]; }
    if (f.slug !== slug) p.push(`${slug}: slug が違う`);
    if (f.skip) return typeof f.skip === "string" && f.skip.trim() ? p : [`${slug}: skip は理由の文`];
    for (const k of Object.keys(f)) if (!["slug", "bestSeasons", "access", "parking", "hours", "fees", "photoRules", "memo"].includes(k)) p.push(`${slug}: 知らない鍵 ${k}`);
    const pages = pagesFor(slug, dirs); const rows = rowsOf(f);
    if (!rows.length) p.push(`${slug}: 事実が1行も無い（無いなら skip に理由を書く）`);
    for (const [where, r] of rows) {
        const at = `${slug}.${where}`;
        for (const k of Object.keys(r)) if (!ROW_KEYS.has(k)) p.push(`${at}: 知らない欄 ${k}`);
        if (typeof r.text !== "string" || !r.text.trim()) { p.push(`${at}: text が空`); continue; }
        if (DATED.test(r.text)) p.push(`${at}: 年・年月日・「今年」などは書かない「${r.text}」`);
        if (/[<>&]|\*\*|撮りどき/.test(r.text)) p.push(`${at}: 使えない字や語「${r.text}」`);
        if (/[。]$/.test(r.text.trim())) p.push(`${at}: 文末の「。」は付けない`);
        if (r.text.length > 140) p.push(`${at}: 長すぎる（140字まで）`);
        const pg = pages.get(r.url);
        if (!/^https:\/\//.test(r.url ?? "")) p.push(`${at}: url が https でない`);
        else if (!pg) { p.push(`${at}: url が、取れた頁の一覧に無い（${r.url}）。本文ファイルの1行目の URL をそのまま書く`); continue; }
        else if (NOT_OFFICIAL.some((h) => new URL(r.url).host.includes(h))) p.push(`${at}: 公式でない頁`);
        if (typeof r.quote !== "string" || norm(r.quote).length < 6) p.push(`${at}: quote（頁の本文からの写し・6字以上）が無い`);
        else if (pg) for (const q of r.quote.split("…").map(norm).filter((x) => x.length >= 2)) if (!norm(pg.text).includes(q)) p.push(`${at}: quote が頁の本文に無い「${q.slice(0, 40)}」`);
        // 文の数字は、どれも quote に在ること（数字の書き足しを防ぐ）
        if (typeof r.quote === "string") { const qn = norm(r.quote).replace(/[,，]/g, ""); for (const n of norm(r.text).replace(/[,，]/g, "").match(/\d+/g) ?? []) if (!qn.includes(n) && !qn.includes(String(Number(n)))) p.push(`${at}: 文の数字 ${n} が quote に無い`); }
    }
    for (const [i, r] of (f.bestSeasons ?? []).entries()) { if (!r.subject?.trim()) p.push(`${slug}.bestSeasons[${i}]: subject が無い`); if (/無料|開園する|円/.test(r.text ?? "")) p.push(`${slug}.bestSeasons[${i}]: 見頃に料金や時間を書かない`); }
    for (const [i, r] of (f.access ?? []).entries()) if (!["train", "bus", "car", "walk", "other"].includes(r.mode)) p.push(`${slug}.access[${i}]: mode`);
    if (f.parking && typeof f.parking.available !== "boolean") p.push(`${slug}.parking: available（true/false）`);
    for (const [i, h] of (f.hours ?? []).entries()) { if ((h.opens === undefined) !== (h.closes === undefined)) p.push(`${slug}.hours[${i}]: opens と closes は対`); for (const t of [h.opens, h.closes]) if (t !== undefined && !/^([01]\d|2[0-3]):[0-5]\d$/.test(t)) p.push(`${slug}.hours[${i}]: 時刻の形 ${t}`); if (h.opens && (f.hours.length !== 1)) p.push(`${slug}.hours[${i}]: opens/closes は、時間の行が1つだけで毎日同じときだけ`); }
    for (const k of ["tripod", "selfieStick", "drone"]) if (f.photoRules?.[k] && !["allowed", "prohibited", "conditional"].includes(f.photoRules[k].status)) p.push(`${slug}.photoRules.${k}: status`);
    return p;
}
if (process.argv[1].endsWith("check_out.mjs")) { let bad = 0; for (const s of process.argv.slice(2)) { const p = check(s); bad += p.length; console.log(p.length ? p.join("\n") : `OK ${s}`); } process.exit(bad ? 1 : 0); }
