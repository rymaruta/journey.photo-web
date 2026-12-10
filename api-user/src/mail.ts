/**
 * メールを送る部品（SES・SESv2 の SendEmail）。サインインの知らせ（`federatedNotice.ts`）と、
 * 通報の知らせ（`reportNotice.ts`）が使う（2026-12-10 判断・札 journey.photo-ios#850。前は `federatedNotice.ts` の中にあった）。
 *
 * 🔴 送る権限は、決めた送り元からだけ（各スタックの IAM の `ses:FromAddress`）。ここは送るだけで、宛先や本文は呼ぶ側が決める。
 *    失敗は投げる（握りつぶすかどうかは呼ぶ側が決める）
 */
import { SESv2Client, SendEmailCommand } from "@aws-sdk/client-sesv2";

export type EmailMessage = { to: string; subject: string; text: string; html?: string };

/** 差出人の名前 */
export const FROM_NAME = "journey.photo";

/** 差出人（`"journey.photo" <no-reply@…>`） */
export const fromHeader = (address: string) => `"${FROM_NAME}" <${address}>`;

let ses: SESv2Client | null = null;

/** 1通送る。`from` は `fromHeader` で作った差出人 */
export async function sendEmail(from: string, msg: EmailMessage): Promise<void> {
    ses ??= new SESv2Client({ region: process.env.AWS_REGION ?? "ap-northeast-1" });
    await ses.send(new SendEmailCommand({
        FromEmailAddress: from,
        Destination: { ToAddresses: [msg.to] },
        Content: {
            Simple: {
                Subject: { Data: msg.subject, Charset: "UTF-8" },
                Body: {
                    Text: { Data: msg.text, Charset: "UTF-8" },
                    ...(msg.html ? { Html: { Data: msg.html, Charset: "UTF-8" } } : {}),
                },
            },
        },
    }));
}
