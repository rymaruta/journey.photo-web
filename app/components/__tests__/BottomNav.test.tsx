import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, act, waitFor } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { ROUTES } from "@/lib/routes";
import { loginReason } from "@/lib/auth/loginVia";
import { openPostEntry } from "@/lib/utils/postEntry";

/**
 * 画面下の5つのタブ。
 *
 * **常駐するので、開いたシートを閉じる責任がこちらにある**（`PostSheet` の
 * docstring がそう書いている）。シートそのものの作法は
 * `PostSheet.test.tsx` が見る——ここは入口の出し分けと、いま居る場所の印。
 */
const nav = vi.hoisted(() => ({ push: vi.fn(), pathname: "/" }));
vi.mock("next/navigation", () => ({
    useRouter: () => ({ push: nav.push }),
    usePathname: () => nav.pathname,
}));

const auth = vi.hoisted(() => ({ isAuthenticated: false, userId: null as string | null, loading: false }));
vi.mock("../../auth/context", () => ({
    useAuth: () => ({ isAuthenticated: auth.isAuthenticated, userId: auth.userId, loading: auth.loading }),
}));
const localeMock = vi.hoisted(() => ({ locale: "ja" as "ja" | "en" }));
vi.mock("../../i18n/context", () => ({ useLocale: () => ({ locale: localeMock.locale, labels: {} }) }));

import BottomNav, { activeTab, nextTab, TAB_CELL_ON, hidesBarOnScroll, hidesBarOnPage, nextBarHidden, BAR_SHOW_TOP } from "../BottomNav";
import { resetStoryHandoff, takeHandedStoryFile } from "@/lib/utils/storyHandoff";

beforeEach(() => {
    nav.push.mockClear();
    nav.pathname = "/";
    auth.isAuthenticated = false;
    auth.userId = null;
    auth.loading = false;
    // 英語のテストが後始末を忘れても、次のテストへ漏らさない
    localeMock.locale = "ja";
    document.documentElement.style.removeProperty("--bottom-bar-h");
});

describe("画面下の5つのタブ", () => {
    it("英語の文言も iOS と同じ（Search・My Page）", () => {
        localeMock.locale = "en";
        auth.isAuthenticated = true;   // 未ログインの5つ目は Log in（2026-11-09）。My Page はログイン中の言葉
        auth.userId = "u1";
        try {
            render(<BottomNav />);
            const bar = screen.getByRole("navigation", { name: "Main" });
            const cells = Array.from(bar.querySelectorAll("a,button")).map((el) => el.textContent);
            expect(cells).toEqual(["Home", "Search", "Post", "Map", "My Page"]);
        } finally {
            localeMock.locale = "ja";
        }
    });

    it("ホーム・探す・投稿・マップ・マイページが、この並びで出る（ログイン中）", () => {
        auth.isAuthenticated = true;
        auth.userId = "u1";
        render(<BottomNav />);
        // 並びごと見る（`toContain` の羅列だと入れ替えが素通りする）
        const bar = screen.getByRole("navigation", { name: "メインメニュー" });
        const cells = Array.from(bar.querySelectorAll("a,button")).map((el) => el.textContent);
        expect(cells).toEqual(["ホーム", "探す", "投稿", "マップ", "マイページ"]);
    });

    it("いま居る場所のタブだけが aria-current を持つ", () => {
        nav.pathname = ROUTES.MAP;
        render(<BottomNav />);
        const marked = screen.getAllByRole("link").filter((a) => a.getAttribute("aria-current") === "page");
        expect(marked.map((a) => a.textContent)).toEqual(["マップ"]);
    });

    // 2026-12-23: 来た理由（`via=upload`）を付けていなかったので、ログイン画面が投稿の説明ではなく
    // 汎用の1行（いいね、コメント、投稿ができます）を出していた
    it("未ログインだと、投稿はログインへ送る（戻り先と来た理由つき・ログイン画面は投稿の説明を出す）", () => {
        render(<BottomNav />);
        fireEvent.click(screen.getByRole("button", { name: "投稿" }));
        expect(nav.push).toHaveBeenCalledTimes(1);
        const to = new URL(String(nav.push.mock.calls[0][0]), "https://example.com");
        expect(to.pathname).toBe(ROUTES.LOGIN);
        expect(to.searchParams.get("next")).toBe(ROUTES.UPLOAD);
        expect(loginReason(to.searchParams.get("via")).need).toMatch(/^投稿にはログインが要ります/);
        // シートは開かない
        expect(screen.queryByRole("dialog")).toBeNull();
    });

    it("ログイン中は、投稿で2択のシートが開く", () => {
        auth.isAuthenticated = true;
        auth.userId = "u1";
        render(<BottomNav />);
        fireEvent.click(screen.getByRole("button", { name: "投稿" }));
        expect(nav.push).not.toHaveBeenCalled();
        expect(screen.getByRole("dialog")).toBeTruthy();
    });

    it("画面が変わったら、開いていたシートを閉じる（常駐するので遷移では外れない）", () => {
        auth.isAuthenticated = true;
        auth.userId = "u1";
        const { rerender } = render(<BottomNav />);
        fireEvent.click(screen.getByRole("button", { name: "投稿" }));
        expect(screen.getByRole("dialog")).toBeTruthy();

        nav.pathname = ROUTES.MAP;
        rerender(<BottomNav />);
        expect(screen.queryByRole("dialog")).toBeNull();
    });

    it("離れてから戻ってきても、触っていないのに開き直さない", () => {
        // **`開いている = (開いたパス === 今のパス)` と書くとここで落ちる。**
        // `HeaderNav` が同じ場面で一度回帰にした形で、こちらも最初それを
        // 書いていた（変異テストで見つけた）
        auth.isAuthenticated = true;
        auth.userId = "u1";
        const { rerender } = render(<BottomNav />);
        fireEvent.click(screen.getByRole("button", { name: "投稿" }));
        expect(screen.getByRole("dialog")).toBeTruthy();

        nav.pathname = ROUTES.MAP;
        rerender(<BottomNav />);
        nav.pathname = ROUTES.HOME;          // 戻る
        rerender(<BottomNav />);
        expect(screen.queryByRole("dialog")).toBeNull();
    });

    it("クエリだけ変わる移動（戻る・進む）でも閉じる", () => {
        // `/users?id=A` → `?id=B` はパスが変わらないので、上のパス比較では拾えない。
        // **これを持っているのは `PostSheet` の方**（あちらが開いている間だけ
        // `popstate` を聞く）。ここには置かない——二重にすると片方を壊しても
        // 観測できない。この1本は「繋がっていること」を見る
        auth.isAuthenticated = true;
        auth.userId = "u1";
        nav.pathname = "/users";
        render(<BottomNav />);
        fireEvent.click(screen.getByRole("button", { name: "投稿" }));
        expect(screen.getByRole("dialog")).toBeTruthy();

        fireEvent.popState(window);
        expect(screen.queryByRole("dialog")).toBeNull();
    });

    it("未ログインの5つ目は「ログイン」と書き、行き先はログイン（「マイページ」と書いてログインへ行かない・2026-11-09）", () => {
        render(<BottomNav />);
        const bar = screen.getByRole("navigation", { name: "メインメニュー" });
        expect(Array.from(bar.querySelectorAll("a,button")).map((el) => el.textContent))
            .toEqual(["ホーム", "探す", "投稿", "マップ", "ログイン"]);
        expect(screen.getByRole("link", { name: "ログイン" }).getAttribute("href")).toBe(ROUTES.LOGIN);
        expect(screen.queryByRole("link", { name: "マイページ" })).toBeNull();
    });

    it("タブを押すと nav_click（area=tab・dest）。未ログインの5つ目は login・ログイン中は me・投稿は post", () => {
        const gtag = vi.fn();
        (window as unknown as { gtag?: unknown }).gtag = gtag;
        sessionStorage.clear();
        const sent = () => gtag.mock.calls.filter((c) => c[1] === "nav_click").map((c) => c[2]);
        const { unmount } = render(<BottomNav />);
        const bar = screen.getByRole("navigation", { name: "メインメニュー" });
        bar.addEventListener("click", (e) => e.preventDefault());
        for (const name of ["ホーム", "探す", "マップ", "ログイン"]) fireEvent.click(screen.getByRole("link", { name }));
        fireEvent.click(screen.getByRole("button", { name: "投稿" }));
        expect(sent()).toEqual([
            expect.objectContaining({ area: "tab", dest: "home" }),
            expect.objectContaining({ area: "tab", dest: "search" }),
            expect.objectContaining({ area: "tab", dest: "map" }),
            expect.objectContaining({ area: "tab", dest: "login" }),
            expect.objectContaining({ area: "tab", dest: "post" }),
        ]);
        unmount();
        gtag.mockClear();
        auth.isAuthenticated = true;
        auth.userId = "u1";
        render(<BottomNav />);
        screen.getByRole("navigation", { name: "メインメニュー" }).addEventListener("click", (e) => e.preventDefault());
        fireEvent.click(screen.getByRole("link", { name: "マイページ" }));
        expect(sent()).toEqual([expect.objectContaining({ area: "tab", dest: "me" })]);
    });

    it("認証の判定中は「マイページ」のまま（ログイン済みの人に「ログイン」が一瞬見えない）", () => {
        auth.loading = true;
        try {
            render(<BottomNav />);
            expect(screen.getByRole("link", { name: "マイページ" })).toBeTruthy();
            expect(screen.queryByRole("link", { name: "ログイン" })).toBeNull();
        } finally {
            auth.loading = false;
        }
    });

    it("マイページの行き先は、ログイン中なら自分のプロフィール", () => {
        auth.isAuthenticated = true;
        auth.userId = "u1";
        render(<BottomNav />);
        expect(screen.getByRole("link", { name: "マイページ" }).getAttribute("href"))
            .toBe(ROUTES.USER_PROFILE("u1"));
    });

    it("公開ページに常駐するので、どのリンクも先読みしない", () => {
        render(<BottomNav />);
        // Next の <Link> は prefetch={false} を DOM の属性には出さないので、
        // 走査側（`app/__tests__/linkPrefetch.test.ts`）がソースで見る。
        // ここでは「リンクが4本ある」ことだけ固定して、走査の対象から
        // 外れていないことを保つ
        expect(screen.getAllByRole("link")).toHaveLength(4);
    });

    it("高さを --bottom-bar-h に出す（ミニプレイヤーがこれを読んで上に逃げる）", () => {
        render(<BottomNav />);
        // jsdom は offsetHeight が 0 だが、**変数が設定されること**が肝
        // （設定されないと body の見積もりのままで、実寸とずれる）
        expect(document.documentElement.style.getPropertyValue("--bottom-bar-h")).toBe("0px");
    });
});

describe("浮いたカプセル（iOS の案B・owner の決定 2026-09-27）", () => {
    it("帯の外側の隙間は押せず、押せるのはカプセルの中だけ", () => {
        // `nav` は下端いっぱいに敷く透明な帯。隙間まで押せる形にすると、
        // そこに透けて見えている写真やリンクが押せなくなる
        render(<BottomNav />);
        const bar = screen.getByRole("navigation", { name: "メインメニュー" });
        expect(bar.className.split(/\s+/)).toContain("pointer-events-none");
        const capsule = bar.firstElementChild as HTMLElement;
        expect(capsule.className.split(/\s+/)).toContain("pointer-events-auto");
        // 5つのマスはすべてカプセルの中にある
        expect(capsule.querySelectorAll("a,button")).toHaveLength(5);
    });

    it("選んでいるタブだけが真鍮＋黒55%の丸い面＋太字（iOS v2・色だけに頼らない）", () => {
        nav.pathname = ROUTES.SEARCH;
        render(<BottomNav />);
        const cells = Array.from(
            screen.getByRole("navigation", { name: "メインメニュー" }).querySelectorAll("a,button"),
        ) as HTMLElement[];
        const on = cells.filter((el) => el.className.split(/\s+/).includes("text-accent"));
        expect(on.map((el) => el.textContent)).toEqual(["探す"]);
        expect(on[0].className.split(/\s+/)).toContain("bg-black/55");
        expect(on[0].getAttribute("aria-current")).toBe("page");
        // 太字（色の差だけでは見分けにくい）
        expect((on[0].querySelector("span") as HTMLElement).style.fontWeight).toBe("600");
        // 選んでいないタブは真鍮にも面にもならない
        for (const el of cells.filter((c) => c !== on[0])) {
            expect(el.className.split(/\s+/)).not.toContain("text-accent");
            expect(el.className.split(/\s+/)).not.toContain("bg-black/55");
        }
    });

    it("真鍮の字は、真っ白な写真が透けても 4.5:1 に届く（カプセルの地＋brightness 0.6＋黒55%）", async () => {
        const { TAB_CELL_ON } = await import("../BottomNav");
        const css = readFileSync(resolve(__dirname, "../../globals.css"), "utf8");
        const rule = css.slice(css.indexOf(".tabbar-capsule {"), css.indexOf("}", css.indexOf(".tabbar-capsule {")));
        const bg = /background:\s*rgb\((\d+) (\d+) (\d+) \/ (0?\.\d+)\)/.exec(rule);
        const bright = /[^-]backdrop-filter:[^;]*brightness\((0?\.\d+)\)/.exec(rule);
        const pill = /bg-black\/(\d+)/.exec(TAB_CELL_ON);
        const brass = /--color-accent:\s*#([0-9a-f]{6})/i.exec(css);
        expect(bg && bright && pill && brass).toBeTruthy();
        const a = Number(bg![4]), b = Number(bright![1]), p = Number(pill![1]) / 100;
        // 真っ白な写真（255）を暗くして、カプセルの地を重ね、黒の面を重ねる
        const under = (255 * b) * (1 - a);
        const base = [1, 2, 3].map((i) => (Number(bg![i]) * a + under) * (1 - p));
        const lin = (v: number) => { const x = v / 255; return x <= 0.03928 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4); };
        const lum = (rgb: number[]) => 0.2126 * lin(rgb[0]) + 0.7152 * lin(rgb[1]) + 0.0722 * lin(rgb[2]);
        const hex = brass![1];
        const fg = [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16));
        const ratio = (lum(fg) + 0.05) / (lum(base) + 0.05);
        expect(ratio).toBeGreaterThanOrEqual(4.5);
    });

    it("写真が透けても字が読める: 非選択は白72%・透けた写真は brightness 0.6 で暗くする", () => {
        // モックの値（白60%・ぼかしだけ）だと真っ白な写真の上で 2.62:1
        // （レビューが計算）。72% ＋ 0.6 で最悪でも 4.93:1
        nav.pathname = ROUTES.MAP;
        render(<BottomNav />);
        const cells = Array.from(
            screen.getByRole("navigation", { name: "メインメニュー" }).querySelectorAll("a,button"),
        ).filter((el) => el.getAttribute("aria-current") !== "page");
        expect(cells).toHaveLength(4);
        for (const el of cells) expect(el.className.split(/\s+/)).toContain("text-white/72");
        const css = readFileSync(resolve(__dirname, "../../globals.css"), "utf8");
        const rule = css.slice(css.indexOf(".tabbar-capsule {"), css.indexOf("}", css.indexOf(".tabbar-capsule {")));
        expect(rule).toMatch(/[^-]backdrop-filter:[^;]*brightness\(0\.6\)/);
        expect(rule).toMatch(/-webkit-backdrop-filter:[^;]*brightness\(0\.6\)/);
    });

    it("下の隙間は 22px と safe-area の大きい方（ホームインジケーターに被らない）", () => {
        // **ソースで見る。** jsdom の CSS の解釈は `max()` と `env()` を落とすので、
        // 描いた DOM の style からは読めない（実ブラウザでは効く）
        const src = readFileSync(resolve(__dirname, "../BottomNav.tsx"), "utf8");
        expect(src).toContain('paddingBottom: "max(22px, env(safe-area-inset-bottom, 0px))"');
    });
});

describe("どのタブを光らせるか（activeTab）", () => {
    it.each([
        [ROUTES.HOME, "home"],
        [ROUTES.SEARCH, "search"],
        [ROUTES.MAP, "map"],
        ["/user/profile", "me"],
        ["/user/drafts", "me"],
    ])("%s → %s", (path, key) => {
        expect(activeTab(path)).toBe(key);
    });

    it.each([
        ["/photo/abc"],
        ["/tag/finland"],
        ["/login"],
        ["/privacy"],
    ])("%s はどのタブでもない", (path) => {
        expect(activeTab(path)).toBeNull();
    });

    // 本番で他人のページを開くと「マイページ」が光っていた（2026-10-15）
    it("人のページは、自分のときだけ「マイページ」", () => {
        expect(activeTab("/users/me-1", { myId: "me-1" })).toBe("me");
        expect(activeTab("/users/me-1/", { myId: "me-1" })).toBe("me");
        expect(activeTab("/users/other", { myId: "me-1" })).toBeNull();
        expect(activeTab("/users/me-1")).toBeNull();          // ログインしていない
        expect(activeTab("/users/a%20b", { myId: "a b" })).toBe("me");
        expect(activeTab("/users/%E0%A4%A", { myId: "x" })).toBeNull(); // 壊れた綴りで落ちない
    });

    // マイページから開く自分だけの一覧は、マイページの中（板 Saved_spots_sp、Trips_sp）
    it.each(["/saved-spots", "/saved-spots/map", "/saves", "/favorites", "/trips"])("%s は、ログイン中だけマイページ", (path) => {
        expect(activeTab(path, { myId: "me-1" })).toBe("me");
        expect(activeTab(path)).toBeNull();
    });

    it("クエリ版（/users?id=）も見ている人で決める", () => {
        expect(activeTab("/users", { myId: "me-1", profileId: "me-1" })).toBe("me");
        expect(activeTab("/users", { myId: "me-1", profileId: "other" })).toBeNull();
        expect(activeTab("/users", { myId: "me-1", profileId: null })).toBeNull();
    });

    // 人をさがすは iOS と同じく「探す」の中
    it("/users/search は「探す」", () => {
        expect(activeTab(ROUTES.USER_SEARCH, { myId: "search" })).toBe("search");
    });
});

/**
 * タブの無いページでは来た元のタブのまま（2026-10-30・束 0a・比較の板 C3）。
 * ただし他人のページで「マイページ」は光らせない（2026-10-15 に本番で光っていた件）
 */
describe("来た元のタブ（nextTab）", () => {
    const me = { myId: "me-1" };

    it("ホームから人のページ・写真へ来たら、ホームのまま", () => {
        expect(nextTab("/users/other", me, "home")).toBe("home");
        expect(nextTab("/photo/abc", me, "search")).toBe("search");
    });

    it("マイページから他人のページへ来ても「マイページ」は光らせない（クエリ版も）", () => {
        expect(nextTab("/users/other", me, "me")).toBeNull();
        expect(nextTab("/users", { myId: "me-1", profileId: "other" }, "me")).toBeNull();
        expect(nextTab("/users/other", {}, "me")).toBeNull();
    });

    it("自分のページは「マイページ」・写真なら来た元の「マイページ」のまま", () => {
        expect(nextTab("/users/me-1", me, "home")).toBe("me");
        expect(nextTab("/photo/abc", me, "me")).toBe("me");
    });

    it("ログインしていなければ「マイページ」を持ち越さない（タブの無い頁でログアウト）", () => {
        expect(nextTab("/photo/abc", {}, "me")).toBeNull();
        expect(nextTab("/photo/abc", {}, "home")).toBe("home");
    });

    it("読み込んだ直後（来た元が無い）は何も光らない", () => {
        expect(nextTab("/users/other", me, null)).toBeNull();
    });

    function lit(): string[] {
        return screen.getAllByRole("link").filter((a) => a.className.includes(TAB_CELL_ON)).map((a) => a.textContent ?? "");
    }
    function here(): string[] {
        return screen.getAllByRole("link").filter((a) => a.getAttribute("aria-current") === "page").map((a) => a.textContent ?? "");
    }

    it("描いた下の札: ホーム → 他人のページでホームが光ったまま（aria-current は付けない）", () => {
        auth.isAuthenticated = true;
        auth.userId = "me-1";
        nav.pathname = ROUTES.HOME;
        const { rerender } = render(<BottomNav />);
        expect(lit()).toEqual(["ホーム"]);
        nav.pathname = "/users/other";
        rerender(<BottomNav />);
        expect(lit()).toEqual(["ホーム"]);
        expect(here()).toEqual([]);
    });

    it("描いた下の札: マイページ → 他人のページで「マイページ」が消える", () => {
        auth.isAuthenticated = true;
        auth.userId = "me-1";
        nav.pathname = "/users/me-1";
        const { rerender } = render(<BottomNav />);
        expect(lit()).toEqual(["マイページ"]);
        nav.pathname = "/users/other";
        rerender(<BottomNav />);
        expect(lit()).toEqual([]);
    });

    function go(path: string, rerender: (ui: React.ReactElement) => void) {
        nav.pathname = path;
        rerender(<BottomNav />);
    }

    it("描いた下の札: ホーム → 探す → 他人のページで「探す」が光る（最後に通ったタブ）", () => {
        auth.isAuthenticated = true;
        auth.userId = "me-1";
        nav.pathname = ROUTES.HOME;
        const { rerender } = render(<BottomNav />);
        go(ROUTES.SEARCH, rerender);
        go("/users/other", rerender);
        expect(lit()).toEqual(["探す"]);
    });

    it("描いた下の札: 自分のページ → 他人のページ → その人の写真で「マイページ」が戻らない", () => {
        auth.isAuthenticated = true;
        auth.userId = "me-1";
        nav.pathname = "/users/me-1";
        const { rerender } = render(<BottomNav />);
        go("/users/other", rerender);
        go("/photo/abc", rerender);
        expect(lit()).toEqual([]);
    });

    it("描いた下の札: 写真の頁でログアウトすると「マイページ」が消える", () => {
        auth.isAuthenticated = true;
        auth.userId = "me-1";
        nav.pathname = "/users/me-1";
        const { rerender } = render(<BottomNav />);
        go("/photo/abc", rerender);
        expect(lit()).toEqual(["マイページ"]);
        auth.isAuthenticated = false;
        auth.userId = null;
        rerender(<BottomNav />);
        expect(lit()).toEqual([]);
    });
});

// 2026-11-25 owner の写真（本番 /login・iPhone の Safari）: 開いた直後にパスワードの欄とログインのボタンが下のタブの裏に入っていた。
// ログインと新規登録の頁ではタブを出さない（アプリのログイン画面にもタブは無い）。ほかの頁の動きは変えない
describe("ログインと新規登録の頁ではタブを出さない", () => {
    it("出さないのはログインと新規登録だけ", () => {
        for (const p of ["/login", "/login/", "/signup", "/signup/"]) expect(hidesBarOnPage(p), p).toBe(true);
        for (const p of ["/", "/search", "/map", "/loginx", "/login/extra", "/photo/p1", "/users/u1", "/settings"]) expect(hidesBarOnPage(p), p).toBe(false);
    });

    it("下へ送ると隠すのは読む頁だけ（ログインと登録、ホーム、マップ、投稿や編集は隠さない）", () => {
        for (const p of ["/photo/p1", "/spots", "/spots/ginzan-onsen", "/spots/area/yamagata", "/composition", "/learn/exposure", "/today", "/tag/山", "/location/パリ", "/category/landscape", "/camera/x"]) {
            expect(hidesBarOnScroll(p), p).toBe(true);
        }
        for (const p of ["/login", "/signup", "/", "/map", "/search", "/user/upload", "/user/edit", "/users/u1", "/spotsx", "/todayx"]) expect(hidesBarOnScroll(p), p).toBe(false);
        expect(nextBarHidden(0, 45, false)).toBe(false);
        expect(nextBarHidden(0, BAR_SHOW_TOP + 20, false)).toBe(true);
    });

    it("帯の後ろに暗がりを敷く（押せない・読み上げない）", () => {
        nav.pathname = "/spots/ginzan-onsen";
        const { container } = render(<BottomNav />);
        const scrim = container.querySelector('[data-testid="tabbar-scrim"]') as HTMLElement;
        expect(scrim).not.toBeNull();
        expect(scrim.getAttribute("aria-hidden")).toBe("true");
        expect(scrim.className).toContain("pointer-events-none");
        // カプセルは暗がりより上の層（覆われない）
        const capsule = scrim.previousElementSibling as HTMLElement;
        expect(capsule.className).toContain("tabbar-capsule");
        expect(capsule.className.split(/\s+/)).toContain("z-[1]");
        // 2026-12-25: 本文を透かさない。帯と同じ大きさで、すぐ上に貼る物へはみ出さない
        expect(scrim.className.split(/\s+/)).toContain("inset-0");
        expect(scrim.style.height).toBe("");
        const css = readFileSync(resolve(__dirname, "../../globals.css"), "utf8");
        const rule = css.slice(css.indexOf(".tabbar-scrim {"), css.indexOf("}", css.indexOf(".tabbar-scrim {")));
        expect(rule).toMatch(/background:\s*var\(--color-bg\);/);
    });

    it("ログインの頁では帯の要素を隠し、ほかの頁へ移ると出す（同じ要素）", () => {
        nav.pathname = "/login";
        const { rerender, container } = render(<BottomNav />);
        const bar = container.querySelector('nav[aria-label="メインメニュー"]') as HTMLElement;
        expect(bar.hidden).toBe(true);
        expect(bar.className.split(/\s+/)).toContain("hidden");
        nav.pathname = "/";
        rerender(<BottomNav />);
        expect(bar.hidden).toBe(false);
        expect(bar.className.split(/\s+/)).not.toContain("hidden");
    });
});

/**
 * 下のタブの「投稿」→「ストーリーを投稿」（2026-12-23）。ストーリーのバー（`StoriesBar`）が在るのは
 * ホームと自分の頁だけ。ほかの頁で選ぶと、預けたまま何も起きず、写真が消えたように見えた。
 * バーの在る頁では移らない（読み込みの途中でも、預けておけばマウントしたときに受け取る）
 */
describe("ストーリーに選んだ写真を、バーの在る画面へ渡す", () => {
    const pickStory = (file: File) => {
        fireEvent.click(screen.getByRole("button", { name: "投稿" }));
        const input = document.querySelector('input[type="file"]') as HTMLInputElement;
        Object.defineProperty(input, "files", { value: [file], configurable: true });
        fireEvent.change(input);
    };
    beforeEach(() => {
        resetStoryHandoff();
        auth.isAuthenticated = true;
        auth.userId = "me-1";
        window.history.replaceState(null, "", "/");
    });

    it.each([
        ["/map"], ["/search"], ["/spots"], ["/photo/p1"], ["/user/upload"], ["/user/profile"],
        ["/users/someone"], ["/users/search"],
    ])("%s ではホームへ移る", (path) => {
        nav.pathname = path;
        render(<BottomNav />);
        const file = new File(["x"], "s.jpg", { type: "image/jpeg" });
        pickStory(file);
        expect(nav.push.mock.calls).toEqual([[ROUTES.HOME]]);
        expect(takeHandedStoryFile()).toBe(file);
    });

    it.each([["/", ""], ["/users/me-1", ""], ["/users/me-1/", ""], ["/users", "?id=me-1"]])("%s%s では移らず、預けておく", (path, search) => {
        window.history.replaceState(null, "", `${path}${search}`);
        nav.pathname = path;
        render(<BottomNav />);
        const file = new File(["x"], "s.jpg", { type: "image/jpeg" });
        pickStory(file);
        expect(nav.push).not.toHaveBeenCalled();
        expect(takeHandedStoryFile()).toBe(file);
    });

    it("/users?id= が他人なら、ホームへ移る", () => {
        window.history.replaceState(null, "", "/users?id=someone");
        nav.pathname = "/users";
        render(<BottomNav />);
        pickStory(new File(["x"], "s.jpg", { type: "image/jpeg" }));
        expect(nav.push.mock.calls).toEqual([[ROUTES.HOME]]);
    });

    // `/users?id=自分` → `/users?id=他人` はパスが変わらず、リンクで移ると `popstate` も来ない。
    // 描いた時の値で決めると「自分の頁」のままになり、他人の頁で選んだ写真が消えたように見える
    it("自分の頁からリンクで他人の頁（クエリだけ違う）へ移ったあとでも、ホームへ移る", () => {
        window.history.replaceState(null, "", "/users?id=me-1");
        nav.pathname = "/users";
        const { rerender } = render(<BottomNav />);
        window.history.replaceState(null, "", "/users?id=someone");
        rerender(<BottomNav />);
        pickStory(new File(["x"], "s.jpg", { type: "image/jpeg" }));
        expect(nav.push.mock.calls).toEqual([[ROUTES.HOME]]);
    });
});

describe("PC では下のタブを出さず、投稿の2択だけ受け持つ（2026-12-24）", () => {
    it("帯は 1024px 以上で消える", () => {
        render(<BottomNav />);
        expect(screen.getByRole("navigation", { name: "メインメニュー" }).className.split(/\s+/)).toContain("lg:hidden");
    });

    it("`--bottom-bar-h` は、PC では隠れた帯の 0px より CSS の safe-area を勝たせる", () => {
        const css = readFileSync(resolve(__dirname, "../../globals.css"), "utf8");
        expect(css).toMatch(/@media \(min-width: 64rem\) \{\s*html \{ --bottom-bar-h: env\(safe-area-inset-bottom, 0px\) !important; \}/);
    });

    it("上の帯のボタンから2択が開き、閉じるとそのボタンへフォーカスが戻る", async () => {
        auth.isAuthenticated = true;
        auth.userId = "u1";
        render(<><button data-testid="from-header">投稿する</button><BottomNav /></>);
        const btn = screen.getByTestId("from-header");
        btn.focus();
        act(() => openPostEntry("header", btn));
        expect(screen.getByRole("dialog")).toBeTruthy();
        fireEvent.keyDown(document, { key: "Escape" });
        expect(screen.queryByRole("dialog")).toBeNull();
        await waitFor(() => expect(document.activeElement).toBe(btn));
    });

    it("未ログインで ☰ の「写真を投稿する」を押すと、来た理由つきでログインへ", () => {
        render(<BottomNav />);
        act(() => openPostEntry("menu", null));
        const url = new URL(nav.push.mock.calls[0][0], "https://x.test");
        expect(url.pathname).toBe(ROUTES.LOGIN);
        expect(url.searchParams.get("next")).toBe(ROUTES.UPLOAD);
        expect(url.searchParams.get("via")).toBe("upload");
    });

    it("外れたら登録も外す（消えた部品のシートを開きに行かない）", () => {
        const { unmount } = render(<BottomNav />);
        unmount();
        openPostEntry("menu", null);
        expect(nav.push).not.toHaveBeenCalled();
    });
});
