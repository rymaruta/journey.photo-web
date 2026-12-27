import React from "react";
import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import DeleteAccountModal from "../DeleteAccountModal";

// アカウントの削除の確認（板 Settings 11〜15・2026-12-26）。取り消せないので、押す前に消える物と残る物を見せ、
// 失敗したらアカウントが残っているかを必ず言う

type P = React.ComponentProps<typeof DeleteAccountModal>;
const setup = (p: Partial<P> = {}) => {
    const props: P = { isOpen: true, openerRef: { current: null }, onClose: vi.fn(), onConfirm: vi.fn(), onRelogin: vi.fn(), locale: "ja", deleting: false, failure: null, pro: false, ...p };
    const view = render(<DeleteAccountModal {...props} />);
    return { props, again: (q: Partial<P>) => view.rerender(<DeleteAccountModal {...props} {...q} />) };
};
const del = () => screen.getByRole("button", { name: "アカウントを削除する" });

describe("アカウントの削除の確認", () => {
    it("消えるものと残るものを並べ、くわしい一覧は別のタブで開く", () => {
        setup();
        expect(screen.getByText("削除すると、元に戻せません。")).toBeInTheDocument();
        expect(screen.getByText("行きたい場所、自分だけの旅行プラン")).toBeInTheDocument();
        expect(screen.getByText("仲間がいる旅行プラン。仲間に引き継がれます")).toBeInTheDocument();
        const more = screen.getByRole("link", { name: /プライバシーポリシーで見る/ });
        expect(more).toHaveAttribute("href", "/privacy#section-11");
        expect(more).toHaveAttribute("target", "_blank");
    });

    it("定期購入が止まらないことは、Pro の人にだけ言う", () => {
        const { again } = setup();
        expect(screen.queryByText(/支払いは止まりません/)).toBeNull();
        again({ pro: true });
        expect(screen.getByText(/支払いは止まりません/)).toBeInTheDocument();
    });

    it("「削除」と打つまで押せない（前の「退会」では進まない）", async () => {
        const { props } = setup();
        await userEvent.click(del());
        await userEvent.type(screen.getByRole("textbox"), "退会");
        await userEvent.click(del());
        expect(props.onConfirm).not.toHaveBeenCalled();
        await userEvent.clear(screen.getByRole("textbox"));
        await userEvent.type(screen.getByRole("textbox"), "削除");
        await userEvent.click(del());
        expect(props.onConfirm).toHaveBeenCalledTimes(1);
    });

    it("消している間は、もう一度押せず、やめるも効かない。言葉は替えない", async () => {
        const { props, again } = setup();
        await userEvent.type(screen.getByRole("textbox"), "削除");
        again({ deleting: true });
        await userEvent.click(del());
        await userEvent.click(screen.getByRole("button", { name: "やめる" }));
        expect(props.onConfirm).not.toHaveBeenCalled();
        expect(props.onClose).not.toHaveBeenCalled();
    });

    it.each([
        ["stopped", /写真の一部は消えていることがあります/],
        ["offline", /電波が届いていません。アカウントはまだ残っています/],
        ["unreachable", /通信できませんでした。アカウントはまだ残っています/],
    ] as const)("失敗（%s）は窓を閉じず、打った字を残して理由を出す", async (failure, text) => {
        const { again } = setup();
        await userEvent.type(screen.getByRole("textbox"), "削除");
        again({ failure });
        expect(screen.getByRole("alert").textContent).toMatch(text);
        expect(screen.getByRole("textbox")).toHaveValue("削除");
        expect(del()).not.toHaveAttribute("aria-disabled");
    });

    it.each([
        ["accountOnly", "アカウントの削除だけが残っています"],
        ["session", "ログインが切れました"],
    ] as const)("もう一度押しても失敗するとき（%s）は、欄を外してログインし直す道にする", async (failure, title) => {
        const { props } = setup({ failure });
        expect(screen.getByRole("heading", { name: title })).toBeInTheDocument();
        expect(screen.queryByRole("textbox")).toBeNull();
        expect(screen.queryByRole("button", { name: "アカウントを削除する" })).toBeNull();
        await userEvent.click(screen.getByRole("button", { name: "ログインし直す" }));
        expect(props.onRelogin).toHaveBeenCalledTimes(1);
    });

    it("押した後にログインし直す形へ替わったら、題にフォーカスを移す（押したボタンが消えて頁の頭に落ちるため）", async () => {
        const { again } = setup();
        await userEvent.type(screen.getByRole("textbox"), "削除");
        await userEvent.click(del());
        again({ deleting: true });
        again({ failure: "accountOnly" });
        expect(screen.getByRole("heading", { name: "アカウントの削除だけが残っています" })).toHaveFocus();
    });
});
