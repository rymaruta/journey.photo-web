import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

// 「親しい友達」（iOS の CloseFriendsView と同じ）。API は前からあったのに、
// Web には呼ぶ画面が無かった。選ぶのはフォロー中の人から、保存は押したときに差分だけ。
const mockUserFetch = vi.hoisted(() => vi.fn());
const mockPublicFetch = vi.hoisted(() => vi.fn());
vi.mock("../../../../lib/utils/api", async (importActual) => ({
    ...(await importActual<typeof import("../../../../lib/utils/api")>()),
    userFetch: (...a: unknown[]) => mockUserFetch(...a),
    userPublicFetch: (...a: unknown[]) => mockPublicFetch(...a),
}));

const mockToast = vi.hoisted(() => vi.fn());
const mockLogout = vi.hoisted(() => vi.fn(async () => {}));
const mockReplace = vi.hoisted(() => vi.fn());
const auth = vi.hoisted(() => ({ isAuthenticated: true, loading: false }));
vi.mock("../../../../lib/hooks/useToast", () => ({ useToast: () => ({ showToast: mockToast }) }));
vi.mock("../../../auth/context", () => ({ useAuth: () => ({ ...auth, logout: mockLogout }) }));
vi.mock("../../../i18n/context", () => ({ useLocale: () => ({ locale: "ja" }) }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: mockReplace }) }));

import CloseFriends from "../CloseFriends";

const ok = (body: unknown) => Promise.resolve({ ok: true, json: async () => body });
function serve(closeIds: string[], following: unknown[], write: (url: string, method: string) => boolean | number = () => true, total?: number, listed?: number) {
    mockUserFetch.mockImplementation((url: string, init?: { method?: string }) => {
        const u = String(url);
        const m = init?.method;
        if (u === "/user/close-friends" && !m) return ok({ userIds: closeIds });
        if (u === "/users/me/following" && !m) return ok({ users: following, total: total ?? following.length, ...(listed !== undefined ? { listed } : {}) });
        if (m === "PUT" || m === "DELETE") {
            const r = write(u, m);
            return r === true ? ok({ success: true }) : Promise.resolve({ ok: false, status: r || 500, json: async () => ({ error: "だめ" }) });
        }
        return ok({});
    });
}
const writes = () => mockUserFetch.mock.calls
    .filter((c) => ["PUT", "DELETE"].includes((c[1] as { method?: string })?.method ?? ""))
    .map((c) => `${(c[1] as { method: string }).method} ${c[0]}`);
const view = () => render(<CloseFriends locale="ja" userId="me" />);
/** その人の行（行ごとが1つのチェック）。@名があれば名前の後ろに続く */
const pick = (name: string) => screen.findByRole("checkbox", { name: new RegExp(`^${name}( |$)`) });
const noPick = (name: string) => expect(screen.queryByRole("checkbox", { name: new RegExp(`^${name}( |$)`) })).toBeNull();
/** スマホの帯の「保存する」。PC の題の右にも同じ物がある（見える方は幅で決まる） */
const saveBtn = async () => within(await screen.findByTestId("settings-save-bar")).getByRole("button");

beforeEach(() => {
    mockUserFetch.mockReset();
    mockPublicFetch.mockReset().mockResolvedValue({ ok: false, status: 500, json: async () => ({}) });
});

describe("親しい友達", () => {
    it("フォロー中の人を並べ、選んである人は選択済みにし、人数を見出しの右に出す", async () => {
        serve(["u1"], [{ id: "u1", name: "山田" }, { id: "u2", name: "佐藤" }]);
        view();
        expect(await pick("山田")).toHaveAttribute("aria-checked", "true");
        expect(await pick("佐藤")).toHaveAttribute("aria-checked", "false");
        const heading = screen.getByRole("heading", { name: "フォロー中" });
        expect(heading.parentElement).toHaveTextContent("1人を選択中");
        // 選んだ人は同じ一覧の印で分かる。顔だけの列をもう1つ作らない
        expect(screen.getAllByText("山田")).toHaveLength(1);
        await userEvent.click(await pick("佐藤"));
        expect(heading.parentElement).toHaveTextContent("2人を選択中");
    });

    it("行を押しただけでは送らない。保存で差分だけを1人ずつ送る", async () => {
        serve(["u1"], [{ id: "u1", name: "山田" }, { id: "u2", name: "佐藤" }]);
        view();
        const save = await saveBtn();
        expect(save, "変えていないのに保存できる").toHaveAttribute("aria-disabled", "true");
        await userEvent.click(save);
        expect(writes()).toEqual([]);
        await userEvent.click(await pick("山田"));   // 外す
        await userEvent.click(await pick("佐藤"));   // 入れる
        expect(writes(), "押しただけで送っている").toEqual([]);
        expect(screen.getAllByText("2人の変更を、まだ保存していません").length).toBeGreaterThan(0);
        await userEvent.click(save);
        await waitFor(() => expect(writes()).toEqual(["DELETE /user/close-friends/u1", "PUT /user/close-friends/u2"]));
        await waitFor(() => expect(mockToast).toHaveBeenCalledWith("親しい友達を保存しました", "success"));
        expect(await saveBtn(), "保存したのにまだ押せる").toHaveAttribute("aria-disabled", "true");
    });

    it("途中で断られたら理由を出し、残りはもう一度押せば続きから送る", async () => {
        let failU3 = true;
        serve([], [{ id: "u2", name: "佐藤" }, { id: "u3", name: "鈴木" }],
            (url) => !(url.endsWith("/u3") && failU3));
        view();
        await userEvent.click(await pick("佐藤"));
        await userEvent.click(await pick("鈴木"));
        await userEvent.click(await saveBtn());
        expect(await screen.findByRole("alert")).toHaveTextContent("保存できませんでした。選んだ人は残っています。");
        failU3 = false;
        mockUserFetch.mock.calls.length = 0;
        await userEvent.click(await saveBtn());
        await waitFor(() => expect(writes(), "効いた分まで送り直している").toEqual(["PUT /user/close-friends/u3"]));
    });

    it("保存に失敗したあと選び直したら、「もう一度押してください」を下げる", async () => {
        serve([], [{ id: "u2", name: "佐藤" }], (url) => !url.endsWith("/u2"));
        view();
        await userEvent.click(await pick("佐藤"));
        await userEvent.click(await saveBtn());
        await screen.findByRole("alert");
        await userEvent.click(await pick("佐藤"));
        expect(await saveBtn()).toHaveAttribute("aria-disabled", "true");
        expect(screen.queryByText(/もう一度「保存する」を押してください/), "押せないボタンを押すよう言い続ける").toBeNull();
    });

    /**
     * **退会の印はフォロー一覧の `deleted: true` だけ。** 公開プロフィールは退会した人にも
     * 名前の無い人にも同じ 200 `{ userId }` を返すので、そちらでは分からない
     * （最初「404＝退会」と書いたが、本番では一度も当たらない判定だった）
     */
    it("フォロー中の一覧に出ない人も外せる。名前は公開プロフィールから引き、退会はフォロー一覧の印で出す", async () => {
        serve(["gone", "dead"], [{ id: "u2", name: "佐藤" }, { id: "dead", deleted: true }]);
        mockPublicFetch.mockImplementation((url: string) => {
            if (String(url) === "/profile/gone") return ok({ displayName: "古い友達", username: "old" });
            return ok({ userId: "x" });   // 本番の「未設定・退会」の応答
        });
        view();
        const outside = await screen.findByText("フォロー中の一覧に出ない人");
        // 探す欄 → 一覧に出ない人 → フォロー中（50人の下に埋めない）
        const before = (a: Element, b: Element) => !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
        expect(before(screen.getByPlaceholderText("名前で探す"), outside)).toBe(true);
        expect(before(outside, screen.getByRole("heading", { name: "フォロー中" }))).toBe(true);
        // **「フォローを外した人」と決めつけない**（まだフォロー中の古い人も来る）
        expect(screen.getByText(/一覧に入りきらない人/)).toBeInTheDocument();
        expect(await pick("退会したユーザー")).toHaveAttribute("aria-checked", "true");
        expect(mockPublicFetch.mock.calls.map((c) => String(c[0])), "退会と分かっている人まで引いた").toEqual(["/profile/gone"]);
        await userEvent.click(await pick("古い友達"));
        await userEvent.click(await saveBtn());
        await waitFor(() => expect(writes()).toEqual(["DELETE /user/close-friends/gone"]));
    });

    /** 一覧は新しい順に50人まで（`follow.ts` の FOLLOWING_PAGE）。黙って切らない */
    it("フォロー中が一覧に入りきらない（50人で切れた）ときは、そう伝える", async () => {
        const fifty = Array.from({ length: 50 }, (_, i) => ({ id: `f${i}`, name: `人${i}` }));
        serve([], fifty, () => true, 80);
        view();
        expect(await screen.findByText("フォロー中 80人のうち、新しい 50人を表示しています。")).toBeInTheDocument();
    });

    /** 見える人がちょうど50人（ブロック関係の人が総数にだけ入っている）なら、切れてはいない */
    it("見える人がちょうど50人なら、切れていないので言わない（listed で見る）", async () => {
        const fifty = Array.from({ length: 50 }, (_, i) => ({ id: `f${i}`, name: `人${i}` }));
        serve([], fifty, () => true, 53, 50);
        view();
        await pick("人0");
        expect(screen.queryByText(/人を表示しています/)).toBeNull();
    });

    it("listed が行より多ければ、切れているので言う", async () => {
        const fifty = Array.from({ length: 50 }, (_, i) => ({ id: `f${i}`, name: `人${i}` }));
        serve([], fifty, () => true, 80, 78);
        view();
        expect(await screen.findByText("フォロー中 80人のうち、新しい 50人を表示しています。")).toBeInTheDocument();
    });

    /** 総数は退会した人・ブロック関係の人も数えるので、切れていないのにずれる */
    it("総数とずれていても、50人に届いていなければ「新しい何人」とは言わない", async () => {
        serve([], [{ id: "u1", name: "山田" }], () => true, 3);
        view();
        await pick("山田");
        expect(screen.queryByText(/人を表示しています/)).toBeNull();
    });

    it("入りきるときは注記を出さない", async () => {
        serve([], [{ id: "u1", name: "山田" }]);
        view();
        await pick("山田");
        expect(screen.queryByText(/人を表示しています/)).toBeNull();
    });

    it("名前の無い人は @ユーザー名で出し、ユーザー名でも絞り込める", async () => {
        serve([], [{ id: "u1", name: "山田" }, { id: "u3", username: "tabibito" }]);
        view();
        expect(await pick("@tabibito")).toBeInTheDocument();
        await userEvent.type(screen.getByPlaceholderText("名前で探す"), "tabi");
        noPick("山田");
        expect(await pick("@tabibito")).toBeInTheDocument();
    });

    it("名前で絞り込める", async () => {
        serve([], [{ id: "u1", name: "山田" }, { id: "u2", name: "佐藤" }]);
        view();
        await pick("山田");
        await userEvent.type(screen.getByPlaceholderText("名前で探す"), "佐");
        noPick("山田");
        expect(await pick("佐藤")).toBeInTheDocument();
    });

    it("読み込めなかったら0人と区別して伝える", async () => {
        mockUserFetch.mockResolvedValue({ ok: false, json: async () => ({}) });
        view();
        expect(await screen.findByRole("alert")).toHaveTextContent("読み込めませんでした");
        expect(screen.queryByText(/まだフォローしている人がいません/)).toBeNull();
    });

    it("誰もフォローしていなければ、そう伝える", async () => {
        serve([], []);
        view();
        expect(await screen.findByText(/まだフォローしている人がいません/)).toBeInTheDocument();
    });

    it("フォロー中の一覧に出ない人のチェックを外しても、保存するまで行は残る（押し間違えたら付け直せる）", async () => {
        serve(["gone"], [{ id: "u2", name: "佐藤" }]);
        view();
        await userEvent.click(await pick("ユーザー"));
        expect(await pick("ユーザー")).toHaveAttribute("aria-checked", "false");
    });

    it("ログインが切れていたら、「保存する」を「ログインし直す」に替える", async () => {
        serve([], [{ id: "u2", name: "佐藤" }], () => 401);
        view();
        await userEvent.click(await pick("佐藤"));
        await userEvent.click(await saveBtn());
        expect(await screen.findByRole("alert")).toHaveTextContent("ログインが切れました。");
        expect(await saveBtn()).toHaveTextContent("ログインし直す");
        await userEvent.click(await saveBtn());
        await waitFor(() => expect(mockReplace).toHaveBeenCalled());
        expect(mockLogout).toHaveBeenCalled();
    });

    it("200人を超えたら、何人減らせばいいかを言い、保存させない", async () => {
        const ids = Array.from({ length: 202 }, (_, i) => `x${i}`);
        serve(ids, [{ id: "u2", name: "佐藤" }]);
        view();
        await userEvent.click(await pick("佐藤"));
        expect(screen.getByRole("alert")).toHaveTextContent("選べるのは200人までです。3人減らすと保存できます。");
        expect(await saveBtn()).toHaveAttribute("aria-disabled", "true");
    });

    it("合う人がいなければ、探す文字を消せる", async () => {
        serve([], [{ id: "u1", name: "山田" }]);
        view();
        await pick("山田");
        await userEvent.type(screen.getByPlaceholderText("名前で探す"), "みずき");
        expect(screen.getByText("「みずき」に合う人がいません")).toBeInTheDocument();
        await userEvent.click(screen.getByRole("button", { name: "探す文字を消す" }));
        expect(await pick("山田")).toBeInTheDocument();
    });
});
