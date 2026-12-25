// 公式サイトの頁を取る道具。守ること: 1つのホストに2秒に1回まで・robots.txt が禁じる頁は取らない・
// 一般的なブラウザの User-Agent（個人やプロジェクトの名前を送らない）・Wikimedia は叩かない。
import { mkdirSync, rmdirSync, readFileSync, writeFileSync, existsSync, statSync } from "node:fs";
import { createHash } from "node:crypto";
import { join } from "node:path";

export const ROOT = process.env.VISIT_FACTS_WORK ?? (() => { throw new Error("作業場所を VISIT_FACTS_WORK で渡す（リポジトリの外）"); })();
const LOCKS = join(ROOT, "locks"), ROBOTS = join(ROOT, "robots");
const UA = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36";
const GAP = 2200;
const BANNED = /(^|\.)(wikipedia|wikimedia|wikidata|mediawiki)\.org$/;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const sha = (s) => createHash("sha1").update(s).digest("hex").slice(0, 16);

async function withHost(host, fn) {
    const lock = join(LOCKS, host.replace(/[^a-z0-9.-]/gi, "_") + ".lock"), ts = lock.replace(/\.lock$/, ".ts");
    for (let i = 0; ; i++) {
        try { mkdirSync(lock); break; } catch {
            try { if (Date.now() - statSync(lock).mtimeMs > 90_000) rmdirSync(lock); } catch {}
            await sleep(300 + Math.random() * 300);
        }
    }
    try {
        const last = existsSync(ts) ? Number(readFileSync(ts, "utf8")) : 0;
        const wait = last + GAP - Date.now();
        if (wait > 0) await sleep(wait);
        try { return await fn(); } finally { writeFileSync(ts, String(Date.now())); }
    } finally { try { rmdirSync(lock); } catch {} }
}

async function rawGet(url, accept) {
    const ctl = AbortSignal.timeout(30_000);
    return fetch(url, { redirect: "manual", signal: ctl, headers: { "User-Agent": UA, "Accept": accept ?? "text/html,application/xhtml+xml,*/*;q=0.8", "Accept-Language": "ja,en;q=0.5" } });
}

function decode(buf, ctype, sniff = true) {
    let cs = /charset=["']?([\w-]+)/i.exec(ctype || "")?.[1];
    if (!cs && sniff) { const head = Buffer.from(buf.slice(0, 4096)).toString("latin1"); cs = /charset=["']?([\w-]+)/i.exec(head)?.[1]; }
    cs = (cs || "utf-8").toLowerCase(); if (cs === "x-sjis" || cs === "sjis" || cs === "shift-jis" || cs === "windows-31j") cs = "shift_jis";
    try { return new TextDecoder(cs).decode(buf); } catch { return new TextDecoder("utf-8").decode(buf); }
}

function parseRobots(txt) {
    const groups = []; let cur = null, lastWasUA = false;
    for (const line0 of txt.split(/\r?\n/)) {
        const line = line0.replace(/#.*/, "").trim(); const m = /^([A-Za-z-]+)\s*:\s*(.*)$/.exec(line); if (!m) continue;
        const k = m[1].toLowerCase(), v = m[2].trim();
        if (k === "user-agent") { if (!lastWasUA) { cur = { uas: [], rules: [] }; groups.push(cur); } cur.uas.push(v.toLowerCase()); lastWasUA = true; }
        else { lastWasUA = false; if (cur && (k === "disallow" || k === "allow") ) cur.rules.push([k, v]); }
    }
    // ブラウザの UA で取るが、機械なので「*」の組に従う
    return groups.filter((g) => g.uas.includes("*")).flatMap((g) => g.rules);
}
function robotsAllows(rules, pathq) {
    let best = null;
    for (const [k, pat] of rules) {
        if (!pat) continue;
        const re = new RegExp("^" + pat.split("*").map((s) => s.replace(/[.+?^${}()|[\]\\]/g, "\\$&")).join(".*").replace(/\\\$$/, "$"));
        if (re.test(pathq) && (!best || pat.length > best[1].length || (pat.length === best[1].length && k === "allow"))) best = [k, pat];
    }
    return !best || best[0] === "allow";
}
async function robotsFor(origin) {
    const file = join(ROBOTS, origin.replace(/[^a-z0-9.-]/gi, "_") + ".json");
    if (existsSync(file)) return JSON.parse(readFileSync(file, "utf8"));
    const host = new URL(origin).host;
    const res = await withHost(host, async () => {
        try {
            let url = origin + "/robots.txt", r;
            for (let i = 0; i < 4; i++) { r = await rawGet(url, "text/plain,*/*"); if (r.status >= 300 && r.status < 400 && r.headers.get("location")) { const n = new URL(r.headers.get("location"), url); if (n.host !== host) return { ok: true, rules: [], note: "robots redirect to other host" }; url = n.href; await sleep(GAP); } else break; }
            if (r.status >= 500) return { ok: false, note: "robots " + r.status };
            if (r.status >= 400) return { ok: true, rules: [], note: "robots " + r.status };
            const txt = decode(await r.arrayBuffer(), r.headers.get("content-type"), false);
            if (/<html/i.test(txt.slice(0, 2000))) return { ok: true, rules: [], note: "robots is html" };
            return { ok: true, rules: parseRobots(txt) };
        } catch (e) { return { ok: false, note: "robots error " + (e.cause?.code || e.name), transient: true }; }
    });
    if (!res.transient) writeFileSync(file, JSON.stringify(res));
    return res;
}

const ENT = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", raquo: "»", laquo: "«", middot: "・", hellip: "…", ndash: "–", mdash: "—", yen: "¥", copy: "©", times: "×", rarr: "→", larr: "←", bull: "•", lsquo: "‘", rsquo: "’", ldquo: "“", rdquo: "”", reg: "®", trade: "™", emsp: " ", ensp: " ", thinsp: " ", zwnj: "", shy: "" };
export const unent = (s) => s.replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16))).replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d))).replace(/&([a-z][a-z0-9]*);/gi, (m, n) => (n.toLowerCase() in ENT ? ENT[n.toLowerCase()] : m));
const clean = (s) => unent(s.replace(/<[^>]+>/g, " ")).replace(/[ \t\u3000\u00a0]+/g, " ").trim();

export function htmlToText(html) {
    let h = html.replace(/<!--[\s\S]*?-->/g, " ").replace(/<(script|style|noscript|svg|template|iframe)\b[\s\S]*?<\/\1>/gi, " ");
    h = h.replace(/<img\b[^>]*\balt=["']([^"']{2,})["'][^>]*>/gi, " [画像: $1] ");
    h = h.replace(/<(br|\/p|\/div|\/li|\/tr|\/h[1-6]|\/dt|\/dd|\/section|\/article|\/table|\/ul|\/ol|\/header|\/footer|\/nav|\/caption)\b[^>]*>/gi, "\n").replace(/<\/(td|th)>/gi, " | ");
    h = unent(h.replace(/<[^>]+>/g, " "));
    return h.split("\n").map((l) => l.replace(/[ \t\u3000\u00a0\r]+/g, " ").trim()).filter(Boolean).join("\n");
}
export function linksOf(html, base) {
    const out = [], seen = new Set();
    const h = html.replace(/<!--[\s\S]*?-->/g, " ").replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, " ");
    for (const m of h.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/gi)) {
        const href = /\bhref=["']([^"'#]+)/i.exec(m[1])?.[1]; if (!href || /^(mailto|tel|javascript):/i.test(href)) continue;
        let u; try { u = new URL(unent(href.trim()), base); } catch { continue; }
        if (!/^https?:$/.test(u.protocol)) continue;
        const alt = [...m[2].matchAll(/\balt=["']([^"']+)/gi)].map((x) => x[1]).join(" ");
        const text = (clean(m[2]) + " " + unent(alt)).trim().slice(0, 80);
        u.hash = ""; if (seen.has(u.href)) continue; seen.add(u.href); out.push({ href: u.href, text });
    }
    return out;
}

/** 1頁を取る。結果: { ok, url（最後の URL）, status, title, text, links, note } */
export async function getPage(url0) {
    let url = url0;
    for (let hop = 0; hop < 6; hop++) {
        let u; try { u = new URL(url); } catch { return { ok: false, requested: url0, url, note: "bad url" }; }
        if (BANNED.test(u.host)) return { ok: false, requested: url0, url, note: "Wikimedia は取らない" };
        if (u.protocol !== "https:") return { ok: false, requested: url0, url, note: "https でない" };
        const rb = await robotsFor(u.origin);
        if (!rb.ok) return { ok: false, requested: url0, url, note: rb.note };
        if (!robotsAllows(rb.rules, u.pathname + u.search)) return { ok: false, requested: url0, url, note: "robots.txt が禁じている" };
        const r = await withHost(u.host, async () => {
            try {
                const res = await rawGet(url);
                if (res.status >= 300 && res.status < 400 && res.headers.get("location")) return { redirect: new URL(res.headers.get("location"), url).href };
                const ctype = res.headers.get("content-type") || "";
                if (res.status !== 200) return { ok: false, status: res.status, note: "HTTP " + res.status };
                if (!/html|text\/plain/i.test(ctype)) return { ok: false, status: 200, note: "HTML でない（" + ctype + "）" };
                const html = decode(await res.arrayBuffer(), ctype);
                // 題: 空でない最初の <title>（SVG の中の空の title を飛ばす）。<title> の無い頁は、頁の見出し（h1）を控える
                const bare = html.replace(/<!--[\s\S]*?-->/g, " ").replace(/<svg\b[\s\S]*?<\/svg>/gi, " ");
                let title = [...bare.matchAll(/<title[^>]*>([\s\S]*?)<\/title>/gi)].map((m) => clean(m[1]).replace(/\s+/g, " ")).find(Boolean) ?? "";
                let titleFrom = "title";
                if (!title) { title = clean(/<h1[^>]*>([\s\S]*?)<\/h1>/i.exec(bare)?.[1] ?? "").replace(/\s+/g, " "); titleFrom = "h1"; }
                return { ok: true, status: 200, title, titleFrom, text: htmlToText(html), links: linksOf(html, url) };
            } catch (e) { return { ok: false, note: "取得の失敗 " + (e.cause?.code || e.name) }; }
        });
        if (r.redirect) { url = r.redirect; continue; }
        return { requested: url0, url, fetchedAt: new Date().toISOString(), ...r };
    }
    return { ok: false, requested: url0, url, note: "リダイレクトが多すぎる" };
}
