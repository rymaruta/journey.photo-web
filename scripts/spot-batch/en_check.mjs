// 海外の「本文を厚くする束」の機械の照合（judge_w.mjs の規則を、既に公開した行の説明の書き直しに当てる）。
//   SPOT_BATCH_DIR=… node scripts/spot-batch/en_check.mjs out/<組>.json …
// 材料: $DIR/articles.json（slug → {title, extract}）・$DIR/targets.json（slug, p, t）・content/spots.json（今の行）
// 出力 $DIR/out/<組>.json の形: {"rows":[{"slug","description","highlights"?}], "skipped":[{"slug","reason"}]}
// 検査: 説明の長さ・本文の合計字数（サイトマップに載る条件 spotPageOwnTextLength）・数や称号が記事に在る・金額・政情・英字・禁止語・最新の情報の注記
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { numericClaims, articleHasNumber } from "../check-spot-wikipedia.mjs";
const HERE = path.dirname(fileURLToPath(import.meta.url));
const DIR = process.env.SPOT_BATCH_DIR; if (!DIR) throw new Error("SPOT_BATCH_DIR");
const arts = JSON.parse(fs.readFileSync(path.join(DIR, "articles.json"), "utf8"));
const targets = Object.fromEntries(JSON.parse(fs.readFileSync(path.join(DIR, "targets.json"), "utf8")).map((t) => [t.slug, t]));
const ledger = Object.fromEntries(JSON.parse(fs.readFileSync(path.join(HERE, "..", "..", "content", "spots.json"), "utf8")).map((s) => [s.slug, s]));
const LATEST = /閉鎖|閉館|休館|休止|運休|規制|立入禁止|立ち入り禁止|通行止め|工事|再整備|更新事業|予約|拝観|開洞|開門|閉門|開館|開園|料金|有料|定休|廃止|休園|不定期|現在|年現在/;
const DESIG = ["世界遺産", "世界文化遺産", "世界自然遺産", "複合遺産", "ユネスコ", "国立公園", "国定公園", "国定記念物", "国家歴史登録財", "国定歴史建造物", "国宝", "重要文化財", "日本一", "世界一", "世界最大", "世界最古", "国内最大", "最大", "最古", "最高", "最長", "唯一"];
const POLITICAL = ["治安", "渡航", "外務省", "危険情報", "テロ", "紛争", "内戦", "戦争", "領有", "独立運動", "政情", "デモ", "占領"];
const BANNED = ["撮りどき", "撮影地", "この場所", "ガイド", "捨て", "**", "雰囲気", "静か", "静寂", "人気", "賑わ", "混み", "混雑", "おすすめ", "必見", "絶景", "素晴らしい", "見事", "圧巻", "壮観", "壮大", "癒", "魅了", "感動"];
const MONEY = /\d[\d,.]*\s*(ドル|ユーロ|ポンド|元|ウォン|バーツ|ルピー|ペソ|フラン|クローナ|クローネ|リラ|ディルハム|レアル|円)/;
const ownLen = (s, desc, hl) => {
    const texts = [desc?.trim() || s.summary?.trim(), ...(hl ?? s.highlights ?? []), ...(s.seasonalGuide ?? []).map((g) => g.text), ...(s.timeOfDayGuide ?? []).map((g) => g.text), ...(s.compositionTips ?? [])];
    return texts.reduce((n, t) => n + [...(t?.trim() ?? "")].length, 0);
};
// 記事の文の写し: 説明と記事の本文で連続して同じ文字列が COPY_MIN 字以上ならはじく（固有名詞や数の並びだけの短い一致は通す）
const COPY_MIN = 26;
function longestCommon(a, b) {
    const A = [...a], B = [...b]; let best = 0, at = 0;
    const idx = new Map();
    for (let j = 0; j < B.length; j++) { const k = B[j]; if (!idx.has(k)) idx.set(k, []); idx.get(k).push(j); }
    for (let i = 0; i < A.length; i++) {
        for (const j of idx.get(A[i]) ?? []) {
            if (i > 0 && j > 0 && A[i - 1] === B[j - 1]) continue; // 一致の先頭からだけ数える
            let n = 0; while (i + n < A.length && j + n < B.length && A[i + n] === B[j + n]) n++;
            if (n > best) { best = n; at = i; }
        }
    }
    return { best, text: A.slice(at, at + Math.min(best, 40)).join("") };
}
const files = process.argv.slice(2).map((f) => path.resolve(DIR, f));
let bad = 0, ok = 0, sk = 0;
for (const f of files) {
    const j = JSON.parse(fs.readFileSync(f, "utf8"));
    for (const x of j.skipped ?? []) { sk++; if (!x.reason) { bad++; console.log(`${path.basename(f)} ${x.slug}: skipped に理由が無い`); } }
    for (const r of j.rows ?? []) {
        const p = [];
        const s = ledger[r.slug], t = targets[r.slug], a = arts[r.slug];
        if (!s || !t || !a) { console.log(`${path.basename(f)} ${r.slug}: 台帳・対象・記事のどれかが無い`); bad++; continue; }
        const d = r.description ?? "";
        const len = [...d].length;
        if (len < 120 || len > 620) p.push(`説明が ${len} 字（120〜620）`);
        const need = t.p >= 3 ? 250 : 500;
        const total = ownLen(s, d, r.highlights);
        if (total < need + 10) p.push(`本文の合計が ${total} 字（${need + 10} 字以上に）`);
        if (len <= [...(s.description ?? "")].length) p.push("説明が前より長くなっていない");
        const all = [d, ...(r.highlights ?? [])].join("\n");
        const text = a.extract;
        for (const c of numericClaims(all)) if (!articleHasNumber(text, c)) p.push(`数「${c.raw}」が記事に無い`);
        for (const w of DESIG) if (all.includes(w) && !text.includes(w)) p.push(`語「${w}」が記事に無い`);
        for (const w of POLITICAL) if (all.includes(w) && !text.includes(w)) p.push(`政情・治安・渡航の語「${w}」が記事に無い`);
        for (const w of BANNED) if (all.includes(w)) p.push(`使わない語「${w}」`);
        const m = all.match(MONEY); if (m) p.push(`金額「${m[0]}」`);
        if (LATEST.test(all) && !d.includes("※最新の情報は")) p.push("最新の情報の注記が無い（説明の末尾に「※最新の情報は〇〇でご確認ください。」）");
        if (/[A-Za-z]/.test(all.replace(/※/g, ""))) p.push("本文に英字");
        if (/[简们这个说时对为]/.test(all)) p.push("簡体字の疑い");
        const cp = longestCommon(d, text.replace(/\s+/g, ""));
        if (cp.best >= COPY_MIN) p.push(`記事の文の写し（連続 ${cp.best} 字: 「${cp.text}」）`);
        if (/(\d)\s*(年|月|日)(から|まで)/.test(all) && /まで/.test(all) && /\d{4}年\d{1,2}月まで/.test(all)) p.push("期限のある事実（〇年〇月まで）");
        if (p.length) { bad++; console.log(`${path.basename(f)} ${r.slug}: ${p.join(" / ")}`); } else ok++;
    }
}
console.log(`rows ${ok + bad}・問題あり ${bad}・見送り ${sk}`);
