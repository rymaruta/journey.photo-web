import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { tripPeriodText } from "../../../lib/utils/tripDates";

// 旅行プランへの招待（`/t`・2026-11-12）。共同アルバムの招待（`/j`）と同じく:
//   - **見るのはログイン不要**・参加はログイン（戻り先つき）
//   - 断るときは理由をそのまま出す
//   - 参加したら旅行プランの頁へ

const mockUserPublicFetch = vi.hoisted(() => vi.fn());
const mockUserFetch = vi.hoisted(() => vi.fn());
const mockShowToast = vi.hoisted(() => vi.fn());
const auth = vi.hoisted(() => ({ current: { isAuthenticated: false, loading: false } as { isAuthenticated: boolean; loading: boolean } }));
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

const Page = (await import("../page")).default;
const trip = { title: "秋の金沢", startDate: "2026-11-23", endDate: "2026-11-24", memberCount: 2, spotCount: 4 };

beforeEach(() => {
    q.t = "a".repeat(32);
    auth.current = { isAuthenticated: false, loading: false };
    mockUserPublicFetch.mockReset().mockResolvedValue({ ok: true, json: async () => ({ trip }) });
    mockUserFetch.mockReset().mockResolvedValue({ ok: true, json: async () => ({ joined: true }) });
    mockShowToast.mockReset();
});

describe("旅行プランへの招待", () => {
    it("未ログインでも題と日付・人数・場所の数が見え、ログインへ戻り先つきで送る", async () => {
        render(<Page />);
        expect(await screen.findByRole("heading", { name: "秋の金沢" })).toBeInTheDocument();
        // 日程は1段、仲間と場所は2つの数（「〇〇: 値」の組として読まれる）
        const facts = [...document.querySelectorAll("dl dt")].map((dt) => [dt.textContent, dt.nextElementSibling?.textContent]);
        expect(facts).toEqual([["日程", tripPeriodText("2026-11-23", "2026-11-24", false)], ["仲間", "2人"], ["場所", "4か所"]]);
        expect(facts[0][1]).toContain("11月23日（月）〜24日（火）");
        // 中黒で区切らない（2026-11-12 の決まり）
        expect(document.querySelector("dl")!.textContent).not.toMatch(/[·・]/);
        // 参加すると何ができるかは、押す前に読める
        expect(screen.getByText(/参加すると、あなたの旅行プランに並びます/)).toBeInTheDocument();
        expect(mockUserPublicFetch).toHaveBeenCalledWith(`/trip-invites/${"a".repeat(32)}`);
        const login = screen.getByRole("link", { name: "ログインして参加する" });
        expect(login.getAttribute("href")).toBe(`/login?next=${encodeURIComponent(`/t?t=${"a".repeat(32)}`)}`);
        expect(screen.getByRole("link", { name: "新規登録する" }).getAttribute("href")).toBe(`/signup?next=${encodeURIComponent(`/t?t=${"a".repeat(32)}`)}`);
    });

    it("ログインしていれば「参加する」1回で参加し、旅行プランの頁へ", async () => {
        auth.current = { isAuthenticated: true, loading: false };
        render(<Page />);
        await userEvent.click(await screen.findByRole("button", { name: "参加する" }));
        expect(mockUserFetch).toHaveBeenCalledWith(`/trip-invites/${"a".repeat(32)}/join`, { method: "POST" });
        expect(await screen.findByRole("link", { name: "旅行プランを開く" })).toHaveAttribute("href", "/trips");
        // 押したボタンが消えるので、フォーカスは替わりの操作へ
        expect(screen.getByRole("link", { name: "旅行プランを開く" })).toHaveFocus();
    });

    it("日付の無いプランは日程の段を、場所が0なら場所の列を出さない", async () => {
        mockUserPublicFetch.mockResolvedValue({ ok: true, json: async () => ({ trip: { title: "いつか行く北欧", memberCount: 1, spotCount: 0 } }) });
        render(<Page />);
        await screen.findByRole("heading", { name: "いつか行く北欧" });
        expect([...document.querySelectorAll("dl dt")].map((d) => d.textContent)).toEqual(["仲間"]);
    });

    it.each([
        ["この招待リンクは期限が切れています。送った人にもう一度もらってください", /この招待リンクは\s期限が切れています/, "送った人にもう一度もらってください。"],
        ["この招待リンクは取り消されています", /この招待リンクは\s取り消されています/, "参加したいときは、送った人に 新しいリンクをもらってください。"],
    ])("断られたら理由を題に、することを文に分け、ホームへ戻す（%s）", async (_msg, title, message) => {
        mockUserPublicFetch.mockResolvedValue({ ok: false, status: 410, _msg });
        render(<Page />);
        expect(await screen.findByRole("heading", { level: 1, name: title })).toBeInTheDocument();
        expect(screen.getByRole("alert")).toHaveTextContent(message);
        expect(screen.getByRole("link", { name: "ホームに戻る" })).toHaveAttribute("href", "/");
        expect(screen.queryByRole("button", { name: "もう一度読み込む" })).toBeNull();
    });

    it("リンクが途中で切れていれば、口を叩かずにそう言う", async () => {
        q.t = "";
        render(<Page />);
        expect(await screen.findByRole("heading", { level: 1, name: /招待リンクが\s正しくありません/ })).toBeInTheDocument();
        expect(mockUserPublicFetch).not.toHaveBeenCalled();
    });

    it.each([
        ["通信が落ちた", () => mockUserPublicFetch.mockRejectedValueOnce(new Error("Failed to fetch"))],
        ["サーバーの不調", () => mockUserPublicFetch.mockResolvedValueOnce({ ok: false, status: 503, _msg: "混み合っています" })],
        ["理由の無い 404（口がまだ無い）", () => mockUserPublicFetch.mockResolvedValueOnce({ ok: false, status: 404 })],
    ])("%s ときはリンクのせいにせず、その場で読み直せる", async (_name, arrange) => {
        arrange();
        render(<Page />);
        expect(await screen.findByRole("alert")).toHaveTextContent("リンクはそのまま使えます。");
        expect(screen.queryByRole("link", { name: "ホームに戻る" })).toBeNull();
        await userEvent.click(screen.getByRole("button", { name: "もう一度読み込む" }));
        expect(await screen.findByRole("heading", { name: "秋の金沢" })).toBeInTheDocument();
    });

    it("ログインを確かめている間も札は出し、ボタンの場所だけ骨組みにする", async () => {
        auth.current = { isAuthenticated: false, loading: true };
        render(<Page />);
        await screen.findByRole("heading", { name: "秋の金沢" });
        expect(screen.getByRole("status")).toHaveTextContent("ログインを確かめています");
        expect(screen.queryByRole("link", { name: "ログインして参加する" })).toBeNull();
        expect(document.body.textContent).not.toContain("…");
    });

    it("参加している間は字を替えずに押せなくする", async () => {
        auth.current = { isAuthenticated: true, loading: false };
        mockUserFetch.mockReturnValue(new Promise(() => {}));
        render(<Page />);
        await userEvent.click(await screen.findByRole("button", { name: "参加する" }));
        const button = screen.getByRole("button", { name: "参加する" });
        expect(button).toHaveAttribute("aria-disabled", "true");
        await userEvent.click(button);
        expect(mockUserFetch).toHaveBeenCalledTimes(1);
    });

    it("参加できなかった理由は、お知らせではなくボタンのすぐ上に出す", async () => {
        auth.current = { isAuthenticated: true, loading: false };
        mockUserFetch.mockResolvedValueOnce({ ok: false, status: 403, _msg: "入れる旅行プランは50個までです。使わないものから抜けてください" })
            .mockRejectedValueOnce(new Error("Failed to fetch"));
        render(<Page />);
        await userEvent.click(await screen.findByRole("button", { name: "参加する" }));
        const alert = await screen.findByRole("alert");
        expect(alert).toHaveTextContent("入れる旅行プランは50個までです。 使わないものから抜けてください");
        // 理由が分かっているときに「もう一度お試しください」と言わない
        expect(alert).not.toHaveTextContent("もう一度");
        expect(alert.compareDocumentPosition(screen.getByRole("button", { name: "参加する" })) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
        await userEvent.click(screen.getByRole("button", { name: "参加する" }));
        await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("参加できませんでした。 もう一度お試しください。"));
        expect(mockShowToast).not.toHaveBeenCalled();
    });
});
