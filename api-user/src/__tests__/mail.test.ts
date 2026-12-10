import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * SES に渡す形（`mail.ts`・札 journey.photo-ios#850）。サインインの知らせと通報の知らせが同じ部品を使う。
 * SDK は差し替えて、送る命令の中身だけを見る（外へは出ない）
 */
const sent = vi.hoisted(() => [] as Record<string, unknown>[]);
vi.mock("@aws-sdk/client-sesv2", () => {
    class SendEmailCommand { constructor(public input: Record<string, unknown>) {} }
    class SESv2Client {
        constructor(public config: Record<string, unknown>) {}
        async send(cmd: SendEmailCommand) { sent.push(cmd.input); return {}; }
    }
    return { SESv2Client, SendEmailCommand };
});

const { sendEmail, fromHeader, FROM_NAME } = await import("../mail");

beforeEach(() => { sent.length = 0; });

describe("sendEmail", () => {
    it("送り元・宛先・題・テキストと HTML を、文字コードつきで渡す", async () => {
        await sendEmail(fromHeader("no-reply@example.test"), { to: "ops@example.test", subject: "題", text: "本文", html: "<p>本文</p>" });
        expect(sent).toEqual([{
            FromEmailAddress: "\"journey.photo\" <no-reply@example.test>",
            Destination: { ToAddresses: ["ops@example.test"] },
            Content: {
                Simple: {
                    Subject: { Data: "題", Charset: "UTF-8" },
                    Body: { Text: { Data: "本文", Charset: "UTF-8" }, Html: { Data: "<p>本文</p>", Charset: "UTF-8" } },
                },
            },
        }]);
    });

    it("HTML が無ければテキストだけ（通報の知らせ）。宛先は1人だけ", async () => {
        await sendEmail(fromHeader("no-reply@example.test"), { to: "ops@example.test", subject: "題", text: "本文" });
        const input = sent[0] as { Destination: { ToAddresses: string[] }; Content: { Simple: { Body: Record<string, unknown> } } };
        expect(input.Content.Simple.Body).toEqual({ Text: { Data: "本文", Charset: "UTF-8" } });
        expect(input.Destination.ToAddresses).toEqual(["ops@example.test"]);
    });

    it("差出人の名前は journey.photo", () => {
        expect(FROM_NAME).toBe("journey.photo");
        expect(fromHeader("a@b.c")).toBe("\"journey.photo\" <a@b.c>");
    });
});
