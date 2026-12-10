import { expect, vi } from "vitest";
import { reportNoticeDeps } from "../../reportNotice";
import type { EmailMessage } from "../../mail";

/**
 * 通報の口が運営の窓口へ知らせる決まり（札 journey.photo-ios#850・`report.ts` の `saveReport`）を、口ごとの試験の中で確かめる。
 * DM・グループ・旅行プランの会話の試験が使う（写真・人・返信・答えは `reportNotice.test.ts`）。
 *
 *  1. 1通送る。本文は種類・理由・相手の id・通報の行の名前だけ
 *  2. 本文に、利用者が書いた中身（`secrets`）とメールアドレスが入らない
 *  3. 同じ人が同じ相手を何度押しても1通だけ
 *  4. 送るのに失敗しても通報は 200（ログに番号と宛先を出さない）
 *
 * `call` はまだ通報していない状態から呼ぶ。`reset` で行を消せる（4 の前に、知らせが出る状態へ戻す）
 */
export async function expectReportNotice(opts: {
    call: () => Promise<{ statusCode: number }>;
    kind: string;
    target: string;
    key: string;
    secrets: string[];
    reset: () => void;
}): Promise<void> {
    const TO = "ops-inbox@example.test";
    const FROM = "no-reply@example.test";
    const orig = { ...reportNoticeDeps };
    const sent: { from: string; msg: EmailMessage }[] = [];
    try {
        reportNoticeDeps.to = () => TO;
        reportNoticeDeps.from = () => FROM;
        reportNoticeDeps.send = async (from, msg) => { sent.push({ from, msg }); };

        // 1・3: 3回押して1通
        for (let i = 0; i < 3; i++) expect((await opts.call()).statusCode).toBe(200);
        expect(sent, "押し直しで送り直している").toHaveLength(1);
        const { msg } = sent[0];
        expect(msg.to).toBe(TO);
        expect(msg.subject).toBe(`通報を受けました（${opts.kind}）`);
        expect(msg.text).toContain(`種類: ${opts.kind}`);
        expect(msg.text).toContain(`相手の id: ${opts.target}`);
        expect(msg.text).toContain(`通報の行: ${opts.key}`);
        // 2: 中身とアドレスを入れない
        const all = `${msg.subject}\n${msg.text}`;
        for (const s of opts.secrets) expect(all, s).not.toContain(s);
        expect(all).not.toMatch(/@/);

        // 4: 送れなくても成功
        opts.reset();
        const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
        reportNoticeDeps.send = async () => {
            throw Object.assign(new Error(`arn:aws:ses:ap-northeast-1:123456789012:identity/x ${TO}`), { name: "MessageRejected" });
        };
        expect((await opts.call()).statusCode).toBe(200);
        const logged = JSON.stringify(warn.mock.calls);
        expect(logged).toContain("MessageRejected");
        expect(logged).not.toContain("123456789012");
        expect(logged).not.toContain(TO);
        warn.mockRestore();
    } finally {
        Object.assign(reportNoticeDeps, orig);
    }
}
