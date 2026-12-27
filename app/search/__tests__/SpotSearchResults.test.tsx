import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import Results from "../SpotSearchResults";
import { LocaleProvider } from "../../i18n/context";
import { resetSpotSearchIndex, useSpotSearchIndex } from "../../../lib/hooks/useSpotSearchIndex";

/**
 * **「さがす」の撮影スポットの節。** 写真が0枚でも撮影地ガイドへ案内する。
 * 索引は語を打ったときに初めて取りに行く（探さない人に 130KB を配らない）。
 */
const ROWS = [
    { s: "ginzan-onsen", n: "銀山温泉", r: "ぎんざんおんせん", g: "山形県 尾花沢市", image: { src: "/images/spots/thumb/ginzan-onsen.jpg", credit: { author: "Photographer", license: "CC BY 4.0" } } },
    ...Array.from({ length: 8 }, (_, i) => ({ s: `yamagata-${i}`, n: `山形の場所${i}`, g: "山形県 山形市" })),
];
/** 本番と同じく、索引は親が1か所で取って渡す（`GalleryPageClient`） */
function SpotSearchResults({ query, locale, hasPhotos = true }: { query: string; locale: string; hasPhotos?: boolean }) {
    return <Results query={query} locale={locale} index={useSpotSearchIndex(query)} hasPhotos={hasPhotos} />;
}
const fetchMock = vi.fn();
const renderWithLocale = (ui: React.ReactElement) => render(<LocaleProvider>{ui}</LocaleProvider>);

beforeEach(() => {
    resetSpotSearchIndex();
    fetchMock.mockReset().mockResolvedValue({ ok: true, json: async () => ROWS });
    vi.stubGlobal("fetch", fetchMock);
});

describe("SpotSearchResults", () => {
    it("語が無ければ取りに行かず、何も出さない", () => {
        renderWithLocale(<SpotSearchResults query="" locale="ja" />);
        expect(fetchMock).not.toHaveBeenCalled();
        expect(screen.queryByTestId("search-spot-results")).toBeNull();
    });

    it("「銀山温泉」でガイドへのリンクを出す（写真の件数とは別の見出し）", async () => {
        renderWithLocale(<SpotSearchResults query="銀山温泉" locale="ja" />);
        const link = await screen.findByRole("link", { name: /銀山温泉/ });
        expect(link.getAttribute("href")).toBe("/spots/ginzan-onsen");
        expect(screen.getByRole("heading", { level: 2 }).textContent, "数は見出しの文に入れない").toBe("観光スポット");
        expect(screen.getByText("1か所")).toBeTruthy();
        expect(fetchMock).toHaveBeenCalledWith("/app/data/spot-search.json");
    });

    it("代表写真がある結果にはミニ画像とクレジットを表示する", async () => {
        const { container } = renderWithLocale(<SpotSearchResults query="銀山温泉" locale="ja" />);
        await screen.findByRole("link", { name: /銀山温泉/ });
        const img = container.querySelector("img");
        expect(img).not.toBeNull();
        expect(img!.getAttribute("src")).toBe("/images/spots/thumb/ginzan-onsen.jpg");
        expect(screen.getByText("CC BY 4.0")).toBeTruthy();
    });

    it("スポット結果はタップ領域と余白を確保する", async () => {
        renderWithLocale(<SpotSearchResults query="銀山温泉" locale="ja" />);
        const link = await screen.findByRole("link", { name: /銀山温泉/ });
        expect(link.className).toContain("min-h-[72px]");
        expect(link.className).toContain("py-2");
        expect(link.className).toContain("focus-visible:ring-2");
    });

    it("ミニ画像の読み込みに失敗したら地図ピンへ切り替える", async () => {
        const { container } = renderWithLocale(<SpotSearchResults query="銀山温泉" locale="ja" />);
        await screen.findByRole("link", { name: /銀山温泉/ });
        const img = container.querySelector("img");
        expect(img).not.toBeNull();
        fireEvent.error(img!);   // 1回目は札用の版を外して小さい版に戻す（`SpotPhoto`）
        fireEvent.error(container.querySelector("img")!);
        expect(container.querySelector("img")).toBeNull();
        expect(screen.queryByText("CC BY 4.0")).toBeNull();
        expect(screen.getByRole("link", { name: /銀山温泉/ })).toBeTruthy();
    });

    it("代表写真がない結果は地図ピンのまま表示する", async () => {
        const { container } = renderWithLocale(<SpotSearchResults query="山形の場所0" locale="ja" />);
        await screen.findByRole("link", { name: /山形の場所0/ });
        expect(container.querySelector("img")).toBeNull();
    });

    it("当たりが多ければ5件で畳み、押すと全部出す", async () => {
        renderWithLocale(<SpotSearchResults query="山形" locale="ja" />);
        await screen.findByTestId("search-spot-results");
        expect(screen.getAllByRole("link")).toHaveLength(5);
        const expand = screen.getByRole("button", { name: /9か所をすべて表示する/ });
        expect(expand.getAttribute("aria-expanded")).toBe("false");
        expect(expand.className).toContain("focus-visible:ring-2");
        fireEvent.click(expand);
        expect(screen.getAllByRole("link")).toHaveLength(9);
        const collapse = screen.getByRole("button", { name: "閉じる" });
        expect(collapse.getAttribute("aria-expanded")).toBe("true");
        fireEvent.click(collapse);
        expect(screen.getAllByRole("link")).toHaveLength(5);
        expect(screen.getByRole("button", { name: /すべて表示する/ }).getAttribute("aria-expanded")).toBe("false");
    });

    it("検索語が変わったら展開状態を引き継がず、5件に戻る（iOSと同じ）", async () => {
        const { rerender } = renderWithLocale(<SpotSearchResults query="山形" locale="ja" />);
        await screen.findByTestId("search-spot-results");
        fireEvent.click(screen.getByRole("button", { name: /すべて表示/ }));
        expect(screen.getAllByRole("link")).toHaveLength(9);

        rerender(<LocaleProvider><SpotSearchResults query="山形県" locale="ja" /></LocaleProvider>);
        expect(screen.getAllByRole("link")).toHaveLength(5);
        expect(screen.getByRole("button", { name: /すべて表示する/ }).getAttribute("aria-expanded")).toBe("false");
    });

    it("当たりが無ければ節ごと出さない", async () => {
        renderWithLocale(<SpotSearchResults query="パリ" locale="ja" />);
        await waitFor(() => expect(fetchMock).toHaveBeenCalled());
        expect(screen.queryByTestId("search-spot-results")).toBeNull();
    });

    // 2026-12-21: 読めなかったら黙って消さず、失敗の文と「もう一度」を出す（写真の結果はそのまま使える）
    it("索引を読めなければ「観光スポットを読み込めませんでした」と「もう一度」を出し、押すと取り直す", async () => {
        fetchMock.mockResolvedValue({ ok: false, json: async () => null });
        renderWithLocale(<SpotSearchResults query="銀山温泉" locale="ja" />);
        const err = await screen.findByTestId("search-spot-error");
        expect(err.textContent).toContain("観光スポットを読み込めませんでした。");
        expect(screen.queryByTestId("search-spot-results")).toBeNull();
        fetchMock.mockResolvedValue({ ok: true, json: async () => ROWS });
        fireEvent.click(screen.getByRole("button", { name: "もう一度読み込む" }));
        expect(await screen.findByRole("link", { name: /銀山温泉/ })).toBeTruthy();
        expect(screen.queryByTestId("search-spot-error")).toBeNull();
    });

    // 読み込み中は見出しも骨組みも出さず、1行だけ（当たらない語で場所を取ると、届いたあとに上へ縮む）
    it("索引が届くまでは「探しています」の1行だけ。届いたら結果に替わる", async () => {
        let answer!: (v: unknown) => void;
        fetchMock.mockReturnValue(new Promise((r) => { answer = r; }));
        renderWithLocale(<SpotSearchResults query="銀山温泉" locale="ja" />);
        expect(screen.queryByTestId("search-spot-results")).toBeNull();
        expect(screen.queryByTestId("search-spot-error")).toBeNull();
        expect(screen.getByRole("status").textContent).toBe("観光スポットを探しています");
        answer({ ok: true, json: async () => ROWS });
        expect(await screen.findByRole("link", { name: /銀山温泉/ })).toBeTruthy();
        expect(screen.queryByRole("status")).toBeNull();
    });

    it("届いて当たりが0件なら、何も出さない", async () => {
        renderWithLocale(<SpotSearchResults query="パリ" locale="ja" />);
        await waitFor(() => expect(fetchMock).toHaveBeenCalled());
        expect(screen.queryByTestId("search-spot-results")).toBeNull();
        expect(screen.queryByTestId("search-spot-error")).toBeNull();
    });

    // 1b658978 のレビュー 4: 失敗したら、打ち足したときに取り直す
    it("索引の取得に失敗しても、語を打ち足せば取り直す", async () => {
        fetchMock.mockResolvedValueOnce({ ok: false, json: async () => null });
        const { rerender } = renderWithLocale(<SpotSearchResults query="銀山" locale="ja" />);
        await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
        rerender(<LocaleProvider><SpotSearchResults query="銀山温泉" locale="ja" /></LocaleProvider>);
        expect(await screen.findByRole("link", { name: /銀山温泉/ })).toBeTruthy();
        expect(fetchMock).toHaveBeenCalledTimes(2);
    });

    it("「人気」「評価」「枚数」を出さない", async () => {
        renderWithLocale(<SpotSearchResults query="山形" locale="ja" />);
        const sec = await screen.findByTestId("search-spot-results");
        expect(sec.textContent).not.toMatch(/人気|評価|枚/);
    });
});
