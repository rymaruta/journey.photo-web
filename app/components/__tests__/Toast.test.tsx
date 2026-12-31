import React from "react";
import { describe, it, expect, vi } from "vitest";
import { render } from "@testing-library/react";

// トーストが1件出ている状態を作る
vi.mock("../../../lib/hooks/useToast", () => ({
    useToast: () => ({
        toasts: [{ id: "1", message: "保存しました", type: "success" }],
        removeToast: vi.fn(),
    }),
}));

import ToastContainer from "../Toast";

// 回帰ガード: トーストは右上に出すとヘッダーのハンバーガーを覆い、
// メニューが「反応しない」原因になる。画面下部・クリック透過を強制する。
describe("ToastContainer - ヘッダーと重ならない配置の回帰ガード", () => {
    // **綴りではなく「下にいること」を見る。** `bottom-4` という**クラス名**を
    // 見ていたので、safe-area を空けるために `style={{ bottom: calc(env(...)+16px) }}`
    // へ移したときに、置き場所は何も変わっていないのに落ちた。
    // 見たいのは「下にいる／上にいない」であってクラス名ではない。
    it("トーストは画面下部に表示され、上部（ヘッダー領域）を覆わない", () => {
        const { container } = render(<ToastContainer />);
        const root = container.firstElementChild as HTMLElement;
        const bottom = root.style.bottom || (/(^|\s)bottom-(\d+)(\s|$)/.test(root.className) ? "class" : "");
        expect(bottom, "下端からの位置が指定されていない").toBeTruthy();
        expect(root.className, "上に出している（ヘッダーを覆う）").not.toContain("top-4");
        expect(root.style.top, "上に出している（ヘッダーを覆う）").toBeFalsy();
    });

    // ホームインジケーターのある端末では下 34px が帯になる。
    // `globals.css` の body 側の padding は `position: fixed` には効かない
    it("ホームインジケーターの領域を空ける", () => {
        const { container } = render(<ToastContainer />);
        const root = container.firstElementChild as HTMLElement;
        expect(root.style.bottom, "safe-area を空けていない").toContain("safe-area-inset-bottom");
    });

    it("タブの上に貼り付く帯があれば、その高さのぶん上へ出す", () => {
        const { container } = render(<ToastContainer />);
        expect((container.firstElementChild as HTMLElement).style.bottom).toContain("var(--post-bar-h, 0px)");
    });

    it("コンテナ自体はクリックを透過する（空き領域がヘッダー操作を奪わない）", () => {
        const { container } = render(<ToastContainer />);
        const root = container.firstElementChild as HTMLElement;
        expect(root.className).toContain("pointer-events-none");
    });
});

// 2026-11-09: 案内の次の一手（未ログインの「ログイン」）。文言だけが数秒で消えて、行き先が無かった
describe("ToastContainer - action（リンク）", () => {
    it("action があればリンクを出し、押すと閉じる。当たりは 44pt", async () => {
        vi.resetModules();
        const removeToast = vi.fn();
        vi.doMock("../../../lib/hooks/useToast", () => ({
            useToast: () => ({
                toasts: [{ id: "1", message: "いいねするにはログインしてください", type: "info",
                    action: { label: "ログイン", href: "/login?next=%2F&via=like" } }],
                removeToast,
            }),
        }));
        const { default: Container } = await import("../Toast");
        const { fireEvent, screen } = await import("@testing-library/react");
        render(<Container />);
        const a = screen.getByRole("link", { name: "ログイン" });
        expect(a.getAttribute("href")).toBe("/login?next=%2F&via=like");
        expect(a.className).toContain("min-h-[44px]");
        fireEvent.click(a);
        expect(removeToast).toHaveBeenCalledWith("1");
        vi.doUnmock("../../../lib/hooks/useToast");
    });

    // 札 journey.photo-ios#630（2026-11-15）: 未ログインの案内は「新規登録」（主）と「ログイン」の2つ
    it("secondaryAction があれば2つ目のリンクを主の後ろに出し、押すと閉じる。当たりは 44pt", async () => {
        vi.resetModules();
        const removeToast = vi.fn();
        vi.doMock("../../../lib/hooks/useToast", () => ({
            useToast: () => ({
                toasts: [{ id: "2", message: "いいねするにはログインしてください", type: "info",
                    action: { label: "新規登録", href: "/signup?next=%2F&via=like" },
                    secondaryAction: { label: "ログイン", href: "/login?next=%2F&via=like" } }],
                removeToast,
            }),
        }));
        const { default: Container } = await import("../Toast");
        const { fireEvent, screen } = await import("@testing-library/react");
        render(<Container />);
        const signup = screen.getByRole("link", { name: "新規登録" });
        const login = screen.getByRole("link", { name: "ログイン" });
        expect(signup.getAttribute("href")).toBe("/signup?next=%2F&via=like");
        expect(login.getAttribute("href")).toBe("/login?next=%2F&via=like");
        expect(signup.compareDocumentPosition(login) & Node.DOCUMENT_POSITION_FOLLOWING, "新規登録が先に無い").toBeTruthy();
        expect(login.className).toContain("min-h-[44px]");
        // 誘いなので塗りにしない（塗りは頁の主の操作だけ）。閉じる道も 44
        expect(signup.className).not.toMatch(/(^|\s)bg-/);
        for (const b of screen.getAllByRole("button", { name: "案内を閉じる" })) expect(b.className).toContain("h-[44px]");
        fireEvent.click(login);
        expect(removeToast).toHaveBeenCalledWith("2");
        vi.doUnmock("../../../lib/hooks/useToast");
    });

    it("action が無いトーストにはリンクを出さない", () => {
        const { container } = render(<ToastContainer />);
        expect(container.querySelector("a")).toBeNull();
    });
});
