import { describe, it, expect } from "vitest";
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { userGroupLines } = require("../diagnose-aws.js") as {
    userGroupLines: (a: { groups: string[]; confirmed: string[]; inGroup: string[]; admins?: string[]; poolId: string }) => string[];
};

/**
 * **「新規登録した人が投稿できない」を切り分ける行。**
 *
 * 投稿系のページは `cognito:groups` に `user` があるかで通る。グループを入れる
 * のは PostConfirmation トリガーだが、**そこは失敗しても握って先へ進む**
 * （登録そのものを失敗させない方が軽い、という意図的な判断）。結果として
 * 「ログインできるのに投稿だけ永久に開けない」人ができる。
 *
 * 診断がいちばん危ないのは**「0件」と言うとき**なので、組み立てを直接見る。
 */
const POOL = "ap-northeast-1_XXXX";

describe("Cognito のグループの診断", () => {
    it("グループが1つも無いときは、そう言い切る", () => {
        const out = userGroupLines({ groups: [], confirmed: [], inGroup: [], poolId: POOL }).join("\n");
        expect(out).toContain("**1つも無い**");
        expect(out).toContain("`user` グループがありません");
        expect(out, "直し方が出ていない").toContain(`create-group --user-pool-id ${POOL} --group-name user`);
    });

    it("user だけ無いときも同じ扱い（admin があっても投稿はできない）", () => {
        const out = userGroupLines({ groups: ["admin"], confirmed: ["a"], inGroup: [], poolId: POOL }).join("\n");
        expect(out).toContain("`user` グループがありません");
    });

    it("全員入っていれば「原因は別」と言う", () => {
        const out = userGroupLines({ groups: ["user"], confirmed: ["a", "b"], inGroup: ["a", "b"], poolId: POOL }).join("\n");
        expect(out).toContain("確認済みの利用者: 2人");
        expect(out).toContain("✅ 全員がグループに入っています");
        expect(out, "誰も落ちていないのに落ちていると言っている").not.toContain("❌");
    });

    // **ここが本題。** 抜けている人を数え落とすと「問題なし」に見える
    it("抜けている人は人数だけ言い、ID は出さず、直す道（repair-user-groups）を案内する", () => {
        const out = userGroupLines({ groups: ["user"], confirmed: ["a-id", "b-id", "c-id"], inGroup: ["a-id"], poolId: POOL }).join("\n");
        expect(out).toContain("グループに入っていない人: 2人");
        expect(out).toContain("repair-user-groups");
        expect(out, "公開ログに利用者の ID を出している").not.toMatch(/[abc]-id/);
        expect(out).not.toContain("--username");
    });

    it("多くても人数だけ（ID を並べない）", () => {
        const confirmed = Array.from({ length: 14 }, (_, i) => `u${i}`);
        const out = userGroupLines({ groups: ["user"], confirmed, inGroup: [], poolId: POOL }).join("\n");
        expect(out).toContain("グループに入っていない人: 14人");
        expect(out).not.toMatch(/\bu\d+\b/);
    });

    // 2026-11-29（札 #764）: 運営の admin 1人を「投稿できない人」と出し続けていた。
    // admin は `user` に入れない（`repair-user-groups` の `planRepair` と同じ）し、入っていなくても投稿できる
    it("admin の人は抜けている人に数えない（repair-user-groups の下見と食い違わない）", () => {
        const out = userGroupLines({
            groups: ["admin", "user"], confirmed: ["a", "b", "boss"], inGroup: ["a", "b"], admins: ["boss"], poolId: POOL,
        }).join("\n");
        expect(out).toContain("`admin` グループ: 1人");
        expect(out).toContain("✅ 全員がグループに入っています");
        expect(out, "admin を投稿できない人と言っている").not.toContain("❌");
    });

    it("admin を除いても、本当に抜けている人は名指しする", () => {
        const out = userGroupLines({
            groups: ["admin", "user"], confirmed: ["a", "c", "boss"], inGroup: ["a"], admins: ["boss"], poolId: POOL,
        }).join("\n");
        expect(out).toContain("グループに入っていない人: 1人");
        expect(out).not.toMatch(/\bboss\b|--username/);
    });

    // 判定そのものが効いているか（空を渡して通らないこと）
    it("検出器の自己確認: 入っている人だけなら ❌ を出さない", () => {
        const out = userGroupLines({ groups: ["user", "admin"], confirmed: ["x"], inGroup: ["x", "y"], poolId: POOL }).join("\n");
        expect(out).not.toContain("❌");
    });
});
