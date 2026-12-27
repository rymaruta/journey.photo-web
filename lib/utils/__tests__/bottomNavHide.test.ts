import { describe, it, expect } from "vitest";
import { nextBarHidden, hidesBarOnScroll, BAR_SHOW_TOP } from "@/app/components/BottomNav";
import { placeNameAndRegion } from "@/lib/utils/metaPlace";

// 2026-11-15（札 journey.photo-ios#625）: 写真の頁（スマホ）は、下へ送ると下の帯を隠し、上へ戻すと出す
describe("下の帯を送ると隠す", () => {
    // 2026-12-15（Web 版のレビュー）: 読む頁（写真、観光スポットなど）に広げた。ホームと人の頁は今のまま
    it("読む頁だけ", () => {
        expect(hidesBarOnScroll("/photo/abc")).toBe(true);
        expect(hidesBarOnScroll("/spots/x")).toBe(true);
        expect(hidesBarOnScroll("/")).toBe(false);
        expect(hidesBarOnScroll("/users/u1")).toBe(false);
    });
    it("下へ送ると隠し、上へ戻すと出す", () => {
        expect(nextBarHidden(200, 260, false)).toBe(true);
        expect(nextBarHidden(260, 240, true)).toBe(false);
    });
    it("小さな揺れでは今のまま", () => {
        expect(nextBarHidden(200, 203, false)).toBe(false);
        expect(nextBarHidden(200, 197, true)).toBe(true);
    });
    it("頁の上の方では必ず出す", () => {
        expect(nextBarHidden(0, BAR_SHOW_TOP - 1, true)).toBe(false);
        expect(nextBarHidden(0, BAR_SHOW_TOP + 40, false)).toBe(true);
    });
});

describe("写真の頁の撮影地（名前と、県と市）", () => {
    const line = (v?: string) => { const { name, region } = placeNameAndRegion(v); return [name, region]; };
    it("名前と、県、市の順。住所の全文と国は出さない", () => {
        expect(line("国営昭和記念公園, 立川市, 東京, 日本")).toEqual(["国営昭和記念公園", "立川市"]);
        expect(line("ひろめ市場, 追手筋, 追手筋一丁目, 廿代町, 高知市, 高知県, 780-8571, 日本")).toEqual(["ひろめ市場", "高知県 高知市"]);
        expect(line("香川県 観音寺市 高屋神社")).toEqual(["高屋神社", "香川県 観音寺市"]);
    });
    it("切れない名前はそのまま、空は空。中黒を使わない", () => {
        expect(line("山中湖")).toEqual(["山中湖", ""]);
        expect(line("")).toEqual(["", ""]);
        expect(line(undefined)).toEqual(["", ""]);
        expect(line("国営昭和記念公園, 立川市, 東京, 日本").join("")).not.toMatch(/[·・]/);
    });
});
