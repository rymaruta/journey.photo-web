import { describe, it, expect, vi, afterEach } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

/**
 * Maintenance の台本のログに AWS のアカウント番号（12桁）を出さない（2026-12-01）。
 * journey.photo-web は公開のリポジトリで、Actions のログは誰でも読める。関数の ARN は
 * `arn:aws:lambda:<region>:***:function:<名前>` の形で出す（`stack-status` と同じく番号は伏せる）。
 */
/* eslint-disable @typescript-eslint/no-require-imports */
const mask = require("../lib/maskAccount.js") as { maskAccount: (s: string) => string };
type Send = { send: (c: unknown) => Promise<unknown> };
type Main = (deps: { argv?: string[]; idp?: Send; lambda?: Send }) => Promise<void>;
const apple = require("../attach-apple-triggers.js") as { main: Main };
const post = require("../attach-post-confirmation.js") as { main: Main };
/* eslint-enable @typescript-eslint/no-require-imports */

const ACCT = "123456789012";
const arn = (fn: string) => `arn:aws:lambda:ap-northeast-1:${ACCT}:function:${fn}`;
const APPLE_FN = arn("photo-gallery-apple-signin-prod-appleAuthChallenge");
const POST_FN = arn("photo-gallery-api-prod-postConfirmation");
const OTHER_FN = arn("photo-gallery-apple-signin-staging-appleAuthChallenge");
const POOL = {
    Id: "ap-northeast-1_P", Name: "prod-journey-photo-client-spa",
    Arn: `arn:aws:cognito-idp:ap-northeast-1:${ACCT}:userpool/ap-northeast-1_P`,
    LambdaConfig: { PostConfirmation: POST_FN, DefineAuthChallenge: OTHER_FN },
};

/** console に出たものを全部集める */
function capture() {
    const lines: string[] = [];
    const grab = (...a: unknown[]) => { lines.push(a.map(String).join(" ")); };
    vi.spyOn(console, "log").mockImplementation(grab);
    vi.spyOn(console, "error").mockImplementation(grab);
    return lines;
}

/** Cognito と Lambda の口の代わり（UpdateUserPool は送った LambdaConfig をそのまま映す） */
function fakes(fnArn: string) {
    let current: Record<string, unknown> = { ...POOL };
    const idp: Send = {
        send: async (c) => {
            const name = (c as object).constructor.name;
            if (name === "DescribeUserPoolCommand") return { UserPool: current };
            if (name === "ListUserPoolsCommand") return { UserPools: [{ Id: POOL.Id, Name: POOL.Name }] };
            if (name === "UpdateUserPoolCommand") {
                current = { ...current, LambdaConfig: (c as { input: { LambdaConfig: unknown } }).input.LambdaConfig };
                return {};
            }
            throw new Error(`思わぬ命令: ${name}`);
        },
    };
    const lambda: Send = {
        send: async (c) => {
            const name = (c as object).constructor.name;
            if (name === "GetFunctionConfigurationCommand") return { FunctionArn: fnArn };
            if (name === "GetPolicyCommand") throw Object.assign(new Error("none"), { name: "ResourceNotFoundException" });
            if (name === "AddPermissionCommand") return {};
            throw new Error(`思わぬ命令: ${name}`);
        },
    };
    return { idp, lambda };
}

describe("ログにアカウント番号を出さない", () => {
    const saved = { STAGE: process.env.STAGE, COGNITO_USER_POOL_ID: process.env.COGNITO_USER_POOL_ID };
    afterEach(() => {
        for (const [k, v] of Object.entries(saved)) {
            if (v === undefined) delete process.env[k]; else process.env[k] = v;
        }
        vi.restoreAllMocks();
        process.exitCode = 0;
    });

    it("ARN の番号の所だけ *** にする（ほかの数字・プール ID は残す）", () => {
        expect(mask.maskAccount(APPLE_FN)).toBe("arn:aws:lambda:ap-northeast-1:***:function:photo-gallery-apple-signin-prod-appleAuthChallenge");
        expect(mask.maskAccount(`{"PostConfirmation":"${POST_FN}"}`)).toBe('{"PostConfirmation":"arn:aws:lambda:ap-northeast-1:***:function:photo-gallery-api-prod-postConfirmation"}');
        expect(mask.maskAccount(`account ${ACCT} denied`)).toBe("account *** denied");
        expect(mask.maskAccount("ap-northeast-1_ZbuhDQsWz 1764570000000 v26.13.1")).toBe("ap-northeast-1_ZbuhDQsWz 1764570000000 v26.13.1");
    });

    it("attach-apple-triggers: 付けるまで流しても、番号は出ず、伏せた ARN は出る", async () => {
        const lines = capture();
        process.env.STAGE = "prod";
        process.env.COGNITO_USER_POOL_ID = POOL.Id;
        const f = fakes(APPLE_FN);
        await apple.main({ argv: ["--apply"], ...f });
        const out = lines.join("\n");
        expect(out).toContain("arn:aws:lambda:ap-northeast-1:***:function:photo-gallery-apple-signin-staging-appleAuthChallenge");
        expect(out).not.toContain(ACCT);
    });

    it("attach-post-confirmation: 下見で、番号は出ず、伏せた ARN は出る", async () => {
        const lines = capture();
        process.env.STAGE = "prod";
        process.env.COGNITO_USER_POOL_ID = POOL.Id;
        const f = fakes(POST_FN);
        await post.main({ argv: [], ...f });
        const out = lines.join("\n");
        expect(out).toContain("arn:aws:lambda:ap-northeast-1:***:function:photo-gallery-api-prod-postConfirmation");
        expect(out).not.toContain(ACCT);
    });

    // 鍵を SSM に置く台本（2026-12-02・地図の確かめ役の指摘 B）。失敗の文（SSM の AccessDenied など）には
    // ロールの ARN＝アカウント番号が入るので、失敗は伏せる sayError で出す
    it("鍵の台本（apple-signin-key・mapkit-key）は、失敗の文を伏せて出す", () => {
        for (const f of ["apple-signin-key-to-ssm.js", "mapkit-key-to-ssm.js"]) {
            const src = readFileSync(join(process.cwd(), "scripts", f), "utf8");
            expect(src, f).not.toMatch(/console\.error\(/);
            expect(src, f).toMatch(/sayError\(`::error::\$\{e\.message\}`\)/);
            expect(src, f).toContain('require("./lib/maskAccount")');
        }
    });

    // signin-readiness は SSM・DynamoDB・HTTP も読むので、出し方の決まり（console を直に呼ばない）で守る
    it("3つの台本は console を直に呼ばず、伏せる say・sayError だけで出す", () => {
        for (const f of ["attach-apple-triggers.js", "attach-post-confirmation.js", "signin-readiness.js"]) {
            const src = readFileSync(join(process.cwd(), "scripts", f), "utf8");
            expect(src, f).not.toMatch(/console\.(log|error|warn|info)\(/);
            expect(src, f).toContain('require("./lib/maskAccount")');
        }
    });
});
