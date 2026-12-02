#!/usr/bin/env node
/**
 * Apple の地図（MapKit JS）の鍵を SSM パラメータストアに置く（札 journey.photo-ios#798・2026-12-02 owner）。
 * 手本は Apple でサインインの鍵の台本（`apple-signin-key-to-ssm.js`）。Maintenance の `mapkit-key`（本番）・
 * `mapkit-key-staging` から流す。**既定は読むだけ**で、apply のときだけ置く。手順は `docs/MAPKIT_JS.md`。
 *
 * 置くもの（トークンの口 `api-user/src/mapkitToken.ts` が読む・`serverless.mapkit.yml` の `MAPKIT_KEY_PARAM` と同じ名前）:
 *   `/journey-photo/<環境>/mapkit/private-key`  … 鍵（.p8 の中身・SecureString）← Secrets の `MAPKIT_PRIVATE_KEY`
 *   `/journey-photo/<環境>/mapkit/key-id`       … 鍵の ID（10 文字・String。秘密ではない）← Secrets の `MAPKIT_KEY_ID`
 * チームの ID は APNs と同じチーム（`serverless.mapkit.yml` の `mapkitTeamId`）なので置かない。
 * Maps ID もトークンの中身には入らない（Apple の側で鍵に結ばれている）ので置かない。
 *
 * 🔴 **鍵の中身はどこにも出さない。** 出すのは長さ・形（EC の P-256 か）・公開鍵の指紋（公開の値）と、
 *    SSM に今あるものと同じかどうかだけ。コマンドラインにも載せない（SDK で送る）。
 *
 *   MAPKIT_PRIVATE_KEY=... MAPKIT_KEY_ID=... STAGE=staging node scripts/mapkit-key-to-ssm.js           # 読むだけ
 *   MAPKIT_PRIVATE_KEY=... MAPKIT_KEY_ID=... STAGE=staging node scripts/mapkit-key-to-ssm.js --apply   # 置く
 *
 * 費用: SSM の標準のパラメータは無料。暗号の鍵は AWS が持つ既定の `aws/ssm`（無料）。
 * 戻すとき: SSM の2つを消すと、トークンの口は1分以内に「予備の地図」を返すようになる（Web は予備の地図で描く）。
 */
const crypto = require("node:crypto");
const { SSMClient, GetParameterCommand, PutParameterCommand } = require("@aws-sdk/client-ssm");
const { requireEnv } = require("./lib/env");
const { assertStage } = require("./lib/signinStage");
// 失敗の文に AWS のアカウント番号（ARN など）が出ても伏せる（Actions のログは公開・`lib/maskAccount.js`）
const { sayError } = require("./lib/maskAccount");
const { normalizePem, planPut } = require("./apple-signin-key-to-ssm");

/** 置き場（`serverless.mapkit.yml` の `MAPKIT_KEY_PARAM`・`MAPKIT_KEY_ID_PARAM` と同じ規則） */
function mapkitParamsForStage(stage) {
    const base = `/journey-photo/${assertStage(stage)}/mapkit`;
    return { key: `${base}/private-key`, keyId: `${base}/key-id` };
}

/** 鍵の ID の形（Apple の 10 文字の英大文字と数字）。違えば止める（純関数） */
function normalizeKeyId(raw) {
    const id = String(raw ?? "").trim();
    if (!/^[A-Z0-9]{10}$/.test(id)) throw new Error("鍵の ID（secrets.MAPKIT_KEY_ID）は英大文字と数字の 10 文字です");
    return id;
}

const sha256 = (s) => crypto.createHash("sha256").update(s).digest("hex");

async function readParam(ssm, name) {
    try {
        return (await ssm.send(new GetParameterCommand({ Name: name, WithDecryption: true }))).Parameter ?? null;
    } catch (e) {
        if (e.name === "ParameterNotFound") return null;
        throw e;
    }
}

async function main({ ssm: injected } = {}) {
    const apply = process.argv.includes("--apply");
    const stage = assertStage(requireEnv("STAGE", "prod か staging"));
    const { pem, info } = normalizePem(
        requireEnv("MAPKIT_PRIVATE_KEY", "Secrets の MAPKIT_PRIVATE_KEY をステップの env で渡す"),
        "secrets.MAPKIT_PRIVATE_KEY",
    );
    const keyId = normalizeKeyId(requireEnv("MAPKIT_KEY_ID", "Secrets の MAPKIT_KEY_ID をステップの env で渡す"));
    const names = mapkitParamsForStage(stage);
    const ssm = injected ?? new SSMClient({ region: process.env.AWS_REGION ?? "ap-northeast-1" });

    console.log(`[mapkit] ${stage} 置き場 ${names.key}・${names.keyId}`);
    console.log(`[mapkit] 写す鍵: ${info.length} 文字・${info.lines} 行・EC ${info.curve}・公開鍵の指紋 ${info.publicFingerprint}・鍵の ID ${keyId}`);

    const nowKey = await readParam(ssm, names.key);
    if (nowKey && nowKey.Type !== "SecureString") {
        throw new Error(`${names.key} は SecureString ではありません（${nowKey.Type}）。手で消してから流し直してください`);
    }
    const nowId = await readParam(ssm, names.keyId);
    const keyPlan = planPut({ existingSha: nowKey ? sha256(String(nowKey.Value).replace(/\r/g, "").trim()) : "", newSha: sha256(pem) });
    const idPlan = planPut({ existingSha: nowId ? sha256(String(nowId.Value).trim()) : "", newSha: sha256(keyId) });
    const say = { create: "新しく作る", overwrite: "上書きする（中身が違う）", none: "何もしない（同じ中身がある）" };
    console.log(`[mapkit] 鍵: ${say[keyPlan]}・鍵の ID: ${say[idPlan]}（いまの鍵の ID ${nowId ? nowId.Value : "無い"}）`);
    if (keyPlan === "none" && idPlan === "none") return;
    if (!apply) {
        console.log("[mapkit] 読むだけで終わります。置くときは apply を true にして流してください");
        return;
    }
    // 鍵の ID を先に置く（口は2つそろうまで「予備の地図」を返す）
    if (idPlan !== "none") {
        await ssm.send(new PutParameterCommand({
            Name: names.keyId, Value: keyId, Type: "String", Tier: "Standard", Overwrite: idPlan === "overwrite",
            Description: "Apple の地図（MapKit JS）の鍵の ID（Maintenance の mapkit-key で置いた）",
        }));
    }
    if (keyPlan !== "none") {
        await ssm.send(new PutParameterCommand({
            Name: names.key, Value: pem, Type: "SecureString", Tier: "Standard", Overwrite: keyPlan === "overwrite",
            Description: "Apple の地図（MapKit JS）の鍵（Maintenance の mapkit-key で置いた）",
        }));
    }
    const backKey = await readParam(ssm, names.key);
    const backId = await readParam(ssm, names.keyId);
    if (!backKey || sha256(String(backKey.Value).trim()) !== sha256(pem)) throw new Error("置いたあと読み直した鍵が違います");
    if (!backId || String(backId.Value).trim() !== keyId) throw new Error("置いたあと読み直した鍵の ID が違います");
    console.log(`[mapkit] 置きました（鍵の版 ${backKey.Version}・鍵の ID の版 ${backId.Version}）。読み直して同じ中身なのを確かめました`);
    console.log("[mapkit] トークンの口は 1 分以内に新しい鍵を読みます（読めなかった回の控えは 1 分）");
}

/**
 * 台本として流す。失敗の文（SSM の AccessDenied などはロールの ARN＝AWS のアカウント番号を含む）は
 * `sayError` で番号を伏せて出す（Actions のログは公開）。`ssm` は試験で差し替える
 */
async function cli({ ssm } = {}) {
    try {
        await main({ ssm });
    } catch (e) {
        sayError(`::error::${e.message}`);
        process.exitCode = 1;
    }
}

if (require.main === module) void cli();

module.exports = { mapkitParamsForStage, normalizeKeyId, cli };
