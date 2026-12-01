#!/usr/bin/env node
/**
 * 「Apple でサインイン」（「Google でログイン」も同じトリガー）の CUSTOM_AUTH のトリガー3つ
 * （DefineAuthChallenge・CreateAuthChallenge・VerifyAuthChallengeResponse）を、**プール ID を指名して**付ける・外す
 * （札 journey.photo-ios#601。手順は iOS の `docs/APPLE_SIGNIN.md`）。
 *
 * 2026-12-01 まで、付けるのは `api-user/serverless.apple-signin.yml` の `cognitoUserPool`（`existing: true`）だった。
 * それは serverless のカスタムリソース（zip を作り、nodejs18.x の関数を配る）を使い、11-26 からそれを持つスタックの
 * 反映だけが止まるようになった（原因は見立てで、確かめられていない）ので、やめてこの道具に移した
 * （`attach-post-confirmation.js` と同じ形。api の PostConfirmation には残っている・札 #790）。
 * スタックが持つのは関数と、Cognito から呼べる許可（`AppleAuthChallengeCognitoInvoke`）だけ。
 * 外すときは2段にした（`serverless.apple-signin.yml` の注記）ので、2段目を配ったあともトリガーは付いたまま。
 * そのあと下見（apply なし）で「変えるトリガー: 無し」を確かめる。
 *
 *   STAGE=prod COGNITO_USER_POOL_ID=... node scripts/attach-apple-triggers.js                   # 読むだけ（何をするか出す）
 *   STAGE=prod COGNITO_USER_POOL_ID=... node scripts/attach-apple-triggers.js --apply           # 付ける
 *   STAGE=prod COGNITO_USER_POOL_ID=... node scripts/attach-apple-triggers.js --remove --apply  # 外す（Apple と Google で入れなくなる）
 *
 * 🔴 `UpdateUserPool` は**渡さなかった項目を既定値に戻す**（AWS の仕様）。`attach-post-confirmation.js` の
 * `buildLambdaConfigUpdate` で今の設定を丸ごと送り返し、3つのトリガーだけ差し替える。**付けたあと読み直して、
 * 3つのほかに変わった項目（PostConfirmation などほかのトリガーを含む）が無いことまで確かめる**（あれば差分を出して失敗）。
 * STAGE とプール名の組が合わなければ止まる（`lib/signinStage.js`）。
 */
const {
    CognitoIdentityProviderClient, DescribeUserPoolCommand, UpdateUserPoolCommand,
} = require("@aws-sdk/client-cognito-identity-provider");
const {
    LambdaClient, GetFunctionConfigurationCommand, GetPolicyCommand, AddPermissionCommand,
} = require("@aws-sdk/client-lambda");
const { requireEnv } = require("./lib/env");
const {
    assertStage, assertPoolName, triggerFunctionForStage, CUSTOM_TRIGGERS, triggerState,
} = require("./lib/signinStage");
const { buildLambdaConfigUpdate, changedKeys, policyAllowsPool } = require("./attach-post-confirmation");

/**
 * 何を変えるかを決める（純関数・テスト可能）。
 *
 * 付けるとき: 3つのうち、この関数を指していないもの（無い・別の関数）を全部この関数にする。
 * 外すとき: この関数を指しているものだけ外す。**別の関数を指しているものには触らない**（警告だけ）。
 *
 * @returns {{ changes: Record<string, string | null>, warnings: string[] }}
 */
function planAppleTriggers({ lambdaConfig, functionArn, remove = false }) {
    const changes = {};
    const warnings = [];
    for (const t of CUSTOM_TRIGGERS) {
        const now = lambdaConfig?.[t] ?? "";
        if (remove) {
            if (now === functionArn) changes[t] = null;
            else if (now) warnings.push(`${t} は別の関数（${now}）を指しているので、外さない`);
        } else if (now !== functionArn) {
            changes[t] = functionArn;
            if (now) warnings.push(`${t} は別の関数（${now}）を指していた。この関数に付け替える`);
        }
    }
    return { changes, warnings };
}

/**
 * 変えたあとに読み直した LambdaConfig が、狙いどおりか（純関数・テスト可能）。
 * 狙ったトリガーが狙った値になり、**ほかのトリガーは1つも変わっていない**こと。
 *
 * @returns {string[]} 合わなかった項目（空なら狙いどおり）
 */
function lambdaConfigMismatches(before, after, changes) {
    const bad = [];
    const keys = new Set([...Object.keys(before ?? {}), ...Object.keys(after ?? {}), ...Object.keys(changes)]);
    for (const k of keys) {
        const want = Object.hasOwn(changes, k) ? (changes[k] ?? undefined) : before?.[k];
        if (JSON.stringify(after?.[k]) !== JSON.stringify(want)) bad.push(k);
    }
    return bad.sort();
}

/**
 * @param {{ argv?: string[], idp?: { send: Function }, lambda?: { send: Function } }} [deps]
 *   試験で AWS の口を差し替えるためのもの（ふだんは渡さない）
 */
async function main(deps = {}) {
    const argv = deps.argv ?? process.argv;
    const apply = argv.includes("--apply");
    const remove = argv.includes("--remove");
    const stage = assertStage(requireEnv("STAGE", "prod か staging。プール名と一致しなければ止まる"));
    const poolId = requireEnv("COGNITO_USER_POOL_ID");
    const region = process.env.AWS_REGION ?? "ap-northeast-1";
    const idp = deps.idp ?? new CognitoIdentityProviderClient({ region });
    const lambda = deps.lambda ?? new LambdaClient({ region });
    const fnName = triggerFunctionForStage(stage);

    console.log(`[apple-triggers] ${stage} pool=${poolId} function=${fnName} ${remove ? "外す" : "付ける"}${apply ? "（実行）" : "（読むだけ。apply で実行）"}`);

    const pool = (await idp.send(new DescribeUserPoolCommand({ UserPoolId: poolId }))).UserPool;
    if (!pool) throw new Error(`プール ${poolId} を読めませんでした`);
    assertPoolName(stage, poolId, pool.Name);

    let functionArn;
    try {
        functionArn = (await lambda.send(new GetFunctionConfigurationCommand({ FunctionName: fnName }))).FunctionArn;
    } catch (e) {
        if (e.name === "ResourceNotFoundException") {
            throw new Error(`関数 ${fnName} がありません。先に Deploy API Lambdas で Apple でサインインのスタックを配ってください`);
        }
        throw e;
    }

    let policyOk = false;
    try {
        const res = await lambda.send(new GetPolicyCommand({ FunctionName: fnName }));
        policyOk = policyAllowsPool(JSON.parse(res.Policy ?? "{}"), pool.Arn);
    } catch (e) {
        if (e.name !== "ResourceNotFoundException") throw e; // ポリシーが無い＝誰も呼べない
    }

    const state = triggerState(pool.LambdaConfig, functionArn);
    const { changes, warnings } = planAppleTriggers({ lambdaConfig: pool.LambdaConfig, functionArn, remove });
    const label = { none: "付いていない", ok: "3つとも付いている", partial: "一部だけ付いている", other: "別の関数を指している" }[state];
    console.log(`[apple-triggers] いまのトリガー: ${label}`);
    for (const t of CUSTOM_TRIGGERS) console.log(`[apple-triggers]   ${t}: ${pool.LambdaConfig?.[t] ?? "（無し）"}`);
    console.log(`[apple-triggers] Cognito からこの関数を呼べる許可（SourceArn=このプール）: ${policyOk ? "あり" : "**無し**"}`);
    for (const w of warnings) console.log(`[apple-triggers] ⚠️ ${w}`);
    const names = Object.keys(changes);
    console.log(`[apple-triggers] 変えるトリガー: ${names.length ? names.join(", ") : "無し（何もしない）"}`);
    if (!remove && !policyOk) console.log("[apple-triggers] 呼び出し許可: 付ける");

    if (!apply) {
        console.log("[apple-triggers] 読むだけで終わります（apply で実行）");
        return;
    }
    if (!remove && !policyOk) {
        try {
            await lambda.send(new AddPermissionCommand({
                Action: "lambda:InvokeFunction",
                FunctionName: fnName,
                Principal: "cognito-idp.amazonaws.com",
                StatementId: `cognito-${poolId}`.replace(/[^A-Za-z0-9_-]/g, "-"),
                SourceArn: pool.Arn,
            }));
            console.log("[apple-triggers] 呼び出し許可を付けました");
        } catch (e) {
            // 同じ StatementId の文がもうある（前の回で付けた・条件が違って上の判定で拾えなかった）。付け直さずに進む
            if (e.name !== "ResourceConflictException") throw e;
            console.log("[apple-triggers] 呼び出し許可（同じ名前の文）はもうあるので、そのまま");
        }
    }
    if (!names.length) {
        console.log("[apple-triggers] トリガーは変えるものが無いので、そのまま");
        return;
    }

    await idp.send(new UpdateUserPoolCommand(buildLambdaConfigUpdate(pool, changes)));
    const after = (await idp.send(new DescribeUserPoolCommand({ UserPoolId: poolId }))).UserPool ?? {};
    const lcBad = lambdaConfigMismatches(pool.LambdaConfig, after.LambdaConfig, changes);
    const changed = changedKeys(pool, after);
    if (lcBad.length || changed.length) {
        console.error(`[apple-triggers] ❌ 狙いと違う所があります: ${[...changed, ...lcBad.map((k) => `LambdaConfig.${k}`)].join(", ")}`);
        console.error("[apple-triggers]    更新前の値（この出力から手で戻せます）:");
        for (const k of changed) console.error(`[apple-triggers]    ${k}: ${JSON.stringify(pool[k])} → ${JSON.stringify(after[k])}`);
        for (const k of lcBad) console.error(`[apple-triggers]    LambdaConfig.${k}: ${JSON.stringify(pool.LambdaConfig?.[k])} → ${JSON.stringify(after.LambdaConfig?.[k])}`);
        process.exitCode = 1;
        return;
    }
    console.log(remove
        ? "[apple-triggers] 外しました（読み直して確認済み・ほかの設定は変わっていない）。Apple と Google では入れません"
        : "[apple-triggers] 付けました（読み直して確認済み・ほかの設定は変わっていない）。次は signin-readiness で確かめる");
}

module.exports = { planAppleTriggers, lambdaConfigMismatches, main };
if (require.main === module) {
    main().catch((e) => {
        console.error(`::error::${e.message}`);
        process.exit(1);
    });
}
