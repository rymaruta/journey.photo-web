import { describe, it, expect, vi, afterEach } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

/**
 * 「Apple でサインイン」のトリガー3つを、スタック（serverless の `existing: true`）ではなく
 * Maintenance の `attach-apple-triggers` で付ける（2026-12-01）。
 *
 * 11-26 から、serverless のカスタムリソース（`existing: true` の Cognito のトリガー。zip を作り、nodejs18.x の関数を配る）を
 * 持つスタック（`serverless.apple-signin.yml`・`api/serverless.yml`）の反映だけが止まるようになり、本番の Apple の段は
 * 11-29 から毎回止まった。持たないスタックは1度も止まっていない。カスタムリソースをやめて止まる道を消した。
 * ここは (1) 戻っていないこと（スタックにトリガーを書かない） (2) 付ける台本が本番のプールのほかの設定を壊さないこと を見る。
 */
/* eslint-disable @typescript-eslint/no-require-imports */
const mod = require("../attach-apple-triggers.js") as {
    main: (deps: { argv?: string[]; idp?: { send: (c: unknown) => Promise<unknown> }; lambda?: { send: (c: unknown) => Promise<unknown> } }) => Promise<void>;
    planAppleTriggers: (a: { lambdaConfig?: Record<string, string>; functionArn: string; remove?: boolean }) => {
        changes: Record<string, string | null>; warnings: string[];
    };
    lambdaConfigMismatches: (
        before: Record<string, string> | undefined, after: Record<string, string> | undefined, changes: Record<string, string | null>,
    ) => string[];
};
const attach = require("../attach-post-confirmation.js") as {
    buildLambdaConfigUpdate: (pool: Record<string, unknown>, changes: Record<string, string | null>) => Record<string, unknown>;
};
const stage = require("../lib/signinStage.js") as { CUSTOM_TRIGGERS: string[] };
const guard = require("../apple-retain-guard.js") as { RESOURCE: string; retainState: (body: unknown) => string };
/* eslint-enable @typescript-eslint/no-require-imports */

const FN = "arn:aws:lambda:ap-northeast-1:123:function:photo-gallery-apple-signin-prod-appleAuthChallenge";
const OTHER = "arn:aws:lambda:ap-northeast-1:123:function:photo-gallery-apple-signin-staging-appleAuthChallenge";
const POST = "arn:aws:lambda:ap-northeast-1:123:function:photo-gallery-api-prod-postConfirmation";
const ALL = { DefineAuthChallenge: FN, CreateAuthChallenge: FN, VerifyAuthChallengeResponse: FN };

const root = process.cwd();
const read = (p: string) => readFileSync(join(root, p), "utf8");
/** コメント行を落とす（注記に書いた `existing: true` の説明に引っかからないように） */
const code = (src: string) => src.split("\n").filter((l) => !l.trimStart().startsWith("#")).join("\n");

describe("attach-apple-triggers の判断", () => {
    it("トリガーは3つ（Define・Create・Verify）", () => {
        expect(stage.CUSTOM_TRIGGERS).toEqual(["DefineAuthChallenge", "CreateAuthChallenge", "VerifyAuthChallengeResponse"]);
    });

    it("付いていなければ3つとも付ける・付いていれば何もしない", () => {
        expect(mod.planAppleTriggers({ lambdaConfig: { PostConfirmation: POST }, functionArn: FN }).changes).toEqual(ALL);
        expect(mod.planAppleTriggers({ lambdaConfig: { ...ALL, PostConfirmation: POST }, functionArn: FN }).changes).toEqual({});
    });

    it("一部だけなら足りない分だけ付ける。別の関数を指していれば付け替えて知らせる", () => {
        const partial = mod.planAppleTriggers({ lambdaConfig: { DefineAuthChallenge: FN }, functionArn: FN });
        expect(partial.changes).toEqual({ CreateAuthChallenge: FN, VerifyAuthChallengeResponse: FN });
        const other = mod.planAppleTriggers({ lambdaConfig: { ...ALL, CreateAuthChallenge: OTHER }, functionArn: FN });
        expect(other.changes).toEqual({ CreateAuthChallenge: FN });
        expect(other.warnings.join("")).toContain(OTHER);
    });

    // 外すときは、この関数を指しているものだけ。PostConfirmation と、別の関数のトリガーには触らない
    it("外すときは、この関数を指す3つだけ外す", () => {
        expect(mod.planAppleTriggers({ lambdaConfig: { ...ALL, PostConfirmation: POST }, functionArn: FN, remove: true }).changes)
            .toEqual({ DefineAuthChallenge: null, CreateAuthChallenge: null, VerifyAuthChallengeResponse: null });
        const other = mod.planAppleTriggers({ lambdaConfig: { DefineAuthChallenge: OTHER }, functionArn: FN, remove: true });
        expect(other.changes).toEqual({});
        expect(other.warnings).toHaveLength(1);
    });

    // UpdateUserPool は渡さなかった項目を既定に戻す。ほかのトリガーと設定を丸ごと送り返すこと
    it("本文は3つだけ差し替え、PostConfirmation とほかの設定を残す", () => {
        const pool = {
            Id: "ap-northeast-1_AAAA", Name: "prod-journey-photo-client-spa", Arn: "arn:x",
            LambdaConfig: { PostConfirmation: POST, CustomMessage: "arn:cm" },
            EmailVerificationMessage: "mail {####}", MfaConfiguration: "OFF",
        };
        const p = attach.buildLambdaConfigUpdate(pool, ALL);
        expect(p.LambdaConfig).toEqual({ PostConfirmation: POST, CustomMessage: "arn:cm", ...ALL });
        expect(p.EmailVerificationMessage).toBe("mail {####}");
        expect(p.MfaConfiguration).toBe("OFF");
        expect(p.UserPoolId).toBe("ap-northeast-1_AAAA");
        expect(p).not.toHaveProperty("Arn");
        expect(p).not.toHaveProperty("Name");
        // 元の LambdaConfig は書き換えない（あとで前後を見比べるため）
        expect(pool.LambdaConfig).toEqual({ PostConfirmation: POST, CustomMessage: "arn:cm" });
        const off = attach.buildLambdaConfigUpdate({ ...pool, LambdaConfig: { ...pool.LambdaConfig, ...ALL } },
            { DefineAuthChallenge: null, CreateAuthChallenge: null, VerifyAuthChallengeResponse: null });
        expect(off.LambdaConfig).toEqual({ PostConfirmation: POST, CustomMessage: "arn:cm" });
    });

    it("読み直したとき、狙いと違う所（ほかのトリガーが消えた・付いていない）を見つける", () => {
        const before = { PostConfirmation: POST };
        expect(mod.lambdaConfigMismatches(before, { PostConfirmation: POST, ...ALL }, ALL)).toEqual([]);
        expect(mod.lambdaConfigMismatches(before, ALL, ALL)).toEqual(["PostConfirmation"]);
        expect(mod.lambdaConfigMismatches(before, { PostConfirmation: POST, DefineAuthChallenge: FN }, ALL))
            .toEqual(["CreateAuthChallenge", "VerifyAuthChallengeResponse"]);
        const removed = { DefineAuthChallenge: null, CreateAuthChallenge: null, VerifyAuthChallengeResponse: null };
        expect(mod.lambdaConfigMismatches({ ...before, ...ALL }, before, removed)).toEqual([]);
        expect(mod.lambdaConfigMismatches({ ...before, ...ALL }, { ...before, DefineAuthChallenge: FN }, removed)).toEqual(["DefineAuthChallenge"]);
    });
});

describe("スタックはトリガーを付けない（カスタムリソースを使わない）", () => {
    const sls = read("api-user/serverless.apple-signin.yml");

    it("Apple でサインインのスタックに cognitoUserPool の出来事・existing: true が無い", () => {
        expect(code(sls)).not.toMatch(/-\s*cognitoUserPool:/);
        expect(code(sls)).not.toMatch(/existing:\s*true/);
        expect(code(sls)).not.toMatch(/cognitoPoolName/);
        // 1段目の Retain の extensions も外す（無い部品を伸ばすと serverless がエラーで止める）
        expect(code(sls)).not.toMatch(/CustomCognitoUserPool1/);
        expect(code(sls)).not.toMatch(/\n {2}extensions:/);
    });

    // 11-26 からの止まり方は、カスタムリソースを持つスタックだけで起きた。user API 側のどのスタックにも戻さない
    it("api-user のどのスタックも existing: true を使わない", () => {
        const files = readdirSync(join(root, "api-user")).filter((f) => /^serverless(\..+)?\.yml$/.test(f));
        expect(files.length).toBeGreaterThan(5);
        const bad = files.filter((f) => /existing:\s*true/.test(code(read(`api-user/${f}`))));
        expect(bad).toEqual([]);
    });

    // 呼び出し許可はもとはカスタムリソースが CloudFormation の外で付けていた。スタックが持ち、この環境のプールだけに絞る
    it("トリガーの関数を Cognito（この環境のプール）が呼べる許可をスタックが持つ", () => {
        const block = sls.slice(sls.indexOf("    AppleAuthChallengeCognitoInvoke:"));
        expect(block).toMatch(/^ {4}AppleAuthChallengeCognitoInvoke:\n {6}Type: AWS::Lambda::Permission\n/);
        const body = block.split(/\n {4}\S/)[0];
        expect(body).toContain("Action: lambda:InvokeFunction");
        expect(body).toContain("Principal: cognito-idp.amazonaws.com");
        // serverless の名前の決まり（関数 appleAuthChallenge → AppleAuthChallengeLambdaFunction）
        expect(body).toContain("Fn::GetAtt: [AppleAuthChallengeLambdaFunction, Arn]");
        expect(sls).toMatch(/\n {2}appleAuthChallenge:\n/);
        expect(body).toContain("SourceArn: arn:aws:cognito-idp:${aws:region}:${aws:accountId}:userpool/${param:cognitoUserPoolId}");
    });

    it("反映の段はプール名を渡さない（スタックはもうプールを名前で探さない）", () => {
        const deploy = read(".github/workflows/deploy-api.yml");
        const step = deploy.slice(deploy.indexOf("- name: Serverless deploy（Apple でサインイン・別スタック）"));
        const end = step.search(/\n {6}- (?:name|uses):/);
        const run = end > 0 ? step.slice(0, end) : step;
        expect(run).toContain("--config serverless.apple-signin.yml");
        expect(run).not.toContain('--param "cognitoPoolName=');
        expect(run).toContain('--param "cognitoUserPoolId=');
    });
});

/**
 * 台本の `main` を、AWS の口（Cognito・Lambda）を差し替えて流す。送った命令の名前を順に残す。
 * `pool` は DescribeUserPool が返すプール（2回目以降は UpdateUserPool で送った LambdaConfig を映す）。
 */
function fakes(pool: Record<string, unknown>, opts: { addPermissionError?: string } = {}) {
    const sent: string[] = [];
    let current = { ...pool };
    const idp = {
        send: async (c: unknown) => {
            const name = (c as object).constructor.name;
            sent.push(name);
            if (name === "DescribeUserPoolCommand") return { UserPool: current };
            if (name === "UpdateUserPoolCommand") {
                current = { ...current, LambdaConfig: (c as { input: { LambdaConfig: unknown } }).input.LambdaConfig };
                return {};
            }
            throw new Error(`思わぬ命令: ${name}`);
        },
    };
    const lambda = {
        send: async (c: unknown) => {
            const name = (c as object).constructor.name;
            sent.push(name);
            if (name === "GetFunctionConfigurationCommand") return { FunctionArn: FN };
            if (name === "GetPolicyCommand") throw Object.assign(new Error("no policy"), { name: "ResourceNotFoundException" });
            if (name === "AddPermissionCommand") {
                if (opts.addPermissionError) throw Object.assign(new Error("x"), { name: opts.addPermissionError });
                return {};
            }
            throw new Error(`思わぬ命令: ${name}`);
        },
    };
    return { sent, idp, lambda };
}

describe("attach-apple-triggers の main（AWS の口を差し替えて流す）", () => {
    const saved = { STAGE: process.env.STAGE, COGNITO_USER_POOL_ID: process.env.COGNITO_USER_POOL_ID };
    afterEach(() => {
        for (const [k, v] of Object.entries(saved)) {
            if (v === undefined) delete process.env[k]; else process.env[k] = v;
        }
        vi.restoreAllMocks();
    });
    const quiet = () => { vi.spyOn(console, "log").mockImplementation(() => {}); vi.spyOn(console, "error").mockImplementation(() => {}); };
    const prodPool = { Id: "ap-northeast-1_P", Name: "prod-journey-photo-client-spa", Arn: "arn:pool:prod", LambdaConfig: { PostConfirmation: POST } };

    // 環境の取り違えの止め（assertPoolName）。staging のつもりで本番のプールを書く（またはその逆）を「動かない」に倒す
    it("STAGE とプール名が合わなければ、何も書かずに止まる", async () => {
        quiet();
        process.env.STAGE = "prod";
        process.env.COGNITO_USER_POOL_ID = "ap-northeast-1_S";
        const f = fakes({ ...prodPool, Id: "ap-northeast-1_S", Name: "staging-journey-photo-client-spa" });
        await expect(mod.main({ argv: ["--apply"], idp: f.idp, lambda: f.lambda })).rejects.toThrow(/別の環境のプール/);
        expect(f.sent).toEqual(["DescribeUserPoolCommand"]);

        process.env.STAGE = "staging";
        const g = fakes(prodPool);
        await expect(mod.main({ argv: ["--apply"], idp: g.idp, lambda: g.lambda })).rejects.toThrow(/別の環境のプール/);
        expect(g.sent).toEqual(["DescribeUserPoolCommand"]);
    });

    it("下見（apply なし）は何も書かない", async () => {
        quiet();
        process.env.STAGE = "prod";
        process.env.COGNITO_USER_POOL_ID = "ap-northeast-1_P";
        const f = fakes(prodPool);
        await mod.main({ argv: [], idp: f.idp, lambda: f.lambda });
        expect(f.sent).not.toContain("UpdateUserPoolCommand");
        expect(f.sent).not.toContain("AddPermissionCommand");
    });

    // 同じ StatementId の文がもうあると AddPermission は ResourceConflict を返す。「もうある」として進む
    it("呼び出し許可がもうある（ResourceConflict）ときは落ちずに、トリガーを付ける", async () => {
        quiet();
        process.env.STAGE = "prod";
        process.env.COGNITO_USER_POOL_ID = "ap-northeast-1_P";
        const f = fakes(prodPool, { addPermissionError: "ResourceConflictException" });
        await mod.main({ argv: ["--apply"], idp: f.idp, lambda: f.lambda });
        expect(f.sent).toContain("AddPermissionCommand");
        expect(f.sent).toContain("UpdateUserPoolCommand");
        expect(process.exitCode ?? 0).toBe(0);
    });

    it("ほかの失敗は隠さない", async () => {
        quiet();
        process.env.STAGE = "prod";
        process.env.COGNITO_USER_POOL_ID = "ap-northeast-1_P";
        const f = fakes(prodPool, { addPermissionError: "AccessDeniedException" });
        await expect(mod.main({ argv: ["--apply"], idp: f.idp, lambda: f.lambda })).rejects.toThrow();
        expect(f.sent).not.toContain("UpdateUserPoolCommand");
    });
});

describe("2段目を配る前の確かめ（今のスタックのカスタムリソースが Retain か）", () => {
    const tpl = (r?: Record<string, unknown>) => ({ Resources: { Other: { Type: "AWS::IAM::Role" }, ...(r ? { [guard.RESOURCE]: r } : {}) } });

    it("無い・Retain なら進み、Retain が無ければ止める", () => {
        expect(guard.RESOURCE).toBe("AppleAuthChallengeCustomCognitoUserPool1");
        expect(guard.retainState(tpl())).toBe("absent");
        expect(guard.retainState(tpl({ Type: "Custom::CognitoUserPool", DeletionPolicy: "Retain" }))).toBe("retain");
        expect(guard.retainState(tpl({ Type: "Custom::CognitoUserPool" }))).toBe("unsafe");
        expect(guard.retainState(tpl({ Type: "Custom::CognitoUserPool", DeletionPolicy: "Delete" }))).toBe("unsafe");
        // 文字列で来ても読む。読めなければ止める側に倒す（例外）
        expect(guard.retainState(JSON.stringify(tpl({ DeletionPolicy: "Retain" })))).toBe("retain");
        expect(() => guard.retainState("Resources: {}")).toThrow();
        expect(() => guard.retainState({})).toThrow();
    });

    it("Apple の段は、serverless で配る前に今の雛形を読んで確かめる", () => {
        const deploy = read(".github/workflows/deploy-api.yml");
        const step = deploy.slice(deploy.indexOf("- name: Serverless deploy（Apple でサインイン・別スタック）"));
        const run = step.slice(step.indexOf("        run: |"));
        const runCode = code(run);
        const at = (s: string) => runCode.indexOf(s);
        expect(at("aws cloudformation get-template --stack-name \"$stack\"")).toBeGreaterThan(0);
        expect(runCode).toContain('stack="photo-gallery-apple-signin-${{ needs.config.outputs.envName }}"');
        expect(at("| node ../scripts/apple-retain-guard.js")).toBeGreaterThan(at("aws cloudformation get-template"));
        expect(at("npx serverless@3 deploy")).toBeGreaterThan(at("| node ../scripts/apple-retain-guard.js"));
        // 読めない（スタックが無い以外）ときは止める
        expect(runCode).toMatch(/grep -q "does not exist"[\s\S]*?else[\s\S]*?exit 1\n\s*fi/);
        // 段は set -euo pipefail（確かめの node が失敗したら段も失敗）
        expect(run).toMatch(/^ {8}run: \|\n {10}set -euo pipefail\n/);
    });
});
