import { describe, it, expect } from "vitest";
import { saveFailure, SaveUnclearError, sendFailureText, sentText } from "../sendText";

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

describe("保存が通ったか分からない回", () => {
    it("「まだ投稿していません」と言わず、写真を外すことも勧めない（外して押すと2件目ができうる）", () => {
        for (const offline of [false, true]) {
            const t = sendFailureText({ ...base, nothingSaved: true, inDoubt: true, offline });
            expect(t.message).toContain("投稿できたか確かめられませんでした");
            expect(t.message + t.note).not.toContain("まだ投稿していません");
            expect(t.note).toContain("写真を外さずに");
        }
    });
    it("通信断、時間切れ、5xx だけが「分からない」。4xx とログイン切れは通っていないと分かる", () => {
        expect(saveFailure(new TypeError("Failed to fetch"), true, "ja").inDoubt).toBe(true);
        expect(saveFailure(new DOMException("応答がありません（20秒）", "TimeoutError"), true, "ja").inDoubt).toBe(true);
        const s5xx = saveFailure(new SaveUnclearError("保存できませんでした"), true, "ja");
        expect(s5xx.inDoubt).toBe(true);
        expect(s5xx.error, "上の知らせと食い違う").toBe("保存できたか確かめられませんでした。");
        expect(saveFailure(new Error("アップロード上限に達しています"), true, "ja").inDoubt).toBe(false);
        expect(saveFailure(new TypeError("Failed to fetch"), false, "ja").inDoubt).toBe(false);
    });
});
