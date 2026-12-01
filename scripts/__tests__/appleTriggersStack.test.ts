import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

/**
 * 「Apple でサインイン」のトリガーをスタックで付けるのをやめる **1段目**（2026-12-01）。
 *
 * `existing: true` のカスタムリソースを持つスタックだけ、11-26 から反映が止まるようになったので外す。ただ、そのまま外すと
 * CloudFormation がカスタムリソースを消すときに serverless の消す処理が走り、プールからトリガー3つと呼び出し許可を外す
 * （利用者が Apple と Google で入れなくなる）。1段目は、カスタムリソースに Retain を付けて「雛形から外しても消さない」にし、
 * 呼び出し許可をスタックでも持つだけ。トリガーは今のまま。2段目で `events` を外す。
 *
 * serverless が package で作る雛形は手元で確かめた（`resources.extensions` で `Custom::CognitoUserPool` に
 * DeletionPolicy・UpdateReplacePolicy が付く。serverless は cognito への AWS::Lambda::Permission を作らない＝許可は
 * カスタムリソースの関数が CloudFormation の外で付けている）。ここは、その形が yml から崩れないことを見る。
 */
const sls = readFileSync(join(process.cwd(), "api-user/serverless.apple-signin.yml"), "utf8");
/** コメント行を落とす */
const code = sls.split("\n").filter((l) => !l.trimStart().startsWith("#")).join("\n");

/** serverless v3 の名前の決まり（`naming.getCustomResourceCognitoUserPoolResourceLogicalId`）: 関数名の頭を大文字に＋CustomCognitoUserPool1 */
const customResourceId = (fn: string) => `${fn[0].toUpperCase()}${fn.slice(1)}CustomCognitoUserPool1`;

describe("1段目: カスタムリソースに Retain を付ける（トリガーは今のまま）", () => {
    it("トリガー3つはまだ existing: true で付いている（1段目では外さない）", () => {
        const fn = code.slice(code.indexOf("\n  appleAuthChallenge:\n"), code.indexOf("\nresources:\n"));
        for (const t of ["DefineAuthChallenge", "CreateAuthChallenge", "VerifyAuthChallengeResponse"]) {
            expect(fn).toMatch(new RegExp(`trigger: ${t}\\n\\s+existing: true`));
        }
    });

    it("関数 appleAuthChallenge のカスタムリソースに DeletionPolicy・UpdateReplacePolicy の Retain が付く", () => {
        expect(customResourceId("appleAuthChallenge")).toBe("AppleAuthChallengeCustomCognitoUserPool1");
        const ext = code.slice(code.indexOf("\n  extensions:\n"));
        expect(ext).toMatch(/\n {4}AppleAuthChallengeCustomCognitoUserPool1:\n {6}DeletionPolicy: Retain\n {6}UpdateReplacePolicy: Retain\n/);
    });

    it("Cognito（この環境のプール）がトリガーの関数を呼べる許可をスタックが持つ", () => {
        const block = sls.slice(sls.indexOf("    AppleAuthChallengeCognitoInvoke:"));
        expect(block).toMatch(/^ {4}AppleAuthChallengeCognitoInvoke:\n {6}Type: AWS::Lambda::Permission\n/);
        const body = block.split(/\n {4}\S/)[0];
        expect(body).toContain("Action: lambda:InvokeFunction");
        expect(body).toContain("Principal: cognito-idp.amazonaws.com");
        expect(body).toContain("Fn::GetAtt: [AppleAuthChallengeLambdaFunction, Arn]");
        expect(body).toContain("SourceArn: arn:aws:cognito-idp:${aws:region}:${aws:accountId}:userpool/${param:cognitoUserPoolId}");
    });
});
