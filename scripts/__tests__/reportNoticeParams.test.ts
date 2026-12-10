import { describe, it, expect } from "vitest";
import { readFileSync, mkdtempSync, mkdirSync, writeFileSync, copyFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { spawnSync } from "node:child_process";

/**
 * 通報の知らせの宛先と送り元を serverless の `--param` にする（`scripts/report-notice-params.sh`・札 journey.photo-ios#850）。
 * 宛先は Web の配る設定（`deploy.yml` の `contactEmail`）から読み、ほかの所に書き写さない。
 */

const ROOT = join(__dirname, "..", "..");
const SCRIPT = join(ROOT, "scripts", "report-notice-params.sh");
const DEPLOY_YML = readFileSync(join(ROOT, ".github/workflows/deploy.yml"), "utf8");
const DEPLOY_API_YML = readFileSync(join(ROOT, ".github/workflows/deploy-api.yml"), "utf8");
/** 宛先（`deploy.yml` の1行から取る。試験にも書き写さない） */
const CONTACT = /^\s*contactEmail=(\S+)\s*$/m.exec(DEPLOY_YML)?.[1] ?? "";

const run = (env: Record<string, string>, stage = "prod", script = SCRIPT) =>
    spawnSync("bash", [script, stage], { encoding: "utf8", env: { ...process.env, SIGNIN_EMAIL_ENABLED: "", SIGNIN_EMAIL_FROM: "", ...env } });

describe("report-notice-params.sh", () => {
    it("deploy.yml に contactEmail の行が1つだけある", () => {
        expect(DEPLOY_YML.match(/^\s*contactEmail=\S+\s*$/gm)).toHaveLength(1);
        expect(CONTACT).toMatch(/^[^@\s]+@[^@\s]+\.[A-Za-z]{2,}$/);
    });

    it("本番で SES がある環境は、宛先・送り元・送り元のドメインを渡す。宛先はログに出さない", () => {
        const r = run({ SIGNIN_EMAIL_ENABLED: "true", SIGNIN_EMAIL_FROM: "no-reply@example.test" });
        expect(r.status).toBe(0);
        expect(r.stdout.split("\n").filter(Boolean)).toEqual([
            "--param", `reportNoticeTo=${CONTACT}`,
            "--param", "reportNoticeFrom=no-reply@example.test",
            "--param", "reportNoticeDomain=example.test",
        ]);
        expect(r.stderr).not.toContain(CONTACT);
    });

    it("送り元の変数が無ければ、サインインの知らせと同じ既定の送り元", () => {
        const r = run({ SIGNIN_EMAIL_ENABLED: "true" });
        expect(r.stdout).toContain("reportNoticeFrom=no-reply@journey-photo.com");
        expect(r.stdout).toContain("reportNoticeDomain=journey-photo.com");
    });

    it("staging と、SES の無い環境は何も渡さない（送らない）", () => {
        for (const [env, stage] of [[{ SIGNIN_EMAIL_ENABLED: "true" }, "staging"], [{}, "prod"], [{ SIGNIN_EMAIL_ENABLED: "false" }, "prod"]] as const) {
            const r = run(env, stage);
            expect(r.status, stage).toBe(0);
            expect(r.stdout, stage).toBe("");
        }
    });

    it("contactEmail が読めない・形が違うときは止める（壊れた宛先で配らない）", () => {
        const dir = mkdtempSync(join(tmpdir(), "report-notice-"));
        try {
            mkdirSync(join(dir, "scripts"));
            mkdirSync(join(dir, ".github/workflows"), { recursive: true });
            copyFileSync(SCRIPT, join(dir, "scripts/report-notice-params.sh"));
            for (const yml of ["          gaId=\"\"\n", "          contactEmail=not-an-address\n", "          contactEmail=a@b.jp\n          contactEmail=c@d.jp\n"]) {
                writeFileSync(join(dir, ".github/workflows/deploy.yml"), yml);
                const r = run({ SIGNIN_EMAIL_ENABLED: "true" }, "prod", join(dir, "scripts/report-notice-params.sh"));
                expect(r.status, yml).not.toBe(0);
                expect(r.stdout, yml).toBe("");
                // 止めるときも、読んだ値（宛先になるはずだったもの）を stderr に出さない
                for (const v of ["not-an-address", "a@b.jp", "c@d.jp"]) expect(r.stderr, yml).not.toContain(v);
            }
        } finally {
            rmSync(dir, { recursive: true, force: true });
        }
    });

    it("deploy-api.yml は、user API、別スタック、旅行プランの会話の段でこの台本を通して渡す（宛先を直に書かない）", () => {
        expect(DEPLOY_API_YML.match(/bash \.\.\/scripts\/report-notice-params\.sh/g)).toHaveLength(3);
        expect(DEPLOY_API_YML).not.toContain(CONTACT);
        for (const f of ["serverless.yml", "serverless.dm.yml", "serverless.stories.yml", "serverless.groups.yml", "serverless.trip-share.yml"]) {
            const yml = readFileSync(join(ROOT, "api-user", f), "utf8");
            expect(yml, f).not.toContain(CONTACT);
            expect(yml, f).toContain("REPORT_NOTICE_TO: ${param:reportNoticeTo, ''}");
            expect(yml, f).toMatch(/- ses:SendEmail\n\s+Resource:\n\s+- arn:aws:ses:\$\{aws:region\}:\$\{aws:accountId\}:identity\/\$\{param:reportNoticeDomain, 'journey-photo\.com'\}\n\s+Condition:\n\s+StringEquals:\n\s+ses:FromAddress: \$\{param:reportNoticeFrom, ''\}\n\s+ForAllValues:StringEquals:\n\s+ses:Recipients:\n\s+- \$\{param:reportNoticeTo, ''\}/);
        }
    });
});
