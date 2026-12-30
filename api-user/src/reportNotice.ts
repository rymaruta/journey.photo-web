/**
 * 通報を受けたことを、運営の窓口へメールで知らせる（札 journey.photo-ios#850・2026-12-10 owner が推奨を選んだ）。
 *
 * 前は、写真の通報は表に `report#…` の行を書くだけで、運営が気づく道が無かった（人と返信の通報は、アプリがメールのアプリを
 * 開いて窓口へ送っていた）。アプリの中の通報（写真・人・ストーリーの返信・ストーリーの答え・DM・グループ・旅行プランの会話）を、ここで1つの形で知らせる。
 *
 * - 宛先は運営の窓口（規約とプライバシーの頁の連絡先と同じ）。**コードとリポジトリには書かない。** 環境変数
 *   `REPORT_NOTICE_TO` で受ける（配るときに `deploy-api.yml` が、Web の配る設定の `contactEmail` から読んで渡す）
 * - 送り元は、サインインの知らせと同じ SES の送り元（`REPORT_NOTICE_FROM`）。どちらかが空の環境は送らない（staging など）
 * - 🔴 **本文に入れるのは、種類・理由・相手の id・通報の行の名前だけ。** 写真・本文・補足・名前など利用者が書いた中身と、
 *   通報した人のメールアドレスは入れない（中身は運営が表の行で読む）
 * - 押し直し（同じ行の上書き）では送らない。決めるのは呼ぶ側（`report.ts` の `saveReport`）
 * - **送れなくても投げない。** 通報そのものは成功にする。ログには失敗の種類（エラーの名前）だけを出す
 *   （エラーの文には ARN とアカウント番号が入ることがあるので出さない）
 */
import { sendEmail, fromHeader, type EmailMessage } from "./mail";
import { errName } from "./writeResult";

/** 通報の種類（メールの題と本文に出す） */
export type ReportKind = "photo" | "user" | "storyReply" | "storyAnswer" | "dm" | "group" | "tripChat";

export const REPORT_KIND_LABEL: Record<ReportKind, string> = {
    photo: "写真",
    user: "人（プロフィール）",
    storyReply: "ストーリーの返信",
    storyAnswer: "ストーリーの質問の答え",
    dm: "メッセージ（DM）",
    group: "グループのメッセージ",
    tripChat: "旅行プランの会話",
};

export type ReportNotice = {
    kind: ReportKind;
    /** 理由の決まった語（`REPORT_REASONS` の1つ。画面の言葉は Web の `REPORT_REASON_LABELS` とアプリが持つので、ここでは写さない） */
    reason: string;
    /** 通報された相手の id（写真は写真の id、人・返信・答え・DM・会話の通は書いた人の id、通を選ばないグループの通報はグループの id） */
    targetId: string;
    /** 通報の行の名前（表の `id`） */
    reportKey: string;
};

export const reportNoticeDeps: {
    send: (from: string, msg: EmailMessage) => Promise<void>;
    to: () => string;
    from: () => string;
} = {
    send: sendEmail,
    to: () => (process.env.REPORT_NOTICE_TO ?? "").trim(),
    from: () => (process.env.REPORT_NOTICE_FROM ?? "").trim(),
};

/** 知らせのメール（テキストだけ）。中身は決まった語と id だけ */
export function reportNoticeEmail(n: ReportNotice, to: string): EmailMessage {
    const kind = REPORT_KIND_LABEL[n.kind];
    const text = [
        "アプリで通報を受けました。",
        "",
        `種類: ${kind}`,
        `理由: ${n.reason}`,
        `相手の id: ${n.targetId}`,
        `通報の行: ${n.reportKey}`,
        "",
        "中身は表の通報の行で確かめてください。",
        "",
    ].join("\n");
    return { to, subject: `通報を受けました（${kind}）`, text };
}

/** 知らせる（投げない）。送ったら true */
export async function notifyReport(n: ReportNotice): Promise<boolean> {
    const to = reportNoticeDeps.to();
    const from = reportNoticeDeps.from();
    if (!to || !from) return false;
    try {
        await reportNoticeDeps.send(fromHeader(from), reportNoticeEmail(n, to));
        // 宛先・id はログに出さない
        console.log(JSON.stringify({ metric: "report_notice_email", kind: n.kind }));
        return true;
    } catch (e) {
        console.warn("report notice email failed:", errName(e) ?? "");
        return false;
    }
}
