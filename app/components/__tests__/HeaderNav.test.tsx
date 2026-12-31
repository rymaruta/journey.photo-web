import React from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, within, waitFor } from "@testing-library/react";

// ロールごとの認証状態を切り替えられるモック
const authState = vi.hoisted(() => ({
    current: {
        isAuthenticated: false,
        isAdminUser: false,
        isGeneralUser: false,
        userId: null as string | null,
        loading: false,
        logout: vi.fn(),
    },
}));

vi.mock("../../auth/context", () => ({
    useAuth: () => authState.current,
}));

vi.mock("../../i18n/context", () => ({
    useLocale: () => ({ labels: { navigation: {} } }),
}));

const mockPush = vi.hoisted(() => vi.fn());
const pathname = vi.hoisted(() => ({ current: "/" }));
// メッセージの受信箱（`GET /dm`）は引かない（ふきだしの数は `HeaderMessagesLink.test.tsx` が見る）
const dmState = vi.hoisted(() => ({ current: { status: "idle" } as { status: string; unread?: number; items?: unknown[] } }));
vi.mock("../../../lib/hooks/useDmInbox", () => ({ useDmInbox: () => dmState.current }));
vi.mock("next/navigation", () => ({
    useRouter: () => ({ push: mockPush }),
    usePathname: () => pathname.current,
}));

import HeaderNav from "../HeaderNav";
import { ROUTES } from "@/lib/routes";
import { registerPostEntry } from "@/lib/utils/postEntry";

// ベルは `next/dynamic` で遅れて読み込むので、試験で初めて読むときは変換の時間がかかる。既定の待ち（1 秒）では、
// 機械が混んでいると届く前に切れる（2026-11-12 実測: 手元で 138〜300ms。全部の試験を並べて流した回では 1 秒で切れて
// 「通知」が見つからずに落ちた＝落ちた2件はどちらも 1013・1036ms で待ちの上限ちょうど）。中身ではなく待ちの上限を広げる
const BELL_WAIT_MS = 5000;

function setRole(role: "anonymous" | "general" | "admin") {
    authState.current = {
        isAuthenticated: role !== "anonymous",
        isAdminUser: role === "admin",
        isGeneralUser: role === "general",
        userId: role === "anonymous" ? null : "user-1",
        loading: false,
        logout: vi.fn(),
    };
}

async function openMenu() {
    fireEvent.click(screen.getByLabelText("メニューを開く"));
}

function menuItems(): string[] {
    // スマホのシートは行に説明が付くので、題だけを見る
    return screen.getAllByRole("listitem").map((li) => (li.querySelector("[data-menu-title]") ?? li).textContent?.trim() ?? "");
}

beforeEach(() => {
    dmState.current = { status: "idle" };
    mockPush.mockReset();
});

describe("HeaderNav - ロール別のメニュー表示", () => {
    it("未ログイン: 公開項目とログインのみ（管理・マイページ・アップロードは出ない）", async () => {
        setRole("anonymous");
        render(<HeaderNav />);
        await openMenu();
        const items = menuItems();
        expect(items).toContain("Login");
        expect(items).not.toContain("Manage");
        expect(items).not.toContain("My Page");
        expect(items).not.toContain("Upload");
        expect(items).not.toContain("Logout");
    });

    it("一般ユーザー: ログアウトは出るが管理は出ない（マイページは下の札だけ・2026-11-12）", async () => {
        setRole("general");
        render(<HeaderNav />);
        await openMenu();
        const items = menuItems();
        // マイページは下の札（`BottomNav`）と同じ所なので ≡ から外した（案 第10章）
        expect(items).not.toContain("My Page");
        expect(items).toContain("Logout");
        expect(items).not.toContain("Manage");
        expect(items).not.toContain("Login");
        // プロフィール編集はマイページへ集約したためメニューからは除外
        expect(items).not.toContain("Profile");
        // アップロードはマイページの「写真を追加」に集約したためメニューからは除外
        expect(items).not.toContain("Upload");
    });

    // 2026-12-21 ひゃんさん承認: Web の管理画面を消した（管理はアプリの管理画面だけ）。管理者にもメニューの「管理」は出さない
    it("管理者: 管理メニューは出ない（管理はアプリだけ）", async () => {
        setRole("admin");
        render(<HeaderNav />);
        await openMenu();
        expect(menuItems()).not.toContain("Manage");
        expect(menuItems()).not.toContain("管理");
    });

    it("メニュー開閉が動作する", async () => {
        setRole("anonymous");
        render(<HeaderNav />);
        expect(screen.queryByRole("dialog")).toBeNull();
        await openMenu();
        expect(screen.getByRole("dialog")).toBeInTheDocument();
    });

    it("ログイン中のヘッダーは メッセージ・お知らせ・メニュー の3つだけ（アバター・探すの虫眼鏡を出さない・束 0b C2・2026-12-02 #796 でメッセージ）", async () => {
        // ラベルで引くと、別のラベルで戻ったアバターが素通りする。**並びごと**見る
        setRole("general");
        render(<HeaderNav />);
        // ベルはログイン中だけ遅れて読み込む（`next/dynamic`・2026-11-11 札 #527）
        await screen.findByRole("button", { name: "お知らせ" }, { timeout: BELL_WAIT_MS });
        const nav = screen.getByRole("navigation", { name: "ヘッダー" });
        // `<a>`（Link）で戻ったアバターも数えるよう、リンクとボタンの両方を見る
        const controls = Array.from(nav.querySelectorAll("a, button"));
        // 先頭の「投稿する」は PC（1024px 以上）だけ（2026-12-24）。スマホで見えるのは後ろの3つ
        expect(controls[0].textContent).toBe("投稿する");
        expect(controls[0].className.split(/\s+/)).toEqual(expect.arrayContaining(["hidden", "lg:inline-flex"]));
        expect(controls.slice(1).map((b) => b.getAttribute("aria-label"))).toEqual(["メッセージ、iPhone のアプリで読めます", "お知らせ", "メニューを開く"]);
    });

    // 2026-12-02（札 #796 の確かめ役）: 押せるものの中心を 50 以上空ける（隙間 8）。360px 未満は入りきらないので、ふきだしを ☰ の中へ移し、
    // 未読は ☰ に点で出す。幅ごとに見える・見えないは実ブラウザで測る（`scripts/e2e-smoke.mjs` の上のバーの節）。ここは中身と文言を見る
    it("ログイン中: 隙間は 8。☰ の中にメッセージの行（狭い幅のときだけ見せる）と、未読の数・☰ の点", async () => {
        setRole("general");
        dmState.current = { status: "ready", unread: 2, items: [] };
        render(<HeaderNav />);
        const nav = screen.getByRole("navigation", { name: "ヘッダー" });
        expect(nav.className.split(/\s+/)).toContain("gap-2");
        expect(screen.getByTestId("menu-unread-dot")).toBeTruthy();
        await openMenu();
        const row = screen.getByTestId("menu-messages");
        expect(row.textContent).toBe("メッセージiPhone のアプリで読めます未読 2件");
        expect(row.closest("ul")!.className).toContain("min-[360px]:hidden");
        expect(screen.queryByTestId("menu-unread-dot"), "開いている間（×）に点を残している").toBeNull();
    });

    it("未読が無ければ ☰ に点を出さない", () => {
        setRole("general");
        dmState.current = { status: "ready", unread: 0, items: [] };
        render(<HeaderNav />);
        expect(screen.queryByTestId("menu-unread-dot")).toBeNull();
    });

    it("ヘッダーの押せるものはどれも箱を持たない丸い面（iOS v2: 44px 固定・アイコン17px・線1.6）", async () => {
        setRole("general");
        render(<HeaderNav />);
        await screen.findByRole("button", { name: "お知らせ" }, { timeout: BELL_WAIT_MS });
        const nav = screen.getByRole("navigation", { name: "ヘッダー" });
        const buttons = Array.from(nav.querySelectorAll('a, button:not([data-testid="header-post"])')) as HTMLElement[];
        expect(buttons).toHaveLength(3);
        for (const b of buttons) {
            const cls = b.className.split(/\s+/);
            expect(cls, b.getAttribute("aria-label") ?? "").toContain("rounded-full");
            expect(cls).not.toContain("bg-surface");
            expect(cls).not.toContain("rounded-md");
            // rem の w-11 は 640px 未満で 38.5px に縮むので、px の下限を持つこと
            expect(b.style.minWidth).toBe("44px");
            expect(b.style.minHeight).toBe("44px");
            const svg = b.querySelector("svg") as SVGElement;
            expect(svg.style.width).toBe("17px");
            expect(svg.style.height).toBe("17px");
            expect(svg.style.strokeWidth).toBe("1.6");
            // キーボードの枠は黒の地で 3:1 以上（白30%は 2.47:1）
            expect(cls).toContain("focus-visible:ring-white/60");
        }
    });

    it("お知らせとメニューは地の付いた札に入れない・ヘッダーの下に線を引かない（iOS のバー・束 0b C2）", async () => {
        setRole("general");
        render(<HeaderNav />);
        const nav = screen.getByRole("navigation", { name: "ヘッダー" });
        expect(nav.querySelectorAll("[data-header-glass], .header-glass")).toHaveLength(0);
        const { readFileSync } = await import("node:fs");
        const { resolve } = await import("node:path");
        const css = readFileSync(resolve(__dirname, "../../globals.css"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
        expect(css).not.toContain(".header-glass");
        const layout = readFileSync(resolve(__dirname, "../../layout.tsx"), "utf8");
        const header = layout.slice(layout.indexOf("<header"), layout.indexOf(">", layout.indexOf("<header")));
        expect(header).toContain("sticky top-0");
        expect(header).not.toMatch(/border-b/);
    });

    it("「ユーザーを探す」の行き先はメニューに残す（ヘッダーから外しても行き先を消さない）", async () => {
        setRole("anonymous");
        render(<HeaderNav />);
        await openMenu();
        expect(screen.getByRole("button", { name: "ユーザーを探す" })).toBeInTheDocument();
    });

    it("未ログインではヘッダーは「ログイン」「登録」の文字リンクと メニュー だけ（アバター・ベル・探すを出さない）", () => {
        setRole("anonymous");
        render(<HeaderNav />);
        const nav = screen.getByRole("navigation", { name: "ヘッダー" });
        const controls = Array.from(nav.querySelectorAll("a, button"));
        expect(controls.map((b) => b.getAttribute("aria-label") ?? b.textContent)).toEqual(["ログイン", "新規登録", "メニューを開く"]);
    });
});

// 未ログインだけヘッダーに「ログイン」（2026-11-09 入口の案A の最小）
describe("HeaderNav - 未ログインの「ログイン」", () => {
    const gtag = vi.fn();
    beforeEach(() => {
        gtag.mockReset();
        sessionStorage.clear();
        (window as unknown as { gtag?: unknown }).gtag = gtag;
        pathname.current = "/";
    });

    it("未ログインだけ出す: 文字リンク（next/link）・行き先はログイン・高さ 44px", () => {
        setRole("anonymous");
        render(<HeaderNav />);
        const link = screen.getByRole("link", { name: "ログイン" });
        expect(link.getAttribute("href")).toBe("/login");
        expect((link as HTMLElement).style.minHeight).toBe("44px");
        expect(link.tagName).toBe("A");
    });

    it("「登録」: 未ログインだけ・文字リンク（next/link）・行き先は /signup・当たり 44px（見た目 36 + 上下 4 の広げ）・白の塗りに墨", () => {
        setRole("anonymous");
        render(<HeaderNav />);
        const link = screen.getByRole("link", { name: "新規登録" });
        expect(link.getAttribute("href")).toBe("/signup");
        expect(link.tagName).toBe("A");
        expect(link.className, "当たりを 44px に広げる指定").toContain("before:-inset-y-[4px]");
        expect(parseInt((link as HTMLElement).style.minHeight) + 8).toBeGreaterThanOrEqual(44);
        expect(parseInt((link as HTMLElement).style.fontSize)).toBeGreaterThanOrEqual(12);
        expect(link.className).toContain("bg-primary");
        expect(link.className, "真鍮の塗りを2つ目に置かない").not.toContain("accent-fill");
    });

    // 幅の衝突を守る（2026-11-09・実測: 右側が「ログイン・登録・☰」だと約194px で、320〜375px でロゴ「Journey Photo」が切れた。
    // owner 2026-09-23「Journey Photo を最後まで出す」）。440px 未満は「新規登録」だけ（2026-12-02 に 414 から上げた・字が長くなった）・ログインは下のタブにある
    it("幅の衝突: 「ログイン」は 440px 未満では隠す（hidden + min-[440px]:inline-flex）。「新規登録」は常に出す（隠す指定を持たない）", () => {
        setRole("anonymous");
        render(<HeaderNav />);
        const login = screen.getByTestId("header-login").className.split(/\s+/);
        expect(login, "狭い画面でログインを隠す指定が無い（ロゴが切れる）").toContain("hidden");
        expect(login).toContain("min-[440px]:inline-flex");
        expect(login, "隠したあと広い画面で戻す指定のほかに inline-flex を素で持つと隠れない").not.toContain("inline-flex");
        const signup = screen.getByTestId("header-signup").className.split(/\s+/);
        expect(signup).not.toContain("hidden");
        expect(signup.some((c) => /^max-/.test(c) || /:hidden$/.test(c))).toBe(false);
    });

    // 2026-11-20 札 journey.photo-ios#666: アプリを入れられる iPhone では「アプリ」が入るので、ロゴを切らないよう並びを詰める
    it("iPhone: 「アプリ」を出し、「ログイン」は広い画面でも出さず、並びの隙間は 4（登録・☰ はそのまま）", () => {
        setRole("anonymous");
        const spy = vi.spyOn(window.navigator, "userAgent", "get").mockReturnValue(
            "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1");
        try {
            render(<HeaderNav />);
            expect(screen.getByTestId("header-app").textContent).toBe("アプリ");
            const login = screen.getByTestId("header-login").className.split(/\s+/);
            expect(login).toContain("hidden");
            expect(login).not.toContain("min-[440px]:inline-flex");
            expect(screen.getByTestId("header-signup")).toBeTruthy();
            const nav = screen.getByRole("navigation", { name: "ヘッダー" });
            expect(nav.className.split(/\s+/)).toContain("gap-1");
        } finally {
            spy.mockRestore();
        }
    });

    it("iPhone でなければ「アプリ」を出さず、並びも今のまま", () => {
        setRole("anonymous");
        render(<HeaderNav />);
        expect(screen.queryByTestId("header-app")).toBeNull();
        expect(screen.getByRole("navigation", { name: "ヘッダー" }).className.split(/\s+/)).toContain("gap-2");
    });

    it("☰ の中の行は「新規登録」（ヘッダーと同じ呼び名・labels.ja）", async () => {
        const { ja } = await import("../../i18n/labels");
        expect(ja.navigation?.signup).toBe("新規登録");
    });

    it("ログイン済みには出さない（ログイン済みの見え方は今のまま）", () => {
        for (const role of ["general", "admin"] as const) {
            setRole(role);
            const { unmount } = render(<HeaderNav />);
            expect(screen.queryByRole("link", { name: "ログイン" })).toBeNull();
            expect(screen.queryByRole("link", { name: "新規登録" })).toBeNull();
            unmount();
        }
    });

    it("認証の判定中は出さない（ログイン済みの人に一瞬見えない）", () => {
        setRole("anonymous");
        authState.current = { ...authState.current, loading: true };
        render(<HeaderNav />);
        expect(screen.queryByRole("link", { name: "ログイン" })).toBeNull();
        expect(screen.queryByRole("link", { name: "新規登録" })).toBeNull();
    });

    it("ログイン・新規登録の画面そのものでは出さない", () => {
        setRole("anonymous");
        for (const p of ["/login", "/signup"]) {
            pathname.current = p;
            const { unmount } = render(<HeaderNav />);
            expect(screen.queryByRole("link", { name: "ログイン" })).toBeNull();
            expect(screen.queryByRole("link", { name: "新規登録" })).toBeNull();
            unmount();
        }
    });

    it("押すと nav_click（area=header・dest=signup）", () => {
        setRole("anonymous");
        render(<HeaderNav />);
        const link = screen.getByRole("link", { name: "新規登録" });
        link.addEventListener("click", (e) => e.preventDefault());
        fireEvent.click(link);
        expect(gtag.mock.calls.filter((c) => c[1] === "nav_click").map((c) => c[2])).toEqual([
            expect.objectContaining({ area: "header", dest: "signup" }),
        ]);
    });

    it("押すと nav_click（area=header・dest=login）。☰ の中の行は area=menu", () => {
        setRole("anonymous");
        render(<HeaderNav />);
        const link = screen.getByRole("link", { name: "ログイン" });
        link.addEventListener("click", (e) => e.preventDefault());
        fireEvent.click(link);
        fireEvent.click(screen.getByLabelText("メニューを開く"));
        fireEvent.click(screen.getByRole("button", { name: "観光スポット" }));
        const navs = gtag.mock.calls.filter((c) => c[1] === "nav_click").map((c) => c[2]);
        expect(navs).toEqual([
            expect.objectContaining({ area: "header", dest: "login" }),
            expect.objectContaining({ area: "menu", dest: "spots" }),
        ]);
    });
});

// メニューが「反応しなくなる」回帰を毎回捕まえるための専用テスト。
// ハンバーガーの開閉・各種クローズ経路・遷移・スクロールロックを網羅する。
describe("HeaderNav - メニュー開閉の回帰ガード", () => {
    beforeEach(() => {
        setRole("general");
        document.body.style.overflow = "";
    });

    it("ハンバーガーで開いて、もう一度押すと閉じる（トグルが効く）", () => {
        render(<HeaderNav />);
        // 初期は閉じている
        expect(screen.getByLabelText("メニューを開く")).toHaveAttribute("aria-expanded", "false");
        expect(screen.queryByRole("dialog")).toBeNull();

        // 開く
        fireEvent.click(screen.getByLabelText("メニューを開く"));
        expect(screen.getByRole("dialog")).toBeInTheDocument();
        const closeBtn = screen.getByLabelText("メニューを閉じる");
        expect(closeBtn).toHaveAttribute("aria-expanded", "true");

        // 同じボタンで閉じる
        fireEvent.click(closeBtn);
        expect(screen.queryByRole("dialog")).toBeNull();
        expect(screen.getByLabelText("メニューを開く")).toHaveAttribute("aria-expanded", "false");
    });

    it("背景（バックドロップ）タップで閉じる", () => {
        render(<HeaderNav />);
        fireEvent.click(screen.getByLabelText("メニューを開く"));
        const dialog = screen.getByRole("dialog");
        // 最初の子要素がバックドロップ
        fireEvent.click(dialog.firstElementChild as Element);
        expect(screen.queryByRole("dialog")).toBeNull();
    });

    it("Escape キーで閉じる", () => {
        render(<HeaderNav />);
        fireEvent.click(screen.getByLabelText("メニューを開く"));
        expect(screen.getByRole("dialog")).toBeInTheDocument();
        fireEvent.keyDown(document, { key: "Escape" });
        expect(screen.queryByRole("dialog")).toBeNull();
    });

    it("メニュー項目を押すと遷移し、メニューが閉じる", () => {
        render(<HeaderNav />);
        fireEvent.click(screen.getByLabelText("メニューを開く"));
        const dialog = screen.getByRole("dialog");
        fireEvent.click(within(dialog).getByText("観光スポット"));
        expect(mockPush).toHaveBeenCalledTimes(1);
        expect(screen.queryByRole("dialog")).toBeNull();
    });

    // **ロックは共通実装（`lib/utils/scrollLock.ts`）に寄せた。**
    // 自前の `overflow` だけでは iOS Safari や内蔵ブラウザで背景が動く、と
    // 共通実装のコメントが書いている。位置の復元と入れ子の数え上げも要る。
    it("ロックは position:fixed まで掛ける（overflow だけにしない）", () => {
        setRole("general");
        render(<HeaderNav />);
        fireEvent.click(screen.getByLabelText("メニューを開く"));

        expect(document.body.style.position, "overflow だけのロックに戻っている").toBe("fixed");

        fireEvent.click(screen.getByLabelText("メニューを閉じる"));
        expect(document.body.style.position).toBe("");
    });

    it("開くと body のスクロールがロックされ、閉じると解除される", () => {
        render(<HeaderNav />);
        fireEvent.click(screen.getByLabelText("メニューを開く"));
        expect(document.body.style.overflow).toBe("hidden");
        fireEvent.click(screen.getByLabelText("メニューを閉じる"));
        expect(document.body.style.overflow).toBe("");
    });

    it("ハンバーガーボタンは常に表示され、ラベルが状態に追従する", () => {
        render(<HeaderNav />);
        const btn = screen.getByLabelText("メニューを開く");
        expect(btn).toBeInTheDocument();
        fireEvent.click(btn);
        expect(screen.getByLabelText("メニューを閉じる")).toBeInTheDocument();
    });
});

// `loading` を受け取っているのに使っておらず、Cognito のセッション確認が
// 終わる前は isAuthenticated が false なので、**ログイン済みの人にも一瞬
// 「ログイン / 新規登録」が並んでいた**。押すとログイン済みのまま
// ログイン画面に飛ぶ。
describe("認証状態が分かるまで", () => {
    it("判定中はログイン/新規登録もログアウトも出さない", () => {
        authState.current = { ...authState.current, isAuthenticated: false, loading: true };
        render(<HeaderNav />);
        fireEvent.click(screen.getByLabelText(/メニュー|Menu/i));

        expect(screen.queryByRole("button", { name: /Login|ログイン/ })).toBeNull();
        expect(screen.queryByRole("button", { name: /Sign up|^登録$|新規登録/ })).toBeNull();
        expect(screen.queryByRole("button", { name: /Logout|ログアウト/ })).toBeNull();
    });

    it("判定が終われば従来どおり出し分ける", () => {
        authState.current = { ...authState.current, isAuthenticated: false, loading: false };
        const { unmount } = render(<HeaderNav />);
        fireEvent.click(screen.getByLabelText(/メニュー|Menu/i));
        expect(screen.getByRole("button", { name: /Login|ログイン/ })).toBeInTheDocument();
        unmount();

        authState.current = { ...authState.current, isAuthenticated: true, loading: false };
        render(<HeaderNav />);
        fireEvent.click(screen.getByLabelText(/メニュー|Menu/i));
        expect(screen.getByRole("button", { name: /Logout|ログアウト/ })).toBeInTheDocument();
    });
});

// パネルは createPortal(..., document.body) で body の末尾に出るので、
// DOM 順は**ページの一番最後**。開いてから Tab を押すと、フォーカスは
// メニューではなくその下の本文へ進み、トップページなら数十個のリンクと
// フッターを通り抜けないと「マイページ」に届かなかった（＝開いても入れない）。
describe("HeaderNav: 開いたらメニューの中へ入れる", () => {
    it("開くとメニュー内の最初の項目にフォーカスが移る", async () => {
        render(<HeaderNav />);
        const toggle = screen.getByLabelText("メニューを開く");
        fireEvent.click(toggle);

        const panel = await screen.findByRole("dialog");
        const first = panel.querySelector<HTMLElement>('a[href], button:not([disabled])');
        expect(first).not.toBeNull();
        await waitFor(() => expect(document.activeElement).toBe(first));
    });

    // 戻さないとフォーカスが body に落ち、次の Tab がページ先頭からになる
    it("閉じたら開いたボタンへフォーカスが戻る", async () => {
        render(<HeaderNav />);
        const toggle = screen.getByLabelText("メニューを開く");
        fireEvent.click(toggle);
        await screen.findByRole("dialog");

        // 開いているときはラベルが変わる
        fireEvent.click(screen.getByLabelText("メニューを閉じる"));
        await waitFor(() => expect(document.activeElement).toBe(toggle));
    });
});

// ヘッダーはルートレイアウトにあるのでクライアント遷移では再マウント
// されない。`open` を戻すのはリンク・Escape・× の3つだけで、**戻る・進む**
// では背後のページだけが変わり、オーバーレイと `body` のスクロールロックが
// 残っていた（スマホの「戻る＝閉じる」と逆に、遷移だけが起きる）。
describe("画面が変わったらメニューを閉じる", () => {
    it("戻る・進むでパスが変われば閉じる（body のロックも戻る）", () => {
        setRole("general");
        pathname.current = "/";
        const { rerender } = render(<HeaderNav />);
        fireEvent.click(screen.getByLabelText("メニューを開く"));
        expect(screen.getByRole("dialog")).toBeInTheDocument();
        expect(document.body.style.overflow).toBe("hidden");

        // ブラウザの戻る＝パスだけが変わる（再マウントはされない）
        pathname.current = "/users";
        rerender(<HeaderNav />);

        expect(screen.queryByRole("dialog"), "遷移してもメニューが開いたまま").toBeNull();
        expect(document.body.style.overflow, "スクロールロックが残っている").toBe("");
    });

    // **ここは自分が入れた回帰。** `open = openedAt === pathname` は
    // 「画面が変わったら閉じる」ではなく「**そのパスに居る間ずっと開いている**」
    // という意味になる。閉じる操作を経ずに離れると `openedAt` が残り、
    // 戻ってきた瞬間に**触っていないのに開き直す**（スクロールロックも
    // かかり、フォーカスもメニューへ攫われる）。
    it("離れて戻ってきても、開き直さない", () => {
        setRole("general");
        pathname.current = "/";
        const { rerender } = render(<HeaderNav />);
        fireEvent.click(screen.getByLabelText("メニューを開く"));
        expect(screen.getByRole("dialog")).toBeInTheDocument();

        pathname.current = "/photo/x";      // 戻る
        rerender(<HeaderNav />);
        expect(screen.queryByRole("dialog")).toBeNull();

        pathname.current = "/";             // 進む（または同じ画面へ戻る）
        rerender(<HeaderNav />);
        expect(screen.queryByRole("dialog"), "触っていないのにメニューが開いた").toBeNull();
        expect(document.body.style.overflow, "スクロールロックが復活した").toBe("");
    });

    // **クエリだけ変わる移動もある。** `/users?id=A` → `?id=B`（プロフィールの
    // 行き来）や `/user/edit?id=` は `usePathname` が変わらないので、上の
    // 調整は効かない——メニューも `body` のロックも残ったまま、背後だけが
    // 新しいプロフィールに変わる。`useSearchParams` はルートレイアウトで
    // 使うと静的書き出し全体に響くので、履歴の移動そのものを聞く。
    it("クエリだけ変わる戻る・進むでも閉じる", () => {
        setRole("general");
        pathname.current = "/users";
        render(<HeaderNav />);
        fireEvent.click(screen.getByLabelText("メニューを開く"));
        expect(screen.getByRole("dialog")).toBeInTheDocument();
        expect(document.body.style.overflow).toBe("hidden");

        // 戻る（/users?id=B → /users?id=A）。パスは同じ
        fireEvent.popState(window, { state: null });

        expect(screen.queryByRole("dialog"), "クエリだけの移動でメニューが残っている").toBeNull();
        expect(document.body.style.overflow, "スクロールロックが残っている").toBe("");
    });

    // 閉じているときの戻る・進むは何もしない（開くほうへ倒さない）
    it("閉じているときの戻る・進むでは何も起きない", () => {
        setRole("general");
        pathname.current = "/users";
        render(<HeaderNav />);
        fireEvent.popState(window, { state: null });
        expect(screen.queryByRole("dialog")).toBeNull();
        expect(document.body.style.overflow).toBe("");
    });

    it("メニューを開いただけでは閉じない（パスは変わらない）", () => {
        setRole("general");
        pathname.current = "/";
        const { rerender } = render(<HeaderNav />);
        fireEvent.click(screen.getByLabelText("メニューを開く"));
        rerender(<HeaderNav />);   // 同じパスでの再描画
        expect(screen.getByRole("dialog")).toBeInTheDocument();
    });
});

// 撮影地マップ（/map）は 2026-11-12 に ≡ から外した（デザインの案 第10章「どこに何を置くか」）。
// 下の札（`BottomNav`・全ページ・全幅）の「マップ」と同じ所。どのロールでも出さない
describe("HeaderNav - 撮影地マップ", () => {
    it.each(["anonymous", "general", "admin"] as const)("%s にも出さない（下の札にある）", async (role) => {
        setRole(role);
        render(<HeaderNav />);
        await openMenu();
        expect(menuItems()).not.toContain("Map");
    });
});

// 共同アルバム（案C）は**招待リンクを配る側の画面**なので、ログイン中だけ。
// 未ログインに出すと、押した先が会員限定の案内になる（行き先の無い項目）。
describe("HeaderNav - 共同アルバム", () => {
    it("ログイン中は出て、/user/albums へ移動する", async () => {
        setRole("general");
        render(<HeaderNav />);
        await openMenu();
        expect(menuItems()).toContain("Shared Albums");
        fireEvent.click(screen.getByRole("button", { name: "Shared Albums" }));
        expect(mockPush).toHaveBeenCalledWith("/user/albums");
    });

    it("未ログインには出さない", async () => {
        setRole("anonymous");
        render(<HeaderNav />);
        await openMenu();
        expect(menuItems(), "行き先の無い項目を出している").not.toContain("Shared Albums");
    });

    // **画面と同じ条件で出す。** 行き先は `useMemberGate`（グループが要る）で
    // 守られているので、`isAuthenticated` だけで出すと、グループ未所属の人には
    // **押した先が会員限定の案内**になる（登録直後にトリガーが失敗した人）
    it("グループ未所属には出さない（押した先が会員限定の案内になる）", async () => {
        authState.current = {
            isAuthenticated: true, isAdminUser: false, isGeneralUser: false,
            userId: "user-1", loading: false, logout: vi.fn(),
        };
        render(<HeaderNav />);
        await openMenu();
        expect(menuItems(), "会員限定の案内に当たる項目を出している").not.toContain("Shared Albums");
    });

    it("管理者にも出る", async () => {
        setRole("admin");
        render(<HeaderNav />);
        await openMenu();
        expect(menuItems()).toContain("Shared Albums");
    });
});

describe("HeaderNav - キーボードの輪", () => {
    it("メニューの項目の輪は見える色（真鍮・内側）。白8% の線（ring-line）では見えない", async () => {
        setRole("general");
        render(<HeaderNav />);
        await openMenu();
        const item = within(screen.getByRole("navigation", { name: "メインメニュー" })).getAllByRole("button")[0];
        expect(item.className).toContain("focus-visible:ring-accent");
        expect(item.className).toContain("focus-visible:ring-inset");
        expect(item.className).not.toContain("focus-visible:ring-line");
    });
});

// 2026-11-09: 未ログインのいいねは端末に溜めない。以前に端末へ残ったお気に入りがあっても、
// 未ログインのメニューに「いいねした写真」を出さない（開くと空か、ログインの案内にしかならない）
describe("HeaderNav - いいねした写真の入口", () => {
    it("未ログインは、端末に古いお気に入りが残っていても出さない", () => {
        try { localStorage.setItem("photo-gallery-favorites", JSON.stringify(["p1"])); } catch { /* 無ければ出ないだけ */ }
        setRole("anonymous");
        render(<HeaderNav />);
        fireEvent.click(screen.getByLabelText("メニューを開く"));
        expect(menuItems().some((t) => /Favorites|いいね/.test(t)), "未ログインに出している").toBe(false);
    });

    it("ログイン済みには出す", () => {
        setRole("general");
        render(<HeaderNav />);
        fireEvent.click(screen.getByLabelText("メニューを開く"));
        expect(menuItems().some((t) => /Favorites|いいね/.test(t))).toBe(true);
    });
});

// 2026-11-10 札 #515: フッターから「行きたい場所」を外した代わりに、☰ のログイン中の組（いいね・保存の下）に足す
describe("HeaderNav - 行きたい場所の入口", () => {
    it("ログイン中は「旅を計画する」に出て、押すと /saved-spots へ", () => {
        setRole("general");
        render(<HeaderNav />);
        fireEvent.click(screen.getByLabelText("メニューを開く"));
        expect(within(screen.getByRole("region", { name: "旅を計画する" })).getByRole("button", { name: "行きたい場所" })).toBeInTheDocument();
        fireEvent.click(screen.getByRole("button", { name: "行きたい場所" }));
        expect(mockPush).toHaveBeenCalledWith(ROUTES.SAVED_SPOTS);
    });

    it("未ログインには出さない（本人だけの頁で、開いても空になる）", () => {
        setRole("anonymous");
        render(<HeaderNav />);
        fireEvent.click(screen.getByLabelText("メニューを開く"));
        expect(menuItems()).not.toContain("行きたい場所");
    });
});


// スマホは下から出るシート（iOS の `SiteMenuView` と同じ節と形）
describe("HeaderNav - スマホのシート", () => {
    it("節は 旅を計画する、旅を残す、探す、ほか。前の行き先は1つも減らさない", async () => {
        setRole("general");
        render(<HeaderNav />);
        await openMenu();
        const sheet = screen.getByTestId("menu-sheet");
        expect(within(sheet).getAllByRole("heading", { level: 2 }).map((h) => h.textContent)).toEqual(["旅を計画する", "旅を残す", "探す", "ほか"]);
        expect(menuItems()).toEqual(["メッセージ", "行きたい場所", "Shared Albums", "観光スポット", "ユーザーを探す", "写真とカメラの教科書", "使い方", "Favorites", "Saved", "Settings", "Logout"]);
        // 行は 72、素の行は 52。説明は読み上げの説明として付く
        const want = within(sheet).getByRole("button", { name: "行きたい場所" });
        expect(want.style.minHeight).toBe("72px");
        expect(want).toHaveAccessibleDescription("行きたい場所を地図で見る");
        expect(within(sheet).getByRole("button", { name: "Settings" }).style.minHeight).toBe("52px");
        expect(sheet.textContent).not.toMatch(/[・·]/);
        expect(within(sheet).getByRole("link", { name: "利用規約" }).getAttribute("href")).toBe(ROUTES.TERMS);
        expect(within(sheet).getByRole("link", { name: "プライバシーポリシー" }).getAttribute("href")).toBe(ROUTES.PRIVACY);
    });

    it("ログイン前は 探す と ほか だけ。シートの中の「閉じる」で閉じる", async () => {
        setRole("anonymous");
        render(<HeaderNav />);
        await openMenu();
        const sheet = screen.getByTestId("menu-sheet");
        expect(within(sheet).getAllByRole("heading", { level: 2 }).map((h) => h.textContent)).toEqual(["探す", "ほか"]);
        fireEvent.click(within(sheet).getByRole("button", { name: "閉じる" }));
        expect(screen.queryByRole("dialog")).toBeNull();
    });
});

// 2026-12-24 owner 判断: PC（1024px 以上）では下のタブを出さず、投稿とマイページの入口を上の帯とメニューに置く
describe("HeaderNav - PC の投稿とマイページ", () => {
    const setWide = (wide: boolean) => {
        window.matchMedia = ((q: string) => ({ matches: wide && q.includes("min-width: 64rem"), media: q, addEventListener() {}, removeEventListener() {} })) as unknown as typeof window.matchMedia;
    };
    const original = window.matchMedia;
    const opened = vi.fn();
    let off = () => {};
    beforeEach(() => { pathname.current = "/"; opened.mockReset(); off = registerPostEntry(opened); });
    afterEach(() => { off(); window.matchMedia = original; pathname.current = "/"; });

    it("ログイン中の「投稿する」は、押したボタンを渡して投稿の2択を開く", () => {
        setRole("general");
        render(<HeaderNav />);
        const btn = screen.getByTestId("header-post");
        fireEvent.click(btn);
        expect(opened).toHaveBeenCalledWith("header", btn);
    });

    it("ログイン前と、投稿の頁では「投稿する」を出さない", () => {
        setRole("anonymous");
        const { unmount } = render(<HeaderNav />);
        expect(screen.queryByTestId("header-post")).toBeNull();
        unmount();
        setRole("general");
        pathname.current = ROUTES.UPLOAD;
        render(<HeaderNav />);
        expect(screen.queryByTestId("header-post")).toBeNull();
    });

    it("PC のメニュー: ログイン中はいちばん上に「マイページ」、押すと自分の頁へ", async () => {
        setWide(true);
        setRole("general");
        render(<HeaderNav />);
        await openMenu();
        expect(menuItems()[0]).toBe("マイページ");
        // PC は小さい板のまま（シートにしない）
        expect(screen.queryByTestId("menu-sheet")).toBeNull();
        expect(menuItems()).not.toContain("写真を投稿する");
        fireEvent.click(screen.getByText("マイページ"));
        expect(mockPush).toHaveBeenCalledWith(ROUTES.USER_PROFILE("user-1"));
    });

    it("PC のメニュー: ログイン前は「写真を投稿する」。押すとメニューを閉じて投稿の入口を開く", async () => {
        setWide(true);
        setRole("anonymous");
        render(<HeaderNav />);
        await openMenu();
        expect(menuItems()).not.toContain("マイページ");
        fireEvent.click(screen.getByText("写真を投稿する"));
        expect(opened).toHaveBeenCalledWith("menu", screen.getByLabelText("メニューを開く"));
        expect(screen.queryByRole("dialog")).toBeNull();
    });

    it("PC のメニューの「マイページ」は nav_click（area=menu・dest=me）を数える", async () => {
        const gtag = vi.fn();
        (window as unknown as { gtag?: unknown }).gtag = gtag;
        setWide(true);
        setRole("general");
        render(<HeaderNav />);
        await openMenu();
        fireEvent.click(screen.getByText("マイページ"));
        expect(gtag.mock.calls.filter((c) => c[1] === "nav_click").map((c) => c[2])).toEqual([expect.objectContaining({ area: "menu", dest: "me" })]);
        delete (window as unknown as { gtag?: unknown }).gtag;
    });

    it("メニューを開いたまま「投稿する」や上の帯の行き先を押すと、メニューを閉じる", async () => {
        setWide(true);
        setRole("general");
        render(<><a data-header-press="" href="#x">観光スポット</a><HeaderNav /></>);
        for (const press of [() => screen.getByTestId("header-post"), () => screen.getAllByText("観光スポット")[0]]) {
            await openMenu();
            expect(screen.getByLabelText("メニューを閉じる")).toBeTruthy();
            fireEvent.click(press());
            expect(screen.getByLabelText("メニューを開く")).toBeTruthy();
        }
    });

    it("狭い画面のメニューには、どちらも足さない（下のタブにある）", async () => {
        setWide(false);
        for (const role of ["general", "anonymous"] as const) {
            setRole(role);
            const { unmount } = render(<HeaderNav />);
            await openMenu();
            expect(menuItems()).not.toContain("マイページ");
            expect(menuItems()).not.toContain("写真を投稿する");
            unmount();
        }
    });
});
