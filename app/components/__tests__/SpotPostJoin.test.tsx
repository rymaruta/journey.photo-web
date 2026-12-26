import React from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, waitFor, act, fireEvent } from "@testing-library/react";

/**
 * 観光スポットの頁の投稿の誘いで、Apple か Google ですぐ登録する（2026-11-29 判断・`SpotPostJoin`）。
 *
 *  - ログインしていない人には Apple・Google のボタンとメールの道。今の「投稿する」のリンクは出さない
 *  - 入れたら、そのまま投稿の画面へ（スポットを運ぶ）
 *  - ログインしている人・状態が分からない間・ボタンを出せない間は、今のリンクのまま
 *  - ログインの途中（読み込み中が立つ）でもボタンを外さない
 *  - 誘いが画面に近づくまで、提供元の口もスクリプトも読まない
 */
const fetchMock = vi.hoisted(() => vi.fn());
vi.mock("../../../lib/utils/api", async (orig) => ({
    ...(await orig<typeof import("../../../lib/utils/api")>()),
    userPublicFetch: (...a: unknown[]) => fetchMock(...a),
}));
const auth = vi.hoisted(() => ({
    isAuthenticated: false,
    loading: false,
    loginWithTicket: vi.fn(),
}));
vi.mock("../../auth/context", () => ({ useAuth: () => auth }));
const push = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));
vi.mock("../../../lib/hooks/useToast", () => ({ useToast: () => ({ showToast: vi.fn() }) }));
/** 提供元のスクリプトの読み込み。既定はすぐ終わる。遅い読み込みを試すときは `hold()` で止め、`release()` で終える */
const script = vi.hoisted(() => {
    const s = { gate: Promise.resolve() as Promise<void>, release: () => {}, hold() { s.gate = new Promise<void>((r) => { s.release = r; }); } };
    return s;
});
vi.mock("../../../lib/auth/federated", async (orig) => ({
    ...(await orig<typeof import("../../../lib/auth/federated")>()),
    loadScript: () => script.gate,
}));

import SpotPostJoin from "../SpotPostJoin";

const APPLE_WEB = "com.journeyphoto.web";
const GOOGLE_WEB = "280167931666-00gh6an2dpgg2rsmrdn8phgapgcpsrv1.apps.googleusercontent.com";
const UPLOAD = "/user/upload?spot=ginzan-onsen";
const json = (status: number, body: unknown) => ({ ok: status >= 200 && status < 300, status, json: async () => body }) as unknown as Response;

let statusReply: Record<string, unknown>;
let appleState = "";
/**
 * 画面に近づいたかの見張り（IntersectionObserver）の偽物。誘いの見張り（上下 600px）だけを捕まえ、`autoFire` なら
 * 見張り始めた時点で「近い」と答える。next/link の見張りには何も答えない
 */
const realIO = window.IntersectionObserver;
let autoFire = true;
let fire: ((entries: Array<{ isIntersecting: boolean }>) => void) | null = null;
class FakeIO {
    private cb: ((entries: Array<{ isIntersecting: boolean }>) => void) | null = null;
    constructor(cb: (entries: Array<{ isIntersecting: boolean }>) => void, opts?: { rootMargin?: string }) {
        if (opts?.rootMargin === "600px 0px") { this.cb = cb; fire = cb; }
    }
    observe() { if (autoFire) this.cb?.([{ isIntersecting: true }]); }
    unobserve() {}
    disconnect() {}
    takeRecords() { return []; }
}
beforeEach(() => {
    script.gate = Promise.resolve();
    autoFire = true;
    fire = null;
    (window as unknown as { IntersectionObserver: unknown }).IntersectionObserver = FakeIO;
    localStorage.clear();
    auth.isAuthenticated = false;
    auth.loading = false;
    auth.loginWithTicket = vi.fn().mockResolvedValue({ success: true, userId: "sub-1" });
    push.mockReset();
    statusReply = { apple: { available: true, webClientId: APPLE_WEB }, google: { available: true, webClientId: GOOGLE_WEB } };
    fetchMock.mockReset().mockImplementation(async (path: string) => {
        const m = path.match(/^\/auth\/(apple|google)(\/status)?$/);
        if (m?.[2]) return json(200, statusReply[m[1]]);
        return json(200, { username: "u-1", challengeAnswer: "a", created: true });
    });
    (window as unknown as { AppleID: unknown }).AppleID = {
        auth: {
            init: (c: { state: string }) => { appleState = c.state; },
            signIn: async () => ({ authorization: { id_token: "apple.id.token", state: appleState } }),
        },
    };
    (window as unknown as { google: unknown }).google = {
        accounts: { id: { initialize: () => {}, renderButton: (el: HTMLElement) => { el.innerHTML = "<div role=button>Google で続行</div>"; } } },
    };
});
afterEach(() => {
    delete (window as unknown as { AppleID?: unknown }).AppleID;
    delete (window as unknown as { google?: unknown }).google;
    (window as unknown as { IntersectionObserver: unknown }).IntersectionObserver = realIO;
});

const view = () => render(
    <SpotPostJoin uploadHref={UPLOAD} isJa>
        <a href={UPLOAD}>ここで撮った写真を載せる</a>
    </SpotPostJoin>,
);

describe("SpotPostJoin", () => {
    it("🔴 ログインしていない人: Apple・Google と、押したあと何が起きるかの1行、メールの道。今のリンクは出さない", async () => {
        view();
        expect(await screen.findByRole("button", { name: "Apple で続ける" })).toBeTruthy();
        const join = screen.getByTestId("spot-post-join");
        expect(join.hidden).toBe(false);
        expect(join.textContent).toContain("Apple か Google で続けると、そのまま投稿の画面に進みます。");
        expect(screen.queryByRole("link", { name: "ここで撮った写真を載せる" })).toBeNull();
        // メールの道は登録の頁へ直に（戻り先は投稿の画面・来た理由は upload）
        expect(screen.getByRole("link", { name: "メールアドレスで登録する" }).getAttribute("href"))
            .toBe(`/signup?next=${encodeURIComponent(UPLOAD)}&via=upload`);
        // メールで登録済みの人の入口: ログインの頁へ（戻り先は同じ投稿の画面）
        expect(screen.getByRole("link", { name: "ログインする" }).getAttribute("href"))
            .toBe(`/login?next=${encodeURIComponent(UPLOAD)}&via=upload`);
    });

    it("🔴 Apple で入ったら、そのまま投稿の画面へ（スポットを運ぶ）", async () => {
        view();
        const btn = await screen.findByRole("button", { name: "Apple で続ける" });
        await waitFor(() => expect((btn as HTMLButtonElement).disabled).toBe(false));
        act(() => { fireEvent.click(btn); });
        await waitFor(() => expect(push).toHaveBeenCalledWith(UPLOAD));
        expect(auth.loginWithTicket).toHaveBeenCalledWith("u-1", "a");
    });

    it("ログインしている人と、状態がまだ分からない間は、今のリンクのまま（提供元の口も読まない）", async () => {
        auth.isAuthenticated = true;
        const { unmount } = view();
        expect(screen.getByRole("link", { name: "ここで撮った写真を載せる" })).toBeTruthy();
        expect(screen.queryByTestId("spot-post-join")).toBeNull();
        unmount();
        auth.isAuthenticated = false;
        auth.loading = true;
        view();
        expect(screen.getByRole("link", { name: "ここで撮った写真を載せる" })).toBeTruthy();
        expect(screen.queryByTestId("spot-post-join")).toBeNull();
        expect(fetchMock).not.toHaveBeenCalled();
    });

    it("サーバーが Web の宛先を返さない間は、今のリンクのまま（1行もメールの道も出さない）", async () => {
        statusReply = { apple: { available: true }, google: { available: false } };
        view();
        await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
        expect(screen.getByRole("link", { name: "ここで撮った写真を載せる" })).toBeTruthy();
        expect(screen.getByTestId("spot-post-join").hidden).toBe(true);
    });

    it("出せるのが Google だけなら、1行も Google だけを言う", async () => {
        statusReply = { apple: { available: false }, google: { available: true, webClientId: GOOGLE_WEB } };
        view();
        await waitFor(() => expect(screen.getByTestId("spot-post-join").hidden).toBe(false));
        expect(screen.getByTestId("spot-post-join").textContent).toContain("Google で続けると、そのまま投稿の画面に進みます。");
        expect(screen.queryByRole("button", { name: "Apple で続ける" })).toBeNull();
    });

    it("🔴 ログインの途中（読み込み中が立つ）でもボタンを外さない", async () => {
        const { rerender } = view();
        await screen.findByRole("button", { name: "Apple で続ける" });
        auth.loading = true;
        rerender(
            <SpotPostJoin uploadHref={UPLOAD} isJa>
                <a href={UPLOAD}>ここで撮った写真を載せる</a>
            </SpotPostJoin>,
        );
        expect(screen.getByRole("button", { name: "Apple で続ける" })).toBeTruthy();
        expect(screen.queryByRole("link", { name: "ここで撮った写真を載せる" })).toBeNull();
    });

    it("🔴 誘いが画面に近づくまで、提供元の口もスクリプトも読まない（近づいたら読む）", async () => {
        autoFire = false;
        view();
        await new Promise((r) => setTimeout(r, 0));
        expect(fetchMock).not.toHaveBeenCalled();
        expect(screen.getByRole("link", { name: "ここで撮った写真を載せる" })).toBeTruthy();
        expect(fire).not.toBeNull();
        act(() => { fire!([{ isIntersecting: true }]); });
        expect(await screen.findByRole("button", { name: "Apple で続ける" })).toBeTruthy();
        expect(fetchMock).toHaveBeenCalled();
    });

    it("英語の頁", async () => {
        render(
            <SpotPostJoin uploadHref={UPLOAD} isJa={false}>
                <a href={UPLOAD}>Share a photo</a>
            </SpotPostJoin>,
        );
        expect(await screen.findByRole("button", { name: "Continue with Apple" })).toBeTruthy();
        expect(screen.getByTestId("spot-post-join").textContent).toContain("Continue with Apple or Google to go straight to posting.");
        expect(screen.getByRole("link", { name: "Sign up with email" })).toBeTruthy();
        expect(screen.getByRole("link", { name: "Log in" }).getAttribute("href")).toBe(`/login?next=${encodeURIComponent(UPLOAD)}&via=upload`);
    });
});

/**
 * **1行の形（`lead`・2026-12-02 判断）。** 「みんなの写真」が0枚の行は、説明のすぐ下（最初の画面の中）にある。
 * Apple・Google の段を読み込みのあとに自動で差し替えると、行が崩れて下が押し下げられる。行はいつも同じ形にし、押したときだけ段を開く
 */
describe("SpotPostJoin の1行の形", () => {
    const row = () => render(
        <SpotPostJoin uploadHref={UPLOAD} isJa lead={<p>まだ写真がありません</p>}>
            <a href={UPLOAD}>最初の1枚を載せる</a>
        </SpotPostJoin>,
    );

    it("🔴 Apple と Google の設定があっても、行（文とボタン）は差し替えず、段は押すまで見せない", async () => {
        row();
        await waitFor(() => expect(screen.getByTestId("spot-post-join").querySelector("button")).toBeTruthy());
        expect(screen.getByRole("link", { name: "最初の1枚を載せる" })).toBeTruthy();
        expect(screen.getByText("まだ写真がありません")).toBeTruthy();
        const panel = screen.getByTestId("spot-post-join-panel");
        expect(panel.dataset.open).toBeUndefined();
        // 🔴 display:none（hidden）にしない。高さ 0・はみ出しを隠す・見えない形で、Google の部品が幅を測れるようにする
        expect(screen.getByTestId("spot-post-join").hidden).toBe(false);
        expect(panel.hasAttribute("hidden")).toBe(false);
        expect(panel.className.split(/\s+/)).toEqual(expect.arrayContaining(["h-0", "overflow-hidden", "invisible"]));
        // 隠れている間は、読み上げにもキーの順にも入らない
        expect(panel.hasAttribute("inert")).toBe(true);
        expect(panel.getAttribute("aria-hidden")).toBe("true");
        expect(screen.queryByRole("button", { name: "Apple で続ける" })).toBeNull();
    });

    it("押すと移らずに行の下へ段を開き、止まり先を「Apple で続ける」へ移す。行のボタンは aria-expanded。もう一度押せば投稿の画面へ", async () => {
        row();
        await waitFor(() => expect(screen.getByTestId("spot-post-join").querySelector("button")).toBeTruthy());
        const link = screen.getByRole("link", { name: "最初の1枚を載せる" });
        // 出せる宛先（ids）が親へ届くと、行のボタンが「開く」ボタンとして名乗る（それまで待つ）
        await waitFor(() => expect(link.getAttribute("aria-expanded")).toBe("false"));
        expect(link.getAttribute("aria-controls")).toBe("spot-post-join-panel");
        const first = new MouseEvent("click", { bubbles: true, cancelable: true });
        act(() => { link.dispatchEvent(first); });
        expect(first.defaultPrevented).toBe(true);
        const panel = screen.getByTestId("spot-post-join-panel");
        expect(panel.dataset.open).toBe("true");
        expect(panel.hasAttribute("inert")).toBe(false);
        expect(panel.className).not.toContain("invisible");
        expect(link.getAttribute("aria-expanded")).toBe("true");
        await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("button", { name: "Apple で続ける" })));
        // 行はそのまま（ボタンを消さない）
        expect(screen.getByRole("link", { name: "最初の1枚を載せる" })).toBe(link);
        const second = new MouseEvent("click", { bubbles: true, cancelable: true });
        link.dispatchEvent(second);
        expect(second.defaultPrevented).toBe(false);
    });

    it("🔴 押した回数を first_photo_tap で数える: 段を開いた1回だけ（もう1回・段の中のボタンは数えない）。観光スポットの名前は送らない", async () => {
        const gtag = vi.fn();
        (window as unknown as { gtag?: unknown }).gtag = gtag;
        try {
            row();
            const link = screen.getByRole("link", { name: "最初の1枚を載せる" });
            await waitFor(() => expect(link.getAttribute("aria-expanded")).toBe("false"));
            const sent = () => gtag.mock.calls.filter((c) => c[1] === "first_photo_tap").map((c) => c[2]);
            expect(sent()).toEqual([]);
            fireEvent.click(link);
            fireEvent.click(link);
            fireEvent.click(screen.getByTestId("spot-post-join-email"));
            expect(sent()).toEqual([{ placement: "spot", landing_type: expect.any(String) }]);
        } finally {
            delete (window as unknown as { gtag?: unknown }).gtag;
        }
    });

    it("ログインしている人が押しても first_photo_tap を1回（そのまま投稿の画面へ）", () => {
        const gtag = vi.fn();
        (window as unknown as { gtag?: unknown }).gtag = gtag;
        auth.isAuthenticated = true;
        try {
            row();
            fireEvent.click(screen.getByRole("link", { name: "最初の1枚を載せる" }));
            expect(gtag.mock.calls.filter((c) => c[1] === "first_photo_tap")).toHaveLength(1);
        } finally {
            delete (window as unknown as { gtag?: unknown }).gtag;
        }
    });

    it("Apple の部品の読み込みが段を開いたあとに終わっても、終わった時点で止まり先を「Apple で続ける」へ移す", async () => {
        // 2026-12-02: 開いた瞬間はまだ押せない（disabled）ので止まり先を移せず、body に残っていた（CI で時々落ちた）
        script.hold();
        row();
        const link = screen.getByRole("link", { name: "最初の1枚を載せる" });
        await waitFor(() => expect(link.getAttribute("aria-expanded")).toBe("false"));
        act(() => { link.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true })); });
        const apple = screen.getByRole("button", { name: "Apple で続ける" }) as HTMLButtonElement;
        expect(apple.disabled).toBe(true);
        expect(document.activeElement).not.toBe(apple);
        await act(async () => { script.release(); await script.gate; });
        await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("button", { name: "Apple で続ける" })));
    });

    it("段を出せない間（Web の宛先が無い）は、押せばそのまま投稿の画面へ", async () => {
        statusReply = { apple: { available: false }, google: { available: false } };
        row();
        await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
        const click = new MouseEvent("click", { bubbles: true, cancelable: true });
        const link = screen.getByRole("link", { name: "最初の1枚を載せる" });
        // 開くものが無いので、開くボタンとは名乗らない
        expect(link.hasAttribute("aria-expanded")).toBe(false);
        link.dispatchEvent(click);
        expect(click.defaultPrevented).toBe(false);
    });
});
