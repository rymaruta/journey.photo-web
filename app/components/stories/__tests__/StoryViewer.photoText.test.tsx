import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import type { StoryGroup } from "@/lib/stories";

// アプリの「文字」で書いた文は写真に焼き込んである。サーバーは `photoText` に文を残すが、
// 見る画面が描くと2度出る（2026-12-22）

vi.mock("@/lib/utils/log", () => ({ log: { warn: vi.fn(), error: vi.fn(), info: vi.fn() } }));
vi.mock("../../../../lib/utils/api", () => ({
    userFetch: vi.fn(async () => ({ ok: true, json: async () => ({}) })),
    publicFetch: vi.fn(),
    userPublicFetch: vi.fn(),
}));

import StoryViewer from "../StoryViewer";

beforeEach(() => {
    Object.defineProperty(HTMLMediaElement.prototype, "play", {
        configurable: true, writable: true, value: () => Promise.resolve(),
    });
});

const groups = (extra: Record<string, unknown>) => ([{
    userId: "me", displayName: "自分",
    items: [{
        id: "s1", src: "https://cdn/x/a.jpg", userId: "me", mediaType: "image",
        createdAt: "2026-07-04T10:00:00Z", expiresAt: "2099-07-05T10:00:00Z",
        ...extra,
    }],
}] as unknown as StoryGroup[]);

const view = (extra: Record<string, unknown>) => render(
    <StoryViewer groups={groups(extra)} initialGroupIndex={0} locale="ja"
        ownUserId="me" isAuthenticated onSeen={vi.fn()} onClose={vi.fn()} />,
);

describe("写真に焼き込んだ文字（photoText）", () => {
    it("画面には描かず、写真の読み上げ（alt）にだけ使う", () => {
        view({ photoText: "雲海の朝" });
        expect(screen.getByAltText("雲海の朝")).toBeInTheDocument();
        expect(screen.queryByText("雲海の朝"), "写真の中の文字と2度出している").toBeNull();
    });

    it("ひとことのある今までの1本は、今までどおり下に出す", () => {
        view({ caption: "夕凪の港で" });
        expect(screen.getByText("夕凪の港で")).toBeInTheDocument();
    });

    it("形の違う値は使わない", () => {
        const { container } = view({ photoText: { a: 1 } });
        expect(container.querySelector("img.story-media-in")?.getAttribute("alt")).toBe("");
    });
});
