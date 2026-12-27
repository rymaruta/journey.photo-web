import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";

// Escape で閉じられるモーダルは GalleryModal / StoryViewer / HeaderNav /
// FilterBar だけだった。削除確認・退会確認は閉じる手段がマウス前提で、
// キーボードだけの人は閉じるボタンまで Tab で辿るしかない。しかも
// フォーカスは押した要素に残ったままなので、**オーバーレイの裏にある
// ボタンを先に通過する**（/user/edit ではその先が「保存する」）。

vi.mock("../../i18n/context", () => ({ useLocale: () => ({ locale: "ja" }) }));

const { default: DeleteConfirmModal } = await import("../DeleteConfirmModal");
const { default: DeleteAccountSheet } = await import("../DeleteAccountModal");
/** この試験が見るのは閉じ方と戻り先だけ。失敗の文は `DeleteAccountModal.test.tsx` が見る */
const DeleteAccountModal = (p: Omit<React.ComponentProps<typeof DeleteAccountSheet>, "onRelogin" | "failure" | "pro">) =>
    <DeleteAccountSheet {...p} onRelogin={vi.fn()} failure={null} pro={false} />;

const photo = { id: "p1", title: "夕焼け", src: "https://cdn/p1.jpg" } as never;
const esc = () => fireEvent.keyDown(document, { key: "Escape" });

beforeEach(() => { vi.clearAllMocks(); });

describe("写真の削除確認: Escape で閉じる", () => {
    it("Escape で onClose が呼ばれる", () => {
        const onClose = vi.fn();
        render(<DeleteConfirmModal photo={photo} isOpen onClose={onClose} onConfirm={vi.fn()} locale="ja" deleting={false} />);
        esc();
        expect(onClose).toHaveBeenCalledTimes(1);
    });

    // 削除中に閉じられると、進行中の操作の結果が分からなくなる
    // （オーバーレイのクリックも同じ理由で止めてある）
    it("削除中は Escape で閉じない", () => {
        const onClose = vi.fn();
        render(<DeleteConfirmModal photo={photo} isOpen onClose={onClose} onConfirm={vi.fn()} locale="ja" deleting />);
        esc();
        expect(onClose).not.toHaveBeenCalled();
    });

    it("閉じているときは Escape を横取りしない", () => {
        const onClose = vi.fn();
        render(<DeleteConfirmModal photo={photo} isOpen={false} onClose={onClose} onConfirm={vi.fn()} locale="ja" deleting={false} />);
        esc();
        expect(onClose).not.toHaveBeenCalled();
    });

    it("ダイアログに名前がある（読み上げで何のダイアログか分かる）", () => {
        render(<DeleteConfirmModal photo={photo} isOpen onClose={vi.fn()} onConfirm={vi.fn()} locale="ja" deleting={false} />);
        expect(screen.getByRole("dialog")).toHaveAttribute("aria-label", "この写真を削除しますか");
    });
});

describe("退会確認: Escape で閉じる", () => {
    it("Escape で onClose が呼ばれる", () => {
        const onClose = vi.fn();
        render(<DeleteAccountModal isOpen openerRef={{ current: null }} onClose={onClose} onConfirm={vi.fn()} locale="ja" deleting={false} />);
        esc();
        expect(onClose).toHaveBeenCalledTimes(1);
    });

    it("退会処理中は Escape で閉じない", () => {
        const onClose = vi.fn();
        render(<DeleteAccountModal isOpen openerRef={{ current: null }} onClose={onClose} onConfirm={vi.fn()} locale="ja" deleting />);
        esc();
        expect(onClose).not.toHaveBeenCalled();
    });

    it("ダイアログに名前がある", () => {
        render(<DeleteAccountModal isOpen openerRef={{ current: null }} onClose={vi.fn()} onConfirm={vi.fn()} locale="ja" deleting={false} />);
        expect(screen.getByRole("dialog")).toHaveAttribute("aria-label", "アカウントを削除しますか");
    });
});

// Escape は塞いだが、Tab で**外へ漏れる**のは別問題。
// オーバーレイの裏のボタンにフォーカスが行き、見えないまま Enter で
// 押せてしまう（管理画面の裏は一覧の編集・削除ボタン）。
describe("削除確認: Tab が外へ漏れない", () => {
    const tab = (shift = false) => fireEvent.keyDown(document, { key: "Tab", shiftKey: shift });

    it("最後の要素から Tab すると中の先頭へ戻る", () => {
        render(
            <div>
                <button>裏のボタン</button>
                <DeleteConfirmModal photo={photo} isOpen onClose={vi.fn()} onConfirm={vi.fn()} locale="ja" deleting={false} />
            </div>,
        );
        const dialog = screen.getByRole("dialog");
        const inside = Array.from(dialog.querySelectorAll("button"));
        expect(inside.length).toBeGreaterThan(1);

        inside[inside.length - 1].focus();
        tab();
        expect(document.activeElement).toBe(inside[0]);
        expect(dialog.contains(document.activeElement)).toBe(true);
    });

    it("裏のボタンにフォーカスを当てて Tab すると、中へ引き戻す", () => {
        render(
            <div>
                <button>裏のボタン</button>
                <DeleteConfirmModal photo={photo} isOpen onClose={vi.fn()} onConfirm={vi.fn()} locale="ja" deleting={false} />
            </div>,
        );
        screen.getByText("裏のボタン").focus();
        tab();
        expect(screen.getByRole("dialog").contains(document.activeElement)).toBe(true);
    });

    it("開いたら中へフォーカスが入る（body に落ちたままにしない）", () => {
        render(<DeleteConfirmModal photo={photo} isOpen onClose={vi.fn()} onConfirm={vi.fn()} locale="ja" deleting={false} />);
        expect(screen.getByRole("dialog").contains(document.activeElement)).toBe(true);
    });
});

// 開いた瞬間にフォーカスが乗る先。DOM 順の先頭は赤い確定ボタンなので、
// 指名しないと**開いた直後の Enter が削除になる**。
// 変更前はフォーカスが起動元に残っていたので、確認シートの上で Enter を
// 打っても何も起きなかった。
describe("削除確認: 最初のフォーカスは確定ボタンではない", () => {
    it("「やめる」に入る", () => {
        render(<DeleteConfirmModal photo={photo} isOpen onClose={vi.fn()} onConfirm={vi.fn()} locale="ja" deleting={false} />);
        expect(document.activeElement).toBe(screen.getByRole("button", { name: "やめる" }));
    });

    it("確定ボタン（削除する）には入らない", () => {
        render(<DeleteConfirmModal photo={photo} isOpen onClose={vi.fn()} onConfirm={vi.fn()} locale="ja" deleting={false} />);
        expect(document.activeElement).not.toBe(screen.getByRole("button", { name: "削除する" }));
    });
});

// 開いたら題に当てる（欄に当てるとスマホではキーボードが説明を隠す・板 Settings 15）。
// 閉じたら、窓と一緒に消える題ではなく、開いた行へ戻す。
describe("退会確認: 閉じたら起動元へ戻る（窓の中の題に奪われない）", () => {
    function Harness({ open }: { open: boolean }) {
        const opener = React.useRef<HTMLButtonElement | null>(null);
        return (
            <div>
                <button ref={opener}>退会する</button>
                {open && (
                    <DeleteAccountModal isOpen openerRef={opener} onClose={vi.fn()} onConfirm={vi.fn()} locale="ja" deleting={false} />
                )}
            </div>
        );
    }

    it("開いたら題、閉じたら退会ボタン", () => {
        const { rerender } = render(<Harness open={false} />);
        const opener = screen.getByText("退会する");
        opener.focus();

        rerender(<Harness open />);
        expect(document.activeElement).toBe(screen.getByRole("heading", { name: "アカウントを削除しますか" }));

        rerender(<Harness open={false} />);
        expect(document.activeElement).toBe(opener);
    });
});

// **確認シートに背景ロックが無かった。** `fixed inset-0` の上で指を動かすと
// 裏の一覧・編集フォームがスクロールし、閉じたときに別の場所にいる。
// 数を数える共通実装（`lib/utils/scrollLock.ts`）に寄せた3つと同じ扱いにする。
describe("確認シートの背景ロック", () => {
    it("削除確認: 開いている間は背景を止め、閉じたら戻す", () => {
        const { rerender } = render(
            <DeleteConfirmModal photo={photo} isOpen onClose={vi.fn()} onConfirm={vi.fn()} locale="ja" deleting={false} />,
        );
        expect(document.body.style.position, "背景が止まっていない").toBe("fixed");

        rerender(
            <DeleteConfirmModal photo={photo} isOpen={false} onClose={vi.fn()} onConfirm={vi.fn()} locale="ja" deleting={false} />,
        );
        expect(document.body.style.position).toBe("");
    });

    it("退会確認: 同じ", () => {
        // 戻り先は必須。ここでは
        // フォーカスの行方は見ないので、空の ref で足りる
        const opener = { current: null };
        const { rerender } = render(
            <DeleteAccountModal isOpen openerRef={opener} onClose={vi.fn()} onConfirm={vi.fn()} locale="ja" deleting={false} />,
        );
        expect(document.body.style.position).toBe("fixed");

        rerender(
            <DeleteAccountModal isOpen={false} openerRef={opener} onClose={vi.fn()} onConfirm={vi.fn()} locale="ja" deleting={false} />,
        );
        expect(document.body.style.position).toBe("");
    });
});
