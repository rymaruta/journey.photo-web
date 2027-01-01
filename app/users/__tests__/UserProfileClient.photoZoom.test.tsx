import React from "react";
import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import type { Photo } from "@/lib/data/photos";

/**
 * 人のページの写真の札（`PhotoCard`）が、写真を開く動きの元（`PhotoZoomSource`）で写真を包むこと。
 * 包みを外すと、人のページから写真を開いても広がらない。
 */
vi.mock("next/dynamic", () => ({ default: () => () => null }));
vi.mock("../../i18n/context", () => ({ useLocale: () => ({ locale: "ja" }) }));
vi.mock("../../../lib/hooks/useToast", () => ({ useToast: () => ({ showToast: vi.fn() }) }));
vi.mock("@/lib/utils/log", () => ({ log: { warn: vi.fn(), error: vi.fn(), info: vi.fn() } }));

const { PhotoCard } = await import("../UserProfileClient");

describe("人のページ: 写真を開く動きの印", () => {
    it("札の写真の箱が PhotoZoomSource に包まれ、その写真の印を持つ（リンクの中）", () => {
        const photo = { id: "p9", src: "https://cdn/p9.jpg", title: "朝の湖", published: true } as unknown as Photo;
        const { container } = render(<PhotoCard photo={photo} locale="ja" isOwner={false} />);
        const box = container.querySelector("[data-photo-zoom-source]");
        expect(box?.getAttribute("data-photo-zoom-source")).toBe("p9");
        expect(box?.closest("a")?.getAttribute("href")).toContain("p9");
    });

    it("「非公開」は四隅の持ち主のボタンと並べず、真ん中に置く（段の細い札で編集に重ならない）", () => {
        const photo = { id: "p9", src: "https://cdn/p9.jpg", published: false } as unknown as Photo;
        render(<PhotoCard photo={photo} locale="ja" isOwner onDelete={vi.fn()} />);
        const badge = screen.getByText("非公開");
        expect(badge.className).toContain("top-1/2 left-1/2");
        expect(badge.className).not.toContain("bottom-");
    });
});
