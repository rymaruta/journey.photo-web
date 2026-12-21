import React from "react";
import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { HIDE_WHEN_REDIRECTING_ATTR, SHOW_WHEN_REDIRECTING_ATTR, notFoundRedirectScript, NOT_FOUND_REDIRECT_CSS } from "../../lib/utils/notFoundRedirect";

vi.mock("next/link", () => ({
    default: ({ children, href }: { children: React.ReactNode; href: string }) => React.createElement("a", { href }, children),
}));

const NotFound = (await import("../not-found")).default;

/**
 * 404 の殻（2026-12-21）。投稿したての写真や人の頁は、JS の束を待たずに、本文より前のスクリプトが描く前に振り替える。
 * 頁には骨組みと 404 の文の両方があり、どちらを見せるかは `<html>` の印と CSS が決める（JS の無い人には 404 の文）
 */
describe("404 の殻", () => {
    it("本文より前に、振り替えのスクリプトと CSS を置く", () => {
        const { container } = render(<NotFound />);
        const script = container.querySelector("script");
        const style = container.querySelector("style");
        // 本体に `<` を書かない（HTML として読まれると、そこから先が要素に化ける）
        expect(notFoundRedirectScript()).not.toContain("<");
        expect(script?.textContent).toBe(notFoundRedirectScript());
        expect(style?.textContent).toBe(NOT_FOUND_REDIRECT_CSS);
        const main = container.querySelector("main")!;
        expect(script!.compareDocumentPosition(main) & Node.DOCUMENT_POSITION_FOLLOWING, "スクリプトが本文の後ろにある").toBeTruthy();
    });

    it("骨組みは印がある間だけ出す側、404 の文は印がある間は隠す側に置く", () => {
        const { container } = render(<NotFound />);
        const bones = container.querySelector(`[${SHOW_WHEN_REDIRECTING_ATTR}]`);
        expect(bones?.querySelector('[role="status"]'), "骨組みが無い").not.toBeNull();
        const text = container.querySelector(`[${HIDE_WHEN_REDIRECTING_ATTR}]`)!;
        expect(text.textContent).toContain("ページが見つかりません");
    });

    it("戻る先は「ホームへ」", () => {
        render(<NotFound />);
        expect(screen.getByRole("link", { name: "ホームへ" }).getAttribute("href")).toBe("/");
    });
});
