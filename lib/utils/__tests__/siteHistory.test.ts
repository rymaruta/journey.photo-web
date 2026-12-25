import { describe, it, expect, beforeEach } from "vitest";
import { noteSitePath, cameFromSite, resetSiteHistoryForTest } from "../siteHistory";

/** 写真の頁の戻る（‹）が来た頁へ戻ってよいか（2026-12-21・最高の案「新しい案」7） */
describe("siteHistory", () => {
    beforeEach(() => resetSiteHistoryForTest());

    it("直接開いた最初の頁では false（戻るとサイトの外へ出るので、トップへ）", () => {
        noteSitePath("/photo/abc");
        expect(cameFromSite()).toBe(false);
    });

    it("サイトの中で道が変わったら true", () => {
        noteSitePath("/spots/takaya-jinja");
        noteSitePath("/photo/abc");
        expect(cameFromSite()).toBe(true);
    });

    it("同じ道を何度描き直しても数えない", () => {
        noteSitePath("/photo/abc");
        noteSitePath("/photo/abc");
        expect(cameFromSite()).toBe(false);
    });
});
