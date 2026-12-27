import React from "react";
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import MoreMenu from "../MoreMenu";

describe("MoreMenu（⋯）", () => {
    const items = [
        { key: "a", label: "リンクをコピー", onSelect: vi.fn() },
        { key: "b", label: "この投稿を通報する", onSelect: vi.fn(), danger: true },
    ];

    it("押すと一覧、選ぶと閉じて onSelect", () => {
        render(<MoreMenu items={items} label="その他" />);
        const btn = screen.getByRole("button", { name: "その他" });
        expect(btn.getAttribute("aria-expanded")).toBe("false");
        fireEvent.click(btn);
        expect(btn.getAttribute("aria-expanded")).toBe("true");
        fireEvent.click(screen.getByRole("menuitem", { name: "この投稿を通報する" }));
        expect(items[1].onSelect).toHaveBeenCalled();
        expect(screen.queryByRole("menu")).toBeNull();
    });

    it("Escape で閉じてボタンへ戻る。外側を押しても閉じる", () => {
        render(<div><MoreMenu items={items} label="その他" /><p>外</p></div>);
        const btn = screen.getByRole("button", { name: "その他" });
        fireEvent.click(btn);
        fireEvent.keyDown(document, { key: "Escape" });
        expect(screen.queryByRole("menu")).toBeNull();
        expect(document.activeElement).toBe(btn);
        fireEvent.click(btn);
        fireEvent.pointerDown(screen.getByText("外"));
        expect(screen.queryByRole("menu")).toBeNull();
    });

    // 一覧の項目は選ぶと消える。戻さないと、続けて開く確認の窓を閉じた後のフォーカスが body に落ちる
    it("項目を選ぶと、動きの前にボタンへフォーカスが戻る", () => {
        let at: Element | null = null;
        render(<MoreMenu items={[{ key: "d", label: "削除する", onSelect: () => { at = document.activeElement; } }]} label="その他" />);
        const btn = screen.getByRole("button", { name: "その他" });
        fireEvent.click(btn);
        fireEvent.click(screen.getByRole("menuitem", { name: "削除する" }));
        expect(at).toBe(btn);
        expect(document.activeElement).toBe(btn);
    });

    it("項目が無ければボタンごと出さない（押しても何も無いボタンを置かない）", () => {
        const { container } = render(<MoreMenu items={[]} label="その他" />);
        expect(container.querySelector("button")).toBeNull();
    });

    it("危険な項目は赤", () => {
        render(<MoreMenu items={items} label="その他" />);
        fireEvent.click(screen.getByRole("button", { name: "その他" }));
        expect(screen.getByRole("menuitem", { name: "この投稿を通報する" }).className).toContain("text-danger");
        expect(screen.getByRole("menuitem", { name: "リンクをコピー" }).className).not.toContain("text-danger");
    });
});

// 2026-10-31 束 1: 行き先を持つ項目はリンクで描く（写真の詳細の「撮影地マップで見る」「Google マップで開く」）
it("href を持つ項目はリンク（外のサイトは別のタブ）。押すとメニューは閉じる", () => {
    render(<MoreMenu label="その他" items={[
        { key: "map", label: "撮影地マップで見る", href: "/map#12/1/2" },
        { key: "g", label: "Google マップで開く", href: "https://maps.google.com/?q=1,2", external: true },
    ]} />);
    fireEvent.click(screen.getByRole("button", { name: "その他" }));
    const map = screen.getByRole("menuitem", { name: "撮影地マップで見る" });
    expect(map.tagName).toBe("A");
    expect(map.getAttribute("href")).toBe("/map#12/1/2");
    const g = screen.getByRole("menuitem", { name: "Google マップで開く" });
    expect(g.getAttribute("target")).toBe("_blank");
    expect(g.getAttribute("rel")).toContain("noopener");
    fireEvent.click(g);
    expect(screen.queryByRole("menu")).toBeNull();
});

// 2026-12-26（板 Photo_detail_sp_menu）: スマホは下から出るシート。PC は今までどおり小さい一覧
describe("スマホのシート", () => {
    const origMatch = window.matchMedia;
    const setWide = (wide: boolean) => Object.defineProperty(window, "matchMedia", {
        configurable: true, writable: true,
        value: (q: string) => ({ matches: wide && q.includes("min-width"), addEventListener: vi.fn(), removeEventListener: vi.fn() }),
    });
    afterEach(() => Object.defineProperty(window, "matchMedia", { configurable: true, writable: true, value: origMatch }));
    const onSelect = vi.fn();
    const items = [
        { key: "edit", label: "この写真を編集または削除する", note: "題、説明、撮影地を直せます", href: "/user/edit?id=p1" },
        { key: "x", label: "X で共有する", external: true, onSelect },
    ];

    it("行の2行目の字と「閉じる」が出る。選ぶと閉じて動き、「閉じる」と Escape でも閉じる", () => {
        setWide(false);
        render(<MoreMenu items={items} label="その他" />);
        const btn = screen.getByRole("button", { name: "その他" });
        fireEvent.click(btn);
        const sheet = screen.getByTestId("more-menu-sheet");
        expect(sheet.textContent).toContain("題、説明、撮影地を直せます");
        expect(screen.getAllByRole("menuitem")).toHaveLength(2);
        fireEvent.click(screen.getByRole("menuitem", { name: "X で共有する" }));
        expect(onSelect).toHaveBeenCalledTimes(1);
        expect(screen.queryByRole("menu")).toBeNull();
        fireEvent.click(btn);
        fireEvent.click(screen.getByRole("button", { name: "閉じる" }));
        expect(screen.queryByRole("menu")).toBeNull();
        fireEvent.click(btn);
        fireEvent.keyDown(document, { key: "Escape" });
        expect(screen.queryByRole("menu")).toBeNull();
    });

    it("PC の幅ではシートにしない", () => {
        setWide(true);
        render(<MoreMenu items={items} label="その他" />);
        fireEvent.click(screen.getByRole("button", { name: "その他" }));
        expect(screen.queryByTestId("more-menu-sheet")).toBeNull();
        expect(screen.getByRole("menu")).toBeTruthy();
    });
});
