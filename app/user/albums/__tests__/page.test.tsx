import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

// 共同アルバムの管理画面（案C）。作る・招待リンクを配る・取り消す。
//
// ここで固定するのは:
//   - **招待リンクがそのまま読める形で出ること**（配れないと意味が無い）
//   - **作り直すと前のリンクが死ぬことを画面に書くこと**（書かないと、
//     配ったリンクが黙って切れる）
//   - 断るときはサーバーの理由を出すこと

const mockUserFetch = vi.hoisted(() => vi.fn());
const mockShowToast = vi.hoisted(() => vi.fn());
const gate = vi.hoisted(() => ({ current: "ok" as string }));

const mockPush = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: mockPush, replace: vi.fn() }) }));
vi.mock("../../../auth/context", () => ({ useAuth: () => ({ userId: "me-1", isAuthenticated: true, loading: false }) }));
vi.mock("../../../i18n/context", () => ({ useLocale: () => ({ locale: "ja" }) }));
vi.mock("../../../../lib/hooks/useToast", () => ({ useToast: () => ({ showToast: mockShowToast }) }));
vi.mock("../../../../lib/hooks/useMemberGate", () => ({ useMemberGate: () => gate.current }));
vi.mock("../../../components/MemberOnlyNotice", () => ({ default: () => <p>会員限定</p> }));
vi.mock("../../../../lib/utils/api", async (importOriginal) => ({
    ...(await importOriginal<Record<string, unknown>>()),
    userFetch: (...a: unknown[]) => mockUserFetch(...a),
    readApiError: async (r: Response, f: string) => (r as unknown as { _msg?: string })._msg ?? f,
}));
vi.mock("next/link", () => ({
    default: ({ children, href }: { children: React.ReactNode; href: string }) => <a href={href}>{children}</a>,
}));

const AlbumsPage = (await import("../page")).default;

const album = (extra: Record<string, unknown> = {}) => ({
    id: "alb-1", title: "北欧の冬", memberCount: 2, ...extra,
});

/** 5日と少し先 */
const soon = () => new Date(Date.now() + 5.5 * 86_400_000).toISOString();

/** 「…」を開いて項目を押す（jsdom では PC の一覧で開く） */
const choose = async (menu: string, item: string) => {
    await userEvent.click(await screen.findByRole("button", { name: menu }));
    await userEvent.click(screen.getByRole("menuitem", { name: item }));
};
const askRename = () => choose("「北欧の冬」の操作", "名前を変える");
const askDelete = () => choose("「北欧の冬」の操作", "削除");
/** スマホは、名前をシートで聞く */
const openCreate = async () => userEvent.click(await screen.findByRole("button", { name: "アルバムを作る" }));
const submitCreate = () => userEvent.click(screen.getByRole("button", { name: "作る" }));

beforeEach(() => {
    gate.current = "ok";
    mockPush.mockReset();
    localStorage.clear();
    mockShowToast.mockReset();
    mockUserFetch.mockReset().mockResolvedValue({ ok: true, json: async () => ({ albums: [album()] }) });
});

describe("アルバムの一覧", () => {
    it("自分のアルバムが出る", async () => {
        render(<AlbumsPage />);
        expect(await screen.findByText("北欧の冬")).toBeInTheDocument();
        expect(screen.getByText("2人")).toBeInTheDocument();
        // 名前を押すと、リンクが無くても中の写真を開ける
        expect(screen.getByRole("link", { name: /北欧の冬/ })).toHaveAttribute("href", "/user/albums/view?id=alb-1");
    });

    it("1つも無ければそう言う", async () => {
        mockUserFetch.mockResolvedValue({ ok: true, json: async () => ({ albums: [] }) });
        render(<AlbumsPage />);
        expect(await screen.findByText(/まだアルバムがありません/)).toBeInTheDocument();
    });

    // 読めなかったことを「0件」と同じ顔で出さない（このリポジトリの型 0d）
    it("読めなかったら理由を出す", async () => {
        mockUserFetch.mockResolvedValue({ ok: false, status: 500, _msg: "アルバムを読み込めませんでした" });
        render(<AlbumsPage />);
        expect(await screen.findByRole("alert")).toHaveTextContent("読み込めませんでした");
    });

    // 作れたのに一覧を読み直せないと、名前の欄が空になるだけで何も増えず、もう一度作ってしまう
    it("作ったあとの読み直しに失敗したら、出していた一覧を残してそう言い、もう一度読める", async () => {
        let down = false;
        mockUserFetch.mockImplementation((_url: string, init?: { method?: string }) => {
            if (init?.method === "POST") { down = true; return Promise.resolve({ ok: true, json: async () => ({}) }); }
            return Promise.resolve(down ? { ok: false, status: 500 }
                : { ok: true, json: async () => ({ albums: [album()] }) });
        });
        render(<AlbumsPage />);
        await screen.findByText("北欧の冬");
        await openCreate();
        await userEvent.type(screen.getByLabelText("新しいアルバムの名前"), "夏");
        await submitCreate();
        const band = await screen.findByTestId("albums-stale");
        expect(band).toHaveTextContent("アルバムを読み込めませんでした");
        expect(screen.getByText("北欧の冬")).toBeInTheDocument();
        down = false;
        await userEvent.click(screen.getByTestId("albums-stale-retry"));
        await waitFor(() => expect(screen.queryByTestId("albums-stale")).toBeNull());
    });

    it("会員でなければ案内を出す", () => {
        gate.current = "no-group";
        render(<AlbumsPage />);
        expect(screen.getByText("会員限定")).toBeInTheDocument();
    });
});

describe("招待リンク", () => {
    it("共有は、そのまま配れる形で渡す（共有シートが無ければ写す）", async () => {
        mockUserFetch.mockResolvedValue({ ok: true, json: async () => ({ albums: [album({ inviteToken: "a".repeat(32), inviteExpiresAt: soon() })] }) });
        const user = userEvent.setup();
        const write = vi.spyOn(navigator.clipboard, "writeText").mockResolvedValue();
        render(<AlbumsPage />);
        await user.click(await screen.findByRole("button", { name: "招待リンクを共有" }));
        // **`/j?t=` の形はサーバーと画面で対。** ここが違うと配ったリンクが開かない
        expect(write).toHaveBeenCalledWith(expect.stringContaining(`/j?t=${"a".repeat(32)}`));
        expect(mockShowToast).toHaveBeenCalledWith("リンクをコピーしました", "success");
        expect(screen.queryByText(/\/j\?t=/), "写せたのに生の字を見せている").toBeNull();
    });

    it("写せなかったときだけ、リンクの字を見せる", async () => {
        mockUserFetch.mockResolvedValue({ ok: true, json: async () => ({ albums: [album({ inviteToken: "a".repeat(32), inviteExpiresAt: soon() })] }) });
        const user = userEvent.setup();
        vi.spyOn(navigator.clipboard, "writeText").mockRejectedValue(new Error("no"));
        render(<AlbumsPage />);
        await user.click(await screen.findByRole("button", { name: "招待リンクを共有" }));
        expect(await screen.findByRole("alert")).toHaveTextContent("コピーできませんでした");
        expect(screen.getByText(new RegExp(`/j\\?t=${"a".repeat(32)}`))).toBeInTheDocument();
    });

    it("期限の日を出し、切れていれば作り直しを促す", async () => {
        mockUserFetch.mockResolvedValue({ ok: true, json: async () => ({ albums: [
            album({ inviteToken: "a".repeat(32), inviteExpiresAt: soon() }),
            album({ id: "alb-2", title: "夏", inviteToken: "b".repeat(32), inviteExpiresAt: "2020-01-01T00:00:00Z" }),
        ] }) });
        render(<AlbumsPage />);
        expect(await screen.findByText(/^リンクは\d{4}\/\d{1,2}\/\d{1,2}まで$/)).toBeInTheDocument();
        expect(screen.getByText("招待リンクの期限が切れています")).toBeInTheDocument();
        expect(screen.getAllByRole("button", { name: "招待リンクを共有" }), "切れたリンクを配らせている").toHaveLength(1);
        expect(screen.getByRole("button", { name: "招待リンクを作り直す" })).toBeInTheDocument();
    });

    it("作れなかったら、札の中に理由を残す", async () => {
        mockUserFetch.mockImplementation((url: string, init?: { method?: string }) =>
            Promise.resolve(init?.method === "POST" ? { ok: false, status: 500 } : { ok: true, json: async () => ({ albums: [album()] }) }));
        render(<AlbumsPage />);
        await userEvent.click(await screen.findByRole("button", { name: "招待リンクを作る" }));
        expect(await screen.findByRole("alert")).toHaveTextContent(/招待リンクを作れませんでした。\s*もう一度お試しください。/);
    });

    // **書かないと、配ったリンクが黙って切れる**
    it("作り直すと前のリンクが死ぬことを、押したときに言って確かめる", async () => {
        mockUserFetch.mockResolvedValue({
            ok: true,
            json: async () => ({ albums: [album({ inviteToken: "a".repeat(32), inviteExpiresAt: soon() })] }),
        });
        render(<AlbumsPage />);
        await userEvent.click(await screen.findByRole("button", { name: "作り直す" }));
        const dialog = screen.getByRole("dialog", { name: "招待リンクを作り直しますか？" });
        expect(dialog).toHaveTextContent("前のリンクは使えなくなります");
        expect(mockUserFetch.mock.calls.some((c) => c[1]?.method === "POST"), "確かめずに作り直している").toBe(false);
        await userEvent.click(within(dialog).getByRole("button", { name: "作り直す" }));
        await waitFor(() => expect(mockUserFetch).toHaveBeenCalledWith("/albums/alb-1/invite", expect.objectContaining({ method: "POST" })));
    });

    it("まだ無ければ「作る」を出す", async () => {
        render(<AlbumsPage />);
        expect(await screen.findByRole("button", { name: "招待リンクを作る" })).toBeInTheDocument();
    });

    it("作ると発行の口を叩き、一覧を取り直す", async () => {
        render(<AlbumsPage />);
        await userEvent.click(await screen.findByRole("button", { name: "招待リンクを作る" }));
        await waitFor(() => expect(mockUserFetch).toHaveBeenCalledWith(
            "/albums/alb-1/invite", expect.objectContaining({ method: "POST" })));
    });

    it("取り消すと DELETE を叩く", async () => {
        mockUserFetch.mockResolvedValue({
            ok: true,
            json: async () => ({ albums: [album({ inviteToken: "a".repeat(32), inviteExpiresAt: soon() })] }),
        });
        render(<AlbumsPage />);
        await userEvent.click(await screen.findByRole("button", { name: "取り消す" }));
        const dialog = screen.getByRole("dialog", { name: "招待リンクを取り消しますか？" });
        expect(mockUserFetch.mock.calls.some((c) => c[1]?.method === "DELETE"), "確かめずに取り消している").toBe(false);
        await userEvent.click(within(dialog).getByRole("button", { name: "取り消す" }));
        await waitFor(() => expect(mockUserFetch).toHaveBeenCalledWith(
            "/albums/alb-1/invite", expect.objectContaining({ method: "DELETE" })));
    });
});

describe("ほかの札の操作を送っている間", () => {
    it("🔴 「取り消す」は押せず、窓も開かない（取り消したつもりにさせない）", async () => {
        const two = { albums: [album({ inviteToken: "a".repeat(32), inviteExpiresAt: soon() }), album({ id: "alb-2", title: "夏の島" })] };
        mockUserFetch.mockImplementation((_url: string, init?: { method?: string }) =>
            (init?.method === "POST" ? new Promise(() => {}) : Promise.resolve({ ok: true, json: async () => two })));
        render(<AlbumsPage />);
        await userEvent.click(await screen.findByRole("button", { name: "招待リンクを作る" }));
        const revoke = screen.getByRole("button", { name: "取り消す" });
        await waitFor(() => expect(revoke).toHaveAttribute("aria-disabled", "true"));
        await userEvent.click(revoke);
        expect(screen.queryByRole("dialog")).toBeNull();
    });
});

describe("アルバムを作る", () => {
    it("名前を入れて作ると POST /albums を叩く", async () => {
        render(<AlbumsPage />);
        await openCreate();
        await userEvent.type(screen.getByLabelText("新しいアルバムの名前"), "夏の旅");
        await submitCreate();
        await waitFor(() => {
            const call = mockUserFetch.mock.calls.find((c) => c[0] === "/albums" && c[1]?.method === "POST");
            expect(call, "作る口を叩いていない").toBeTruthy();
            expect(JSON.parse(call![1].body).title).toBe("夏の旅");
        });
        await waitFor(() => expect(screen.queryByRole("dialog"), "作れたのにシートが残っている").toBeNull());
    });

    it("名前が空なら叩かない", async () => {
        render(<AlbumsPage />);
        await openCreate();
        mockUserFetch.mockClear();
        await submitCreate();
        expect(mockUserFetch.mock.calls.some((c) => c[1]?.method === "POST")).toBe(false);
    });

    // 上限に達したときの理由（サーバーが書き分けている）を潰さない
    it("断られたら理由を出す", async () => {
        mockUserFetch.mockImplementation((url: string, init?: { method?: string }) =>
            Promise.resolve(init?.method === "POST"
                ? { ok: false, status: 403, _msg: "アルバムは50個までです" }
                : { ok: true, json: async () => ({ albums: [] }) }));
        render(<AlbumsPage />);
        await openCreate();
        await userEvent.type(screen.getByLabelText("新しいアルバムの名前"), "51個目");
        await submitCreate();
        expect(await screen.findByRole("alert")).toHaveTextContent("アルバムは50個までです");
        expect(screen.getByDisplayValue("51個目"), "打った名前が消えている").toBeInTheDocument();
    });
});


describe("名前を変える", () => {
    it("保存すると PATCH を叩き、一覧を取り直す", async () => {
        render(<AlbumsPage />);
        await askRename();
        const input = screen.getByLabelText("アルバムの名前");
        await userEvent.clear(input);
        await userEvent.type(input, "夏の旅");
        await userEvent.click(screen.getByRole("button", { name: "保存する" }));
        await waitFor(() => {
            const call = mockUserFetch.mock.calls.find((c) => c[0] === "/albums/alb-1" && c[1]?.method === "PATCH");
            expect(call, "名前を変える口を叩いていない").toBeTruthy();
            expect(JSON.parse(call![1].body).title).toBe("夏の旅");
        });
    });

    it("空なら叩かない", async () => {
        render(<AlbumsPage />);
        await askRename();
        await userEvent.clear(screen.getByLabelText("アルバムの名前"));
        mockUserFetch.mockClear();
        await userEvent.click(screen.getByRole("button", { name: "保存する" }));
        expect(mockUserFetch.mock.calls.some((c) => c[1]?.method === "PATCH")).toBe(false);
    });

    it("断られたら理由を出す", async () => {
        mockUserFetch.mockImplementation((url: string, init?: { method?: string }) =>
            Promise.resolve(init?.method === "PATCH"
                ? { ok: false, status: 404, _msg: "アルバムが見つかりません" }
                : { ok: true, json: async () => ({ albums: [album()] }) }));
        render(<AlbumsPage />);
        await askRename();
        await userEvent.click(screen.getByRole("button", { name: "保存する" }));
        expect(await screen.findByRole("alert")).toHaveTextContent("アルバムが見つかりません");
    });
});

describe("消す", () => {
    // **押し間違いで消させない。** 削除は元に戻せない
    it("いきなり消さず、一度聞く", async () => {
        render(<AlbumsPage />);
        await askDelete();
        expect(screen.getByRole("dialog", { name: "このアルバムを削除しますか" })).toBeInTheDocument();
        expect(mockUserFetch.mock.calls.some((c) => c[1]?.method === "DELETE"), "確認せずに消している").toBe(false);
    });

    // **写真は消えない**ことを伝える（アルバムは束ねているだけ）
    it("写真は残ることを書く", async () => {
        render(<AlbumsPage />);
        await askDelete();
        expect(screen.getByText(/写真そのものは消えません/)).toBeInTheDocument();
    });

    it("確認して消すと DELETE を叩く", async () => {
        render(<AlbumsPage />);
        await askDelete();
        const dialog = screen.getByRole("dialog", { name: "このアルバムを削除しますか" });
        await userEvent.click(within(dialog).getByRole("button", { name: "削除する" }));
        await waitFor(() => expect(mockUserFetch).toHaveBeenCalledWith(
            "/albums/alb-1", expect.objectContaining({ method: "DELETE" })));
    });

    it("消せなかったら、窓を開いたまま理由を残す", async () => {
        mockUserFetch.mockImplementation((url: string, init?: { method?: string }) =>
            Promise.resolve(init?.method === "DELETE" ? { ok: false, status: 500 } : { ok: true, json: async () => ({ albums: [album()] }) }));
        render(<AlbumsPage />);
        await askDelete();
        const dialog = screen.getByRole("dialog", { name: "このアルバムを削除しますか" });
        await userEvent.click(within(dialog).getByRole("button", { name: "削除する" }));
        expect(await within(dialog).findByRole("alert")).toHaveTextContent("アルバムは残っています");
    });

    it("やめれば何もしない", async () => {
        render(<AlbumsPage />);
        await askDelete();
        const dialog = screen.getByRole("dialog", { name: "このアルバムを削除しますか" });
        await userEvent.click(within(dialog).getByRole("button", { name: "やめる" }));
        expect(screen.queryByRole("dialog")).toBeNull();
        expect(mockUserFetch.mock.calls.some((c) => c[1]?.method === "DELETE")).toBe(false);
    });
});

/**
 * 🔴 **押せるのに何も起きないボタンを作らない。** 空で押したら、足りない物を欄の下に言う
 * （以前は黙って戻るだけで、壊れているようにしか見えなかった）
 */
describe("空の入力で押したとき", () => {
    it("作る: 空白だけでも、足りない物を言う", async () => {
        render(<AlbumsPage />);
        await screen.findByText("北欧の冬");
        await openCreate();
        await userEvent.type(screen.getByLabelText("新しいアルバムの名前"), "   ");
        await submitCreate();
        expect(screen.getByRole("alert")).toHaveTextContent("アルバムの名前を入れてください。");
        expect(screen.getByLabelText("新しいアルバムの名前")).toHaveFocus();
    });

    it("名前の変更: 空なら、足りない物を言う", async () => {
        render(<AlbumsPage />);
        await askRename();
        await userEvent.clear(screen.getByLabelText("アルバムの名前"));
        await userEvent.click(screen.getByRole("button", { name: "保存する" }));
        expect(screen.getByRole("alert")).toHaveTextContent("アルバムの名前を入れてください。");
    });
});

describe("ログインしていない人", () => {
    it("ログインの頁へ送らず、何の画面かと、登録とログインの道を出す", () => {
        gate.current = "anonymous";
        render(<AlbumsPage />);
        expect(screen.getByText(/共同アルバムは、ログインした人だけの画面です。/)).toBeInTheDocument();
        expect(screen.getByRole("link", { name: "新規登録する" })).toBeInTheDocument();
        expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("共同アルバム");
        expect(mockUserFetch).not.toHaveBeenCalled();
    });
});

// 他の13個のダイアログと違って useFocusTrap を使っておらず、開いても中へ
// 入らず、Esc でも閉じなかった（docs/ios-bug-audit-2026-09-25.md #49）
describe("消す確認のフォーカス", () => {
    it("開くとフォーカスが中に入り、Esc で閉じる", async () => {
        render(<AlbumsPage />);
        await askDelete();
        const dialog = screen.getByRole("dialog", { name: "このアルバムを削除しますか" });
        await waitFor(() => expect(dialog.contains(document.activeElement), "フォーカスが中に入っていない").toBe(true));
        await userEvent.keyboard("{Escape}");
        await waitFor(() => expect(screen.queryByRole("dialog", { name: "このアルバムを削除しますか" })).toBeNull());
    });
});

// 2026-11-04（札 #478・iOS `AlbumsView`）: 見出しの型・招待リンクから参加・参加しているアルバム
describe("見出しと招待リンクから参加（iOS の型）", () => {
    it("題は明朝の「共同アルバム」＋一行", async () => {
        render(<AlbumsPage />);
        const h1 = await screen.findByRole("heading", { level: 1 });
        expect(h1).toHaveTextContent(/^共同アルバム$/);
        expect(h1.className).toContain("font-serif");
        expect(screen.getByText("招待リンクで、旅の仲間と写真を集めます。")).toBeInTheDocument();
    });

    it("作ったアルバムの節は眉で言う（札の名前と重ねない）", async () => {
        render(<AlbumsPage />);
        expect(await screen.findByRole("heading", { level: 2, name: "作ったアルバム" })).toBeInTheDocument();
    });

    it("貼ったリンクからトークンを取り出して /j へ送る（その場では参加させない）", async () => {
        const user = userEvent.setup();
        render(<AlbumsPage />);
        await screen.findByText("北欧の冬");
        await user.type(screen.getByRole("textbox", { name: "招待リンクから参加する" }), "https://journey-photo.com/j?t=abc123");
        await user.click(screen.getByRole("button", { name: "開く" }));
        expect(mockPush).toHaveBeenCalledWith("/j?t=abc123");
        // POST /join は叩かない
        expect(mockUserFetch.mock.calls.every((c) => !String(c[0]).includes("/join"))).toBe(true);
    });

    it("招待コードだけを貼っても開ける", async () => {
        const user = userEvent.setup();
        render(<AlbumsPage />);
        await screen.findByText("北欧の冬");
        await user.type(screen.getByRole("textbox", { name: "招待リンクから参加する" }), "abc123");
        await user.click(screen.getByRole("button", { name: "開く" }));
        expect(mockPush).toHaveBeenCalledWith("/j?t=abc123");
    });

    it("トークンを持たないリンクは開かず、その場で言う", async () => {
        const user = userEvent.setup();
        render(<AlbumsPage />);
        await screen.findByText("北欧の冬");
        await user.type(screen.getByRole("textbox", { name: "招待リンクから参加する" }), "https://example.com/");
        await user.click(screen.getByRole("button", { name: "開く" }));
        expect(mockPush).not.toHaveBeenCalled();
        expect(screen.getByRole("alert")).toHaveTextContent("招待リンクを読み取れませんでした");
    });

    it("空で「開く」を押したら、貼る物を言う", async () => {
        render(<AlbumsPage />);
        await screen.findByText("北欧の冬");
        await userEvent.click(screen.getByRole("button", { name: "開く" }));
        expect(screen.getByRole("alert")).toHaveTextContent("招待リンクを貼ってください。");
        expect(mockPush).not.toHaveBeenCalled();
    });

    it("参加しているアルバム: この端末の控えを出し、自分が作った分とは重ねない・消せる", async () => {
        localStorage.setItem("journey:joined-albums:me-1", JSON.stringify([
            { id: "alb-1", title: "北欧の冬", token: "own" },
            { id: "alb-9", title: "沖縄の夏", token: "tok9" },
            { id: "alb-8", title: "", token: "tok8" },
        ]));
        const user = userEvent.setup();
        render(<AlbumsPage />);
        const joined = await screen.findByTestId("album-joined");
        expect(within(joined).getByText("参加しているアルバム")).toBeInTheDocument();
        expect(within(joined).getByText("沖縄の夏").closest("a")).toHaveAttribute("href", "/j?t=tok9");
        expect(within(joined).getByText("無題のアルバム")).toBeInTheDocument();
        // 自分が作った alb-1 は上の「作ったアルバム」にだけ出る
        expect(within(joined).queryByText("北欧の冬")).toBeNull();
        await choose("「沖縄の夏」の操作", "一覧から消す");
        expect(within(joined).queryByText("沖縄の夏")).toBeNull();
        expect(JSON.parse(localStorage.getItem("journey:joined-albums:me-1")!).map((e: { id: string }) => e.id)).not.toContain("alb-9");
    });

    it("1つも無ければ、何が無いか → どうすれば埋まるか → 一手（作る）の形で言う", async () => {
        mockUserFetch.mockResolvedValue({ ok: true, json: async () => ({ albums: [] }) });
        render(<AlbumsPage />);
        expect(await screen.findByRole("heading", { name: "まだアルバムがありません" })).toBeInTheDocument();
        expect(screen.getByText(/アルバムを作って招待リンクを送ると、\s*仲間の写真がここに集まります/)).toBeInTheDocument();
        expect(screen.getByRole("button", { name: "アルバムを作る" })).toBeInTheDocument();
    });
});
