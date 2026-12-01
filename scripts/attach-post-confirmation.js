#!/usr/bin/env node
/**
 * プールに PostConfirmation トリガーを**プール ID を指名して**付け直す。
 *
 * 新規登録した人を `user` グループとプロフィール行に入れるのはこのトリガー
 * だけ。本番の `diagnose`（2026-09-16）で**プールにトリガーが付いていない**
 * と出た——グループはあり、関数もあるのに、Cognito が呼ぶ相手を知らない。
 *
 * 「api を再デプロイすれば付く」は**当てにならない**:
 *   - トリガーを付けるのは serverless の `Custom::CognitoUserPool`
 *     （`existing: true`）で、CloudFormation のカスタムリソースは
 *     **プロパティが変わったときしか走らない**。コードを直しただけの
 *     デプロイでは Update イベントが起きず、プールには触らない
 *   - 走ったとしても相手は**名前で探す**（`ListUserPools` の先頭一致）。
 *     同じ名前のプールが2つあれば、先に見つかった方に付ける
 *   - Cognito からの呼び出し許可（`lambda:AddPermission`）も同じ
 *     カスタムリソースが `SourceArn=そのプール` で付けるので、
 *     別のプールに付いていれば、こちらのプールからは呼べない
 *
 * だからここでは ID で指名し、**トリガーと呼び出し許可の両方**を揃える。
 *
 *   node scripts/attach-post-confirmation.js            # 読むだけ（何をするか出す）
 *   node scripts/attach-post-confirmation.js --apply    # 実行
 *
 * **CustomMessage（確認コードのメールの文面）も同じ道具で付ける**（2026-11-25・札「確認コードのメール」）。
 * 関数は api のデプロイで作られるが、プールには付かない（serverless に events を書いていない）。
 * 付けた日から、新規登録と再設定のメールがトリガーの文面に替わる:
 *
 *   node scripts/attach-post-confirmation.js --trigger=CustomMessage            # 読むだけ
 *   node scripts/attach-post-confirmation.js --trigger=CustomMessage --apply    # 付ける
 *   node scripts/attach-post-confirmation.js --trigger=CustomMessage --detach --apply  # 外す（プールの今の文面に戻る）
 *
 * 外せるのは CustomMessage だけ（PostConfirmation を外すと、新規登録した人が user グループに入らない）。
 *
 * `UpdateUserPool` は**渡さなかった項目を既定値に戻す**（AWS の仕様）。
 * ここは serverless の `getUpdateConfigFromCurrentSetup` と同じ手順で
 * `DescribeUserPool` の中身を丸ごと送り返し、読み取り専用の項目だけ落とす。
 * トリガー以外は1つも変えない。**付けたあと読み直して、トリガー以外が
 * 1項目も変わっていないことまで確かめる**（変わっていれば差分を出して失敗）。
 *
 * serverless と違うところは2つ: (1) `UnusedAccountValidityDays` が返って
 * こないときは `TemporaryPasswordValidityDays` に触らない（あちらは無条件に
 * 写すので undefined で潰し、既定の7日に戻る）。(2) 同じ関数 ARN を指す
 * 他のトリガー項目の掃除（`removeExistingLambdas`）はしない——この関数は
 * PostConfirmation にしか付けないので掃除する対象が無い。
 */
const {
    CognitoIdentityProviderClient, DescribeUserPoolCommand, ListUserPoolsCommand, UpdateUserPoolCommand,
} = require("@aws-sdk/client-cognito-identity-provider");
const {
    LambdaClient, GetFunctionConfigurationCommand, GetPolicyCommand, AddPermissionCommand,
} = require("@aws-sdk/client-lambda");
const { requireEnv } = require("./lib/env");
// 🔴 ログはこの2つだけで出す（アカウント番号を伏せる。公開のリポジトリなので Actions のログは誰でも読める）
const { say, sayError } = require("./lib/maskAccount");

const TRIGGER = "PostConfirmation";

/** 付けてよいトリガー → api の関数名の末尾（`api/serverless.yml` の関数名） */
const TRIGGERS = { PostConfirmation: "postConfirmation", CustomMessage: "customMessage" };
/** 外してよいトリガー（外しても登録は壊れないものだけ） */
const DETACHABLE = ["CustomMessage"];

/** 引数からトリガーを決める（`--trigger=CustomMessage`。無ければ PostConfirmation）。知らない名前は止める */
function triggerFromArgs(argv) {
    const arg = argv.find((a) => a.startsWith("--trigger="));
    const name = arg ? arg.slice("--trigger=".length) : TRIGGER;
    if (!Object.hasOwn(TRIGGERS, name)) throw new Error(`知らないトリガー: ${name}（${Object.keys(TRIGGERS).join(", ")}）`);
    return name;
}

function expectedFunctionName(stage, trigger = TRIGGER) {
    return `photo-gallery-api-${stage}-${TRIGGERS[trigger]}`;
}

/**
 * その環境のプール名（`deploy-api.yml` の `cognitoPoolName` と同じ規則）。
 * **プールと STAGE の組が合っているかをこれで見る**——staging のプール ID に
 * STAGE=prod を渡すと、staging に付いている正しいトリガーを本番の関数へ
 * 付け替えてしまう。書く側の道具なので、合わなければ止める。
 */
function poolNameForStage(stage) {
    return `${stage}-journey-photo-client-spa`;
}

/** 更新の前後で見比べる項目（読み直しのたびに変わるものと、狙って変える LambdaConfig は除く） */
const VOLATILE = ["LastModifiedDate", "EstimatedNumberOfUsers", "LambdaConfig"];

/**
 * 更新の前後で **トリガー以外に変わった項目** を数える（純関数・テスト可能）。
 * `UpdateUserPool` の唯一の危険は「渡さなかった項目が既定値に戻る」なので、
 * 付けたあとに読み直して、ここが空であることまで確かめる。
 */
function changedKeys(before, after) {
    const keys = new Set([...Object.keys(before ?? {}), ...Object.keys(after ?? {})]);
    const out = [];
    for (const k of keys) {
        if (VOLATILE.includes(k)) continue;
        if (JSON.stringify(before?.[k]) !== JSON.stringify(after?.[k])) out.push(k);
    }
    return out.sort();
}

/**
 * DescribeUserPool が返すが UpdateUserPool には渡せない項目。
 * serverless v3（`custom-resources/.../user-pool.js`）の一覧をそのまま。
 */
const READ_ONLY = [
    "Id", "Name", "Status", "LastModifiedDate", "CreationDate", "SchemaAttributes",
    "AliasAttributes", "UsernameAttributes", "EstimatedNumberOfUsers",
    "SmsConfigurationFailure", "EmailConfigurationFailure", "Domain", "CustomDomain",
    "UsernameConfiguration", "Arn",
];

/**
 * 何をするかを決める（純関数・テスト可能）。
 *
 * @returns { action: "none" | "attach" | "replace", warnings: string[] }
 */
function planAttach({ attachedArn, expectedArn, sameNamePoolIds }) {
    const warnings = [];
    if (sameNamePoolIds.length > 1) {
        warnings.push(
            `同じ名前のプールが ${sameNamePoolIds.length} 個ある（${sameNamePoolIds.join(", ")}）。`
            + " api のデプロイ（カスタムリソース）は名前で探して最初の1つに付けるので、"
            + " 次にそれが走ると別のプールへ付き直す可能性がある",
        );
    }
    if (attachedArn === expectedArn) return { action: "none", warnings };
    if (!attachedArn) return { action: "attach", warnings };
    return { action: "replace", warnings };
}

/**
 * UpdateUserPool に渡す本文を組む（純関数・テスト可能）。
 *
 * DescribeUserPool の `UserPool` を丸ごと写し、読み取り専用の項目を落とし、
 * `LambdaConfig` のうち `changes` に挙げたトリガーだけ差し替える（値が null なら外す）。**他のトリガーは残す。**
 * 「Apple でサインイン」のトリガー3つ（`attach-apple-triggers.js`）も、これで1回の更新にまとめて付ける。
 *
 * `UnusedAccountValidityDays`（旧）と `TemporaryPasswordValidityDays`（新）は
 * 両方送ると API が断るので、旧が返ってきたときだけ新へ写して旧を落とす
 * （serverless と同じ。無いときは触らない——`undefined` を書くと既定値に戻る）。
 *
 * @param {Record<string, string | null>} changes トリガー → 関数の ARN（null は外す）
 */
function buildLambdaConfigUpdate(userPool, changes) {
    const p = { ...userPool };
    for (const k of READ_ONLY) delete p[k];
    const admin = { ...(p.AdminCreateUserConfig ?? {}) };
    if (admin.UnusedAccountValidityDays !== undefined) {
        const policies = { ...(p.Policies ?? {}) };
        policies.PasswordPolicy = { ...(policies.PasswordPolicy ?? {}), TemporaryPasswordValidityDays: admin.UnusedAccountValidityDays };
        p.Policies = policies;
        delete admin.UnusedAccountValidityDays;
        p.AdminCreateUserConfig = admin;
    }
    p.LambdaConfig = { ...(userPool.LambdaConfig ?? {}) };
    for (const [trigger, arn] of Object.entries(changes)) {
        if (arn === null) delete p.LambdaConfig[trigger];
        else p.LambdaConfig[trigger] = arn;
    }
    p.UserPoolId = userPool.Id;
    return p;
}

/** 1つのトリガーだけ差し替える本文（`expectedArn` が null なら外す） */
function buildUpdateParams(userPool, expectedArn, trigger = TRIGGER) {
    return buildLambdaConfigUpdate(userPool, { [trigger]: expectedArn });
}

/** 外すときの本文（そのトリガーだけ消し、他は全部送り返す）。外してよいもの以外は止める */
function buildDetachParams(userPool, trigger) {
    if (!DETACHABLE.includes(trigger)) throw new Error(`${trigger} は外せません（外してよいのは ${DETACHABLE.join(", ")}）`);
    return buildUpdateParams(userPool, null, trigger);
}

/**
 * 関数のリソースポリシーが「このプールからの Cognito の呼び出し」を通すか
 * （純関数・テスト可能）。SourceArn の条件が無い文も通す（広い側）。
 */
function policyAllowsPool(policyDoc, poolArn) {
    return (policyDoc?.Statement ?? []).some((st) => {
        if (st.Effect !== "Allow") return false;
        if (!String(st.Principal?.Service ?? "").includes("cognito-idp.amazonaws.com")) return false;
        if (!String(st.Action).includes("InvokeFunction")) return false;
        const src = st.Condition?.ArnLike?.["AWS:SourceArn"] ?? st.Condition?.ArnEquals?.["AWS:SourceArn"];
        return src === undefined || src === poolArn;
    });
}

async function listPoolsNamed(idp, name) {
    const ids = [];
    let token;
    do {
        const res = await idp.send(new ListUserPoolsCommand({ MaxResults: 60, NextToken: token }));
        for (const p of res.UserPools ?? []) if (p.Name === name) ids.push(p.Id);
        token = res.NextToken;
    } while (token);
    return ids;
}

/**
 * @param {{ argv?: string[], idp?: { send: Function }, lambda?: { send: Function } }} [deps]
 *   試験で AWS の口を差し替えるためのもの（ふだんは渡さない）
 */
async function main(deps = {}) {
    const argv = deps.argv ?? process.argv;
    const apply = argv.includes("--apply");
    const detach = argv.includes("--detach");
    const TRIGGER = triggerFromArgs(argv);
    if (detach && !DETACHABLE.includes(TRIGGER)) throw new Error(`${TRIGGER} は外せません`);
    const poolId = requireEnv("COGNITO_USER_POOL_ID");
    // 本番値の既定は置かない（書く側。STAGE とプールの組はこの下で突き合わせる）
    const stage = requireEnv("STAGE", "prod か staging。プール名と一致しなければ止まる");
    const region = process.env.AWS_REGION ?? "ap-northeast-1";
    const idp = deps.idp ?? new CognitoIdentityProviderClient({ region });
    const lambda = deps.lambda ?? new LambdaClient({ region });
    const fnName = expectedFunctionName(stage, TRIGGER);

    say(`[attach] pool=${poolId} function=${fnName} ${apply ? "（実行）" : "（読むだけ。--apply で実行）"}`);

    const pool = (await idp.send(new DescribeUserPoolCommand({ UserPoolId: poolId }))).UserPool;
    if (!pool) throw new Error(`プール ${poolId} を読めませんでした`);
    if (pool.Name !== poolNameForStage(stage)) {
        throw new Error(`プール ${poolId} の名前は ${pool.Name} で、STAGE=${stage} の ${poolNameForStage(stage)} と合いません。別環境のプールに付けようとしています`);
    }
    const attachedArn = pool.LambdaConfig?.[TRIGGER] ?? "";
    const sameNamePoolIds = await listPoolsNamed(idp, pool.Name);

    let expectedArn;
    try {
        expectedArn = (await lambda.send(new GetFunctionConfigurationCommand({ FunctionName: fnName }))).FunctionArn;
    } catch (e) {
        if (e.name === "ResourceNotFoundException") {
            throw new Error(`関数 ${fnName} がありません。先に api をデプロイしてください（deploy-api.yml）`);
        }
        throw e;
    }

    let policyOk = false;
    try {
        const res = await lambda.send(new GetPolicyCommand({ FunctionName: fnName }));
        policyOk = policyAllowsPool(JSON.parse(res.Policy ?? "{}"), pool.Arn);
    } catch (e) {
        if (e.name !== "ResourceNotFoundException") throw e;   // ポリシーが無い＝誰も呼べない
    }

    if (detach) {
        say(`[attach] プール名: ${pool.Name} / いま付いている ${TRIGGER}: ${attachedArn || "（無し）"}`);
        if (!attachedArn) { say("[attach] 付いていないので、何もしない"); return; }
        say(`[attach] ${TRIGGER} を外す${apply ? "" : "（読むだけ。--apply で実行）"}`);
        if (!apply) return;
        await idp.send(new UpdateUserPoolCommand(buildDetachParams(pool, TRIGGER)));
        const after = (await idp.send(new DescribeUserPoolCommand({ UserPoolId: poolId }))).UserPool ?? {};
        if (after.LambdaConfig?.[TRIGGER]) throw new Error(`外したあとに読み直しても ${TRIGGER} が付いています`);
        const changed = changedKeys(pool, after);
        if (changed.length) {
            sayError(`[attach] ❌ トリガー以外の設定が変わっています: ${changed.join(", ")}`);
            for (const k of changed) sayError(`[attach]    ${k}: ${JSON.stringify(pool[k])} → ${JSON.stringify(after[k])}`);
            process.exitCode = 1;
            return;
        }
        say(`[attach] ${TRIGGER} を外しました（プールの今の文面に戻ります）`);
        return;
    }

    const plan = planAttach({ attachedArn, expectedArn, sameNamePoolIds });
    say(`[attach] プール名: ${pool.Name} / いま付いている ${TRIGGER}: ${attachedArn || "（無し）"}`);
    say(`[attach] 期待する関数: ${expectedArn}`);
    say(`[attach] Cognito からこの関数を呼べる許可（SourceArn=このプール）: ${policyOk ? "あり" : "**無し**"}`);
    for (const w of plan.warnings) say(`[attach] ⚠️ ${w}`);
    const label = { none: "何もしない（既に付いている）", attach: "付ける", replace: "別の関数から付け替える" }[plan.action];
    say(`[attach] トリガー: ${label}`);
    say(`[attach] 呼び出し許可: ${policyOk ? "何もしない" : "付ける"}`);

    if (!apply) {
        say("[attach] 読むだけで終わります（--apply で実行）");
        return;
    }
    if (!policyOk) {
        await lambda.send(new AddPermissionCommand({
            Action: "lambda:InvokeFunction",
            FunctionName: fnName,
            Principal: "cognito-idp.amazonaws.com",
            // カスタムリソースの StatementId（<関数名>-<プール名を小文字化し `.:*` と空白を
            // 除いたもの>・100字で切る）とは別の名前にする。同じだと、あちらが
            // RemovePermission したときにこちらまで消える
            StatementId: `cognito-${poolId}`.replace(/[^A-Za-z0-9_-]/g, "-"),
            SourceArn: pool.Arn,
        }));
        say("[attach] 呼び出し許可を付けました");
    }
    if (plan.action !== "none") {
        await idp.send(new UpdateUserPoolCommand(buildUpdateParams(pool, expectedArn, TRIGGER)));
        const after = (await idp.send(new DescribeUserPoolCommand({ UserPoolId: poolId }))).UserPool ?? {};
        const got = after.LambdaConfig?.[TRIGGER];
        if (got !== expectedArn) throw new Error(`付けたあとに読み直したら ${TRIGGER}=${got ?? "（無し）"} でした`);
        // 他のトリガーも残っているか（このトリガーだけ差し替えたはず）
        const otherTriggers = Object.keys(pool.LambdaConfig ?? {}).filter((k) => k !== TRIGGER);
        const lostTriggers = otherTriggers.filter((k) => JSON.stringify(after.LambdaConfig?.[k]) !== JSON.stringify(pool.LambdaConfig[k]));
        const changed = changedKeys(pool, after);
        if (changed.length || lostTriggers.length) {
            sayError(`[attach] ❌ トリガー以外の設定が変わっています: ${[...changed, ...lostTriggers.map((k) => `LambdaConfig.${k}`)].join(", ")}`);
            sayError("[attach]    更新前の値（この出力から手で戻せます）:");
            for (const k of changed) sayError(`[attach]    ${k}: ${JSON.stringify(pool[k])} → ${JSON.stringify(after[k])}`);
            for (const k of lostTriggers) sayError(`[attach]    LambdaConfig.${k}: ${JSON.stringify(pool.LambdaConfig[k])} → ${JSON.stringify(after.LambdaConfig?.[k])}`);
            process.exitCode = 1;
            return;
        }
        say(`[attach] ${TRIGGER} を付けました（読み直して確認済み・トリガー以外の設定は変わっていない）`);
    }
    say(TRIGGER === "CustomMessage"
        ? "[attach] 完了。次に送る確認コードのメールから、新規登録と再設定で文面が分かれます"
        : "[attach] 完了。次に新規登録した人から user グループとプロフィール行に入ります");
}

module.exports = { main, planAttach, buildLambdaConfigUpdate, buildUpdateParams, buildDetachParams, triggerFromArgs, policyAllowsPool, changedKeys, expectedFunctionName, poolNameForStage, READ_ONLY, TRIGGER, TRIGGERS };
if (require.main === module) {
    main().catch((e) => { sayError(e); process.exit(1); });
}
