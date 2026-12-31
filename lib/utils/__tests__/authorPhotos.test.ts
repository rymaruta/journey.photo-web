import { describe, it, expect } from "vitest";
import type { Photo } from "@/lib/data/photos";
import { authorShelf, authorShelfText } from "../authorPhotos";

const p = (id: string, location?: string, over: Partial<Photo> = {}) => ({ id, src: "/a.jpg", userId: "u1", location, ...over }) as Photo;

describe("authorShelf（iOS の `AuthorMorePhotos`）", () => {
    it("開いている写真も含めて数え、多い県から2つ。人の写真と非公開は数えない", () => {
        const all = [p("1", "愛媛県 松山市"), p("2", "香川県 観音寺市"), p("3", "高松, 香川県"), p("4", "京都"),
            p("5", "高知県", { userId: "u2" }), p("6", "高知県", { published: false })];
        const shelf = authorShelf(all[0], all)!;
        expect(shelf).toEqual({ total: 4, places: ["香川県", "愛媛県"], more: true });
        expect(authorShelfText(shelf, "ja")).toBe("香川県、愛媛県などで 4枚");
        expect(authorShelfText(shelf, "en")).toBe("4 photos in Kagawa, Ehime and more");
    });
    it("全部の県が言えるときは「など」を付けず、県が読めなければ枚数だけ", () => {
        expect(authorShelfText(authorShelf(p("1"), [p("1", "香川県"), p("2", "香川県")])!, "ja")).toBe("香川県で 2枚");
        expect(authorShelfText(authorShelf(p("1"), [p("2", "パリ")])!, "ja")).toBe("2枚");
        expect(authorShelfText({ total: 1, places: [], more: true }, "en")).toBe("1 photo");
    });
});
