import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, within } from "@testing-library/react";

// --- 重い依存をモックしてプロフィール本体だけを描画する ---
vi.mock("next/dynamic", () => ({ default: () => () => <div data-testid="dynamic-stub" /> }));
vi.mock("../../i18n/context", () => ({ useLocale: () => ({ locale: "en" }) }));
vi.mock("../../../lib/hooks/useToast", () => ({ useToast: () => ({ showToast: vi.fn() }) }));
// **`lookupSession` も模す。** `userFetch` はこちらでトークンを引く
// （`getCurrentSession` だけ差し替えても入口を支配できない）。
// 同じ答えを包んだ形にして、このファイルが守っている性質は変えない
vi.mock("../../../lib/auth/cognito", () => {
    const getCurrentSession = vi.fn().mockResolvedValue(null);
    return { getCurrentSession, lookupSession: async () => ({ session: await getCurrentSession(), unreachable: false }) };
});
// 実物から足りない export を引き継ぐ（loadError 側と同じ理由）。
// userPublicFetch すらモックしていなかったが、この画面の経路では
// 一度も読まれないので通っていただけ。
vi.mock("../../../lib/utils/api", async (importActual) => {
    const actual = await importActual<typeof import("../../../lib/utils/api")>();
    return {
        ...actual,
        // いいねの付いた写真が1枚あると、札が「投稿、人気」の2つになる
        publicFetch: vi.fn().mockImplementation(async () => ({ ok: true, json: async () => Array.from({ length: 13 }, (_, i) => ({ id: `p${i}`, userId: "nobody", src: `https://cdn/p${i}.jpg`, title: `p${i}`, category: "travel", tags: [], date: "2026-01-01", createdAt: "2026-01-01", published: true, likes: 3 })) })),
        userFetch: vi.fn().mockResolvedValue({ ok: false }),
        userPublicFetch: vi.fn().mockResolvedValue({ ok: false }),
    };
});

import UserProfileClient from "../UserProfileClient";

async function open() {
    const r = render(<UserProfileClient userId="nobody" />);
    await screen.findByRole("tab", { name: "Popular" });
    return r;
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

describe("UserProfileClient - タブの横スワイプ（タッチ操作の保証）", () => {
    it("最初は投稿の札", async () => {
        await open();
        expect(screen.getAllByRole("tab").map((t) => t.textContent)).toEqual(["Posts", "Popular"]);
        expect(activeTab()).toBe("Posts");
    });

    it("選んでいる札だけが真鍮の太字。下の真鍮の線が、選んだ札の下へ動く（その人のテーマ色ではない）", async () => {
        await open();
        const list = screen.getByRole("tablist");
        const line = list.querySelector<HTMLElement>("[aria-hidden=true].absolute")!;
        expect(line.style.width).toBe("50%");
        expect(line.style.transform).toBe("translateX(0%)");
        expect(line.firstElementChild!.className).toContain("bg-accent");
        fireEvent.click(within(list).getByRole("tab", { name: "Popular" }));
        expect(line.style.transform).toBe("translateX(100%)");
        const on = screen.getByRole("tab", { selected: true });
        expect(on.className.split(/\s+/)).toEqual(expect.arrayContaining(["text-accent", "font-semibold"]));
        expect(screen.getByRole("tab", { selected: false }).className.split(/\s+/)).not.toContain("text-accent");
    });

    it("カバーが無いとき、アバターに回る輪や縁を付けない", async () => {
        const { container } = await open();
        const frame = container.querySelector("[data-avatar-frame]") as HTMLElement;
        expect(frame).not.toBeNull();
        expect(container.querySelector(".avatar-orbit")).toBeNull();
        const gradients = Array.from(container.querySelectorAll<HTMLElement>("[style]"))
            .filter((el) => /conic-gradient/.test(el.getAttribute("style") ?? ""));
        expect(gradients).toEqual([]);
    });

    it("左へ払うと投稿 → 人気、右端では止まる。右へ払うと戻り、左端でも止まる", async () => {
        await open();
        swipe("left");
        expect(activeTab()).toBe("Popular");
        swipe("left");
        expect(activeTab()).toBe("Popular");
        swipe("right");
        expect(activeTab()).toBe("Posts");
        swipe("right");
        expect(activeTab()).toBe("Posts");
    });

    it("縦方向の動きでは札が変わらない（縦スクロールを奪わない）", async () => {
        await open();
        const area = screen.getByTestId("tab-swipe-area");
        fireEvent.pointerDown(area, { clientX: 100, clientY: 60 });
        fireEvent.pointerUp(area, { clientX: 108, clientY: 320 }); // 主に縦移動
        expect(activeTab()).toBe("Posts");
    });
});
