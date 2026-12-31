import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

// ──────────────────────────────────────────────────────────────
// localStorage モック
// ──────────────────────────────────────────────────────────────
const localStorageMock = (() => {
    let store: Record<string, string> = {};
    return {
        getItem: (k: string) => store[k] ?? null,
        setItem: (k: string, v: string) => { store[k] = v; },
        removeItem: (k: string) => { delete store[k]; },
        clear: () => { store = {}; },
    };
})();
Object.defineProperty(window, "localStorage", { value: localStorageMock });

// ──────────────────────────────────────────────────────────────
// モック定義
// ──────────────────────────────────────────────────────────────
const mockPush = vi.fn();
const mockReplace = vi.fn();
const mockLogin = vi.fn();
const mockShowToast = vi.fn();
const mockUserFetch = vi.fn();
const mockForgotPassword = vi.fn();
const mockConfirmForgotPassword = vi.fn();

let mockSearchParams = new URLSearchParams();
const mockAuth = { isAuthenticated: false, loading: false };

vi.mock("next/navigation", () => ({
    useRouter: () => ({ push: mockPush, replace: mockReplace }),
    useSearchParams: () => mockSearchParams,
}));

vi.mock("../../auth/context", () => ({
    useAuth: () => ({
        ...mockAuth,
        login: (u: string, p: string) => mockLogin(u, p),
    }),
}));

vi.mock("../../../lib/hooks/useToast", () => ({
    useToast: () => ({ showToast: mockShowToast }),
}));

// **実物を土台にする。** 列挙だけだと、画面が新しく使う export
// （`PASSWORD_RULE_MESSAGE`）が undefined になって投げ、**その分岐を通る
// テストだけが落ちる**——このリポジトリで一度踏んでいる形
vi.mock("../../../lib/auth/cognito", async (importActual) => ({
    ...(await importActual<typeof import("../../../lib/auth/cognito")>()),
    forgotPassword: (...args: unknown[]) => mockForgotPassword(...args),
    confirmForgotPassword: (...args: unknown[]) => mockConfirmForgotPassword(...args),
}));

vi.mock("../../../lib/utils/api", () => ({
    userFetch: (...args: unknown[]) => mockUserFetch(...args),
}));

// jsdom は画像を読まないので、`Thumb` は「読めなかった」絵になる。どの写真を渡したかだけ見る
vi.mock("../../components/Thumb", () => ({
    default: ({ photo, alt }: { photo: { thumbSrc?: string; src: string }; alt: string }) =>
        React.createElement("img", { src: photo.thumbSrc || photo.src, alt }),
}));

vi.mock("next/link", () => ({
    default: ({ children, href }: { children: React.ReactNode; href: string }) =>
        React.createElement("a", { href }, children),
}));

import LoginPage from "../page";

beforeEach(() => {
    localStorageMock.clear();
    mockPush.mockReset();
    mockReplace.mockReset();
    mockLogin.mockReset();
    mockShowToast.mockReset();
    mockUserFetch.mockReset();
    mockForgotPassword.mockReset();
    mockConfirmForgotPassword.mockReset();
    mockSearchParams = new URLSearchParams();
    mockAuth.loading = false;
});

// ──────────────────────────────────────────────────────────────
// 基本的なログインフロー
// ──────────────────────────────────────────────────────────────
describe("LoginPage - 基本フロー", () => {
    it("写真の帯（スマホ）と4列の格子（PC）は、公開写真をサイトの画像URLで出し、読み上げない", () => {
        render(<LoginPage />);
        const background = screen.getByTestId("login-photo-grid");
        expect(background.className).toContain("grid-cols-4");
        const images = [...background.querySelectorAll("img"), ...screen.getByTestId("login-photo-collage").querySelectorAll("img")];
        expect(background.querySelectorAll("img")).toHaveLength(12);
        expect(images.length).toBeGreaterThan(12);
        expect(screen.getByTestId("login-photo-collage")).toHaveAttribute("aria-hidden", "true");
        for (const img of images) expect(img.getAttribute("src")).toContain("_thumb.webp");
        // 飾りなので読み上げない
        expect(background).toHaveAttribute("aria-hidden", "true");
    });

    it("初期表示はログインフォーム", () => {
        render(<LoginPage />);
        expect(screen.getByRole("heading", { name: "ログイン" })).toBeInTheDocument();
        expect(screen.getByPlaceholderText("you@example.com")).toBeInTheDocument();
    });

    it("?verified=1 のとき確認完了バナーが表示される", () => {
        mockSearchParams = new URLSearchParams("verified=1");
        render(<LoginPage />);
        expect(screen.getByText(/メールアドレスの確認が済みました/)).toBeInTheDocument();
    });

    // **`next` を落としていた。** 招待リンクや共有リンクから来た未登録の人が
    // ここを押すと行き先が消え、登録を終えると自分の空プロフィールに着地する
    it("next があれば、新規登録のリンクにも引き継ぐ", () => {
        mockSearchParams = new URLSearchParams("next=%2Fj%3Ft%3Dabc");
        render(<LoginPage />);
        expect(screen.getByRole("link", { name: "新規登録する" }))
            .toHaveAttribute("href", `/signup?next=${encodeURIComponent("/j?t=abc")}`);
    });

    it("外部のURLを next に入れられても、新規登録には付けない", () => {
        mockSearchParams = new URLSearchParams("next=https%3A%2F%2Fevil.example%2Fx");
        render(<LoginPage />);
        expect(screen.getByRole("link", { name: "新規登録する" })).toHaveAttribute("href", "/signup");
    });

    // 「行きたい」から来た印を登録の画面へ運ぶ（登録までの数え方・journey.photo-ios#432）
    it("via=wish は新規登録のリンクにも付ける。決まった値以外は運ばない", () => {
        mockSearchParams = new URLSearchParams("next=%2Fspots%2Fa&via=wish");
        const { unmount } = render(<LoginPage />);
        expect(screen.getByRole("link", { name: "新規登録する" }))
            .toHaveAttribute("href", `/signup?next=${encodeURIComponent("/spots/a")}&via=wish`);
        unmount();
        mockSearchParams = new URLSearchParams("via=%3Cx%3E");
        render(<LoginPage />);
        expect(screen.getByRole("link", { name: "新規登録する" })).toHaveAttribute("href", "/signup");
    });

    it("verifiedパラメータがないときバナーは表示されない", () => {
        render(<LoginPage />);
        expect(screen.queryByText(/メールアドレスの確認が済みました/)).not.toBeInTheDocument();
    });

    it("ログイン成功（userIdあり）→ 自分のプロフィールページへリダイレクト", async () => {
        mockLogin.mockResolvedValue({ success: true, userId: "my-sub-123" });
        const user = userEvent.setup();
        render(<LoginPage />);

        await user.type(screen.getByPlaceholderText("you@example.com"), "user@example.com");
        await user.type(screen.getByLabelText("パスワード"), "Password1!");
        await user.click(screen.getByRole("button", { name: "ログインする" }));

        await waitFor(() => {
            expect(mockReplace).toHaveBeenCalledWith("/users?id=my-sub-123");
        });
        expect(mockShowToast).toHaveBeenCalledWith("ログインしました", "success");
    });

    // **`next` の振る舞いを見るテストが1本も無かった。**
    // `searchParams?.get("next")` を `"nxt"` に書き換えても、login・
    // guardRedirects・routes・useMemberGate の 88件が緑（実測）。
    // `guardRedirects.test.ts` は「その1行の文字列がある」ことしか見ない。
    // 壊れると、写真の共有リンクや招待リンクを踏んでログインした人が
    // 全員、自分のプロフィールに着地する
    it("next があれば、そこへ戻す（自分のプロフィールへ流さない）", async () => {
        mockSearchParams = new URLSearchParams("next=%2Fphoto%2Fabc");
        mockLogin.mockResolvedValue({ success: true, userId: "my-sub-123" });
        const user = userEvent.setup();
        render(<LoginPage />);

        await user.type(screen.getByPlaceholderText("you@example.com"), "user@example.com");
        await user.type(screen.getByLabelText("パスワード"), "Password1!");
        await user.click(screen.getByRole("button", { name: "ログインする" }));

        await waitFor(() => expect(mockReplace).toHaveBeenCalledWith("/photo/abc"));
    });

    // 外へ飛ばす値は捨てる（`safeNextPath`。この関数自体は
    // `lib/__tests__/routes.test.ts` が手厚く見ている）
    it("外部のURLを next に入れられても、そこへは飛ばさない", async () => {
        mockSearchParams = new URLSearchParams("next=https%3A%2F%2Fevil.example%2Fx");
        mockLogin.mockResolvedValue({ success: true, userId: "my-sub-123" });
        const user = userEvent.setup();
        render(<LoginPage />);

        await user.type(screen.getByPlaceholderText("you@example.com"), "user@example.com");
        await user.type(screen.getByLabelText("パスワード"), "Password1!");
        await user.click(screen.getByRole("button", { name: "ログインする" }));

        await waitFor(() => expect(mockReplace).toHaveBeenCalledWith("/users?id=my-sub-123"));
        expect(mockReplace).not.toHaveBeenCalledWith(expect.stringContaining("evil.example"));
    });

    it("ログイン成功（userIdなし）→ ルートへリダイレクト + トースト表示", async () => {
        mockLogin.mockResolvedValue({ success: true });
        const user = userEvent.setup();
        render(<LoginPage />);

        await user.type(screen.getByPlaceholderText("you@example.com"), "user@example.com");
        await user.type(screen.getByLabelText("パスワード"), "Password1!");
        await user.click(screen.getByRole("button", { name: "ログインする" }));

        await waitFor(() => {
            expect(mockLogin).toHaveBeenCalledWith("user@example.com", "Password1!");
        });
        await waitFor(() => {
            expect(mockReplace).toHaveBeenCalledWith("/");
        });
        expect(mockShowToast).toHaveBeenCalledWith("ログインしました", "success");
    });

    it("ログイン通信エラーでも画面が落ちず、再試行できる", async () => {
        mockLogin.mockRejectedValueOnce(new Error("network unavailable"));
        mockLogin.mockResolvedValueOnce({ success: true, userId: "my-sub-123" });
        const user = userEvent.setup();
        render(<LoginPage />);

        await user.type(screen.getByPlaceholderText("you@example.com"), "user@example.com");
        await user.type(screen.getByLabelText("パスワード"), "Password1!");
        await user.click(screen.getByRole("button", { name: "ログインする" }));
        expect(await screen.findByRole("alert")).toHaveTextContent("ログインできませんでした。入れた内容は残っています。通信を確かめて");
        expect(mockReplace).not.toHaveBeenCalled();

        await user.click(screen.getByRole("button", { name: "ログインする" }));
        await waitFor(() => expect(mockReplace).toHaveBeenCalledWith("/users?id=my-sub-123"));
    });

    it("ログイン失敗 → エラーメッセージ表示、リダイレクトなし", async () => {
        mockLogin.mockResolvedValue({ success: false, error: "メールアドレスまたはパスワードが正しくありません。", code: "NotAuthorizedException" });
        const user = userEvent.setup();
        render(<LoginPage />);

        await user.type(screen.getByPlaceholderText("you@example.com"), "user@example.com");
        await user.type(screen.getByLabelText("パスワード"), "wrongpass");
        await user.click(screen.getByRole("button", { name: "ログインする" }));

        expect(await screen.findByRole("alert")).toHaveTextContent("メールアドレスまたはパスワードが正しくありません。");
        // どちらが違うかは言わず、2つとも赤くする
        for (const name of ["メールアドレス", "パスワード"]) expect(screen.getByLabelText(name)).toHaveAttribute("aria-invalid", "true");
        expect(mockPush).not.toHaveBeenCalled();
        expect(mockReplace, "遷移しないはずが replace で飛んでいる").not.toHaveBeenCalled();
    });

    it("空のまま押したら、送らずに欄の下で言う。ボタンは最初から押せる", async () => {
        const user = userEvent.setup();
        render(<LoginPage />);
        await user.click(screen.getByRole("button", { name: "ログインする" }));
        expect(screen.getByLabelText("メールアドレス")).toHaveAccessibleDescription("メールアドレスを入れてください。");
        expect(screen.getByLabelText("パスワード")).toHaveAccessibleDescription("パスワードを入れてください。");
        expect(screen.getByLabelText("メールアドレス")).toHaveFocus();
        await user.type(screen.getByLabelText("メールアドレス"), "abc");
        await user.type(screen.getByLabelText("パスワード"), "x");
        await user.click(screen.getByRole("button", { name: "ログインする" }));
        expect(screen.getByLabelText("メールアドレス")).toHaveAccessibleDescription("メールアドレスの形が正しくありません。");
        expect(mockLogin).not.toHaveBeenCalled();
    });

    // `login` は `loading` も立てる。以前はその間、欄ごと骨組みに差し替わっていた
    it("送っている間は、言葉も形も替えず、二度押しを受けない", async () => {
        mockLogin.mockReturnValue(new Promise(() => {}));
        const user = userEvent.setup();
        const { rerender } = render(<LoginPage />);
        await user.type(screen.getByLabelText("メールアドレス"), "u@example.com");
        await user.type(screen.getByLabelText("パスワード"), "Password1!");
        await user.click(screen.getByRole("button", { name: "ログインする" }));
        mockAuth.loading = true;
        rerender(<LoginPage />);
        const button = screen.getByRole("button", { name: "ログインする" });
        expect(button).toHaveAttribute("aria-disabled", "true");
        await user.click(button);
        expect(mockLogin).toHaveBeenCalledTimes(1);
        expect(screen.getByLabelText("メールアドレス")).toHaveValue("u@example.com");
    });

    it("ログインを確かめる間は、題と写真の枠と骨組みを出す（欄はまだ出さない）", () => {
        mockAuth.loading = true;
        const { container } = render(<LoginPage />);
        expect(screen.getByRole("heading", { name: "ログイン" })).toBeInTheDocument();
        expect(screen.getByTestId("login-bones")).toBeInTheDocument();
        expect(screen.queryByLabelText("メールアドレス")).toBeNull();
        expect(container.querySelectorAll('[data-testid="login-photo-collage"] img')).toHaveLength(0);
    });

    it("途中から来た人には、要る理由と得られる事を帯で出す", () => {
        mockSearchParams = new URLSearchParams("via=upload");
        render(<LoginPage />);
        expect(screen.getByTestId("login-reason")).toHaveTextContent("投稿にはログインが要りますログインすると、あなたの写真を公開できます。");
    });

    it("通信断で返ってきた回は、通信を確かめて押し直すよう言う（時間を置かせない）", async () => {
        mockLogin.mockResolvedValue({ success: false, error: "x", code: "NetworkError" });
        const user = userEvent.setup();
        render(<LoginPage />);
        await user.type(screen.getByLabelText("メールアドレス"), "u@example.com");
        await user.type(screen.getByLabelText("パスワード"), "Password1!");
        await user.click(screen.getByRole("button", { name: "ログインする" }));
        expect(await screen.findByRole("alert")).toHaveTextContent("通信を確かめて、もう一度「ログインする」を押してください。");
    });

    it("圏外のときは電波のことを言い、入れた内容は残す", async () => {
        const online = vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
        mockLogin.mockResolvedValue({ success: false, error: "x", code: "NetworkError" });
        const user = userEvent.setup();
        render(<LoginPage />);
        await user.type(screen.getByLabelText("メールアドレス"), "u@example.com");
        await user.type(screen.getByLabelText("パスワード"), "Password1!");
        await user.click(screen.getByRole("button", { name: "ログインする" }));
        expect(await screen.findByRole("alert")).toHaveTextContent("電波が届いていません。入れた内容は残してあります。");
        expect(screen.getByLabelText("メールアドレス")).not.toHaveAttribute("aria-invalid");
        expect(screen.getByLabelText("パスワード")).toHaveValue("Password1!");
        online.mockRestore();
    });

    it("パスワードの決め直しが要るときは、その画面へ進むボタンを出す", async () => {
        mockLogin.mockResolvedValue({ success: false, error: "パスワードの再設定が必要です。", code: "PasswordResetRequiredException" });
        const user = userEvent.setup();
        render(<LoginPage />);
        await user.type(screen.getByLabelText("メールアドレス"), "u@example.com");
        await user.type(screen.getByLabelText("パスワード"), "Password1!");
        await user.click(screen.getByRole("button", { name: "ログインする" }));
        await user.click(await screen.findByRole("button", { name: "パスワードを決め直す" }));
        expect(screen.getByLabelText("メールアドレス")).toHaveValue("u@example.com");
        expect(screen.getByRole("button", { name: "コードを送る" })).toBeInTheDocument();
    });

    it("needsVerification → 確認コード入力リンクへの誘導を表示", async () => {
        mockLogin.mockResolvedValue({
            success: false,
            needsVerification: true,
            error: "メールアドレスの確認が完了していません",
        });
        const user = userEvent.setup();
        render(<LoginPage />);

        await user.type(screen.getByPlaceholderText("you@example.com"), "unconfirmed@example.com");
        await user.type(screen.getByLabelText("パスワード"), "Password1!");
        await user.click(screen.getByRole("button", { name: "ログインする" }));

        const link = await screen.findByRole("link", { name: /確認コードを入れる、送り直す/ });
        expect(link).toHaveAttribute("href", expect.stringContaining("/signup?email=unconfirmed%40example.com"));
    });
});

// ──────────────────────────────────────────────────────────────
// 新規登録 → ログイン後のプロフィール自動作成フロー
// ──────────────────────────────────────────────────────────────
describe("LoginPage - 表示名持ち越しによるプロフィール作成", () => {
    // 保存キーはメールアドレスで区切る。共有端末で、登録を途中でやめた人の
    // 表示名が次にログインした別人に付いてしまうため。
    it("登録時に控えた表示名があれば PUT /user/profile を呼んで成功時に削除する", async () => {
        localStorageMock.setItem("jp_pending_name_u@example.com", "テスト太郎");
        mockLogin.mockResolvedValue({ success: true });
        // GET（プロフィール未作成: displayName なし）→ PUT の順で呼ばれる
        mockUserFetch.mockImplementation(async (_path: string, options?: RequestInit) => {
            if (!options?.method) return { ok: true, json: async () => ({ userId: "u1" }) };
            return { ok: true };
        });

        const user = userEvent.setup();
        render(<LoginPage />);
        await user.type(screen.getByPlaceholderText("you@example.com"), "u@example.com");
        await user.type(screen.getByLabelText("パスワード"), "Password1!");
        await user.click(screen.getByRole("button", { name: "ログインする" }));

        await waitFor(() => {
            expect(mockUserFetch).toHaveBeenCalledWith(
                "/user/profile",
                expect.objectContaining({
                    method: "PUT",
                    body: JSON.stringify({ displayName: "テスト太郎" }),
                }),
            );
        });
        await waitFor(() => {
            expect(localStorageMock.getItem("jp_pending_name_u@example.com")).toBeNull();
        });
        expect(mockReplace).toHaveBeenCalledWith("/");
    });

    it("既にプロフィールに displayName がある場合は PUT せず、pending キーだけ削除する", async () => {
        localStorageMock.setItem("jp_pending_name_u@example.com", "古い名前");
        mockLogin.mockResolvedValue({ success: true });
        mockUserFetch.mockImplementation(async (_path: string, options?: RequestInit) => {
            if (!options?.method) return { ok: true, json: async () => ({ userId: "u1", displayName: "既存の名前", bio: "自己紹介" }) };
            return { ok: true };
        });

        const user = userEvent.setup();
        render(<LoginPage />);
        await user.type(screen.getByPlaceholderText("you@example.com"), "u@example.com");
        await user.type(screen.getByLabelText("パスワード"), "Password1!");
        await user.click(screen.getByRole("button", { name: "ログインする" }));

        await waitFor(() => { expect(mockReplace).toHaveBeenCalledWith("/"); });
        // PUT は呼ばれていない（既存プロフィールを上書きしない）
        const putCalls = mockUserFetch.mock.calls.filter(
            (c: unknown[]) => (c[1] as RequestInit | undefined)?.method === "PUT",
        );
        expect(putCalls).toHaveLength(0);
        // pending キーは掃除される
        expect(localStorageMock.getItem("jp_pending_name_u@example.com")).toBeNull();
    });

    it("別のメールアドレスで控えた表示名は使わない（共有端末での取り違え）", async () => {
        localStorageMock.setItem("jp_pending_name_someone-else@example.com", "たろう");
        mockLogin.mockResolvedValue({ success: true });
        mockUserFetch.mockImplementation(async (_path: string, options?: RequestInit) => {
            if (!options?.method) return { ok: true, json: async () => ({ userId: "u1" }) };
            return { ok: true };
        });

        const user = userEvent.setup();
        render(<LoginPage />);
        await user.type(screen.getByPlaceholderText("you@example.com"), "u@example.com");
        await user.type(screen.getByLabelText("パスワード"), "Password1!");
        await user.click(screen.getByRole("button", { name: "ログインする" }));

        await waitFor(() => { expect(mockReplace).toHaveBeenCalledWith("/"); });
        const putCalls = mockUserFetch.mock.calls.filter(
            (c: unknown[]) => (c[1] as RequestInit | undefined)?.method === "PUT",
        );
        expect(putCalls).toHaveLength(0);
        // 他人の分は消さない
        expect(localStorageMock.getItem("jp_pending_name_someone-else@example.com")).toBe("たろう");
    });

    it("jp_pending_displayName が無ければ PUT /user/profile を呼ばない", async () => {
        mockLogin.mockResolvedValue({ success: true });
        const user = userEvent.setup();
        render(<LoginPage />);

        await user.type(screen.getByPlaceholderText("you@example.com"), "u@example.com");
        await user.type(screen.getByLabelText("パスワード"), "Password1!");
        await user.click(screen.getByRole("button", { name: "ログインする" }));

        await waitFor(() => { expect(mockReplace).toHaveBeenCalledWith("/"); });
        expect(mockUserFetch).not.toHaveBeenCalled();
    });

    // **待たない。** `userFetch` はセッション最大10秒＋要求20秒なので、
    // 直列2本で最大60秒「ログイン中...」のままになる。しかもこの枝に入るのは
    // **登録を終えたばかりの初回ログインちょうど**——電波の悪い場所で
    // そこを踏んだ人は、トークンはもう手元にあるのに固まった画面を見て閉じる
    it("プロフィール作成の応答が返らなくても、着地は待たされない", async () => {
        localStorageMock.setItem("jp_pending_name_u@example.com", "旅人");
        mockLogin.mockResolvedValue({ success: true });
        mockUserFetch.mockImplementation(() => new Promise(() => { /* 返らない */ }));
        const user = userEvent.setup();
        render(<LoginPage />);

        await user.type(screen.getByPlaceholderText("you@example.com"), "u@example.com");
        await user.type(screen.getByLabelText("パスワード"), "Password1!");
        await user.click(screen.getByRole("button", { name: "ログインする" }));

        await waitFor(() => expect(mockReplace).toHaveBeenCalledWith("/"));
        // 控えは残す（次の遷移で `ProfileSetupBanner` が拾い直す）
        expect(localStorageMock.getItem("jp_pending_name_u@example.com")).toBe("旅人");
        // **控えの経路を実際に通っていることを確かめる**（キーの綴りを
        // 間違えると分岐に入らず、何も検証しないテストになる）
        expect(mockUserFetch, "プロフィール作成の経路に入っていない").toHaveBeenCalled();
    });

    // **送る前に見る。** 登録側は長さと一致を見ているのに、ここは空でなければ
    // 送っていた。3文字でも往復して、戻ってくるのは AWS の文言
    it("再設定の新しいパスワードが短ければ、送らずにその場で言う", async () => {
        mockForgotPassword.mockResolvedValue({ success: true });
        const user = userEvent.setup();
        render(<LoginPage />);
        await user.click(screen.getByRole("button", { name: /パスワードを忘れた/ }));
        await user.type(screen.getByPlaceholderText("you@example.com"), "u@example.com");
        await user.click(screen.getByRole("button", { name: /^コードを送る$/ }));
        await waitFor(() => expect(screen.getByLabelText("確認コード")).toBeInTheDocument());

        await user.type(screen.getByLabelText("確認コード"), "123456");
        await user.type(screen.getByLabelText("新しいパスワード"), "abc");
        await user.click(screen.getByRole("button", { name: /^パスワードを変える$/ }));

        expect(mockConfirmForgotPassword, "短いまま送っている").not.toHaveBeenCalled();
        expect(screen.getByRole("alert")).toHaveTextContent("パスワードが短すぎます。");
        // **プールは記号も要求している**（`provision-env.js` の `RequireSymbols: true`）。決まりの文に記号を書かないと、
        // `Password1` を弾かれた人が「条件は満たしている」と読んで打ち直し続ける
        expect(screen.getByLabelText("新しいパスワード"), "記号の条件を言っていない").toHaveAccessibleDescription(/記号/);
    });

    // **前後に空白があっても、そのまま送らない。**
    //
    // 実際に落としているのは `type="email"` のブラウザ側の値の正規化で、
    // 画面の `.trim()` は保険（外してもこの3本は通る＝レビューが変異で
    // 「テストが弱い」と読んだが、**弱いのではなく効かせている場所が
    // 違った**。本当に効くのは `signUp` の境界で、そちらは
    // `lib/auth/__tests__/cognito.test.ts` が固定している）。
    // ここで見るのは「空白付きで打っても素通りしない」という結果の方。
    it("ログインは、メールの前後の空白を落として送る", async () => {
        mockLogin.mockResolvedValue({ success: true });
        const user = userEvent.setup();
        render(<LoginPage />);
        await user.type(screen.getByPlaceholderText("you@example.com"), "  u@example.com  ");
        await user.type(screen.getByLabelText("パスワード"), "Password1!");
        await user.click(screen.getByRole("button", { name: "ログインする" }));
        await waitFor(() => expect(mockLogin).toHaveBeenCalledWith("u@example.com", "Password1!"));
    });

    it("再設定のコード送信も、前後の空白を落として送る", async () => {
        mockForgotPassword.mockResolvedValue({ success: true });
        const user = userEvent.setup();
        render(<LoginPage />);
        await user.click(screen.getByRole("button", { name: /パスワードを忘れた/ }));
        await user.type(screen.getByPlaceholderText("you@example.com"), " u@example.com ");
        await user.click(screen.getByRole("button", { name: /^コードを送る$/ }));
        await waitFor(() => expect(mockForgotPassword).toHaveBeenCalledWith("u@example.com"));
    });

    it("再設定の確定も、前後の空白を落として送る", async () => {
        mockForgotPassword.mockResolvedValue({ success: true });
        mockConfirmForgotPassword.mockResolvedValue({ success: true });
        const user = userEvent.setup();
        render(<LoginPage />);
        await user.click(screen.getByRole("button", { name: /パスワードを忘れた/ }));
        await user.type(screen.getByPlaceholderText("you@example.com"), " u@example.com ");
        await user.click(screen.getByRole("button", { name: /^コードを送る$/ }));
        await waitFor(() => expect(screen.getByLabelText("確認コード")).toBeInTheDocument());
        // **コード欄にも空白を入れる。** ここは `type="text"` なので
        // ブラウザ側の正規化が効かない（メールから6桁をコピペすると
        // 末尾に空白が付くことがある）。空白なしで打っていた頃は、
        // 確かめていたのは jsdom が勝手に落とすメールの分だけだった
        await user.click(screen.getByLabelText("確認コード"));
        await user.paste(" 123456 ");
        await user.type(screen.getByLabelText("新しいパスワード"), "Password1!");
        await user.click(screen.getByRole("button", { name: /^パスワードを変える$/ }));
        await waitFor(() => expect(mockConfirmForgotPassword).toHaveBeenCalledWith("u@example.com", "123456", "Password1!"));
    });

    // ボタンは欄が空でも薄くせず、押したときに足りない欄のすぐ下で言う（板 Auth_changes 4、18）。
    // コード欄は `type="text"` なので、空白を数えて6文字に届いたことにしない
    async function toConfirm() {
        mockForgotPassword.mockResolvedValue({ success: true });
        const user = userEvent.setup();
        render(<LoginPage />);
        await user.type(screen.getByPlaceholderText("you@example.com"), "u@example.com");
        await user.click(screen.getByRole("button", { name: /パスワードを忘れた/ }));
        await user.click(screen.getByRole("button", { name: /^コードを送る$/ }));
        await waitFor(() => expect(screen.getByLabelText("確認コード")).toBeInTheDocument());
        return { user, press: () => user.click(screen.getByRole("button", { name: /^パスワードを変える$/ })) };
    }

    it("再設定: 足りない欄を、送らずにその欄の下で言う", async () => {
        const { user, press } = await toConfirm();
        await press();
        expect(screen.getByLabelText("確認コード")).toHaveAccessibleDescription(/6桁の数字を入れてください/);
        expect(screen.getByLabelText("確認コード")).toHaveFocus();
        expect(screen.getByLabelText("新しいパスワード")).toHaveAccessibleDescription(/新しいパスワードを入れてください/);

        await user.type(screen.getByLabelText("確認コード"), " 12345 ");
        await user.type(screen.getByLabelText("新しいパスワード"), "password1");
        await press();
        expect(screen.getByLabelText("確認コード"), "空白を数えて6桁に届いたことにしている").toHaveAccessibleDescription(/6桁の数字/);
        expect(screen.getByLabelText("新しいパスワード")).toHaveAccessibleDescription(/英大文字、記号が足りません。/);
        expect(mockConfirmForgotPassword).not.toHaveBeenCalled();

        // 入れ直すと、赤い枠と文は消える
        await user.type(screen.getByLabelText("確認コード"), "6");
        expect(screen.getByLabelText("確認コード")).not.toHaveAttribute("aria-invalid");
    });

    it("再設定: 全角で入れたコードも、半角にして送る", async () => {
        mockConfirmForgotPassword.mockResolvedValue({ success: true });
        const { user, press } = await toConfirm();
        await user.type(screen.getByLabelText("確認コード"), "１２３４５６");
        await user.type(screen.getByLabelText("新しいパスワード"), "Password1!");
        await press();
        await waitFor(() => expect(mockConfirmForgotPassword).toHaveBeenCalledWith("u@example.com", "123456", "Password1!"));
        // メールアドレスは入ったまま、題の下で知らせる
        expect(await screen.findByText(/パスワードを変えました。/)).toBeInTheDocument();
        expect(screen.getByLabelText("メールアドレス")).toHaveValue("u@example.com");
    });

    it("再設定: コードの期限が切れたら、送り直す道を出して前の画面へ戻す", async () => {
        mockConfirmForgotPassword.mockResolvedValue({ success: false, error: "確認コードの期限が切れています。", code: "ExpiredCodeException" });
        const { user, press } = await toConfirm();
        await user.type(screen.getByLabelText("確認コード"), "123456");
        await user.type(screen.getByLabelText("新しいパスワード"), "Password1!");
        await press();
        expect(await screen.findByText("確認コードの期限が切れています。")).toBeInTheDocument();
        await user.click(screen.getByRole("button", { name: "コードを送り直す" }));
        expect(screen.getByRole("heading", { name: "パスワードを忘れた" })).toBeInTheDocument();
        expect(screen.getByLabelText("メールアドレス")).toHaveValue("u@example.com");
    });

    it("再設定: コードの違いを返されたら、直す欄へ移る（送っている間もフォーカスを失わない）", async () => {
        let answer!: (v: unknown) => void;
        mockConfirmForgotPassword.mockReturnValue(new Promise((r) => { answer = r; }));
        const { user, press } = await toConfirm();
        await user.type(screen.getByLabelText("確認コード"), "123456");
        await user.type(screen.getByLabelText("新しいパスワード"), "Password1!");
        await press();
        // 答えが戻るのは画面が「送っている間」の形に描き直されたあと
        await waitFor(() => expect(screen.getByLabelText("確認コード")).toHaveAttribute("readonly"));
        await act(async () => { answer({ success: false, error: "確認コードが違います。", code: "CodeMismatchException" }); });
        expect(await screen.findByText("確認コードが違います。")).toBeInTheDocument();
        expect(screen.getByLabelText("確認コード")).toHaveFocus();
        expect(screen.getByLabelText("確認コード")).not.toHaveAttribute("readonly");
    });

    it("再設定: 送りすぎは、待てば送れることを言う", async () => {
        mockForgotPassword.mockResolvedValue({ success: false, error: "x", code: "LimitExceededException" });
        const user = userEvent.setup();
        render(<LoginPage />);
        await user.type(screen.getByPlaceholderText("you@example.com"), "u@example.com");
        await user.click(screen.getByRole("button", { name: /パスワードを忘れた/ }));
        await user.click(screen.getByRole("button", { name: /^コードを送る$/ }));
        expect(await screen.findByRole("alert")).toHaveTextContent("しばらく時間をおいてから、もう一度お試しください。");
    });

    it("PUT /user/profile が失敗してもログインは成功扱いで `/` へリダイレクトする", async () => {
        localStorageMock.setItem("jp_pending_name_u@example.com", "失敗太郎");
        mockLogin.mockResolvedValue({ success: true });
        mockUserFetch.mockResolvedValue({ ok: false, status: 500 });

        const user = userEvent.setup();
        render(<LoginPage />);
        await user.type(screen.getByPlaceholderText("you@example.com"), "u@example.com");
        await user.type(screen.getByLabelText("パスワード"), "Password1!");
        await user.click(screen.getByRole("button", { name: "ログインする" }));

        await waitFor(() => { expect(mockReplace).toHaveBeenCalledWith("/"); });
        // 失敗時は localStorage に残ったまま（次回ログインで再試行できる）
        expect(localStorageMock.getItem("jp_pending_name_u@example.com")).toBe("失敗太郎");
    });

    it("PUT /user/profile が例外を投げてもログイン成功扱いで `/` へリダイレクトする", async () => {
        localStorageMock.setItem("jp_pending_name_u@example.com", "例外太郎");
        mockLogin.mockResolvedValue({ success: true });
        mockUserFetch.mockRejectedValue(new Error("network down"));

        const user = userEvent.setup();
        render(<LoginPage />);
        await user.type(screen.getByPlaceholderText("you@example.com"), "u@example.com");
        await user.type(screen.getByLabelText("パスワード"), "Password1!");
        await user.click(screen.getByRole("button", { name: "ログインする" }));

        await waitFor(() => { expect(mockReplace).toHaveBeenCalledWith("/"); });
        // 例外時も localStorage に残す（再ログインで再試行）
        expect(localStorageMock.getItem("jp_pending_name_u@example.com")).toBe("例外太郎");
    });
});

// ──────────────────────────────────────────────────────────────
// パスワードリセット
// ──────────────────────────────────────────────────────────────
describe("LoginPage - パスワードリセット", () => {
    it("「パスワードを忘れた」→ forgot-send ステップへ", async () => {
        const user = userEvent.setup();
        render(<LoginPage />);
        await user.click(screen.getByRole("button", { name: /パスワードを忘れた/ }));
        expect(await screen.findByRole("heading", { name: "パスワードを忘れた" })).toBeInTheDocument();
    });

    it("forgot-send 成功 → forgot-confirm ステップへ", async () => {
        mockForgotPassword.mockResolvedValue({ success: true });
        const user = userEvent.setup();
        render(<LoginPage />);

        await user.click(screen.getByRole("button", { name: /パスワードを忘れた/ }));
        await user.type(screen.getByPlaceholderText("you@example.com"), "reset@example.com");
        await user.click(screen.getByRole("button", { name: /^コードを送る$/ }));

        await waitFor(() => {
            expect(screen.getByRole("heading", { name: "新しいパスワードを決める" })).toBeInTheDocument();
        });
        expect(mockForgotPassword).toHaveBeenCalledWith("reset@example.com");
    });
});

describe("ログインの頁の形", () => {
    it("縁つきの札で囲まない（帯の下に直に置く）", () => {
        const { container } = render(<LoginPage />);
        const content = screen.getByTestId("login-content");
        expect(content.className).not.toMatch(/\bborder\b|\brounded-2xl\b|bg-black\/85/);
        expect(container.querySelector(".rounded-2xl.border"), "札が残っている").toBeNull();
        // 字は写真に重ねず、写真のあとに置く（板 Auth_changes 1）
        const photos = screen.getByTestId("login-photo-collage");
        expect(photos.compareDocumentPosition(content) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
        expect(content.className).not.toMatch(/\babsolute\b/);
    });

    it("スマホは帯の下に大きいロゴと一文、PC は写真の下に一文（見えるのは片方だけ）", () => {
        render(<LoginPage />);
        const head = screen.getByTestId("login-head");
        expect(head.className).toMatch(/\blg:hidden\b/);
        const [phone, pc] = screen.getAllByText("写真から、次の旅が始まる。");
        expect(head).toContainElement(phone);
        // 写真に字を重ねない: ロゴと一文は帯の外
        expect(screen.getByTestId("login-photo-collage")).not.toContainElement(screen.getByTestId("login-wordmark"));
        expect(pc.parentElement?.className).toBe("hidden lg:block");
    });

    it("再設定のコードの段には、スマホの帯とロゴを置かない", async () => {
        const user = userEvent.setup();
        mockForgotPassword.mockResolvedValue({ success: true });
        render(<LoginPage />);
        await user.click(screen.getByRole("button", { name: /パスワードを忘れた/ }));
        await user.type(screen.getByLabelText("メールアドレス"), "u@example.com");
        await user.click(screen.getByRole("button", { name: /コードを送/ }));
        await screen.findByLabelText("確認コード");
        expect(screen.queryByTestId("login-head")).toBeNull();
    });

    it("主ボタンは白（写真のある画面）", () => {
        render(<LoginPage />);
        expect(screen.getByRole("button", { name: "ログインする" }).className).toMatch(/\bbg-primary\b/);
        // `next/link` はこのテストで素の <a> に差し替えてあり class を運ばないので、ボタンの段だけ見る
        expect(screen.getByRole("link", { name: "新規登録する" })).toBeInTheDocument();
    });

    it("失敗したら欄に aria-invalid を付け、エラー文と結ぶ（#491）", async () => {
        mockLogin.mockResolvedValue({ success: false, error: "x", code: "NotAuthorizedException" });
        const user = userEvent.setup();
        render(<LoginPage />);
        await user.type(screen.getByPlaceholderText("you@example.com"), "user@example.com");
        await user.type(screen.getByLabelText("パスワード"), "wrongpass");
        await user.click(screen.getByRole("button", { name: "ログインする" }));
        const alert = await screen.findByRole("alert");
        expect(alert.id).toBe("login-form-error");
        for (const el of [screen.getByLabelText("メールアドレス"), screen.getByLabelText("パスワード")]) {
            expect(el).toHaveAttribute("aria-invalid", "true");
            expect(el).toHaveAttribute("aria-describedby", "login-form-error");
        }
    });
});

// ──────────────────────────────────────────────────────────────
// 2026-11-09: 何を押して来たか（via）に応じた「理由と得られるもの」。許可リストの値だけ文にする
// ──────────────────────────────────────────────────────────────
describe("LoginPage - via に応じた理由の文", () => {
    const reason = () => screen.getByTestId("login-reason").textContent;

    it("via=like: いいねの理由と得られるもの", () => {
        mockSearchParams = new URLSearchParams("next=%2Fphoto%2Fp1&via=like");
        render(<LoginPage />);
        expect(reason()).toContain("いいねにはログインが要ります");
    });

    it("via=wish: 行きたい場所の理由", () => {
        mockSearchParams = new URLSearchParams("via=wish");
        render(<LoginPage />);
        expect(reason()).toBe("行きたい場所の保存にはログインが要りますログインすると、あとで見返せます。");
    });

    it("via が無い・許可外は汎用の1行。URL の文字列は画面に出さない", () => {
        const { unmount } = render(<LoginPage />);
        expect(reason()).toBe("ログインすると、いいね、コメント、投稿ができます。");
        unmount();
        mockSearchParams = new URLSearchParams("via=%3Cb%3Eevil%3C%2Fb%3E");
        render(<LoginPage />);
        expect(reason()).toBe("ログインすると、いいね、コメント、投稿ができます。");
        expect(document.body.textContent).not.toContain("evil");
    });

    it("via と next を新規登録のリンクへ引き継ぐ（wish 以外も）", () => {
        mockSearchParams = new URLSearchParams("next=%2Fphoto%2Fp1&via=follow");
        render(<LoginPage />);
        expect(screen.getByRole("link", { name: "新規登録する" }))
            .toHaveAttribute("href", `/signup?next=${encodeURIComponent("/photo/p1")}&via=follow`);
    });

    it("パスワード再設定の画面には理由を出さない", async () => {
        mockSearchParams = new URLSearchParams("via=like");
        render(<LoginPage />);
        await userEvent.click(screen.getByRole("button", { name: "パスワードを忘れた" }));
        expect(screen.queryByTestId("login-reason")).toBeNull();
    });
});
