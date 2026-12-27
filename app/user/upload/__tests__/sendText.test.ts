import { describe, it, expect } from "vitest";
import { sendFailureText, sentText } from "../sendText";

const base = { failed: 1, sent: 2, total: 3, nothingSaved: false, published: true, offline: false, locale: "ja" };

describe("送れなかったときの文", () => {
    it("別々の投稿は、済んだ数と、押すと残りだけ送ることを言う", () => {
        const t = sendFailureText(base);
        expect(t.message).toBe("3件のうち1件を投稿できませんでした。");
        expect(t.note).toContain("2件は投稿できています");
        expect(t.note).toContain("残りの1件だけ");
    });
    it("1件にまとめる回は、上がった写真があっても「まだ投稿していません」", () => {
        expect(sendFailureText({ ...base, nothingSaved: true }).message).toContain("まだ投稿していません");
    });
    it("圏外なら、電波と、内容が残っていることを言う", () => {
        const t = sendFailureText({ ...base, sent: 0, failed: 3, offline: true });
        expect(t.message).toContain("電波が届いていません");
        expect(t.note).toContain("残っています");
    });
    it("1枚だけのときは「外してください」と言わない（外すと何も残らない）", () => {
        expect(sendFailureText({ ...base, sent: 0, total: 1 }).note).not.toContain("外して");
    });
    it("下書きの回に「投稿」と言わない", () => {
        const t = sendFailureText({ ...base, published: false });
        expect(t.message + t.note).not.toContain("投稿");
        expect(sentText({ count: 1, grouped: false, published: false, audience: "everyone", locale: "ja" }).message).toBe("下書きに保存しました");
    });
});

describe("終わった知らせ", () => {
    it("まとめた回は1件、別々の回は件数で言う", () => {
        expect(sentText({ count: 3, grouped: true, published: true, audience: "everyone", locale: "ja" }).message).toBe("3枚を1件の投稿にしました");
        expect(sentText({ count: 3, grouped: false, published: true, audience: "everyone", locale: "ja" }).message).toBe("3件を投稿しました");
    });
    it("絞った回は、だれに見えるかと、ウェブサイトに載らないことを言う", () => {
        const t = sentText({ count: 1, grouped: false, published: true, audience: "followers", locale: "ja" });
        expect(t.message).toContain("フォロワーのみ");
        expect(t.detail).toContain("ウェブサイトには載りません");
    });
});
