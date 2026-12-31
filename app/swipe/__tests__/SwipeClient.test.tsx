import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor, fireEvent, act } from "@testing-library/react";

// 撮影スポットを払う画面（`/swipe`・2026-11-11）。未ログインでも払える・結果はログインしてから・
// ログインして戻ったら端末の控えを送って消す（2026-12-16 から観光スポットの頁と同じ控え）・5枚で挟む札（窓で止めない）
const mockUserFetch = vi.hoisted(() => vi.fn());
const authState = vi.hoisted(() => ({
    current: { isAuthenticated: false, userId: null as string | null, loading: false },
}));
vi.mock("../../auth/context", () => ({ useAuth: () => authState.current }));
vi.mock("../../i18n/context", () => ({ useLocale: () => ({ locale: "ja" }) }));
vi.mock("../../../lib/utils/api", async (importOriginal) => ({
    ...(await importOriginal<Record<string, unknown>>()),
    userFetch: (...args: unknown[]) => mockUserFetch(...args),
}));
vi.mock("@/lib/utils/log", () => ({ log: { warn: vi.fn(), error: vi.fn(), info: vi.fn() } }));

import ToastProvider from "../../components/ToastProvider";
import SwipeClient from "../SwipeClient";

const CARDS = Array.from({ length: 30 }, (_, i) => ({
    slug: `s${i}`, name: `スポット${i}`, region: "北海道", src: `/images/spots/thumb/s${i}.jpg`, alt: `スポット${i}`,
    credit: { author: "作者", license: "CC BY-SA 4.0", licenseUrl: "https://creativecommons.org/licenses/by-sa/4.0/", sourceUrl: "https://commons.wikimedia.org/wiki/File:x.jpg" },
}));

beforeEach(() => {
    vi.useRealTimers();
    window.localStorage.clear();
    authState.current = { isAuthenticated: false, userId: null, loading: false };
    mockUserFetch.mockReset().mockResolvedValue({ ok: true, json: async () => ({ slugs: [] }) });
    vi.stubGlobal("fetch", vi.fn(async (url: string) => (url === "/app/data/swipe.json"
        ? { ok: true, status: 200, json: async () => CARDS }
        : { ok: false, status: 404, json: async () => ({}) })));
    // 動きを減らす設定にして、飛ばす間を待たずに決める
    vi.stubGlobal("matchMedia", (q: string) => ({ matches: q.includes("reduce"), addEventListener() {}, removeEventListener() {} }));
});

const show = () => render(<ToastProvider><SwipeClient /></ToastProvider>);
const currentSlug = () => screen.getByTestId("swipe-card").getAttribute("data-slug")!;
// 端末の控え（`lib/utils/guestSpots.ts`・新しい順）の鍵だけ
const wantsInStorage = () => (JSON.parse(window.localStorage.getItem("jp.guestSpots") ?? "[]") as { k: string }[]).map((g) => g.k);

describe("未ログインでも払える", () => {
    it("行きたい・見送る・ひとつ戻す（ボタン）。行きたいは端末に観光スポットの鍵だけ", async () => {
        show();
        await screen.findByTestId("swipe-card");
        const first = currentSlug();
        fireEvent.click(screen.getByTestId("swipe-want"));
        await waitFor(() => expect(currentSlug()).not.toBe(first));
        expect(wantsInStorage()).toEqual([`SPOT-${first}`]);
        expect(screen.getByTestId("swipe-count").textContent).toBe("この端末の行きたい場所 1か所");

        const second = currentSlug();
        fireEvent.click(screen.getByTestId("swipe-pass"));
        await waitFor(() => expect(currentSlug()).not.toBe(second));
        expect(wantsInStorage()).toEqual([`SPOT-${first}`]);

        // 戻す（見送った札が戻る）→ もう一度戻す（行きたいが外れる）
        fireEvent.click(screen.getByTestId("swipe-undo"));
        await waitFor(() => expect(currentSlug()).toBe(second));
        fireEvent.click(screen.getByTestId("swipe-undo"));
        await waitFor(() => expect(currentSlug()).toBe(first));
        expect(wantsInStorage()).toEqual([]);
        expect(mockUserFetch, "未ログインはサーバーへ送らない").not.toHaveBeenCalled();
    });

    it("キーボードの → ← でも同じ", async () => {
        show();
        await screen.findByTestId("swipe-card");
        const first = currentSlug();
        fireEvent.keyDown(window, { key: "ArrowRight" });
        await waitFor(() => expect(currentSlug()).not.toBe(first));
        expect(wantsInStorage()).toEqual([`SPOT-${first}`]);
    });

    // 2026-12-30: 本番の反映がここで1回止まった。札が画面に出てから、キーの受け付けが新しい札に替わるまでに
    // すき間があり（`useEffect` は描いたあとで走る）、その間のキーが捨てられていた
    it("札が画面に出た瞬間のキーも効く（すき間で捨てない）", async () => {
        let first: string | null = null;
        const seen = new MutationObserver(() => {
            const card = document.querySelector('[data-testid="swipe-card"]');
            if (!card || first !== null) return;
            first = card.getAttribute("data-slug");
            window.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight" }));
        });
        seen.observe(document.body, { childList: true, subtree: true });
        try {
            show();
            await waitFor(() => expect(first).not.toBeNull());
            await waitFor(() => expect(currentSlug()).not.toBe(first));
            expect(wantsInStorage()).toEqual([`SPOT-${first}`]);
        } finally {
            seen.disconnect();
        }
    });

    it("写真の出典を写真と一緒に出す（観光スポットの頁と同じ形）", async () => {
        show();
        await screen.findByTestId("swipe-card");
        expect(screen.getByTestId("topic-credit").textContent).toContain("CC BY-SA 4.0");
        expect(screen.getByTestId("topic-credit").textContent).toContain("作者");
    });

    it("足元は、この端末に残した分の一覧へ（地図はログインしてから）", async () => {
        show();
        await screen.findByTestId("swipe-card");
        expect(screen.getByTestId("swipe-map").getAttribute("href")).toBe("/saved-spots");
        expect(screen.getByTestId("swipe-map").textContent).toBe("行きたい場所を見る");
    });

    // 端末に残せるのは 50 か所まで。札は進めず、登録と一覧への道を知らせに付ける（観光スポットの頁と同じ）
    it("端末に残せる数いっぱいなら、札を進めずに次の一手を知らせる", async () => {
        window.localStorage.setItem("jp.guestSpots", JSON.stringify(Array.from({ length: 50 }, (_, i) => ({ k: `場所${i}` }))));
        show();
        await screen.findByTestId("swipe-card");
        const first = currentSlug();
        fireEvent.click(screen.getByTestId("swipe-want"));
        expect(await screen.findByText("この端末に残せるのは50か所までです")).toBeTruthy();
        expect(screen.getByTestId("toast-action").getAttribute("href")).toBe("/signup?next=%2Fswipe&via=swipe");
        expect(screen.getByTestId("toast-secondary-action").getAttribute("href")).toBe("/saved-spots");
        expect(currentSlug()).toBe(first);
    });

    it("1枚目の「ひとつ戻す」は使えないと伝える（消さない）", async () => {
        show();
        await screen.findByTestId("swipe-card");
        const undo = screen.getByRole("button", { name: "ひとつ戻す" });
        expect(undo.getAttribute("aria-disabled")).toBe("true");
        fireEvent.click(screen.getByTestId("swipe-pass"));
        await waitFor(() => expect(screen.getByTestId("swipe-undo").getAttribute("aria-disabled")).toBeNull());
    });
});

describe("挟む札（窓で止めない）", () => {
    it("5枚払って行きたいが1つ以上なら山の中に1枚。続けたら次は10枚あと", async () => {
        show();
        await screen.findByTestId("swipe-card");
        fireEvent.click(screen.getByTestId("swipe-want"));
        for (let i = 0; i < 3; i++) {
            const s = currentSlug();
            fireEvent.click(screen.getByTestId("swipe-pass"));
            await waitFor(() => expect(currentSlug()).not.toBe(s));
        }
        expect(screen.queryByTestId("swipe-pause"), "4枚ではまだ").toBeNull();
        fireEvent.click(screen.getByTestId("swipe-pass"));
        const pause = await screen.findByTestId("swipe-pause");
        expect(pause.textContent).toContain("選んだ1か所を地図と旅行プランで見る");
        // 未ログインは新規登録が主、ログインは下の文字のリンク（札 journey.photo-ios#630、2026-11-15）
        expect(screen.getByTestId("swipe-pause-action").getAttribute("href")).toBe("/signup?next=%2Fswipe&via=swipe");
        expect(screen.getByTestId("swipe-pause-action").textContent).toBe("新規登録して見る");
        expect(screen.getByTestId("swipe-pause-login").getAttribute("href")).toBe("/login?next=%2Fswipe&via=swipe");
        expect(screen.getByTestId("swipe-pause-login").textContent).toBe("ログインして見る");
        // 左へ払う（← キー）で続ける
        fireEvent.keyDown(window, { key: "ArrowLeft" });
        await screen.findByTestId("swipe-card");
        expect(screen.queryByTestId("swipe-pause")).toBeNull();
        for (let i = 0; i < 9; i++) {
            const s = currentSlug();
            fireEvent.click(screen.getByTestId("swipe-pass"));
            await waitFor(() => expect(currentSlug()).not.toBe(s));
        }
        expect(screen.queryByTestId("swipe-pause")).toBeNull();
        fireEvent.click(screen.getByTestId("swipe-pass"));
        await screen.findByTestId("swipe-pause");
    });

    it("行きたいが無ければ挟まない", async () => {
        show();
        await screen.findByTestId("swipe-card");
        for (let i = 0; i < 6; i++) {
            const s = currentSlug();
            fireEvent.click(screen.getByTestId("swipe-pass"));
            await waitFor(() => expect(currentSlug()).not.toBe(s));
        }
        expect(screen.queryByTestId("swipe-pause")).toBeNull();
    });
});

describe("次に開いたときは続きから", () => {
    it("払った札は出さない", async () => {
        window.localStorage.setItem("jp-swipe-seen", JSON.stringify(CARDS.slice(0, 29).map((c) => `SPOT-${c.slug}`)));
        show();
        await screen.findByTestId("swipe-card");
        expect(currentSlug()).toBe("s29");
    });
});

describe("ログインして戻った", () => {
    it("前の払う画面の控えも POST /user/spots で古い順に送って消し、山と足元の数に入れる", async () => {
        window.localStorage.setItem("jp-swipe-wants", JSON.stringify(["SPOT-s1", "SPOT-s2"]));
        authState.current = { isAuthenticated: true, userId: "me", loading: false };
        // サーバーは入れたものを上に積んで、今の一覧を返す
        const server: string[] = [];
        mockUserFetch.mockImplementation(async (_path: string, init?: RequestInit) => {
            if (init?.method === "POST") server.unshift(JSON.parse(String(init.body)).slug);
            return { ok: true, json: async () => ({ slugs: [...server] }) };
        });
        show();
        await screen.findByTestId("swipe-card");
        const posts = mockUserFetch.mock.calls.filter(([, init]) => (init as RequestInit | undefined)?.method === "POST");
        expect(posts.map(([path, init]) => [path, JSON.parse(String((init as RequestInit).body)).slug]))
            .toEqual([["/user/spots", "SPOT-s1"], ["/user/spots", "SPOT-s2"]]);
        expect(window.localStorage.getItem("jp-swipe-wants")).toBeNull();
        expect(window.localStorage.getItem("jp.guestSpots")).toBeNull();
        // 移した2か所は足元の数に入り、山には出ない
        expect(screen.getByTestId("swipe-count").textContent).toBe("行きたい場所 2か所");
        for (let i = 0; i < 28; i++) {
            const s = currentSlug();
            expect(["s1", "s2"]).not.toContain(s);
            fireEvent.click(screen.getByTestId("swipe-pass"));
            if (i < 27) await waitFor(() => expect(currentSlug()).not.toBe(s));
        }
    });

    it("ログイン中の行きたいはその場で行きたい場所へ・地図は本人の地図", async () => {
        authState.current = { isAuthenticated: true, userId: "me", loading: false };
        show();
        await screen.findByTestId("swipe-card");
        expect(screen.getByTestId("swipe-map").getAttribute("href")).toBe("/saved-spots/map");
        const first = currentSlug();
        await act(async () => { fireEvent.click(screen.getByTestId("swipe-want")); });
        await waitFor(() => expect(mockUserFetch).toHaveBeenCalledWith("/user/spots", expect.objectContaining({ method: "POST", body: JSON.stringify({ slug: `SPOT-${first}` }) })));
        expect(window.localStorage.getItem("jp.guestSpots")).toBeNull();
    });
});

describe("挟む札（ログイン中）", () => {
    // iOS は 2026-12-30 に旅行プランへ誘うのをやめ、もう入っていることを言う形にした
    it("題は「行きたい場所に入れました」。入れられなかった場所は数えず、主ボタンは行きたい場所の一覧へ", async () => {
        authState.current = { isAuthenticated: true, userId: "me", loading: false };
        let posts = 0;
        mockUserFetch.mockImplementation(async (_p: string, init?: RequestInit) => (init?.method === "POST"
            ? { ok: ++posts !== 2, json: async () => ({ slugs: [] }) } : { ok: true, json: async () => ({ slugs: [] }) }));
        show();
        await screen.findByTestId("swipe-card");
        for (const act_ of ["swipe-want", "swipe-want", "swipe-want", "swipe-pass"]) {
            const s = currentSlug();
            fireEvent.click(screen.getByTestId(act_));
            await waitFor(() => expect(currentSlug()).not.toBe(s));
        }
        fireEvent.click(screen.getByTestId("swipe-pass"));
        const pause = await screen.findByTestId("swipe-pause");
        await waitFor(() => expect(pause.textContent).toContain("選んだ2か所を行きたい場所に入れました"));
        expect(pause.textContent).toContain("マイページの「行きたい場所」で、いつでも見られます");
        expect(pause.textContent).not.toContain("旅行プラン");
        expect(screen.getByTestId("swipe-pause-action").getAttribute("href")).toBe("/saved-spots");
        expect(screen.getByTestId("swipe-pause-action").textContent).toBe("行きたい場所を見る");
    });
});

describe("読めないとき・全部見たとき", () => {
    // 一覧（行きたい場所）が読めない回に「0か所」と言い切らない
    it("行きたい場所の一覧が読めないときは、数を言わない", async () => {
        authState.current = { isAuthenticated: true, userId: "me", loading: false };
        mockUserFetch.mockResolvedValue({ ok: false, json: async () => ({}) });
        show();
        await screen.findByTestId("swipe-card");
        expect(screen.getByTestId("swipe-count").textContent).toBe("行きたい場所");
    });

    it("入れられなかったら、どこを入れられなかったかを名前で言い、数は増やさない", async () => {
        authState.current = { isAuthenticated: true, userId: "me", loading: false };
        mockUserFetch.mockImplementation(async (_p: string, init?: RequestInit) => (init?.method === "POST"
            ? { ok: false, json: async () => ({}) } : { ok: true, json: async () => ({ slugs: [] }) }));
        show();
        await screen.findByTestId("swipe-card");
        const name = screen.getByTestId("swipe-name").textContent;
        fireEvent.click(screen.getByTestId("swipe-want"));
        expect(await screen.findByText(`${name}を行きたい場所に入れられませんでした`)).toBeTruthy();
        expect(screen.getByTestId("swipe-count").textContent).toBe("行きたい場所 0か所");
    });

    it("全部入っているとき: 理由を言い、戻す札が無いので「ひとつ戻す」を出さない", async () => {
        authState.current = { isAuthenticated: true, userId: "me", loading: false };
        mockUserFetch.mockResolvedValue({ ok: true, json: async () => ({ slugs: CARDS.map((c) => `SPOT-${c.slug}`) }) });
        show();
        const done = await screen.findByTestId("swipe-done");
        expect(done.textContent).toContain("ここに出る観光スポットは、どれも行きたい場所に入っています。");
        expect(screen.queryByRole("button", { name: "ひとつ戻す" })).toBeNull();
        expect(screen.getByRole("link", { name: "行きたい場所を見る" }).getAttribute("href")).toBe("/saved-spots");
    });

    it("最後の1枚まで見たとき: 戻せる。ログイン前は、行き先が重なるので足元は数だけ", async () => {
        window.localStorage.setItem("jp-swipe-seen", JSON.stringify(CARDS.slice(0, 29).map((c) => `SPOT-${c.slug}`)));
        show();
        await screen.findByTestId("swipe-card");
        fireEvent.click(screen.getByTestId("swipe-want"));
        const done = await screen.findByTestId("swipe-done");
        expect(done.textContent).toContain("また開くと、続きから選べます。");
        expect(screen.queryByTestId("swipe-map")).toBeNull();
        expect(screen.getByTestId("swipe-count").textContent).toBe("この端末の行きたい場所 1か所");
        fireEvent.click(screen.getByRole("button", { name: "ひとつ戻す" }));
        await screen.findByTestId("swipe-card");
        expect(wantsInStorage()).toEqual([]);
    });
});

// 2026-11-12 owner「払っている所に次の写真が映る」。本番の実測（Playwright・Chromium と WebKit）では、
// 札の箱を使い回していたので、飛ばした位置（tx=-600）のまま中身が次の写真に替わり、そこから真ん中へ戻ってきた。
// 縦にスクロールすると pointercancel の (0,0) を距離と読んで「見送る」になっていた
describe("払ったあとの札（動きあり）", () => {
    beforeEach(() => {
        vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
    });
    const card = () => screen.getByTestId("swipe-card");
    const swipe = (el: HTMLElement, from: number, to: number) => {
        fireEvent.pointerDown(el, { clientX: from, clientY: 300, pointerId: 1 });
        fireEvent.pointerMove(el, { clientX: to, clientY: 300, pointerId: 1 });
        fireEvent.pointerUp(el, { clientX: to, clientY: 300, pointerId: 1 });
    };

    // 写真の上には何も重ねない。払う向きはボタンの縁で示し、写真は切り抜かない
    it("動かしている間は、その向きのボタンに縁が付く。写真の上には何も出さない", async () => {
        show();
        await screen.findByTestId("swipe-card");
        fireEvent.pointerDown(card(), { clientX: 100, clientY: 300, pointerId: 1 });
        fireEvent.pointerMove(card(), { clientX: 180, clientY: 300, pointerId: 1 });
        expect(screen.getByTestId("swipe-want").style.boxShadow).not.toBe("");
        expect(screen.getByTestId("swipe-pass").style.boxShadow).toBe("");
        expect(card().textContent).toBe("");
        expect(card().querySelector("img")!.className).toContain("object-contain");
        fireEvent.pointerMove(card(), { clientX: 20, clientY: 300, pointerId: 1 });
        expect(screen.getByTestId("swipe-want").style.boxShadow).toBe("");
        expect(screen.getByTestId("swipe-pass").style.boxShadow).not.toBe("");
        fireEvent.pointerCancel(card(), { pointerId: 1 });
        expect(screen.getByTestId("swipe-pass").style.boxShadow).toBe("");
    });

    it("飛んでいく途中は前の札のまま。次の写真は新しい札で、真ん中（tx=0）から動かずに出る", async () => {
        show();
        await screen.findByTestId("swipe-card");
        const first = currentSlug();
        const old = card();
        swipe(old, 200, 0);
        // 飛んでいる間: 前の札が前の写真のまま左へ
        expect(old.getAttribute("data-slug")).toBe(first);
        expect(old.style.transform).toContain("translateX(-600px)");
        await waitFor(() => expect(currentSlug()).not.toBe(first));
        const next = card();
        expect(next, "次の写真は前の札の箱を使い回さない").not.toBe(old);
        expect(old.getAttribute("data-slug"), "前の札の中身は飛んでいる途中で替わらない").toBe(first);
        expect(next.style.transform).toBe("translateX(0px) rotate(0deg)");
    });

    it("ログイン中の行きたい: サーバーの答えを待たずに次へ。前の札が真ん中へ戻らない", async () => {
        authState.current = { isAuthenticated: true, userId: "me", loading: false };
        let answer: (v: { ok: boolean }) => void = () => {};
        mockUserFetch.mockImplementation((_path: string, init?: RequestInit) => (init?.method === "POST"
            ? new Promise((r) => { answer = r; })
            : Promise.resolve({ ok: true, json: async () => ({ slugs: [] }) })));
        show();
        await screen.findByTestId("swipe-card");
        const first = currentSlug();
        const seen: Array<[string | null, string]> = [];
        const watch = new MutationObserver(() => {
            const c = screen.queryByTestId("swipe-card");
            if (c) seen.push([c.getAttribute("data-slug"), c.style.transform]);
        });
        watch.observe(document.body, { subtree: true, attributes: true, childList: true });
        swipe(card(), 0, 200);
        await waitFor(() => expect(currentSlug()).not.toBe(first));
        expect(card().style.transform).toBe("translateX(0px) rotate(0deg)");
        expect(seen.filter(([s, t]) => s === first && t.startsWith("translateX(0px)")), "前の札が真ん中に戻って見えない").toEqual([]);
        watch.disconnect();
        await act(async () => { answer({ ok: true }); });
        await waitFor(() => expect(screen.getByTestId("swipe-count").textContent).toBe("行きたい場所 1か所"));
    });

    it("ログイン中、入れている途中でひとつ戻すと、答えを待ってから外す", async () => {
        authState.current = { isAuthenticated: true, userId: "me", loading: false };
        let answer: (v: { ok: boolean }) => void = () => {};
        mockUserFetch.mockImplementation((_path: string, init?: RequestInit) => (init?.method === "POST"
            ? new Promise((r) => { answer = r; })
            : Promise.resolve({ ok: true, json: async () => ({ slugs: [] }) })));
        show();
        await screen.findByTestId("swipe-card");
        const first = currentSlug();
        swipe(card(), 0, 200);
        await waitFor(() => expect(currentSlug()).not.toBe(first));
        fireEvent.click(screen.getByTestId("swipe-undo"));
        await waitFor(() => expect(currentSlug()).toBe(first));
        await act(async () => { answer({ ok: true }); });
        await waitFor(() => expect(mockUserFetch).toHaveBeenCalledWith(`/user/spots/${encodeURIComponent(`SPOT-${first}`)}`, { method: "DELETE" }));
        await waitFor(() => expect(screen.getByTestId("swipe-count").textContent).toBe("行きたい場所 0か所"));
    });

    it("pointercancel（縦のスクロールに切り替わった）では送らない。座標が (0,0) でも", async () => {
        show();
        await screen.findByTestId("swipe-card");
        const first = currentSlug();
        const el = card();
        fireEvent.pointerDown(el, { clientX: 195, clientY: 346, pointerId: 1 });
        fireEvent.pointerCancel(el, { clientX: 0, clientY: 0, pointerId: 1 });
        await new Promise((r) => setTimeout(r, 400));
        expect(currentSlug()).toBe(first);
        expect(card().style.transform).toBe("translateX(0px) rotate(0deg)");
    });

    it("下に重ねた札は札ごとに新しい絵（前の写真を残さない）", async () => {
        show();
        await screen.findByTestId("swipe-card");
        const under = screen.getByTestId("swipe-upcoming") as HTMLImageElement;
        const nextSlug = under.getAttribute("src")!;
        const first = currentSlug();
        fireEvent.click(screen.getByTestId("swipe-pass"));
        await waitFor(() => expect(currentSlug()).not.toBe(first));
        const now = screen.getByTestId("swipe-upcoming") as HTMLImageElement;
        expect(now, "src だけ差し替えない").not.toBe(under);
        expect(under.isConnected).toBe(false);
        expect(now.getAttribute("src")).not.toBe(nextSlug);
    });
});

// 2026-12-02 判断: Web の「行きたい」は、観光スポットの頁と同じ板の旗（以前はハート＝写真の「いいね」と紛れた）
describe("「行きたい」の印", () => {
    it("ボタンの印は旗（白い塗りの上なので墨のまま）。ハートは使わない", async () => {
        show();
        await screen.findByTestId("swipe-card");
        const svg = screen.getByTestId("swipe-want").querySelector("svg")!;
        expect(svg.getAttribute("data-icon")).toBe("want-flag");
        expect(svg.getAttribute("stroke")).toBe("currentColor");
        expect(svg.getAttribute("class") ?? "").not.toContain("text-accent");
    });
});
