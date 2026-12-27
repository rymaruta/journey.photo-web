import { readFileSync } from "node:fs";
import React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { render, screen, fireEvent, within } from "@testing-library/react";
import ConfirmSheet from "../ConfirmSheet";
import DeleteConfirmModal from "../DeleteConfirmModal";

// 進む前に一度だけ聞くシート（2026-12-26 に削除・保存せずに離れる・アルバムの削除を1つに寄せた）
afterEach(() => { vi.restoreAllMocks(); });

const names = () => within(screen.getByRole("dialog")).getAllByRole("button").map((b) => b.textContent);

describe("ConfirmSheet", () => {
    it("body の直下に出す（置いた所の transform や重なりの順に左右されない）。中のクリックは置いた所へ伝えない", () => {
        const outer = vi.fn();
        const { container } = render(
            <div onClick={outer}><ConfirmSheet open title="題" confirmLabel="削除する" cancelLabel="やめる" onConfirm={vi.fn()} onCancel={vi.fn()} /></div>);
        expect(container.querySelector('[role="dialog"]')).toBeNull();
        fireEvent.click(screen.getByRole("dialog"));
        expect(outer).not.toHaveBeenCalled();
    });

    it("離れる確認は、安全な「編集を続ける」が先（主）で、そこにフォーカスが入る", () => {
        render(<ConfirmSheet open tone="leave" title="保存していない変更があります" confirmLabel="保存せずに戻る" cancelLabel="編集を続ける" onConfirm={vi.fn()} onCancel={vi.fn()} />);
        expect(names()).toEqual(["編集を続ける", "保存せずに戻る"]);
        expect(document.activeElement?.textContent).toBe("編集を続ける");
        expect(screen.getByRole("button", { name: "編集を続ける" }).className).toContain("bg-accent-fill");
        expect(screen.getByRole("button", { name: "保存せずに戻る" }).className).toContain("text-danger");
    });

    it("消している間は、どれを押しても、暗い所や Escape でも何も起きない。言葉は替えない", () => {
        const onConfirm = vi.fn(); const onCancel = vi.fn();
        render(<ConfirmSheet open busy title="題" confirmLabel="削除する" cancelLabel="やめる" onConfirm={onConfirm} onCancel={onCancel} />);
        expect(names()).toEqual(["削除する", "やめる"]);
        for (const b of screen.getAllByRole("button")) { expect(b.getAttribute("aria-disabled")).toBe("true"); fireEvent.click(b); }
        fireEvent.click(screen.getByRole("dialog").parentElement!.querySelector('[aria-hidden="true"]')!);
        fireEvent.keyDown(document, { key: "Escape" });
        expect(onConfirm).not.toHaveBeenCalled();
        expect(onCancel).not.toHaveBeenCalled();
    });
});

describe("DeleteConfirmModal", () => {
    const view = (title: string, withStory?: () => void) => render(
        <DeleteConfirmModal photo={{ title } as never} isOpen onClose={vi.fn()} onConfirm={vi.fn()} onConfirmWithStory={withStory} locale="ja" deleting={false} />);

    it("題の無い写真で「「」を削除します」と言わない", () => {
        view("");
        expect(screen.getByRole("dialog").textContent).not.toContain("「」");
        expect(screen.getByRole("dialog").textContent).toContain("画像とコメントも消え、元に戻せません。");
    });

    it("ストーリーから作った写真は、多く消える側を塗りにしない", () => {
        const withStory = vi.fn();
        view("夕焼け", withStory);
        expect(names()).toEqual(["写真だけ削除する", "ストーリーも一緒に削除する", "やめる"]);
        expect(screen.getByRole("button", { name: "写真だけ削除する" }).className).toContain("bg-danger-fill");
        const also = screen.getByRole("button", { name: "ストーリーも一緒に削除する" });
        expect(also.className).not.toContain("bg-danger-fill");
        fireEvent.click(also);
        expect(withStory).toHaveBeenCalledTimes(1);
    });
});

// 消せなかった知らせ（「もう一度『削除する』を押してください」）が、その「削除する」の上に重なって押せなかった
describe("開いている間、お知らせはシートの上に出る", () => {
    it("シートの高さを出し、閉じたら消す。お知らせはその高さだけ上がる", () => {
        const h = vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(255);
        const { unmount } = render(<ConfirmSheet open title="削除しますか" confirmLabel="削除する" cancelLabel="やめる" onConfirm={() => {}} onCancel={() => {}} />);
        const root = document.documentElement;
        expect(root.style.getPropertyValue("--sheet-h")).toBe("255px");
        unmount();
        expect(root.style.getPropertyValue("--sheet-h")).toBe("");
        h.mockRestore();
        const toast = readFileSync("app/components/Toast.tsx", "utf8");
        expect(toast).toMatch(/marginBottom:.*var\(--sheet-h, 0px\)/);
        expect(toast, "PC は中央の札なので上げない").toContain("lg:[--sheet-h:0px]");
    });
});
