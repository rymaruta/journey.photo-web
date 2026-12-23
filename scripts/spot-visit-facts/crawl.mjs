// 候補ごとに、公式サイトのトップと、行く前の事実が載りそうな頁（最大6）を取って控える。
import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { join } from "node:path";
import { getPage, sha, ROOT } from "./fetchlib.mjs";
const REPO = process.cwd();
const spots = JSON.parse(readFileSync(join(REPO, "content/spots.json"), "utf8"));
const facts = JSON.parse(readFileSync(join(REPO, "content/spot-visit-facts.json"), "utf8")).spots;
const legacy = new Set(JSON.parse(readFileSync(join(REPO, "content/spots-feed-legacy.json"), "utf8")).spotIds);
const img = JSON.parse(readFileSync(join(REPO, "content/spot-images.json"), "utf8"));
const cands = spots.filter((x) => x.status === "published" && x.region?.country === "日本" && x.officialWebsiteUrl && !facts[x.slug] && !x.access && !x.verifiedBy
    && legacy.has(x.spotId) && img[x.slug] && x.aiCheck?.imageChecked && x.category !== "祭り");
writeFileSync(join(ROOT, "candidates.json"), JSON.stringify(cands.map((s) => ({ slug: s.slug, name: s.name, address: s.address, category: s.category, prefecture: s.region.prefecture, city: s.region.city, url: s.officialWebsiteUrl })), null, 1));
const KEY = [
    [/アクセス|交通|access|行き方|道順/i, 5], [/料金|拝観|入園|入館|入場|入山|観覧|営業|開館|開園|利用案内|ご利用|参拝案内|ご案内|インフォメーション|guide|information|\binfo\b|hours|price|fee|ticket/i, 4],
    [/駐車|parking/i, 4], [/撮影|よくある|ＦＡＱ|faq|Q&A|Ｑ＆Ａ|お願い|注意|マナー|ルール|禁止/i, 4], [/見頃|開花|花ごよみ|花暦|紅葉|桜|四季/i, 2], [/概要|施設案内|about/i, 1],
];
const BAD = /\.(pdf|jpe?g|png|gif|zip|docx?|xlsx?)(\?|$)|\/(en|english|zh|ko|tw|cn|fr|th)(\/|$)|lang=|news|blog|topics|お知らせ|新着|採用|求人|プライバシー|サイトマップ|お問い?合|contact|privacy|sitemap|shop|cart|login|予約|reserve|English|中文|한국/i;
const reg = (h) => h.split(".").slice(-(/\.(co|or|ne|go|lg|ac|ed|gr)\.jp$/.test(h) ? 3 : 2)).join(".");
async function one(c) {
    const dir = join(ROOT, "crawl", c.slug); const done = join(dir, "_index.json");
    if (existsSync(done)) return JSON.parse(readFileSync(done, "utf8"));
    mkdirSync(dir, { recursive: true });
    const pages = [];
    const save = (p) => { const id = sha(p.requested); pages.push({ id, requested: p.requested, url: p.url, ok: !!p.ok, title: p.title, note: p.note, chars: p.text?.length });
        if (p.ok) { writeFileSync(join(dir, id + ".txt"), `URL: ${p.url}\nTITLE: ${p.title}\nFETCHED: ${p.fetchedAt}\n\n${p.text}\n`); writeFileSync(join(dir, id + ".links.json"), JSON.stringify(p.links)); } };
    const home = await getPage(c.url); save(home);
    if (home.ok) {
        const base = new URL(home.url), isRoot = base.pathname.replace(/\/(index\.\w+)?$/, "") === "";
        const dirPrefix = base.pathname.replace(/[^/]*$/, "");
        const scored = [];
        for (const l of home.links) {
            const u = new URL(l.href); if (u.protocol !== "https:" || reg(u.host) !== reg(base.host)) continue;
            if (u.href === base.href || BAD.test(l.href) || BAD.test(l.text)) continue;
            // 大きいサイト（自治体など）の下の1頁が公式の頁のときは、同じ階層より下だけ
            if (!isRoot && !u.pathname.startsWith(dirPrefix)) continue;
            let sc = 0; for (const [re, w] of KEY) if (re.test(l.text) || re.test(decodeURIComponent(u.pathname))) sc += w;
            if (sc > 0) scored.push({ ...l, sc });
        }
        scored.sort((a, b) => b.sc - a.sc || a.href.length - b.href.length);
        for (const l of scored.slice(0, 6)) save(await getPage(l.href));
    }
    const idx = { slug: c.slug, name: c.name, home: c.url, pages };
    writeFileSync(done, JSON.stringify(idx, null, 1)); return idx;
}
const queue = [...cands]; let n = 0;
await Promise.all(Array.from({ length: 12 }, async () => { for (let c; (c = queue.shift()); ) { try { const r = await one({ slug: c.slug, name: c.name, url: c.officialWebsiteUrl }); n++; if (n % 10 === 0) console.log(n, "/", cands.length); if (!r.pages[0]?.ok) console.log("NG", c.slug, r.pages[0]?.note); } catch (e) { console.log("ERR", c.slug, e.message); } } }));
console.log("done", n);
