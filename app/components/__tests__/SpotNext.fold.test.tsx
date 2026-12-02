import React from "react";
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";

/**
 * **「この観光スポットが載っている一覧」のチップを2行で畳む**（2026-12-02 判断・案の模型の「4 Web の観光スポットの頁」）。
 * 2行を超えた分は「ほかの一覧 ›」で開く。**リンクは全部 HTML に残す**（検索の入口を減らさない）。
 */
vi.mock("../openInApp", () => ({ useAppFallback: () => {}, useAppOpenHref: () => "" }));
vi.mock("../../i18n/context", () => ({ useLocale: () => ({ locale: "ja", labels: {} }) }));

import SpotNext from "../SpotNext";

const topics = (n: number) => Array.from({ length: n }, (_, i) => ({ href: `/spots/theme/t${i}`, label: `一覧${i}`, count: i + 1 }));

/** チップを1行に3つずつ並べた位置にする（happy-dom は並べないので、測る値を与える） */
const layoutRowsOf = (perRow: number) => {
    vi.spyOn(HTMLElement.prototype, "offsetTop", "get").mockImplementation(function (this: HTMLElement) {
        if (this.dataset.testid !== "spot-topic-chip") return 0;
        const i = Array.from(this.parentElement!.children).indexOf(this);
        return Math.floor(i / perRow) * 44;
    });
};

const view = (n: number) => render(<SpotNext isJa slug="goryokaku" hasSamples={false} list={null} hasNearby={false} topics={topics(n)} />);
const chips = () => screen.getAllByTestId("spot-topic-chip");
const visible = () => chips().filter((li) => !li.classList.contains("invisible"));

afterEach(() => vi.restoreAllMocks());

describe("一覧のチップを2行で畳む", () => {
    it("🔴 3行目からは見せず「ほかの一覧 ›」を出す。畳んだ分のリンクも HTML に残る", async () => {
        layoutRowsOf(3);
        const { container } = view(8);
        await waitFor(() => expect(visible()).toHaveLength(6));
        expect(chips()).toHaveLength(8);
        // 畳んだ分のリンクも HTML にある（検索の入口を減らさない）
        for (let i = 0; i < 8; i++) expect(container.querySelector(`a[href="/spots/theme/t${i}"]`), `t${i}`).toBeTruthy();
        expect(chips()[6].className).toContain("invisible");
        const list = screen.getByTestId("spot-topics-list");
        expect(list.dataset.folded).toBe("true");
        // 2行（34 + 10 + 34）と当たりの余白（上下 5）で切る
        expect(list.style.maxHeight).toBe("88px");
        expect(list.style.overflow).toBe("hidden");
        const more = screen.getByRole("button", { name: "ほかの一覧" });
        expect(more.getAttribute("aria-expanded")).toBe("false");
        expect(more.getAttribute("aria-controls")).toBe("spot-topics-list");
        expect(more.className).toContain("min-h-[44px]");
    });

    it("「ほかの一覧」を押すと全部見せ、最初に見えるようになったチップへ止まり先を移す", async () => {
        layoutRowsOf(3);
        view(8);
        await waitFor(() => expect(visible()).toHaveLength(6));
        const raf = vi.spyOn(window, "requestAnimationFrame").mockImplementation((cb) => { cb(0); return 0; });
        fireEvent.click(screen.getByRole("button", { name: "ほかの一覧" }));
        expect(visible()).toHaveLength(8);
        expect(screen.getByTestId("spot-topics-list").style.maxHeight).toBe("");
        expect(screen.queryByRole("button", { name: "ほかの一覧" })).toBeNull();
        expect(document.activeElement?.getAttribute("href")).toBe("/spots/theme/t6");
        raf.mockRestore();
    });

    it("2行に収まれば畳まず「ほかの一覧」も出さない", async () => {
        layoutRowsOf(3);
        view(6);
        await waitFor(() => expect(screen.getByTestId("spot-topics-list").dataset.folded).toBeUndefined());
        expect(visible()).toHaveLength(6);
        expect(screen.queryByRole("button", { name: "ほかの一覧" })).toBeNull();
        // 🔴 場所は取ったまま見えなくするだけ（出し入れで下が動かない）。押せず、止まり先にもならない
        const more = screen.getByTestId("spot-topics-more");
        expect(more.className).toContain("invisible");
        expect(more.getAttribute("tabindex")).toBe("-1");
    });

    it("🔴 測る前（水和の前）から「ほかの一覧」の場所を取っておき、測ってから見せる（中身が動かない）", async () => {
        layoutRowsOf(3);
        const { renderToString } = await import("react-dom/server");
        const html = renderToString(<SpotNext isJa slug="goryokaku" hasSamples={false} list={null} hasNearby={false} topics={topics(8)} />);
        // 水和の前の HTML にもボタンの場所がある（見えない形）
        expect(html).toMatch(/data-testid="spot-topics-more"[^>]*class="invisible /);
        view(8);
        await waitFor(() => expect(screen.getByTestId("spot-topics-more").className).not.toContain("invisible"));
    });

    it("🔴 2行に収まり、測った時点で「ほかの一覧」の段が画面の外（下）なら、場所ごと外す（見えない空白を残さない）", async () => {
        layoutRowsOf(3);
        vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
            const top = this.dataset.testid === "spot-topics-more" ? window.innerHeight + 200 : 0;
            return { top, bottom: top + 44, left: 0, right: 100, width: 100, height: 44, x: 0, y: top, toJSON: () => ({}) } as DOMRect;
        });
        view(6);
        await waitFor(() => expect(screen.queryByTestId("spot-topics-more")).toBeNull());
        expect(visible()).toHaveLength(6);
    });

    it("2行に収まっても、段が画面の中なら場所は残して見えなくするだけ（目の前の中身を動かさない）", async () => {
        layoutRowsOf(3);
        vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
            const top = this.dataset.testid === "spot-topics-more" ? 300 : 0;
            return { top, bottom: top + 44, left: 0, right: 100, width: 100, height: 44, x: 0, y: top, toJSON: () => ({}) } as DOMRect;
        });
        view(6);
        await waitFor(() => expect(screen.getByTestId("spot-topics-list").dataset.folded).toBeUndefined());
        expect(screen.getByTestId("spot-topics-more").className).toContain("invisible");
    });

    it("チップが2つ以下なら場所も取らない（2つは2行を超えない）", () => {
        view(2);
        expect(screen.queryByTestId("spot-topics-more")).toBeNull();
    });

    it("一覧が無ければチップの段ごと出さない", () => {
        view(0);
        expect(screen.queryByTestId("spot-topics")).toBeNull();
    });
});
