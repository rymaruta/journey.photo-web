import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

// 共同アルバムの招待ページ（案C の S4）。
//
// ここで固定するのは**拡散の輪が切れないこと**:
//   - **閲覧はログイン不要**（開いた瞬間にログインを求めない）
//   - 断るときは**理由をそのまま出す**（期限切れ／取り消し／見つからない）
//   - ログインへ送るときは**戻り先を渡す**（ログイン後に招待へ帰れる）

const mockUserPublicFetch = vi.hoisted(() => vi.fn());
const mockUserFetch = vi.hoisted(() => vi.fn());
const mockShowToast = vi.hoisted(() => vi.fn());
const auth = vi.hoisted(() => ({ current: { isAuthenticated: false, loading: false } as { isAuthenticated: boolean; loading: boolean; userId?: string } }));
const q = vi.hoisted(() => ({ t: "a".repeat(32) }));

vi.mock("next/navigation", () => ({
    useSearchParams: () => new URLSearchParams(q.t ? `t=${q.t}` : ""),
    useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
}));
vi.mock("../../auth/context", () => ({ useAuth: () => auth.current }));
vi.mock("../../../lib/hooks/useToast", () => ({ useToast: () => ({ showToast: mockShowToast }) }));
vi.mock("../../../lib/utils/api", async (importOriginal) => ({
    ...(await importOriginal<Record<string, unknown>>()),
    userPublicFetch: (...a: unknown[]) => mockUserPublicFetch(...a),
    userFetch: (...a: unknown[]) => mockUserFetch(...a),
    readApiError: async (_r: Response, f: string) => (_r as unknown as { _msg?: string })._msg ?? f,
}));
vi.mock("next/link", () => ({
    default: ({ children, href, ...p }: { children: React.ReactNode; href: string }) => <a href={href} {...p}>{children}</a>,
}));

const InvitePage = (await import("../page")).default;

const okBody = {
    album: { id: "alb-1", title: "北欧の冬", memberCount: 3, photoCount: 5 },
    photos: [{ id: "p1", src: "https://cdn/1.jpg", thumbSrc: "https://cdn/t1.jpg" }],
};

beforeEach(() => {
    q.t = "a".repeat(32);
    auth.current = { isAuthenticated: false, loading: false };
    mockUserPublicFetch.mockReset().mockResolvedValue({ ok: true, json: async () => okBody });
    mockUserFetch.mockReset().mockResolvedValue({ ok: true, json: async () => ({ joined: true }) });
    mockShowToast.mockReset();
});

describe("招待ページ: 閲覧", () => {
    // **開いた瞬間にログインを求めない。** ここで求めると拡散の輪が切れる
    it("未ログインでも中身が見える", async () => {
        render(<InvitePage />);
        expect(await screen.findByText("北欧の冬")).toBeInTheDocument();
        expect(screen.getByText("3人")).toBeInTheDocument();
        expect(screen.getByText("共同アルバムに招待されています")).toBeInTheDocument();
        expect(screen.getByRole("heading", { level: 2, name: "このアルバムの写真" })).toBeInTheDocument();
        expect(screen.getByRole("img", { name: "アルバムの写真 1枚目" }).getAttribute("src")).toBe("https://cdn/t1.jpg");
        // 上の組み絵は飾り。格子と同じ画像だけを使う（新しい取得を増やさない）
        const mosaic = screen.getByTestId("album-mosaic");
        expect(mosaic.getAttribute("aria-hidden")).toBe("true");
        expect([...mosaic.querySelectorAll("img")].map((i) => i.getAttribute("src"))).toEqual(["https://cdn/t1.jpg"]);
    });

    it("スマホの参加の口は、画面の下に留める（下のタブと再生バーの上）", async () => {
        render(<InvitePage />);
        const bar = await screen.findByTestId("invite-bar");
        expect(bar.className).toContain("sticky");
        expect(bar.style.bottom).toContain("--bottom-bar-h");
        expect(bar.style.bottom).toContain("--mini-player-h");
        expect(bar.querySelector("a")!.textContent).toBe("ログインして参加する");
    });

    it("未ログインならログインへ送る（戻り先つき）", async () => {
        render(<InvitePage />);
        const link = await screen.findByRole("link", { name: /ログインして参加/ });
        // **戻り先を渡す。** 渡さないと、ログインしたあと招待に帰れない
        expect(link.getAttribute("href")).toContain(`next=${encodeURIComponent(`/j?t=${"a".repeat(32)}`)}`);
    });

    // **はじめての人の入口が無かった。** ログインしか出していないと、
    // 未登録の人はログイン画面の「新規登録」を押すことになり、
    // そこで戻り先が消えていた（登録を終えると自分の空プロフィールへ）
    it("未登録の人には新規登録も出す（戻り先つき）", async () => {
        render(<InvitePage />);
        const link = await screen.findByRole("link", { name: "新規登録する" });
        expect(link.getAttribute("href")).toBe(`/signup?next=${encodeURIComponent(`/j?t=${"a".repeat(32)}`)}`);
    });

    it("見るだけならログインが要らないと伝える", async () => {
        render(<InvitePage />);
        expect(await screen.findByText(/見るだけなら、ログインは要りません/)).toBeInTheDocument();
    });
});

describe("招待ページ: 断るとき", () => {
    // **訳を書き分ける。** 同じ文に潰すと、送り直してもらえばよいのかが分からない
    it.each([
        [410, "この招待リンクは期限が切れています。送った人にもう一度もらってください", /期限が切れています/],
        [410, "この招待リンクは取り消されています", /取り消されています/],
        [404, "この招待リンクは見つかりません", /見つかりません/],
    ])("%i「%s」を、それぞれの題で言い、ホームへの道を出す", async (status, _msg, title) => {
        mockUserPublicFetch.mockResolvedValue({ ok: false, status, _msg });
        render(<InvitePage />);
        expect(await screen.findByRole("heading", { level: 1 , name: title })).toBeInTheDocument();
        expect(screen.getByRole("link", { name: "ホームに戻る" })).toBeInTheDocument();
        expect(screen.queryByRole("button", { name: "もう一度読み込む" })).toBeNull();
    });

    it("サーバーの不調では、リンクは生きているので、もう一度を出す", async () => {
        mockUserPublicFetch.mockResolvedValueOnce({ ok: false, status: 503 });
        render(<InvitePage />);
        await userEvent.click(await screen.findByRole("button", { name: "もう一度読み込む" }));
        expect(await screen.findByText("北欧の冬")).toBeInTheDocument();
    });

    it("トークンが無ければ読みに行かない", async () => {
        q.t = "";
        render(<InvitePage />);
        expect(await screen.findByRole("alert")).toHaveTextContent("正しくありません");
        expect(mockUserPublicFetch).not.toHaveBeenCalled();
    });

    it("通信で落ちても画面は出る（真っ白にしない）", async () => {
        mockUserPublicFetch.mockRejectedValue(new Error("boom"));
        render(<InvitePage />);
        expect(await screen.findByRole("alert")).toBeInTheDocument();
    });
});

describe("招待ページ: 参加", () => {
    beforeEach(() => { auth.current = { isAuthenticated: true, loading: false }; });

    it("ログイン済みなら参加ボタンが出る", async () => {
        render(<InvitePage />);
        expect(await screen.findByRole("button", { name: /参加する/ })).toBeInTheDocument();
    });

    it("参加すると、写真を追加する導線が出る", async () => {
        render(<InvitePage />);
        await userEvent.click(await screen.findByRole("button", { name: /参加する/ }));
        const link = await screen.findByRole("link", { name: /写真を追加/ });
        // 行き先にアルバムを渡す（どのアルバムに足すかが決まっている）
        expect(link.getAttribute("href")).toContain("album=alb-1");
        expect(mockUserFetch).toHaveBeenCalledWith(
            `/invites/${"a".repeat(32)}/join`, expect.objectContaining({ method: "POST" }));
    });

    it("人数は、はじめて参加した時だけ1人増やす", async () => {
        render(<InvitePage />);
        await userEvent.click(await screen.findByRole("button", { name: "このアルバムに参加する" }));
        expect(await screen.findByText("4人")).toBeInTheDocument();
        expect(screen.getByText("参加しました")).toBeInTheDocument();
    });

    it("この端末の控えにあるアルバムは、初めから参加済みの形", async () => {
        auth.current = { isAuthenticated: true, loading: false, userId: "me-2" };
        localStorage.setItem("journey:joined-albums:me-2", JSON.stringify([{ id: "alb-1", title: "北欧の冬", token: "x" }]));
        render(<InvitePage />);
        expect(await screen.findByText("参加しているアルバム")).toBeInTheDocument();
        expect(screen.queryByRole("button", { name: /参加する/ })).toBeNull();
        expect(screen.getByRole("link", { name: "写真を追加する" })).toBeInTheDocument();
    });

    // 招待リンクは共有されるので、同じ人が二度開くのは普通に起きる
    it("既に参加していれば、そう言う", async () => {
        mockUserFetch.mockResolvedValue({ ok: true, json: async () => ({ joined: true, already: true }) });
        render(<InvitePage />);
        await userEvent.click(await screen.findByRole("button", { name: /参加する/ }));
        await waitFor(() => expect(mockShowToast).toHaveBeenCalledWith(
            "すでにこのアルバムに参加しています", "success"));
        expect(screen.getByText("3人"), "増えていないのに人数を足している").toBeInTheDocument();
        // それでも導線は出す（写真は足せる）
        expect(await screen.findByRole("link", { name: /写真を追加/ })).toBeInTheDocument();
    });

    it("参加に失敗したら理由を出し、導線は出さない", async () => {
        mockUserFetch.mockResolvedValue({ ok: false, status: 403, _msg: "このアルバムは50人までです" });
        render(<InvitePage />);
        await userEvent.click(await screen.findByRole("button", { name: /参加する/ }));
        expect(await screen.findByRole("alert")).toHaveTextContent("このアルバムは50人までです");
        expect(screen.queryByRole("link", { name: /写真を追加/ })).toBeNull();
    });
});

/**
 * **見出しが1つあること。**
 *
 * 全141ページを実ブラウザで走査して出た（2026-09-12）。`/j` は
 * **成功したときだけ** h1 を持ち、読み込み中と失敗時は見出しが1つも
 * 無かった。読み上げは見出しでページを渡り歩くので、その2状態には
 * 入口が無い。**招待リンクは30日で失効する**ので、失敗の画面は実際に
 * 人が着地する。
 *
 * 足したのは `sr-only` の見出し＝**見た目は変えない**
 * （ホームが `9a5a9edc` で同じ形を使っている）。
 */
describe("招待ページ: 見出し", () => {
    it("中身が出たら見出しがある", async () => {
        render(<InvitePage />);
        await screen.findByText("北欧の冬");
        expect(document.querySelectorAll("h1").length, "h1 が1つでない").toBe(1);
    });

    it("読み込み中でも見出しがある", async () => {
        // 解決しない応答＝読み込み中のまま
        mockUserPublicFetch.mockReset().mockReturnValue(new Promise(() => {}));
        render(<InvitePage />);
        expect((await screen.findByRole("status")).textContent).toContain("読み込み中");
        expect(document.querySelectorAll("h1").length, "読み込み中に見出しが無い").toBe(1);
    });

    it("失効した招待でも見出しがある（ここに人が着地する）", async () => {
        mockUserPublicFetch.mockReset().mockResolvedValue(
            Object.assign({ ok: false, status: 410, json: async () => ({}) }, { _msg: "この招待リンクは期限切れです" }),
        );
        render(<InvitePage />);
        await waitFor(() => expect(screen.getByRole("alert")).toBeInTheDocument());
        expect(document.querySelectorAll("h1").length, "失敗の画面に見出しが無い").toBe(1);
    });
});

// 2026-11-04（札 #478）: 参加したら端末に覚える（アルバムの頁の「参加しているアルバム」）
describe("招待ページ: 参加したアルバムを覚える", () => {
    it("参加できたら、この端末の控えに入る（利用者ごとの鍵）", async () => {
        localStorage.clear();
        auth.current = { isAuthenticated: true, loading: false, userId: "me-1" };
        render(<InvitePage />);
        await userEvent.click(await screen.findByRole("button", { name: /参加する/ }));
        await screen.findByRole("link", { name: /写真を追加する/ });
        expect(JSON.parse(localStorage.getItem("journey:joined-albums:me-1")!)).toEqual([
            { id: "alb-1", title: "北欧の冬", token: "a".repeat(32) },
        ]);
    });

    it("参加できなかったら覚えない", async () => {
        localStorage.clear();
        auth.current = { isAuthenticated: true, loading: false, userId: "me-1" };
        mockUserFetch.mockResolvedValue({ ok: false, status: 403, _msg: "参加できません" });
        render(<InvitePage />);
        await userEvent.click(await screen.findByRole("button", { name: /参加する/ }));
        expect(await screen.findByRole("alert")).toHaveTextContent("参加できません");
        expect(localStorage.getItem("journey:joined-albums:me-1")).toBeNull();
    });
});

describe("招待ページ: 合図を URL に残さない（2026-11-12・札 journey.photo-ios#545）", () => {
    it("開いたらすぐ t を URL から外し、外したあとも招待を引く", async () => {
        window.history.replaceState(null, "", `/j?t=${"a".repeat(32)}`);
        render(<InvitePage />);
        expect(window.location.search).toBe("");
        expect(await screen.findByText("北欧の冬")).toBeInTheDocument();
        expect(mockUserPublicFetch).toHaveBeenCalledWith(`/invites/${"a".repeat(32)}`);
        window.history.replaceState(null, "", "/");
    });
});
