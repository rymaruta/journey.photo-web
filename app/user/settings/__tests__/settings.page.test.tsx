import React from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

/**
 * 設定（⑫）の骨格。
 *
 * ここで固定するのは**「何を置いて、何を置かなかったか」**——owner の
 * 指示「デザインだけ完成して操作できない画面は作らない」を、文章ではなく
 * テストで持つ。iOS・モックには在るが Web に実装の無い節（広告・プッシュ通知・
 * データとストレージ・アプリについて）を**うっかり足し戻さない**ための
 * 見張りでもある。
 */

const mockShowToast = vi.fn();
const mockReplace = vi.hoisted(() => vi.fn());
const mockAuth = vi.hoisted(() => ({ value: { isAuthenticated: true, loading: false, deleteAccount: vi.fn() } as Record<string, unknown> }));
const mockLogout = vi.hoisted(() => vi.fn());
const mockUserFetch = vi.hoisted(() => vi.fn());

// ブロック一覧・親しい友達は別のテストが見る。**設定の中に描かれたら分かる印**を出す
vi.mock("../BlockedUsers", () => ({ default: () => <div data-testid="blocked-list-inline" /> }));
vi.mock("../CloseFriends", () => ({ default: () => <div data-testid="close-friends-inline" /> }));
// プライバシーの節（Google などの検索に出さない）は `SearchHiddenSetting.test.tsx` が見る。ここでは置き場所だけ（印を出す）
vi.mock("../SearchHiddenSetting", () => ({ default: () => <div data-testid="search-hidden-inline" /> }));
vi.mock("../../../components/DeleteAccountModal", () => ({
    default: ({ isOpen, onConfirm, onRelogin, failure }: { isOpen: boolean; onConfirm: () => void; onRelogin: () => void; failure: string | null }) => (isOpen ? (
        <div data-testid="delete-modal-open">
            <button data-testid="delete-modal-confirm" onClick={onConfirm} /><button data-testid="delete-modal-relogin" onClick={onRelogin} />
            <p>{`failure:${failure}`}</p>
        </div>
    ) : null),
}));
vi.mock("../../../../lib/utils/api", async (importActual) => ({
    ...(await importActual<typeof import("../../../../lib/utils/api")>()),
    userFetch: (...a: unknown[]) => mockUserFetch(...a),
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: mockReplace }) }));
vi.mock("../../../auth/context", () => ({ useAuth: () => ({ logout: mockLogout, ...mockAuth.value }) }));
vi.mock("../../../i18n/context", () => ({ useLocale: () => ({ locale: "ja" }) }));
vi.mock("../../../../lib/hooks/useToast", () => ({ useToast: () => ({ showToast: mockShowToast }) }));
vi.mock("../../../../lib/auth/cognito", async (importActual) => ({
    ...(await importActual<typeof import("../../../../lib/auth/cognito")>()),
    getCurrentEmail: async () => "me@example.com",
}));

/** 本番の `deploy.yml` が直書きで渡している宛先（`publicEnvWiring.test.ts` が見張る） */
const CONTACT = "journey.photo.official@gmail.com";

beforeEach(() => {
    mockShowToast.mockReset();
    mockReplace.mockReset();
    mockLogout.mockReset().mockResolvedValue(undefined);
    mockUserFetch.mockReset().mockResolvedValue({ ok: true, status: 200, json: async () => ({ userId: "me", displayName: "みなと", username: "minato", pro: true }) });
    mockAuth.value = { isAuthenticated: true, loading: false, deleteAccount: vi.fn() };
    vi.resetModules();
});
afterEach(() => { vi.unstubAllEnvs(); });

/**
 * `siteConfig` はモジュール読み込み時に env を読むので、**先に差してから
 * import する**（`app/privacy/__tests__/page.contact.test.tsx` と同じ形）。
 */
async function renderSettings(contactEmail = CONTACT) {
    vi.stubEnv("NEXT_PUBLIC_CONTACT_EMAIL", contactEmail);
    const SettingsPage = (await import("../page")).default;
    render(<SettingsPage />);
}

const open = async (contactEmail = CONTACT) => {
    await renderSettings(contactEmail);
    await screen.findByRole("heading", { name: "設定" });
};

describe("設定の骨格（板 Settings・2026-12-26）", () => {
    it("名前の無い人の呼び名は、公開プロフィールと同じ「ユーザー」", async () => {
        mockUserFetch.mockResolvedValue({ ok: true, status: 200, json: async () => ({ userId: "me", username: "minato" }) });
        await open();
        expect(await screen.findByText("@minato")).toBeInTheDocument();
        expect(screen.getByTestId("settings-me")).toHaveTextContent("ユーザー");
    });

    it("後から足された「通知」の節にも、左の一覧の印が付く", async () => {
        localStorage.clear();
        const seen: string[] = [];
        vi.stubGlobal("IntersectionObserver", class { observe(el: Element) { seen.push(el.id); } unobserve() {} disconnect() {} });
        await open();
        await screen.findByRole("heading", { name: "通知" });
        await waitFor(() => expect(seen.includes("settings-notifications")).toBe(true));
        vi.unstubAllGlobals();
    });

    // 🔴 設定で変えられることを上に、ほかの頁への入口を下に。iOS の新しい設定と同じ順（「旅の準備」は Web だけ）
    it("Pro の人の節は アカウント → 通知 → Pro → 見せる相手 → プライバシー → 旅の準備 → 旅と写真 → ヘルプ → ログアウトと削除 の順", async () => {
        await open();
        await screen.findByRole("heading", { name: "通知" });
        const order = [...document.querySelectorAll("h2, [data-testid=search-hidden-inline]")].map((h) => h.textContent || "プライバシー");
        expect(order).toEqual(["アカウント", "通知", "Pro", "見せる相手", "プライバシー", "旅の準備", "旅と写真", "ヘルプ", "ログアウトと削除"]);
        // PC の左の一覧も同じ順で、行き先の節が頁の中に在る（プライバシーの節は印に差し替えている）
        const nav = screen.getByRole("navigation", { name: "設定の節" });
        const links = [...nav.querySelectorAll("a")];
        expect(links.map((l) => l.textContent)).toEqual(order);
        for (const l of links) {
            if (l.textContent === "プライバシー") continue;
            expect(document.getElementById(l.getAttribute("href")!.slice(1)), `${l.textContent} の行き先が無い`).not.toBeNull();
        }
    });

    it("Pro でない人には、通知の節も、左の一覧の「通知」も、予報の行も出さない", async () => {
        mockUserFetch.mockResolvedValue({ ok: true, status: 200, json: async () => ({ userId: "me", displayName: "みなと", pro: false }) });
        await open();
        await screen.findByText("みなと");
        expect(screen.queryByText("通知")).toBeNull();
        expect(screen.queryByTestId("settings-light")).toBeNull();
        expect(screen.queryByText("PRO")).toBeNull();
    });

    it("「旅と写真」の先頭に、朝焼けと夕焼けの予報（Pro の人だけ）", async () => {
        await open();
        const row = await screen.findByTestId("settings-light");
        const section = screen.getByRole("heading", { name: "旅と写真" }).closest("section")!;
        expect(section.querySelector("a")).toBe(row);
    });

    // iOS `SettingsAccountRow`: 何のアカウントの設定かを、いちばん上で見せる。行き先は無いので押せない
    it("アカウントの札の1行目に、いまログインしている自分を出す", async () => {
        await open();
        const row = await screen.findByTestId("settings-me");
        for (const text of ["みなと", "@minato", "PRO"]) expect(row).toHaveTextContent(text);
        expect(row.closest("a, button")).toBeNull();
        expect(row.querySelector("a, button")).toBeNull();
        expect(row.compareDocumentPosition(screen.getByRole("link", { name: /^メールアドレスを変える/ })) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    });

    it("自分の行は、読む間は骨組み、読めなければ「もう一度読み込む」で読み直せる", async () => {
        let answer: (v: unknown) => void = () => {};
        mockUserFetch.mockReturnValueOnce(new Promise((r) => { answer = r; }));
        await open();
        expect(screen.getByTestId("settings-me-bones")).toBeInTheDocument();
        answer({ ok: false, status: 500, json: async () => ({}) });
        await userEvent.click(await screen.findByTestId("settings-me-retry"));
        expect(await screen.findByText("みなと")).toBeInTheDocument();
        expect(screen.queryByText("一部の設定を読み込めませんでした。")).toBeNull();
    });

    it("見せる相手 は 親しい友達 → ブロックした人 の順（iOS と同じ）", async () => {
        await open();
        const section = screen.getByRole("heading", { name: "見せる相手" }).closest("section")!;
        expect([...section.querySelectorAll("a > span:first-child > span:first-child")].map((a) => a.textContent)).toEqual(["親しい友達", "ブロックした人"]);
    });

    it("節の見出しは真鍮の眉ラベル（白50%の小見出しではない）", async () => {
        await open();
        for (const h of screen.getAllByRole("heading", { level: 2 })) {
            expect(h.className, `${h.textContent} の見出しが眉ラベルでない`).toMatch(/\beyebrow\b/);
            expect(h.className).toMatch(/\btext-accent\b/);
        }
    });

    // 名前だけで分かる行に言い換えの説明を付けない（iOS と同じ）。それ以外は、開くと何ができるかを1文で言う
    it("説明は、名前だけでは分からない行にだけ付く", async () => {
        await open();
        await screen.findByTestId("settings-light");
        const plain: string[] = [];
        for (const r of document.querySelectorAll("main section a, main section button:not([role=switch])")) {
            const detail = r.querySelector("span > span + span")?.textContent;
            if (detail) expect(detail).toMatch(/。$/);
            else plain.push(r.textContent ?? "");
        }
        expect(plain).toEqual(["パスワードを変える", "親しい友達", "ブロックした人", "利用規約とプライバシーポリシー", "意見を送る", "ログアウト", "アカウントの削除"]);
    });

    it("題の下に1文を置かない（節の見出しが言う）。戻る道はある", async () => {
        await open();
        expect(screen.queryByText("ログインの情報と、見せる相手を変えられます。")).toBeNull();
        expect(screen.getByRole("link", { name: "ホームに戻る" })).toHaveAttribute("href", "/");
    });

    // 前は Pro の行とプライバシーの節が、同じ物を別々に読んでいた
    it("自分の設定（/user/profile）を読むのは1回だけ", async () => {
        await open();
        await waitFor(() => expect(mockUserFetch).toHaveBeenCalled());
        expect(mockUserFetch).toHaveBeenCalledTimes(1);
    });

    it("読めなかったとき、Pro の節の下に誰に見えてもよい1文を出す", async () => {
        mockUserFetch.mockResolvedValue({ ok: false, status: 500, json: async () => ({}) });
        await open();
        expect(await screen.findByText("一部の設定を読み込めませんでした。")).toBeInTheDocument();
    });

    it.each([
        ["名前の横のバッジと Pro マーク", "/user/badges"],
        ["共同アルバム", "/user/albums"],
        ["旅行プラン", "/trips"],
        ["ブロックした人", "/user/settings/blocked"],
        ["親しい友達", "/user/settings/close-friends"],
        ["いいねした写真", "/favorites"],
        ["構図一覧", "/composition"],
        ["使い方", "/help"],
        ["利用規約とプライバシーポリシー", "/user/settings/legal"],
        ["メールアドレスを変える", "/user/settings/email"],
        ["パスワードを変える", "/user/settings/password"],
    ])("「%s」の行は %s へ行く", async (name, href) => {
        await open();
        const link = screen.getByRole("link", { name: new RegExp(`^${name}`) });
        expect(link).toHaveAttribute("href", href);
        // 行の高さは iOS と同じ 54、PC は1列の 56
        expect(link.className).toMatch(/min-h-\[54px\]/);
        expect(link.className).toMatch(/lg:min-h-\[56px\]/);
    });

    // 🔴 iOS ではブロックした人・親しい友達は別の画面。設定の中に一覧ごと開かない
    it("ブロックした人・親しい友達の一覧を設定の中に開かない", async () => {
        await open();
        expect(screen.queryByTestId("blocked-list-inline")).toBeNull();
        expect(screen.queryByTestId("close-friends-inline")).toBeNull();
        expect(screen.queryByLabelText("新しいメールアドレス"), "メール変更の欄が設定に残っている").toBeNull();
        expect(screen.queryByLabelText("いまのパスワード"), "パスワードの欄が設定に残っている").toBeNull();
    });

    // iOS の設定に無く、マイページに入口があるもの
    it.each([/写真の下書き/, /ストーリーのアーカイブ/, /ハイライトの管理/, /^行きたい場所$/])("iOS の設定に無い行を置かない: %s", async (name) => {
        await open();
        expect(screen.queryByRole("link", { name })).toBeNull();
    });

    it("ログアウトとアカウントの削除は、いちばん下の節の別々の札（押し間違い）", async () => {
        await open();
        const logoutCard = screen.getByTestId("settings-logout");
        const delCard = screen.getByTestId("settings-delete");
        expect(logoutCard).toContainElement(screen.getByRole("button", { name: /^ログアウト/ }));
        expect(delCard).toContainElement(screen.getByRole("button", { name: /アカウントの削除/ }));
        expect(logoutCard.nextElementSibling).toBe(delCard);
        expect(Array.from(document.querySelectorAll("section")).at(-1)).toContainElement(delCard);
    });

    it("アカウントの削除は名前ごと danger（系統の赤ではない）で、押すと退会の窓を開く", async () => {
        await open();
        const del = screen.getByRole("button", { name: /アカウントの削除/ });
        expect(del.querySelector(".text-danger")?.textContent).toBe("アカウントの削除");
        expect(del.innerHTML).not.toMatch(/text-red-/);
        expect(screen.queryByTestId("delete-modal-open")).toBeNull();
        await userEvent.click(del);
        expect(screen.getByTestId("delete-modal-open")).toBeInTheDocument();
    });

    it("ログアウトは確認なしでログアウトする（白い行・矢印なし）", async () => {
        await open();
        const btn = screen.getByRole("button", { name: /^ログアウト/ });
        expect(btn.querySelector("svg"), "ログアウトに矢印が付いている").toBeNull();
        await userEvent.click(btn);
        expect(mockLogout).toHaveBeenCalledTimes(1);
    });

    // 🔴 **実装の無い節を置かない**（owner の指示）。iOS にはあるが Web に中身が無い
    it.each([
        ["広告", /広告/, "Web 版に広告の実装が1行も無い（AdMob は iOS の別指示書）"],
        ["お知らせ（プッシュ通知）", /プッシュ|お知らせ/, "Web にプッシュを受け取る設定の実装が無い"],
        ["データとストレージ", /データとストレージ|ストレージ/, "操作できる実体が SW の写真キャッシュだけ"],
        ["アプリについて", /アプリについて|バージョン/, "クライアントにバージョン文字列が出ていない"],
        ["新しくなったこと", /新しくなったこと/, "Web に履歴が無い"],
    ])("中身の無い節を置かない: %s（%s）", async (_name, pattern) => {
        await open();
        expect(screen.queryByText(pattern), "操作できない項目が並んでいる").toBeNull();
    });

    it("問い合わせは mailto で繋ぐ", async () => {
        await open();
        expect(screen.getByRole("link", { name: /問い合わせ/ }).getAttribute("href")).toMatch(/^mailto:.+@.+/);
    });

    // 逆向き: 宛先が空なら行ごと描かない（押せるのに何も起きない、を作らない）
    it("問い合わせ先が空なら「問い合わせ」の行を出さない", async () => {
        await open("");
        expect(screen.queryByRole("link", { name: /問い合わせ/ })).toBeNull();
        expect(document.querySelectorAll('a[href^="mailto:"]')).toHaveLength(0);
        // 節は規約の行で残る
        expect(screen.getByRole("heading", { name: "ヘルプ" })).toBeInTheDocument();
    });

    // プロフィールの編集項目は**移していない**（あちらに残っている）
    it("プロフィールの編集項目を持ち込んでいない", async () => {
        await open();
        for (const label of [/表示名/, /自己紹介/, /カバー写真/, /マイBGM/, /テーマ/]) {
            expect(screen.queryByText(label), `プロフィールの項目が設定に紛れ込んでいる: ${label}`).toBeNull();
        }
        expect(screen.queryByRole("button", { name: /^保存する$/ })).toBeNull();
    });
});

describe("設定の門", () => {
    // 2026-12-26 板 Settings 10: 前は灰の棒のまま、何も言わずにログインの頁へ移していた
    it("未ログインなら移さず、何の画面かと、戻り先つきの登録とログインの道を出す", async () => {
        mockAuth.value = { isAuthenticated: false, loading: false, deleteAccount: vi.fn() };
        window.history.replaceState(null, "", "/user/settings");
        await renderSettings();
        expect(mockReplace).not.toHaveBeenCalled();
        expect(screen.getByRole("heading", { level: 1, name: "設定" })).toBeInTheDocument();
        expect(screen.getByRole("heading", { level: 2, name: "ログインすると見られます" })).toBeInTheDocument();
        expect(screen.getByRole("link", { name: "新規登録する" })).toHaveAttribute("href", "/signup?next=%2Fuser%2Fsettings");
        expect(screen.getByRole("link", { name: "ログインする" })).toHaveAttribute("href", "/login?next=%2Fuser%2Fsettings");
        // 退会したい人が、どこからできるかを探し回らない（App Store の審査 5.1.1(v)）
        expect(screen.getByText(/アカウントの削除も、ログインの後に/)).toBeInTheDocument();
    });

    it("未ログインの間は中身を描かない", async () => {
        mockAuth.value = { isAuthenticated: false, loading: false, deleteAccount: vi.fn() };
        await renderSettings();
        expect(screen.queryByRole("heading", { name: "アカウント" }), "未ログインに設定の中身が見えている").toBeNull();
        expect(screen.queryByRole("link", { name: /パスワードを変える/ })).toBeNull();
        expect(screen.queryByRole("button", { name: /アカウントの削除/ })).toBeNull();
        expect(mockUserFetch).not.toHaveBeenCalled();
    });

    it("確かめている間は、題を先に出し、その下だけ骨組み（回る輪ではない）", async () => {
        mockAuth.value = { isAuthenticated: false, loading: true, deleteAccount: vi.fn() };
        await renderSettings();
        expect(screen.getByRole("heading", { level: 1, name: "設定" })).toBeInTheDocument();
        expect(screen.getByTestId("state-loading")).toBeInTheDocument();
        expect(screen.queryByTestId("guest-notice"), "確かめる前にログインを頼んでいる").toBeNull();
        expect(document.querySelector(".animate-spin"), "回る輪が残っている").toBeNull();
    });

    // 🔴 **`useMemberGate` を使わない理由。** あれはグループ（投稿権限）まで
    // 見るので、登録直後の `AdminAddUserToGroup` が落ちた人が弾かれる。
    // その人にもパスワードの変更と退会は要る——むしろ**権限が付かなかった
    // 人ほど退会したい**。`useMemberGate` に差し替えるとここが落ちる
    it("投稿権限が無くても開ける（退会とパスワード変更の口を塞がない）", async () => {
        mockAuth.value = {
            isAuthenticated: true, loading: false, deleteAccount: vi.fn(),
            // グループに1つも入っていない人
            isAdminUser: false, isGeneralUser: false,
        };
        await open();
        expect(screen.getByRole("link", { name: /パスワードを変える/ })).toBeInTheDocument();
        expect(screen.getByRole("button", { name: /アカウントの削除/ })).toBeInTheDocument();
        expect(mockReplace).not.toHaveBeenCalled();
    });
});

// 2026-12-26 板 Settings 13: 前は窓を閉じて、消える知らせだけを出していた（アカウントが残ったのか分からない）
describe("アカウントの削除の結果", () => {
    const openDelete = async (result: unknown) => {
        mockAuth.value = { isAuthenticated: true, loading: false, deleteAccount: vi.fn(async () => result) };
        await open();
        await userEvent.click(screen.getByRole("button", { name: /アカウントの削除/ }));
        await userEvent.click(screen.getByTestId("delete-modal-confirm"));
    };
    it("失敗したら窓を閉じず、訳を窓に渡す", async () => {
        await openDelete({ success: false, failure: "stopped" });
        expect(await screen.findByText("failure:stopped")).toBeInTheDocument();
        expect(mockShowToast).not.toHaveBeenCalled();
    });
    it("終わったら知らせる", async () => {
        await openDelete({ success: true });
        await waitFor(() => expect(mockShowToast.mock.calls[0]?.[0]).toMatch(/^アカウントを削除しました。/));
    });
    it("ログインし直すは、先にログアウトしてから、設定へ戻る道つきでログインの頁へ", async () => {
        window.history.replaceState(null, "", "/user/settings");
        await openDelete({ success: false, failure: "session" });
        await userEvent.click(screen.getByTestId("delete-modal-relogin"));
        await waitFor(() => expect(mockReplace).toHaveBeenCalledWith("/login?next=%2Fuser%2Fsettings"));
        expect(mockLogout.mock.invocationCallOrder[0]).toBeLessThan(mockReplace.mock.invocationCallOrder[0]);
    });
});
