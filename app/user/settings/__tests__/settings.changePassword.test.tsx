import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

/**
 * **ログイン中にパスワードを変えられること。**
 *
 * これが無かった間、変える手段は「ログアウト → `/login` → パスワードを
 * お忘れですか → メールのコード」**だけ**だった——漏洩を疑ったその場で
 * 替えられず、しかも「忘れた」を装う必要があった。
 *
 * **いちばん大事なのは、プロフィールの保存に混ざらないこと。** `handleSave` は
 * プロフィールの項目を PUT するもので、そこにパスワードが乗ると
 * 「自己紹介を直したらパスワードも送られる」形になる。
 */

const mockShowToast = vi.fn();
const mockUserFetch = vi.fn();
const mockChangePassword = vi.hoisted(() => vi.fn());

// ブロック一覧は別のテスト（`BlockedUsers.test.tsx`）が見る
vi.mock("../BlockedUsers", () => ({ default: () => null }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }) }));
vi.mock("../../../auth/context", () => ({ useAuth: () => ({ isAuthenticated: true, loading: false, logout: vi.fn() }) }));
vi.mock("../../../i18n/context", () => ({ useLocale: () => ({ locale: "ja" }) }));
vi.mock("../../../../lib/hooks/useToast", () => ({ useToast: () => ({ showToast: mockShowToast }) }));
vi.mock("../../../../lib/utils/api", async (importActual) => ({
    ...(await importActual<typeof import("../../../../lib/utils/api")>()),
    userFetch: (...a: unknown[]) => mockUserFetch(...a),
}));
vi.mock("../../../components/DeleteAccountModal", () => ({ default: () => null }));
vi.mock("../../../../lib/auth/cognito", async (importActual) => ({
    ...(await importActual<typeof import("../../../../lib/auth/cognito")>()),
    changePassword: (...a: unknown[]) => mockChangePassword(...a),
}));

// 2026-11-04: 設定の下の画面（`/user/settings/password`）へ移した（iOS と同じく行 → 画面）
const SettingsPage = (await import("../password/page")).default;

const ok = (data: unknown) => ({ ok: true, json: async () => data });

// プロフィールの読み込みはこの画面に無い（`/user/profile` に残っている）。
// 描くだけで、いまのメールアドレスを読む `getCurrentEmail` の解決を待つ
async function openLoaded() {
    render(<SettingsPage />);
    await screen.findByRole("heading", { name: "パスワードを変える" });
}

const cur = () => screen.getByLabelText("いまのパスワード");
const next = () => screen.getByLabelText("新しいパスワード");
const changeBtn = () => screen.getByRole("button", { name: "パスワードを変える" });
const lastToast = () => mockShowToast.mock.calls.at(-1);

beforeEach(() => {
    mockShowToast.mockReset();
    mockUserFetch.mockReset().mockResolvedValue(ok({}));
    mockChangePassword.mockReset().mockResolvedValue({ success: true });
});

describe("ログイン中にパスワードを変える", () => {
    it("欄が2つあり、空のうちは押せない", async () => {
        await openLoaded();
        expect(changeBtn()).toHaveAttribute("aria-disabled", "true");
        await userEvent.type(cur(), "Old-pass1");
        // 片方だけではまだ押せない（押しても往復するだけ）
        expect(changeBtn()).toHaveAttribute("aria-disabled", "true");
        await userEvent.type(next(), "New-pass1");
        expect(changeBtn()).not.toHaveAttribute("aria-disabled");
    });

    it("いまのパスワードと新しいパスワードを、その順で渡す", async () => {
        await openLoaded();
        await userEvent.type(cur(), "Old-pass1");
        await userEvent.type(next(), "New-pass1");
        await userEvent.click(changeBtn());
        await waitFor(() => expect(mockChangePassword).toHaveBeenCalledTimes(1));
        // **順番を取り違えると「いまのパスワードが違います」が永久に出る**
        expect(mockChangePassword).toHaveBeenCalledWith("Old-pass1", "New-pass1");
    });

    // **元はここがいちばん怖かった。** プロフィール編集と同じ画面にあった
    // ので、保存に乗ると「自己紹介を直すたびにパスワードが飛ぶ」。
    // `/user/settings` へ分けた 2026-09-21 以降は**構造的に起こりえない**
    // ——この画面に保存ボタンもプロフィールの PUT も無い。
    // 判定を「混ざる余地が戻っていない」へ言い換える
    it("プロフィールを保存する口を持たない（混ざりようが無い）", async () => {
        await openLoaded();
        await userEvent.type(cur(), "Old-pass1");
        await userEvent.type(next(), "New-pass1");

        expect(screen.queryByRole("button", { name: /^保存する$/ }),
            "設定にプロフィールの保存ボタンが戻っている").toBeNull();
        expect(screen.queryByLabelText(/表示名/),
            "設定にプロフィールの項目が戻っている").toBeNull();
        // この画面はプロフィールを一度も書きに行かない
        expect(mockUserFetch.mock.calls.filter((c) => c[1]?.method === "PUT")).toEqual([]);
        // 逆向き: パスワードのボタンを押していないのに変えにいっていない
        expect(mockChangePassword).not.toHaveBeenCalled();
    });

    it("成功したら欄を空にする（ほかの端末がどうなるかは、下の節に書いてある）", async () => {
        await openLoaded();
        await userEvent.type(cur(), "Old-pass1");
        await userEvent.type(next(), "New-pass1");
        await userEvent.click(changeBtn());

        await waitFor(() => expect(lastToast()?.[1]).toBe("success"));
        // **打った中身を画面に残さない**
        expect((cur() as HTMLInputElement).value).toBe("");
        expect((next() as HTMLInputElement).value).toBe("");
        expect(lastToast()?.[0]).toBe("パスワードを変えました");
    });

    it("いまのパスワードが違えばその欄の下に言い、欄は残す（打ち直させない）", async () => {
        mockChangePassword.mockResolvedValue({ success: false, failure: "password" });
        await openLoaded();
        await userEvent.type(cur(), "Wrong-pass1");
        await userEvent.type(next(), "New-pass1");
        await userEvent.click(changeBtn());

        expect(await screen.findByRole("alert")).toHaveTextContent("いまのパスワードが違います。");
        expect(cur()).toHaveAttribute("aria-invalid", "true");
        expect((next() as HTMLInputElement).value, "失敗したのに打った内容が消えている").toBe("New-pass1");
    });

    // 送る前に断れるものは断る（往復を1回無駄にしない）
    it("決まりに足りなければ、送らずに欄の下で言い、足りない決まりを印で見せる", async () => {
        await openLoaded();
        await userEvent.type(cur(), "Old-pass1");
        await userEvent.type(next(), "Ab1!");
        await userEvent.click(changeBtn());

        expect(await screen.findByRole("alert")).toHaveTextContent("パスワードが短すぎます。");
        const met = Array.from(document.querySelectorAll("li[data-met]")).map((li) => li.getAttribute("data-met"));
        expect(met).toEqual(["false", "true", "true", "true", "true"]);
        expect(mockChangePassword, "送る前に断れるのに往復している").not.toHaveBeenCalled();
    });

    it("いまのパスワードと同じなら送らない", async () => {
        await openLoaded();
        await userEvent.type(cur(), "Same-pass1");
        await userEvent.type(next(), "Same-pass1");
        await userEvent.click(changeBtn());

        expect(await screen.findByRole("alert")).toHaveTextContent("いまのパスワードと同じです。");
        expect(mockChangePassword).not.toHaveBeenCalled();
    });

    it("届かなかったときは、入れた内容が残っていることも言う", async () => {
        mockChangePassword.mockResolvedValue({ success: false, failure: "network" });
        await openLoaded();
        await userEvent.type(cur(), "Old-pass1");
        await userEvent.type(next(), "New-pass1");
        await userEvent.click(changeBtn());
        expect(await screen.findByRole("alert")).toHaveTextContent("通信できませんでした。入れた内容は残っています。");
    });

    it("いまのパスワードが違えば、その欄にフォーカスが当たる", async () => {
        mockChangePassword.mockResolvedValue({ success: false, failure: "password" });
        await openLoaded();
        await userEvent.type(cur(), "Old-pass1");
        await userEvent.type(next(), "New-pass1");
        await userEvent.click(changeBtn());
        await screen.findByRole("alert");
        expect(cur()).toHaveFocus();
    });
});
