import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

/**
 * Maintenance の `stack-status`（`scripts/stack-status.sh`）は**読むだけ**（2026-12-01）。
 *
 * Deploy API Lambdas が apple-signin のスタックで毎回止まった件で、本番のスタックが何を待っているかを
 * 見るために足した。本番を読むのはこの道だけにしたので、ここから書き込めてはいけない。
 * `aws` の呼び出しを1つずつ拾い、読む動詞（describe・list・get・filter）だけであることを見る。
 */
const ROOT = join(__dirname, "..", "..");
const script = readFileSync(join(ROOT, "scripts/stack-status.sh"), "utf8");
const code = script.replace(/^\s*#.*$/gm, "");
const wf = readFileSync(join(ROOT, ".github/workflows/maintenance.yml"), "utf8");

/** `aws <service> <command>` の組 */
const calls = [...code.matchAll(/\baws\s+([a-z0-9-]+)\s+([a-z0-9-]+)/g)].map((m) => `${m[1]} ${m[2]}`);

describe("stack-status は読むだけ", () => {
    it("aws の呼び出しを拾えている（空で緑にしない）", () => {
        expect(calls).toEqual(expect.arrayContaining([
            "cloudformation describe-stacks",
            "cloudformation describe-stack-events",
            "cloudformation list-stack-resources",
            "lambda get-function-configuration",
        ]));
    });

    it("呼ぶのは読む動詞だけ", () => {
        const bad = calls.filter((c) => !/^[a-z0-9-]+ (describe|list|get|filter)-/.test(c));
        expect(bad, `読むだけではない呼び出し: ${bad.join(", ")}`).toEqual([]);
    });

    it("🔴 Lambda の環境変数（鍵が入る）を出さない。欄を選んで読む", () => {
        const lambda = code.slice(code.indexOf("lambda get-function-configuration"));
        expect(lambda.slice(0, 300)).toMatch(/--query '\[FunctionName, Runtime, State/);
        expect(code).not.toMatch(/Environment/);
    });

    // 2026-12-01 の1回目の本番の回は、鍵を日本語にした --query が JMESPath で弾かれ、何も読めずに緑で終わった
    it("--query の中は ASCII だけ（JMESPath は日本語の鍵を読めない）", () => {
        const queries = [...code.matchAll(/--query\s+(['"])([\s\S]*?)\1/g)].map((m) => m[2]);
        expect(queries.length).toBeGreaterThanOrEqual(5);
        for (const q of queries) expect(q, q).toMatch(/^[\x20-\x7e]*$/);
    });

    it("アカウントの番号を伏せる", () => {
        expect(code).toMatch(/echo "::add-mask::\$account"/);
    });

    it("スタックの名前は形を確かめてから使う", () => {
        expect(code).toMatch(/\[\[ "\$stack" =~ \^\[A-Za-z\]\[A-Za-z0-9-\]\{0,127\}\$ \]\]/);
    });
});

describe("Maintenance の stack-status の配線", () => {
    const at = wf.indexOf("if: inputs.task == 'stack-status'");
    const rest = wf.slice(at);
    const step = rest.slice(0, rest.search(/\n {6}- (?:name|uses):/));

    it("段がある", () => {
        expect(at).toBeGreaterThan(0);
        expect(step).toContain("run: bash scripts/stack-status.sh");
    });

    it("🔴 apply を受け取らない（書き込む道が無い）", () => {
        expect(step).not.toMatch(/inputs\.apply/);
    });

    it("入力の名前は env で渡す（run: に直に埋めない）", () => {
        expect(step).toMatch(/\n {10}STACKS: \$\{\{ inputs\.stack_name/);
        expect(step.split("run:")[1].split("\n")[0]).not.toContain("${{");
    });
});
