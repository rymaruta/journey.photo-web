import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render as rtlRender, screen, waitFor } from "@testing-library/react";
import { ToastProvider } from "../../../lib/hooks/useToast";

/**
 * 「行きたい」ボタン。
 *
 * ここで固定したいのは、**3つの状態を混ぜないこと**:
 *
 *   まだ分からない … 押させない
 *   聞けなかった   … 押させない（**「保存していない」と混ぜない**）
 *   ログイン済み   … 押せる
 *
 * 混ぜると、保存済みのスポットが「行きたい」と表示され、押すと解除では
 * なく保存が飛ぶ——**その場で解除できない**状態になる。
 */
const auth = vi.hoisted(() => ({ isAuthenticated: true, loading: false }));
vi.mock("../../auth/context", () => ({ useAuth: () => auth }));

const fetchMock = vi.hoisted(() => vi.fn());
vi.mock("../../../lib/utils/api", () => ({ userFetch: fetchMock }));

import SaveSpotButton from "../SaveSpotButton";

const render = (ui: React.ReactElement) => rtlRender(<ToastProvider>{ui}</ToastProvider>);
const ok = (slugs: string[]) => ({ ok: true, json: async () => ({ slugs }) });

beforeEach(() => {
    fetchMock.mockReset();
    auth.isAuthenticated = true;
    auth.loading = false;
});

describe("行きたいボタン", () => {
    it("保存していなければ「行きたい」、押せる", async () => {
        fetchMock.mockResolvedValue(ok([]));
        render(<SaveSpotButton slug="パリ" name="パリ" locale="ja" />);
        const btn = await screen.findByRole("button", { name: "行きたい" });
        expect(btn).not.toBeDisabled();
        expect(btn.getAttribute("aria-pressed")).toBe("false");
    });

    it("保存済みなら「保存済み」", async () => {
        fetchMock.mockResolvedValue(ok(["パリ"]));
        render(<SaveSpotButton slug="パリ" name="パリ" locale="ja" />);
        const btn = await screen.findByRole("button", { name: "保存済み" });
        expect(btn.getAttribute("aria-pressed")).toBe("true");
    });

    // **まだ分からない間は押させない**（`aria-pressed` も名乗らない）
    it("読み込み中は押せず、押されているとも名乗らない", () => {
        fetchMock.mockReturnValue(new Promise(() => { /* 返らない */ }));
        render(<SaveSpotButton slug="パリ" name="パリ" locale="ja" />);
        const btn = screen.getByRole("button", { name: "読み込み中…" });
        expect(btn).toBeDisabled();
        expect(btn.getAttribute("aria-pressed")).toBeNull();
    });

    /**
     * **聞けなかった回を「保存していない」と混ぜない。**
     *
     * 一度 `pending` だけを見ていたので、失敗すると保存済みのスポットが
     * 「行きたい」と表示され、`aria-pressed=false` と読み上げられ、
     * 押すと解除ではなく保存が飛んでいた。
     */
    it("取得に失敗したら、押させず・押されているとも名乗らず・事情を出す", async () => {
        fetchMock.mockResolvedValue({ ok: false, json: async () => ({}) });
        render(<SaveSpotButton slug="パリ" name="パリ" locale="ja" />);
        const alert = await screen.findByRole("alert");
        expect(alert.textContent).toContain("読み込めませんでした");
        const btn = screen.getByRole("button", { name: "読み込み中…" });
        expect(btn).toBeDisabled();
        expect(btn.getAttribute("aria-pressed")).toBeNull();
    });

    it("押すと保存され、サーバーが返した一覧を映す", async () => {
        fetchMock.mockResolvedValueOnce(ok([]));
        render(<SaveSpotButton slug="パリ" name="パリ" locale="ja" />);
        const btn = await screen.findByRole("button", { name: "行きたい" });
        fetchMock.mockResolvedValueOnce(ok(["パリ"]));
        btn.click();
        await waitFor(() => expect(screen.getByRole("button", { name: "保存済み" })).toBeTruthy());
        expect(fetchMock).toHaveBeenLastCalledWith("/user/spots", expect.objectContaining({ method: "POST" }));
    });

    // 未ログインは**ボタンではなくログインへのリンク**（押してから断らない）
    /**
     * **公式撮影地ガイドのスポットは、頭の付いた鍵で保存する。**
     *
     * 撮影地の集約ページ（`/location/<スラッグ>`）と**同じ綴りでも別物**
     * ——owner:「対応関係が不明な項目を勝手に同一スポットとして統合しないで
     * ください」。鍵の形は `lib/utils/savedSpotKey.ts` 1つが持つ。
     */
    // 丸い札は**形を変えていない**（スポットのページだけ `tile` にした・2026-09-29）。印は 2026-12-02 から板の旗（札 journey.photo-ios#799）
    it("既定は丸い札・板の旗の印・高さ44・外箱あり", async () => {
        fetchMock.mockResolvedValue(ok([]));
        const { container } = render(<SaveSpotButton slug="パリ" name="パリ" locale="en" />);
        // 英語の字はアプリ、観光スポットの札と同じ「Want to go」（2026-12-02。以前は「Save to want-to-go」）
        const btn = await screen.findByRole("button", { name: "Want to go" });
        expect(btn.className).toContain("rounded-full");
        expect(btn.className).not.toContain("rounded-field");
        expect(btn.style.minHeight).toBe("44px");
        expect(btn.parentElement!.className).toContain("items-start");
        // 🔴 「行きたい」の印はどの形でも板の旗（`WantFlagIcon`）。しおり（heroicons の bookmark）に戻さない
        expect(container.querySelector("svg")!.getAttribute("data-icon")).toBe("want-flag");
        expect([...container.querySelectorAll("svg path")].map((p) => p.getAttribute("d"))).toEqual(["M6 21V4", "M6 4.5h11l-2.2 3.8L17 12H6"]);
    });

    it("🔴 丸い札も入れたあとは塗りの旗（形はどの画面でも同じ旗・札 #799）", async () => {
        fetchMock.mockResolvedValue(ok(["パリ"]));
        const { container } = render(<SaveSpotButton slug="パリ" name="パリ" locale="ja" />);
        await screen.findByRole("button", { name: "保存済み" });
        expect(container.querySelector("svg")!.getAttribute("data-icon")).toBe("want-flag-filled");
    });

    it("🔴 未ログインの丸い札（ログインへのリンク）も旗", async () => {
        auth.isAuthenticated = false;
        const { container } = render(<SaveSpotButton slug="パリ" name="パリ" locale="ja" />);
        await screen.findByTestId("wish-signup-link");
        expect(container.querySelector("svg")!.getAttribute("data-icon")).toBe("want-flag");
    });

    it("tile は英語でも短い文言（iOS と同じ Want to go）", async () => {
        fetchMock.mockResolvedValue(ok([]));
        render(<SaveSpotButton slug="パリ" name="パリ" locale="en" kind="spot" variant="tile" />);
        expect(await screen.findByRole("button", { name: "Want to go" })).toBeTruthy();
    });

    describe("公式スポット（kind=\"spot\"）", () => {
        it("送る鍵に頭が付く", async () => {
            fetchMock.mockResolvedValueOnce(ok([]));
            render(<SaveSpotButton slug="takaya-jinja" name="高屋神社" locale="ja" kind="spot" />);
            const btn = await screen.findByRole("button", { name: "行きたい" });
            fetchMock.mockResolvedValueOnce(ok(["SPOT-takaya-jinja"]));
            btn.click();
            await waitFor(() => expect(fetchMock).toHaveBeenLastCalledWith(
                "/user/spots",
                expect.objectContaining({ body: JSON.stringify({ slug: "SPOT-takaya-jinja" }) }),
            ));
        });

        /// 🔴 **同じ綴りの撮影地を保存していても、「保存済み」にならない。**
        /// 混ぜると、別の場所を保存したことになる
        it("同じ綴りの撮影地が保存済みでも、こちらは「行きたい」のまま", async () => {
            fetchMock.mockResolvedValue(ok(["山中湖"]));
            render(<SaveSpotButton slug="山中湖" name="山中湖" locale="ja" kind="spot" />);
            expect(await screen.findByRole("button", { name: "行きたい" })).toBeTruthy();
        });

        it("頭の付いた鍵が保存済みなら「保存済み」", async () => {
            fetchMock.mockResolvedValue(ok(["SPOT-山中湖"]));
            render(<SaveSpotButton slug="山中湖" name="山中湖" locale="ja" kind="spot" />);
            expect(await screen.findByRole("button", { name: "保存済み" })).toBeTruthy();
        });
    });

    // 2026-11-24（#432）: ログインの頁ではなく**登録の頁へ直に**。戻り先に合言葉を載せる
    it("未ログインなら登録の頁へのリンク（戻り先は今の頁＋合言葉）を出し、聞きに行かない", () => {
        auth.isAuthenticated = false;
        window.history.replaceState({}, "", "/spots/fushimi-inari-taisha");
        render(<SaveSpotButton slug="パリ" name="パリ" locale="ja" />);
        const link = screen.getByRole("link", { name: "行きたい" });
        const u = new URL(link.getAttribute("href")!, "https://x.invalid");
        expect(u.pathname).toBe("/signup");
        expect(u.searchParams.get("via")).toBe("wish");
        expect(u.searchParams.get("next")).toMatch(/^\/spots\/fushimi-inari-taisha\?wishAfterLogin=[0-9a-z]+$/);
        expect(fetchMock).not.toHaveBeenCalled();
    });
});

// 登録のあとで1回だけ「行きたい」に入れる（2026-11-24・札 journey.photo-ios#432）
describe("行きたいから登録へ（登録のあとで1回だけ保存）", () => {
    beforeEach(() => {
        sessionStorage.clear();
        window.history.replaceState({}, "", "/spots/fushimi-inari-taisha");
    });

    it("押した瞬間に、このタブへ鍵とスポット（名前・絵・地名）を書く", () => {
        auth.isAuthenticated = false;
        render(<SaveSpotButton slug="fushimi-inari-taisha" name="伏見稲荷大社" locale="ja" kind="spot" variant="tile"
            image="/images/spots/f.jpg" place="京都府 京都市伏見区" />);
        const link = screen.getByRole("link", { name: "行きたい" });
        link.addEventListener("click", (e) => e.preventDefault());
        link.click();
        const mark = JSON.parse(sessionStorage.getItem("jp.wishAfterLogin")!);
        const nonce = new URL(new URL(link.getAttribute("href")!, "https://x.invalid").searchParams.get("next")!, "https://x.invalid").searchParams.get("wishAfterLogin");
        expect(mark).toEqual(expect.objectContaining({ k: "SPOT-fushimi-inari-taisha", n: nonce, s: { name: "伏見稲荷大社", image: "/images/spots/f.jpg", place: "京都府 京都市伏見区" } }));
    });

    it("戻ってきた頁で印が合えば1回だけ保存し、印と URL の合言葉を消す", async () => {
        sessionStorage.setItem("jp.wishAfterLogin", JSON.stringify({ k: "SPOT-fushimi-inari-taisha", n: "n1", at: Date.now(), s: { name: "伏見稲荷大社" } }));
        window.history.replaceState({}, "", "/spots/fushimi-inari-taisha?wishAfterLogin=n1");
        fetchMock.mockResolvedValueOnce(ok([]));
        fetchMock.mockResolvedValueOnce(ok(["SPOT-fushimi-inari-taisha"]));
        render(<SaveSpotButton slug="fushimi-inari-taisha" name="伏見稲荷大社" locale="ja" kind="spot" variant="tile" />);
        await waitFor(() => expect(screen.getByRole("button", { name: "保存済み" })).toBeTruthy());
        expect(fetchMock.mock.calls.filter((c) => c[1]?.method === "POST")).toHaveLength(1);
        expect(sessionStorage.getItem("jp.wishAfterLogin")).toBeNull();
        expect(window.location.search).toBe("");
    });

    it("外から付けた合言葉だけでは保存しない（このタブの印が無い・別の鍵）", async () => {
        window.history.replaceState({}, "", "/spots/fushimi-inari-taisha?wishAfterLogin=n1");
        fetchMock.mockResolvedValue(ok([]));
        const { unmount } = render(<SaveSpotButton slug="fushimi-inari-taisha" name="伏見稲荷大社" locale="ja" kind="spot" variant="tile" />);
        await screen.findByRole("button", { name: "行きたい" });
        await new Promise((r) => setTimeout(r, 0));
        expect(fetchMock.mock.calls.filter((c) => c[1]?.method === "POST")).toHaveLength(0);
        expect(window.location.search).toBe("");
        unmount();
        sessionStorage.setItem("jp.wishAfterLogin", JSON.stringify({ k: "SPOT-other", n: "n2", at: Date.now(), s: { name: "x" } }));
        window.history.replaceState({}, "", "/spots/fushimi-inari-taisha?wishAfterLogin=n2");
        render(<SaveSpotButton slug="fushimi-inari-taisha" name="伏見稲荷大社" locale="ja" kind="spot" variant="tile" />);
        await screen.findByRole("button", { name: "行きたい" });
        await new Promise((r) => setTimeout(r, 0));
        expect(fetchMock.mock.calls.filter((c) => c[1]?.method === "POST")).toHaveLength(0);
    });

    it("もう入っていたら外さない（押し直しにならない）", async () => {
        sessionStorage.setItem("jp.wishAfterLogin", JSON.stringify({ k: "SPOT-fushimi-inari-taisha", n: "n1", at: Date.now(), s: { name: "伏見稲荷大社" } }));
        window.history.replaceState({}, "", "/spots/fushimi-inari-taisha?wishAfterLogin=n1");
        fetchMock.mockResolvedValue(ok(["SPOT-fushimi-inari-taisha"]));
        render(<SaveSpotButton slug="fushimi-inari-taisha" name="伏見稲荷大社" locale="ja" kind="spot" variant="tile" />);
        await screen.findByRole("button", { name: "保存済み" });
        await new Promise((r) => setTimeout(r, 0));
        expect(fetchMock.mock.calls.filter((c) => c[1]?.method === "POST" || c[1]?.method === "DELETE")).toHaveLength(0);
        expect(sessionStorage.getItem("jp.wishAfterLogin")).toBeNull();
    });
});

// 登録までのどこで人が離れているかを数える（journey.photo-ios#432 の 5・2026-10-31）
describe("行きたいボタンの数え方（wish_tap）", () => {
    const gtag = vi.fn();
    beforeEach(() => {
        gtag.mockReset();
        (window as unknown as { gtag?: unknown }).gtag = gtag;
    });

    it("未ログインで押す → signed_in=0・リンクに via=wish（登録の画面まで運ぶ印）", () => {
        auth.isAuthenticated = false;
        render(<SaveSpotButton slug="hanauma-bay" name="ハナウマ湾" locale="ja" kind="spot" />);
        const link = screen.getByRole("link", { name: "行きたい" });
        expect(link.getAttribute("href")).toContain("via=wish");
        link.addEventListener("click", (e) => e.preventDefault());
        link.click();
        expect(gtag).toHaveBeenCalledWith("event", "wish_tap", expect.objectContaining({ signed_in: 0, kind: "spot" }));
        // slug は送らない
        expect(JSON.stringify(gtag.mock.calls)).not.toContain("hanauma");
    });

    it("ログイン済みで保存する → signed_in=1・撮影地は kind=location", async () => {
        fetchMock.mockResolvedValueOnce(ok([]));
        render(<SaveSpotButton slug="パリ" name="パリ" locale="ja" />);
        const btn = await screen.findByRole("button", { name: "行きたい" });
        fetchMock.mockResolvedValueOnce(ok(["パリ"]));
        btn.click();
        await waitFor(() => expect(screen.getByRole("button", { name: "保存済み" })).toBeTruthy());
        expect(gtag).toHaveBeenCalledWith("event", "wish_tap", expect.objectContaining({ signed_in: 1, kind: "location" }));
    });

    it("外すときは数えない", async () => {
        fetchMock.mockResolvedValueOnce(ok(["パリ"]));
        render(<SaveSpotButton slug="パリ" name="パリ" locale="ja" />);
        const btn = await screen.findByRole("button", { name: "保存済み" });
        fetchMock.mockResolvedValueOnce(ok([]));
        btn.click();
        await waitFor(() => expect(screen.getByRole("button", { name: "行きたい" })).toBeTruthy());
        expect(gtag).not.toHaveBeenCalled();
    });
});

// 2026-12-02 判断: 「行きたい」の印は板の旗に1つ（観光スポットの札・写真の「次の旅へ」・スワイプ）。ハートは写真の「いいね」と紛れる
describe("「行きたい」の印", () => {
    it("観光スポットの札と写真の「次の旅へ」は真鍮の旗。入れたら塗った旗。丸い札も同じ旗（2026-12-02 札 #799）", async () => {
        fetchMock.mockResolvedValue(ok([]));
        const { unmount } = render(<SaveSpotButton slug="a" name="a" locale="ja" kind="spot" variant="tile" />);
        const tile = await screen.findByRole("button", { name: "行きたい" });
        expect(tile.querySelector("svg")!.getAttribute("data-icon")).toBe("want-flag");
        expect(tile.querySelector("svg")!.getAttribute("class")).toContain("text-accent");
        unmount();
        const trip = render(<SaveSpotButton slug="a" name="a" locale="ja" kind="spot" variant="trip" />);
        expect((await screen.findByRole("button", { name: "行きたい" })).querySelector("svg")!.getAttribute("data-icon")).toBe("want-flag");
        trip.unmount();
        fetchMock.mockResolvedValue(ok(["SPOT-a"]));
        const on = render(<SaveSpotButton slug="a" name="a" locale="ja" kind="spot" variant="tile" />);
        expect((await screen.findByRole("button", { name: "保存済み" })).querySelector("svg")!.getAttribute("data-icon")).toBe("want-flag-filled");
        on.unmount();
        fetchMock.mockResolvedValue(ok([]));
        render(<SaveSpotButton slug="a" name="a" locale="ja" />);
        const pill = (await screen.findByRole("button", { name: "行きたい" })).querySelector("svg")!;
        expect(pill.getAttribute("data-icon")).toBe("want-flag");
        // 丸い札は入れたあと白い塗りになるので、旗の色は字と同じ（真鍮を付けない・真鍮は黒地の上だけ）
        expect(pill.getAttribute("class")).not.toContain("text-accent");
    });
});
