import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor, act } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

// ──────────────────────────────────────────────────────────────
// localStorage モック（DBが残らないように各テストでclear）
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
const mockSignUp = vi.fn();
const mockConfirmSignUp = vi.fn();
const mockResend = vi.fn();
const mockShowToast = vi.fn();
/** 確認のあとのそのままログイン（2026-11-24・#432）。既定は失敗（＝今までの「登録完了」の画面） */
const mockLogin = vi.fn();

let mockSearchParams = new URLSearchParams();
const mockReplace = vi.fn();
/** ログイン済みかどうかを差し替える（object 越しにしないと巻き上げに間に合わない） */
const mockAuthed = { value: false };
vi.mock("next/navigation", () => ({
    useRouter: () => ({ push: mockPush, replace: mockReplace }),
    useSearchParams: () => mockSearchParams,
}));

vi.mock("../../auth/context", () => ({
    useAuth: () => ({ isAuthenticated: mockAuthed.value, loading: false, login: (...a: unknown[]) => mockLogin(...a) }),
}));

vi.mock("../../../lib/hooks/useToast", () => ({
    useToast: () => ({ showToast: mockShowToast }),
}));

vi.mock("../../../lib/auth/cognito", () => ({
    signUp: (...args: unknown[]) => mockSignUp(...args),
    confirmSignUp: (...args: unknown[]) => mockConfirmSignUp(...args),
    resendConfirmationCode: (...args: unknown[]) => mockResend(...args),
}));

// next/link は children をそのままレンダリング
vi.mock("next/link", () => ({
    default: ({ children, href }: { children: React.ReactNode; href: string }) =>
        React.createElement("a", { href }, children),
}));

// SUT
import SignupPage from "../page";

beforeEach(() => {
    mockSearchParams = new URLSearchParams();
    mockReplace.mockReset();
    mockAuthed.value = false;
    localStorageMock.clear();
    mockPush.mockReset();
    mockSignUp.mockReset();
    mockConfirmSignUp.mockReset();
    mockResend.mockReset();
    mockShowToast.mockReset();
    mockLogin.mockReset();
    mockLogin.mockResolvedValue({ success: false });
    sessionStorage.clear();
    // URLパラメータをデフォルトに戻す
    window.history.replaceState({}, "", "/signup");
});

// ──────────────────────────────────────────────────────────────
// 登録ステップ
// ──────────────────────────────────────────────────────────────
describe("SignupPage - 登録ステップ", () => {
    it("初期表示は登録フォーム", () => {
        render(<SignupPage />);
        expect(screen.getByRole("heading", { name: "アカウント作成" })).toBeInTheDocument();
        expect(screen.getByPlaceholderText("you@example.com")).toBeInTheDocument();
    });

    // 2026-11-24（#432）: 「パスワード（確認）」と「表示名」は外した（iOS と同じ。表示名はプロフィールの編集で入れる）
    it("欄はメールとパスワードだけ。パスワードは「表示」で見て確かめられる", async () => {
        const user = userEvent.setup();
        render(<SignupPage />);
        expect(screen.getByPlaceholderText("you@example.com")).toBeInTheDocument();
        const pw = screen.getByLabelText("パスワード") as HTMLInputElement;
        expect(pw.type).toBe("password");
        expect(screen.queryByLabelText("パスワード（確認）")).toBeNull();
        expect(screen.queryByLabelText(/表示名/)).toBeNull();
        await user.click(screen.getByTestId("signup-password-toggle"));
        expect(pw.type).toBe("text");
        expect(screen.getByTestId("signup-password-toggle")).toHaveAttribute("aria-pressed", "true");
    });


    it("パスワード8文字未満でエラーを表示する", async () => {
        const user = userEvent.setup();
        render(<SignupPage />);
        await user.type(screen.getByPlaceholderText("you@example.com"), "u@example.com");
        await user.type(screen.getByLabelText("パスワード"), "Pass1");
        await user.click(screen.getByRole("button", { name: /^登録する$/ }));
        expect(await screen.findByText("パスワードが短すぎます。")).toBeInTheDocument();
        expect(mockSignUp).not.toHaveBeenCalled();
    });

    it("登録成功 → verify ステップへ遷移し、UUIDをlocalStorageに保存する", async () => {
        mockSignUp.mockResolvedValue({ success: true, username: "uuid-1234-5678" });
        const user = userEvent.setup();
        render(<SignupPage />);

        await user.type(screen.getByPlaceholderText("you@example.com"), "newuser@example.com");
        await user.type(screen.getByLabelText("パスワード"), "Password1!");
        await user.click(screen.getByRole("button", { name: /^登録する$/ }));

        await waitFor(() => {
            expect(screen.getByRole("heading", { name: "確認コードを入力" })).toBeInTheDocument();
        });
        expect(mockSignUp).toHaveBeenCalledWith("newuser@example.com", "Password1!");
        const saved = localStorageMock.getItem("jp_verify_newuser@example.com");
        expect(saved).toBeTruthy();
        expect(JSON.parse(saved!).username).toBe("uuid-1234-5678");
    });



    it("登録失敗（不明エラー） → エラーメッセージを表示する", async () => {
        mockSignUp.mockResolvedValue({ success: false, error: "予期せぬエラー" });
        const user = userEvent.setup();
        render(<SignupPage />);

        await user.type(screen.getByPlaceholderText("you@example.com"), "u@x.com");
        await user.type(screen.getByLabelText("パスワード"), "Password1!");
        await user.click(screen.getByRole("button", { name: /^登録する$/ }));

        // 部品から来た文（英語のこともある）は出さず、決まった文と、次にする事を言う
        expect(await screen.findByText("登録できませんでした。")).toBeInTheDocument();
        expect(screen.queryByText("予期せぬエラー")).toBeNull();
        expect(screen.getByRole("heading", { name: "アカウント作成" })).toBeInTheDocument();
    });

    it("AliasExistsException + 保存UUIDあり → resendCodeを呼んでverifyへ", async () => {
        // 事前に過去のUUIDをlocalStorageに保存しておく
        localStorageMock.setItem(
            "jp_verify_existing@example.com",
            JSON.stringify({ username: "stored-uuid", t: Date.now() }),
        );
        mockSignUp.mockResolvedValue({ success: false, aliasExists: true });
        mockResend.mockResolvedValue({ success: true });

        const user = userEvent.setup();
        render(<SignupPage />);

        await user.type(screen.getByPlaceholderText("you@example.com"), "existing@example.com");
        await user.type(screen.getByLabelText("パスワード"), "Password1!");
        await user.click(screen.getByRole("button", { name: /^登録する$/ }));

        await waitFor(() => {
            expect(screen.getByRole("heading", { name: "確認コードを入力" })).toBeInTheDocument();
        });
        expect(mockResend).toHaveBeenCalledWith("stored-uuid");
        expect(mockShowToast).toHaveBeenCalledWith("確認コードを再送しました", "success");
    });

    async function tryResend(user: ReturnType<typeof userEvent.setup>) {
        await user.type(screen.getByPlaceholderText("you@example.com"), "u@example.com");
        await user.type(screen.getByLabelText("パスワード"), "Password1!");
        await user.click(screen.getByRole("button", { name: /^登録する$/ }));
        await waitFor(() => expect(mockResend).toHaveBeenCalledWith("stale-uuid"));
    }

    // **もう使えない控えは捨てる。** その UUID が確認済みのアカウントを
    // 指していると再送は毎回失敗し、捨てないと24時間の TTL が切れるまで
    // 同じ行き止まりを繰り返す
    it.each([
        ["確認済み扱い", "NotAuthorizedException"],
        ["居ないユーザー", "UserNotFoundException"],
        ["確認済み（User is already confirmed）", "InvalidParameterException"],
    ])("もう使えない控え（%s）は捨てる", async (_label, code) => {
        localStorageMock.setItem("jp_verify_u@example.com", JSON.stringify({ username: "stale-uuid", t: Date.now() }));
        mockSignUp.mockResolvedValue({ success: false, aliasExists: true });
        mockResend.mockResolvedValue({ success: false, error: "x", code });
        render(<SignupPage />);
        await tryResend(userEvent.setup());
        expect(localStorageMock.getItem("jp_verify_u@example.com"), "効かない控えが残る").toBeNull();
    });

    // **一時的な失敗で捨ててはいけない。** 捨てると確認画面に二度と
    // 戻れない（登録し直しても「すでに登録されています」で終わり、
    // 未確認なのでパスワード再設定も効かない）。元の形（24時間で TTL が
    // 切れて自然回復）より悪い
    it.each([
        ["回数制限", "LimitExceededException"],
        ["通信断など理由の分からない失敗", undefined],
    ])("一時的な失敗（%s）では控えを残す", async (_label, code) => {
        localStorageMock.setItem("jp_verify_u@example.com", JSON.stringify({ username: "stale-uuid", t: Date.now() }));
        mockSignUp.mockResolvedValue({ success: false, aliasExists: true });
        mockResend.mockResolvedValue({ success: false, error: "x", ...(code ? { code } : {}) });
        render(<SignupPage />);
        await tryResend(userEvent.setup());
        expect(localStorageMock.getItem("jp_verify_u@example.com"), "押し直す手がかりを捨てている").not.toBeNull();
    });

    it("AliasExistsException + 保存UUIDなし → エラー表示でverifyに遷移しない", async () => {
        mockSignUp.mockResolvedValue({ success: false, aliasExists: true });
        const user = userEvent.setup();
        render(<SignupPage />);

        await user.type(screen.getByPlaceholderText("you@example.com"), "noidea@example.com");
        await user.type(screen.getByLabelText("パスワード"), "Password1!");
        await user.click(screen.getByRole("button", { name: /^登録する$/ }));

        expect(await screen.findByText("このメールアドレスは登録済みです。")).toBeInTheDocument();
        expect(mockResend).not.toHaveBeenCalled();
        expect(screen.getByRole("heading", { name: "アカウント作成" })).toBeInTheDocument();
    });
});

// ──────────────────────────────────────────────────────────────
// 確認コード入力ステップ
// ──────────────────────────────────────────────────────────────
describe("SignupPage - 確認ステップ", () => {
    async function goToVerifyStep(user: ReturnType<typeof userEvent.setup>) {
        mockSignUp.mockResolvedValue({ success: true, username: "uuid-1234" });
        await user.type(screen.getByPlaceholderText("you@example.com"), "u@example.com");
        await user.type(screen.getByLabelText("パスワード"), "Password1!");
        await user.click(screen.getByRole("button", { name: /^登録する$/ }));
        await waitFor(() => {
            expect(screen.getByRole("heading", { name: "確認コードを入力" })).toBeInTheDocument();
        });
    }

    it("confirmSignUp 成功 → 完了ステップへ + UUIDがlocalStorageから消える", async () => {
        const user = userEvent.setup();
        render(<SignupPage />);
        await goToVerifyStep(user);

        mockConfirmSignUp.mockResolvedValue({ success: true });
        await user.type(screen.getByLabelText("確認コード"), "123456");

        await waitFor(() => {
            expect(screen.getByRole("heading", { name: "登録完了" })).toBeInTheDocument();
        });
        expect(mockConfirmSignUp).toHaveBeenCalledWith("uuid-1234", "123456", { platform: "web", from: "other" });
        expect(localStorageMock.getItem("jp_verify_u@example.com")).toBeNull();
        // **確認が済んだことをログイン画面に伝える。** `verified=1` を付ける
        // 箇所がリポジトリに1つも無く、あちらのバナーは死んだ画面だった
        // （テストが自前で `verified=1` を作っていたので気づけない）
        expect(screen.getByRole("link", { name: "ログインする" }))
            .toHaveAttribute("href", "/login?verified=1");
    });

    // **戻り先を登録の向こう側まで運ぶ。** 招待リンク（`/j?t=…`）で来た
    // 未登録の人は、ログイン画面の「新規登録」を押した時点で `next` を
    // 落としていた——登録を終えると必ず自分の空プロフィールに着地し、
    // 招待に戻る手段が履歴しか無かった
    it("next があれば、完了後のログインにも引き継ぐ", async () => {
        mockSearchParams = new URLSearchParams("next=%2Fj%3Ft%3Dabc");
        const user = userEvent.setup();
        render(<SignupPage />);
        await goToVerifyStep(user);

        mockConfirmSignUp.mockResolvedValue({ success: true });
        await user.type(screen.getByLabelText("確認コード"), "123456");

        await waitFor(() => expect(screen.getByRole("heading", { name: "登録完了" })).toBeInTheDocument());
        expect(screen.getByRole("link", { name: "ログインする" }))
            .toHaveAttribute("href", `/login?verified=1&next=${encodeURIComponent("/j?t=abc")}`);
    });

    // 外へ飛ばす値は捨てる（この画面が踏み台にならないように）
    it("外部のURLを next に入れられても引き継がない", async () => {
        mockSearchParams = new URLSearchParams("next=https%3A%2F%2Fevil.example%2Fx");
        render(<SignupPage />);
        expect(screen.getByRole("link", { name: "ログインに戻る" })).toHaveAttribute("href", "/login");
    });

    // `/login` は `nextPath ?? …` を見るのに、ここだけトップへ流していた
    it("既にログイン済みなら、next があるときはそこへ送る", async () => {
        mockSearchParams = new URLSearchParams("next=%2Fj%3Ft%3Dabc");
        mockAuthed.value = true;
        render(<SignupPage />);
        await waitFor(() => expect(mockReplace).toHaveBeenCalledWith("/j?t=abc"));
    });

    it("next があれば「すでにアカウントをお持ちの方」のリンクにも付ける", async () => {
        mockSearchParams = new URLSearchParams("next=%2Fj%3Ft%3Dabc");
        render(<SignupPage />);
        expect(screen.getByRole("link", { name: "ログインに戻る" }))
            .toHaveAttribute("href", `/login?next=${encodeURIComponent("/j?t=abc")}`);
    });

    it("確認コードが正しくない → エラーを表示し、ステップは変わらない", async () => {
        const user = userEvent.setup();
        render(<SignupPage />);
        await goToVerifyStep(user);

        mockConfirmSignUp.mockResolvedValue({
            success: false,
            error: "確認コードが違います。",
            code: "CodeMismatchException",
        });
        await user.type(screen.getByLabelText("確認コード"), "999999");

        expect(await screen.findByText("確認コードが違います。")).toBeInTheDocument();
        expect(screen.getByRole("heading", { name: "確認コードを入力" })).toBeInTheDocument();
    });

    it("6桁そろうと、押さなくても1回だけ確かめる。断られた同じ数字は自動では送り直さない", async () => {
        const user = userEvent.setup();
        render(<SignupPage />);
        await goToVerifyStep(user);
        mockConfirmSignUp.mockResolvedValue({ success: false, error: "確認コードが違います。", code: "CodeMismatchException" });
        const field = screen.getByLabelText("確認コード");
        await user.type(field, "12345");
        expect(mockConfirmSignUp).not.toHaveBeenCalled();
        await user.type(field, "6");
        await waitFor(() => expect(mockConfirmSignUp).toHaveBeenCalledTimes(1));
        await screen.findByRole("alert");
        await user.type(field, "{Backspace}6");
        expect(field).toHaveValue("123456");
        expect(mockConfirmSignUp).toHaveBeenCalledTimes(1);
        // もう一度確かめたい人にはボタンがある
        await user.click(screen.getByRole("button", { name: "登録を完了する" }));
        await waitFor(() => expect(mockConfirmSignUp).toHaveBeenCalledTimes(2));
    });

    it("6つの箱に1桁ずつ出し、コードの段には写真の帯を置かない", async () => {
        const user = userEvent.setup();
        render(<SignupPage />);
        await goToVerifyStep(user);
        await user.type(screen.getByLabelText("確認コード"), "482");
        const boxes = Array.from(document.querySelectorAll("[data-code-box]"));
        expect(boxes.map((b) => b.textContent)).toEqual(["4", "8", "2", "", "", ""]);
        expect(screen.queryByTestId("login-photo-collage")).toBeNull();
    });

    it("「メールアドレスを変える」で登録の欄に戻り、メールの欄から直せる", async () => {
        const user = userEvent.setup();
        render(<SignupPage />);
        await goToVerifyStep(user);
        await user.click(screen.getByRole("button", { name: "メールアドレスを変える" }));
        const mail = await screen.findByLabelText("メールアドレス");
        expect(mail).toHaveValue("u@example.com");
        await waitFor(() => expect(mail).toHaveFocus());
    });

    it("登録ボタンはコードが6文字未満では無効", async () => {
        const user = userEvent.setup();
        render(<SignupPage />);
        await goToVerifyStep(user);

        mockConfirmSignUp.mockResolvedValue({ success: false, error: "確認コードが違います。", code: "CodeMismatchException" });
        const submitBtn = screen.getByRole("button", { name: /登録を完了する/ });
        expect(submitBtn).toBeDisabled();
        await user.type(screen.getByLabelText("確認コード"), "12345");
        expect(submitBtn).toBeDisabled();
        await user.type(screen.getByLabelText("確認コード"), "6");
        await screen.findByRole("alert");
        expect(submitBtn).not.toBeDisabled();
    });

    it("送ってすぐは、送り直しのボタンの代わりに残りの秒を出す", async () => {
        const user = userEvent.setup();
        render(<SignupPage />);
        await goToVerifyStep(user);

        // 登録直後はクールダウン60秒
        expect(screen.getByText(/^\d+秒後に送り直せます$/)).toBeInTheDocument();
        expect(screen.queryByRole("button", { name: "コードを送り直す" })).toBeNull();
    });
});

// ──────────────────────────────────────────────────────────────
// URLパラメータ復元
// ──────────────────────────────────────────────────────────────
describe("SignupPage - URLパラメータ復元", () => {
    it("?email=... があってlocalStorageに保存UUIDあり → verifyステップで起動", async () => {
        localStorageMock.setItem(
            "jp_verify_resume@example.com",
            JSON.stringify({ username: "resumed-uuid", t: Date.now() }),
        );
        window.history.replaceState({}, "", "/signup?email=resume@example.com");

        await act(async () => { render(<SignupPage />); });

        await waitFor(() => {
            expect(screen.getByRole("heading", { name: "確認コードを入力" })).toBeInTheDocument();
        });
        expect(screen.getByText("resume@example.com").closest("p")).toHaveTextContent("resume@example.com に6桁のコードを送りました");
    });

    it("?email=... があってlocalStorageに保存UUIDなし → emailプレフィル + 登録ステップ", async () => {
        window.history.replaceState({}, "", "/signup?email=fresh@example.com");
        await act(async () => { render(<SignupPage />); });

        await waitFor(() => {
            const emailInput = screen.getByPlaceholderText("you@example.com") as HTMLInputElement;
            expect(emailInput.value).toBe("fresh@example.com");
        });
        expect(screen.getByRole("heading", { name: "アカウント作成" })).toBeInTheDocument();
    });

    it("保存UUIDの有効期限切れ（24時間以上前）→ verifyステップにはならない", async () => {
        const oldT = Date.now() - 25 * 60 * 60 * 1000; // 25時間前
        localStorageMock.setItem(
            "jp_verify_expired@example.com",
            JSON.stringify({ username: "expired-uuid", t: oldT }),
        );
        window.history.replaceState({}, "", "/signup?email=expired@example.com");
        await act(async () => { render(<SignupPage />); });

        await waitFor(() => {
            const emailInput = screen.getByPlaceholderText("you@example.com") as HTMLInputElement;
            expect(emailInput.value).toBe("expired@example.com");
        });
        expect(screen.getByRole("heading", { name: "アカウント作成" })).toBeInTheDocument();
        // 期限切れUUIDは削除されている
        expect(localStorageMock.getItem("jp_verify_expired@example.com")).toBeNull();
    });
});

// ──────────────────────────────────────────────────────────────
// 登録までの数え方（journey.photo-ios#432 の 5・2026-10-31）
// ──────────────────────────────────────────────────────────────
describe("SignupPage - 登録の数え方", () => {
    const gtag = vi.fn();
    beforeEach(() => {
        gtag.mockReset();
        (window as unknown as { gtag?: unknown }).gtag = gtag;
    });

    async function confirm(user: ReturnType<typeof userEvent.setup>, result: object) {
        mockSignUp.mockResolvedValue({ success: true, username: "uuid-1234" });
        await user.type(screen.getByPlaceholderText("you@example.com"), "u@example.com");
        await user.type(screen.getByLabelText("パスワード"), "Password1!");
        await user.click(screen.getByRole("button", { name: /^登録する$/ }));
        await waitFor(() => expect(screen.getByRole("heading", { name: "確認コードを入力" })).toBeInTheDocument());
        mockConfirmSignUp.mockResolvedValue(result);
        await user.type(screen.getByLabelText("確認コード"), "123456");
        await waitFor(() => expect(screen.getByRole("heading", { name: "登録完了" })).toBeInTheDocument());
    }

    it("「行きたい」から来た（via=wish）→ サーバーにも GA4 にも from=wish を渡す", async () => {
        mockSearchParams = new URLSearchParams("next=%2Fspots%2Fhanauma-bay&via=wish");
        const user = userEvent.setup();
        render(<SignupPage />);
        await confirm(user, { success: true });
        expect(mockConfirmSignUp).toHaveBeenCalledWith("uuid-1234", "123456", { platform: "web", from: "wish" });
        expect(gtag).toHaveBeenCalledWith("event", "sign_up", expect.objectContaining({ method: "email", from: "wish" }));
    });

    // next が撮影スポットでも、「行きたい」の印が無ければ other（コメント欄のログインなども同じ next を付ける）
    it("via が無ければ from=other（next だけでは決めない）", async () => {
        mockSearchParams = new URLSearchParams("next=%2Fspots%2Fhanauma-bay");
        const user = userEvent.setup();
        render(<SignupPage />);
        await confirm(user, { success: true });
        expect(gtag).toHaveBeenCalledWith("event", "sign_up", expect.objectContaining({ method: "email", from: "other" }));
    });

    it("もう確認済みだった回は sign_up を送らない（同じ人を二度数えない）", async () => {
        const user = userEvent.setup();
        render(<SignupPage />);
        await confirm(user, { success: true, alreadyConfirmed: true });
        expect(gtag.mock.calls.filter((c) => c[1] === "sign_up")).toEqual([]);
    });

    it("送るのは method と from だけ（メールも uid も入れない）", async () => {
        mockSearchParams = new URLSearchParams("via=wish");
        const user = userEvent.setup();
        render(<SignupPage />);
        await confirm(user, { success: true });
        const sent = JSON.stringify(gtag.mock.calls);
        expect(sent).not.toContain("u@example.com");
        expect(sent).not.toContain("uuid-1234");
    });

    // ログイン画面の「確認コードを入力、再送する」は via を付けずに戻ってくる
    it("控えから確認に戻った回は、控えた from を使う", async () => {
        localStorageMock.setItem(
            "jp_verify_resume@example.com",
            JSON.stringify({ username: "resumed-uuid", t: Date.now(), from: "wish" }),
        );
        window.history.replaceState({}, "", "/signup?email=resume@example.com");
        const user = userEvent.setup();
        await act(async () => { render(<SignupPage />); });
        await waitFor(() => expect(screen.getByRole("heading", { name: "確認コードを入力" })).toBeInTheDocument());
        mockConfirmSignUp.mockResolvedValue({ success: true });
        await user.type(screen.getByLabelText("確認コード"), "123456");
        await waitFor(() => expect(mockConfirmSignUp).toHaveBeenCalledWith("resumed-uuid", "123456", { platform: "web", from: "wish" }));
    });

    it("登録のときに from を控える", async () => {
        mockSearchParams = new URLSearchParams("via=wish");
        const user = userEvent.setup();
        render(<SignupPage />);
        mockSignUp.mockResolvedValue({ success: true, username: "uuid-1234" });
        await user.type(screen.getByPlaceholderText("you@example.com"), "u@example.com");
        await user.type(screen.getByLabelText("パスワード"), "Password1!");
        await user.click(screen.getByRole("button", { name: /^登録する$/ }));
        await waitFor(() => expect(screen.getByRole("heading", { name: "確認コードを入力" })).toBeInTheDocument());
        expect(JSON.parse(localStorageMock.getItem("jp_verify_u@example.com")!).from).toBe("wish");
    });
});

// 2026-11-04: ログインと同じ形（iOS `SignInView` の `.signUp`）
describe("新規登録: iOS の形", () => {
    it("写真の帯の下に直に置き（本文は上から 142）、iOS の一文を出す", () => {
        render(<SignupPage />);
        const content = screen.getByTestId("signup-content");
        expect(content.closest("main")!.className).toMatch(/pt-\[clamp\(96px/);
        expect(screen.getByTestId("login-photo-collage")).toBeInTheDocument();
        expect(screen.getByText("写真から、次の旅が始まる。")).toBeInTheDocument();
    });

    it("パスワードの決まりは、打つたびに満たした物へ印が付く", async () => {
        const user = userEvent.setup();
        render(<SignupPage />);
        const met = () => Array.from(document.querySelectorAll("#signup-password-rule li")).map((li) => li.getAttribute("data-met"));
        expect(met()).toEqual(["false", "false", "false", "false", "false"]);
        await user.type(screen.getByLabelText("パスワード"), "Ab1");
        expect(met()).toEqual(["false", "true", "true", "true", "false"]);
        await user.type(screen.getByLabelText("パスワード"), "cdef!");
        expect(met()).toEqual(["true", "true", "true", "true", "true"]);
    });

    it("欄の順は メールアドレス → パスワード（iOS と同じ2つ）", () => {
        const { container } = render(<SignupPage />);
        const ids = Array.from(container.querySelectorAll("input")).map((i) => i.id);
        expect(ids).toEqual(["signup-email", "signup-password"]);
    });

    it("主ボタンは白の「登録する」、2番手は「ログインに戻る」", () => {
        render(<SignupPage />);
        expect(screen.getByRole("button", { name: "登録する" }).className).toMatch(/\bbg-white\b/);
        expect(screen.getByRole("link", { name: "ログインに戻る" })).toBeInTheDocument();
    });
});

// ──────────────────────────────────────────────────────────────
// 登録の漏斗（2026-11-04）: view_signup → signup_start → signup_error / sign_up
// ──────────────────────────────────────────────────────────────
describe("SignupPage - 登録の漏斗", () => {
    const gtag = vi.fn();
    const sent = (name: string) => gtag.mock.calls.filter((c) => c[1] === name).map((c) => c[2]);
    beforeEach(() => {
        gtag.mockReset();
        sessionStorage.clear();
        (window as unknown as { gtag?: unknown }).gtag = gtag;
    });

    it("画面を見たら view_signup を1回（from を添える）", () => {
        mockSearchParams = new URLSearchParams("via=wish");
        render(<SignupPage />);
        expect(sent("view_signup")).toEqual([expect.objectContaining({ from: "wish" })]);
    });

    it("ログイン済み（すぐ送り返す）なら view_signup は送らない", () => {
        mockAuthed.value = true;
        render(<SignupPage />);
        expect(sent("view_signup")).toEqual([]);
    });

    it("signup_start は初めて欄が変わったときの1回だけ", async () => {
        const user = userEvent.setup();
        render(<SignupPage />);
        expect(sent("signup_start")).toEqual([]);
        await user.type(screen.getByPlaceholderText("you@example.com"), "ab");
        await user.type(screen.getByLabelText("パスワード"), "x");
        expect(sent("signup_start")).toEqual([expect.objectContaining({ from: "other" })]);
    });


    it("signUp が断られた → Cognito の例外名から理由を分ける", async () => {
        mockSignUp.mockResolvedValue({ success: false, error: "パスワードは…", code: "InvalidPasswordException" });
        const user = userEvent.setup();
        render(<SignupPage />);
        await user.type(screen.getByPlaceholderText("you@example.com"), "u@example.com");
        await user.type(screen.getByLabelText("パスワード"), "Password1!");
        await user.click(screen.getByRole("button", { name: /^登録する$/ }));
        await waitFor(() => expect(sent("signup_error")).toHaveLength(1));
        expect(sent("signup_error")[0]).toEqual(expect.objectContaining({ step: "form", reason: "password_rule" }));
    });

    it("確認コードが違う → signup_error confirm/code_mismatch", async () => {
        mockSignUp.mockResolvedValue({ success: true, username: "uuid-1234" });
        mockConfirmSignUp.mockResolvedValue({ success: false, error: "確認コードが違います。", code: "CodeMismatchException" });
        const user = userEvent.setup();
        render(<SignupPage />);
        await user.type(screen.getByPlaceholderText("you@example.com"), "u@example.com");
        await user.type(screen.getByLabelText("パスワード"), "Password1!");
        await user.click(screen.getByRole("button", { name: /^登録する$/ }));
        await waitFor(() => expect(screen.getByRole("heading", { name: "確認コードを入力" })).toBeInTheDocument());
        await user.type(screen.getByLabelText("確認コード"), "000000");
        await waitFor(() => expect(sent("signup_error")).toHaveLength(1));
        expect(sent("signup_error")[0]).toEqual(expect.objectContaining({ step: "confirm", reason: "code_mismatch" }));
        expect(sent("sign_up")).toEqual([]);
    });

    it("最初に着地した頁の種類が、漏斗のイベントに付く", async () => {
        sessionStorage.setItem("jp_landing_type", "learn");
        render(<SignupPage />);
        expect(sent("view_signup")[0]).toEqual(expect.objectContaining({ landing_type: "learn" }));
    });
});

// ──────────────────────────────────────────────────────────────
// 失敗したとき（板 Auth_signup_sp_error、Auth_signup_sp_code・2026-12-27）
// ふだんの画面は変えない。失敗の文は、直す欄のすぐ下か、押したボタンのすぐ上に出す
// ──────────────────────────────────────────────────────────────
describe("SignupPage - 失敗の文と置き場所", () => {
    const press = async (email = "u@example.com", pw = "Password1!") => {
        const user = userEvent.setup();
        render(<SignupPage />);
        await user.type(screen.getByLabelText("メールアドレス"), email);
        await user.type(screen.getByLabelText("パスワード"), pw);
        await user.click(screen.getByRole("button", { name: /^登録する$/ }));
        return user;
    };
    /** 控えから確認コードの段を開く（送り直しの待ち時間なし） */
    const openCode = (query = "") => {
        localStorageMock.setItem("jp_verify_u@example.com", JSON.stringify({ username: "uuid-1", t: Date.now() }));
        window.history.replaceState({}, "", `/signup?email=u%40example.com${query}`);
        render(<SignupPage />);
        return userEvent.setup();
    };
    /** 6桁そろうと自動で確かめる */
    const confirm = async (user: ReturnType<typeof userEvent.setup>, code = "482951") => {
        await user.type(screen.getByLabelText("確認コード"), code);
    };
    const comesBefore = (a: Element, b: Element) => !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
    const describedBy = (el: Element) => (el.getAttribute("aria-describedby") ?? "").split(" ").map((id) => document.getElementById(id)?.textContent ?? `${id} が無い`).join(" ");

    it("メールアドレスの形と、パスワードの文字の種類を、送る前にそれぞれの欄の下で言い、最初の欄へ移る", async () => {
        await press("minato.example.com", "journeyphoto");
        const [mail, pw] = [screen.getByLabelText("メールアドレス"), screen.getByLabelText("パスワード")];
        expect(describedBy(mail)).toBe("メールアドレスの形が正しくありません。");
        expect(describedBy(pw)).toContain("英大文字、数字、記号が足りません。");
        expect(describedBy(pw), "決まりの文が消えた").toContain("8文字以上");
        expect(mail).toHaveAttribute("aria-invalid", "true");
        expect(comesBefore(screen.getByText("メールアドレスの形が正しくありません。"), pw), "メールの誤りがパスワードの欄より下にある").toBe(true);
        expect(mail).toHaveFocus();
        expect(mockSignUp).not.toHaveBeenCalled();
    });

    it("入れ直したら、その欄の赤い枠と文だけ消す", async () => {
        const user = await press("minato.example.com", "short");
        await user.type(screen.getByLabelText("メールアドレス"), "x");
        expect(screen.queryByText("メールアドレスの形が正しくありません。")).toBeNull();
        expect(screen.getByLabelText("メールアドレス")).not.toHaveAttribute("aria-invalid");
        expect(screen.getByText("パスワードが短すぎます。")).toBeInTheDocument();
    });

    it("登録済みなら、メールの欄の下で言い、すぐ下から戻り先つきでログインへ行ける", async () => {
        mockSearchParams = new URLSearchParams("next=%2Fj%3Ft%3Dabc");
        mockSignUp.mockResolvedValue({ success: false, aliasExists: true, code: "UsernameExistsException" });
        await press();
        const link = await screen.findByRole("link", { name: "ログインする" });
        expect(link).toHaveAttribute("href", `/login?next=${encodeURIComponent("/j?t=abc")}`);
        expect(describedBy(screen.getByLabelText("メールアドレス"))).toContain("ログインの画面で決め直せます。");
        expect(comesBefore(link, screen.getByLabelText("パスワード"))).toBe(true);
        // 送っている間は欄が `disabled` なので、終わってから移る
        await waitFor(() => expect(screen.getByLabelText("メールアドレス")).toHaveFocus());
    });

    // 確認の途中の人に「登録済み」と言うと、ログインへ行って「確認が済んでいない」で戻される
    it.each([
        ["通信", "NetworkError", "確認コードを送り直せませんでした。"],
        ["回数の上限", "LimitExceededException", "送り直しの回数の上限に達しました。"],
    ])("確認の途中の人への送り直しが%sで失敗したら、登録済みとは言わない", async (_l, code, message) => {
        localStorageMock.setItem("jp_verify_u@example.com", JSON.stringify({ username: "uuid-1", t: Date.now() }));
        mockSignUp.mockResolvedValue({ success: false, aliasExists: true });
        mockResend.mockResolvedValue({ success: false, error: "x", code });
        await press();
        expect(await screen.findByText(message)).toBeInTheDocument();
        expect(screen.getByText(/もう一度「登録する」を押してください。/)).toBeInTheDocument();
        expect(screen.queryByText("このメールアドレスは登録済みです。")).toBeNull();
    });

    it("通信の失敗は、入れた内容が残っていることと、もう一度押すボタンを、そのボタンのすぐ上で言う", async () => {
        mockSignUp.mockResolvedValue({ success: false, error: "x", code: "NetworkError" });
        await press();
        const alert = await screen.findByRole("alert");
        expect(alert.textContent).toBe("登録できませんでした。入れた内容は残っています。通信を確かめて、もう一度「登録する」を押してください。");
        expect(alert.nextElementSibling).toBe(screen.getByRole("button", { name: "登録する" }));
        expect(screen.getByLabelText("メールアドレス")).toHaveValue("u@example.com");
        expect(screen.getByLabelText("パスワード")).toHaveValue("Password1!");
        expect(screen.getByLabelText("メールアドレス"), "通信の失敗で欄を赤くしている").not.toHaveAttribute("aria-invalid");
    });

    it("圏外と分かるときだけ、電波のことを言う", async () => {
        const onLine = vi.spyOn(window.navigator, "onLine", "get").mockReturnValue(false);
        mockSignUp.mockResolvedValue({ success: false, error: "x", code: "NetworkError" });
        await press();
        expect(await screen.findByText("電波が届いていません。")).toBeInTheDocument();
        onLine.mockRestore();
    });

    it("コードの違いと期限切れを、欄の下で言い分ける。入れた数字は残す", async () => {
        const user = openCode();
        mockConfirmSignUp.mockResolvedValueOnce({ success: false, error: "確認コードが違います。", code: "CodeMismatchException" });
        await confirm(user);
        const field = screen.getByLabelText("確認コード");
        await waitFor(() => expect(describedBy(field)).toBe("確認コードが違います。"));
        expect(field).toHaveValue("482951");
        mockConfirmSignUp.mockResolvedValueOnce({ success: false, error: "確認コードの期限が切れています。", code: "ExpiredCodeException" });
        await user.click(screen.getByRole("button", { name: "登録を完了する" }));
        await waitFor(() => expect(describedBy(field)).toBe("確認コードの期限が切れています。\n「コードを送り直す」を押してください。"));
        await waitFor(() => expect(field).toHaveFocus());
    });

    it("送り直しを待っている間の期限切れは、まだ無いボタンの名前を言わない", async () => {
        mockSignUp.mockResolvedValue({ success: true, username: "uuid-1" });
        const user = await press();
        await screen.findByLabelText("確認コード");
        mockConfirmSignUp.mockResolvedValue({ success: false, error: "確認コードの期限が切れています。", code: "ExpiredCodeException" });
        await confirm(user);
        await waitFor(() => expect(describedBy(screen.getByLabelText("確認コード"))).toBe("確認コードの期限が切れています。\nいちばん新しいメールの数字を入れてください。"));
    });

    it("数字でない字は入らず、全角の数字は半角にして送る", async () => {
        const user = openCode();
        await confirm(user, "12345a");
        expect(screen.getByLabelText("確認コード")).toHaveValue("12345");
        expect(screen.getByRole("button", { name: "登録を完了する" })).toBeDisabled();
        expect(mockConfirmSignUp).not.toHaveBeenCalled();
        await user.clear(screen.getByLabelText("確認コード"));
        mockConfirmSignUp.mockResolvedValue({ success: true });
        await confirm(user, "４８２９５１");
        await waitFor(() => expect(mockConfirmSignUp).toHaveBeenCalledWith("uuid-1", "482951", expect.anything()));
    });

    // 欄に `maxLength` があると、貼った時点で「482 95」に切られ、正しいコードが通らない
    it.each(["482 951", " 482951", "４８２　９５１"])("空白の入ったコード（%s）を貼っても、6桁がそろって届く", async (pasted) => {
        const user = openCode();
        mockConfirmSignUp.mockResolvedValue({ success: true });
        await user.click(screen.getByLabelText("確認コード"));
        await user.paste(pasted);
        await waitFor(() => expect(mockConfirmSignUp).toHaveBeenCalledWith("uuid-1", "482951", expect.anything()));
    });

    it("確認のときに登録済みと分かったら、「ログインする」を主にして、完了のボタンは線にする", async () => {
        const user = openCode();
        const before = screen.getByRole("button", { name: "登録を完了する" }).className;
        mockConfirmSignUp.mockResolvedValue({ success: false, error: "x", code: "AliasExistsException" });
        await confirm(user);
        const link = await screen.findByRole("link", { name: "ログインする" });
        const button = screen.getByRole("button", { name: "登録を完了する" });
        expect(link.nextElementSibling).toBe(button);
        expect(before).toMatch(/\bbg-accent-fill\b/);
        expect(button.className).not.toMatch(/\bbg-accent-fill\b/);
    });

    it("送り直しの失敗は、「コードを送り直す」のすぐ下に出す", async () => {
        const user = openCode();
        mockResend.mockResolvedValue({ success: false, error: "x", code: "LimitExceededException" });
        const button = screen.getByRole("button", { name: "コードを送り直す" });
        await user.click(button);
        const alert = await screen.findByRole("alert");
        expect(alert.textContent).toBe("送り直しの回数の上限に達しました。時間をおいてから、もう一度「コードを送り直す」を押してください。");
        expect(comesBefore(button, alert)).toBe(true);
    });

    it("もう確認が済んでいる控えでは、押し直しを勧めずにログインへ案内する", async () => {
        const user = openCode();
        mockResend.mockResolvedValue({ success: false, error: "x", code: "InvalidParameterException" });
        await user.click(screen.getByRole("button", { name: "コードを送り直す" }));
        expect((await screen.findByRole("alert")).textContent).toContain("確認がもう済んでいることがあります。");
        expect(screen.getByRole("link", { name: "ログインする" })).toHaveAttribute("href", "/login");
    });

    // 送っている間ボタンは `disabled` になり、選択が外れる。戻さないと、キーボードの人は頁の先頭からたどり直しになる
    it("欄のせいではない失敗のあとは、もう一度押すボタンへ選択を戻す", async () => {
        // jsdom は `disabled` にしても選択を外さないので、ブラウザと同じ形にする
        const blurred = (code: string) => async () => { (document.activeElement as HTMLElement | null)?.blur(); return { success: false, error: "x", code }; };
        const user = openCode();
        mockConfirmSignUp.mockImplementation(blurred("NetworkError"));
        await confirm(user);
        await waitFor(() => expect(screen.getByRole("button", { name: "登録を完了する" })).toHaveFocus());
        mockResend.mockImplementation(blurred("LimitExceededException"));
        await user.click(screen.getByRole("button", { name: "コードを送り直す" }));
        await waitFor(() => expect(screen.getByRole("button", { name: "コードを送り直す" })).toHaveFocus());
    });

    it("「メールアドレスを変える」と、送り直しの成功で、前の失敗を消す", async () => {
        const user = openCode();
        mockConfirmSignUp.mockResolvedValue({ success: false, error: "確認コードが違います。", code: "CodeMismatchException" });
        await confirm(user);
        await screen.findByRole("alert");
        mockResend.mockResolvedValue({ success: true });
        await user.click(screen.getByRole("button", { name: "コードを送り直す" }));
        await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
        expect(screen.getByLabelText("確認コード"), "前のコードはもう使えない").toHaveValue("");
        await confirm(user);
        await screen.findByRole("alert");
        await user.click(screen.getByRole("button", { name: "メールアドレスを変える" }));
        expect(screen.queryByRole("alert")).toBeNull();
    });
});

// 2026-11-09: 登録すると何ができるか（1行）。登録の入力のステップにだけ出す
describe("SignupPage - 便益の1行", () => {
    it("登録の画面に出る", () => {
        render(<SignupPage />);
        expect(screen.getByTestId("signup-benefit").textContent)
            .toBe("登録すると、いいね、フォロー、コメント、保存、投稿ができるようになります。");
    });
});

// ──────────────────────────────────────────────────────────────
// 「行きたい」から来た回（2026-11-24・札 journey.photo-ios#432）
// ──────────────────────────────────────────────────────────────
describe("SignupPage - 行きたいから登録へ", () => {
    const next = "/spots/fushimi-inari-taisha";
    // 未ログインで「行きたい」を押すと、端末の控えに入る（`lib/utils/guestSpots.ts`・2026-12-16）
    const mark = (over: object = {}) => localStorage.setItem("jp.guestSpots", JSON.stringify([{
        k: "SPOT-fushimi-inari-taisha",
        name: "伏見稲荷大社", image: "/images/spots/fushimi.jpg", place: "京都府 京都市伏見区", ...over,
    }]));
    beforeEach(() => { localStorage.clear(); });

    async function register(user: ReturnType<typeof userEvent.setup>, label: RegExp) {
        mockSignUp.mockResolvedValue({ success: true, username: "uuid-w" });
        await user.type(screen.getByPlaceholderText("you@example.com"), "w@example.com");
        await user.type(screen.getByLabelText("パスワード"), "Password1!");
        await user.click(screen.getByRole("button", { name: label }));
        await waitFor(() => expect(screen.getByRole("heading", { name: "確認コードを入力" })).toBeInTheDocument());
    }

    it("押したスポットを上に載せ、主ボタンは真鍮の「登録して保存」、ログインは戻り先つき", async () => {
        mark();
        mockSearchParams = new URLSearchParams(`next=${encodeURIComponent(next)}&via=wish`);
        render(<SignupPage />);
        const box = await screen.findByTestId("signup-wish");
        expect(box.textContent).toContain("伏見稲荷大社");
        expect(box.textContent).toContain("京都府 京都市伏見区");
        // 絵はほかの画面と同じく publicImageUrl を通す（サイトの道はサイトの URL に）
        expect(box.querySelector("img")!.getAttribute("src")).toMatch(/^https?:\/\/[^/]+\/images\/spots\/fushimi\.jpg$/);
        expect(screen.getByText("登録して、行きたい場所に残す")).toBeInTheDocument();
        const btn = screen.getByRole("button", { name: "登録して保存" });
        expect(btn.className).toMatch(/\bbg-accent-fill\b/);
        expect(btn.className).not.toMatch(/\bbg-white\b/);
        expect(screen.getByRole("link", { name: "アカウントがある人はログイン" }))
            .toHaveAttribute("href", `/login?next=${encodeURIComponent(next)}`);
    });

    // 主ボタンが最初の画面で見えること（寸法は scripts/e2e-smoke.mjs の runSignupFoldChecks が 375×667・390×844 で測る）。
    // ここでは、その形（写真の帯とワードマークを置かず、上を詰める）を固定する
    it("行きたいから来た回は写真の帯を置かず上を詰める。ロゴと副題は小さい形で残す（2026-11-25 owner「サブタイトルも消えるの嫌だ」）", async () => {
        mark();
        mockSearchParams = new URLSearchParams(`next=${encodeURIComponent(next)}&via=wish`);
        render(<SignupPage />);
        await screen.findByTestId("signup-wish");
        expect(screen.getByTestId("signup-main").className).toMatch(/\bpt-3\b/);
        expect(screen.getByTestId("signup-main").className).not.toMatch(/pt-\[clamp\(96px/);
        expect(screen.queryByTestId("login-photo-collage")).toBeNull();
        expect(screen.getByText("写真から、次の旅が始まる。")).toBeInTheDocument();
    });

    it("載せるのは「行きたい」から来て、端末に入っているときだけ", async () => {
        // 端末に何も無い
        mockSearchParams = new URLSearchParams(`next=${encodeURIComponent(next)}&via=wish`);
        const { unmount } = render(<SignupPage />);
        await act(async () => {});
        expect(screen.queryByTestId("signup-wish")).toBeNull();
        expect(screen.getByRole("button", { name: "登録する" })).toBeInTheDocument();
        unmount();
        // 端末にあっても、「行きたい」から来ていない
        mark();
        mockSearchParams = new URLSearchParams(`next=${encodeURIComponent(next)}`);
        render(<SignupPage />);
        await act(async () => {});
        expect(screen.queryByTestId("signup-wish")).toBeNull();
    });

    it("絵は自分のサイトの道か https だけ（javascript: などは出さない）", async () => {
        mark({ image: "javascript:alert(1)" });
        mockSearchParams = new URLSearchParams(`next=${encodeURIComponent(next)}&via=wish`);
        render(<SignupPage />);
        const box = await screen.findByTestId("signup-wish");
        expect(box.querySelector("img")).toBeNull();
    });

    it("確認コードが通ったら、打ったパスワードでそのままログインし、戻り先へ（完了の画面と2回目の入力を出さない）", async () => {
        mark();
        mockSearchParams = new URLSearchParams(`next=${encodeURIComponent(next)}&via=wish`);
        mockLogin.mockImplementation(async () => { mockAuthed.value = true; return { success: true, userId: "u1" }; });
        const user = userEvent.setup();
        const { rerender } = render(<SignupPage />);
        await screen.findByTestId("signup-wish");
        await register(user, /^登録して保存$/);
        expect(screen.getByTestId("signup-wish").textContent).toContain("確かめたら、行きたい場所がアカウントに移ります");
        mockConfirmSignUp.mockResolvedValue({ success: true });
        await user.type(screen.getByLabelText("確認コード"), "123456");
        await waitFor(() => expect(mockLogin).toHaveBeenCalledWith("w@example.com", "Password1!"));
        rerender(<SignupPage />);
        await waitFor(() => expect(mockReplace).toHaveBeenCalledWith(next));
        expect(screen.queryByRole("heading", { name: "登録完了" })).toBeNull();
    });

    it("そのままのログインが通らなければ、今までどおり完了の画面（ログインへ）", async () => {
        const user = userEvent.setup();
        render(<SignupPage />);
        await register(user, /^登録する$/);
        mockConfirmSignUp.mockResolvedValue({ success: true });
        await user.type(screen.getByLabelText("確認コード"), "123456");
        await waitFor(() => expect(screen.getByRole("heading", { name: "登録完了" })).toBeInTheDocument());
        expect(mockLogin).toHaveBeenCalledTimes(1);
    });
});
