import React from "react";
import fs from "node:fs";
import path from "node:path";
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, fireEvent, act } from "@testing-library/react";
import { PhotoIcon } from "@heroicons/react/24/outline";
import { EmptyState, ErrorState, LoadingState, LOADING_REVEAL_MS } from "../StateViews";
import OfflineBand from "../OfflineBand";

// 空・失敗・読み込み中の共通の形（iOS の `ErrorBanner` / `EmptyState` / `JPLoadingState`）
afterEach(() => { vi.useRealTimers(); });

describe("ErrorState", () => {
    it("灰の三角 40（赤にしない）、明朝 20 の見出し、13 の説明、44 の「もう一度読み込む」", () => {
        const onRetry = vi.fn();
        const { container } = render(<ErrorState title="写真を読み込めませんでした" safe="写真が消えたわけではありません。" onRetry={onRetry} />);
        const icon = container.querySelector("svg")!;
        expect(icon.getAttribute("aria-hidden")).toBe("true");
        expect(icon.getAttribute("class")).toContain("text-text-3");
        expect(icon.getAttribute("class")).not.toContain("danger");
        expect(icon.style.width).toBe("40px");
        const title = screen.getByRole("heading", { name: "写真を読み込めませんでした" });
        expect(title.className).toContain("font-serif");
        expect(title.style.fontSize).toBe("20px");
        // 説明は「通信かもしれない」＋「何が無事か」。2つの文は行を分ける
        const message = container.querySelector("p.whitespace-pre-line:not([role])") as HTMLElement;
        expect(message.textContent).toBe("一時的な通信の問題かもしれません。\n写真が消えたわけではありません。");
        expect(message.style.fontSize).toBe("13px");
        const retry = screen.getByRole("button", { name: "もう一度読み込む" });
        expect(retry.className).toContain("min-h-[44px]");
        expect(retry.className).toContain("ring-line-strong");
        fireEvent.click(retry);
        expect(onRetry).toHaveBeenCalledTimes(1);
    });

    it("取り直せない画面にはボタンを出さない。読み直し中は同じ言葉のまま押せない（フォーカスは残す）", () => {
        const onRetry = vi.fn();
        const { rerender } = render(<ErrorState title="x" />);
        expect(screen.queryByRole("button")).toBeNull();
        rerender(<ErrorState title="x" onRetry={onRetry} busy />);
        const btn = screen.getByRole("button", { name: "もう一度読み込む" }) as HTMLButtonElement;
        expect(btn.getAttribute("aria-disabled")).toBe("true");
        expect(btn.disabled).toBe(false);
        expect(btn.querySelector("svg")).not.toBeNull();
        fireEvent.click(btn);
        expect(onRetry).not.toHaveBeenCalled();
    });

    it("読み直しが Promise を返すなら、終わるまで二度押しを受けない", async () => {
        let finish!: () => void;
        const onRetry = vi.fn(() => new Promise<void>((r) => { finish = r; }));
        render(<ErrorState title="x" onRetry={onRetry} />);
        const btn = screen.getByRole("button");
        fireEvent.click(btn);
        fireEvent.click(btn);
        expect(onRetry).toHaveBeenCalledTimes(1);
        await act(async () => { finish(); });
        expect(btn.getAttribute("aria-disabled")).toBeNull();
        fireEvent.click(btn);
        expect(onRetry).toHaveBeenCalledTimes(2);
    });

    it("端末が圏外なら見出しを「電波が届いていません」に替え、何が読めなかったかは説明に残す", () => {
        const spy = vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
        const { container } = render(<ErrorState title={"保存した写真を\n読み込めませんでした"} safe="写真が消えたわけではありません。" onRetry={() => {}} />);
        expect(screen.getByRole("heading", { name: "電波が届いていません" })).toBeTruthy();
        expect(container.textContent).toContain("保存した写真を読み込めませんでした。\n写真が消えたわけではありません。");
        spy.mockRestore();
    });

    it("区画の中は1行と小さいボタン（印も見出しも出さない・当たりは 44）", () => {
        const { container } = render(<ErrorState compact title="コメントを読み込めませんでした" safe="写真はそのまま見られます。" onRetry={() => {}} />);
        expect(screen.getByText("コメントを読み込めませんでした。写真はそのまま見られます。")).toBeTruthy();
        expect(screen.queryByRole("heading")).toBeNull();
        expect(container.querySelector("svg")).toBeNull();
        expect(screen.getByRole("button", { name: "もう一度読み込む" }).className).toContain("before:-inset-y-[4px]");
    });
});

describe("EmptyState", () => {
    it("印は真鍮 40、見出し、説明、一手は真鍮の塗りに墨の字の主ボタン 50", () => {
        const onClick = vi.fn();
        const { container } = render(<EmptyState icon={PhotoIcon} title="まだ写真がありません" message="投稿すると、ここに並びます。" action={{ label: "投稿する", onClick }} />);
        const icon = container.querySelector("svg")!;
        expect(icon.getAttribute("class")).toContain("text-accent");
        expect(icon.style.width).toBe("40px");
        const btn = screen.getByRole("button", { name: "投稿する" });
        expect(btn.className).toContain("bg-accent-fill");
        expect(btn.className).toContain("text-ink");
        expect(btn.className).not.toContain("text-white");
        expect(btn.className).toContain("min-h-[50px]");
        fireEvent.click(btn);
        expect(onClick).toHaveBeenCalled();
    });

    it("行き先がある一手はリンク（先読みしない）", () => {
        render(<EmptyState title="まだありません" action={{ label: "写真を投稿する", href: "/user/upload" }} />);
        expect(screen.getByRole("link", { name: "写真を投稿する" }).getAttribute("href")).toBe("/user/upload");
    });

    it("区画の中は1行だけ（すぐ下に入力欄があるので、大きく取らない）", () => {
        const { container } = render(<EmptyState compact message="まだコメントがありません。最初のひとことを。" />);
        expect(container.querySelectorAll("p").length).toBe(1);
        expect(container.querySelector("svg")).toBeNull();
    });
});

describe("LoadingState", () => {
    it("0.3 秒までは骨組みを出さない（ちらつかせない）。読み上げは「読み込み中」1つ", () => {
        vi.useFakeTimers();
        render(<LoadingState />);
        expect(screen.getByRole("status").textContent).toBe("読み込み中");
        expect(screen.queryByTestId("state-loading-bones")).toBeNull();
        act(() => { vi.advanceTimersByTime(LOADING_REVEAL_MS - 1); });
        expect(screen.queryByTestId("state-loading-bones")).toBeNull();
        act(() => { vi.advanceTimersByTime(1); });
        const bones = screen.getByTestId("state-loading-bones");
        expect(bones.getAttribute("aria-hidden")).toBe("true");
        // 格子は 3 列・6 枚
        expect(bones.querySelectorAll(".aspect-square").length).toBe(6);
    });

    it("中身と同じ形: 人の行は丸、場所の行は角丸の四角、写真の頁は大きい写真と人の丸", () => {
        const bones = (kind: "people" | "places" | "photo") => render(<LoadingState kind={kind} delayMs={0} testId={kind} />).container.innerHTML;
        expect(bones("people").match(/w-\[44px\] h-\[44px\] rounded-full/g)?.length).toBe(3);
        expect(bones("places").match(/w-\[56px\] h-\[56px\] rounded-lg/g)?.length).toBe(3);
        const photo = bones("photo");
        // 写真のすぐ下に操作の1行。無くなった大きいボタンを骨組みに残さない
        expect(photo).toMatch(/aspect-\[4\/3\][\s\S]*photo-bones-actions[\s\S]*w-\[40px\] h-\[40px\] rounded-full/);
        expect(photo).not.toContain("h-[50px]");
    });

    it("光を流さない（animate-* を付けない）", () => {
        for (const kind of ["grid", "photos", "people", "places", "rows", "photo"] as const) {
            expect(render(<LoadingState kind={kind} delayMs={0} />).container.innerHTML, kind).not.toMatch(/animate-/);
        }
    });
});

describe("OfflineBand（前に見た中身の上に出す帯）", () => {
    it("つながっているのに読めなかったら「（何）を読み込めませんでした」、圏外なら「電波が届いていません」", () => {
        const onRetry = vi.fn();
        render(<OfflineBand what="写真を" locale="ja" onRetry={onRetry} />);
        const band = screen.getByRole("status");
        expect(band.textContent).toContain("写真を読み込めませんでした前に見た分を出しています");
        fireEvent.click(screen.getByRole("button", { name: "もう一度読み込む" }));
        expect(onRetry).toHaveBeenCalledTimes(1);
        const spy = vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
        act(() => { window.dispatchEvent(new Event("offline")); });
        expect(band.textContent).toContain("電波が届いていません");
        expect(band.textContent).not.toContain("写真を");
        spy.mockRestore();
        act(() => { window.dispatchEvent(new Event("online")); });
        expect(band.textContent).toContain("写真を読み込めませんでした");
    });
});

describe("置き換えた画面が共通の形を通る", () => {
    const ROOT = path.resolve(__dirname, "../../..");
    const read = (p: string) => fs.readFileSync(path.join(ROOT, p), "utf8");
    it.each([
        ["app/GalleryPageClient.tsx", ["EmptyState"]],
        ["app/components/GalleryGrid.tsx", ["EmptyState"]],
        ["app/users/UserProfileClient.tsx", ["EmptyState", "LoadingState"]],
        ["app/components/CommentSection.tsx", ["EmptyState", "ErrorState", "LoadingState"]],
        ["app/components/NotificationsBell.tsx", ["EmptyState", "ErrorState", "LoadingState"]],
        ["app/user/drafts/page.tsx", ["EmptyState", "ErrorState", "LoadingState"]],
        ["app/user/archive/page.tsx", ["EmptyState", "ErrorState", "LoadingState"]],
        ["app/user/highlights/page.tsx", ["EmptyState", "ErrorState", "LoadingState"]],
        ["app/user/light/page.tsx", ["EmptyState", "ErrorState", "LoadingState"]],
        ["app/trips/TripsClient.tsx", ["EmptyState", "ErrorState", "LoadingState"]],
    ])("%s", (file, parts) => {
        const src = read(file);
        for (const p of parts) expect(src, p).toMatch(new RegExp(`<${p}\\b`));
        expect(src).toMatch(/from "(\.{1,2}\/)+(components\/)?StateViews"/);
    });

    it("コメントの一覧の読み込み中に回る輪を出さない（送るボタンの中の輪1つだけ残る）", () => {
        expect(read("app/components/CommentSection.tsx").match(/animate-spin/g)?.length).toBe(1);
    });
});
