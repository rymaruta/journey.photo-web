import React from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";

/**
 * 今日の一問の画面。固定したいのは:
 *  1. **日本時間の暦日**のファイルを読む（UTC の日付で読まない）
 *  2. 答えは1回。選んだものは日付ごとに端末へ残り、開き直しても結果のまま
 *  3. 「まだ読んでいる」「その日の問題が無い」「読めなかった」を混ぜない
 *  4. 写真の作者とライセンスは答える前から出す
 */
vi.mock("../../i18n/context", () => ({ useLocale: () => ({ locale: "ja", labels: {} }) }));
const toast = vi.hoisted(() => vi.fn());
vi.mock("../../../lib/hooks/useToast", () => ({ useToast: () => ({ showToast: toast }) }));
const share = vi.hoisted(() => vi.fn(async () => "shared"));
const copy = vi.hoisted(() => vi.fn(async () => true));
vi.mock("../../../lib/utils/share", () => ({ shareUrl: share, copyToClipboard: copy }));
vi.mock("../../components/SaveSpotButton", () => ({
    default: ({ slug, kind, tone }: { slug: string; kind: string; tone?: string }) => <span data-testid="save" data-tone={tone}>{`${kind}:${slug}`}</span>,
}));

import DailyQuizClient from "../DailyQuizClient";

const QUIZ = (date: string) => ({
    date,
    photo: {
        url: "https://journey-photo.com/images/spots/ginzan-onsen.jpg",
        author: "撮影者A",
        license: "CC BY-SA 4.0",
        licenseUrl: "https://creativecommons.org/licenses/by-sa/4.0",
        pageUrl: "https://commons.wikimedia.org/wiki/File:Ginzan.jpg",
    },
    choices: [
        { spotId: "sp_000000000001", slug: "yamadera", name: "山寺", region: { prefecture: "山形県", city: "山形市" } },
        { spotId: "sp_000000000002", slug: "ginzan-onsen", name: "銀山温泉", region: { prefecture: "山形県", city: "尾花沢市" } },
        { spotId: "sp_000000000003", slug: "zao", name: "蔵王", region: { prefecture: "山形県" } },
        { spotId: "sp_000000000004", slug: "haguro", name: "羽黒山", region: { prefecture: "山形県" } },
    ],
    answer: "sp_000000000002",
});

const fetchMock = vi.fn();

/**
 * アプリに戻ってきた合図。**画面が聞き始めてから送る**——文字が出た瞬間は、合図を聞く用意（effect）がまだのことがあり、
 * 先に送ると消えて、いくら待っても読み直さない（重い時にだけ落ちた・2026-12-31）
 */
const listen = vi.spyOn(document, "addEventListener");
async function comeBack() {
    await waitFor(() => expect(listen).toHaveBeenCalledWith("visibilitychange", expect.any(Function)));
    document.dispatchEvent(new Event("visibilitychange"));
}

beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    // 2026-09-30 15:30 UTC ＝ 日本時間 10/1 00:30
    vi.setSystemTime(new Date("2026-09-30T15:30:00Z"));
    listen.mockClear();
    fetchMock.mockReset();
    fetchMock.mockImplementation(async () => ({ ok: true, status: 200, json: async () => QUIZ("2026-10-01") }));
    vi.stubGlobal("fetch", fetchMock);
    window.localStorage.clear();
    toast.mockReset();
    share.mockClear();
    copy.mockClear();
});

afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
});

describe("今日の一問", () => {
    it("眉、日付、問いを合わせて1つの見える見出し。答えるまでは答え方を言う", async () => {
        render(<DailyQuizClient />);
        const h1 = await screen.findByRole("heading", { level: 1, name: "今日の一問 10月1日 この写真はどこ？" });
        expect(h1.className).not.toContain("sr-only");
        expect(screen.getByText(/すぐに正解が分かります/)).toBeTruthy();
        fireEvent.click(screen.getByRole("button", { name: "銀山温泉" }));
        expect(screen.queryByText(/すぐに正解が分かります/)).toBeNull();
    });

    it("写真は切り抜かず、答えの塗りのボタンは「観光スポットを見る」だけ", async () => {
        render(<DailyQuizClient />);
        const img = await screen.findByRole("img", { name: "今日の一問の写真" });
        expect(img.className).toContain("object-contain");
        expect(img.className).not.toContain("object-cover");
        fireEvent.click(screen.getByRole("button", { name: "銀山温泉" }));
        const result = screen.getByTestId("quiz-result");
        expect([...result.querySelectorAll("a, button")].filter((e) => /bg-(primary|accent-fill)/.test(e.className)).map((e) => e.textContent)).toEqual(["観光スポットを見る"]);
        expect(screen.getByTestId("save").dataset.tone).toBe("line");
    });

    it("答えたら結果の全体が見える所まで送る（開き直しただけなら送らない）", async () => {
        const scroll = vi.fn();
        Element.prototype.scrollIntoView = scroll;
        try {
            const { unmount } = render(<DailyQuizClient />);
            fireEvent.click(await screen.findByRole("button", { name: "銀山温泉" }));
            expect(scroll).toHaveBeenCalledTimes(1);
            expect(scroll.mock.contexts[0]).toBe(screen.getByTestId("quiz-result"));
            unmount();
            render(<DailyQuizClient />);
            await screen.findByTestId("quiz-result");
            expect(scroll).toHaveBeenCalledTimes(1);
        } finally {
            delete (Element.prototype as { scrollIntoView?: unknown }).scrollIntoView;
        }
    });

    it("日本時間の暦日のファイルを読み、写真の出典を答える前から出す", async () => {
        render(<DailyQuizClient />);
        await screen.findByRole("button", { name: "銀山温泉" });
        expect(fetchMock).toHaveBeenCalledWith("/app/data/quiz/2026-10-01.json");
        expect(screen.getByText(/撮影者A/)).toBeTruthy();
        expect(screen.getByRole("link", { name: "CC BY-SA 4.0" }).getAttribute("href")).toContain("creativecommons.org");
        expect(screen.queryByTestId("quiz-result")).toBeNull();
    });

    it("正解を選ぶと結果・ガイド・行きたい・共有が出て、端末に残る", async () => {
        render(<DailyQuizClient />);
        fireEvent.click(await screen.findByRole("button", { name: "銀山温泉" }));
        const result = screen.getByTestId("quiz-result");
        expect(result.textContent).toContain("正解");
        expect(result.textContent).toContain("山形県 尾花沢市");
        expect(screen.getByRole("link", { name: "観光スポットを見る" }).getAttribute("href")).toBe("/spots/ginzan-onsen");
        expect(screen.getByTestId("save").textContent).toBe("spot:ginzan-onsen");
        expect(window.localStorage.getItem("journey-photo:quiz:2026-10-01")).toBe("sp_000000000002");
        // 答えは1回（4つとも押せない）
        const group = screen.getByRole("group", { name: "選択肢" });
        const choices = [...group.querySelectorAll("button")];
        expect(choices).toHaveLength(4);
        for (const b of choices) expect(b.disabled).toBe(true);
        // フォーカスは結果の見出しへ（そこで名前まで読まれる・読み上げの領域は別に置かない）
        await waitFor(() => expect(document.activeElement?.textContent).toBe("正解です。銀山温泉"));
        expect(screen.queryByRole("status")).toBeNull();
    });

    it("共有: 共有シートがあれば日付と ✓ だけ・無ければ結果の文ごとコピー（答えの名前は書かない）", async () => {
        render(<DailyQuizClient />);
        fireEvent.click(await screen.findByRole("button", { name: "銀山温泉" }));

        // 共有シートの無い端末（jsdom の既定）
        fireEvent.click(screen.getByRole("button", { name: "結果を共有する" }));
        await waitFor(() => expect(copy).toHaveBeenCalled());
        const copied = (copy.mock.calls[0] as unknown as [string])[0];
        expect(copied).toContain("10/1");
        expect(copied).toContain("今日の一問 10/1 正解");
        expect(copied).toMatch(/\/q$/);
        expect(copied).not.toContain("銀山温泉");
        expect(share).not.toHaveBeenCalled();

        // 共有シートのある端末
        Object.defineProperty(navigator, "share", { value: vi.fn(), configurable: true });
        try {
            fireEvent.click(screen.getByRole("button", { name: "結果を共有する" }));
            await waitFor(() => expect(share).toHaveBeenCalled());
            const [url, , text] = share.mock.calls[0] as unknown as [string, string, string];
            expect(url).toMatch(/\/q$/);
            expect(text).toContain("今日の一問 10/1 正解");
            expect(text).not.toContain("銀山温泉");
        } finally {
            delete (navigator as unknown as { share?: unknown }).share;
        }
    });

    it("共有シートに断られて URL だけ写ったら、結果の文ごと写し直す", async () => {
        share.mockImplementationOnce(async () => "copied");
        Object.defineProperty(navigator, "share", { value: vi.fn(), configurable: true });
        try {
            render(<DailyQuizClient />);
            fireEvent.click(await screen.findByRole("button", { name: "銀山温泉" }));
            fireEvent.click(screen.getByRole("button", { name: "結果を共有する" }));
            await waitFor(() => expect(copy).toHaveBeenCalled());
            expect((copy.mock.calls[0] as unknown as [string])[0]).toMatch(/ 10\/1 正解\n[\s\S]*\/q$/);
        } finally {
            delete (navigator as unknown as { share?: unknown }).share;
        }
    });

    it("白地は自分が選んだもの・外したら自分の選択に赤の縁と「選んだ答え」、正解は薄い真鍮の地と「正解」", async () => {
        render(<DailyQuizClient />);
        fireEvent.click(await screen.findByRole("button", { name: "山寺" }));
        const chosen = screen.getByRole("button", { name: "山寺 選んだ答え" });
        const answer = screen.getByRole("button", { name: /銀山温泉/ });
        expect(chosen.className).toContain("bg-primary");
        expect(chosen.getAttribute("aria-pressed")).toBe("true");
        expect(chosen.className).toContain("ring-danger");
        expect(answer.className).not.toContain("bg-primary");
        // 正解は字で示す。真鍮の輪はフォーカスの印と紛れるので付けない
        expect(answer.className).not.toContain("ring-accent");
        expect(answer.className).toContain("bg-accent-soft");
        expect(answer).toHaveAccessibleName("銀山温泉 正解");
        // 印は飾り（読み上げの名前に入れない）
        expect(answer.querySelector("svg")?.getAttribute("aria-hidden")).toBe("true");
        // 移った先は本物の見出し
        await waitFor(() => expect(document.activeElement?.tagName).toBe("H2"));
        const heading = document.activeElement as HTMLElement;
        // 枠を消すのはフォーカス中だけ（`focus:` 無しだとハイコントラスト表示で常に枠が出る）
        expect(heading.className).toMatch(/(^|\s)focus:outline-hidden(\s|$)/);
        expect(heading.className).not.toMatch(/(^|\s)outline-(hidden|none)(\s|$)/);
        // 読み上げの名前は親の大文字化を継がない
        expect(heading.querySelector(".sr-only")?.className).toContain("normal-case");
        await waitFor(() => expect(document.activeElement?.textContent).toBe("残念、正解はこちら。銀山温泉"));
    });

    it("端末に残せなくても答えられる", async () => {
        const spy = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("quota"); });
        try {
            render(<DailyQuizClient />);
            fireEvent.click(await screen.findByRole("button", { name: "銀山温泉" }));
            expect(screen.getByTestId("quiz-result").textContent).toContain("正解");
        } finally {
            spy.mockRestore();
        }
    });

    it("開いたまま日付をまたいで戻ってきたら、今日の問題を読み直す", async () => {
        render(<DailyQuizClient />);
        await screen.findByRole("button", { name: "銀山温泉" });
        fetchMock.mockImplementation(async () => ({ ok: true, status: 200, json: async () => QUIZ("2026-10-02") }));
        vi.setSystemTime(new Date("2026-10-01T15:30:00Z"));
        await comeBack();
        await waitFor(() => expect(fetchMock).toHaveBeenLastCalledWith("/app/data/quiz/2026-10-02.json"), { timeout: 5000 });
        expect(await screen.findByText("10月2日", undefined, { timeout: 5000 })).toBeTruthy();
    }, 15_000);

    it("前日に答えたまま日付をまたぐと、今日の問題は答えていない状態で出る", async () => {
        render(<DailyQuizClient />);
        fireEvent.click(await screen.findByRole("button", { name: "銀山温泉" }));
        expect(screen.getByTestId("quiz-result")).toBeTruthy();
        fetchMock.mockImplementation(async () => ({ ok: true, status: 200, json: async () => QUIZ("2026-10-02") }));
        vi.setSystemTime(new Date("2026-10-01T15:30:00Z"));
        await comeBack();
        await screen.findByText("10月2日");
        expect(screen.queryByTestId("quiz-result")).toBeNull();
        expect((screen.getByRole("button", { name: "銀山温泉" }) as HTMLButtonElement).disabled).toBe(false);
    });

    it("同じ日のうちに戻ってきても読み直さない", async () => {
        render(<DailyQuizClient />);
        await screen.findByRole("button", { name: "銀山温泉" });
        await comeBack();
        await new Promise((r) => setTimeout(r, 20));
        expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it("外すと「残念」と正解の名前", async () => {
        render(<DailyQuizClient />);
        fireEvent.click(await screen.findByRole("button", { name: "山寺" }));
        const result = screen.getByTestId("quiz-result");
        expect(result.textContent).toContain("残念");
        expect(result.textContent).toContain("銀山温泉");
    });

    it("開き直すと結果のまま・選んだものが選択肢に無ければ答えていない扱い", async () => {
        window.localStorage.setItem("journey-photo:quiz:2026-10-01", "sp_000000000003");
        const { unmount } = render(<DailyQuizClient />);
        expect((await screen.findByTestId("quiz-result")).textContent).toContain("残念");
        unmount();

        window.localStorage.setItem("journey-photo:quiz:2026-10-01", "sp_999999999999");
        render(<DailyQuizClient />);
        await screen.findByRole("button", { name: "銀山温泉" });
        expect(screen.queryByTestId("quiz-result")).toBeNull();
    });

    it("ファイルが無い日・中身が違う日は「まだありません」", async () => {
        fetchMock.mockImplementation(async () => ({ ok: false, status: 404, json: async () => null }));
        const { unmount } = render(<DailyQuizClient />);
        expect(await screen.findByText(/今日の一問は、まだありません/)).toBeTruthy();
        unmount();

        fetchMock.mockImplementation(async () => ({ ok: true, status: 200, json: async () => QUIZ("2026-09-30") }));
        render(<DailyQuizClient />);
        expect(await screen.findByText(/今日の一問は、まだありません/)).toBeTruthy();
    });

    it("読めなかったときは断りと再読み込み（「まだありません」と言わない）", async () => {
        fetchMock.mockImplementationOnce(async () => ({ ok: false, status: 503, json: async () => null }));
        render(<DailyQuizClient />);
        expect(await screen.findByRole("alert")).toBeTruthy();
        expect(screen.queryByText(/まだありません/)).toBeNull();
        fireEvent.click(screen.getByRole("button", { name: "もう一度読み込む" }));
        await screen.findByRole("button", { name: "銀山温泉" });
        expect(fetchMock).toHaveBeenCalledTimes(2);
    });
});
