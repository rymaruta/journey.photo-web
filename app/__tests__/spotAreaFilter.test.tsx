import React from "react";
import { describe, it, expect, vi, afterEach } from "vitest";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { SpotIndexItem } from "../../lib/data/spotLink";

vi.mock("../../lib/utils/api", () => ({ userFetch: vi.fn(async () => ({ ok: true, json: async () => ({}) })) }));

import { LocaleProvider } from "../i18n/context";
import SpotIndexClient from "../components/SpotIndexClient";
import SpotJumpBand from "../components/SpotJumpBand";

/** 県の一覧の道具（名前で絞る、並べる、地図で見る）と、スマホの行、頁の中を跳ぶチップ（iOS にそろえた・2026-12-31） */
const item = (slug: string, name: string, category: string, cover = true): SpotIndexItem => ({
    slug, name, region: "福島県 田村市", stage: "published", category, summary: "説明。",
    cover: cover ? { src: `/images/spots/thumb/${slug}.jpg`, alt: "", credit: null } : null,
});
const ITEMS = [item("c", "鶴ヶ城", "城"), item("a", "あぶくま洞", "鍾乳洞"), item("b", "いいもり山", "山", false)];
const view = () => render(<LocaleProvider><SpotIndexClient spots={ITEMS} area={{ name: "福島県", nameEn: "Fukushima" }} mapHref="/map#8/37.40/140.40" /></LocaleProvider>);
const names = () => screen.queryAllByTestId("spot-card").map((c) => c.querySelector("h2")!.textContent);
const field = () => screen.getByRole("searchbox", { name: "福島県の観光スポットを名前で絞る" }) as HTMLInputElement;

afterEach(() => vi.unstubAllGlobals());

describe("県の一覧の道具", () => {
    it("名前で絞る（通信しない）。0件でも「絞り込みを外す」が1つあり、押すと欄も戻る", () => {
        const fetchMock = vi.fn();
        vi.stubGlobal("fetch", fetchMock);
        view();
        fireEvent.change(field(), { target: { value: "ｱぶくま" } });
        expect(names()).toEqual([]);
        fireEvent.change(field(), { target: { value: "あぶくま" } });
        expect(names()).toEqual(["あぶくま洞"]);
        expect(screen.getByTestId("spots-filter-line").textContent).toContain("1か所");
        fireEvent.change(field(), { target: { value: "無い名前" } });
        expect(screen.getByTestId("spots-no-match").textContent).toBe("当てはまる観光スポットはありません");
        fireEvent.click(screen.getByRole("button", { name: "絞り込みを外す" }));
        expect(names()).toEqual(["鶴ヶ城", "あぶくま洞"]);
        expect(field().value).toBe("");
        expect(document.activeElement).toBe(field());
        // 絞るための通信はしない（行きたい数の控えは、絞らなくても読む）
        expect(fetchMock.mock.calls.map((c) => String(c[0])).filter((u) => !u.includes("spot-wants"))).toEqual([]);
    });

    it("変換中の字では絞らず、確定で絞る", () => {
        view();
        const el = field();
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(el, "つる");
        fireEvent(el, new InputEvent("input", { bubbles: true, isComposing: true }));
        expect(names()).toEqual(["鶴ヶ城", "あぶくま洞"]);
        fireEvent.compositionEnd(el);
        expect(names()).toEqual([]);
        fireEvent.change(field(), { target: { value: "鶴" } });
        expect(names()).toEqual(["鶴ヶ城"]);
    });

    it("読みと英語名でも当たる。漢字の名前で足りる語では読みに行かず、読むのは1回だけ", async () => {
        const fetchMock = vi.fn(async () => ({ ok: true, json: async () => [
            { slug: "c", name: "鶴ヶ城", nameEn: "Tsuruga Castle", reading: "つるがじょう" }, { slug: "a", nameEn: "Abukuma Cave", reading: "あぶくまどう" },
        ] }));
        vi.stubGlobal("fetch", fetchMock);
        render(<LocaleProvider><SpotIndexClient spots={ITEMS} area={{ name: "福島県", nameEn: "Fukushima" }} namesUrl="/app/data/spot-feed/jp-fukushima.json" /></LocaleProvider>);
        fireEvent.change(field(), { target: { value: "鶴" } });
        expect(names()).toEqual(["鶴ヶ城"]);
        expect(fetchMock).not.toHaveBeenCalled();
        fireEvent.change(field(), { target: { value: "つるが" } });
        expect(screen.getByTestId("spots-no-match").textContent).toBe("観光スポットを探しています");
        expect(screen.getByTestId("spots-filter-line").textContent).not.toContain("0か所");
        await waitFor(() => expect(names()).toEqual(["鶴ヶ城"]));
        fireEvent.change(field(), { target: { value: "abukuma" } });
        expect(names()).toEqual(["あぶくま洞"]);
        fireEvent.change(field(), { target: { value: "無い名前" } });
        expect(screen.getByTestId("spots-no-match").textContent).toBe("当てはまる観光スポットはありません");
        expect(fetchMock.mock.calls).toEqual([["/app/data/spot-feed/jp-fukushima.json"]]);
    });

    it("読みを読めなくても、名前だけの絞り込みは続く", async () => {
        vi.stubGlobal("fetch", vi.fn(async () => ({ ok: false, json: async () => null })));
        render(<LocaleProvider><SpotIndexClient spots={ITEMS} area={{ name: "福島県", nameEn: "Fukushima" }} namesUrl="/app/data/spot-feed/none.json" /></LocaleProvider>);
        fireEvent.change(field(), { target: { value: "つるが" } });
        await waitFor(() => expect(screen.getByTestId("spots-no-match").textContent).toBe("当てはまる観光スポットはありません"));
        fireEvent.change(field(), { target: { value: "あぶくま" } });
        expect(names()).toEqual(["あぶくま洞"]);
    });

    it("並べ替えは名前順とおすすめ（渡された順）。「地図で見る」はその県のあたりを開く", () => {
        view();
        const sort = screen.getByRole("combobox", { name: /並び/ });
        fireEvent.change(sort, { target: { value: "name" } });
        expect(names()).toEqual(["あぶくま洞", "鶴ヶ城"]);
        fireEvent.change(sort, { target: { value: "pick" } });
        expect(names()).toEqual(["鶴ヶ城", "あぶくま洞"]);
        expect(screen.getByRole("link", { name: "地図で見る" }).getAttribute("href")).toBe("/map#8/37.40/140.40");
    });

    it("スマホの行は同じ HTML の組み替え: 名前、場所、概要は1回ずつ。種類は2行目の印に", () => {
        view();
        const card = screen.getAllByTestId("spot-card")[0];
        expect(within(card).getAllByText("鶴ヶ城")).toHaveLength(1);
        expect(within(card).getByTestId("spot-card-summary").textContent).toBe("説明。");
        expect(card.querySelector("[data-kind]")!.getAttribute("data-kind")).toBe("城");
        expect(card.closest("[class*='grid-cols-[56px']")).not.toBeNull();
        expect(card.querySelector("img")!.getAttribute("sizes")).toContain("84px");
    });
});

describe("頁の中を跳ぶチップ", () => {
    it("今いる節のチップにだけ aria-current を付ける", () => {
        let fire: (list: Array<{ target: Element; isIntersecting: boolean }>) => void = () => {};
        const seen: Element[] = [];
        vi.stubGlobal("IntersectionObserver", class { constructor(private cb: typeof fire) {}
            // リンクの部品も同じ物を使うので、節を見ている分だけ拾う
            observe(el: Element) { if (el.tagName === "SECTION") { seen.push(el); fire = this.cb; } }
            unobserve() {}
            disconnect() {}
        });
        render(<LocaleProvider>
            <SpotJumpBand items={[{ id: "r1", label: "東北" }, { id: "r2", label: "関東" }]} label="このページ内の移動" />
            <section><h2 id="r1">東北</h2></section><section id="r2">関東</section>
        </LocaleProvider>);
        const now = () => screen.getAllByRole("link").filter((a) => a.hasAttribute("aria-current")).map((a) => a.textContent);
        expect(seen.map((el) => el.tagName)).toEqual(["SECTION", "SECTION"]);
        expect(now()).toEqual([]);
        act(() => fire([{ target: seen[0], isIntersecting: true }, { target: seen[1], isIntersecting: true }]));
        expect(now()).toEqual(["東北"]);
        act(() => fire([{ target: seen[0], isIntersecting: false }]));
        expect(now()).toEqual(["関東"]);
    });
});
