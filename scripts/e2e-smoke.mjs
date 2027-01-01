// デプロイ前のブラウザ・スモークテスト。
// jsdom では検知できない「見た目は正常なのにタップが効かない」系の回帰
// （不可視オーバーレイ・ハイドレーション失敗・チャンク欠落・エンジン固有の実行時例外）を、
// ビルド済み out/ を実ブラウザで開いて実際にタップして検証する。
// 1つでも失敗すると exit 1 になり、デプロイが止まる。
//
// エンジンは SMOKE_ENGINES 環境変数で指定（既定 "chromium"）。
// CI では "chromium,webkit" を指定し、Chromium だけでなく WebKit(Safari エンジン)でも
// タップ可能なことを保証する（iOS Safari 固有の「見た目正常だが全無反応」を捕捉するため）。

import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium, webkit } from "playwright-core";
import { stubImageFor } from "./lib/smokeStubImages.mjs";
import { heroKeys } from "./lib/smokeHero.mjs";
import { gotoSettled } from "./lib/smokeGoto.mjs";
import deploy from "./deploy-static-site.js";

const { isSegmentPrefetchFile } = deploy;

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.resolve(__dirname, "..", "out");
// 同意の版（`lib/utils/legalConsent.ts` の LEGAL_CONSENT_VERSION）。版を上げても、ここを書き直さずに済むように読む
// （2026-11-25: 版を 2 に上げたとき、ここが "1" のままで同意の画面が全部の頁を覆い、本番のデプロイが止まった）
const LEGAL_CONSENT_VERSION = (() => {
    const src = fs.readFileSync(path.resolve(__dirname, "..", "lib", "utils", "legalConsent.ts"), "utf8");
    const m = src.match(/export const LEGAL_CONSENT_VERSION = (\d+);/);
    if (!m) throw new Error("LEGAL_CONSENT_VERSION を lib/utils/legalConsent.ts から読めませんでした");
    return m[1];
})();
// `SMOKE_EXTERNAL_PORT` … 既に立っているサーバー（`next dev`）を見る手元の確認用。out/ は配信しない（CI では使わない）
const EXTERNAL_PORT = process.env.SMOKE_EXTERNAL_PORT ? Number(process.env.SMOKE_EXTERNAL_PORT) : 0;
// ふさがっていたら `serveOut` が次の空き番号へ移す（同じ機械で検査を2本流すと取り合って落ちた・2026-12-22）
let PORT = EXTERNAL_PORT || 4173;

const BROWSER_TYPES = { chromium, webkit };
const ENGINES = (process.env.SMOKE_ENGINES || "chromium")
    .split(",").map((s) => s.trim()).filter(Boolean);

const MIME = {
    ".html": "text/html; charset=utf-8",
    ".js": "text/javascript",
    ".css": "text/css",
    ".json": "application/json",
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".svg": "image/svg+xml",
    ".webp": "image/webp",
    ".ico": "image/x-icon",
    ".txt": "text/plain",
    ".xml": "application/xml",
    ".webmanifest": "application/manifest+json",
};

// out/ を配信する最小サーバー（/foo → foo.html の解決つき）
function serveOut() {
    return new Promise((resolve, reject) => {
        const server = http.createServer((req, res) => {
            try {
                const urlPath = decodeURIComponent(new URL(req.url, "http://x").pathname);
                let file = path.join(OUT, urlPath);
                if (urlPath.endsWith("/")) file = path.join(file, "index.html");
                if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) {
                    if (fs.existsSync(`${file}.html`)) file = `${file}.html`;
                    else if (fs.existsSync(path.join(file, "index.html"))) file = path.join(file, "index.html");
                }
                // 先読みだけが読む `__next.*.txt` は本番に上げない（`deploy-static-site.js` の `isSegmentPrefetchFile`）ので、ここでも無い形で通す
                if (!fs.existsSync(file) || fs.statSync(file).isDirectory() || isSegmentPrefetchFile(urlPath)) {
                    res.writeHead(404); res.end("not found"); return;
                }
                res.writeHead(200, { "Content-Type": MIME[path.extname(file)] ?? "application/octet-stream" });
                fs.createReadStream(file).pipe(res);
            } catch {
                res.writeHead(500); res.end();
            }
        });
        const last = PORT + 20;
        server.on("error", (e) => {
            if (e.code !== "EADDRINUSE" || PORT >= last) { reject(e); return; }
            PORT += 1;
            server.listen(PORT);
        });
        server.once("listening", () => resolve(server));
        server.listen(PORT);
    });
}

function resolveChromium() {
    // ローカル/サンドボックス（プリインストール） → CI（npx playwright install）
    const candidates = ["/opt/pw-browsers/chromium", process.env.CHROMIUM_PATH].filter(Boolean);
    for (const c of candidates) if (fs.existsSync(c)) return c;
    return undefined; // playwright-core が自身の既定解決を試みる（CI では playwright install 済み）
}

/**
 * 🔴 **Service Worker の資産キャッシュに、2デプロイぶんが収まるか。**
 *
 * `public/sw.js` は `_next/static/**` を**キャッシュ優先**で控えるが、
 * `MAX_ASSET_ENTRIES` を超えると古い順に捨てる。`CACHE_VERSION` は固定で
 * `activate` が消すのは別のキャッシュ名だけなので、デプロイをまたぐと
 * **旧版と新版が同居する**——収まらないと**同じ版の資産どうしで
 * 追い出し合って**キャッシュがほとんど効かなくなる（毎回の再訪で JS を
 * 落とし直す）。**例外にはならないので、誰も気づかない。**
 *
 * 実測（2026-09-22・本番と同じ環境変数のビルド）: 公開ページだけで 30本、
 * ログインが要る10画面まで入れて **48本**。上限 150 に対して
 * 2デプロイ＝96、3デプロイ＝144。
 *
 * ここでは**スモークが回ったページ**の異なりを数え、**上限の半分**を
 * 超えたら落とす（＝2デプロイぶんが収まらなくなる手前）。
 * スモークは全画面を回らないので、実際の数はこれより多い——だから
 * 「半分」という余裕のある線で見る。
 */
/**
 * **数え方は `public/sw.js` の実物から読む**（2026-10-21）。
 *
 * SW は字のファイル（woff2）を控えない（`isWebFont`）。以前はその判定の
 * 写し（正規表現）をここに持っていたが、写しは片方だけ直されてずれる
 * （実際に main は SW 側の直しを欠いたまま出ようとして、ここで止まった）。
 * sw.js を読み込んで、SW が資産キャッシュに入れる判定（`isImmutableAsset`）と
 * 上限（`MAX_ASSET_ENTRIES`）をそのまま使う。
 */
function loadSwAssetRule() {
    const src = fs.readFileSync(path.resolve(__dirname, "..", "public", "sw.js"), "utf8");
    const self_ = { addEventListener() {}, location: { origin: `http://localhost:${PORT}` } };
    return new Function("self", `${src}\nreturn { isImmutableAsset, MAX_ASSET_ENTRIES };`)(self_);
}
const swAssetRule = loadSwAssetRule();
/** このエンジンで要求され、SW が資産キャッシュに控える `/_next/static/**` の異なり */
const staticAssets = new Set();
/** 要求されたが SW が控えないもの（字のファイル）の異なり。内訳の報告用 */
const skippedStaticAssets = new Set();
function watchStaticAssets(ctx) {
    ctx.on("request", (req) => {
        try {
            const u = new URL(req.url());
            if ((u.hostname === "localhost" || u.hostname === "127.0.0.1") && u.pathname.startsWith("/_next/static/")) {
                if (swAssetRule.isImmutableAsset(u)) staticAssets.add(u.pathname);
                else skippedStaticAssets.add(u.pathname);
            }
        } catch { /* 相対でない URL は無視 */ }
    });
}
/** 内訳（js / css / その他）。落ちたときに何が増えたか分かるように */
function breakdownOf(set) {
    const n = { js: 0, css: 0, other: 0 };
    for (const p of set) {
        if (p.endsWith(".js")) n.js++;
        else if (p.endsWith(".css")) n.css++;
        else n.other++;
    }
    return `js ${n.js}・css ${n.css}・その他 ${n.other}`;
}

const failures = [];
function check(name, ok, detail = "") {
    if (ok) console.log(`  ✅ ${name}`);
    else { console.error(`  ❌ ${name}${detail ? ` — ${detail}` : ""}`); failures.push(name); }
}

async function sealContext(ctx) {
    // **Service Worker を登録させない。**
    //
    // 登録されると2ページ目以降の画像要求を SW が仲介し、**その fetch は
    // Playwright の route を通らない**ので密閉を破って実ネットワークへ出る
    // （そして失敗する）。実測でこれが「集約ページ: 写真が並ぶ」を落として
    // いた。
    //
    // **`serviceWorkers: "block"` だけに頼らない。** あちらは
    // playwright-core の中でプロトコルの検証にしか現れず、**エンジンごとに
    // 効くかを確かめられない**（この環境に WebKit が無い）。本番は
    // chromium と webkit の両方を回すので、**どのエンジンでも同じになる
    // 形**——登録の口そのものを塞ぐ——を主にする。
    await ctx.addInitScript(() => {
        try {
            const sw = navigator.serviceWorker;
            if (sw) {
                Object.defineProperty(sw, "register", {
                    configurable: true,
                    value: () => Promise.reject(new Error("smoke: service worker disabled")),
                });
            }
        } catch { /* 触れない環境ならそのまま */ }
    });
    return ctx.route("**/*", (route) => {
        const host = new URL(route.request().url()).hostname;
        if (host === "localhost" || host === "127.0.0.1") return route.continue();
        if (route.request().resourceType() === "image") {
            return route.fulfill({ status: 200, ...stubImageFor(route.request().url()) });
        }
        return route.abort();
    });
}

// スモークは外部リクエスト（API/CDN）を route.abort() で遮断する密閉型。
// その遮断は WebKit では pageerror（"Load failed" / "access control checks" 等）として
// 表面化し、Chromium では console の net::ERR_FAILED になる——いずれも本番では成功する
// 通信であり、アプリのバグではない。ゲート判定ではこれらの「想定内ネットワーク雑音」を除外し、
// 本物の JS 例外（水和クラッシュ等）だけで失敗させる。
function isExpectedNetworkNoise(msg) {
    return /access control checks|Load failed|Access-Control-Allow-Origin|Failed to load resource|ERR_FAILED|ERR_ABORTED|net::|execute-api|amazonaws|cloudfront|写真取得エラー/i.test(String(msg));
}

// ページの実行時例外・console.error を集める（エンジン固有の実行時例外を診断するため）。
function attachDiagnostics(page) {
    const bag = { pageErrors: [], consoleErrors: [] };
    page.on("pageerror", (e) => bag.pageErrors.push(String(e.message ?? e)));
    page.on("console", (msg) => { if (msg.type() === "error") bag.consoleErrors.push(msg.text()); });
    return bag;
}
function reportDiagnostics(label, bag) {
    // 失敗診断用に、拾った例外・エラーを必ず出力する（成功時も参考として）。
    for (const e of bag.pageErrors) console.log(`     ⚠️ [${label}] pageerror: ${e}`);
    for (const e of bag.consoleErrors.slice(0, 5)) console.log(`     ⚠️ [${label}] console.error: ${e}`);
}

// タッチ context では tap、非タッチ（デスクトップ）context では click にフォールバック
async function tapOrClick(page, sel, opts) {
    try {
        return await page.tap(sel, opts);
    } catch (e) {
        if (String(e.message).includes("does not support tap")) return page.click(sel, opts);
        throw e;
    }
}

// React のハイドレーション完了を待つ（メニューボタンに React のハンドラが
// 付くまでポーリング）。false のままなら JS が走っていない（実行時例外など）。
async function waitForHydration(page, timeoutMs = 20000) {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
        const ready = await page.evaluate(() => {
            const btn = document.querySelector('[data-e2e="menu-toggle"]');
            if (!btn) return false;
            return Object.keys(btn).some((k) => k.startsWith("__reactProps"));
        }).catch(() => false);
        if (ready) return true;
        await page.waitForTimeout(250);
    }
    return false;
}

async function expectMenuWorks(page, label) {
    // ハンバーガーの中心を実際に覆っている要素を検査（不可視オーバーレイ検知）
    const cover = await page.evaluate(() => {
        const btn = document.querySelector('[data-e2e="menu-toggle"]');
        if (!btn) return "no-button";
        const r = btn.getBoundingClientRect();
        const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
        if (!top) return "nothing";
        return btn === top || btn.contains(top) || top.contains(btn) ? "ok" : `covered-by:${top.tagName}.${String(top.className).slice(0, 60)}`;
    });
    check(`${label}: メニューボタンが覆われていない`, cover === "ok", cover);

    // タップ→開くをリトライ（遅い環境での水和待ちを吸収。真に死んでいる時だけ失敗する）
    let opened = false;
    let lastErr = "";
    const deadline = Date.now() + 20000;
    while (!opened && Date.now() < deadline) {
        lastErr = await tapOrClick(page, '[data-e2e="menu-toggle"]', { timeout: 3000 }).then(() => "").catch((e) => e.message.replace(/\n/g, " | "));
        opened = await page.waitForSelector('#site-menu[role="dialog"]', { timeout: 1500 }).then(() => true).catch(() => false);
        if (!opened) await page.waitForTimeout(500);
    }
    check(`${label}: タップでメニューが開く`, opened, lastErr);
    if (opened) {
        await tapOrClick(page, '[data-e2e="menu-toggle"]').catch(() => {});
        const closed = await page.waitForSelector('#site-menu', { state: "detached", timeout: 5000 }).then(() => true).catch(() => false);
        check(`${label}: メニューが閉じる`, closed);
    }
}

/** 頁の戻る（ホームへ）が、ほかの物に覆われずに押せる */
async function expectBackPressable(page, label, backSelector) {
    // 一覧から来たときは、写真が広がる動き（View Transitions・`lib/utils/photoZoom.ts`）の間、
    // 当たりは頁の根（<html>）に向く。動き終わってから当たりを見る（動きは 380ms）
    await page.waitForFunction(
        () => !document.getAnimations().some((a) => String(a.effect?.pseudoElement ?? "").startsWith("::view-transition")),
        null, { timeout: 3000 },
    ).catch(() => {});
    const covered = await page.evaluate((sel) => {
        const back = document.querySelector(sel);
        if (!back) return "no-back";
        const b = back.getBoundingClientRect();
        const top = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2);
        return top && (back === top || back.contains(top)) ? "ok" : `covered-by:${top?.tagName}`;
    }, backSelector);
    check(`${label}: 戻るが押せる`, covered === "ok", covered);
}

// 1エンジン分の検査一式（モバイル context + デスクトップ context）。
async function runChecks(browser, eng) {
    // ── モバイル（タッチ）context ──
    // **Service Worker は止める。** 登録されると2ページ目以降の画像要求を
    // SW が仲介し、**その fetch は Playwright の route を通らない**ので
    // 密閉を破って実ネットワークへ出る（そして失敗する）。実測でこれが
    // 「集約ページ: 写真が並ぶ」を落としていた。SW 自体は
    // `public/sw.js` のテストが別に見ている
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, serviceWorkers: "block" });
    // 外部リクエストを遮断して密閉型にする（画像だけは 1x1 PNG で返す）。
    await sealContext(ctx);
    watchStaticAssets(ctx);
    const page = await ctx.newPage();
    const bag = attachDiagnostics(page);

    console.log(`\n[${eng}][1] ホーム（モバイル・タッチ）`);
    await gotoSettled(page, `http://localhost:${PORT}/`);
    const hydrated = await waitForHydration(page);
    check(`[${eng}] Reactがハイドレーションを完了する`, hydrated);
    if (!hydrated) reportDiagnostics(`${eng}/home`, bag); // 無反応の主因診断

    // **Service Worker が止まっていることを、ここで名指しで確かめる。**
    //
    // 止まっていないと、SW が2ページ目以降の画像要求を仲介して**密閉を破り**、
    // 集約ページ・写真ページの「写真が並ぶ」が `img=0` で落ちる
    // ——原因が画像に見えて、実は SW という分かりにくい形になる（実際に踏んだ）。
    // **止め方が効かないエンジンがあっても、ここで名指しで落ちる**ので
    // 次に読む人が迷わない（WebKit は手元に無く、確かめられていない）。
    const swCount = await page.evaluate(async () => {
        try {
            if (!navigator.serviceWorker?.getRegistrations) return 0;
            return (await navigator.serviceWorker.getRegistrations()).length;
        } catch { return 0; }
    });
    check(`[${eng}] Service Worker が登録されていない（密閉が破れていない）`, swCount === 0, `登録=${swCount}`);
    await expectMenuWorks(page, `[${eng}] 初期表示`);

    // 言語切替のチェックは置かない。切替UI（LocaleToggle）は R-1 で削除済みで、
    // 「見えたら押す」形の旧チェックは一度も走らない死んだ分岐になっていた。

    // 一覧タップで個別ページへ直接遷移する
    const firstPhoto = page.locator("a[data-photo-id]").first();
    if (await firstPhoto.isVisible().catch(() => false)) {
        const pid = await firstPhoto.getAttribute("data-photo-id");
        await firstPhoto.tap().catch(() => {});
        const navigated = await page.waitForURL(/\/photo\//, { timeout: 10000 }).then(() => true).catch(() => false);
        check(`[${eng}] 一覧タップで個別ページに遷移する`, navigated, page.url());
        if (navigated) {
            const h1 = await page.waitForSelector("h1", { timeout: 8000 }).then(() => true).catch(() => false);
            // 落ちたら**どの写真で・見出しがどうなっているか**を出す。2026-10-17 の
            // 本番の停止ではログに写真の id も URL も残らず、公開 API と突き合わせて
            // 「題の無い写真の空の <h1>（高さ0で「見えない」）」と突き止めるまで要った
            let h1Detail = "";
            if (!h1) {
                const found = await page.evaluate(() => [...document.querySelectorAll("h1")].map((el) => {
                    const r = el.getBoundingClientRect();
                    return `${JSON.stringify((el.textContent ?? "").slice(0, 60))} ${Math.round(r.width)}x${Math.round(r.height)}`;
                })).catch(() => []);
                h1Detail = `url=${page.url()} 写真=${pid} h1=${found.length}件${found.length ? ` [${found.join(", ")}]` : ""}`;
            }
            check(`[${eng}] 個別ページが表示される`, h1, h1Detail);
            // 写真の頁はスマホでも上の帯を出す（2026-12-26）。「戻る」とメニューの両方を見る
            await expectBackPressable(page, `[${eng}] 個別ページ`, "[data-testid='photo-top-bar'] a[href='/']");
            await expectMenuWorks(page, `[${eng}] 個別ページ`);
        }

        // ビルド前の新着写真フォールバック: /?photo=<id> でモーダルが開く
        await gotoSettled(page, `http://localhost:${PORT}/?photo=${encodeURIComponent(pid ?? "")}`);
        await waitForHydration(page);
        const modal = await page.waitForSelector('[role="dialog"][aria-modal="true"]', { timeout: 10000 }).then(() => true).catch(() => false);
        check(`[${eng}] ?photo= フォールバックでモーダルが開く`, modal);
        if (modal) {
            // 開いている間は URL に残っていること。消えていると、再読込・
            // ブックマーク・アドレスバーのコピーのどれでも写真に戻れない。
            await page.waitForTimeout(500);
            check(`[${eng}] モーダル表示中は URL に ?photo= が残る`,
                page.url().includes(`photo=${encodeURIComponent(pid ?? "")}`));

            // **ビューアの中の画像を見る。** ここは**原寸（`src` / `srcAvif`＝`_lg`）を
            // 要求する、このサイトで唯一の場所**で、ほかの画面は全部サムネ
            // （`thumbSrc` / `thumbAvif`）しか出さない。つまり原寸の経路だけが
            // 壊れる回帰——ビューアへ渡す props から `src` が落ちる、
            // `publicImageUrl` を通し忘れる、`<picture>` の組み方を崩す——は
            // **この判定が無い限りスモークを素通りする**。実際このブロックは
            // 「モーダルが開く・URL が残る・閉じる」しか見ておらず、
            // **中身が「写真を読み込めませんでした」でも全部緑**だった（変異で確認）。
            //
            // 見るのは2つだけ:
            //   (a) `ModalImage` の失敗表示（`imageError`）が出ていないこと
            //   (b) 主役の1枚が**水和後に実際に復号できている**こと
            //       （`complete && naturalWidth > 0`）
            //
            // **`img > 0` では見たことにならない。** ビューアにはアバターと
            // 次の写真のサムネも居るので、`data-e2e="viewer-image"` で名指しする。
            //
            // **AVIF が選ばれたかは見ない。** 派生を持たないビルド
            // （コミット済みの `photos.json`）では `<source>` がそもそも出ず、
            // エンジンによって候補の選び方も違う。どちらでも成り立つ
            // 「1枚が復号できている」だけを縛る。
            const viewer = await page.evaluate(async () => {
                const dlg = document.querySelector('[role="dialog"][aria-modal="true"]');
                if (!dlg) return { dialog: false };
                // 復号は非同期なので、決着（complete）まで少し待つ
                const deadline = Date.now() + 8000;
                let img = null;
                while (Date.now() < deadline) {
                    img = dlg.querySelector('[data-e2e="viewer-image"]');
                    if (img?.complete) break;
                    if ((dlg.textContent ?? "").includes("写真を読み込めませんでした")) break;
                    await new Promise((r) => setTimeout(r, 150));
                }
                return {
                    dialog: true,
                    errorShown: (dlg.textContent ?? "").includes("写真を読み込めませんでした"),
                    found: !!img,
                    complete: img?.complete ?? false,
                    naturalWidth: img?.naturalWidth ?? 0,
                    currentSrc: img?.currentSrc ?? "",
                };
            });
            check(`[${eng}] ビューア: 「写真を読み込めませんでした」が出ていない`,
                !viewer.errorShown, viewer.currentSrc);
            check(`[${eng}] ビューア: 原寸の写真が出る`,
                viewer.found && viewer.complete && viewer.naturalWidth > 0,
                `found=${viewer.found} complete=${viewer.complete} naturalWidth=${viewer.naturalWidth} src=${viewer.currentSrc}`);

            let closed = false;
            for (let k = 0; k < 5 && !closed; k++) {
                await page.keyboard.press("Escape");
                closed = await page.waitForSelector('[role="dialog"][aria-modal="true"]', { state: "detached", timeout: 2000 }).then(() => true).catch(() => false);
            }
            check(`[${eng}] 写真モーダルが閉じる`, closed);
            if (closed) {
                await page.waitForTimeout(400);
                check(`[${eng}] 閉じると URL から ?photo= が消える`, !page.url().includes("photo="));

                // 同じ写真をもう一度開けること。
                // 「閉じた覚え」を解除し忘れると、2回目が無反応になる
                // （静的ページの無い新着写真にとっては唯一の閲覧手段）。
                await gotoSettled(page, `http://localhost:${PORT}/?photo=${encodeURIComponent(pid ?? "")}`);
                await waitForHydration(page);
                const reopened = await page.waitForSelector('[role="dialog"][aria-modal="true"]', { timeout: 10000 }).then(() => true).catch(() => false);
                check(`[${eng}] 同じ写真をもう一度開ける`, reopened);
                if (reopened) {
                    for (let k = 0; k < 5; k++) {
                        await page.keyboard.press("Escape");
                        if (await page.waitForSelector('[role="dialog"][aria-modal="true"]', { state: "detached", timeout: 1500 }).then(() => true).catch(() => false)) break;
                    }
                }
            }
        }
        await expectMenuWorks(page, `[${eng}] モーダル閉止後`);
    }

    // プロフィールページ: 写真が並び、札があれば切り替わる
    const profiles = fs.existsSync(path.join(OUT, "users"))
        // "_none.html" はユーザー0人のビルドを通すための空枠
        // （lib/server/staticParams.ts の EMPTY_PARAM_PLACEHOLDER）。
        // 実在ページとして開くとタブ検査が空振りするので除く。
        ? fs.readdirSync(path.join(OUT, "users")).filter((f) => f.endsWith(".html") && f !== "_none.html")
        : [];
    if (profiles.length > 0) {
        console.log(`\n[${eng}][2] プロフィール`);
        await gotoSettled(page, `http://localhost:${PORT}/users/${profiles[0].replace(/\.html$/, "")}`);
        check(`[${eng}] プロフィール: ハイドレーション完了`, await waitForHydration(page));
        const clicked = await page.evaluate(() => {
            const tabs = [...document.querySelectorAll("button[data-profile-tab][aria-selected]")];
            const inactive = tabs.find((t) => t.getAttribute("aria-selected") === "false");
            if (!inactive) return null;
            inactive.setAttribute("data-e2e-tab", "1");
            inactive.click();
            return true;
        });
        // いいねの付いた写真が無い人の頁は札が1つだけで、行ごと出さない（コミット済みの photos.json がこの形）。
        // その時も写真は並ぶ
        const gridShown = await page.locator("[data-testid=profile-grid] a[href^='/photo/']").count() > 0;
        check(`[${eng}] プロフィールに写真が並ぶ`, gridShown);
        // 写真にいいねがある回（本番の形を再現するビルド）では、札が出ていないと失敗にする（黙って飛ばさない）
        // 人気の札は公開13枚以上、いいね付き3枚以上で出る（`popularForProfile`）
        const uid = profiles[0].replace(/\.html$/, "");
        const built = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "app", "data", "photos.json"), "utf8")).filter((p) => p.userId === uid);
        if (built.length >= 13 && built.filter((p) => p.likes > 0).length >= 3) check(`[${eng}] プロフィールに押せる札がある`, !!clicked);
        if (clicked) {
            const switched = await page.waitForFunction(
                () => document.querySelector('[data-e2e-tab]')?.getAttribute("aria-selected") === "true",
                undefined, { timeout: 4000 },
            ).then(() => true).catch(() => false);
            check(`[${eng}] プロフィールのタブが切り替わる`, switched);
        }
        const ownerOnly = await page.locator('[data-profile-tab="map"], [data-profile-tab="shelf"], a[href^="/users/trip"]').count();
        check(`[${eng}] プロフィール: 人に旅の棚とマップを見せない`, ownerOnly === 0, `${ownerOnly}件`);
        await expectBackPressable(page, `[${eng}] プロフィール`, "[data-testid='profile-top-bar'] a[href='/']");
        await expectMenuWorks(page, `[${eng}] プロフィール`);
    }

    // 撮影地マップ（`/map`）。**このスモークが一度も開いていなかった**のに、
    // 台帳には実在の不具合が記録されている画面——`2922526f` で
    // 「**地図が固定ヘッダーを覆い、メニューボタンが見えないまま押せた**」を
    // 直している（当時の Leaflet のペインがページ全体の重なり順に出ていた）。
    // `expectMenuWorks` は覆いを `elementFromPoint` で見るので、まさに
    // その形を捕まえる。
    //
    // **ピンの有無は見ない。** 座標を持つ写真はビルドのデータ次第で
    // （手元は0件・本番は16件）、どちらでも成り立つことだけ見る。
    if (fs.existsSync(path.join(OUT, "map.html"))) {
        console.log(`\n[${eng}][3] 撮影地マップ`);
        // **頁を離れる途中でチャンクが打ち切られても、移動は読み直しに割り込まれない**（2026-11-20）。
        // WebKit は別の頁へ移るとき読み込み中の script に error を出し、`AssetRecovery`・`layout.tsx` の見張りが
        // それで `location.reload()` して、移動を割り込んで元の頁へ戻していた（Deploy Site run 44815049595 の2回目は
        // プロフィールから `/map` へ移る途中にこれで落ちた）。読み込み中のチャンクを1本わざと作って、そのまま移る。
        // `gotoSettled` は割り込みを1回だけ行き直して隠すので、ここは行き直さない形（`retryInterrupted: false`）で見る
        {
            const SLOW = "/_next/static/chunks/__smoke-slow-chunk.js";
            await page.route(`**${SLOW}`, (r) => { setTimeout(() => r.fulfill({ status: 200, contentType: "text/javascript", body: "" }).catch(() => {}), 5000); });
            await page.evaluate((src) => { const s = document.createElement("script"); s.src = src; document.head.appendChild(s); }, SLOW);
            const left = await gotoSettled(page, `http://localhost:${PORT}/map`, { waitUntil: "domcontentloaded" }, { retryInterrupted: false }).then(() => "ok", (e) => String(e?.message ?? e).split("\n")[0]);
            check(`[${eng}] 読み込み中のチャンクを残して移っても、読み直しに割り込まれず /map に着く`, left === "ok" && new URL(page.url()).pathname === "/map", `${left} → ${page.url()}`);
            await page.unroute(`**${SLOW}`);
        }
        await gotoSettled(page, `http://localhost:${PORT}/map`);
        check(`[${eng}] 地図: ハイドレーション完了`, await waitForHydration(page));
        const m = await page.evaluate(() => ({
            h1: document.querySelector("h1")?.textContent?.trim() ?? "",
            // 地図の枠（または「まだありません」の案内）が出ていること
            body: (document.querySelector("main")?.textContent ?? "").trim().length,
        }));
        check(`[${eng}] 地図: 見出しが出る`, m.h1.length > 0, m.h1);
        check(`[${eng}] 地図: 本文が出る`, m.body > 0, `文字数=${m.body}`);
        await expectMenuWorks(page, `[${eng}] 地図`);
    }

    // 写真ページ（`/photo/<id>`）。**検索から人が着地する当のページ**なのに、
    // このスモークは `/?photo=<id>`（ホームのモーダル）しか開いていなかった
    // ——別の画面で、渡る props も違う。
    //
    // 見るのは (a) 主役の1枚が水和後も残ること (b) 回遊の導線が出ること。
    // 集約ページで実際に「水和後にサムネが消える」形の判定が効いたので、
    // 同じ穴をこちらにも空けておかない。
    const photoDir = path.join(OUT, "photo");
    const photoPages = fs.existsSync(photoDir)
        // `_none.html` は公開写真0枚のビルドを通すための空枠（`users` と
        // `tag` は前から除いている）。除かないと、その1枚しか無いビルドで
        // `hero=0` になり**デプロイが止まる**
        ? fs.readdirSync(photoDir).filter((f) => f.endsWith(".html") && f !== "_none.html").sort()
        : [];
    if (photoPages.length > 0) {
        console.log(`\n[${eng}][4] 写真ページ`);
        const id = photoPages[0].replace(/\.html$/, "");
        await gotoSettled(page, `http://localhost:${PORT}/photo/${encodeURIComponent(id)}`);
        check(`[${eng}] 写真ページ: ハイドレーション完了`, await waitForHydration(page));
        // 主役の鍵: 写真の id と、画像のファイル名（今の投稿は別の名前・`smokeHero.mjs`）
        const keys = heroKeys(id, JSON.parse(fs.readFileSync(path.join(__dirname, "..", "app", "data", "photos.json"), "utf8")));
        const detail = await page.evaluate((keys) => ({
            h1: document.querySelector("h1")?.textContent?.trim() ?? "",
            imgs: document.querySelectorAll("img").length,
            // **主役の1枚を名指しで数える。** ただの `img > 0` では、
            // アバターや「ほかにこんな写真も」のサムネが残るので
            // **主役を消しても緑のまま**だった（変異で確認）
            hero: [...document.querySelectorAll("img")]
                .filter((i) => keys.some((k) => (i.getAttribute("src") ?? "").includes(k))).length,
            broken: [...document.querySelectorAll("img")].filter((i) => i.complete && i.naturalWidth === 0).length,
            // 回遊: 投稿者・集約ページ・ほかの写真のどれかへ出られること
            // **投稿者リンク1本で緑になる `> 0` では何も見ていない**
            // （実測: 30ページとも投稿者・タグ・カテゴリ・写真の4種を持ち、
            //  最小でも13本）。`RelatedPhotos` が消えたことを見たいので、
            //  **ほかの写真への導線**を別に数える
            outLinks: document.querySelectorAll(
                "a[href^='/users/'],a[href^='/tag/'],a[href^='/location/'],a[href^='/category/'],a[href^='/camera/']",
            ).length,
            otherPhotos: document.querySelectorAll("a[href^='/photo/'],a[href^='/?photo=']").length,
        }), keys);
        check(`[${eng}] 写真ページ: 見出しが出る`, detail.h1.length > 0, detail.h1);
        // **水和のあとに数える。** 主役の1枚が消える形はここでしか出ない
        check(`[${eng}] 写真ページ: 主役の写真が出る`, detail.hero > 0, `hero=${detail.hero} / img=${detail.imgs}`);
        check(`[${eng}] 写真ページ: 壊れた画像が無い`, detail.broken === 0, `broken=${detail.broken}`);
        check(`[${eng}] 写真ページ: 回遊の導線がある`, detail.outLinks > 0, `links=${detail.outLinks}`);
        check(`[${eng}] 写真ページ: ほかの写真への導線がある`, detail.otherPhotos > 0, `links=${detail.otherPhotos}`);
        await expectBackPressable(page, `[${eng}] 写真ページ`, "[data-testid='photo-top-bar'] a[href='/']");
        await expectMenuWorks(page, `[${eng}] 写真ページ`);
    }

    // 集約ページ（タグ／カテゴリ／撮影地／機材）。**生成の 86/140 がここ**で、
    // 検索から人が着地する側でもあるのに、このスモークは一度も開いていなかった。
    //
    // **見るのは「写真が並ぶこと」。** 集約ページはサーバーが写真を props で
    // 渡す（`CollectionPage` → `CollectionPageClient` → `GalleryGrid`）ので、
    // 渡す項目を絞りすぎると**静的HTMLは出るのに、水和後にサムネが消える**。
    // 実際 2026-09-12 に props を絞ったが、**それを見る仕組みが無かった**
    // （`GalleryGrid` が読む項目は `lib/utils/__tests__/slimForLinks.test.ts`
    //  が縛るが、あれは単体テスト——配線が壊れても気づけない）。
    const tagDir = path.join(OUT, "tag");
    const tags = fs.existsSync(tagDir)
        ? fs.readdirSync(tagDir).filter((f) => f.endsWith(".html") && f !== "_none.html")
        : [];
    if (tags.length > 0) {
        console.log(`\n[${eng}][5] 集約ページ`);
        const slug = tags[0].replace(/\.html$/, "");
        await gotoSettled(page, `http://localhost:${PORT}/tag/${encodeURIComponent(slug)}`);
        check(`[${eng}] 集約ページ: ハイドレーション完了`, await waitForHydration(page));
        const grid = await page.evaluate(() => ({
            h1: document.querySelector("h1")?.textContent?.trim() ?? "",
            imgs: document.querySelectorAll("img").length,
            broken: [...document.querySelectorAll("img")].filter((i) => i.complete && i.naturalWidth === 0).length,
            links: document.querySelectorAll("a[href^='/photo/'],a[href^='/?photo=']").length,
        }));
        check(`[${eng}] 集約ページ: 見出しが出る`, grid.h1.length > 0, grid.h1);
        // **水和のあとに数える。** 静的HTMLだけ見ても「消える」形は捕まらない
        check(`[${eng}] 集約ページ: 写真が並ぶ`, grid.imgs > 0, `img=${grid.imgs}`);
        check(`[${eng}] 集約ページ: 壊れた画像が無い`, grid.broken === 0, `broken=${grid.broken}`);
        check(`[${eng}] 集約ページ: 写真へのリンクがある`, grid.links > 0, `links=${grid.links}`);
        await expectMenuWorks(page, `[${eng}] 集約ページ`);
    }

    /**
     * 🔴 **索引ページ（`/category`）。** 「すべて見る ›」の行き先で、
     * **トップから集約ページへ渡る唯一の1本**（柱の `/search?…` は
     * `robots.txt` で `Disallow`＝行き止まり。実ビルドで 0本 と数えた）。
     *
     * ここが 404 になっても**ホームは今までどおり描かれる**ので、
     * 画面を見ているだけでは気づけない。`/category` と `/category/<slug>` が
     * 同居する形（`out/category.html` と `out/category/*.html`）が
     * 静的書き出しで崩れていないか、実ブラウザで1回通す。
     */
    if (fs.existsSync(path.join(OUT, "category.html"))) {
        console.log(`\n[${eng}][5d] 索引ページ`);
        await gotoSettled(page, `http://localhost:${PORT}/category`);
        check(`[${eng}] 索引ページ: ハイドレーション完了`, await waitForHydration(page));
        const idx = await page.evaluate(() => ({
            h1: document.querySelector("h1")?.textContent?.trim() ?? "",
            children: new Set([...document.querySelectorAll('a[href^="/category/"]')].map((a) => a.getAttribute("href"))).size,
            home: !!document.querySelector('a[href="/"]'),
        }));
        check(`[${eng}] 索引ページ: 見出しが出る`, idx.h1.length > 0, idx.h1);
        check(`[${eng}] 索引ページ: 集約ページへ並ぶ`, idx.children > 1, `子リンク=${idx.children}`);
        check(`[${eng}] 索引ページ: ホームへ戻れる`, idx.home);

        // **トップから実際に辿れること。** 部品が描いていても、柱が
        // PC でしか出ない・節ごと消えている、で届かなくなる
        await gotoSettled(page, `http://localhost:${PORT}/`);
        await waitForHydration(page);
        const fromHome = await page.evaluate(() =>
            ["/category", "/location", "/camera"].filter((h) => !!document.querySelector(`a[href="${h}"]`)));
        check(`[${eng}] トップから索引ページへ行ける`, fromHome.length === 3, `届くのは ${fromHome.join(",") || "0本"}`);
    }

    /**
     * 🔴 **撮影スポット詳細（`/location/*`）。**
     *
     * ここは**検索の着地点**で、2026-09-22 に画面ごと作り直した。それなのに
     * このスモークは一度も開いていなかった——同じ日に出た不具合が
     * **どちらもこの画面**だった:
     *
     *   - その場で拡大したビューアの**キャプションが空**（渡す項目を絞りすぎた）
     *   - **戻るでページごと離脱**（履歴を積んでいなかった＝検索から来た人が
     *     サイトの外へ出る）
     *
     * どちらも例外にならないので、単体テストもビルドも素通りする。
     * **スラッグは全部が非ASCII**（`/location/パリ`）なので、
     * 百分率エンコードの経路もここで一度通る。
     */
    const locDir = path.join(OUT, "location");
    // **`_none.html` を外し、並びを固定する。** 0枚ビルドの置き石が先頭に
    // 来ると 404 → `/search?q=_none` へ流れ、**別のページで偽の緑**が出る
    // （`photo` / `users` / `tag` が同じ理由で除いている）。並べ替えないと
    // 当たるページが環境依存になる
    const locs = fs.existsSync(locDir)
        ? fs.readdirSync(locDir).filter((f) => f.endsWith(".html") && f !== "_none.html").sort()
        : [];
    if (locs.length > 0) {
        console.log(`\n[${eng}][5b] 観光スポット詳細`);
        const slug = locs[0].replace(/\.html$/, "");
        await gotoSettled(page, `http://localhost:${PORT}/location/${encodeURIComponent(slug)}`);
        check(`[${eng}] スポット詳細: ハイドレーション完了`, await waitForHydration(page));
        const spot = await page.evaluate(() => ({
            h1: document.querySelector("h1")?.textContent?.trim() ?? "",
            imgs: document.querySelectorAll("img").length,
            links: document.querySelectorAll("a[href^='/photo/']").length,
        }));
        check(`[${eng}] スポット詳細: 見出しが出る`, spot.h1.length > 0, spot.h1);
        check(`[${eng}] スポット詳細: 写真が並ぶ`, spot.imgs > 0, `img=${spot.imgs}`);
        check(`[${eng}] スポット詳細: 写真ページへの内部リンクがある`, spot.links > 0, `links=${spot.links}`);

        // 格子をタップ → **その場で拡大**（遷移しない）
        const beforeUrl = page.url();
        // **2枚目を押す**（1枚目はヒーローと同じ写真）。`page.tap` は nth を
        // 取らないので locator で選ぶ。
        // **投げさせない。** ここで例外が出ると `runChecks` を抜けて
        // `/search` の検査もデスクトップの回も丸ごと走らず、しかも
        // 検査名の付いた ❌ が1つも出ない（生の Playwright のタイムアウトになる）
        const tile = page.locator("a[href^='/photo/']").nth(1);
        let tapped = true;
        try {
            await tile.tap({ timeout: 10000 }).catch(() => tile.click({ timeout: 10000 }));
        } catch (e) {
            tapped = false;
            check(`[${eng}] スポット詳細: 格子の写真を押せる`, false, String(e.message).split("\n")[0]);
        }
        // **固定の待ちにしない。** ビューアは `dynamic(..., { ssr: false })` なので
        // チャンクの取得が伸びると、待ち時間で決め打ちした回だけ3件同時に落ちる
        if (tapped) await page.waitForSelector('[role="dialog"]', { timeout: 10000 }).catch(() => undefined);
        const viewer = await page.evaluate(() => {
            const d = document.querySelector('[role="dialog"]');
            if (!d) return { open: false, text: "", author: 0 };
            return {
                open: true,
                text: (d.textContent ?? "").replace(/\s+/g, " ").trim(),
                // **投稿者への導線**。`userId` と `displayName` の両方が
                // 渡っていないと出ない＝ビューア用の絞りを通った証拠
                author: d.querySelectorAll('a[href^="/users/"]').length,
            };
        });
        check(`[${eng}] スポット詳細: 格子タップでその場で拡大する`, viewer.open && page.url() === beforeUrl, page.url());
        // 🔴 **中身が痩せていないこと。** 渡す項目を絞りすぎると、絵は出るのに
        // 説明文も撮影情報も投稿者も黙って空になる（実際に起きた形）。
        //
        // ⚠️ **文字数だけでは捕まらない。** 格子用の絞り（`slimForGrid`）でも
        // 題と撮影地は残るので、`length > 10` は素通りする（実測）。
        // **ビューア用の絞りを通らないと出ないもの**で見る——投稿者への導線は
        // `userId` と `displayName` の両方が要る。
        check(`[${eng}] スポット詳細: ビューアに投稿者が出る（項目を絞りすぎていない）`,
            viewer.author > 0, `author=${viewer.author} text=${JSON.stringify(viewer.text.slice(0, 60))}`);
        check(`[${eng}] スポット詳細: ビューアに文字が出る`, viewer.text.length > 10, JSON.stringify(viewer.text.slice(0, 60)));
        // 🔴 **端末の「戻る」でビューアだけ閉じ、ページからは離れない。**
        // 積み忘れると、検索から来た人が戻るでサイトの外へ出る
        await page.goBack();
        // 閉じるのを待つ（固定の待ちにしない）
        const closed = await page
            .waitForFunction(() => !document.querySelector('[role="dialog"]'), undefined, { timeout: 10000 })
            .then(() => true).catch(() => false);
        check(`[${eng}] スポット詳細: 戻るでビューアが閉じ、ページに留まる`,
            closed && page.url().includes("/location/"), `closed=${closed} url=${page.url()}`);
    }

    /**
     * 🔴 **「さがす」（`/search`）。** 絞り込みの本拠地なのに一度も開いて
     * いなかった。`useGallery` は URL から絞り込みを読むので、**直接ひらいた
     * ときに効いているか**をここで通す（`<Link>` で飛ぶと落ちる形を
     * `DiscoverSections.test.tsx` が別に見ている）。
     */
    {
        console.log(`\n[${eng}][5c] さがす`);
        await gotoSettled(page, `http://localhost:${PORT}/search`);
        check(`[${eng}] さがす: ハイドレーション完了`, await waitForHydration(page));
        const all = await page.evaluate(() => document.querySelectorAll("a[href^='/photo/'],a[href^='/?photo=']").length);
        check(`[${eng}] さがす: 写真が並ぶ`, all > 0, `links=${all}`);
        // 2026-10-31 束 1 S1・S2: カテゴリのチップは何かを探している間だけ出る（iOS と同じ）。
        // 対象のチップは検索欄を押すと出る。「写真」を押してカテゴリの段を出してから、カテゴリで絞る（URL から読む経路）。**件数が減ること**まで見る
        await tapOrClick(page, "#filter-query").catch(() => {});
        await page.waitForSelector(`[data-testid="search-scope"] [data-scope="photos"]`, { timeout: 10000 }).catch(() => {});
        await tapOrClick(page, `[data-testid="search-scope"] [data-scope="photos"]`).catch(() => {});
        await page.waitForSelector(`[data-testid="search-category-chips"]`, { timeout: 10000 }).catch(() => {});
        const cat = await page.evaluate(() => {
            const b = [...document.querySelectorAll('[data-testid="search-category-chips"] button[aria-pressed]')].find((x) => x.getAttribute("aria-pressed") === "false");
            return b ? (b.getAttribute("aria-label") ?? b.textContent ?? "").trim() : null;
        });
        // **見つからなければ赤にする。** `if (cat)` で包むと、チップの形が
        // 変わった日に**何も検査しないまま全部緑**になる（`LocaleToggle` の
        // 「見えたら押す」を死んだ分岐として消したのと同じ形）
        check(`[${eng}] さがす: 絞り込みのチップがある`, !!cat, `cat=${cat}`);
        if (cat) {
            await tapOrClick(page, `[data-testid="search-category-chips"] button[aria-pressed="false"]`);
            // 件数が動くまで待つ（固定の待ちにしない）
            const narrowed = await page
                .waitForFunction((n) => document.querySelectorAll("a[href^='/photo/'],a[href^='/?photo=']").length !== n, all, { timeout: 10000 })
                .then(() => page.evaluate(() => document.querySelectorAll("a[href^='/photo/'],a[href^='/?photo=']").length))
                .catch(() => all);
            check(`[${eng}] さがす: 絞り込みが効く（${cat}）`, narrowed > 0 && narrowed < all, `全${all} → ${narrowed}`);
            check(`[${eng}] さがす: 絞り込みが URL に出る`, /[?&](category|tags|q)=/.test(page.url()), page.url());

            /**
             * 🔴 **クエリ付きで「直接ひらく」経路を通す。**
             *
             * ここまでは `/search` を開いてからチップを押していた＝
             * **クライアント側の状態変化**しか見ていない。ところが
             * `/search?…` を**URL ごと開く**と、静的HTML（絞り込み無し）と
             * 最初の描画（絞り込み後）が食い違って**React が水和に失敗して
             * いた**（`#418`。2026-09-22 に実測）。失敗すると焼いた HTML を
             * 捨てて全部描き直すので、検索からの着地・404 の救済・柱からの
             * 遷移が毎回その作り直しを踏む。**例外は握られて画面に出ない。**
             *
             * この経路は実際に人が通る——`robots.txt` は `/search` を
             * 拒んでいるが、404 の救済（`resolveNotFoundRedirect`）と
             * ホームの柱がここへ送る。
             *
             * JS エラーそのものは下の「実行時のJSエラーがない」が拾う。
             * ここでは**絞り込みが効いた状態で描かれること**まで見る
             * （水和をやめて全部描き直せば絵は出るので、件数まで見ないと
             *   「直った」と言えない）。
             */
            const direct = page.url();
            await gotoSettled(page, direct);
            await waitForHydration(page);
            await page.waitForTimeout(600);
            const reopened = await page.evaluate(() =>
                document.querySelectorAll("a[href^='/photo/'],a[href^='/?photo=']").length);
            check(`[${eng}] さがす: 絞り込み付きの URL を直接ひらいても効く`,
                reopened > 0 && reopened < all, `全${all} → ${reopened}（${direct}）`);
            check(`[${eng}] さがす: 直接ひらいても URL が残る`,
                /[?&](category|tags|q)=/.test(page.url()), page.url());
        }
    }

    /**
     * 🔴 **「探す → ガイド → 投稿」の導線**（2026-09-30 のレビューの受け入れ条件）。
     *
     *   - 「さがす」で「銀山温泉」: 写真が0枚でも撮影スポットの節からガイドへ行ける
     *   - ガイドの「ここで撮った写真を投稿する」: スポットを運ぶ（`?spot=<slug>`）
     *   - 地図（スマホ）: 地図の表示中はスポットの長い一覧を出さない（地図より前に置かない）
     *
     * **台帳次第**（公開済みに銀山温泉が無いビルド）なので、ページが無ければ飛ばす
     */
    if (fs.existsSync(path.join(OUT, "spots", "ginzan-onsen.html"))) {
        console.log(`\n[${eng}][5d] 探す → ガイド → 投稿`);
        await gotoSettled(page, `http://localhost:${PORT}/search?q=${encodeURIComponent("銀山温泉")}`);
        await waitForHydration(page);
        const spotLink = await page
            .waitForSelector("[data-testid='search-spot-results'] a[href='/spots/ginzan-onsen']", { timeout: 10000 })
            .then(() => true).catch(() => false);
        check(`[${eng}] さがす: 「銀山温泉」で観光スポットの節からガイドへ行ける`, spotLink);

        await gotoSettled(page, `http://localhost:${PORT}/spots/ginzan-onsen`);
        await waitForHydration(page);
        const uploadHrefs = await page.evaluate(() =>
            [...document.querySelectorAll("a")].filter((a) => /写真を投稿する|最初の1枚を投稿する/.test(a.textContent ?? "")).map((a) => a.getAttribute("href")));
        check(`[${eng}] ガイド: 投稿のリンクがスポットを運ぶ`,
            uploadHrefs.length > 0 && uploadHrefs.every((h) => h === "/user/upload?spot=ginzan-onsen"), JSON.stringify(uploadHrefs));
        // 日の出と日の入りの節の月別の表は**建てた HTML に入っている**こと（検索に読ませるため・画面が後から描くのではない）
        const lightRows = await page.evaluate(() => document.querySelectorAll("[data-testid='spot-light'] tbody tr").length);
        const rawHtml = fs.readFileSync(path.join(OUT, "spots", "ginzan-onsen.html"), "utf8");
        check(`[${eng}] ガイド: 日の出と日の入りの月別の表（12か月・静的な HTML に入っている）`,
            lightRows === 12 && rawHtml.includes("spot-light") && rawHtml.includes("日の出と日の入りの時刻") && !rawHtml.includes("光の時刻"), `行=${lightRows}`);

        if (fs.existsSync(path.join(OUT, "map.html"))) {
            await gotoSettled(page, `http://localhost:${PORT}/map`);
            await waitForHydration(page);
            // 地図（Apple の地図か予備の MapLibre）は後から読み込まれる
            await page.waitForSelector(".photo-map-shell", { timeout: 10000 }).catch(() => {});
            const layout = await page.evaluate(() => {
                const list = document.querySelector("[data-testid='map-spot-list']");
                const map = document.querySelector(".photo-map-shell");
                return {
                    listShown: !!list && list.offsetParent !== null,
                    mapTop: map ? Math.round(map.getBoundingClientRect().top + window.scrollY) : -1,
                };
            });
            check(`[${eng}] 地図（スマホ）: 地図の表示中はスポットの一覧を出さない`, !layout.listShown, JSON.stringify(layout));
            check(`[${eng}] 地図（スマホ）: 地図が1画面目に在る`, layout.mapTop >= 0 && layout.mapTop < 400, JSON.stringify(layout));
        }
    }

    /**
     * **今日の一問（`/q`）。** 問題は画面が日付のファイル（`/app/data/quiz/<日本の今日>.json`）
     * から読むので、ビルドが今日の分を書き出していないと「まだありません」になる。
     * 例外にならない壊れ方（日付の食い違い・読み取りの弾きすぎ）はここでしか見えない
     */
    if (fs.existsSync(path.join(OUT, "q.html"))) {
        console.log(`\n[${eng}][5e] 今日の一問`);
        // 2026-11-12（デザインの案 第10章）: 一問の札はホームの上の札から「さがす」の先頭へ移した（ホームの札は最大3枚）
        await gotoSettled(page, `http://localhost:${PORT}/`);
        await waitForHydration(page);
        check(`[${eng}] 今日の一問: トップの上の札に一問の札が無い（さがすへ移した）`, !(await page.$("[data-testid='home-quiz-entry']")));
        await gotoSettled(page, `http://localhost:${PORT}/search`);
        await waitForHydration(page);
        const searchQuiz = await page
            .waitForSelector("[data-testid='search-quiz-entry'][href='/q']", { timeout: 10000 })
            .then(() => true).catch(() => false);
        check(`[${eng}] 今日の一問: さがすの先頭の札から行ける`, searchQuiz);
        await gotoSettled(page, `http://localhost:${PORT}/q`);
        await waitForHydration(page);
        const choices = await page
            .waitForSelector("[role='group'] button", { timeout: 10000 })
            .then(() => page.$$("[role='group'] button")).catch(() => []);
        check(`[${eng}] 今日の一問: 今日の問題が出る（選択肢4つ）`, choices.length === 4, `選択肢=${choices.length}`);
        if (choices.length === 4) {
            await choices[0].click();
            const result = await page.waitForSelector("[data-testid='quiz-result']", { timeout: 5000 }).then(() => true).catch(() => false);
            const guide = await page.evaluate(() =>
                document.querySelector("[data-testid='quiz-result'] a[href^='/spots/']")?.getAttribute("href") ?? "");
            // 形だけでなく、**行き先のページがビルドに在る**こと（404 のガイドへ送らない）
            const built = /^\/spots\/[a-z0-9-]+$/.test(guide) && fs.existsSync(path.join(OUT, `${guide.slice(1)}.html`));
            check(`[${eng}] 今日の一問: 答えると結果とガイドへのリンク（行き先が在る）`, result && built, guide);
        }
    }

    /**
     * **使い方（/help）**（2026-11-12・札 journey.photo-ios#517）。目次から全頁へ札で行け、
     * 押すと頁が開き、絵1枚と3行が出る。電話の幅で横にはみ出さない（iOS のアプリの中の Safari で開く頁）
     */
    {
        console.log(`\n[${eng}][5h] 使い方`);
        await gotoSettled(page, `http://localhost:${PORT}/help`);
        await waitForHydration(page);
        const cards = await page.evaluate(() => [...document.querySelectorAll("[data-testid='help-card']")].map((a) => a.getAttribute("href")));
        const built = cards.filter((h) => /^\/help\/[a-z-]+$/.test(h ?? "") && fs.existsSync(path.join(OUT, `${(h ?? "").slice(1)}.html`)));
        check(`[${eng}] 使い方: 目次に札が並び、行き先の頁が全部ビルドに在る`, cards.length >= 4 && built.length === cards.length, JSON.stringify(cards));
        const overflowIndex = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
        check(`[${eng}] 使い方: 目次が電話の幅で横にはみ出さない`, overflowIndex <= 0, `はみ出し=${overflowIndex}px`);
        if (cards.length > 0) {
            await tapOrClick(page, `[data-testid='help-card'][href='${cards[0]}']`);
            await page.waitForURL((u) => u.pathname.replace(/\.html$/, "") === cards[0], { timeout: 10000 }).catch(() => {});
            await waitForHydration(page);
            const shape = await page.evaluate(() => ({
                h1: document.querySelector("h1")?.textContent ?? "",
                figures: document.querySelectorAll("main figure svg[role='img']").length,
                lines: document.querySelectorAll("[data-testid='help-lines'] > li").length,
                overflow: document.documentElement.scrollWidth - window.innerWidth,
            }));
            check(`[${eng}] 使い方: 札を押すと頁が開き、題・絵1枚・3行が出る`,
                shape.h1.length > 0 && shape.figures === 1 && shape.lines === 3, JSON.stringify(shape));
            check(`[${eng}] 使い方: 頁が電話の幅で横にはみ出さない`, shape.overflow <= 0, `はみ出し=${shape.overflow}px`);
        }
    }

    const realErrors = bag.pageErrors.filter((m) => !isExpectedNetworkNoise(m));
    check(`[${eng}] 実行時のJSエラーがない`, realErrors.length === 0, realErrors.slice(0, 3).join(" / "));
    reportDiagnostics(`${eng}/mobile`, bag);
    await ctx.close();

    // ── デスクトップ（hover/マウス）context ──
    // ミニプレイヤーのドラッグはデスクトップ限定なので、モバイル context では
    // この経路を通らずメニュー被り不具合をすり抜けていた。ここで塞ぐ。
    console.log(`\n[${eng}][6] デスクトップ（hover・マウス）`);
    const dctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, serviceWorkers: "block" });
    await sealContext(dctx);
    watchStaticAssets(dctx);
    // 保存位置を右上(ヘッダー上)に seed。将来ミニプレイヤーがそこに出てもメニューを塞がないこと（クランプ）を確認。
    await dctx.addInitScript(() => {
        try { localStorage.setItem("jp_miniplayer_pos", JSON.stringify({ x: 99999, y: 0 })); } catch { /* ignore */ }
    });
    const dpage = await dctx.newPage();
    const dbag = attachDiagnostics(dpage);
    await gotoSettled(dpage, `http://localhost:${PORT}/`);
    check(`[${eng}] デスクトップ: ハイドレーション完了`, await waitForHydration(dpage));
    await expectMenuWorks(dpage, `[${eng}] 初期表示(デスクトップ)`);
    if (profiles.length > 0) {
        await gotoSettled(dpage, `http://localhost:${PORT}/users/${profiles[0].replace(/\.html$/, "")}`);
        await waitForHydration(dpage);
        await expectMenuWorks(dpage, `[${eng}] プロフィール(デスクトップ)`);
    }
    // 写真ページのメニューを PC の幅でも見る
    if (photoPages.length > 0) {
        await gotoSettled(dpage, `http://localhost:${PORT}/photo/${encodeURIComponent(photoPages[0].replace(/\.html$/, ""))}`);
        await waitForHydration(dpage);
        await expectMenuWorks(dpage, `[${eng}] 写真ページ(デスクトップ)`);
    }
    const dRealErrors = dbag.pageErrors.filter((m) => !isExpectedNetworkNoise(m));
    check(`[${eng}] デスクトップ: 実行時のJSエラーがない`, dRealErrors.length === 0, dRealErrors.slice(0, 3).join(" / "));
    reportDiagnostics(`${eng}/desktop`, dbag);
    await dctx.close();

    await runSignedInChecks(browser, eng);

    // **資産の異なりが、SW の上限の半分に収まっているか**（上の注記を参照）
    const limit = swAssetRule.MAX_ASSET_ENTRIES;
    console.log(`  ℹ️ [${eng}] SW が控える資産の異なり ${staticAssets.size}（${breakdownOf(staticAssets)}）`
        + `／控えない字のファイル ${skippedStaticAssets.size}`);
    check(`[${eng}] SW の資産キャッシュに 2デプロイぶんが収まる`,
        limit > 0 && staticAssets.size > 0 && staticAssets.size * 2 <= limit,
        `異なり=${staticAssets.size}（${breakdownOf(staticAssets)}） × 2デプロイ = ${staticAssets.size * 2} / 上限 ${limit}`);
}

/* ──────────────────────────────────────────────────────────────────────────
 * ログイン済みの画面を開くための道具
 * ────────────────────────────────────────────────────────────────────────── */

/**
 * 🔴 **この関門は、長いあいだ「ログインできない site」を見ていた。**
 *
 * `scripts/verify-local.sh` の `build_site()` が `NEXT_PUBLIC_COGNITO_CLIENT_ID`
 * を渡していなかったので、建った `out/` では `lib/auth/config.ts` が投げ、
 * `lookupSession` は必ず未ログインを返す。実測（2026-09-22）——
 * `out/user/highlights` を開いた本文は
 *
 *     "ログイン / 写真をアップロードするにはログインが必要です …"
 *
 * つまり `/user/**` の12画面は**1つも中身が描かれていなかった**。
 * 今日いちばん大きかった2件（ハイライトの「保存」が押せない・`/user/edit` の
 * 下バーが全部押せない）が全関門を素通りしたのは、突き詰めるとこれ。
 *
 * **だから偽のトークンで入って、実際に描かれた画面を見る。**
 * 署名は検証していない（クライアントは Cognito の応答を信じる作り）ので、
 * `localStorage` に本物と同じ鍵で置けばログイン済みとして描かれる。
 * API は全部この場で作った JSON で返す（密閉は保ったまま）。
 */
const SIGNED_IN_CLIENT_ID = process.env.NEXT_PUBLIC_COGNITO_CLIENT_ID || "";

const b64url = (o) => Buffer.from(JSON.stringify(o)).toString("base64")
    .replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
/** 署名は捨てる（クライアントは検証しない）。形だけ本物に合わせる */
const fakeJwt = (payload) => `${b64url({ alg: "RS256", kid: "smoke" })}.${b64url(payload)}.c21va2U`;

/** API の受け皿。**未知の口は空オブジェクト**（画面は「0件」として描く） */
function signedInApiBody(url, method, photos) {
    const p = new URL(url).pathname;
    if (p === "/user/profile" || p.startsWith("/profile/")) return SIGNED_IN_PROFILE;
    if (p === "/user/photos" || p === "/photos") return photos;
    if (p === "/stories" || p === "/stories/archive") return [];
    if (p.startsWith("/highlights")) return { highlights: [] };
    if (p === "/user/notifications") return { items: [], unread: 0 };
    if (p === "/user/following") return { list: [] };
    if (p === "/user/blocks" || p === "/albums") return { items: [] };
    if (p === "/user/likes" || p === "/user/saves" || p === "/user/spots") return { ids: [] };
    // 旅行プラン。**1件返す**——0件だと空状態しか描かれず、カード（題・期間・
    // 何か所・削除）の名前とタップ領域を一度も測らないことになる
    if (p === "/user/trips") return { plans: [{
        planId: "smoke-trip", title: "スモークの旅", startDate: "2026-12-24", endDate: "2026-12-28",
        days: [{ date: "2026-12-24", items: [{ kind: "location", slug: "パリ" }] }],
        visibility: "private",
    }] };
    if (/^\/users\/[^/]+\/follow$/.test(p)) return { following: false, followers: 0, followingCount: 0 };
    if (/^\/photos\/[^/]+\/comments$/.test(p)) return { items: [], count: 0 };
    if (/^\/photos\/[^/]+\/like$/.test(p)) return { likes: 0 };
    if (p === "/music/search") return { results: [] };
    // 光と天気の知らせ（Pro）。**1か所返す**——0件だと札（名前・押せる高さ）を一度も測らない
    if (p === "/user/light-forecast") return {
        places: [{ key: "SPOT-smoke", slug: "smoke", name: "スモークの観光スポット", timeZone: "Asia/Tokyo", forecast: true,
            days: [{ date: "2099-12-31", sunrise: { at: "2099-12-30T20:42:00.000Z", clock: "05:42" }, sunset: null,
                morningBlue: { start: null, end: null }, eveningBlue: { start: null, end: null },
                morning: { weather: "clear", chance: "high" }, evening: null, night: null }] }],
        note: "天気は外部の予報から。おすすめの時間はアプリで計算。見込みは目安で、外れることがあります。",
        attribution: { serviceName: "Apple Weather", legalUrl: "https://weatherkit.apple.com/legal-attribution.html" },
    };
    if (method !== "GET") return { ok: true };
    return {};
}

let SIGNED_IN_PROFILE = null;

/**
 * 画面を「読める状態か」で見る監査。**名前・重なり・見出し・溢れ**を一度に測る。
 *
 * - `checkVisibility` で祖先の `display:none` まで見る（子だけ見ると
 *   閉じたメニューの中身を「見えている」と数えてしまう。実測で誤報した）
 * - `scrollIntoView` は `behavior: 'instant'`。`scroll-behavior: smooth` が
 *   効くと移動が非同期になり、**まだ動いていない座標で当たり判定**をして
 *   48件の誤報を出した（実測）
 * - 包んでいる `<label>` も名前として数える（`for=` だけではない）
 */
const SIGNED_IN_AUDIT = `(async () => {
  const name = (el) => {
    const al = el.getAttribute('aria-label'); if (al && al.trim()) return al.trim();
    const lb = el.getAttribute('aria-labelledby');
    if (lb) { const t = lb.split(/\\s+/).map(id => document.getElementById(id)?.textContent ?? '').join(' ').trim(); if (t) return t; }
    const ti = el.getAttribute('title'); if (ti && ti.trim()) return ti.trim();
    const txt = (el.textContent ?? '').replace(/\\s+/g, ' ').trim(); if (txt) return txt;
    const img = el.querySelector('img[alt]'); if (img && (img.getAttribute('alt') ?? '').trim()) return img.getAttribute('alt').trim();
    if (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT') {
      const id = el.id;
      if (id) { const l = document.querySelector('label[for="' + CSS.escape(id) + '"]'); if (l && l.textContent.trim()) return l.textContent.trim(); }
      const wrap = el.closest('label'); if (wrap && wrap.textContent.trim()) return wrap.textContent.trim();
      const ph = el.getAttribute('placeholder'); if (ph && ph.trim()) return ph.trim();
    }
    return '';
  };
  const visible = (el) => (el.checkVisibility ? el.checkVisibility({ checkVisibilityCSS: true }) : !!el.offsetParent);
  const out = { noName: [], covered: [], dupIds: [], focusable: 0, h1: 0, overflow: 0, signedIn: false, text: 0 };
  // ログイン画面そのものの目印で見る。パスワード欄の有無で見ていたら、
  // /user/settings（パスワード変更の欄がある）が
  // 「ログインしていない」と誤報した（実測）。
  // ※この塊はテンプレート文字列の中なので、バッククォートと $ は書けない
  out.signedIn = !document.querySelector('#login-email');
  out.text = (document.body.innerText || '').replace(/\\s+/g, ' ').trim().length;
  out.overflow = document.documentElement.scrollWidth - window.innerWidth;
  const seen = new Map();
  for (const el of document.querySelectorAll('[id]')) seen.set(el.id, (seen.get(el.id) ?? 0) + 1);
  for (const [id, c] of seen) if (c > 1) out.dupIds.push(id + ' x' + c);
  for (const el of document.querySelectorAll('button, a[href], input:not([type=hidden]), select, textarea, [role="switch"], [role="tab"]')) {
    if (!visible(el)) continue;
    out.focusable++;
    if (el.getAttribute('aria-hidden') === 'true') continue;
    if (!name(el)) out.noName.push(el.tagName + ': ' + el.outerHTML.slice(0, 80).replace(/\\s+/g, ' '));
    el.scrollIntoView({ block: 'center', behavior: 'instant' });
    const r = el.getBoundingClientRect();
    if (r.width < 8 || r.height < 8) continue;
    if (r.bottom <= 0 || r.top >= innerHeight) continue;
    const over = () => {
      const q = el.getBoundingClientRect();
      const x = Math.min(innerWidth - 1, Math.max(1, q.left + q.width / 2));
      const y = Math.min(innerHeight - 1, Math.max(1, q.top + q.height / 2));
      const hit = document.elementFromPoint(x, y);
      return hit && !el.contains(hit) && !hit.contains(el) ? hit : null;
    };
    let hit = over();
    // 送った先で消える帯（写真の編集の、題が隠れた間だけの行）は、1回目は画面がまだ追いついていない。
    // 覆われていた物だけ、落ち着いてからもう一度測る。まだ在って、まだ覆われていれば本物
    if (hit) {
      await new Promise((ok) => setTimeout(ok, 200));
      hit = el.isConnected && visible(el) ? over() : null;
    }
    if (hit) {
      out.covered.push(name(el).slice(0, 28) + ' <- ' + hit.tagName + '.' + String(hit.className).slice(0, 40));
    }
  }
  const hs = [...document.querySelectorAll('h1,h2,h3,h4,h5,h6')].filter(visible).map(h => Number(h.tagName[1]));
  out.h1 = hs.filter(l => l === 1).length;
  return out;
})()`;

/**
 * ログイン済みの画面をひと通り開いて、**押せない操作が無いこと**を見る。
 *
 * ここで見るのは「絵が正しいか」ではなく「**指が届くか**」——
 * いちばん下まで送った状態で、見えている操作の中心を当たり判定に掛ける。
 * 下に固定した帯がタブバーやフッターを覆っていれば、そこで落ちる。
 */
async function runSignedInChecks(browser, eng) {
    console.log(`\n[${eng}][7] ログイン済みの画面（偽のトークンで入る）`);

    // **値が無ければ落とす。** 黙って飛ばすと、この節を足した理由
    // （ログインできない site を見ていた）がそのまま戻る
    check(`[${eng}] ログイン: Client ID が渡っている`, !!SIGNED_IN_CLIENT_ID,
        "NEXT_PUBLIC_COGNITO_CLIENT_ID が空（verify-local.sh / deploy.yml の env を見る）");
    if (!SIGNED_IN_CLIENT_ID) return;

    // 実在するプロフィール（`/users/<sub>` を本人として開くため）
    const profiles = fs.existsSync(path.join(OUT, "users"))
        ? fs.readdirSync(path.join(OUT, "users")).filter((f) => f.endsWith(".html"))
        : [];
    const sub = (profiles[0] ?? "").replace(/\.html$/, "") || "00000000-0000-4000-8000-000000000000";

    const allPhotos = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "app", "data", "photos.json"), "utf8"));
    const photos = allPhotos.slice(0, 6).map((p) => ({ ...p, userId: sub, published: true }));
    SIGNED_IN_PROFILE = { userId: sub, displayName: "スモークの人", username: "smoke", bio: "", themeColor: "#2080f6", pinnedPhotoIds: [] };

    const now = Math.floor(Date.now() / 1000);
    const common = { sub, exp: now + 3600, iat: now, "cognito:groups": ["user"] };
    const idToken = fakeJwt({ ...common, aud: SIGNED_IN_CLIENT_ID, token_use: "id", "cognito:username": sub, email: "smoke@example.com", email_verified: true });
    const accessToken = fakeJwt({ ...common, client_id: SIGNED_IN_CLIENT_ID, token_use: "access", username: sub, scope: "aws.cognito.signin.user.admin" });

    const screens = [
        ["/user/profile", "自分のプロフィール"],
        ["/user/upload", "投稿作成"],
        ["/user/settings", "設定"],
        // 設定の下の画面（2026-11-04・iOS と同じく行 → 画面）
        ["/user/settings/blocked", "ブロックした人"],
        ["/user/settings/close-friends", "親しい友達"],
        ["/user/settings/password", "パスワードを変える"],
        ["/user/settings/email", "メールアドレスを変える"],
        ["/user/settings/legal", "利用規約・プライバシーポリシー"],
        ["/user/archive", "アーカイブ"],
        ["/user/light", "朝焼けと夕焼けの予報"],
        ["/user/highlights", "ハイライト編集"],
        ["/user/drafts", "下書き"],
        ["/user/albums", "アルバム"],
        ["/saves", "保存した写真"],
        ["/saved-spots", "行きたい場所"],
        ["/trips", "旅行プラン"],
        ["/favorites", "いいねした写真"],
        [`/users/${sub}`, "マイページ（本人として）"],
        [`/user/edit?id=${encodeURIComponent(photos[0]?.id ?? "")}`, "写真の編集"],
    ];

    // 幅は2つだけ（画面数 × 幅で時間が伸びる）。**320px を外さない**
    // ——重なりは狭い画面から出る（`MiniPlayer` の 3px 重なりがそうだった）
    for (const [w, h, touch] of [[320, 640, true], [1280, 900, false]]) {
        const ctx = await browser.newContext({ viewport: { width: w, height: h }, hasTouch: touch, isMobile: touch, serviceWorkers: "block" });
        await sealContext(ctx);
        watchStaticAssets(ctx);
        // **`sealContext` の後に登録する**（あとから足した route が先に当たる）。
        // これで API だけ JSON を返し、それ以外の外向きは遮断のまま
        await ctx.route("**://*.execute-api.*.amazonaws.com/**", (route) => route.fulfill({
            status: 200, contentType: "application/json",
            headers: { "access-control-allow-origin": "*" },
            body: JSON.stringify(signedInApiBody(route.request().url(), route.request().method(), photos)),
        }));
        await ctx.addInitScript(({ cid, s, id, at }) => {
            try {
                const k = `CognitoIdentityServiceProvider.${cid}`;
                localStorage.setItem(`${k}.LastAuthUser`, s);
                localStorage.setItem(`${k}.${s}.idToken`, id);
                localStorage.setItem(`${k}.${s}.accessToken`, at);
                localStorage.setItem(`${k}.${s}.refreshToken`, "smoke");
                localStorage.setItem(`${k}.${s}.clockDrift`, "0");
            } catch { /* localStorage が無い環境ならそのまま */ }
        }, { cid: SIGNED_IN_CLIENT_ID, s: sub, id: idToken, at: accessToken });

        // **同意画面（「はじめる前に」）は1回目のページで確かめ、以後は同意済みにする。**
        // ログインした人に全面で出るので、同意済みにしないと下の画面の検査が
        // 全部「押せない操作がある」になる（同意画面が覆っている＝意図どおり）。
        // キーは `lib/utils/legalConsent.ts` の LEGAL_CONSENT_KEY と同じ
        {
            const page = await ctx.newPage();
            const tag = `[${eng}] ${w}px 同意画面`;
            try {
                await gotoSettled(page, `http://localhost:${PORT}/user/settings`);
                const dialog = page.getByRole("dialog", { name: "はじめる前に" });
                await dialog.waitFor({ state: "visible", timeout: 15000 });
                const button = page.getByRole("button", { name: "同意してはじめる" });
                await button.scrollIntoViewIfNeeded();
                // 押せる（上に何も被っていない）こと
                const box = await button.boundingBox();
                const onTop = box ? await page.evaluate(({ x, y }) => {
                    const el = document.elementFromPoint(x, y);
                    return !!el?.closest("button")?.textContent?.includes("同意してはじめる");
                }, { x: box.x + box.width / 2, y: box.y + box.height / 2 }) : false;
                check(`${tag}: 未同意のログイン済みに出て、ボタンが押せる`, onTop, "同意ボタンが見えない／覆われている");
                await button.click();
                await dialog.waitFor({ state: "detached", timeout: 5000 });
                const stored = await page.evaluate(() => localStorage.getItem("legal.consent.version"));
                check(`${tag}: 同意すると閉じて記録が残る`, stored === LEGAL_CONSENT_VERSION, `記録=${stored}`);
            } catch (e) {
                check(`${tag}: 出る・閉じる`, false, String(e.message ?? e).split("\n")[0]);
            }
            await page.close();
        }
        await ctx.addInitScript((version) => {
            try { localStorage.setItem("legal.consent.version", version); } catch { /* ignore */ }
        }, LEGAL_CONSENT_VERSION);

        for (const [url, label] of screens) {
            const page = await ctx.newPage();
            const bag = attachDiagnostics(page);
            const tag = `[${eng}] ${w}px ${label}`;
            let audit = null;
            try {
                await gotoSettled(page, `http://localhost:${PORT}${url}`);
                // 認証の確定 → 取得 → 描画、と段があるので「ログイン画面が
                // 消える」まで待つ（固定の待ちにしない）
                await page.waitForFunction(() => !document.querySelector('#login-email'), null, { timeout: 15000 }).catch(() => {});
                await page.waitForTimeout(800);
                // **いちばん下まで送ってから測る。** 下に固定した帯が
                // フッターを覆う形は、送り切った状態でしか出ない（実測）
                await page.evaluate(() => {
                    document.documentElement.style.scrollBehavior = "auto";
                    window.scrollTo(0, document.body.scrollHeight);
                });
                await page.waitForTimeout(300);
                audit = await page.evaluate(SIGNED_IN_AUDIT);
                // 本棚は本人だけの札。CSS Module の棚なので、段の高さで「効いている」ことを見る
                if (label === "マイページ（本人として）") {
                    await page.locator("[data-profile-tab=shelf]").click({ timeout: 10000 });
                    const slot = page.locator("[data-testid=trip-bookshelf] li, [data-testid=trip-bookshelf] [aria-hidden=true] span").first();
                    await slot.waitFor({ state: "attached", timeout: 10000 });
                    const shelf = await page.evaluate(() => {
                        const el = document.querySelector("[data-testid=trip-bookshelf] li") ?? document.querySelector("[data-testid=trip-bookshelf] [aria-hidden=true] span");
                        return { h: Math.round(el?.getBoundingClientRect().height ?? 0), over: document.documentElement.scrollWidth - innerWidth };
                    });
                    check(`${tag}: 本棚の札が開き、棚が描かれる`, shelf.h === 252 && shelf.over <= 1, `段=${shelf.h}px はみ出し=${shelf.over}px`);
                }
            } catch (e) {
                check(`${tag}: 開ける`, false, String(e.message ?? e).split("\n")[0]);
                await page.close();
                continue;
            }
            check(`${tag}: ログイン済みとして描かれる`, audit.signedIn && audit.text > 20,
                `signedIn=${audit.signedIn} 本文=${audit.text}字`);
            check(`${tag}: 押せない操作が無い`, audit.covered.length === 0, audit.covered.slice(0, 3).join(" / "));
            check(`${tag}: 名前の無い操作が無い`, audit.noName.length === 0, audit.noName.slice(0, 2).join(" / "));
            check(`${tag}: id が重複していない`, audit.dupIds.length === 0, audit.dupIds.slice(0, 3).join(" / "));
            check(`${tag}: 見出しが1つ`, audit.h1 === 1, `h1=${audit.h1}`);
            check(`${tag}: 横に溢れていない`, audit.overflow <= 1, `はみ出し=${audit.overflow}px`);
            const real = bag.pageErrors.filter((m) => !isExpectedNetworkNoise(m));
            check(`${tag}: 実行時のJSエラーが無い`, real.length === 0, real.slice(0, 2).join(" / "));
            await page.close();
        }
        await ctx.close();
    }
}

/**
 * **ホームの日本地図**（`HomeJapanMap`・2026-11-09 owner「地図は操作感を大事に。押して、撮影スポットが出て、戻るのも楽に。
 * あと地図に県の名前をつけ忘れている」）を実ブラウザで確かめる。jsdom は幾何（字の重なり・シートが画面に収まるか）と
 * 履歴（戻る・一覧の頁から戻る）を見られないので、ここで見る。
 *
 *   - 県名: 46 県ぶん出る・字は画面で 12px 以上・字どうしが重ならない（実描画の矩形）
 *   - スマホ（390px・タッチ）: 字を押す→頁を移動せずシートが出る・シートが画面（390×844）からはみ出さない・
 *     閉じる 44px・#pref=… が付く・「すべて見る」→ 戻る でシートが開いたまま・別の県で切り替え・戻るで閉じる
 *   - PC（キーボード）: Tab → Enter で開く・Esc で閉じて県へ焦点が戻る・矢印で隣へ・ホイールで頁がスクロールする（地図が奪わない）
 *
 * `SMOKE_HOME_MAP_SHOTS=<dir>` を渡すと画面写真も撮る（見た目の確認用・CI では渡さない）。
 * `SMOKE_ONLY=homemap` でこの節だけ回す（手元の確認用）。
 */
/** スクロール位置が 400ms 動かなくなるまで待つ（戻った直後の復元・寄せのスクロールが終わってから座標を取る） */
async function settleScroll(page, maxMs = 6000) {
    let last = -1, since = Date.now();
    const deadline = Date.now() + maxMs;
    while (Date.now() < deadline) {
        const y = await page.evaluate(() => Math.round(scrollY));
        if (y !== last) { last = y; since = Date.now(); } else if (Date.now() - since >= 400) return y;
        await page.waitForTimeout(100);
    }
    return last;
}

/** 地図の拡大・縮小の動きが終わるのを待つ（`data-zoom="still"`）。終われば true */
async function waitZoomStill(page, timeout = 5000) {
    return page.waitForFunction(() => document.querySelector('[data-testid="home-japan-map-wrap"]')?.getAttribute("data-zoom") === "still", null, { timeout }).then(() => true).catch(() => false);
}

/**
 * ホームの日本地図は 2026-12-02（札 journey.photo-ios#796）から下のほうの行「日本地図から探す」に畳んである
 * （`HomeMoreRows`・`<details>`）。閉じていたら行を押して開く（地図から県へ行って戻った `#pref=` のときは開いて出る）
 */
async function openHomeMap(page) {
    await page.evaluate(() => {
        const d = document.querySelector('[data-testid="home-map-details"]');
        if (d && !d.open) d.querySelector("summary")?.click();
    });
    await page.waitForFunction(() => document.querySelector('[data-testid="home-map-details"]')?.open === true, null, { timeout: 5000 }).catch(() => {});
}

/**
 * **上のバーの幅ごとの形**（2026-12-02 札 journey.photo-ios#796 の確かめ役）。jsdom は幅を測れないので、実ブラウザで幅ごとに見る:
 *  - ロゴ「Journey Photo」が切れない（字の `scrollWidth` が箱に収まる）
 *  - ログイン中は、iPhone でも 400px 未満では「アプリ」を出さない。360px 未満はふきだしを ☰ の中へ移す
 *  - 見えている押せるものの中心どうしが 50px 以上離れている（人間工学の「必ず」3）
 * `SMOKE_ONLY=header` でこの節だけ回す
 */
async function runHeaderWidthChecks(browser, eng) {
    console.log(`\n[${eng}][1h] 上のバーの幅ごとの形`);
    if (!SIGNED_IN_CLIENT_ID) { check(`[${eng}] 上のバー: Client ID が渡っている`, false, "NEXT_PUBLIC_COGNITO_CLIENT_ID が空"); return; }
    const sub = "00000000-0000-4000-8000-00000000beef";
    const now = Math.floor(Date.now() / 1000);
    const common = { sub, exp: now + 3600, iat: now, "cognito:groups": ["user"] };
    const idToken = fakeJwt({ ...common, aud: SIGNED_IN_CLIENT_ID, token_use: "id", "cognito:username": sub, email: "smoke@example.com", email_verified: true });
    const accessToken = fakeJwt({ ...common, client_id: SIGNED_IN_CLIENT_ID, token_use: "access", username: sub, scope: "aws.cognito.signin.user.admin" });
    const IPHONE_UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1";
    for (const signedIn of [false, true]) {
        // 1024 と 1280 は PC（行き先は上の帯・下のタブは出さない・2026-12-24）。1023 はまだ下のタブの側
        for (const w of [320, 360, 375, 390, 414, 440, 1023, 1024, 1280]) {
            const pc = w >= 1024;
            const ctx = await browser.newContext({ viewport: { width: w, height: 800 }, ...(w < 1000 ? { hasTouch: true, isMobile: true, userAgent: IPHONE_UA } : {}), serviceWorkers: "block" });
            await sealContext(ctx);
            if (signedIn) {
                await ctx.route("**://*.execute-api.*.amazonaws.com/**", (route) => route.fulfill({
                    status: 200, contentType: "application/json", headers: { "access-control-allow-origin": "*" },
                    body: JSON.stringify(signedInApiBody(route.request().url(), route.request().method(), [])),
                }));
                await ctx.addInitScript(({ cid, s, id, at, version }) => {
                    try {
                        const k = `CognitoIdentityServiceProvider.${cid}`;
                        localStorage.setItem(`${k}.LastAuthUser`, s);
                        localStorage.setItem(`${k}.${s}.idToken`, id);
                        localStorage.setItem(`${k}.${s}.accessToken`, at);
                        localStorage.setItem(`${k}.${s}.refreshToken`, "smoke");
                        localStorage.setItem(`${k}.${s}.clockDrift`, "0");
                        // 同意の版は `lib/utils/legalConsent.ts` から読んだ値（上の `LEGAL_CONSENT_VERSION`）を書く
                        localStorage.setItem("legal.consent.version", version);
                    } catch { /* 無ければそのまま */ }
                }, { cid: SIGNED_IN_CLIENT_ID, s: sub, id: idToken, at: accessToken, version: LEGAL_CONSENT_VERSION });
            }
            const page = await ctx.newPage();
            const tag = `[${eng}] 上のバー ${signedIn ? "ログイン中" : "ログインの前"} ${w}px`;
            try {
                await gotoSettled(page, `http://localhost:${PORT}/`);
                await waitForHydration(page);
                if (signedIn) await page.waitForSelector('[data-e2e="menu-toggle"]', { timeout: 10000 }).catch(() => {});
                await page.waitForTimeout(800);
                const m = await page.evaluate(() => {
                    const nav = document.querySelector("nav.site-header__nav");
                    const header = nav?.closest("header");
                    const logo = header ? [...header.querySelectorAll("a")].find((a) => /Journey Photo/.test(a.textContent || "")) : null;
                    const text = logo ? [...logo.querySelectorAll("*")].find((e) => e.children.length === 0 && /Journey Photo/.test(e.textContent || "")) ?? logo : null;
                    const shown = nav ? [...nav.querySelectorAll(":scope > a, :scope > button, :scope > div > button")]
                        .filter((e) => e.checkVisibility?.() ?? (e.getClientRects().length > 0)) : [];
                    const centers = shown.map((e) => { const r = e.getBoundingClientRect(); return r.left + r.width / 2; }).sort((a, b) => a - b);
                    const gaps = centers.slice(1).map((c, i) => Math.round(c - centers[i]));
                    const vis = (sel) => { const e = document.querySelector(sel); return !!e && (e.checkVisibility?.() ?? e.getClientRects().length > 0); };
                    return { cut: text ? text.scrollWidth - text.clientWidth : -1, gaps, app: vis('[data-testid="header-app"]'), msg: vis('[data-testid="header-messages"]'),
                        links: [...document.querySelectorAll('[data-testid="header-links"] a')].filter((e) => e.checkVisibility?.() ?? e.getClientRects().length > 0).length,
                        tabbar: vis(".tabbar-capsule"), post: vis('[data-testid="header-post"]'),
                        over: document.documentElement.scrollWidth - window.innerWidth,
                        linksOver: (() => { const l = document.querySelector('[data-testid="header-links"]'); return l ? l.scrollWidth - l.clientWidth : -1; })(),
                        pad: parseFloat(getComputedStyle(document.body).paddingBottom) };
                });
                check(`${tag}: ロゴが切れない`, m.cut === 0, `はみ出し ${m.cut}px`);
                check(`${tag}: 押せるものの中心どうしが 50px 以上`, m.gaps.every((g) => g >= 50), JSON.stringify(m.gaps));
                check(`${tag}: 行き先は${pc ? "上の帯の4本だけ" : "下のタブだけ"}`, m.links === (pc ? 4 : 0) && m.tabbar === !pc, `上 ${m.links}本・下のタブ ${m.tabbar}`);
                if (pc) {
                    check(`${tag}: 上の帯が収まり、下の余白が残らない`, m.over <= 0 && m.linksOver <= 0 && m.pad === 0, JSON.stringify({ over: m.over, linksOver: m.linksOver, pad: m.pad }));
                    // 字だけを 1.3 倍にした人・翻訳した人でも、行き先が右のボタンに重ならない（ロゴ → 行き先の順に省略する）
                    const zoom = await page.evaluate(() => {
                        const links = document.querySelector('[data-testid="header-links"]');
                        const els = [...links.closest("header").querySelectorAll("*")];
                        const sizes = els.map((e) => parseFloat(getComputedStyle(e).fontSize));
                        els.forEach((e, i) => e.style.setProperty("font-size", `${sizes[i] * 1.3}px`, "important"));
                        const right = Math.max(...[...links.querySelectorAll("a")].map((a) => a.getBoundingClientRect().right));
                        const next = document.querySelector("nav.site-header__nav").getBoundingClientRect();
                        return { gap: Math.round(next.left - right), over: Math.round(next.right - window.innerWidth) };
                    });
                    check(`${tag}: 字を1.3倍にしても行き先が右のボタンに重ならない`, zoom.gap >= 0 && zoom.over <= 0, JSON.stringify(zoom));
                    check(`${tag}: 「投稿する」はログイン中だけ`, m.post === signedIn, `出ている: ${m.post}`);
                }
                if (w >= 1000) continue;   // 下は iPhone の幅ごとの形
                if (signedIn) {
                    check(`${tag}: 「アプリ」は 400px 以上だけ`, m.app === (w >= 400), `出ている: ${m.app}`);
                    check(`${tag}: ふきだしは 360px 以上だけ（未満は ☰ の中）`, m.msg === (w >= 360), `出ている: ${m.msg}`);
                } else {
                    check(`${tag}: 「アプリ」は 375px 以上だけ`, m.app === (w >= 375), `出ている: ${m.app}`);
                }
            } catch (e) {
                check(`${tag}: 測れた`, false, String(e?.message ?? e));
            } finally {
                await ctx.close();
            }
        }
    }
}

async function runHomeMapChecks(browser, eng) {
    const shots = process.env.SMOKE_HOME_MAP_SHOTS || "";
    const shot = async (page, name, clip) => {
        if (!shots) return;
        fs.mkdirSync(shots, { recursive: true });
        await page.screenshot({ path: path.join(shots, `${eng}-${name}.png`), ...(clip ? { clip } : {}) });
    };
    console.log(`\n[${eng}][1m] ホームの日本地図（スマホ・タッチ・案C: 地方 → 県）`);
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2, serviceWorkers: "block" });
    await sealContext(ctx);
    // 初めての端末のまま開く（2026-11-12 に初見の手がかりの動きをやめた。何も押さずに待っても選択に見える物が出ないことを下で確かめる）
    const page = await ctx.newPage();
    const bag = attachDiagnostics(page);
    const home = `http://localhost:${PORT}/`;
    await gotoSettled(page, home);
    const hydrated = await waitForHydration(page);
    check(`[${eng}] 地図: Reactがハイドレーションを完了する`, hydrated);
    await openHomeMap(page);
    const map = page.locator('[data-testid="home-japan-map"]');
    await map.scrollIntoViewIfNeeded();
    await page.waitForFunction(() => document.querySelector("a[data-s][tabindex]"), null, { timeout: 10000 }).catch(() => {});

    const wrap = page.locator('[data-testid="home-japan-map-wrap"]');
    const stage = () => wrap.getAttribute("data-stage");
    const panel = page.locator('[data-testid="home-japan-map-panel"]');
    /** 地図の座標（viewBox の単位）→ 画面の px */
    const at = (ux, uy) => page.evaluate(([x, y]) => {
        const svg = document.querySelector("svg.jm"), r = svg.getBoundingClientRect(), vb = svg.getAttribute("viewBox").split(" ").map(Number);
        return { x: r.left + ((x - vb[0]) / vb[2]) * r.width, y: r.top + ((y - vb[1]) / vb[3]) * r.height };
    }, [ux, uy]);
    const toMapTop = () => page.evaluate(() => { const s = document.querySelector('[data-testid="home-japan-map-wrap"]'); window.scrollTo(0, s.getBoundingClientRect().top + scrollY - 80); });
    const state = () => page.evaluate(() => ({
        stage: document.querySelector('[data-testid="home-japan-map-wrap"]').getAttribute("data-stage"),
        tracing: document.querySelector('[data-testid="home-japan-map-wrap"]').classList.contains("jm-tracing"),
        tip: (() => { const t = document.querySelector('[data-testid="home-japan-map-tip"]'); return t && !t.hidden ? t.textContent : null; })(),
        open: (document.querySelector('[data-testid="home-japan-map-panel"]') ? "true" : "false"),
        hash: location.hash, y: Math.round(scrollY),
    }));

    // ── 作り ──
    const base = await page.evaluate(() => ({
        links: document.querySelectorAll("a[data-s][href^='/spots/area/']").length,
        chips: [...document.querySelectorAll('[data-testid="home-japan-map-chips"] button')].map((b) => b.textContent).join(","),
        ta: getComputedStyle(document.querySelector(".jm-wrap")).touchAction,
        callout: getComputedStyle(document.querySelector(".jm-wrap")).webkitTouchCallout,
        // WebKit は標準の userSelect を返さず webkitUserSelect だけを返す（2026-11-09 Deploy Site run 42641617529 で sel が undefined になり落ちた）
        sel: (() => { const cs = getComputedStyle(document.querySelector(".jm-wrap")); return cs.userSelect || cs.webkitUserSelect; })(),
        over: document.documentElement.scrollWidth - innerWidth,
        eyebrow: document.querySelector('[data-testid="home-japan-map-head"]').textContent,
    }));
    check(`[${eng}] 地図: 県の本物のリンクが 47 本・地方チップは 全国＋9`, base.links === 47 && base.chips === "全国,北海道,東北,関東,中部,近畿,中国,四国,九州,沖縄", JSON.stringify(base));
    check(`[${eng}] 地図: 縦スクロールを奪わない（touch-action: pan-y）・長押しで選択が出ない・横に溢れない`, /pan-y/.test(base.ta) && base.sel === "none" && base.over <= 1, JSON.stringify(base));
    check(`[${eng}] 地図: 眉が日本語（日本地図）`, base.eyebrow.includes("日本地図") && !base.eyebrow.includes("PHOTO SPOTS"), base.eyebrow);
    const sizes = await page.evaluate(() => [...document.querySelectorAll('.jm-rchip, [data-testid="home-japan-map-close"]')].map((e) => { const r = e.getBoundingClientRect(), pre = getComputedStyle(e, "::before"); return Math.min(r.width, r.height - (parseFloat(pre.top) || 0) - (parseFloat(pre.bottom) || 0)); }));
    check(`[${eng}] 地図: 地方チップの当たりが 44px 以上`, sizes.length >= 10 && sizes.every((s) => s >= 43.9), JSON.stringify(sizes));

    // ── 何も押さずに待つ（2026-11-12 owner「なんも押してないのに県を選ぶというのわかりづらい」）──
    // 以前は地図が見えて 1.2 秒で、初見の手がかりの動きが本物のなぞりと同じ輪・札・強調・「触れている」を 2.8 秒出していた
    await toMapTop();
    const idle = [];
    for (let i = 0; i < 25; i++) {
        idle.push(await page.evaluate(() => {
            const f = document.querySelector(".jm-finger"), t = document.querySelector('[data-testid="home-japan-map-tip"]');
            return {
                finger: !!f && !f.hidden, tip: t && !t.hidden ? t.textContent : null,
                lit: document.querySelectorAll("path.jm-hov, path.jm-hovr, path.jm-sel").length,
                touching: (document.querySelector('[data-testid="home-japan-map-bar"]')?.textContent ?? "").includes("触れている"),
                open: (document.querySelector('[data-testid="home-japan-map-panel"]') ? "true" : "false"),
            };
        }));
        await page.waitForTimeout(200);
    }
    const shown = idle.filter((x) => x.finger || x.tip || x.lit || x.touching || x.open !== "false");
    check(`[${eng}] 地図: 何も押さずに 5 秒待っても、選んでいる・触れているように見える物（輪・札・強調・「触れている」）が出ない`, shown.length === 0, JSON.stringify(shown[0] ?? {}));
    const labels = await page.evaluate(() => [...document.querySelectorAll('[data-testid="home-japan-map-region"]')].map((b) => {
        const r = b.getBoundingClientRect(), pre = getComputedStyle(b, "::before");
        return { r: b.getAttribute("data-r"), w: r.width, hitH: r.height - parseFloat(pre.top) - parseFloat(pre.bottom) };
    }));
    check(`[${eng}] 地図: 地方名は押せる札で 9 つ・当たりは 44px 以上`, labels.length === 9 && labels.every((l) => l.w >= 43.9 && l.hitH >= 43.9), JSON.stringify(labels));
    // 2026-11-20 owner 判断「このでかい枠が常に出てきて嫌だ」: 選んでいないときは枠を出さない。案内は地図の上の1行（命令ではない）
    const idleGuide = await page.evaluate(() => ({ panel: !!document.querySelector('[data-testid="home-japan-map-panel"]'), guide: document.querySelector('[data-testid="home-japan-map-guide"]')?.textContent ?? null }));
    check(`[${eng}] 地図: 何も選んでいないときは帯の枠が無く、地図の上に案内の1行（命令ではない）`, !idleGuide.panel && idleGuide.guide === "地方を押すと、県の観光スポットが出ます", JSON.stringify(idleGuide));
    await shot(page, "all", await map.boundingBox());

    // ── ひと押し（タップ）: 全国で地方の札 → 拡大 → 県 ──
    await toMapTop();
    await page.waitForTimeout(200);
    let p;
    await page.locator('[data-testid="home-japan-map-region"][data-r="関東"]').tap();
    await page.waitForFunction(() => document.querySelector('[data-testid="home-japan-map-wrap"]').getAttribute("data-stage") === "関東", null, { timeout: 5000 }).catch(() => {});
    await waitZoomStill(page);
    let s = await state();
    check(`[${eng}] 地図: 全国で関東をひと押し → 関東が拡大して開く（県は選ばない・URL は変わらない）`, s.stage === "関東" && s.open === "false" && s.hash === "", JSON.stringify(s));
    // 拡大の動き（260ms）が終わった印（`data-zoom="still"`）を待つ。固定時間（以前は 450ms）は、遅い環境（webkit・run 42647489725）で
    // 動きの途中の viewBox（"152.6 157.7 131.3 168.4"＝全国→関東の道の途中・ease-out の 76%）を読んで落ちた（2026-11-09）
    const zoomStill = await waitZoomStill(page);
    const kanto = await page.evaluate(() => { const r = document.querySelector("svg.jm").getBoundingClientRect(); return { vb: document.querySelector("svg.jm").getAttribute("viewBox"), w: r.width }; });
    check(`[${eng}] 地図: 関東の拡大（動きが終わったあとの viewBox が全国より狭い）`, zoomStill && Number(kanto.vb.split(" ")[2]) < 100, `${kanto.vb} still=${zoomStill}`);
    await shot(page, "region-kanto", await map.boundingBox());
    p = await at(228.5, 255); // 東京
    await page.touchscreen.tap(p.x, p.y);
    const opened = await panel.waitFor({ state: "visible", timeout: 5000 }).then(() => true).catch(() => false);
    await page.waitForFunction(() => (document.querySelector('[data-testid="home-japan-map-panel"]') ? "true" : "false") === "true", null, { timeout: 5000 }).catch(() => {});
    s = await state();
    check(`[${eng}] 地図: 拡大した地方で東京をひと押し → その場に帯が開く（URL は #pref=tokyo・頁は移動しない）`, opened && s.open === "true" && s.hash === "#pref=tokyo" && page.url() === `${home}#pref=tokyo`, JSON.stringify(s));
    const txt = (await panel.textContent()) ?? "";
    check(`[${eng}] 地図: 帯に県名・か所の数・「すべて見る」が出る`, txt.includes("東京都") && /観光スポット \d+か所/.test(txt) && txt.includes("観光スポットをすべて見る"), txt.slice(0, 80));
    await page.waitForTimeout(400);
    const fit = await page.evaluate(() => {
        const r = document.querySelector('[data-testid="home-japan-map-panel"]').getBoundingClientRect();
        return { top: r.top, bottom: r.bottom, left: r.left, right: r.right, h: r.height, vh: innerHeight, vw: innerWidth };
    });
    check(`[${eng}] 地図: 帯が画面からはみ出さず、常設の枠 164px（押し出さない）`, fit.top >= 0 && fit.bottom <= fit.vh && fit.left >= 0 && fit.right <= fit.vw && Math.abs(fit.h - 164) <= 1, JSON.stringify(fit));
    const closeBox = await page.locator('[data-testid="home-japan-map-close"]').boundingBox();
    check(`[${eng}] 地図: 閉じるが 44×44 以上`, !!closeBox && closeBox.width >= 43.9 && closeBox.height >= 43.9, JSON.stringify(closeBox));
    await shot(page, "sheet-tokyo");

    // ── 「すべて見る」→ 戻る で、同じ県の帯が開いたまま・位置も戻る ──
    const yBefore = await settleScroll(page);
    await page.locator('[data-testid="home-japan-map-open"]').tap();
    const went = await page.waitForURL(/\/spots\/area\/tokyo/, { timeout: 15000 }).then(() => true).catch(() => false);
    check(`[${eng}] 地図: 「すべて見る」で県の頁へ移動する`, went, page.url());
    await page.goBack();
    await page.waitForURL(/#pref=tokyo$/, { timeout: 10000 }).catch(() => {});
    await panel.waitFor({ state: "visible", timeout: 10000 }).catch(() => {});
    const yBack = await settleScroll(page);
    const back = await page.evaluate(() => ({
        hash: location.hash, stage: document.querySelector('[data-testid="home-japan-map-wrap"]').getAttribute("data-stage"),
        open: (document.querySelector('[data-testid="home-japan-map-panel"]') ? "true" : "false"),
        title: document.querySelector('[data-testid="home-japan-map-panel"] h3')?.textContent,
    }));
    check(`[${eng}] 地図: 県の頁から戻ると、地図の位置・関東の拡大・東京の帯がそのまま復元される`, Math.abs(yBack - yBefore) <= 24 && back.hash === "#pref=tokyo" && back.stage === "関東" && back.open === "true" && back.title === "東京都", `y ${yBefore}→${yBack} ${JSON.stringify(back)}`);

    // ── 別の県へ切り替え → 戻るで閉じる（頁は離れない）──
    await settleScroll(page);
    p = await at(213, 245); // 山梨・埼玉の近く（関東の画面のなか）
    const sw0 = await state();
    p = await at(215, 232); // 栃木〜群馬の南（関東の画面）
    await page.touchscreen.tap(p.x, p.y);
    await page.waitForTimeout(500);
    const sw = await state();
    check(`[${eng}] 地図: 別の県をひと押しするとその場で切り替わる（履歴は差し替え）`, sw.open === "true" && sw.hash !== sw0.hash && /^#pref=/.test(sw.hash), JSON.stringify({ sw0, sw }));
    await page.goBack();
    await page.waitForFunction(() => (document.querySelector('[data-testid="home-japan-map-panel"]') ? "true" : "false") === "false", null, { timeout: 5000 }).catch(() => {});
    const closedByBack = await page.evaluate(() => ({ hash: location.hash, open: (document.querySelector('[data-testid="home-japan-map-panel"]') ? "true" : "false"), path: location.pathname }));
    check(`[${eng}] 地図: ブラウザの戻るで帯が閉じる（頁は離れない）`, closedByBack.open === "false" && closedByBack.hash === "" && closedByBack.path === "/", JSON.stringify(closedByBack));

    // ── 地方チップ・一覧チップ（なぞれなくても全県へ行ける）──
    await page.locator('[data-chip="九州"]').tap();
    await page.waitForFunction(() => document.querySelector('[data-testid="home-japan-map-wrap"]').getAttribute("data-stage") === "九州", null, { timeout: 5000 }).catch(() => {});
    await waitZoomStill(page);
    check(`[${eng}] 地図: 地方チップ「九州」で拡大する`, (await stage()) === "九州");
    await page.locator('button[aria-controls="home-japan-map-list"]').first().tap();
    await page.locator('button[data-pick="kagoshima"]').tap();
    await page.waitForFunction(() => document.querySelector('[data-testid="home-japan-map-panel"] h3')?.textContent === "鹿児島県", null, { timeout: 5000 }).catch(() => {});
    await page.waitForTimeout(400);
    await settleScroll(page);
    const south = await page.evaluate(() => {
        const a = document.querySelector('a[data-s="kagoshima"] rect.jm-hit').getBoundingClientRect();
        const sh = document.querySelector('[data-testid="home-japan-map-panel"]').getBoundingClientRect();
        return { aTop: a.top, aMid: a.top + a.height / 2, sTop: sh.top, sBottom: sh.bottom, vh: innerHeight, open: (document.querySelector('[data-testid="home-japan-map-panel"]') ? "true" : "false") };
    });
    check(`[${eng}] 地図: 一覧チップで鹿児島を選ぶ（九州へ拡大・帯が開く）。県の中心が帯に隠れず、帯は画面に収まる`, south.open === "true" && south.aMid <= south.sTop + 1 && south.sBottom <= south.vh + 1, JSON.stringify(south));
    await shot(page, "sheet-kagoshima");
    await page.locator('[data-testid="home-japan-map-close"]').tap();
    await page.waitForFunction(() => (document.querySelector('[data-testid="home-japan-map-panel"]') ? "true" : "false") === "false", null, { timeout: 5000 }).catch(() => {});
    await page.locator('[data-chip="沖縄"]').tap();
    await page.waitForTimeout(300);
    check(`[${eng}] 地図: 地方チップ「沖縄」は拡大せず、沖縄県の帯を開く`, (await stage()) === "all" && ((await panel.textContent()) ?? "").includes("沖縄県"));
    await shot(page, "sheet-okinawa");
    await page.locator('[data-chip="全国"]').tap();

    // ── chromium だけ: 本物のタッチ入力（CDP）で なぞり・縦スクロール・取り消し ──
    if (eng === "chromium") {
        const cdp = await ctx.newCDPSession(page);
        const touch = (type, pts) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints: pts.map((q, i) => ({ x: q[0], y: q[1], id: i })) });
        const sleep = (ms) => page.waitForTimeout(ms);
        await sleep(500);
        // 縦スクロール: 地図の上から縦にドラッグ → ページが動く・なぞりは始まらない
        await toMapTop(); await sleep(300);
        const y0 = (await state()).y;
        let q = await at(240, 252);
        await touch("touchStart", [[q.x, q.y]]);
        for (let i = 1; i <= 10; i++) { await touch("touchMove", [[q.x, q.y - i * 12]]); await sleep(16); }
        await touch("touchEnd", []);
        await sleep(300);
        s = await state();
        check(`[${eng}] 実タッチ: 地図の上からの縦ドラッグはページをスクロールし、なぞりは始まらない`, s.y > y0 + 40 && !s.tracing && s.stage === "all", JSON.stringify({ y0, s }));
        // 長押し → なぞり（札は地方名）→ 離す → 地方が開く
        await toMapTop(); await sleep(300);
        q = await at(240, 252);
        await touch("touchStart", [[q.x, q.y]]);
        await page.waitForFunction(() => document.querySelector('[data-testid="home-japan-map-wrap"]').classList.contains("jm-tracing"), null, { timeout: 2000 }).catch(() => {});
        await sleep(100);
        s = await state();
        check(`[${eng}] 実タッチ: 長押しでなぞりが始まり、札に地方名（関東）が出る`, s.tracing && s.tip && s.tip.includes("関東"), JSON.stringify(s));
        await shot(page, "trace-all");
        await touch("touchEnd", []);
        await sleep(500);
        await waitZoomStill(page);
        s = await state();
        check(`[${eng}] 実タッチ: 長押しで見えていた関東で離す → 関東が拡大（県は選ばない）`, s.stage === "関東" && s.open === "false" && !s.tracing, JSON.stringify(s));
        // 横寄り: 拡大した地方の中で、待たずになぞり開始 → 離すと県を選ぶ
        await toMapTop(); await sleep(300);
        q = await at(222, 262);
        await touch("touchStart", [[q.x, q.y]]);
        for (let i = 1; i <= 14; i++) { await touch("touchMove", [[q.x + i * 8, q.y]]); await sleep(16); }
        s = await state();
        const shown = s.tip;
        check(`[${eng}] 実タッチ: 横寄りに動かすと、長押しを待たずになぞりが始まり、県名の札が出る`, s.tracing && !!shown, JSON.stringify(s));
        await shot(page, "trace-region");
        await touch("touchEnd", []);
        await sleep(500);
        s = await state();
        const sel = (await page.locator('[data-testid="home-japan-map-panel"] h3').textContent()) ?? "";
        check(`[${eng}] 実タッチ: 離すと、画面に見えていた県が選ばれる（札の県＝選ばれた県）`, s.open === "true" && /^#pref=/.test(s.hash) && shown.startsWith(sel), JSON.stringify({ s, shown, sel }));
        // 地図の外で離す → 取り消し
        const hash0 = (await state()).hash;
        await toMapTop(); await sleep(300);
        q = await at(232, 250);
        await touch("touchStart", [[q.x, q.y]]);
        await sleep(400);
        const out = await page.evaluate(() => { const r = document.querySelector('[data-testid="home-japan-map-wrap"]').getBoundingClientRect(); return [r.left + 20, r.top - 30]; });
        await touch("touchMove", [[out[0], out[1]]]);
        await sleep(150);
        s = await state();
        const cancelTip = s.tip;
        await touch("touchEnd", []);
        await sleep(300);
        const s2 = await state();
        check(`[${eng}] 実タッチ: 地図の外で離すと「離すと取り消し」→ 選択は変わらない`, !!cancelTip && cancelTip.includes("取り消し") && s2.hash === hash0, JSON.stringify({ cancelTip, hash0, after: s2.hash }));
        // 2 本指: なぞり中に 2 本目 → 取り消し
        await toMapTop(); await sleep(300);
        q = await at(232, 250);
        await touch("touchStart", [[q.x, q.y]]);
        await sleep(450);
        const tr = (await state()).tracing;
        await touch("touchStart", [[q.x, q.y], [q.x + 80, q.y + 80]]);
        await sleep(150);
        s = await state();
        await touch("touchEnd", []);
        await sleep(300);
        check(`[${eng}] 実タッチ: なぞり中の 2 本目の指で取り消し（札が消える）`, tr && !s.tracing && s.tip === null, JSON.stringify({ tr, s }));
        // 慣性スクロール中の止めタップ: 地方が開かない（click が来ない）
        await page.locator('[data-chip="全国"]').tap();
        await sleep(500);
        let stopped = 0, total = 0;
        // 触れた瞬間に送りが続いていたか（頁の中で測る。外から見てから触れると、その間に止まることがある）
        await page.evaluate(() => {
            let last = -1e9;
            addEventListener("scroll", () => { last = performance.now(); }, { capture: true, passive: true });
            addEventListener("touchstart", () => { window.__movingAtTouch = performance.now() - last < 50; }, { capture: true, passive: true });
        });
        // 数えるのは**指が触れた時に送りが続いていた回だけ**。機械が混むと、触れる前に惰性が止まってふつうの
        // タップになり、地方が開くのが正しい（それを失敗と数えて、関係のない変更の検査を止めていた・2026-12-22）。
        // 続いていた回を 3 回ぶん集める（最大 9 回試す。1 回も作れなければ下の total >= 1 で落ちる）
        for (let trial = 0; trial < 9 && total < 3; trial++) {
            await page.evaluate(() => window.scrollTo(0, 0)); await sleep(300);
            const mapY = await page.evaluate(() => document.querySelector('[data-testid="home-japan-map-wrap"]').getBoundingClientRect().top + scrollY);
            await page.evaluate((v) => window.scrollTo(0, v), Math.max(0, mapY - 900)); await sleep(300);
            await touch("touchStart", [[195, 720]]);
            for (let k = 1; k <= 12; k++) { await touch("touchMove", [[195, 720 - k * 28]]); await sleep(8); }
            await touch("touchEnd", []);
            await sleep(60 + (trial % 3) * 40);
            const moving = await page.evaluate(() => new Promise((done) => {
                const y = scrollY;
                requestAnimationFrame(() => requestAnimationFrame(() => done(Math.abs(scrollY - y) > 1)));
            }));
            if (!moving) continue;
            const mp = await page.evaluate(() => { const r = document.querySelector('[data-testid="home-japan-map-wrap"]').getBoundingClientRect(); return [r.top, r.bottom]; });
            const ty = Math.min(Math.max(mp[0] + 200, 120), 700);
            if (!(ty > mp[0] && ty < mp[1])) continue;
            await touch("touchStart", [[240, ty]]); await sleep(50); await touch("touchEnd", []);
            if (!(await page.evaluate(() => window.__movingAtTouch))) {
                await sleep(500);
                await page.locator('[data-chip="全国"]').tap();
                await sleep(500);
                continue;
            }
            total++;
            await sleep(500);
            if ((await stage()) === "all") stopped++;
        }
        check(`[${eng}] 実タッチ: 慣性スクロール中に指で止めただけでは、地方が開かない（${stopped}/${total} 回）`, total >= 1 && stopped === total, `${stopped}/${total}`);
    }

    const real = bag.pageErrors.filter((m) => !isExpectedNetworkNoise(m));
    check(`[${eng}] 地図: 実行時のJSエラーが無い`, real.length === 0, real.slice(0, 2).join(" / "));
    await ctx.close();

    // ── PC: キーボードとホイール ──
    console.log(`\n[${eng}][1m] ホームの日本地図（PC・キーボード）`);
    const dctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, serviceWorkers: "block" });
    await sealContext(dctx);
    const dpage = await dctx.newPage();
    const dbag = attachDiagnostics(dpage);
    await gotoSettled(dpage, home);
    await waitForHydration(dpage);
    await openHomeMap(dpage);
    await dpage.locator('[data-testid="home-japan-map"]').scrollIntoViewIfNeeded();
    await dpage.waitForFunction(() => document.querySelector("a[data-s][tabindex]"), null, { timeout: 10000 }).catch(() => {});
    const dsheet = dpage.locator('[data-testid="home-japan-map-panel"]');
    // 2026-11-20 owner 判断「このでかい枠が常に出てきて嫌だ」: 選んでいないときは枠を出さず、案内は地図の上の1行だけ
    const dguide = (await dpage.locator('[data-testid="home-japan-map-guide"]').textContent()) ?? "";
    check(`[${eng}] 地図(PC): 選んでいないときは帯の枠が無く、地図の上に案内の1行が出る`, (await dsheet.count()) === 0 && dguide === "地方を押すと、県の観光スポットが出ます", dguide);
    // 全国: 枠に Tab で入り、矢印で地方を移り、Enter で拡大
    await dpage.focus('[data-testid="home-japan-map-wrap"]');
    await dpage.keyboard.press("ArrowRight");
    const live = (await dpage.locator('[data-testid="home-japan-map-status"]').textContent()) ?? "";
    check(`[${eng}] 地図(PC): 全国で矢印キーを押すと地方が読み上げられる`, /県/.test(live), live);
    await dpage.keyboard.press("Enter");
    await dpage.waitForFunction(() => document.querySelector('[data-testid="home-japan-map-wrap"]').getAttribute("data-stage") !== "all", null, { timeout: 5000 }).catch(() => {});
    await waitZoomStill(dpage);
    const stg = await dpage.locator('[data-testid="home-japan-map-wrap"]').getAttribute("data-stage");
    check(`[${eng}] 地図(PC): Enter で地方が拡大する`, stg !== "all", String(stg));
    // 拡大した地方: 県のリンクへ焦点・矢印で隣の県・Enter で帯・Esc で閉じる
    await dpage.locator('[data-chip="関東"]').click();
    await dpage.waitForFunction(() => document.querySelector('[data-testid="home-japan-map-wrap"]').getAttribute("data-stage") === "関東", null, { timeout: 5000 }).catch(() => {});
    await waitZoomStill(dpage);
    const stop = await dpage.evaluate(() => document.querySelectorAll("a[data-s][tabindex='0']").length);
    check(`[${eng}] 地図(PC): 拡大した地方では県のリンクの止まり先は 1 か所`, stop === 1, String(stop));
    await dpage.focus('a[data-s="tochigi"]');
    await dpage.keyboard.press("ArrowDown");
    const moved = await dpage.evaluate(() => document.activeElement?.getAttribute("data-s"));
    check(`[${eng}] 地図(PC): 矢印キーで隣の県へ焦点が動く（開かない）`, !!moved && moved !== "tochigi" && (await dsheet.count()) === 0, String(moved));
    await dpage.keyboard.press("Enter");
    await dpage.waitForFunction(() => (document.querySelector('[data-testid="home-japan-map-panel"]') ? "true" : "false") === "true", null, { timeout: 5000 }).catch(() => {});
    // **帯が開いたあとも頁が移らないこと**を、県の頁の取り寄せが終わるまで待ってから見る（2026-11-20）。
    // 以前は Enter で `<Link>` の移動（県の頁へ）も裏で始まっていて、帯が開いた直後に見ると「/」のまま＝通り、
    // 取り寄せが Esc より先に終わった回だけ頁ごと県の頁へ移って、次の Esc の行が null で落ちた（run 44815049595 の1回目）。
    // 取り寄せ（`/spots/area/…` の RSC）は sealed の手元のサーバーから来るので、通信が静まれば決着している
    await dpage.waitForLoadState("networkidle", { timeout: 5000 }).catch(() => {});
    await dpage.waitForTimeout(300);
    const en = await dpage.evaluate(() => ({ path: location.pathname, hash: location.hash, focus: document.activeElement?.getAttribute("data-testid"), title: document.querySelector('[data-testid="home-japan-map-panel"] h3')?.textContent }));
    check(`[${eng}] 地図(PC): Enter で頁を移動せず帯が開き、焦点が帯へ移る`, en.path === "/" && /^#pref=/.test(en.hash) && en.focus === "home-japan-map-panel", JSON.stringify(en));
    await dpage.keyboard.press("Escape");
    await dpage.waitForFunction(() => (document.querySelector('[data-testid="home-japan-map-panel"]') ? "true" : "false") === "false", null, { timeout: 5000 }).catch(() => {});
    const esc = await dpage.evaluate(() => ({ open: (document.querySelector('[data-testid="home-japan-map-panel"]') ? "true" : "false"), focus: document.activeElement?.getAttribute("data-s"), hash: location.hash, stage: document.querySelector('[data-testid="home-japan-map-wrap"]')?.getAttribute("data-stage") ?? `(地図が無い: ${location.pathname})` }));
    check(`[${eng}] 地図(PC): Esc で帯が閉じて焦点が県のリンクへ戻る（地方は拡大のまま）`, esc.open === "false" && esc.focus === moved && esc.hash === "" && esc.stage === "関東", JSON.stringify(esc));
    await dpage.keyboard.press("Escape");
    const esc2 = await dpage.locator('[data-testid="home-japan-map-wrap"]').getAttribute("data-stage");
    check(`[${eng}] 地図(PC): もう一度 Esc で全国へ戻る`, esc2 === "all", String(esc2));
    // ホイール: 地図の上でも頁がスクロールする（拡大に使わない）
    const box = await dpage.locator("svg.jm").boundingBox();
    const w0 = await dpage.evaluate(() => scrollY);
    await dpage.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await dpage.mouse.wheel(0, 300);
    await dpage.waitForTimeout(400);
    const w1 = await dpage.evaluate(() => scrollY);
    const vb = await dpage.evaluate(() => document.querySelector("svg.jm").getAttribute("viewBox"));
    check(`[${eng}] 地図(PC): 地図の上のホイールは頁をスクロールし、拡大しない`, w1 > w0 && /^0\.0 0\.0 360\.0 /.test(vb), `scrollY ${w0}→${w1} viewBox=${vb}`);
    // マウス: 動かすだけで名前の札
    const m2 = await dpage.locator("svg.jm").boundingBox();
    await dpage.mouse.move(m2.x + (240 / 360) * m2.width, m2.y + (252 / 461.8) * m2.height);
    await dpage.waitForTimeout(150);
    const mtip = await dpage.evaluate(() => { const t = document.querySelector('[data-testid="home-japan-map-tip"]'); return t && !t.hidden ? t.textContent : null; });
    check(`[${eng}] 地図(PC): マウスを動かすだけで名前の札が出る`, !!mtip && mtip.includes("関東"), String(mtip));
    await shot(dpage, "pc-closed");
    const dreal = dbag.pageErrors.filter((m) => !isExpectedNetworkNoise(m));
    check(`[${eng}] 地図(PC): 実行時のJSエラーが無い`, dreal.length === 0, dreal.slice(0, 2).join(" / "));
    await dctx.close();
}


// 「行きたい」から開いた登録の頁で、主ボタン（登録して保存）が最初の画面で見えるか（2026-11-24・札 journey.photo-ios#432）。
// 押すためのボタンが下のタブの裏に入り、送らないと見えなかった（375×667・390×844 の両方）。jsdom では寸法が測れないのでここで見る
async function runSignupFoldChecks(browser, eng) {
    for (const [w, h] of [[375, 667], [390, 844]]) {
        const ctx = await browser.newContext({ viewport: { width: w, height: h }, hasTouch: true, isMobile: true, serviceWorkers: "block" });
        await sealContext(ctx);
        // 未ログインで「行きたい」を押したときの端末の控え（`lib/utils/guestSpots.ts`）を先に置く
        await ctx.addInitScript(() => {
            try {
                localStorage.setItem("jp.guestSpots", JSON.stringify([{ k: "SPOT-smoke", name: "伏見稲荷大社", place: "京都府 京都市伏見区" }]));
            } catch { /* 無ければ下の検査が落ちて知らせる */ }
        });
        const page = await ctx.newPage();
        const tag = `[${eng}] ${w}x${h} 行きたいから登録`;
        try {
            await gotoSettled(page, `http://localhost:${PORT}/signup?next=${encodeURIComponent("/spots/smoke")}&via=wish`);
            await page.waitForSelector('[data-testid="signup-wish"]', { timeout: 20000 });
            const r = await page.evaluate(() => {
                const btn = document.querySelector('main button[type="submit"]')?.getBoundingClientRect();
                // 画面の下に貼り付いた帯（下のタブ）の上端。無ければ画面の下端
                const bars = [...document.querySelectorAll("body *")].filter((e) => {
                    const st = getComputedStyle(e); const b = e.getBoundingClientRect();
                    return (st.position === "fixed" || st.position === "sticky") && b.bottom >= innerHeight - 40 && b.height > 30 && b.height < 140 && b.width > innerWidth * 0.5;
                });
                const limit = Math.min(innerHeight, ...bars.map((e) => e.getBoundingClientRect().top));
                return btn ? { bottom: Math.round(btn.bottom), limit: Math.round(limit), text: document.querySelector('main button[type="submit"]').textContent } : null;
            });
            check(`${tag}: 主ボタン「登録して保存」が送らずに見える（下のタブに隠れない）`,
                !!r && r.text.includes("登録して保存") && r.bottom <= r.limit, r ? `ボタンの下端 ${r.bottom} / タブの上端 ${r.limit}` : "ボタンが無い");
        } catch (e) {
            check(`${tag}: 主ボタン「登録して保存」が送らずに見える（下のタブに隠れない）`, false, String(e).slice(0, 200));
        } finally {
            await ctx.close();
        }
    }
}

// ログインと登録の頁の「Apple でサインイン」「Google でログイン」（札 journey.photo-ios#730）。
// サーバーの status が Web の宛先を返したときだけボタンが出ること・並び（Apple → Google → 欄）・当たり 44・
// 押したら Apple の画面を開き、ID トークンと元の nonce（SHA-256 が Apple に渡した値）をサーバーへ渡すことを、本物のブラウザで見る。
// 外（Apple・Google・API）は偽物で受ける（密閉は `sealContext`。後から足した route が先に効く）
async function runFederatedChecks(browser, eng) {
    const APPLE_WEB = "com.journeyphoto.web";
    const GOOGLE_WEB = "280167931666-00gh6an2dpgg2rsmrdn8phgapgcpsrv1.apps.googleusercontent.com";
    for (const [w, h] of [[375, 667], [390, 664], [390, 844]]) {
        const ctx = await browser.newContext({ viewport: { width: w, height: h }, hasTouch: true, isMobile: true, serviceWorkers: "block" });
        await sealContext(ctx);
        const posts = [];
        await ctx.route(/\/auth\/(apple|google)\/status$/, (route) => {
            const p = new URL(route.request().url()).pathname;
            const webClientId = p.includes("apple") ? APPLE_WEB : GOOGLE_WEB;
            return route.fulfill({ status: 200, contentType: "application/json", headers: { "access-control-allow-origin": "*" }, body: JSON.stringify({ available: true, webClientId }) });
        });
        await ctx.route(/\/auth\/(apple|google)$/, (route) => {
            if (route.request().method() === "OPTIONS") {
                return route.fulfill({ status: 204, headers: { "access-control-allow-origin": "*", "access-control-allow-headers": "content-type", "access-control-allow-methods": "POST" } });
            }
            posts.push({ url: route.request().url(), body: route.request().postDataJSON() });
            return route.fulfill({ status: 409, contentType: "application/json", headers: { "access-control-allow-origin": "*" }, body: JSON.stringify({ error: "サインイン中です。少し待ってからお試しください" }) });
        });
        // Apple の部品の偽物: init の中身を残し、signIn で同じ state の答えを返す
        await ctx.route("https://appleid.cdn-apple.com/**", (route) => route.fulfill({ status: 200, contentType: "text/javascript", body: `
            window.__appleInits = [];
            window.AppleID = { auth: { init: (c) => window.__appleInits.push(c), signIn: () => {
                const c = window.__appleInits[window.__appleInits.length - 1];
                window.__appleSignedInAt = performance.now();
                return Promise.resolve({ authorization: { id_token: "smoke.apple.token", code: "smoke-code", state: c.state } });
            } } };` }));
        // Google の部品の偽物: ボタンの形だけ描く（本物は Google の iframe）
        await ctx.route("https://accounts.google.com/gsi/client", (route) => route.fulfill({ status: 200, contentType: "text/javascript", body: `
            window.__googleInits = [];
            window.google = { accounts: { id: { initialize: (c) => window.__googleInits.push(c),
                renderButton: (el, o) => { window.__googleTheme = o.theme; el.innerHTML = '<div role="button" style="height:40px;width:' + o.width + 'px;border-radius:20px;background:#fff">Google でログイン</div>'; } } } };` }));
        const page = await ctx.newPage();
        const bag = attachDiagnostics(page);
        const tag = `[${eng}] ${w}x${h} Apple・Google`;
        try {
            await gotoSettled(page, `http://localhost:${PORT}/login`);
            await page.waitForSelector('[data-testid="federated-apple"]:not([disabled])', { timeout: 20000 });
            await page.waitForFunction(() => (window.__googleInits ?? []).length > 0, null, { timeout: 10000 });
            const r = await page.evaluate(() => {
                const rect = (sel) => document.querySelector(sel)?.getBoundingClientRect();
                const apple = rect('[data-testid="federated-apple"]');
                const google = rect('[data-testid="federated-google"]');
                const email = rect("#login-email");
                return {
                    apple: apple && { top: apple.top, h: apple.height, w: apple.width },
                    google: google && { top: google.top, h: google.height },
                    email: email && { top: email.top },
                    text: document.querySelector('[data-testid="federated-signin"]')?.textContent ?? "",
                    scrollW: document.documentElement.scrollWidth, innerW: innerWidth,
                    init: window.__appleInits[window.__appleInits.length - 1],
                };
            });
            check(`${tag}: Apple → Google → メールの欄の順に並ぶ`, !!r.apple && !!r.google && !!r.email && r.apple.top < r.google.top && r.google.top < r.email.top
                && /Apple で続ける.*またはメールアドレスで/.test(r.text), JSON.stringify({ a: r.apple, g: r.google, e: r.email }));
            check(`${tag}: Apple のボタンの当たりは 44 以上・Google の部品は 40`, !!r.apple && r.apple.h >= 44 && !!r.google && r.google.h >= 40, JSON.stringify({ a: r.apple, g: r.google }));
            check(`${tag}: 横に送らない`, r.scrollW <= r.innerW, `${r.scrollW} > ${r.innerW}`);
            // 2026-11-25 owner「バランス悪く見える」: Apple と Google は同じ白の形（Google の部品は `outline`）、同じ高さ・幅・左端
            const look = await page.evaluate(() => {
                const a = document.querySelector('[data-testid="federated-apple"] > span')?.getBoundingClientRect();
                const g = document.querySelector('[data-testid="federated-google"]')?.getBoundingClientRect();
                return { a: a && [Math.round(a.left), Math.round(a.width), Math.round(a.height)], g: g && [Math.round(g.left), Math.round(g.width), Math.round(g.height)], theme: window.__googleTheme };
            });
            check(`${tag}: Apple と Google のボタンは同じ白の形・同じ高さ 40・同じ幅と左端`, look.theme === "outline" && JSON.stringify(look.a) === JSON.stringify(look.g) && look.a?.[2] === 40, JSON.stringify(look));
            // 開いた直後にフォームが全部見えて押せる（2026-11-25 owner の写真: パスワードの欄とログインのボタンが下のタブの裏に入っていた）。
            // ログインと新規登録の頁は下のタブを出さない（アプリのログイン画面と同じ）。背の低い画面は詰めた形（`AUTH_STACK_CLASS`）
            const open = await page.evaluate(() => {
                const bar = document.querySelector('nav[aria-label="メインメニュー"]');
                const barShown = !!bar && bar.getBoundingClientRect().height > 0 && getComputedStyle(bar).display !== "none";
                const hits = ["#login-password", 'form button[type="submit"]', 'form a[href^="/signup"]'].map((sel) => {
                    const el = document.querySelector(sel); const b = el.getBoundingClientRect();
                    const at = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2);
                    return [sel, Math.round(b.bottom), b.bottom <= innerHeight && !!at && (at === el || el.contains(at))];
                });
                return { scrollY: Math.round(scrollY), innerH: innerHeight, barShown, hits };
            });
            check(`${tag}: ログインの頁は下のタブを出さない`, !open.barShown, JSON.stringify(open));
            check(`${tag}: 開いた直後に、送らずにパスワードの欄・ログインする・新規登録するが全部見えて押せる`, open.scrollY === 0 && open.hits.every(([, , ok]) => ok), JSON.stringify(open));
            check(`${tag}: Apple に渡す戻り先は /login・ポップアップ`, r.init?.redirectURI === `http://localhost:${PORT}/login` && r.init?.usePopup === true && r.init?.clientId === APPLE_WEB, JSON.stringify(r.init));
            await page.locator('[data-testid="federated-apple"]').click();
            await page.waitForSelector("#login-fed-error", { timeout: 10000 });
            const post = posts.find((p) => p.url.endsWith("/auth/apple"));
            const hashed = post ? await page.evaluate(async (raw) => Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(raw))), (b) => b.toString(16).padStart(2, "0")).join(""), post.body.nonce) : "";
            check(`${tag}: 押すと Apple を開き、ID トークンと元の nonce をサーバーへ渡す`, !!post && post.body.identityToken === "smoke.apple.token" && hashed === r.init.nonce,
                post ? JSON.stringify({ ...post.body, nonce: "…" }) : "送っていない");
            const err = await page.locator("#login-fed-error").textContent();
            check(`${tag}: 断られたらサーバーの一文を出す`, err === "サインイン中です。少し待ってからお試しください。", String(err));
            const real = bag.pageErrors.filter((m) => !isExpectedNetworkNoise(m));
            check(`${tag}: 実行時のJSエラーが無い`, real.length === 0, real.slice(0, 2).join(" / "));
            // 登録の頁にも出る
            await gotoSettled(page, `http://localhost:${PORT}/signup`);
            await page.waitForSelector('[data-testid="federated-apple"]', { timeout: 20000 });
            const st = await page.locator('[data-testid="federated-apple"]').textContent();
            check(`${tag}: 登録の頁は「Apple で登録」`, (st ?? "").includes("Apple で登録"), String(st));
        } catch (e) {
            check(`${tag}: ボタンが出て、押すとサーバーへ渡る`, false, String(e).slice(0, 200));
        } finally {
            reportDiagnostics(tag, bag);
            await ctx.close();
        }
    }
}

async function launchEngine(eng) {
    const type = BROWSER_TYPES[eng];
    if (!type) { console.log(`\n(未知のエンジン ${eng} をスキップ)`); return null; }
    try {
        return await type.launch({
            executablePath: eng === "chromium" ? resolveChromium() : undefined,
            args: eng === "chromium" ? ["--no-sandbox"] : [],
        });
    } catch (e) {
        // ローカルに未インストールのエンジンはスキップ（CI では playwright install 済み）。
        console.log(`\n  ⚠️ ${eng} を起動できないためスキップ: ${String(e.message).split("\n")[0]}`);
        return null;
    }
}

async function main() {
    if (!EXTERNAL_PORT && !fs.existsSync(path.join(OUT, "index.html"))) {
        console.error("out/index.html がありません。先に npm run build を実行してください。");
        process.exit(1);
    }
    const server = EXTERNAL_PORT ? { close() {} } : await serveOut();
    // 「起動できたエンジン」と「頼まれたのに起動できなかったエンジン」を分けて持つ。
    // 以前は最後に ENGINES をそのまま並べて「全パス」と出していたので、
    // CI で WebKit が起動できなくても「chromium, webkit で全パス」と表示され、
    // Safari 側の確認が抜けたまま緑になっていた。
    const ranEngines = [];
    const skipped = [];
    try {
        for (const eng of ENGINES) {
            const browser = await launchEngine(eng);
            if (!browser) { skipped.push(eng); continue; }
            ranEngines.push(eng);
            console.log(`\n===== エンジン: ${eng} =====`);
            try {
                // `SMOKE_ONLY` は手元の確認用（homemap・header・signupfold・federated のどれか1つだけ回す）
                const only = process.env.SMOKE_ONLY;
                if (!only) await runChecks(browser, eng);
                if (!only || only === "homemap") await runHomeMapChecks(browser, eng);
                if (!only || only === "header") await runHeaderWidthChecks(browser, eng);
                if (!only || only === "signupfold") await runSignupFoldChecks(browser, eng);
                if (!only || only === "federated") await runFederatedChecks(browser, eng);
            } finally {
                await browser.close();
            }
        }
    } finally {
        server.close();
    }

    if (ranEngines.length === 0) {
        console.error("\n💥 実行できたエンジンがありません（ブラウザ未インストール）");
        process.exit(1);
    }
    if (skipped.length > 0) {
        // SMOKE_ENGINES を明示している＝CI で意図して指定している。
        // そこで起動できないのは環境の不備なので、黙って通さない。
        // 指定が無い（＝ローカルの既定）ときだけ、未インストールを許す。
        const explicit = !!process.env.SMOKE_ENGINES;
        const msg = `起動できなかったエンジン: ${skipped.join(", ")}`;
        if (explicit) {
            console.error(`\n💥 ${msg} — SMOKE_ENGINES で指定されているため失敗にします`);
            process.exit(1);
        }
        console.warn(`\n⚠️ ${msg}（未指定のためスキップ）`);
    }
    if (failures.length > 0) {
        console.error(`\n💥 スモークテスト失敗: ${failures.length}件 — デプロイを中止します`);
        process.exit(1);
    }
    console.log(`\n🎉 ブラウザ・スモークテスト全パス（エンジン: ${ranEngines.join(", ")}）`);
}

main().catch((e) => { console.error(e); process.exit(1); });
