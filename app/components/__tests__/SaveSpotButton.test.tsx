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
import { resetGuestSpotMigrationForTest } from "../../../lib/hooks/useSavedSpots";
import ToastContainer from "../Toast";

const render = (ui: React.ReactElement) => rtlRender(<ToastProvider>{ui}<ToastContainer /></ToastProvider>);
const ok = (slugs: string[]) => ({ ok: true, json: async () => ({ slugs }) });

beforeEach(() => {
    fetchMock.mockReset();
    auth.isAuthenticated = true;
    auth.loading = false;
});

describe("行きたいボタン", () => {
    it("入れていなければ押せる", async () => {
        fetchMock.mockResolvedValue(ok([]));
        render(<SaveSpotButton slug="パリ" name="パリ" locale="ja" />);
        const btn = await screen.findByRole("button", { name: "行きたい場所に入れる" });
        expect(btn).not.toBeDisabled();
        expect(btn.getAttribute("aria-pressed")).toBe("false");
    });

    it("入れたあとも字は「行きたい」のまま（幅が動かない）。真鍮の地と読み上げの名前が状態を言う", async () => {
        fetchMock.mockResolvedValue(ok(["パリ"]));
        render(<SaveSpotButton slug="パリ" name="パリ" locale="ja" />);
        const btn = await screen.findByRole("button", { name: "行きたい場所に入っています。押すと外します" });
        expect(btn.getAttribute("aria-pressed")).toBe("true");
        expect(btn.textContent).toBe("行きたい");
        // 白い塗りにしない（隣の白い主ボタンと並んで、主が2つに見える）
        expect(btn.className).toContain("bg-accent/16");
        expect(btn.className).not.toContain("bg-primary");
    });

    it("すぐ上に主の操作がある所（tone=line）では、入れる前から高さ 44 の線のボタン", async () => {
        fetchMock.mockResolvedValue(ok([]));
        render(<SaveSpotButton slug="haguro" name="羽黒山" locale="ja" kind="spot" variant="primary" tone="line" />);
        const btn = await screen.findByRole("button", { name: "行きたい場所に入れる" });
        expect(btn.className).not.toMatch(/bg-(primary|accent-fill)/);
        expect(btn.className).toContain("ring-line-strong");
        expect(btn.style.minHeight).toBe("44px");
    });

    // **まだ分からない間は押させない**（`aria-pressed` も名乗らない）
    it("読み込み中は押せず、押されているとも名乗らない", () => {
        fetchMock.mockReturnValue(new Promise(() => { /* 返らない */ }));
        render(<SaveSpotButton slug="パリ" name="パリ" locale="ja" />);
        const btn = screen.getByRole("button", { name: "行きたい" });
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
        const btn = screen.getByRole("button", { name: "行きたい" });
        expect(btn).toBeDisabled();
        expect(btn.getAttribute("aria-pressed")).toBeNull();
    });

    it("押すと保存され、サーバーが返した一覧を映す", async () => {
        fetchMock.mockResolvedValueOnce(ok([]));
        render(<SaveSpotButton slug="パリ" name="パリ" locale="ja" />);
        const btn = await screen.findByRole("button", { name: "行きたい場所に入れる" });
        fetchMock.mockResolvedValueOnce(ok(["パリ"]));
        btn.click();
        await waitFor(() => expect(screen.getByRole("button", { name: "行きたい場所に入っています。押すと外します" })).toBeTruthy());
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
    it("既定は丸い札・板の旗の印・見た目の高さ36で当たり44・外箱あり", async () => {
        fetchMock.mockResolvedValue(ok([]));
        const { container } = render(<SaveSpotButton slug="パリ" name="パリ" locale="en" />);
        // 英語の字はアプリ、観光スポットの札と同じ「Want to go」（2026-12-02。以前は「Save to want-to-go」）
        const btn = await screen.findByRole("button", { name: "Add to Want to go" });
        expect(btn.className).toContain("rounded-full");
        expect(btn.className).not.toContain("rounded-field");
        expect(btn.style.minHeight).toBe("36px");
        expect(btn.className).toContain("before:h-[max(100%,44px)]");
        expect(btn.parentElement!.className).toContain("items-start");
        // 🔴 「行きたい」の印はどの形でも板の旗（`WantFlagIcon`）。しおり（heroicons の bookmark）に戻さない
        expect(container.querySelector("svg")!.getAttribute("data-icon")).toBe("want-flag");
        expect([...container.querySelectorAll("svg path")].map((p) => p.getAttribute("d"))).toEqual(["M6 21V4", "M6 4.5h11l-2.2 3.8L17 12H6"]);
    });

    it("🔴 丸い札も入れたあとは塗りの旗（形はどの画面でも同じ旗・札 #799）", async () => {
        fetchMock.mockResolvedValue(ok(["パリ"]));
        const { container } = render(<SaveSpotButton slug="パリ" name="パリ" locale="ja" />);
        await screen.findByRole("button", { name: "行きたい場所に入っています。押すと外します" });
        expect(container.querySelector("svg")!.getAttribute("data-icon")).toBe("want-flag-filled");
    });

    it("🔴 未ログインの丸い札も旗", async () => {
        auth.isAuthenticated = false;
        const { container } = render(<SaveSpotButton slug="パリ" name="パリ" locale="ja" />);
        await screen.findByRole("button", { name: "行きたい場所に入れる" });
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
            const btn = await screen.findByRole("button", { name: "行きたい場所に入れる" });
            fetchMock.mockResolvedValueOnce(ok(["SPOT-takaya-jinja"]));
            btn.click();
            await waitFor(() => expect(fetchMock).toHaveBeenLastCalledWith(
                "/user/spots",
                expect.objectContaining({ body: JSON.stringify({ slug: "SPOT-takaya-jinja" }) }),
            ));
        });

        /// 🔴 **同じ綴りの撮影地を保存していても、「保存済み」にならない。**
        /// 混ぜると、別の場所を保存したことになる
        it("同じ綴りの撮影地が保存済みでも、こちらは入っていないまま", async () => {
            fetchMock.mockResolvedValue(ok(["山中湖"]));
            render(<SaveSpotButton slug="山中湖" name="山中湖" locale="ja" kind="spot" />);
            expect(await screen.findByRole("button", { name: "行きたい場所に入れる" })).toBeTruthy();
        });

        it("頭の付いた鍵が保存済みなら、入っていると言う", async () => {
            fetchMock.mockResolvedValue(ok(["SPOT-山中湖"]));
            render(<SaveSpotButton slug="山中湖" name="山中湖" locale="ja" kind="spot" />);
            expect(await screen.findByRole("button", { name: "行きたい場所に入っています。押すと外します" })).toBeTruthy();
        });
    });

});

// 2026-12-16 判断（板の頁27d）: 未ログインの「行きたい」はこの端末に残し、登録したらアカウントへ移す
describe("未ログインの「行きたい」（この端末に残す）", () => {
    const stored = () => JSON.parse(localStorage.getItem("jp.guestSpots") ?? "null");
    beforeEach(() => {
        localStorage.clear();
        resetGuestSpotMigrationForTest();
        auth.isAuthenticated = false;
        window.history.replaceState({}, "", "/spots/fushimi-inari-taisha");
    });

    it("押すとこの端末に入り、知らせから登録と一覧へ行ける。サーバーには聞かない", async () => {
        render(<SaveSpotButton slug="fushimi-inari-taisha" name="伏見稲荷大社" locale="ja" kind="spot" variant="tile"
            image="/images/spots/f.jpg" place="京都府 京都市伏見区" />);
        const btn = screen.getByRole("button", { name: "行きたい" });
        btn.click();
        await waitFor(() => expect(screen.getByRole("button", { name: "保存済み" })).toBeTruthy());
        expect(stored()).toEqual([{ k: "SPOT-fushimi-inari-taisha", name: "伏見稲荷大社", image: "/images/spots/f.jpg", place: "京都府 京都市伏見区" }]);
        expect(await screen.findByText("行きたい場所に入れました")).toBeTruthy();
        expect(screen.getByText("この端末に残ります。新規登録すると、ほかの端末でも見られます")).toBeTruthy();
        const signup = new URL(screen.getByRole("link", { name: "新規登録する" }).getAttribute("href")!, "https://x.invalid");
        expect(signup.pathname).toBe("/signup");
        expect(signup.searchParams.get("next")).toBe("/spots/fushimi-inari-taisha");
        expect(signup.searchParams.get("via")).toBe("wish");
        expect(screen.getByRole("link", { name: "行きたい場所を見る" }).getAttribute("href")).toBe("/saved-spots");
        expect(fetchMock).not.toHaveBeenCalled();
    });

    it("もう一度押すと外れる", async () => {
        localStorage.setItem("jp.guestSpots", JSON.stringify([{ k: "SPOT-a" }]));
        render(<SaveSpotButton slug="a" name="a" locale="ja" kind="spot" />);
        screen.getByRole("button", { name: "行きたい場所に入っています。押すと外します" }).click();
        await waitFor(() => expect(screen.getByRole("button", { name: "行きたい場所に入れる" })).toBeTruthy());
        expect(localStorage.getItem("jp.guestSpots")).toBeNull();
    });

    it("50か所でいっぱいなら入れず、そう知らせる（黙って古いものを消さない）", async () => {
        localStorage.setItem("jp.guestSpots", JSON.stringify(Array.from({ length: 50 }, (_, i) => ({ k: `SPOT-s${i}` }))));
        render(<SaveSpotButton slug="new" name="new" locale="ja" kind="spot" />);
        screen.getByRole("button", { name: "行きたい場所に入れる" }).click();
        expect(await screen.findByText("この端末に残せるのは50か所までです")).toBeTruthy();
        // 起きた事と、次にできる事（登録と一覧）を分けて出す
        expect(screen.getByText("新規登録すると、もっと残せます。")).toBeTruthy();
        expect(screen.getByRole("link", { name: "新規登録する" })).toBeTruthy();
        expect(screen.getByRole("link", { name: "行きたい場所を見る" }).getAttribute("href")).toBe("/saved-spots");
        expect(stored()).toHaveLength(50);
        expect(stored().some((s: { k: string }) => s.k === "SPOT-new")).toBe(false);
    });

    it("ログインしたら、端末の分を古い順にアカウントへ送り、端末から消す", async () => {
        localStorage.setItem("jp.guestSpots", JSON.stringify([{ k: "SPOT-b" }, { k: "SPOT-a" }]));
        auth.isAuthenticated = true;
        let server: string[] = [];
        fetchMock.mockImplementation(async (url: string, init?: { method?: string; body?: string }) => {
            if (init?.method === "POST") server = [...server, JSON.parse(init.body!).slug];
            return ok(server);
        });
        render(<SaveSpotButton slug="a" name="a" locale="ja" kind="spot" />);
        await waitFor(() => expect(screen.getByRole("button", { name: "行きたい場所に入っています。押すと外します" })).toBeTruthy());
        const posts = fetchMock.mock.calls.filter((c) => c[1]?.method === "POST").map((c) => JSON.parse(c[1].body).slug);
        expect(posts).toEqual(["SPOT-a", "SPOT-b"]);
        expect(localStorage.getItem("jp.guestSpots")).toBeNull();
    });

    // 2026-12-30: 先に端末から全部消していたので、途中で閉じると、まだ送っていない場所がどこにも残らなかった
    it("🔴 2件目を送っている途中で閉じても、残りは端末にある。次に開くと続きから移る", async () => {
        const all = [{ k: "SPOT-c", name: "C" }, { k: "SPOT-b", name: "B" }, { k: "SPOT-a", name: "A" }];
        localStorage.setItem("jp.guestSpots", JSON.stringify(all));
        auth.isAuthenticated = true;
        let server: string[] = [];
        let hang = true;
        fetchMock.mockImplementation(async (url: string, init?: { method?: string; body?: string }) => {
            if (init?.method === "POST") {
                const { slug } = JSON.parse(init.body!);
                if (hang && slug === "SPOT-b") await new Promise(() => {}); // タブが閉じた（答えは来ない）
                server = [slug, ...server];
            }
            return ok(server);
        });
        const first = render(<SaveSpotButton slug="a" name="a" locale="ja" kind="spot" />);
        await waitFor(() => expect(fetchMock.mock.calls.filter((c) => c[1]?.method === "POST")).toHaveLength(2));
        expect(stored()).toEqual(all.slice(0, 2));

        first.unmount();
        resetGuestSpotMigrationForTest();
        hang = false;
        render(<SaveSpotButton slug="c" name="c" locale="ja" kind="spot" />);
        await waitFor(() => expect(screen.getByRole("button", { name: "行きたい場所に入っています。押すと外します" })).toBeTruthy());
        expect(server).toEqual(["SPOT-c", "SPOT-b", "SPOT-a"]);
        expect(localStorage.getItem("jp.guestSpots")).toBeNull();
    });

    it("ほかのタブが残りを先に移したら、引き直して「入っています」を出す", async () => {
        localStorage.setItem("jp.guestSpots", JSON.stringify([{ k: "SPOT-b" }, { k: "SPOT-a" }]));
        auth.isAuthenticated = true;
        let server: string[] = [];
        fetchMock.mockImplementation(async (url: string, init?: { method?: string; body?: string }) => {
            if (init?.method !== "POST") return ok(server);
            server = [JSON.parse(init.body!).slug, ...server];
            const seen = server;
            // こちらの1件目の答えが届く前に、ほかのタブが2件目を移し終えた
            server = ["SPOT-b", ...server];
            localStorage.removeItem("jp.guestSpots");
            return ok(seen);
        });
        render(<SaveSpotButton slug="b" name="b" locale="ja" kind="spot" />);
        await waitFor(() => expect(screen.getByRole("button", { name: "行きたい場所に入っています。押すと外します" })).toBeTruthy());
        expect(fetchMock.mock.calls.filter((c) => c[1]?.method === "POST")).toHaveLength(1);
    });

    it("途中の1件だけ送れなければ、その1件だけが端末に残る", async () => {
        localStorage.setItem("jp.guestSpots", JSON.stringify([{ k: "SPOT-c" }, { k: "SPOT-b" }, { k: "SPOT-a" }]));
        auth.isAuthenticated = true;
        let server: string[] = [];
        fetchMock.mockImplementation(async (url: string, init?: { method?: string; body?: string }) => {
            if (init?.method === "POST") {
                const { slug } = JSON.parse(init.body!);
                if (slug === "SPOT-b") return { ok: false, json: async () => ({}) };
                server = [slug, ...server];
            }
            return ok(server);
        });
        render(<SaveSpotButton slug="c" name="c" locale="ja" kind="spot" />);
        await waitFor(() => expect(screen.getByRole("button", { name: "行きたい場所に入っています。押すと外します" })).toBeTruthy());
        expect(server).toEqual(["SPOT-c", "SPOT-a"]);
        expect(stored()).toEqual([{ k: "SPOT-b" }]);
    });

    it("端末から消せないとき（書けない端末）も、送り続けない", async () => {
        localStorage.setItem("jp.guestSpots", JSON.stringify([{ k: "SPOT-a" }]));
        const off = vi.spyOn(Storage.prototype, "removeItem").mockImplementation(() => { throw new Error("書けない"); });
        try {
            auth.isAuthenticated = true;
            fetchMock.mockImplementation(async (url: string, init?: { method?: string }) => ok(init?.method === "POST" ? ["SPOT-a"] : []));
            render(<SaveSpotButton slug="a" name="a" locale="ja" kind="spot" />);
            await waitFor(() => expect(screen.getByRole("button", { name: "行きたい場所に入っています。押すと外します" })).toBeTruthy());
            await new Promise((r) => setTimeout(r, 20));
            expect(fetchMock.mock.calls.filter((c) => c[1]?.method === "POST")).toHaveLength(1);
        } finally {
            off.mockRestore();
        }
    });

    // 移している途中に別の頁を開いても、移す前の一覧を「決まったもの」として出さない
    it("🔴 移している途中に組まれた別のボタンは押させず、終わったら引き直す", async () => {
        localStorage.setItem("jp.guestSpots", JSON.stringify([{ k: "SPOT-b" }, { k: "SPOT-a" }]));
        auth.isAuthenticated = true;
        let server: string[] = [];
        let release: () => void = () => {};
        const gate = new Promise<void>((r) => { release = r; });
        fetchMock.mockImplementation(async (url: string, init?: { method?: string; body?: string }) => {
            if (init?.method === "POST") {
                await gate;
                server = [...server, JSON.parse(init.body!).slug];
            }
            return ok(server);
        });
        const first = render(<SaveSpotButton slug="a" name="a" locale="ja" kind="spot" />);
        await waitFor(() => expect(fetchMock.mock.calls.some((c) => c[1]?.method === "POST")).toBe(true));
        first.unmount();
        render(<SaveSpotButton slug="b" name="b" locale="ja" kind="spot" />);
        await new Promise((r) => setTimeout(r, 0));
        expect(screen.getByRole("button", { name: "行きたい" })).toBeDisabled();
        release();
        await waitFor(() => expect(screen.getByRole("button", { name: "行きたい場所に入っています。押すと外します" })).toBeTruthy());
    });

    it("送れなかった分は端末に残し、続けて送り直さない", async () => {
        localStorage.setItem("jp.guestSpots", JSON.stringify([{ k: "SPOT-a" }]));
        auth.isAuthenticated = true;
        fetchMock.mockImplementation(async (url: string, init?: { method?: string }) =>
            init?.method === "POST" ? { ok: false, json: async () => ({}) } : ok([]));
        render(<SaveSpotButton slug="a" name="a" locale="ja" kind="spot" />);
        await waitFor(() => expect(screen.getByRole("button", { name: "行きたい場所に入れる" })).toBeTruthy());
        await new Promise((r) => setTimeout(r, 20));
        expect(fetchMock.mock.calls.filter((c) => c[1]?.method === "POST")).toHaveLength(1);
        expect(JSON.parse(localStorage.getItem("jp.guestSpots")!)).toEqual([{ k: "SPOT-a" }]);
    });
});

// 登録までのどこで人が離れているかを数える（journey.photo-ios#432 の 5・2026-10-31）
describe("行きたいボタンの数え方（wish_tap）", () => {
    const gtag = vi.fn();
    beforeEach(() => {
        gtag.mockReset();
        (window as unknown as { gtag?: unknown }).gtag = gtag;
    });

    it("未ログインで押す → signed_in=0", () => {
        localStorage.clear();
        auth.isAuthenticated = false;
        render(<SaveSpotButton slug="hanauma-bay" name="ハナウマ湾" locale="ja" kind="spot" />);
        screen.getByRole("button", { name: "行きたい場所に入れる" }).click();
        expect(gtag).toHaveBeenCalledWith("event", "wish_tap", expect.objectContaining({ signed_in: 0, kind: "spot" }));
        // slug は送らない
        expect(JSON.stringify(gtag.mock.calls)).not.toContain("hanauma");
    });

    it("ログイン済みで保存する → signed_in=1・撮影地は kind=location", async () => {
        fetchMock.mockResolvedValueOnce(ok([]));
        render(<SaveSpotButton slug="パリ" name="パリ" locale="ja" />);
        const btn = await screen.findByRole("button", { name: "行きたい場所に入れる" });
        fetchMock.mockResolvedValueOnce(ok(["パリ"]));
        btn.click();
        await waitFor(() => expect(screen.getByRole("button", { name: "行きたい場所に入っています。押すと外します" })).toBeTruthy());
        expect(gtag).toHaveBeenCalledWith("event", "wish_tap", expect.objectContaining({ signed_in: 1, kind: "location" }));
    });

    it("外すときは数えない", async () => {
        fetchMock.mockResolvedValueOnce(ok(["パリ"]));
        render(<SaveSpotButton slug="パリ" name="パリ" locale="ja" />);
        const btn = await screen.findByRole("button", { name: "行きたい場所に入っています。押すと外します" });
        fetchMock.mockResolvedValueOnce(ok([]));
        btn.click();
        await waitFor(() => expect(screen.getByRole("button", { name: "行きたい場所に入れる" })).toBeTruthy());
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
        const pill = (await screen.findByRole("button", { name: "行きたい場所に入れる" })).querySelector("svg")!;
        expect(pill.getAttribute("data-icon")).toBe("want-flag");
        // 丸い札の旗も、いつも真鍮（iOS の小さい「行きたい」と同じ）
        expect(pill.getAttribute("class")).toContain("text-accent");
    });
});
