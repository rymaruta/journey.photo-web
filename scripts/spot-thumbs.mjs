#!/usr/bin/env node
// scripts/spot-thumbs.mjs
//
// **撮影スポットの写真の小さい版（サムネ）を作る。**（2026-10-08）
//
// アプリ（iOS）は地図・一覧で撮影スポットの写真を 40pt の丸で出す。そこへ横 960px の
// `public/images/spots/<slug>.jpg`（平均 約148KB）を丸ごと落としていたので、
// **短い辺 240px**（3倍の画面の 40pt ×2 の余裕）の JPEG を隣に置く:
//
//     public/images/spots/<slug>.jpg         元（横 960px・`localize-spot-images.mjs`）
//     public/images/spots/thumb/<slug>.jpg   サムネ（短い辺 240px・品質 70・プログレッシブ）
//
// **サイトの札用の版も作る**（2026-12-26 owner「写真の解像度が低くなりすぎてる気がする」）。上のサムネは
// アプリの 40pt の丸のために決めた大きさで、サイトの札（電話で約170px・PC で約210px、画面は2〜3倍の細かさ）に
// 出すと、要る画素の 0.45〜0.7 倍しか無かった。**短い辺 480px** の版を別に置き、`srcset` で出し分ける
// （`lib/utils/spotThumbPath.ts` の `spotCardSrcSet`）:
//
//     public/images/spots/card/<slug>.avif   札用（短い辺 480px・AVIF 品質 45・平均 約27KB）
//
// AVIF なのは通信量のため（同じ見た目の JPEG は平均 約50KB。`/spots` は電話で開いてすぐ60枚あまり読む）。
// AVIF を読めない古いブラウザは、読み損ねたあと画面がサムネ（JPEG）へ戻す。
// 約1万枚で 約280MB になるので**コミットしない**（`.gitignore`）。本番のビルドが作り、GitHub Actions の
// キャッシュで次の回へ持ち越す（`deploy.yml`）。無い札は、画面がサムネへ戻す（`SpotPhoto`）。
//
// アプリ向けの JSON は**サムネのファイルが在るときだけ** `image.thumbUrl` を出す
// （`lib/data/spotThumbs.ts`・`lib/data/spotFeed.ts`）。
//
//     node scripts/spot-thumbs.mjs           無い・元が変わったサムネだけ作り、元の無いサムネを消す（既定）
//     node scripts/spot-thumbs.mjs --force   全部作り直す
//     node scripts/spot-thumbs.mjs --check   書かずに調べる（無い・元が変わった・元の無いサムネがあれば終了コード 1）
//
// 「元が変わった」は元の SHA-1 で見る（控えは `scripts/spot-thumbs.manifest.json`・`public/` の外）。
// `localize-spot-images.mjs` も写真を置いたあとにこれを呼ぶ
//
// **本番のビルド（`scripts/prepare-static-build.js`）が `next build` の前に既定の形で流す。**
// だから写真を足した PR がサムネを忘れても、デプロイで作られて配られる（作れなかった回は
// `thumbUrl` が出ないだけ＝アプリは元の写真に戻る）。手元で作ってコミットしておけば、
// デプロイのたびに作り直す手間（と時間）が要らない。
//
// 外部への通信はしない（手元の `public/images/spots/*.jpg` から縮めるだけ）。

import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, "..");

/** 元の写真の置き場 */
export const SRC_DIR = path.join(ROOT, "public", "images", "spots");
/** サムネの置き場（元の置き場の下の `thumb/`）。`lib/data/spotThumbs.ts` の `SPOT_THUMB_DIR` と同じ */
export const THUMB_DIR_NAME = "thumb";
export const THUMB_DIR = path.join(SRC_DIR, THUMB_DIR_NAME);
/** 短い辺の長さ（px）。長い辺は縦横比のまま（切り抜かない） */
export const THUMB_SHORT_SIDE = 240;
export const THUMB_QUALITY = 70;

/** 札用の版（コミットしない）の置き場・大きさ・控え。`lib/utils/spotThumbPath.ts` の `SPOT_CARD_DIR` と同じ */
export const CARD_DIR_NAME = "card";
export const CARD_DIR = path.join(SRC_DIR, CARD_DIR_NAME);
export const CARD_SHORT_SIDE = 480;
export const CARD_QUALITY = 45;
/** AVIF に掛ける手間（0〜9）。1 にしても 1KB しか縮まないのに、作る時間は3倍近くなる（2026-12-26 実測） */
const AVIF_EFFORT = 0;

/**
 * 元の寸法から、サムネの寸法。**短い辺を `short` に**し、長い辺は縦横比のまま（四捨五入）。
 * 元が既に小さければ引き伸ばさない（元の寸法のまま）
 */
export function thumbSizeFor(width, height, short = THUMB_SHORT_SIDE) {
    const min = Math.min(width, height);
    if (!(min > short)) return { width, height };
    const scale = short / min;
    return width <= height
        ? { width: short, height: Math.max(1, Math.round(height * scale)) }
        : { width: Math.max(1, Math.round(width * scale)), height: short };
}

/** 画像の向きを直したあとの寸法（EXIF の向き 5〜8 は縦横が入れ替わる） */
async function orientedSize(input) {
    const m = await sharp(input).metadata();
    return (m.orientation ?? 1) >= 5 ? { width: m.height, height: m.width } : { width: m.width, height: m.height };
}

/** 1枚のサムネを作る（Buffer かファイルのパス → JPEG の Buffer と寸法） */
export async function makeSpotThumb(input, { short = THUMB_SHORT_SIDE, quality = THUMB_QUALITY, format = "jpg" } = {}) {
    const src = await orientedSize(input);
    const size = thumbSizeFor(src.width, src.height, short);
    const encode = (p) => format === "avif"
        ? p.avif({ quality, effort: AVIF_EFFORT })
        : p.jpeg({ quality, progressive: true, mozjpeg: true });
    const { data, info } = await encode(sharp(input)
        .rotate()
        // 寸法は自分で決めた値を渡す（sharp の丸めに任せない＝テストと見張りが同じ式で数えられる）
        .resize({ width: size.width, height: size.height, fit: "fill" }))
        .toBuffer({ resolveWithObject: true });
    return { data, width: info.width, height: info.height };
}

function listImages(dir, ext = ".jpg") {
    try {
        return fs.readdirSync(dir).filter((n) => n.endsWith(ext) && fs.statSync(path.join(dir, n)).isFile()).sort();
    } catch {
        return [];
    }
}

/**
 * **どの元から作ったか**の控え（サムネの名前 → 元の SHA-1）。`public/` の外に置く（配らない）。
 * 寸法だけでは「同じ 3:2 の別の写真に差し替えた」を見分けられない——`localize-spot-images.mjs` は
 * いつも横 960px で書くので、差し替えても寸法が同じことが多い。古いサムネのまま出すと、
 * 丸の写真と、フィードの作者・ライセンス（新しい写真のもの）が食い違う
 */
export const MANIFEST_PATH = path.join(ROOT, "scripts", "spot-thumbs.manifest.json");
/** 札用の版の控え。版と一緒に持ち越すので、これもコミットしない（`.gitignore`） */
export const CARD_MANIFEST_PATH = path.join(ROOT, "scripts", "spot-cards.manifest.json");

export function sha1Of(file) {
    return crypto.createHash("sha1").update(fs.readFileSync(file)).digest("hex");
}

function readManifest(file) {
    try {
        const json = JSON.parse(fs.readFileSync(file, "utf8"));
        return json && typeof json === "object" && !Array.isArray(json) ? json : {};
    } catch {
        return {};
    }
}

/** 名前順・1行1件（差分と取り込みのぶつかりを小さくする） */
function writeManifest(file, manifest) {
    const sorted = Object.fromEntries(Object.keys(manifest).sort().map((k) => [k, manifest[k]]));
    const text = JSON.stringify(sorted, null, 1) + "\n";
    let before = null;
    try { before = fs.readFileSync(file, "utf8"); } catch { /* 無い */ }
    if (before !== text) fs.writeFileSync(file, text);
}

/** 書いて名前を付け替える。途中で落ちても `.tmp-` を残さない（在る＝使える、を守る） */
function writeAtomic(file, data) {
    const tmp = `${file}.tmp-${process.pid}`;
    try {
        fs.writeFileSync(tmp, data);
        fs.renameSync(tmp, file);
    } finally {
        fs.rmSync(tmp, { force: true });
    }
}

/**
 * 置き場を揃える。
 *
 *   既定      無い・元が変わった（SHA-1 が控えと違う）サムネを作り、**元の無いサムネは消す**。控えを書き直す
 *   force     全部作り直す
 *   check     何も書かずに数える（無い `missing`・元が変わった `stale`・元の無い `orphans`）
 *
 * 控え（`manifestPath`）は既定の置き場のときだけ `MANIFEST_PATH`。別の置き場（テスト）では
 * そのサムネの置き場の中の `manifest.json`
 */
export async function syncSpotThumbs({
    srcDir = SRC_DIR,
    thumbDir = path.join(srcDir, THUMB_DIR_NAME),
    manifestPath = srcDir === SRC_DIR ? MANIFEST_PATH : path.join(thumbDir, "manifest.json"),
    force = false,
    check = false,
    short = THUMB_SHORT_SIDE,
    quality = THUMB_QUALITY,
    format = "jpg",
} = {}) {
    const result = { total: 0, created: [], removed: [], failed: [], missing: [], stale: [], orphans: [] };
    const sources = listImages(srcDir);
    result.total = sources.length;
    /** 置く名前（元の名前の拡張子だけ替える） */
    const outName = (name) => name.replace(/\.jpg$/, `.${format}`);
    const outSet = new Set(sources.map(outName));
    result.orphans = listImages(thumbDir, `.${format}`).filter((n) => !outSet.has(n));
    // 札用の版は、大きさ・品質・形式も控えに入れる。Actions のキャッシュが古い設定の版を持ち越しても作り直せる
    // （サムネの控えはコミット済みなので、形を変えない）
    const stampOf = (sha) => format === "jpg" ? sha : `${sha}:${short}:${format}${quality}`;
    const manifest = readManifest(manifestPath);
    const next = {};
    if (!check) fs.mkdirSync(thumbDir, { recursive: true });
    const one = async (name) => {
        const srcPath = path.join(srcDir, name);
        const thumbPath = path.join(thumbDir, outName(name));
        try {
            const stamp = stampOf(sha1Of(srcPath));
            let reason = force ? "force" : null;
            if (!reason && !fs.existsSync(thumbPath)) reason = "missing";
            if (!reason && manifest[name] !== stamp) reason = "stale";
            if (check) {
                if (reason === "missing") result.missing.push(name);
                if (reason === "stale") result.stale.push(name);
                return;
            }
            if (reason) {
                writeAtomic(thumbPath, (await makeSpotThumb(srcPath, { short, quality, format })).data);
                result.created.push(name);
            }
            next[name] = stamp;
        } catch (e) {
            result.failed.push(`${name}: ${e instanceof Error ? e.message : String(e)}`);
            // 作れなかったら古いサムネも残さない（フィードは在るかだけを見る＝古い写真の丸を出さない）
            if (!check) fs.rmSync(thumbPath, { force: true });
        }
    };
    // 札用の版は約1万枚。1枚ずつだと長いので、コアの数だけ並べる（どの順に終わっても、出す一覧は名前順に直す）
    const queue = sources.values();
    await Promise.all(Array.from({ length: Math.max(1, os.availableParallelism()) }, async () => {
        for (const name of queue) await one(name);
    }));
    for (const list of [result.created, result.missing, result.stale, result.failed]) list.sort();
    if (!check) {
        // 元の無いサムネは消す（元を消した・名前を変えた）。配っても誰も指さないが、残すと溜まる
        for (const name of result.orphans) {
            fs.rmSync(path.join(thumbDir, name), { force: true });
            result.removed.push(name);
        }
        writeManifest(manifestPath, next);
    }
    return result;
}

async function main() {
    const force = process.argv.includes("--force");
    const check = process.argv.includes("--check");
    const r = await syncSpotThumbs({ force, check });
    if (check) {
        const bad = r.missing.length + r.stale.length + r.orphans.length;
        console.log(`[spot-thumbs] 元 ${r.total} 枚・無い ${r.missing.length}・元が変わった ${r.stale.length}・元の無いサムネ ${r.orphans.length}`);
        for (const n of r.missing) console.log(`  無い: ${n}`);
        for (const n of r.stale) console.log(`  元が変わった: ${n}`);
        for (const n of r.orphans) console.log(`  元が無い: thumb/${n}`);
        if (bad > 0) console.log("  → node scripts/spot-thumbs.mjs で揃う（本番のビルドも同じことをする）");
        process.exit(bad > 0 || r.failed.length > 0 ? 1 : 0);
    }
    // 札用の版（コミットしない）
    const cards = await syncSpotThumbs({
        thumbDir: CARD_DIR, manifestPath: CARD_MANIFEST_PATH, short: CARD_SHORT_SIDE, quality: CARD_QUALITY, format: "avif", force,
    });
    console.log(`[spot-thumbs] 札用: 作った ${cards.created.length}・消した ${cards.removed.length}・作れなかった ${cards.failed.length}`);
    for (const f of cards.failed) console.log(`  札用を作れなかった: ${f}`);
    console.log(`[spot-thumbs] 元 ${r.total} 枚・作った ${r.created.length}・消した ${r.removed.length}・作れなかった ${r.failed.length}`);
    for (const f of r.failed) console.log(`  作れなかった: ${f}`);
    process.exit(r.failed.length > 0 || cards.failed.length > 0 ? 1 : 0);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
    main().catch((e) => { console.error(e); process.exit(1); });
}
