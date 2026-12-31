import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import type { Photo } from "@/lib/data/photos";
import { ja } from "@/app/i18n/labels";

/**
 * 保存した写真（/saves）。**`/favorites`（いいねした写真）とは別のページ**
 * であることが画面から分かること、「まだ／失敗／0件」を混ぜないこと。
 */
const photos: Photo[] = [
    { id: "a", src: "https://cdn.example.com/uploads/a.jpg", title: { ja: "写真A" }, tags: [] },
    { id: "b", src: "https://cdn.example.com/uploads/b.jpg", title: { ja: "写真B" }, tags: [] },
    { id: "c", src: "https://cdn.example.com/uploads/c.jpg", title: { ja: "写真C" }, tags: [] },
] as unknown as Photo[];

const mockUserFetch = vi.hoisted(() => vi.fn());
const mockPublicFetch = vi.hoisted(() => vi.fn());
const auth = vi.hoisted(() => ({ isAuthenticated: true, loading: false }));

const photosState = vi.hoisted(() => ({ loaded: true, failed: false }));
const mockRetryPhotos = vi.hoisted(() => vi.fn());
vi.mock("../../../lib/hooks/usePhotos", () => ({
    usePhotos: () => ({ photos, loaded: photosState.loaded, failed: photosState.failed, retry: mockRetryPhotos }),
}));
vi.mock("../../i18n/context", () => ({ useLocale: () => ({ locale: "ja", labels: ja }) }));
vi.mock("../../auth/context", () => ({ useAuth: () => ({ ...auth, userId: auth.isAuthenticated ? "me" : null }) }));
vi.mock("@/lib/utils/log", () => ({ log: { warn: vi.fn(), error: vi.fn(), info: vi.fn() } }));
vi.mock("../../../lib/utils/api", async (importActual) => {
    const actual = await importActual<typeof import("../../../lib/utils/api")>();
    return { ...actual, userFetch: (...a: unknown[]) => mockUserFetch(...a), publicFetch: (...a: unknown[]) => mockPublicFetch(...a) };
});

const SavesPage = (await import("../page")).default;

/** 題の右の枚数（出していなければ null） */
const count = () => screen.queryByTestId("list-page-header-count")?.textContent ?? null;
const ok = (photoIds: string[]) => ({ ok: true, json: async () => ({ photoIds }) });

beforeEach(() => {
    auth.isAuthenticated = true;
    auth.loading = false;
    photosState.loaded = true;
    photosState.failed = false;
    mockRetryPhotos.mockReset();
    mockUserFetch.mockReset().mockResolvedValue(ok([]));
    mockPublicFetch.mockReset().mockResolvedValue({ ok: false, status: 404, json: async () => ({}) });
});

describe("保存した写真のページ", () => {
    it("`/user/saves` を引く（いいねの口は叩かない）", async () => {
        mockUserFetch.mockResolvedValue(ok(["b"]));
        render(<SavesPage />);
        await waitFor(() => expect(count()).toBe("1枚"));
        expect(mockUserFetch).toHaveBeenCalledWith("/user/saves", expect.anything());
        for (const c of mockUserFetch.mock.calls) expect(String(c[0])).not.toContain("like");
    });

    // **いいねした写真と見分けが付くこと。** どちらも「集めた写真」に
    // 見えるので、題だけでなく「投稿者には伝わらない」ことも言う
    it("いいねした写真とは別物だと画面に書いてある", async () => {
        mockUserFetch.mockResolvedValue(ok(["b"]));
        render(<SavesPage />);
        expect(screen.getByRole("heading", { name: "保存" })).toBeTruthy();
        await waitFor(() => expect(screen.getByText("撮った人には知らされません。")).toBeTruthy());
        const link = screen.getByRole("link", { name: "いいねした写真を見る" });
        expect(link.getAttribute("href")).toBe("/favorites");
    });

    // **サーバーの並び（新しい順）を保つ。** `filter` だけで作ると、
    // 棚の順番がギャラリーの並びに化ける
    it("保存した順（新しい順）に並べる", async () => {
        mockUserFetch.mockResolvedValue(ok(["c", "a"]));
        render(<SavesPage />);
        await waitFor(() => expect(count()).toBe("2枚"));
        const shown = screen.getAllByText(/^写真[ABC]$/).map((el) => el.textContent);
        expect(shown).toEqual(["写真C", "写真A"]);
    });

    it("一覧に無い写真（非公開になったぶん）は出さない", async () => {
        mockUserFetch.mockResolvedValue(ok(["z", "a"]));
        render(<SavesPage />);
        await waitFor(() => expect(count()).toBe("1枚"));
    });

    // 聞いている途中に「0 件」と言い切ると、別の端末で保存したぶんが
    // 届く前に「無い」と読める
    it("届くまでは「0件」と言わない", () => {
        mockUserFetch.mockImplementation(() => new Promise(() => {}));
        render(<SavesPage />);
        expect(screen.queryByText(/まだ保存した写真がありません/)).toBeNull();
        expect(screen.getByRole("status").textContent).toContain("読み込み中");
    });

    it("取りに行って失敗した回は、黙って空の棚を出さない", async () => {
        mockUserFetch.mockResolvedValue({ ok: false, status: 500, json: async () => ({}) });
        render(<SavesPage />);
        const alert = await screen.findByRole("alert");
        expect(alert.textContent).toContain("読み込めませんでした");

        mockUserFetch.mockResolvedValue(ok(["a"]));
        fireEvent.click(screen.getByRole("button", { name: "もう一度読み込む" }));
        await waitFor(() => expect(count()).toBe("1枚"));
    });

    // **失敗を「まだありません」と言い換えない。** 警告を出したうえで
    // 「保存した写真はまだありません。しおりを押すとここに集まります」も
    // 一緒に出していたので、読み込めていないだけなのに「保存が消えた」と
    // 読める。`/favorites` は端末の控えで隠れるが、ここは控えを持たない
    it("失敗した回に「0件」「まだありません」と言わない", async () => {
        mockUserFetch.mockResolvedValue({ ok: false, status: 500, json: async () => ({}) });
        render(<SavesPage />);
        await screen.findByRole("alert");
        expect(screen.queryByText(/まだ保存した写真がありません/)).toBeNull();
        expect(screen.queryByText(/「保存する」を押すと、ここに並びます/)).toBeNull();
        expect(count()).toBeNull();
    });

    // 棚が持っているのは ID だけ。写真の一覧が届いていなければ、保存が
    // 10件あっても0件に見える（手元の断面はビルド時のもので、そのあと
    // 保存した写真は API の一覧にしか無い）
    it("写真の一覧がまだ届いていないうちは「まだありません」と言わない", async () => {
        photosState.loaded = false;
        mockUserFetch.mockResolvedValue(ok(["a"]));
        render(<SavesPage />);
        await waitFor(() => expect(mockUserFetch).toHaveBeenCalled());
        expect(screen.queryByText(/まだ保存した写真がありません/)).toBeNull();
        // 件数は聞き終えるまで言わない
        expect(count()).toBeNull();
    });

    it("写真の一覧を取れなかった回も、失敗として扱う", async () => {
        photosState.loaded = false;
        photosState.failed = true;
        render(<SavesPage />);
        const alert = await screen.findByRole("alert");
        expect(alert.textContent).toContain("読み込めませんでした");
        expect(screen.queryByText(/まだ保存した写真がありません/)).toBeNull();
    });

    // 棚だけ読み直していたので、写真の一覧の失敗は何度押しても直らなかった
    it("写真の一覧を取れなかった回の「もう一度」は、写真の一覧を読み直す", async () => {
        photosState.loaded = false;
        photosState.failed = true;
        render(<SavesPage />);
        await screen.findByRole("alert");
        fireEvent.click(screen.getByRole("button", { name: "もう一度読み込む" }));
        expect(mockRetryPhotos, "押しても写真の一覧を読み直していない").toHaveBeenCalledTimes(1);
        expect(mockUserFetch, "読めている棚まで読み直している").toHaveBeenCalledTimes(1);
    });

    it("両方取れなかった回は、両方読み直す", async () => {
        photosState.loaded = false;
        photosState.failed = true;
        mockUserFetch.mockResolvedValue({ ok: false, status: 500, json: async () => ({}) });
        render(<SavesPage />);
        // 棚を待っている間は読み込み中のまま。ボタンが出るのは、棚の失敗も分かったあと
        fireEvent.click(await screen.findByRole("button", { name: "もう一度読み込む" }));
        await waitFor(() => expect(mockUserFetch).toHaveBeenCalledTimes(2));
        expect(mockRetryPhotos).toHaveBeenCalledTimes(1);
    });

    // **未ログインに「まだありません」と言わない。** 保存はログインした
    // 人の機能なので、0件なのではなく「まだ使えない」
    it("未ログインにはログインへの導線を出す（「まだありません」ではなく）", async () => {
        auth.isAuthenticated = false;
        render(<SavesPage />);
        const login = await screen.findByRole("link", { name: "ログインする" });
        expect(screen.queryByText(/まだ保存した写真がありません/)).toBeNull();
        expect(mockUserFetch).not.toHaveBeenCalled();
        // **戻り先を持たせる。** 素の `/login` だと、ログインしたあと
        // マイページへ飛ばされて、見に来た棚に戻れない
        expect(login.getAttribute("href")).toBe("/login?next=%2Fsaves");
        // 新規登録も同じ所に1回で（札 journey.photo-ios#630、2026-11-15）
        expect(screen.getByRole("link", { name: "新規登録する" }).getAttribute("href")).toBe("/signup?next=%2Fsaves");
    });

    it("ログイン中で0件なら、押し方を案内する", async () => {
        render(<SavesPage />);
        await waitFor(() => expect(screen.getByText(/まだ保存した写真がありません/)).toBeTruthy());
        expect(screen.getByText(/「保存する」を押すと、ここに並びます/)).toBeTruthy();
    });
});

// 2026-11-04（札 #478）: 見出しの型
describe("見出しの型", () => {
    it("単独の頁: 眉 → 明朝の題と枚数 → 一文。枚数は見出しの文に入れない", async () => {
        mockUserFetch.mockResolvedValue(ok(["b"]));
        render(<SavesPage />);
        const h1 = screen.getByRole("heading", { level: 1, name: "保存" });
        expect(h1.className).toContain("font-serif");
        await waitFor(() => expect(count()).toBe("1枚"));
    });

    it("中は「写真」と「行きたい場所」。いまの方に印（2026-12-31 owner）", () => {
        render(<SavesPage />);
        const links = [...screen.getByRole("navigation", { name: "保存した物" }).querySelectorAll("a")];
        expect(links.map((a) => [a.textContent, a.getAttribute("href"), a.getAttribute("aria-current")]))
            .toEqual([["写真", "/saves", "page"], ["行きたい場所", "/saved-spots", null]]);
    });

    it("保存した日常の写真（一覧に無い）も、保存した順に並ぶ", async () => {
        mockUserFetch.mockResolvedValue(ok(["d", "a"]));
        mockPublicFetch.mockResolvedValue({ ok: true, status: 200, json: async () => ({ id: "d", src: "https://cdn.example.com/d.jpg", kind: "daily" }) });
        const { container } = render(<SavesPage />);
        await waitFor(() => expect(count()).toBe("2枚"));
        expect(mockPublicFetch).toHaveBeenCalledTimes(1);
        expect([...new Set([...container.querySelectorAll('a[href^="/daily"], a[href^="/?photo"]')].map((a) => a.getAttribute("href")))]).toEqual(["/daily?id=d", "/?photo=a"]);
    });

    // 読めた写真は残し、並びの上に1行で知らせる（赤い字にしない）
    it("一部だけ読めなかった回は、読めた写真を残して1行で知らせる", async () => {
        photosState.failed = true;
        mockUserFetch.mockResolvedValue(ok(["b"]));
        render(<SavesPage />);
        expect((await screen.findByTestId("saves-partial")).textContent).toContain("読み込めなかった写真があります。");
        expect(screen.getByText("写真B")).toBeTruthy();
        expect(screen.queryByRole("alert")).toBeNull();
        // 全部ではないかもしれないので、枚数は言わない
        expect(count()).toBeNull();
        fireEvent.click(screen.getByRole("button", { name: "もう一度読み込む" }));
        expect(mockRetryPhotos).toHaveBeenCalledTimes(1);
    });

    // どちらの行き先もログインしてからの物なので、ログイン前は案内だけにする
    it("ログイン前は「マイページに戻る」も「いいねした写真を見る」も出さない", async () => {
        auth.isAuthenticated = false;
        render(<SavesPage />);
        await screen.findByRole("link", { name: "新規登録する" });
        expect(screen.queryByRole("link", { name: "マイページに戻る" })).toBeNull();
        expect(screen.queryByRole("link", { name: "いいねした写真を見る" })).toBeNull();
    });

    it("0件の一手は「写真を見に行く」（ホームへ）", async () => {
        render(<SavesPage />);
        const link = await screen.findByRole("link", { name: "写真を見に行く" });
        expect(link.getAttribute("href")).toBe("/");
    });
});
