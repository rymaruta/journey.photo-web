import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";

// --- 重い依存をモックしてプロフィール本体だけを描画する ---
vi.mock("next/dynamic", () => ({ default: () => () => <div data-testid="dynamic-stub" /> }));
vi.mock("../../i18n/context", () => ({ useLocale: () => ({ locale: "en" }) }));
vi.mock("../../../lib/hooks/useToast", () => ({ useToast: () => ({ showToast: vi.fn() }) }));
// **`lookupSession` も模す。** `userFetch` はこちらでトークンを引く
// （`getCurrentSession` だけ差し替えても入口を支配できない）。
// 同じ答えを包んだ形にして、このファイルが守っている性質は変えない
vi.mock("../../../lib/auth/cognito", () => {
    // 札が並ぶのは本人のページだけ
    const getCurrentSession = vi.fn().mockResolvedValue({ getIdToken: () => ({ payload: { sub: "nobody" } }) });
    return { getCurrentSession, lookupSession: async () => ({ session: await getCurrentSession(), unreachable: false }) };
});
// 実物から足りない export を引き継ぐ（loadError 側と同じ理由）。
// userPublicFetch すらモックしていなかったが、この画面の経路では
// 一度も読まれないので通っていただけ。
vi.mock("../../../lib/utils/api", async (importActual) => {
    const actual = await importActual<typeof import("../../../lib/utils/api")>();
    return {
        ...actual,
        publicFetch: vi.fn().mockResolvedValue({ ok: false }),
        userFetch: vi.fn().mockResolvedValue({ ok: false }),
        userPublicFetch: vi.fn().mockResolvedValue({ ok: false }),
    };
});

import UserProfileClient from "../UserProfileClient";

function tabButton(name: "Posts" | "Bookshelf") {
    return screen.getByRole("tab", { name: new RegExp(name) });
}
function activeTab(): string {
    // **`role="tab"` ＋ `aria-selected`**（2026-09-22 に `aria-pressed` から
    // 直した。押し直しても外れない2つに「押されています」は嘘になるため）
    const btn = screen.getAllByRole("tab").find((b) => b.getAttribute("aria-selected") === "true");
    return btn?.textContent?.trim() ?? "";
}
// スワイプ領域で左右スワイプを発火する
function swipe(dir: "left" | "right") {
    const area = screen.getByTestId("tab-swipe-area");
    const from = dir === "left" ? 240 : 60;
    const to = dir === "left" ? 60 : 240;
    fireEvent.pointerDown(area, { clientX: from, clientY: 100 });
    fireEvent.pointerUp(area, { clientX: to, clientY: 108 });
}

beforeEach(() => {
    // グローバル fetch（プロフィール取得）をスタブ
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: false, json: async () => ({}) }));
});

async function show() {
    render(<UserProfileClient userId="nobody" />);
    await screen.findByRole("tab", { name: "Bookshelf" });
}

describe("UserProfileClient - タブの横スワイプ（タッチ操作の保証）", () => {
    it("初期は投稿タブがアクティブ", async () => {
        await show();
        expect(activeTab()).toContain("Posts");
    });

    it("選んでいるタブだけが真鍮＋太字＋2px の下線（iOS v2・その人のテーマ色ではない）", async () => {
        await show();
        const tabs = screen.getAllByRole("tab");
        const on = tabs.filter((t) => t.getAttribute("aria-selected") === "true");
        expect(on).toHaveLength(1);
        expect(on[0].className.split(/\s+/)).toEqual(expect.arrayContaining(["text-accent", "font-semibold", "shadow-[inset_0_-2px_0_var(--color-accent)]"]));
        for (const off of tabs.filter((t) => t !== on[0])) expect(off.className.split(/\s+/)).not.toContain("text-accent");
    });

    it("アバターは黒 4px の縁だけ（回るオーロラの輪をやめた・iOS v2）", () => {
        const { container } = render(<UserProfileClient userId="nobody" />);
        const frame = container.querySelector("[data-avatar-frame]") as HTMLElement;
        expect(frame).not.toBeNull();
        expect(frame.className.split(/\s+/)).toEqual(expect.arrayContaining(["rounded-full", "border-4", "border-bg"]));
        expect(container.querySelector(".avatar-orbit")).toBeNull();
        const gradients = Array.from(container.querySelectorAll<HTMLElement>("[style]"))
            .filter((el) => /conic-gradient/.test(el.getAttribute("style") ?? ""));
        expect(gradients).toEqual([]);
    });

    it("廃止したタブ（足あと）は存在しない", async () => {
        await show();
        expect(screen.queryByRole("tab", { name: /Footprints|足あと/ })).toBeNull();
    });

    it("左スワイプで隣の札に移り、右端では止まる", async () => {
        await show();
        swipe("left");
        expect(activeTab()).toContain("Bookshelf");
        for (let i = 0; i < 4; i++) swipe("left");
        expect(activeTab()).toContain("Bookshelf");
    });

    it("左端で右スワイプしても投稿のまま", async () => {
        await show();
        swipe("right");
        expect(activeTab()).toContain("Posts");
    });

    it("旅の棚から右スワイプで投稿に戻る", async () => {
        await show();
        fireEvent.click(tabButton("Bookshelf"));
        swipe("right");
        expect(activeTab()).toContain("Posts");
    });

    it("縦方向の動きではタブが変わらない（縦スクロールを奪わない）", async () => {
        await show();
        const area = screen.getByTestId("tab-swipe-area");
        fireEvent.pointerDown(area, { clientX: 100, clientY: 60 });
        fireEvent.pointerUp(area, { clientX: 108, clientY: 320 }); // 主に縦移動
        expect(activeTab()).toContain("Posts");
    });
});
