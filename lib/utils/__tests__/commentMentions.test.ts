import { describe, it, expect } from "vitest";
import { splitMentions } from "../commentMentions";

describe("splitMentions（#901）", () => {
    it("呼んだ人の @名前 だけをリンクの区切りにする", () => {
        expect(splitMentions("@あおい 見て、@りん も", [{ uid: "a", name: "あおい" }])).toEqual([
            { text: "@あおい", uid: "a" },
            { text: " 見て、@りん も" },
        ]);
    });
    it("長い名前を先に当てる", () => {
        expect(splitMentions("@そらまめ さん", [{ uid: "s", name: "そら" }, { uid: "m", name: "そらまめ" }])).toEqual([
            { text: "@そらまめ", uid: "m" },
            { text: " さん" },
        ]);
    });
    it("退会した人・呼んでいない文はふつうの文のまま", () => {
        expect(splitMentions("@あおい どうも", [{ uid: "a", name: "退会したユーザー", deleted: true }])).toEqual([{ text: "@あおい どうも" }]);
        expect(splitMentions("メール a@b", undefined)).toEqual([{ text: "メール a@b" }]);
    });
});
