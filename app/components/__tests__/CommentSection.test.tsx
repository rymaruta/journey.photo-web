import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor, within } from "@testing-library/react";

// コメント欄の「断られた理由」の出し方。
//
// フック側だけを見るテストでは足りなかった。理由をフックの state に
// 入れて画面側が `lastError` を読む作りにしていたところ、画面側の
// submit は**その描画時点の値**を掴んでいるので、1回目の 429 では
// null のまま「投稿に失敗しました」が出て、2回目にようやく
// 1回目の文言が出ていた。フックの state は正しく更新されていたので、
// フックのテストは全部通っていた。だから画面ごと確かめる。

const mockUserFetch = vi.hoisted(() => vi.fn());
const mockUserPublicFetch = vi.hoisted(() => vi.fn());
const mockShowToast = vi.hoisted(() => vi.fn());

vi.mock("../../../lib/utils/api", async () => {
    const actual = await vi.importActual<typeof import("../../../lib/utils/api")>("../../../lib/utils/api");
    return {
        // **一覧を読む口は、ログイン中は認証つき（`GET /user/comments/{id}`）**（S-1）。
        // この画面はログイン中で、ここで見たいのは表示なので、読む口2つを
        // 同じ作り物（`mockUserPublicFetch`）に向ける。どちらの口を呼ぶかは
        // `useComments.test.tsx` が見る。投稿・削除は今までどおり `mockUserFetch`
        userFetch: (...a: unknown[]) => String(a[0]).startsWith("/user/comments/")
            ? mockUserPublicFetch(...a)
            : mockUserFetch(...a),
        userPublicFetch: mockUserPublicFetch,
        publicFetch: vi.fn(),
        readApiError: actual.readApiError,
        // 本物を使う（サーバー由来の 404 だけを「もう無い」と読む判定そのもの）
        isGoneResponse: actual.isGoneResponse,
        isMissingRouteResponse: actual.isMissingRouteResponse,
        // `useComments` がセッション切れを見分けるのに読む。**列挙式のモックは
        // 足りない export を「アクセスした瞬間に落ちる」形で教えてくれる**
        // ——ここが抜けていて、2通目のコメントでだけ落ちていた
        AUTH_REQUIRED_MESSAGE: actual.AUTH_REQUIRED_MESSAGE,
        NETWORK_UNREACHABLE_MESSAGE: actual.NETWORK_UNREACHABLE_MESSAGE,
    };
});

vi.mock("../../auth/context", () => ({
    useAuth: () => ({ isAuthenticated: true, userId: "me", loading: false }),
}));

vi.mock("../../../lib/hooks/useToast", () => ({
    useToast: () => ({ showToast: mockShowToast }),
}));

vi.mock("../UserAvatar", () => ({ default: () => <div /> }));

import CommentSection from "../CommentSection";
import { resetGuestPromptThrottle } from "../../../lib/hooks/useGuestPrompt";
import { AUTH_REQUIRED_MESSAGE } from "../../../lib/utils/api";

beforeEach(() => {
    resetGuestPromptThrottle();
    mockUserFetch.mockReset();
    mockUserPublicFetch.mockReset().mockResolvedValue({ ok: true, json: async () => ({ items: [], count: 0 }) });
    mockShowToast.mockReset();
});

async function typeAndSend(text: string) {
    render(<CommentSection photoId="p1" locale="ja" />);
    await waitFor(() => expect(mockUserPublicFetch).toHaveBeenCalled());
    fireEvent.change(screen.getByPlaceholderText("コメントを追加…"), { target: { value: text } });
    fireEvent.click(screen.getByRole("button", { name: "送信する" }));
}

/** ゴミ箱 →「このコメントを削除しますか」→ 削除 */
function deleteWithConfirm() {
    fireEvent.click(screen.getByRole("button", { name: "このコメントを削除する" }));
    const sheet = screen.getByRole("dialog", { name: "このコメントを削除しますか" });
    fireEvent.click(within(sheet).getByRole("button", { name: "削除する" }));
}

describe("CommentSection: 断られた理由の表示", () => {
    it("1回目の失敗でサーバーの文言が出る", async () => {
        mockUserFetch.mockResolvedValue({
            ok: false, status: 429,
            json: async () => ({ error: "同じ写真へのコメントは10件までです" }),
        });

        await typeAndSend("11件目");

        // 送れなかった知らせは、数秒で消えるトーストではなく入力欄の上に残す（2026-12-26）
        expect((await screen.findByTestId("comment-send-error")).textContent).toContain("同じ写真へのコメントは10件までです");
        expect(mockShowToast).not.toHaveBeenCalled();
        expect((screen.getByPlaceholderText("コメントを追加…") as HTMLTextAreaElement).value, "書いた文が消えた").toBe("11件目");
    });

    it("2回目に1回目の文言を出さない（別の理由には別の文言）", async () => {
        mockUserFetch.mockResolvedValue({
            ok: false, status: 429,
            json: async () => ({ error: "同じ写真へのコメントは10件までです" }),
        });
        await typeAndSend("11件目");
        await screen.findByTestId("comment-send-error");

        mockUserFetch.mockRejectedValue(new Error("offline"));
        // 断られた理由があるとき（同じ文では通らない）は「もう一度送る」と言わない
        fireEvent.click(screen.getByRole("button", { name: "送信する" }));
        expect(await screen.findByRole("button", { name: "もう一度送る" })).toBeTruthy();
        await waitFor(() => expect(screen.getByTestId("comment-send-error").textContent).toContain("コメントできませんでした。書いた文は残っています。"));
        expect(screen.getByTestId("comment-send-error").textContent).not.toContain("10件まで");
    });

    it("サーバーが理由を言わない失敗でも、書いた文が残っていることを言う", async () => {
        mockUserFetch.mockResolvedValue({ ok: false, status: 500, json: async () => ({ message: "Internal Server Error" }) });
        await typeAndSend("きれい");
        expect((await screen.findByTestId("comment-send-error")).textContent).toBe("コメントできませんでした。書いた文は残っています。");
    });

    // 送っている間にもう一度 Ctrl+Enter を押すと、1回目は届いているのに「できませんでした」が残っていた
    it("送っている間の Ctrl+Enter で失敗を出さない", async () => {
        let done!: (v: unknown) => void;
        mockUserFetch.mockImplementation(() => new Promise((r) => { done = r; }));
        await typeAndSend("いいね");
        fireEvent.keyDown(screen.getByPlaceholderText("コメントを追加…"), { key: "Enter", ctrlKey: true });
        await waitFor(() => expect(done).toBeTruthy());
        done({ ok: true, json: async () => ({ comment: { id: "c1", uid: "me", name: "私", text: "いいね", t: "2026-08-20T00:00:00Z" } }) });
        await waitFor(() => expect((screen.getByPlaceholderText("コメントを追加…") as HTMLTextAreaElement).value).toBe(""));
        expect(screen.queryByTestId("comment-send-error")).toBeNull();
    });

    it("通ったらトーストは出さず、入力欄を空にする", async () => {
        mockUserFetch.mockResolvedValue({
            ok: true,
            json: async () => ({ comment: { id: "c1", uid: "me", name: "私", text: "いいね", t: "2026-08-20T00:00:00Z" } }),
        });

        await typeAndSend("いいね");

        await waitFor(() => expect(screen.getByText("いいね")).toBeInTheDocument());
        expect(mockShowToast).not.toHaveBeenCalled();
        expect((screen.getByPlaceholderText("コメントを追加…") as HTMLTextAreaElement).value).toBe("");
    });
});

// 送ったコメントは先頭（新しい順・iOS と同じ）に出るが、入力欄は下に貼ってあるので画面の外に
// 出ることがある。送れたら先頭の1件を画面内へ送り、読み上げに1回だけ伝える（2026-10-21）
describe("CommentSection: 送ったコメントを見せる", () => {
    const posted = (id: string, text: string) => ({
        ok: true, json: async () => ({ comment: { id, uid: "me", name: "私", text, t: "2026-10-21T00:00:00Z" } }),
    });
    let scrolled: { el: Element; opts: ScrollIntoViewOptions | undefined }[] = [];
    const origScroll = Element.prototype.scrollIntoView;
    const origMatch = window.matchMedia;
    const setReduced = (reduce: boolean) => {
        Object.defineProperty(window, "matchMedia", {
            configurable: true, writable: true,
            value: (q: string) => ({ matches: reduce && q.includes("reduce"), addEventListener: vi.fn(), removeEventListener: vi.fn() }),
        });
    };
    beforeEach(() => {
        scrolled = [];
        Element.prototype.scrollIntoView = function (this: Element, opts?: boolean | ScrollIntoViewOptions) {
            scrolled.push({ el: this, opts: typeof opts === "object" ? opts : undefined });
        };
        mockUserPublicFetch.mockResolvedValue({ ok: true, json: async () => ({
            items: [{ id: "old", uid: "u1", name: "旅人", text: "前からある", t: "2026-08-01T00:00:00Z" }], count: 1,
        }) });
    });
    afterEach(() => {
        Element.prototype.scrollIntoView = origScroll;
        Object.defineProperty(window, "matchMedia", { configurable: true, writable: true, value: origMatch });
    });

    it("送れたら先頭（送った1件）を画面内へ送り、「コメントを送りました」を1回読み上げる", async () => {
        setReduced(false);
        mockUserFetch.mockResolvedValue(posted("new", "送った"));
        render(<CommentSection photoId="p1" locale="ja" />);
        await screen.findByText("前からある");
        const status = screen.getByTestId("comment-posted-status");
        expect(status.getAttribute("aria-live")).toBe("polite");
        expect(status.textContent).toBe("");
        fireEvent.change(screen.getByPlaceholderText("コメントを追加…"), { target: { value: "送った" } });
        fireEvent.click(screen.getByRole("button", { name: "送信する" }));
        await waitFor(() => expect(status.textContent).toBe("コメントを送りました"));
        // 並びは新しい順のまま（先頭が送った1件）
        const items = screen.getAllByRole("listitem");
        expect(items[0].textContent).toContain("送った");
        // 読み上げの文は描画と同時に出るが、スクロールは描画後の useEffect で起きる。
        // 負荷の高い CI で文のほうが先に見える瞬間があるので、スクロールの記録が入るまで待つ（2026-11-06）
        await waitFor(() => expect(scrolled).toHaveLength(1));
        expect(scrolled[0].el).toBe(items[0]);
        expect(scrolled[0].opts).toEqual({ block: "nearest", behavior: "smooth" });
    });

    it("動きを減らす設定なら滑らせない", async () => {
        setReduced(true);
        mockUserFetch.mockResolvedValue(posted("new", "送った"));
        render(<CommentSection photoId="p1" locale="en" />);
        await screen.findByText("前からある");
        fireEvent.change(screen.getByPlaceholderText("Add a comment…"), { target: { value: "送った" } });
        fireEvent.click(screen.getByRole("button", { name: "Post" }));
        await waitFor(() => expect(screen.getByTestId("comment-posted-status").textContent).toBe("Comment posted"));
        // スクロールは描画後の useEffect で起きる。文が先に見える瞬間があるので、記録が入るまで待つ（2026-11-06）
        await waitFor(() => expect(scrolled).toHaveLength(1));
        expect(scrolled[0].opts).toEqual({ block: "nearest", behavior: "auto" });
    });

    it("送れなかったら動かさず、読み上げもしない・開いただけでも動かさない", async () => {
        setReduced(false);
        mockUserFetch.mockResolvedValue({ ok: false, status: 500, json: async () => ({}) });
        render(<CommentSection photoId="p1" locale="ja" />);
        await screen.findByText("前からある");
        fireEvent.change(screen.getByPlaceholderText("コメントを追加…"), { target: { value: "x" } });
        fireEvent.click(screen.getByRole("button", { name: "送信する" }));
        await screen.findByTestId("comment-send-error");
        expect(scrolled).toHaveLength(0);
        expect(screen.getByTestId("comment-posted-status").textContent).toBe("");
    });
});

// 取得の失敗が「まだコメントがありません」と同じ見た目だった（SW-b2）。
// 付いているコメントが消えたように見える。失敗は失敗と伝えて再試行を出す。
describe("CommentSection: 一覧の取得失敗", () => {
    it("失敗は0件表示と混ぜず、再読み込みで立て直す", async () => {
        mockUserPublicFetch
            .mockResolvedValueOnce({ ok: false, status: 500, json: async () => ({}) })
            .mockResolvedValueOnce({ ok: true, json: async () => ({
                items: [{ id: "c1", uid: "u1", name: "旅人", text: "きれい", t: "2026-08-01T00:00:00Z" }],
                count: 1,
            }) });
        render(<CommentSection photoId="p1" locale="ja" />);

        expect(await screen.findByText(/コメントを読み込めませんでした/)).toBeInTheDocument();
        expect(screen.queryByText(/まだコメントがありません/)).toBeNull();

        fireEvent.click(screen.getByRole("button", { name: "もう一度読み込む" }));
        expect(await screen.findByText("きれい")).toBeInTheDocument();
    });
});

// 失敗表示中に投稿すると、投稿は成功しているのに一覧が「読み込めません
// でした」のままで自分のコメントが見えなかった（6641bed レビューの指摘）
describe("CommentSection: 失敗表示中の投稿", () => {
    it("投稿が成功したら一覧表示へ戻り、自分のコメントが見える", async () => {
        mockUserPublicFetch.mockResolvedValue({ ok: false, status: 500, json: async () => ({}) });
        mockUserFetch.mockResolvedValue({ ok: true, json: async () => ({
            comment: { id: "c9", uid: "me", name: "自分", text: "投稿できた", t: "2026-08-23T00:00:00Z" },
        }) });
        render(<CommentSection photoId="p1" locale="ja" />);
        expect(await screen.findByText(/コメントを読み込めませんでした/)).toBeInTheDocument();

        fireEvent.change(screen.getByPlaceholderText("コメントを追加…"), { target: { value: "投稿できた" } });
        fireEvent.click(screen.getByRole("button", { name: "送信する" }));

        expect(await screen.findByText("投稿できた")).toBeInTheDocument();
        expect(screen.queryByText(/読み込めませんでした/)).toBeNull();
    });
});

// ゴミ箱を1回押しただけで消えていた（2026-12-21）。アプリと同じ文で一度聞く
describe("CommentSection: 消す前の確かめ", () => {
    beforeEach(() => {
        mockUserPublicFetch.mockResolvedValue({ ok: true, json: async () => ({
            items: [{ id: "c1", uid: "u1", name: "けんじ", text: "きれい", t: "2026-08-23T00:00:00Z" }],
            count: 1,
        }) });
        mockUserFetch.mockResolvedValue({ ok: true, json: async () => ({ success: true }) });
    });

    it("ゴミ箱を押しただけでは消さず、誰のコメントかを言って聞く", async () => {
        render(<CommentSection photoId="p1" locale="ja" photoOwnerId="me" />);
        expect(await screen.findByText("きれい")).toBeInTheDocument();
        fireEvent.click(screen.getByRole("button", { name: "このコメントを削除する" }));

        const sheet = screen.getByRole("dialog", { name: "このコメントを削除しますか" });
        expect(sheet.textContent).toContain("けんじさんのコメントを削除します。元に戻せません。");
        expect(document.activeElement, "消す側に指が乗っている").toBe(within(sheet).getByRole("button", { name: "やめる" }));
        expect(mockUserFetch, "聞く前に消している").not.toHaveBeenCalled();
    });

    it("「やめる」と Escape では消さない", async () => {
        render(<CommentSection photoId="p1" locale="ja" photoOwnerId="me" />);
        expect(await screen.findByText("きれい")).toBeInTheDocument();

        fireEvent.click(screen.getByRole("button", { name: "このコメントを削除する" }));
        fireEvent.click(screen.getByRole("button", { name: "やめる" }));
        expect(screen.queryByRole("dialog")).toBeNull();

        fireEvent.click(screen.getByRole("button", { name: "このコメントを削除する" }));
        fireEvent.keyDown(document, { key: "Escape" });
        expect(screen.queryByRole("dialog")).toBeNull();

        expect(mockUserFetch).not.toHaveBeenCalled();
        expect(screen.getByText("きれい")).toBeInTheDocument();
    });

    it("「削除する」で、その1件を1回だけ消す", async () => {
        render(<CommentSection photoId="p1" locale="ja" photoOwnerId="me" />);
        expect(await screen.findByText("きれい")).toBeInTheDocument();
        deleteWithConfirm();
        expect(screen.queryByRole("dialog")).toBeNull();
        await waitFor(() => expect(screen.queryByText("きれい")).toBeNull());
        const dels = mockUserFetch.mock.calls.filter((c) => (c[1] as { method?: string } | undefined)?.method === "DELETE");
        expect(dels).toHaveLength(1);
        expect(dels[0][0]).toBe("/photos/p1/comments/c1");
    });
});

// コメント削除の失敗が無言だった（楽観削除→黙って戻る）。投稿は理由を
// 出すのに削除だけ無言、という非対称でもあった（SW-b3）
describe("CommentSection: 削除の失敗", () => {
    it("失敗したらトーストで伝える（黙って戻さない）", async () => {
        mockUserPublicFetch.mockResolvedValue({ ok: true, json: async () => ({
            items: [{ id: "c1", uid: "me", name: "自分", text: "消したい", t: "2026-08-23T00:00:00Z" }],
            count: 1,
        }) });
        mockUserFetch.mockResolvedValue({ ok: false, status: 500, json: async () => ({}) });

        render(<CommentSection photoId="p1" locale="ja" photoOwnerId="me" />);
        expect(await screen.findByText("消したい")).toBeInTheDocument();

        deleteWithConfirm();
        await waitFor(() => expect(mockShowToast).toHaveBeenCalledWith(
            "コメントを削除できませんでした", "error", undefined, undefined, undefined, "もう一度お試しください。"));
        // ロールバックされて残っている
        expect(screen.getByText("消したい")).toBeInTheDocument();
    });
});

// 別のタブ（や写真オーナー）が先に消していると、サーバーは 404 を返す。
// これを失敗と読んで巻き戻していたので、**消えたはずのコメントが一覧に
// 戻り**、「削除できませんでした」と出て、何度押しても同じことが起きた。
// 消えているなら目的は達成しているので、成功として扱う（CT-5）。
describe("CommentSection: 別タブで先に消されていた（404）", () => {
    it("消えたものは一覧に戻さず、取り直して収束する", async () => {
        // 1回目の一覧は残っている → 削除は 404（別タブが先に消した）
        // → 取り直すと本当に無い、という現実の順序を再現する
        mockUserPublicFetch
            .mockResolvedValueOnce({ ok: true, json: async () => ({
                items: [{ id: "c1", uid: "me", name: "自分", text: "消したい", t: "2026-08-23T00:00:00Z" }],
                count: 1,
            }) })
            .mockResolvedValue({ ok: true, json: async () => ({ items: [], count: 0 }) });
        const gone = { error: "コメントが見つかりません" };
        mockUserFetch.mockResolvedValue({
            ok: false, status: 404,
            clone: () => ({ json: async () => gone }),
            json: async () => gone,
        });

        render(<CommentSection photoId="p1" locale="ja" photoOwnerId="me" />);
        expect(await screen.findByText("消したい")).toBeInTheDocument();

        deleteWithConfirm();
        await waitFor(() => expect(screen.queryByText("消したい")).toBeNull());
        // **落ち着いてから見る。** 楽観削除で一瞬消えた窓を waitFor が拾うので、
        // ここで確かめないと巻き戻す実装でも通ってしまう（レビューが実測）
        await new Promise((r) => setTimeout(r, 50));
        expect(screen.queryByText("消したい")).toBeNull();
        expect(mockShowToast).not.toHaveBeenCalled();
    });
});

// ベースURLの設定ミスで API Gateway が返す 404（{"message":"Not Found"}）まで
// 成功にすると、消せていないのに「削除しました」になる。うちの API は理由を
// 必ず {error: "…"} で返すので、それだけを「もう無い」と読む。
describe("CommentSection: 設定ミスの 404 は成功にしない", () => {
    it("API Gateway 形式の 404 は失敗として扱う", async () => {
        mockUserPublicFetch.mockResolvedValue({ ok: true, json: async () => ({
            items: [{ id: "c1", uid: "me", name: "自分", text: "消したい", t: "2026-08-23T00:00:00Z" }],
            count: 1,
        }) });
        mockUserFetch.mockResolvedValue({
            ok: false, status: 404,
            clone: () => ({ json: async () => ({ message: "Not Found" }) }),
            json: async () => ({ message: "Not Found" }),
        });

        render(<CommentSection photoId="p1" locale="ja" photoOwnerId="me" />);
        expect(await screen.findByText("消したい")).toBeInTheDocument();

        deleteWithConfirm();
        await waitFor(() => expect(mockShowToast).toHaveBeenCalledWith(
            "コメントを削除できませんでした", "error", undefined, undefined, undefined, "もう一度お試しください。"));
        expect(screen.getByText("消したい")).toBeInTheDocument();   // 巻き戻る
    });
});


// 退会した人のプロフィールはもう無い（墓石になり、公開APIは空を返す）。
// リンクを出すと「開いても何も無いページ」へ誘うことになる。
describe("退会した人のコメント", () => {
    it("名前は出すが、プロフィールへのリンクは出さない", async () => {
        mockUserPublicFetch.mockResolvedValue({
            ok: true,
            json: async () => ({
                items: [
                    { id: "c1", uid: "gone", name: "退会したユーザー", text: "こんにちは", t: "2026-01-01T00:00:00Z", deleted: true },
                    { id: "c2", uid: "alive", name: "居る人", text: "やあ", t: "2026-01-02T00:00:00Z" },
                ],
                count: 2,
            }),
        });
        render(<CommentSection photoId="p1" photoOwnerId="owner" locale="ja" />);

        expect(await screen.findByText("退会したユーザー")).toBeInTheDocument();
        // 退会した人の名前はリンクになっていない
        expect(screen.getByText("退会したユーザー").closest("a")).toBeNull();
        // 生きている人は今までどおりリンク
        expect(screen.getByText("居る人").closest("a")).not.toBeNull();
    });
});

// コメントの時刻は iOS と同じ決まり（2026-11-30・`lib/utils/relativeTime.ts`）。
// 前は「今日」「昨日」「N日前」で、1年前のコメントが「500日前」と出ていた
describe("コメントの時刻", () => {
    it("7日より前は日付で出す（去年なら年を付ける）", async () => {
        mockUserPublicFetch.mockResolvedValue({
            ok: true,
            json: async () => ({
                items: [{ id: "c1", uid: "u1", name: "旅人", text: "きれい", t: "2025-06-15T12:00:00Z" }],
                count: 1,
            }),
        });
        render(<CommentSection photoId="p1" locale="ja" />);
        expect(await screen.findByText("2025年6月15日")).toBeInTheDocument();
        expect(screen.queryByText(/日前$/)).toBeNull();
    });
});

// **Ctrl/Cmd+Enter に IME のガードは付けない**（一度付けて、外した）。
//
// 変換確定に使われるのは Enter 単体で、修飾キー付きは IME が消費しない。
// それでも `isComposing` は「そのとき変換が生きているか」だけを見るので、
// 変換の要らない語（「ありがとう」）を打ち終えた直後も true のまま
// ——ガードを付けると**送信が黙って死ぬ**（Chromium で実測: 変換中の
// Ctrl+Enter は `ctrl=true isComposing=true` で届く）。
// `onChange` は変換中も発火するので `text` は画面と一致しており、
// 押した時点で見えている文字を送るのが正しい。
describe("CommentSection: 変換中の送信", () => {
    async function typeAndKey(text: string, key: Record<string, unknown>) {
        render(<CommentSection photoId="p1" locale="ja" />);
        await waitFor(() => expect(mockUserPublicFetch).toHaveBeenCalled());
        const box = screen.getByPlaceholderText("コメントを追加…");
        fireEvent.change(box, { target: { value: text } });
        fireEvent.keyDown(box, { key: "Enter", ctrlKey: true, ...key });
    }

    // **変換中でも送る。** 画面に出ている文字がそのまま飛ぶ
    it("変換中の Ctrl+Enter でも、見えている文字を送る", async () => {
        mockUserFetch.mockResolvedValue({ ok: true, json: async () => ({ id: "c1" }) });
        await typeAndKey("ありがとう", { keyCode: 13, isComposing: true });
        await waitFor(() => expect(mockUserFetch, "送信が黙って死んでいる").toHaveBeenCalled());
        const body = JSON.parse((mockUserFetch.mock.calls[0][1] as { body: string }).body);
        expect(body.text).toBe("ありがとう");
    });

    it("確定後の Ctrl+Enter も今までどおり投稿する", async () => {
        mockUserFetch.mockResolvedValue({ ok: true, json: async () => ({ id: "c1" }) });
        await typeAndKey("今日", { keyCode: 13, isComposing: false });
        await waitFor(() => expect(mockUserFetch).toHaveBeenCalled());
        const body = JSON.parse((mockUserFetch.mock.calls[0][1] as { body: string }).body);
        expect(body.text).toBe("今日");
    });

    // `disabled` にすると、送っている間にフォーカスが外れてスマホのキーボードが閉じ、続けて書けない
    it("送っている間も入力欄は押せなくならず、書き直しだけを止める", async () => {
        mockUserFetch.mockReturnValue(new Promise(() => {}));
        await typeAndKey("今日", { keyCode: 13, isComposing: false });
        const box = screen.getByRole("textbox", { name: "コメント" }) as HTMLTextAreaElement;
        await waitFor(() => expect(box.readOnly).toBe(true));
        expect(box.disabled).toBe(false);
    });

    // 修飾キーの無い Enter は今までどおり改行（送信しない）
    it("Enter だけでは送信しない", async () => {
        mockUserFetch.mockResolvedValue({ ok: true, json: async () => ({ id: "c1" }) });
        await typeAndKey("今日", { keyCode: 13, isComposing: false, ctrlKey: false });
        expect(mockUserFetch).not.toHaveBeenCalled();
    });
});

// **200 だが本文の形がおかしいとき、矛盾した画面になっていた。**
//
// 行のふるいを足したとき `?? []` にしたので、`items` が配列でなくても
// `count` はサーバー値がそのまま入る——見出し「コメント 3」＋本文
// 「まだコメントがありません。最初のひとことを。」が同時に出る。
// `loadError` の分岐は既にあるのに通っていなかった。
describe("CommentSection: 応答の形がおかしいとき", () => {
    it.each([
        ["items が配列でない", { items: { a: 1 }, count: 3 }],
        ["items が無い", { count: 3 }],
    ])("%s なら『まだコメントがありません』と混ぜない", async (_name, body) => {
        mockUserPublicFetch.mockResolvedValue({ ok: true, json: async () => body });
        render(<CommentSection photoId="p1" locale="ja" />);
        expect(await screen.findByText(/読み込めませんでした|失敗/),
            "0件と同じ見た目になっている").toBeInTheDocument();
        expect(screen.queryByText(/まだコメントがありません/)).toBeNull();
    });

    // 正常系: 本当に0件なら今までどおり
    it("本当に0件なら『まだコメントがありません』", async () => {
        mockUserPublicFetch.mockResolvedValue({ ok: true, json: async () => ({ items: [], count: 0 }) });
        render(<CommentSection photoId="p1" locale="ja" />);
        expect(await screen.findByText(/まだコメントがありません/)).toBeInTheDocument();
    });
});

// **セッションが切れて送れなかったときの案内。**
// 押す前に未ログインと分かった場合の案内（`auth-required`）が既にあるのに、
// 送ってから分かった場合はそこを通らず、日本語固定の定数が赤いトーストで
// 出ていた。同じことなので同じ口へ。
describe("CommentSection: セッションが切れていたとき", () => {
    it("赤い失敗ではなく、ログインの案内を出す", async () => {
        mockUserFetch.mockRejectedValue(new Error(AUTH_REQUIRED_MESSAGE));
        await typeAndSend("いいね");
        await waitFor(() => expect(mockShowToast).toHaveBeenCalled());
        // 2026-11-09: 「ログイン」のリンク付き（戻り先は今の頁・via=comment）
        expect(mockShowToast).toHaveBeenLastCalledWith("コメントするにはログインしてください", "info", 6000,
            { label: "新規登録する", href: expect.stringMatching(/^\/signup\?.*via=comment/) },
            { label: "ログインする", href: expect.stringMatching(/^\/login\?.*via=comment/) });
    });

    it("打った文字は消さない（送り直せる）", async () => {
        mockUserFetch.mockRejectedValue(new Error(AUTH_REQUIRED_MESSAGE));
        await typeAndSend("いいね");
        await waitFor(() => expect(mockShowToast).toHaveBeenCalled());
        expect((screen.getByPlaceholderText("コメントを追加…") as HTMLTextAreaElement).value).toBe("いいね");
    });
});
