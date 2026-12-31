import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

// 自分のメダルの棚と名前の横の設定（`/user/badges`・2026-10-11 owner の決定）

const mockUserFetch = vi.hoisted(() => vi.fn());
const mockShowToast = vi.hoisted(() => vi.fn());
vi.mock("../../../../lib/utils/api", async (importActual) => ({
    ...(await importActual<typeof import("../../../../lib/utils/api")>()),
    userFetch: (...a: unknown[]) => mockUserFetch(...a),
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn(), back: vi.fn() }) }));
const auth = vi.hoisted(() => ({ current: { isAuthenticated: true, loading: false, userId: "me" as string | null } }));
vi.mock("../../../auth/context", () => ({ useAuth: () => auth.current }));
vi.mock("../../../i18n/context", () => ({ useLocale: () => ({ locale: "ja" }) }));
vi.mock("../../../../lib/hooks/useToast", () => ({ useToast: () => ({ showToast: mockShowToast }) }));

import { BADGE_KEYS } from "../../../../lib/data/badges";
import { howTo } from "../badgeGuide";
import BadgesPage from "../page";

const AT = "2026-10-01T00:00:00.000Z";
const BADGES = { first: { tier: 1, at: AT }, prefectures: { tier: 1, at: AT }, morning: { tier: 2, at: AT } };
const PROGRESS = {
    first: { count: 3, tier: 1, next: null },
    prefectures: { count: 13, tier: 1, next: 20 },
    morning: { count: 60, tier: 2, next: 100 },
    night: { count: 5, tier: 0, next: 10 },
};

const ok = (body: unknown) => Promise.resolve({ ok: true, json: async () => body });
const fail = () => Promise.resolve({ ok: false, status: 500, json: async () => ({}) });

function serve(profile: unknown, opts: { badges?: "ok" | "fail" | "none"; profile?: "ok" | "fail"; put?: unknown; putRes?: () => Promise<unknown> } = {}) {
    mockUserFetch.mockImplementation((url: string, init?: { method?: string }) => {
        if (url === "/user/profile" && init?.method === "PUT") return opts.putRes ? opts.putRes() : ok(opts.put ?? profile);
        if (url === "/user/profile") return opts.profile === "fail" ? fail() : ok(profile);
        if (url === "/user/badges") return opts.badges === "fail" ? fail() : opts.badges === "none" ? ok({ badges: {}, progress: PROGRESS }) : ok({ badges: BADGES, progress: PROGRESS });
        return ok({});
    });
}
const puts = () => mockUserFetch.mock.calls
    .filter((c) => (c[1] as { method?: string } | undefined)?.method === "PUT")
    .map((c) => JSON.parse((c[1] as { body: string }).body));

beforeEach(() => {
    mockUserFetch.mockReset();
    mockShowToast.mockReset();
    auth.current = { isAuthenticated: true, loading: false, userId: "me" };
});

async function openSheet() {
    await userEvent.click(await screen.findByTestId("name-side-open"));
    return screen.getByRole("dialog", { name: "名前の横の設定" });
}

describe("名前の横の設定", () => {
    it("🔴 初期値は生の値: proMarkStyle none は「外す」、verifiedMarkOff true は「外す」で開く", async () => {
        serve({ userId: "me", displayName: "旅人", pro: true, proMarkStyle: "none", verified: true, verifiedMarkOff: true, badges: BADGES, displayBadge: "morning" });
        render(<BadgesPage />);
        const dialog = await openSheet();
        const pro = within(dialog).getByRole("group", { name: "Pro マークの形" });
        expect(within(pro).getByRole("radio", { name: "外す" })).toBeChecked();
        const ver = within(dialog).getByRole("group", { name: "公式の印" });
        expect(within(ver).getByRole("radio", { name: "外す" })).toBeChecked();
        expect(within(dialog).getByRole("button", { name: "朝の光（銀）" })).toHaveAttribute("aria-pressed", "true");
        // 下見: 外している印は出さない
        const preview = within(dialog).getByTestId("name-side-preview");
        expect(preview.querySelector("[data-testid=pro-mark]")).toBeNull();
        expect(preview.querySelector("[data-testid=verified-badge]")).toBeNull();
        expect(preview.querySelector("[data-testid=name-side-preview-badge]")?.getAttribute("src")).toBe("/badges/medal-morning-2-s.webp");
    });

    it("何も変えずに決めても送らない", async () => {
        serve({ userId: "me", pro: true, proMarkStyle: "none", verified: true, badges: BADGES, displayBadge: "first" });
        render(<BadgesPage />);
        const dialog = await openSheet();
        await userEvent.click(within(dialog).getByRole("button", { name: "保存する" }));
        await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
        expect(puts()).toEqual([]);
    });

    it("変えた項目だけ送る: メダルを替え、Pro の印を外し、公式の印を外す", async () => {
        serve({ userId: "me", pro: true, proMarkStyle: "iris", verified: true, badges: BADGES, displayBadge: "first" });
        render(<BadgesPage />);
        const dialog = await openSheet();
        await userEvent.click(within(dialog).getByRole("button", { name: "都道府県（銅）" }));
        await userEvent.click(within(within(dialog).getByRole("group", { name: "Pro マークの形" })).getByRole("radio", { name: "外す" }));
        await userEvent.click(within(within(dialog).getByRole("group", { name: "公式の印" })).getByRole("radio", { name: "外す" }));
        await userEvent.click(within(dialog).getByRole("button", { name: "保存する" }));
        await waitFor(() => expect(puts()).toEqual([{ displayBadge: "prefectures", proMarkStyle: "none", verifiedMarkOff: true }]));
    });

    it("公式の印を付け直すと verifiedMarkOff: false だけ。押し直したメダルは null で外す", async () => {
        serve({ userId: "me", pro: false, verified: true, verifiedMarkOff: true, badges: BADGES, displayBadge: "first" });
        render(<BadgesPage />);
        const dialog = await openSheet();
        // Pro でない人には形の選択を出さない
        expect(within(dialog).queryByRole("group", { name: "Pro マークの形" })).toBeNull();
        await userEvent.click(within(within(dialog).getByRole("group", { name: "公式の印" })).getByRole("radio", { name: "付ける" }));
        await userEvent.click(within(dialog).getByRole("button", { name: "最初の一枚" }));
        await userEvent.click(within(dialog).getByRole("button", { name: "保存する" }));
        await waitFor(() => expect(puts()).toEqual([{ displayBadge: null, verifiedMarkOff: false }]));
    });

    it("公式でない人には「公式の印」を出さない", async () => {
        serve({ userId: "me", verified: false, badges: BADGES });
        render(<BadgesPage />);
        const dialog = await openSheet();
        expect(within(dialog).queryByRole("group", { name: "公式の印" })).toBeNull();
    });
});

describe("保存のあと・失敗", () => {
    const base = { userId: "me", pro: true, proMarkStyle: "iris", verified: false, badges: BADGES, displayBadge: "first" };

    it("保存できたら、札がサーバーの返した姿になる（替えたメダルの名前）", async () => {
        serve(base, { put: { ...base, displayBadge: "prefectures" } });
        render(<BadgesPage />);
        expect((await screen.findByTestId("name-side-current")).textContent).toContain("最初の一枚");
        const dialog = await openSheet();
        await userEvent.click(within(dialog).getByRole("button", { name: "都道府県（銅）" }));
        await userEvent.click(within(dialog).getByRole("button", { name: "保存する" }));
        await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
        expect(screen.getByTestId("name-side-current").textContent).toContain("都道府県（銅）");
        expect(mockShowToast).toHaveBeenCalledWith("保存しました", "success");
    });

    it("外して保存すると「まだ選んでいません」", async () => {
        serve(base, { put: { ...base, displayBadge: null } });
        render(<BadgesPage />);
        const dialog = await openSheet();
        await userEvent.click(within(dialog).getByRole("button", { name: "最初の一枚" }));
        await userEvent.click(within(dialog).getByRole("button", { name: "保存する" }));
        await waitFor(() => expect(screen.getByTestId("name-side-current").textContent).toContain("まだ選んでいません"));
    });

    it("応答の本文が読めないときは、送った分を手元で重ねる", async () => {
        serve(base, { putRes: () => Promise.resolve({ ok: true, json: async () => { throw new SyntaxError("bad json"); } }) });
        render(<BadgesPage />);
        const dialog = await openSheet();
        await userEvent.click(within(dialog).getByRole("button", { name: "朝の光（銀）" }));
        await userEvent.click(within(dialog).getByRole("button", { name: "保存する" }));
        await waitFor(() => expect(screen.getByTestId("name-side-current").textContent).toContain("朝の光（銀）"));
    });

    it("断られたら（400）サーバーの文言をエラーで出し、シートは閉じない", async () => {
        serve(base, { putRes: () => Promise.resolve({ ok: false, status: 400, json: async () => ({ error: "まだ手に入れていないメダルは選べません" }) }) });
        render(<BadgesPage />);
        const dialog = await openSheet();
        await userEvent.click(within(dialog).getByRole("button", { name: "都道府県（銅）" }));
        await userEvent.click(within(dialog).getByRole("button", { name: "保存する" }));
        expect(await within(dialog).findByRole("alert")).toHaveTextContent("まだ手に入れていないメダルは選べません");
        expect(screen.getByRole("dialog", { name: "名前の横の設定" })).toBeInTheDocument();
        // 札は元のまま
        expect(screen.getByTestId("name-side-current").textContent).toContain("最初の一枚");
    });

    it("PRO の札は横長の枠で描く（選択肢・下見とも）", async () => {
        serve({ ...base, proMarkStyle: "plate" });
        render(<BadgesPage />);
        const dialog = await openSheet();
        const preview = within(dialog).getByTestId("name-side-preview").querySelector("[data-testid=pro-mark]") as HTMLElement;
        expect([preview.style.width, preview.style.height]).toEqual(["35px", "20px"]);
        const group = within(dialog).getByRole("group", { name: "Pro マークの形" });
        const option = within(group).getByRole("radio", { name: /PRO$/ }).closest("label")!.querySelector("img") as HTMLElement;
        expect([option.style.width, option.style.height]).toEqual(["28px", "16px"]);
    });
});

describe("自分の棚", () => {
    it("3つの棚板に分け、持っているものに「あと◯で銀」、まだのものは灰色で「あと◯枚で銅」", async () => {
        serve({ userId: "me", badges: BADGES });
        render(<BadgesPage />);
        const shelf = await screen.findByTestId("medal-shelf");
        const items = within(shelf).getAllByTestId("medal-shelf-item");
        const pref = items.find((li) => li.textContent?.includes("都道府県（銅）"))!;
        expect(pref).toHaveAttribute("data-owned", "true");
        expect(pref.textContent).toContain("あと7か所で銀");
        const night = items.find((li) => li.textContent?.includes("夜の光"))!;
        expect(night).toHaveAttribute("data-owned", "false");
        expect(night.textContent).toContain("あと5枚で銅");
        // 総数は棚板ごとの数だけで言う。見出しは読み上げ用
        expect(screen.queryByTestId("badges-count")).toBeNull();
        expect(screen.getByRole("heading", { level: 2, name: "手に入れたバッジ" }).className).toContain("sr-only");
        expect(within(shelf).getAllByTestId("medal-shelf-section").map((sec) => `${sec.getAttribute("aria-label")} ${within(sec).getByTestId("medal-shelf-count").textContent}`))
            .toEqual(["投稿と旅 1 / 5", "光と季節 1 / 6", "行った場所 1 / 9"]);
    });

    it("読み込みに失敗したら棚だけ失敗と出す（名前の横は使える）", async () => {
        serve({ userId: "me", badges: BADGES }, { badges: "fail" });
        render(<BadgesPage />);
        expect((await screen.findByText(/メダルを\s*読み込めませんでした/)).closest('[role="alert"]'), "読み上げに伝わらない").not.toBeNull();
        expect(screen.getByTestId("name-side-open")).toBeInTheDocument();
    });

    it("プロフィールが読めなければ名前の横だけ失敗と出す", async () => {
        serve({}, { profile: "fail" });
        render(<BadgesPage />);
        expect((await screen.findByText(/いま飾っているメダルを読み込めませんでした/)).closest('[role="alert"]'), "読み上げに伝わらない").not.toBeNull();
        expect(await screen.findByTestId("medal-shelf")).toBeInTheDocument();
    });

    it("持っているものを先に並べ、まだのものの名前には段を付けない", async () => {
        serve({ userId: "me", badges: BADGES });
        render(<BadgesPage />);
        const sec = within(await screen.findByTestId("medal-shelf")).getByRole("region", { name: "光と季節" });
        const items = within(sec).getAllByTestId("medal-shelf-item");
        expect(items.map((li) => li.getAttribute("data-owned"))).toEqual(["true", "false", "false", "false", "false", "false"]);
        expect(items.find((li) => li.textContent?.includes("夜の光"))!.textContent).not.toContain("（銅）");
    });
});

describe("スマホの名前の横の札（iOS の横1行）", () => {
    it("題は「バッジ」で、説明の文は無い。札は「変える」と「外す」", async () => {
        serve({ userId: "me", badges: BADGES, displayBadge: "morning" });
        render(<BadgesPage />);
        expect((await screen.findByTestId("name-side-current")).textContent).toBe("名前の横に飾る朝の光（銀）");
        expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("バッジ");
        expect(screen.queryByText(/写真を投稿すると/)).toBeNull();
        expect(screen.getByTestId("name-side-open").textContent).toBe("変える");
    });

    it("「外す」は displayBadge の null だけを送り、「選ぶ」に替わる。だめなら残して言う", async () => {
        const base = { userId: "me", badges: BADGES, displayBadge: "morning" };
        serve(base, { putRes: fail });
        render(<BadgesPage />);
        const takeOff = () => screen.findByRole("button", { name: "朝の光（銀）を外す" });
        await userEvent.click(await takeOff());
        await waitFor(() => expect(mockShowToast).toHaveBeenCalledWith(expect.stringContaining("外せませんでした"), "error"));
        expect(screen.getByTestId("name-side-current").textContent).toContain("朝の光");
        serve(base, { put: { ...base, displayBadge: null } });
        await userEvent.click(await takeOff());
        await waitFor(() => expect(screen.getByTestId("name-side-current").textContent).toContain("まだ選んでいません"));
        expect(puts().at(-1)).toEqual({ displayBadge: null });
        expect(screen.getByTestId("name-side-open").textContent).toBe("選ぶ");
        expect(screen.queryByRole("button", { name: /を外す$/ })).toBeNull();
    });
});

describe("棚のメダルを押す", () => {
    const press = async (name: RegExp) => {
        serve({ userId: "me", badges: BADGES });
        render(<BadgesPage />);
        const shelf = await screen.findByTestId("medal-shelf");
        await userEvent.click(within(shelf).getByRole("button", { name }));
        return screen.getByTestId("medal-sheet");
    };

    it("まだのものは、もらい方と今の数", async () => {
        const sheet = await press(/^夜の光/);
        expect(sheet.textContent).toContain("日の入りのあとに10枚撮ると、銅のメダル。\nいまは5枚です。");
        await userEvent.click(within(sheet).getByRole("button", { name: "閉じる" }));
        expect(screen.queryByTestId("medal-sheet")).toBeNull();
    });

    it("持っているものは、段つきの名前、取った日、今の数、次の段まで", async () => {
        const sheet = await press(/^都道府県/);
        expect(sheet.textContent).toContain("都道府県（銅）");
        expect(sheet.textContent).toContain("2026年10月1日に受け取りました");
        expect(sheet.textContent).toContain("写真の撮影地の都道府県13か所");
        expect(sheet.textContent).toContain("あと7か所で銀");
        expect(sheet.textContent).not.toContain("のメダル。");
    });
});

describe("もらい方の文", () => {
    it("数えるメダルは全部、日英とも文がある。進み具合が無ければ数を言わない", () => {
        const counted = BADGE_KEYS.filter((k) => !["first", "earlyUser", "supporter", "supporterYear"].includes(k));
        for (const k of counted) {
            expect(howTo(k, { count: 1, tier: 0, next: 3 }, "ja"), k).toMatch(/と、銅のメダル。\nいまは1.*です。$/);
            expect(howTo(k, { count: 1, tier: 0, next: 3 }, "en"), k).toMatch(/ for a bronze medal\.\nYou have 1.*\.$/);
            expect(howTo(k, undefined, "ja"), k).toMatch(/を数えるメダルです。$/);
        }
        expect(howTo("first", undefined, "ja")).toBe("写真を1枚載せると、メダルがもらえます。");
        expect(howTo("seasons", { count: 5, tier: 3, next: 12 }, "ja")).toBe("春夏秋冬を撮った年が3年になると、虹のメダル。\nいまは5つです。");
        expect(howTo("wish", { count: 1, tier: 1, next: 5 }, "en")).toBe("Photograph 5 wishlist spots for a silver medal.\nYou have 1 spot.");
    });
});

describe("0個のとき", () => {
    it("投稿への一手を出し、飾るメダルのボタンは出さない", async () => {
        serve({ userId: "me", badges: {} }, { badges: "none" });
        render(<BadgesPage />);
        expect(await screen.findByRole("link", { name: "写真を投稿する" })).toHaveAttribute("href", "/user/upload");
        expect(screen.getByRole("heading", { name: "手に入るバッジ" })).toBeInTheDocument();
        expect(screen.queryByTestId("name-side-open")).toBeNull();
    });

    it("付け外しできる印を持つ人には、設定への1行を残す", async () => {
        serve({ userId: "me", verified: true, badges: {} }, { badges: "none" });
        render(<BadgesPage />);
        await screen.findByRole("link", { name: "写真を投稿する" });
        expect(screen.getByTestId("name-side-open")).toHaveTextContent("公式の印はここで付け外しできます");
    });
});

describe("ログインしていない人", () => {
    it("ログインの頁へ送らず、何の頁かと道を出す", () => {
        auth.current = { isAuthenticated: false, loading: false, userId: null };
        render(<BadgesPage />);
        expect(screen.getByText(/手に入れたメダルが、ここに並びます/)).toBeInTheDocument();
        expect(screen.getByRole("link", { name: "新規登録する" })).toBeInTheDocument();
        expect(mockUserFetch).not.toHaveBeenCalled();
    });
});
