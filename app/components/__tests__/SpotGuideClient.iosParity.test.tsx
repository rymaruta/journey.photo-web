import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { ToastProvider } from "../../../lib/hooks/useToast";
import type { Spot } from "@/lib/data/spots";
import type { Photo } from "@/lib/data/photos";

/**
 * 観光スポットの頁の頭と節の形（2026-12-26 から板 Spot_detail の形。以前は iOS の `OfficialSpotView` に揃えていた）。
 *
 *  - 小見出し（公開は「観光スポット」、下書きは「下書き（未確認）」）
 *  - 主ボタン「行きたい場所に入れる」は全幅で1つ、その下に「地図で見る」「共有する」を2等分
 *  - 写真の数や、人に見せない言葉（作例）を見出しの下に書かない
 *  - 公式サイトは操作の列ではなくアクセスの節
 */
const auth = vi.hoisted(() => ({ isAuthenticated: true, loading: false }));
vi.mock("../../auth/context", () => ({ useAuth: () => auth }));
vi.mock("../../i18n/context", () => ({ useLocale: () => ({ locale: "ja", labels: {} }) }));
const fetchMock = vi.hoisted(() => vi.fn());
vi.mock("../../../lib/utils/api", () => ({ userFetch: fetchMock }));
vi.mock("../GalleryGrid", () => ({ default: () => <div data-testid="grid" /> }));
const share = vi.hoisted(() => ({ shareUrl: vi.fn() }));
vi.mock("@/lib/utils/share", () => share);
// 知らせは `ToastProvider` が描かないので、呼ばれた文で見る
const toast = vi.hoisted(() => ({ showToast: vi.fn() }));
vi.mock("@/lib/hooks/useToast", async (orig) => ({ ...(await orig<object>()), useToast: () => toast }));
vi.mock("../../../lib/hooks/useToast", async (orig) => ({ ...(await orig<object>()), useToast: () => toast }));

import SpotGuideClient from "../SpotGuideClient";

const SPOT: Spot = {
    spotId: "sp_takaya",
    slug: "takaya-jinja",
    name: "高屋神社",
    summary: "あ".repeat(40),
    description: "雲海に浮かぶ鳥居",
    region: { country: "日本", prefecture: "香川県", city: "観音寺市" },
    coords: { lat: 34.1, lng: 133.6 },
    highlights: ["雲海が出る朝がある"],
    officialWebsiteUrl: "https://example.example/",
    status: "published",
    verifiedBy: "運営",
    verifiedAt: "2026-09-23",
    createdAt: "2026-09-23T00:00:00.000Z",
    updatedAt: "2026-09-23T00:00:00.000Z",
};
const COVER = {
    src: "/images/spots/takaya-jinja.jpg", alt: "高屋神社", aspectRatio: 1.5,
    credit: "Someone", license: "cc-by-sa",
    sourceUrl: "https://commons.wikimedia.org/wiki/File:X.jpg",
    licenseLabel: "CC BY-SA 4.0", licenseUrl: "https://creativecommons.org/licenses/by-sa/4.0",
    checkedAt: "2026-09-26", verifiedPlace: true,
};
const PHOTO = { id: "p1", src: "https://cdn/p1.jpg", title: "t" } as Photo;
const PAGE = "https://journey-photo.com/spots/takaya-jinja";

const view = (spot: Spot = SPOT, photos: Photo[] = []) => render(
    <ToastProvider>
        <SpotGuideClient spot={spot} photos={photos} nearby={[]} locationPath={null} pageUrl={PAGE} />
    </ToastProvider>,
);

/** 文書の並びで a が b より前か */
const before = (a: Element, b: Element) => !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);

beforeEach(() => {
    fetchMock.mockReset();
    fetchMock.mockResolvedValue({ ok: true, json: async () => ({ slugs: [] }) });
    share.shareUrl.mockReset();
    toast.showToast.mockReset();
});

/** 小見出し（見出しの上の等幅の1行）。パンくずの「撮影スポット」と取り違えない */
const eyebrow = () => document.querySelector("header p.eyebrow")?.textContent;

describe("観光スポットのページの頭", () => {
    it("小見出しは公開なら「観光スポット」、下書きなら「下書き（未確認）」（下書きを観光スポットと名乗らない）", () => {
        const { unmount } = view();
        expect(eyebrow()).toBe("観光スポット");
        expect(document.querySelector("header p.eyebrow")!.className).toContain("text-accent");
        unmount();
        view({ ...SPOT, status: "review", verifiedBy: undefined, verifiedAt: undefined } as Spot);
        expect(eyebrow()).toBe("下書き（未確認）");
        expect(document.querySelector("header p.eyebrow")!.className).not.toContain("text-accent");
    });

    it("公開の小見出しは読み上げから外し（パンくずと同じ語）、下書きの「下書き（未確認）」は読ませる", () => {
        const { unmount } = view();
        expect(document.querySelector("header p.eyebrow")!.getAttribute("aria-hidden")).toBe("true");
        unmount();
        view({ ...SPOT, status: "review", verifiedBy: undefined, verifiedAt: undefined } as Spot);
        expect(document.querySelector("header p.eyebrow")!.hasAttribute("aria-hidden")).toBe(false);
    });

    // 2026-12-02 判断: 見出しの下は地域と種類だけ（模型どおり）。写真の数は「みんなの写真」、作例の数は上の写真の「1 / 2」が言う
    it("見出しの下は地域と種類だけ（写真や作例の数は出さない・中黒で区切らない）", () => {
        const { unmount } = view();
        expect(screen.getAllByTestId("spot-subtitle-part").map((e) => e.textContent)).toEqual(["香川県 観音寺市"]);
        expect(document.body.textContent, "0枚の写真が出ている").not.toContain("0枚の写真");
        unmount();
        view(SPOT, [PHOTO]);
        expect(screen.getAllByTestId("spot-subtitle-part").map((e) => e.textContent)).toEqual(["香川県 観音寺市"]);
        expect(document.querySelector("header")!.textContent).not.toMatch(/[・·]|枚/);
    });

    it("作例があっても見出しの下に「作例N枚」と書かない（読めない作例も数えていた）", () => {
        const sample = { src: "https://upload.wikimedia.org/a.jpg", width: 1280, height: 853, author: "A", license: "CC BY 4.0", licenseUrl: "https://creativecommons.org/licenses/by/4.0", sourceUrl: "https://commons.wikimedia.org/wiki/File:A.jpg", title: "A" };
        render(
            <ToastProvider>
                <SpotGuideClient spot={SPOT} photos={[]} nearby={[]} locationPath={null} pageUrl={PAGE} samples={[sample, { ...sample, title: "B", sourceUrl: "https://commons.wikimedia.org/wiki/File:B.jpg" }]} />
            </ToastProvider>,
        );
        expect(document.querySelector("header")!.textContent).not.toContain("作例");
        expect(screen.getByTestId("spot-hero-count").textContent).toBe("写真 1 / 2");
    });

    it("主ボタンは全幅で1つ。その下に「経路」「地図で見る」「共有する」の札が3等分。公式サイトはアクセスの節", async () => {
        view();
        const wish = await screen.findByRole("button", { name: "行きたい場所に入れる" });
        const map = screen.getByRole("link", { name: "地図で見る" });
        const shareBtn = screen.getByRole("button", { name: "共有する" });
        expect(wish.style.minHeight).toBe("50px");
        expect(wish.className.split(/\s+/)).toContain("w-full");
        const row = map.parentElement!;
        expect(shareBtn.parentElement).toBe(row);
        expect(row.contains(wish)).toBe(false);
        expect(row.className.split(/\s+/)).toEqual(expect.arrayContaining(["grid", "grid-cols-3"]));
        const route = screen.getByRole("link", { name: "経路を開く（Google マップ）" });
        expect([...row.children]).toEqual([route, map, shareBtn]);
        // 外へ出る札は新しいタブで。どれも高さ 64 以上、印が字の上
        expect(route.getAttribute("target")).toBe("_blank");
        for (const el of [route, map, shareBtn]) expect(el.className.split(/\s+/)).toEqual(expect.arrayContaining(["min-h-[64px]", "flex-col"]));
        expect(wish.textContent).toBe("行きたい");
        // 塗りのボタンはこの頁の頭に1つだけ
        expect(screen.getByTestId("spot-actions").querySelectorAll(".bg-primary, .bg-accent-fill")).toHaveLength(1);
        const site = screen.getByRole("link", { name: "公式サイトを見る" });
        expect(site.closest("section")!.getAttribute("aria-labelledby")).toBe("spot-access");
    });

    it("座標が無い場所は経路の札を出さず、2等分", () => {
        view({ ...SPOT, coords: undefined } as Spot);
        const row = screen.getByTestId("spot-action-tiles");
        expect(row.children).toHaveLength(2);
        expect(row.className.split(/\s+/)).toContain("grid-cols-2");
    });

    it("🔴 主ボタンの色: 写真のある頁は白、写真の無い頁は真鍮", () => {
        const { unmount } = view();
        expect(screen.getByRole("button", { name: "行きたい場所に入れる" }).className).toContain("bg-accent-fill");
        unmount();
        view({ ...SPOT, coverImage: COVER } as Spot);
        expect(screen.getByRole("button", { name: "行きたい場所に入れる" }).className).toContain("bg-primary");
    });

    it("未ログインでも同じ主ボタン（この端末に入れる）", () => {
        auth.isAuthenticated = false;
        try {
            view();
            const wish = screen.getByRole("button", { name: "行きたい場所に入れる" });
            expect(wish).toHaveProperty("disabled", false);
            expect(wish.querySelector("svg")!.getAttribute("data-icon")).toBe("want-flag");
        } finally {
            auth.isAuthenticated = true;
        }
    });

    it("入れたあとも字は「行きたい」のまま、暗い真鍮の地と塗りの旗（白や真鍮の塗りのままだと、まだ押す物に見える）", async () => {
        fetchMock.mockResolvedValue({ ok: true, json: async () => ({ slugs: ["SPOT-takaya-jinja"] }) });
        view();
        const saved = await screen.findByRole("button", { name: "行きたい場所に入っています。押すと外します" });
        expect(saved.textContent).toBe("行きたい");
        expect(saved.className.split(/\s+/)).toEqual(expect.arrayContaining(["bg-accent-soft", "text-accent", "ring-accent/55"]));
        expect(saved.querySelector("svg")!.getAttribute("data-icon")).toBe("want-flag-filled");
        expect(saved.className).not.toMatch(/bg-(primary|accent-fill)/);
        expect(saved.style.minHeight).toBe("50px");
        // ハートは使わない（写真の「いいね」と紛れる）
        expect(document.querySelector("[data-testid='spot-actions'] svg path[d^='M21 8.25']")).toBeNull();
    });

    it("読み込みに失敗した断りは主ボタンの場所に出し、もう一度読み込める。地図と共有は残る", async () => {
        fetchMock.mockResolvedValue({ ok: false, status: 500, json: async () => ({}) });
        view();
        const alert = await screen.findByRole("alert");
        expect(screen.getByTestId("spot-actions").contains(alert)).toBe(true);
        expect(before(alert, screen.getByRole("link", { name: "地図で見る" }))).toBe(true);
        const calls = fetchMock.mock.calls.length;
        fetchMock.mockResolvedValue({ ok: true, json: async () => ({ slugs: [] }) });
        fireEvent.click(screen.getByRole("button", { name: /もう一度読み込む/ }));
        expect(await screen.findByRole("button", { name: "行きたい場所に入れる" })).toBeTruthy();
        expect(fetchMock.mock.calls.length).toBeGreaterThan(calls);
    });

    it("読み込み中も字は「行きたい場所に入れる」のまま（押せない・aria-busy）", () => {
        fetchMock.mockReturnValue(new Promise(() => {}));
        view();
        const wish = screen.getByRole("button", { name: "行きたい場所に入れる" });
        expect(wish).toHaveProperty("disabled", true);
        expect(wish.getAttribute("aria-busy")).toBe("true");
    });

    it("「共有する」はこのページの URL を配り、コピーに落ちたら知らせる", async () => {
        share.shareUrl.mockResolvedValue("copied");
        view();
        fireEvent.click(screen.getByRole("button", { name: "共有する" }));
        await waitFor(() => expect(share.shareUrl).toHaveBeenCalledWith(PAGE, "高屋神社", "香川県 観音寺市", "spot"));
        await waitFor(() => expect(toast.showToast).toHaveBeenCalledWith("リンクをクリップボードにコピーしました", "success"));
    });

    it("共有に失敗したら知らせる・閉じただけなら何も出さない", async () => {
        share.shareUrl.mockResolvedValueOnce("failed");
        view();
        fireEvent.click(screen.getByRole("button", { name: "共有する" }));
        await waitFor(() => expect(toast.showToast).toHaveBeenCalledWith("共有できませんでした", "error"));
        toast.showToast.mockReset();
        share.shareUrl.mockResolvedValueOnce("cancelled");
        fireEvent.click(screen.getByRole("button", { name: "共有する" }));
        await waitFor(() => expect(share.shareUrl).toHaveBeenCalledTimes(2));
        await new Promise((r) => setTimeout(r, 0));
        expect(toast.showToast).not.toHaveBeenCalled();
    });

    it("地域も種類も無ければ副題の行ごと出さない", () => {
        view({ ...SPOT, region: undefined, category: undefined } as Spot, [PHOTO]);
        expect(screen.queryAllByTestId("spot-subtitle-part")).toHaveLength(0);
        expect(document.querySelector("header h1")!.parentElement!.querySelector("p.flex")).toBeNull();
    });

    it("写真があれば「みんなの写真」に数を添える", () => {
        view(SPOT, [PHOTO]);
        expect(screen.getByTestId("spot-photos-count").textContent).toBe("1枚");
        expect(screen.getByRole("heading", { name: /^みんなの写真/ })).toBeTruthy();
    });

    it("写真が0枚の場所は「まだ写真がありません」と「最初の1枚を投稿する」（数字の0は出さない）", () => {
        view();
        const invite = screen.getByTestId("spot-photos-invite");
        expect(invite.textContent).toContain("まだ写真がありません");
        expect(invite.textContent).toContain("あなたの1枚が、この観光スポットの最初の写真になります");
        expect(invite.className).toContain("border-dashed");
        expect(screen.getAllByRole("link", { name: "最初の1枚を投稿する" })).toHaveLength(1);
        expect(screen.queryByTestId("spot-photos-count")).toBeNull();
        expect(document.body.textContent).not.toMatch(/まだ投稿されていません|写真（0）|0枚/);
    });

    it("出典は写真の箱の外（下）に出し、写真の上には何も重ねない", () => {
        view({ ...SPOT, coverImage: COVER } as Spot);
        const box = screen.getByTestId("spot-hero-box");
        const img = screen.getByRole("img", { name: "高屋神社" });
        expect(box.contains(img)).toBe(true);
        const credit = screen.getByRole("link", { name: "Wikimedia Commons" }).closest("p")!;
        expect(box.contains(credit), "出典が写真に重なっている").toBe(false);
        expect(before(box, credit)).toBe(true);
        // 写真の1枚の箱の中は写真だけ（幕の書き方は `bg-gradient-*` も `bg-linear-*` もあるので、クラスでなく中身で見る）。
        // 1枚だけなので数の札も前後のボタンも無い
        expect(Array.from(img.parentElement!.children).map((c) => c.tagName), "写真の上に何か重なっている").toEqual(["IMG"]);
        expect(screen.queryByTestId("spot-hero-count")).toBeNull();
    });

    it("ほかのスポットの行は線で区切り、写真の升・名前・距離・矢印（距離は iOS と同じ刻み）", () => {
        render(
            <ToastProvider>
                <SpotGuideClient spot={SPOT} photos={[]} nearby={[]} locationPath={null} pageUrl={PAGE}
                    area={{ slug: "kagawa", name: "香川県", nameEn: "Kagawa" }}
                    sameArea={{ label: "香川県", spots: [
                        { slug: "a", name: "父母ヶ浜", region: "香川県 三豊市", km: 12.4 },
                        { slug: "b", name: "銭形砂絵", region: "香川県 観音寺市", km: 0.4 },
                        { slug: "c", name: "座標なし", region: "香川県" },
                    ] }} />
            </ToastProvider>,
        );
        const list = screen.getByRole("heading", { name: "香川県の観光スポット" }).closest("section")!.querySelector("ul")!;
        expect(list.tagName).toBe("UL");
        expect(list.className.split(/\s+/)).toEqual(expect.arrayContaining(["border-t", "border-line"]));
        const rows = Array.from(list.querySelectorAll("a"));
        expect(rows.map((a) => a.getAttribute("href"))).toEqual(["/spots/a", "/spots/b", "/spots/c"]);
        expect(rows[0].textContent).toContain("約12km");
        expect(rows[1].textContent).toContain("1km以内");
        // 座標が無い行は距離を出さない（`NaNkm` を出さない）
        expect(rows[2].textContent).not.toMatch(/km/);
        for (const a of rows) {
            expect(a.className.split(/\s+/)).toContain("min-h-[72px]");
            expect(a.querySelectorAll("svg")).toHaveLength(2);   // 印と矢印
        }
    });
});

describe("切れ目の無い長い名前（世界一長い地名など）", () => {
    it("英語の名前と出典のリンクは途中でも折り返す（スマホで頁が横に広がらない）", () => {
        const long = "Taumatawhakatangihangakoauauotamateaturipukakapikimaungahoronukupokaiwhenuakitanatahu";
        view({
            ...SPOT, nameEn: long, verifiedBy: undefined, verifiedAt: undefined,
            aiCheck: { checkedAt: "2026-12-22", delegatedBy: "運営の人", imageChecked: false,
                sources: [{ url: "https://en.wikipedia.org/wiki/Taumata", title: `Wikipedia「${long}」` }] },
        });
        expect(screen.getByText(long).closest("p")!.className).toContain("wrap-anywhere");
        expect(screen.getByText(`Wikipedia「${long}」`).closest("p")!.className).toContain("wrap-anywhere");
    });
});

describe("観光スポットの頁の字と節", () => {
    it("🔴 名前は句の切れ目で折る（「（天空／の鳥居）」と割れない）。読み上げと検索の文は変わらない", () => {
        const name = "高屋神社 本宮（天空の鳥居）";
        view({ ...SPOT, name } as Spot);
        const h1 = screen.getByRole("heading", { level: 1 });
        expect(h1.textContent).toBe(name);
        expect([...h1.children].map((c) => c.textContent)).toEqual(["高屋神社 ", "本宮", "（天空の鳥居）"]);
    });

    it("節の見出しは眉＋明朝。眉は飾りなので読み上げない", () => {
        view();
        for (const [id, eye] of [["spot-charm", "見どころ"], ["spot-access", "行く前に"], ["spot-map", "位置"]]) {
            const head = screen.getByTestId(`head-${id}`);
            expect(head.querySelector("p.eyebrow")!.textContent).toBe(eye);
            expect(head.querySelector("p.eyebrow")!.getAttribute("aria-hidden")).toBe("true");
            expect(head.querySelector("h2")!.className).toContain("font-serif");
        }
    });

    it("🔴 出典の Wikidata の番号（Q…）は出さない。リンク先は同じ", () => {
        view({
            ...SPOT, verifiedBy: undefined, verifiedAt: undefined,
            aiCheck: { checkedAt: "2026-12-22", delegatedBy: "運営の人", imageChecked: false, sources: [
                { url: "https://ja.wikipedia.org/wiki/A", title: "Wikipedia「高屋神社」" },
                { url: "https://www.wikidata.org/wiki/Q11622548", title: "Wikidata「Q11622548」（座標・所在地）" }] },
        });
        const box = screen.getByTestId("spot-ai-sources");
        expect(box.textContent).not.toMatch(/Q\d+|・/);
        expect(screen.getByRole("link", { name: "Wikidata（座標と所在地）" }).getAttribute("href")).toBe("https://www.wikidata.org/wiki/Q11622548");
        expect(screen.getByRole("link", { name: "Wikipedia「高屋神社」" })).toBeTruthy();
    });

    it("地図の行は高さ 64 で、位置がおおよそだと書く", () => {
        view();
        const row = screen.getByTestId("spot-map-row");
        expect(row.className).toContain("min-h-[64px]");
        expect(row.textContent).toContain("位置はおおよそです（約1km）");
    });

    it("「すべて見る ›」は共通の当たり 44（`MoreLink`）", () => {
        render(
            <ToastProvider>
                <SpotGuideClient spot={SPOT} photos={[]} nearby={[]} locationPath={null} pageUrl={PAGE}
                    area={{ slug: "kagawa", name: "香川県", nameEn: "Kagawa" }}
                    sameArea={{ label: "香川県", spots: [{ slug: "a", name: "父母ヶ浜" }] }} />
            </ToastProvider>,
        );
        const more = screen.getByRole("link", { name: "香川県の観光スポットをすべて見る" });
        expect(more.className).toContain("min-h-[44px]");
        expect(more.getAttribute("href")).toBe("/spots/area/kagawa");
    });
});
