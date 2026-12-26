import React from "react";
import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { NOT_FOUND_FOR_ATTR, HIDE_WHEN_REDIRECTING_ATTR, SHOW_WHEN_REDIRECTING_ATTR, notFoundRedirectScript, NOT_FOUND_REDIRECT_CSS } from "../../lib/utils/notFoundRedirect";

vi.mock("next/link", () => ({
    default: ({ children, prefetch: _p, ...rest }: { children: React.ReactNode; href: string; prefetch?: boolean }) => React.createElement("a", rest, children),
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

    it("戻る先は「ホームに戻る」", () => {
        const { container } = render(<NotFound />);
        expect(container.querySelector(`a[${NOT_FOUND_FOR_ATTR}="home"]`)?.textContent).toBe("ホームに戻る");
        expect(container.querySelector(`a[${NOT_FOUND_FOR_ATTR}="home"]`)?.getAttribute("href")).toBe("/");
    });

    // 2026-12-26: 開こうとした頁の一覧へ戻す道。主は1つだけ、下の行には同じ行き先を並べない
    it.each([
        ["home", "/", ["/spots", "/search"]],
        ["spots", "/spots", ["/", "/search"]],
        ["learn", "/learn", ["/", "/spots", "/search"]],
        ["today", "/today", ["/", "/spots", "/search"]],
        ["search", "/search", ["/", "/spots"]],
        ["category", "/category", ["/", "/spots", "/search"]],
    ])("場所が %s のとき、主は %s、下の行は %j", (section, primary, rows) => {
        const { container } = render(<NotFound />);
        const shown = (el: Element) => el.getAttribute(NOT_FOUND_FOR_ATTR)!.split(" ").includes(section);
        const all = Array.from(container.querySelectorAll(`[${NOT_FOUND_FOR_ATTR}]`)).filter(shown);
        expect(all.filter((e) => e.tagName === "A").map((e) => e.getAttribute("href"))).toEqual([primary]);
        expect(all.filter((e) => e.tagName === "LI").map((e) => e.querySelector("a")!.getAttribute("href"))).toEqual(rows);
        expect(screen.getAllByRole("heading", { level: 1 }).map((h) => h.tagName + h.textContent)).toEqual(["H1ページが見つかりません"]);
    });
});
