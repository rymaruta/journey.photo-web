import React from "react";
import { describe, it, expect, vi } from "vitest";
import { render } from "@testing-library/react";
import type { Photo } from "@/lib/data/photos";

/**
 * ホームの写真（`HomePhotoGrid` のほかの新しい写真・`FeedPost` のフォロー中の投稿）が、写真を開く動きの元
 * （`PhotoZoomSource`）で写真を包むこと。包みを外すと、ホームから写真を開いても広がらない。
 */
vi.mock("../../../auth/context", () => ({ useAuth: () => ({ isAuthenticated: false, loading: false, userId: null }) }));
vi.mock("@/lib/hooks/useToast", () => ({ useToast: () => ({ showToast: vi.fn() }) }));
vi.mock("@/lib/hooks/usePhotoLikes", () => ({
    usePhotoLikes: () => ({ liked: false, count: 0, pending: false, toggle: vi.fn() }),
}));
vi.mock("../../SaveSpotButton", () => ({ default: () => null }));

import HomePhotoGrid from "../HomePhotoGrid";
import FeedPost from "../FeedPost";

const photo = (id: string): Photo => ({ id, src: `https://cdn/${id}.jpg`, title: `題${id}`, displayName: "丸田", location: "パリ" } as Photo);

describe("ホーム: 写真を開く動きの印", () => {
    it("ほかの新しい写真（HomePhotoGrid）の札は、どれも写真の箱を PhotoZoomSource で包む", () => {
        const { container } = render(<HomePhotoGrid gridId="new" photos={[photo("a"), photo("b"), photo("c")]} locale="ja" moreLabel="もっと見る" />);
        const links = Array.from(container.querySelectorAll<HTMLAnchorElement>("a[data-photo-id]"));
        expect(links).toHaveLength(3);
        for (const a of links) {
            expect(a.querySelector("[data-photo-zoom-source]")?.getAttribute("data-photo-zoom-source"), a.dataset.photoId).toBe(a.dataset.photoId);
        }
    });

    it("フォロー中の投稿（FeedPost）の写真は PhotoZoomSource で包み、写真の頁へのリンクの中にある", () => {
        const { container } = render(<FeedPost photo={photo("f1")} locale="ja" likedKnown={null} spots={{} as never} />);
        const box = container.querySelector("[data-photo-zoom-source]");
        expect(box?.getAttribute("data-photo-zoom-source")).toBe("f1");
        expect(box?.closest("a[data-photo-id]")?.getAttribute("data-photo-id")).toBe("f1");
    });
});
