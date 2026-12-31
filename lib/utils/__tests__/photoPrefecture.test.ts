import { describe, it, expect } from "vitest";
import { prefectureInText } from "../photoPrefecture";
import { PREFECTURE_NAMES, prefectureOfText } from "../../../api-user/src/badges";

// 行った県の数は、サーバー（メダルの「都道府県」）とアプリと同じ当て方にする
describe("撮影地の文字に書かれた県", () => {
    it.each([
        ["東京都, 日本", "東京都"], ["東京", "東京都"], ["東京タワー, 東京, 日本", "東京都"], ["京都 清水寺", "京都府"],
        ["北海道", "北海道"], ["福岡", "福岡県"], ["香川県 観音寺市 高屋神社", "香川県"], ["Kyoto, Japan", "京都府"],
        ["Naraha", null], ["パリ, フランス", null], ["", null], [undefined, null],
    ])("%s → %s", (text, want) => {
        expect(prefectureInText(text)).toBe(want);
        // サーバーの答えと食い違わない
        const i = prefectureOfText(text);
        expect(i === null ? null : PREFECTURE_NAMES[i]).toBe(want);
    });
});
