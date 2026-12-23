/**
 * fix-cdn-static-behavior.js
 *
 * 「初回アクセスで CSS/JS が落ちて崩れる」の根本対策。
 *
 * 原因: OGP用の Lambda@Edge（viewer-request / origin-response）が
 * 既定のキャッシュ動作に付いており、/_next/static/* の CSS/JS も含めた
 * 全リクエストで実行される。1ページ開くと十数本のアセットを同時取得するため、
 * エッジがコールドな初回アクセスで同時起動に失敗すると CloudFront が 503 を返し、
 * その分の CSS/JS が欠落する（並列取得で実際に 503 を再現済み）。
 *
 * 対策: /_next/static/* 専用のキャッシュ動作を追加し、Lambda@Edge を外す。
 * 静的なハッシュ付きファイルに OGP 書き換えは不要なので、機能上の影響はない。
 * 1ページあたりの Lambda@Edge 実行が十数回 → 1回になり、コストと遅延も下がる。
 *
 * 🔴 **画像も外す（2026-12-23）。** `/images` などは既定の動作のままで、画像の多い頁で 503 が出ていた。本番の海外の頁を
 * 開いて数えると、220 の要求のうち 63 が `LambdaLimitExceeded`（写真と国旗が割れる）。県の一覧と `/spots` でも出ていた。
 *
 * 🔴 **アプリ向けのデータも外す（2026-12-23）。** アプリは観光スポットの束（`/app/data/spot-feed/<区分>.json`）を
 * 要る分だけ同時に読む。本番で 133 個を同時に取ると 82 個が同じ 503 だった（すぐもう一度で 61 個。控えに乗っていても
 * viewer-request は毎回動く）。中身は拡張子つきの JSON だけで、頁の書き換えは要らない。`/app` の頁を将来作っても
 * 巻き込まないよう、`/app/data/*` だけを外す。
 *
 * 既定はドライラン。--apply を付けたときだけ変更する。冪等（既にあれば何もしない）。
 */

const { requireEnv } = require("./lib/env");

const REGION = "ap-northeast-1";
/** エッジの処理が要らない置き場所。中身は CSS・JS・画像と、アプリ向けのデータ（JSON）だけ */
const PATH_PATTERNS = ["/_next/static/*", "/images/*", "/flags/*", "/badges/*", "/app/data/*"];

/** 既定の動作をひな型に、Lambda@Edge だけ外した専用の動作を作る（他の設定は引き継ぐ） */
function buildStaticBehavior(defaultBehavior, pattern) {
    const behavior = JSON.parse(JSON.stringify(defaultBehavior));
    behavior.PathPattern = pattern;
    return withoutEdge(behavior);
}

/** ここが本題。Lambda@Edge と CloudFront Functions を外す */
function withoutEdge(behavior) {
    return {
        ...behavior,
        LambdaFunctionAssociations: { Quantity: 0, Items: [] },
        FunctionAssociations: { Quantity: 0, Items: [] },
    };
}

/**
 * 変えたあとの動作の並びと、何を変えたか。**既にある動作の順番と中身は変えない**（足す分は後ろへ。どのパスとも重ならない）。
 * 頁（拡張子なしの URL）は既定の動作のまま——エッジの書き換えが要る
 */
function planBehaviors(cfg, patterns = PATH_PATTERNS) {
    const items = [...(cfg.CacheBehaviors?.Items ?? [])];
    const added = [], cleaned = [], kept = [];
    for (const pattern of patterns) {
        const at = items.findIndex((b) => b.PathPattern === pattern);
        if (at < 0) {
            items.push(buildStaticBehavior(cfg.DefaultCacheBehavior, pattern));
            added.push(pattern);
        } else if ((items[at].LambdaFunctionAssociations?.Quantity ?? 0) + (items[at].FunctionAssociations?.Quantity ?? 0) > 0) {
            items[at] = withoutEdge(items[at]);
            cleaned.push(pattern);
        } else {
            kept.push(pattern);
        }
    }
    return { items, added, cleaned, kept };
}

module.exports = { PATH_PATTERNS, planBehaviors };

async function main() {
    const { CloudFrontClient, GetDistributionConfigCommand, UpdateDistributionCommand } = require("@aws-sdk/client-cloudfront");
    const DIST_ID = requireEnv("CLOUDFRONT_DISTRIBUTION_ID");
    const APPLY = process.argv.includes("--apply");
    const cf = new CloudFrontClient({ region: REGION });
    console.log(APPLY ? "モード: 適用（設定を変更します）" : "モード: ドライラン（変更しません）");

    const res = await cf.send(new GetDistributionConfigCommand({ Id: DIST_ID }));
    const cfg = res.DistributionConfig;
    const def = cfg.DefaultCacheBehavior;
    // このログは公開なので、関数の ARN（アカウントの番号を含む）は書かない
    console.log(`既定の動作のエッジの処理: ${(def.LambdaFunctionAssociations?.Items ?? []).map((f) => f.EventType).join("、") || "なし"}`);
    console.log("今の動作の並び:");
    for (const b of cfg.CacheBehaviors?.Items ?? []) {
        console.log(`  ${b.PathPattern}（エッジの処理 ${b.LambdaFunctionAssociations?.Quantity ?? 0} 件）`);
    }

    const plan = planBehaviors(cfg);
    console.log(`\n足す: ${plan.added.join("、") || "なし"}`);
    console.log(`エッジの処理を外す: ${plan.cleaned.join("、") || "なし"}`);
    console.log(`もう済んでいる: ${plan.kept.join("、") || "なし"}`);
    if (plan.added.length + plan.cleaned.length === 0) {
        console.log("すでに対策済みです。何もしません。");
        return;
    }
    if (!APPLY) {
        console.log("\nドライランのため変更していません。適用するには apply を指定して再実行してください。");
        return;
    }
    cfg.CacheBehaviors = { ...cfg.CacheBehaviors, Quantity: plan.items.length, Items: plan.items };
    await cf.send(new UpdateDistributionCommand({ Id: DIST_ID, IfMatch: res.ETag, DistributionConfig: cfg }));
    console.log("\n適用しました。CloudFront への反映（Deployed）まで数分〜15分ほどかかります。");
}

if (require.main === module) {
    main().catch((e) => {
        console.error("エラー:", e.name, e.message);
        if (e.name === "AccessDenied" || e.name === "AccessDeniedException") {
            console.error("デプロイ用 IAM に cloudfront:UpdateDistribution が必要です。");
        }
        process.exit(1);
    });
}
