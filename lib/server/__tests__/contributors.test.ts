import { describe, it, expect } from "vitest";
import type { Photo } from "@/lib/data/photos";
import { contributorsOf, recentContributors } from "../contributors";

const p = (userId: string | undefined, createdAt: string, displayName?: string, over: object = {}) => ({ id: createdAt, src: "/a.jpg", userId, createdAt, displayName, ...over }) as Photo;
const opts = { hidden: () => false, usernames: {} };

describe("写真を載せた人の一覧", () => {
    it("写真の多い順。同じ数なら最近載せた人が先", () => {
        const all = contributorsOf([p("a", "2026-01-01", "A"), p("b", "2026-02-01", "B"), p("c", "2026-03-01", "C"), p("a", "2026-01-02", "A")], opts);
        expect(all.map((c) => [c.userId, c.photoCount])).toEqual([["a", 2], ["c", 1], ["b", 1]]);
        expect(recentContributors(all).map((c) => c.userId)).toEqual(["c", "b", "a"]);
    });
    it("名前は、いちばん新しい写真のもの。ユーザー名も付ける", () => {
        const [c] = contributorsOf([p("a", "2026-05-01", "新しい名前"), p("a", "2026-01-01", "前の名前"), p("a", "2026-06-01")], { ...opts, usernames: { a: { username: "tabi_a" } } });
        expect(c).toEqual({ userId: "a", displayName: "新しい名前", username: "tabi_a", photoCount: 3, lastPostedAt: "2026-06-01" });
    });
    it("🔴 検索に出さない設定の人、名前の無い人、非公開の写真、持ち主の無い写真は数えない", () => {
        const all = contributorsOf([p("hide", "2026-01-01", "隠す人"), p("noname", "2026-01-01"), p("x", "2026-01-01", "X", { published: false }), p(undefined, "2026-01-01", "Y"), p("ok", "2026-01-01", "出す人")],
            { ...opts, hidden: (id) => id === "hide" });
        expect(all.map((c) => c.userId)).toEqual(["ok"]);
    });
    it("最近の投稿者は8人まで。時刻の無い人は入れない", () => {
        const many = Array.from({ length: 12 }, (_, i) => p(`u${i}`, `2026-01-${String(i + 10)}`, `人${i}`));
        expect(recentContributors(contributorsOf([...many, p("none", "", "無し")], opts)).map((c) => c.userId)).toEqual([11, 10, 9, 8, 7, 6, 5, 4].map((i) => `u${i}`));
    });
});
