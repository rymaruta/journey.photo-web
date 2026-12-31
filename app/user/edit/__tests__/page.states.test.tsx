import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { ROUTES } from "@/lib/routes";

const mockUserFetch = vi.hoisted(() => vi.fn());
const mockReplace = vi.hoisted(() => vi.fn());
const mockShowToast = vi.hoisted(() => vi.fn());
const q = vi.hoisted(() => ({ search: "id=p1" }));
vi.mock("../../../../lib/utils/api", async () => {
    const actual = await vi.importActual<typeof import("../../../../lib/utils/api")>("../../../../lib/utils/api");
    return { ...actual, userFetch: mockUserFetch };
});
vi.mock("next/navigation", () => ({
    useRouter: () => ({ push: vi.fn(), replace: mockReplace, back: vi.fn() }),
    useSearchParams: () => new URLSearchParams(q.search),
}));
vi.mock("../../../auth/context", () => ({
    useAuth: () => ({ isAuthenticated: true, isAdminUser: false, isGeneralUser: true, loading: false, userId: "me" }),
}));
vi.mock("../../../i18n/context", () => ({ useLocale: () => ({ locale: "ja" }) }));
vi.mock("../../../../lib/hooks/useToast", () => ({ useToast: () => ({ showToast: mockShowToast }) }));
vi.mock("@/lib/utils/log", () => ({ log: { warn: vi.fn(), error: vi.fn(), info: vi.fn() } }));

const EditPage = (await import("../page")).default;
const photo = (o = {}) => ({ id: "p1", src: "https://cdn/p1.jpg", title: "夕焼け", published: true, ...o });
const serve = (rows: unknown, ok = true) => mockUserFetch.mockImplementation(async () => ({ ok, status: ok ? 200 : 500, json: async () => rows }));

beforeEach(() => { q.search = "id=p1"; mockUserFetch.mockReset(); mockReplace.mockReset(); mockShowToast.mockReset(); });

describe("/user/edit: 開けないときの3つ", () => {
    it("読み込めない: もう一度読み込むと開く", async () => {
        serve({}, false);
        render(<EditPage />);
        expect(await screen.findByRole("heading", { level: 1, name: "写真を読み込めませんでした" })).toBeInTheDocument();
        expect(screen.queryByText("マイページで写真を選ぶ"), "失敗を「無い」と言っている").toBeNull();
        serve([photo()]);
        fireEvent.click(screen.getByRole("button", { name: "もう一度読み込む" }));
        expect(await screen.findByDisplayValue("夕焼け")).toBeInTheDocument();
    });

    it("見つからない: 送り返さず、マイページと下書きの2つを出す", async () => {
        serve([photo({ id: "other" })]);
        render(<EditPage />);
        expect(await screen.findByRole("heading", { level: 1, name: "この写真は見つかりませんでした" })).toBeInTheDocument();
        expect(screen.getByRole("link", { name: "マイページで写真を選ぶ" })).toHaveAttribute("href", ROUTES.USER_PROFILE("me"));
        expect(screen.getByRole("link", { name: "下書きを見る" })).toHaveAttribute("href", ROUTES.DRAFTS);
        expect(mockReplace).not.toHaveBeenCalled();
    });

    it("指定が無い: 写真を選ぶ道を出す", async () => {
        q.search = "";
        render(<EditPage />);
        expect(await screen.findByRole("heading", { level: 1, name: "編集する写真を選んでください" })).toBeInTheDocument();
        expect(mockUserFetch).not.toHaveBeenCalled();
    });

    // `save` は今の URL の写真へ書く。前の写真の欄を残すと、別の写真に上書きできてしまう
    it("別の写真に移って読めなかったら、前の写真の欄を残さない", async () => {
        serve([photo()]);
        const { rerender } = render(<EditPage />);
        await screen.findByDisplayValue("夕焼け");
        serve({}, false);
        q.search = "id=p2";
        rerender(<EditPage />);
        expect(await screen.findByText("写真を読み込めませんでした")).toBeInTheDocument();
        expect(screen.queryByRole("button", { name: "保存する" })).toBeNull();
    });
});

describe("/user/edit: 公開の状態", () => {
    it.each([
        ["全体に公開", {}, "だれでも見られます。検索にも出ます。"],
        ["フォロワーのみ", { audience: "followers" }, "フォロワーだけが見られます。"],
        ["親しい友達", { audience: "closeFriends" }, "親しい友達だけが見られます。"],
        ["下書き", { published: false }, "あなただけに見えます。"],
    ])("%s", async (_name, o, text) => {
        serve([photo(o)]);
        render(<EditPage />);
        const box = await screen.findByTestId("edit-visibility");
        expect(box).toHaveTextContent(text);
        if (_name !== "全体に公開") expect(box, "絞った写真に検索の話をしている").not.toHaveTextContent("検索");
    });
});

describe("/user/edit: 保存と欄", () => {
    // iOS の `EditPhotoView.form` と同じ順
    it("欄は、撮影地、題、説明、撮影日、詳しい設定、タグの順に並ぶ", async () => {
        serve([photo()]);
        const { container } = render(<EditPage />);
        await screen.findByDisplayValue("夕焼け");
        const ids = ["edit-location", "edit-title", "edit-description", "edit-date", "edit-details", "edit-tags"];
        const seen = [...container.querySelectorAll("[id]")].map((el) => el.id).filter((id) => ids.includes(id));
        expect(seen).toEqual(ids);
    });

    it("非公開にするのに失敗したら、そのボタンの名前で次の一手を言う。押し直すと消える", async () => {
        mockUserFetch.mockImplementation(async (_u: string, init?: { method?: string }) =>
            (init?.method === "PUT" ? { ok: false, status: 500, json: async () => ({}) } : { ok: true, json: async () => [photo()] }));
        render(<EditPage />);
        fireEvent.click(await screen.findByRole("button", { name: "非公開にする" }));
        expect(await screen.findByTestId("edit-save-error")).toHaveTextContent("もう一度「非公開にする」を押してください。");
        mockUserFetch.mockImplementation(() => new Promise(() => undefined));
        fireEvent.click(screen.getByRole("button", { name: "保存する" }));
        await waitFor(() => expect(screen.queryByTestId("edit-save-error")).toBeNull());
    });

    // 保存済みの最後のタグが候補の語でないと、打ちかけと見なして候補が1つも出なかった
    it("開いたときは、最後のタグが自分の語でも候補が並ぶ。候補を押しても付いているタグは消えない", async () => {
        serve([photo({ tags: ["夜景", "ブルーアワー"] })]);
        render(<EditPage />);
        fireEvent.click(await screen.findByRole("switch", { name: "タグ: 海" }));
        expect(screen.getByLabelText("タグ")).toHaveValue("夜景, ブルーアワー, 海, ");
    });
});
