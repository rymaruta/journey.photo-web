import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { ToastProvider } from "../../../lib/hooks/useToast";
import type { Spot } from "@/lib/data/spots";
import type { Photo } from "@/lib/data/photos";

/**
 * 撮影スポットのページを iOS の `OfficialSpotView`（板 13）に揃えたところ（2026-09-29）。
 *
 *  - 小見出し（公開は「撮影スポット」・下書きは「下書き（未確認）」）
 *  - 「[地域] · N枚の写真」（0枚のときは枚数を出さない・2026-11-09）
 *  - 行動3つ（行きたい・地図で見る・シェア）が横に等分
 *  - 写真の節（0枚の場所は「最初の1枚」の誘い）が本文より先（2026-11-09 から 0枚も前）
 *  - 公式サイトは行動の列ではなく本文の後ろ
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

describe("観光スポットのページ（iOS の板 13 に揃えた形）", () => {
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

    // **格子で3等分**（`flex-1` だと外箱で包んだ「行きたい」だけ 14px 狭くなった・実測 82/96/96）
    it("行動は3つ（行きたい・地図で見る・シェア）が格子の3等分に直接並ぶ。公式サイトはその列に入れない", async () => {
        view();
        const wish = await screen.findByRole("button", { name: "行きたい" });
        const map = screen.getByRole("link", { name: "地図で見る" });
        const shareBtn = screen.getByRole("button", { name: "シェア" });
        const row = map.parentElement!;
        expect(row.className.split(/\s+/)).toEqual(expect.arrayContaining(["grid", "grid-cols-3"]));
        // 3つとも格子の直接の子（外箱で包まない）・高さ 44・印は字の左（2026-12-02 判断・案の模型）
        for (const el of [wish, map, shareBtn]) {
            expect(el.parentElement, el.textContent!).toBe(row);
            expect(el.style.minHeight, el.textContent!).toBe("44px");
            expect(el.className.split(/\s+/), el.textContent!).not.toContain("flex-col");
            expect(el.firstElementChild!.tagName.toLowerCase(), el.textContent!).toBe("svg");
            // 印は縮ませない（狭い列で幅0まで潰れた）
            expect(el.querySelector("svg")!.getAttribute("class"), el.textContent!).toContain("flex-shrink-0");
        }
        // PC は本文の列の幅で止める（スマホの形を横に引き伸ばさない）
        expect(row.className).toContain("max-w-xl");
        const site = screen.getByRole("link", { name: /公式サイト/ });
        expect(row.contains(site), "公式サイトが行動の列に入っている").toBe(false);
        // 本文（この場所の魅力）の後ろ
        expect(before(screen.getByRole("heading", { name: "この観光スポットの魅力" }), site)).toBe(true);
    });

    it("未ログインの「行きたい」も格子の直接の子（この端末に入れるボタン）", () => {
        auth.isAuthenticated = false;
        try {
            view();
            const wish = screen.getByRole("button", { name: "行きたい" });
            expect(wish.parentElement).toBe(screen.getByRole("link", { name: "地図で見る" }).parentElement);
            expect(wish.style.minHeight).toBe("44px");
            // 未ログインでも印は旗（真鍮）
            expect(wish.querySelector("svg")!.getAttribute("data-icon")).toBe("want-flag");
        } finally {
            auth.isAuthenticated = true;
        }
    });

    it("「行きたい」の印は真鍮の旗。地は入れる前が白 8%、入れたあとが真鍮 16%（塗った旗）", async () => {
        fetchMock.mockResolvedValue({ ok: true, json: async () => ({ slugs: [] }) });
        const { unmount } = view();
        const off = await screen.findByRole("button", { name: "行きたい" });
        await waitFor(() => expect(off).toHaveProperty("disabled", false));
        expect(off.className.split(/\s+/)).toEqual(expect.arrayContaining(["bg-white/8", "text-white"]));
        const flag = off.querySelector("svg")!;
        expect(flag.getAttribute("data-icon")).toBe("want-flag");
        expect(flag.getAttribute("class")).toContain("text-accent");
        unmount();
        fetchMock.mockResolvedValue({ ok: true, json: async () => ({ slugs: ["SPOT-takaya-jinja"] }) });
        view();
        const saved = await screen.findByRole("button", { name: "保存済み" });
        expect(saved.className.split(/\s+/)).toEqual(expect.arrayContaining(["bg-accent/16", "text-white"]));
        expect(saved.className).not.toMatch(/(^|\s)bg-primary(\s|$)/);
        expect(saved.querySelector("svg")!.getAttribute("data-icon")).toBe("want-flag-filled");
        // ハートは使わない（写真の「いいね」と紛れる）
        expect(document.querySelector("[data-testid='spot-actions'] svg path[d^='M21 8.25']")).toBeNull();
    });

    it("読み込みに失敗した断りは細い列ではなく行の下に1段で出す・再試行は押せる大きさ", async () => {
        fetchMock.mockResolvedValue({ ok: false, status: 500, json: async () => ({}) });
        view();
        const alert = await screen.findByRole("alert");
        // 格子は前の空きへ戻らない。後ろへ回さないと地図とシェアが3段目へ落ちる（Chromium 実測）。
        // **語で完全一致を見る**（部分一致だと `sm:order-last` や綴り違いを通す）
        expect(alert.className.split(/\s+/)).toEqual(expect.arrayContaining(["col-span-full", "order-last"]));
        expect(alert.parentElement).toBe(screen.getByRole("link", { name: "地図で見る" }).parentElement);
        expect(screen.getByRole("button", { name: "もう一度" }).className).toContain("min-h-[44px]");
    });

    it("読み込み中も字は「行きたい」のまま（押せない・aria-busy）", () => {
        fetchMock.mockReturnValue(new Promise(() => {}));
        view();
        const wish = screen.getByRole("button", { name: "行きたい" });
        expect(wish).toHaveProperty("disabled", true);
        expect(wish.getAttribute("aria-busy")).toBe("true");
    });

    it("シェアはこのページの URL を配り、コピーに落ちたら知らせる", async () => {
        share.shareUrl.mockResolvedValue("copied");
        view();
        fireEvent.click(screen.getByRole("button", { name: "シェア" }));
        await waitFor(() => expect(share.shareUrl).toHaveBeenCalledWith(PAGE, "高屋神社", "香川県 観音寺市", "spot"));
        await waitFor(() => expect(toast.showToast).toHaveBeenCalledWith("リンクをクリップボードにコピーしました", "success"));
    });

    it("シェアに失敗したら知らせる・閉じただけなら何も出さない", async () => {
        share.shareUrl.mockResolvedValueOnce("failed");
        view();
        fireEvent.click(screen.getByRole("button", { name: "シェア" }));
        await waitFor(() => expect(toast.showToast).toHaveBeenCalledWith("共有できませんでした", "error"));
        toast.showToast.mockReset();
        share.shareUrl.mockResolvedValueOnce("cancelled");
        fireEvent.click(screen.getByRole("button", { name: "シェア" }));
        await waitFor(() => expect(share.shareUrl).toHaveBeenCalledTimes(2));
        await new Promise((r) => setTimeout(r, 0));
        expect(toast.showToast).not.toHaveBeenCalled();
    });

    it("地域も種類も無ければ副題の行ごと出さない", () => {
        view({ ...SPOT, region: undefined, category: undefined } as Spot, [PHOTO]);
        expect(screen.queryAllByTestId("spot-subtitle-part")).toHaveLength(0);
        expect(document.querySelector("header h1")!.parentElement!.querySelector("p.flex")).toBeNull();
    });

    // 2026-12-02 判断: 「みんなの写真」は説明（summary）のすぐ下。写真の数によらず同じ場所
    it("「みんなの写真」は説明のすぐ下・本文（魅力）より先。写真があれば数を添える", () => {
        view(SPOT, [PHOTO]);
        const photos = screen.getByRole("heading", { name: /^みんなの写真\s*1枚$/ });
        const summary = screen.getByTestId("spot-summary");
        expect(before(summary, photos)).toBe(true);
        expect(before(photos, screen.getByRole("heading", { name: "この観光スポットの魅力" }))).toBe(true);
        expect(summary.nextElementSibling!.contains(photos)).toBe(true);
    });

    // 2026-12-02 判断（案の模型）: 0枚の場所も同じ場所に「まだ写真がありません」と「最初の1枚を載せる」の1行
    it("写真が0枚の場所は、説明のすぐ下に「まだ写真がありません」と「最初の1枚を載せる」（数字の0は出さない）", () => {
        view();
        const head = screen.getByRole("heading", { name: "みんなの写真" });
        expect(before(screen.getByTestId("spot-summary"), head)).toBe(true);
        expect(before(head, screen.getByRole("heading", { name: "この観光スポットの魅力" }))).toBe(true);
        const invite = screen.getByTestId("spot-photos-invite");
        expect(invite.textContent).toContain("まだ写真がありません");
        expect(screen.getAllByRole("link", { name: "最初の1枚を載せる" })).toHaveLength(1);
        expect(screen.queryByTestId("spot-photos-count")).toBeNull();
        expect(document.body.textContent).not.toMatch(/まだ投稿されていません|写真（0）|0枚/);
    });

    // iOS の `heroPhoto`: スマホは 4:3、出典は写真の下（写真に重ねて暗くしない）
    it("代表写真はスマホで 4:3、出典は写真の箱の外（下）に出し、写真を暗くする幕を掛けない", () => {
        view({
            ...SPOT,
            coverImage: {
                src: "/images/spots/takaya-jinja.jpg", alt: "高屋神社", aspectRatio: 1.5,
                credit: "Someone", license: "cc-by-sa",
                sourceUrl: "https://commons.wikimedia.org/wiki/File:X.jpg",
                licenseLabel: "CC BY-SA 4.0", licenseUrl: "https://creativecommons.org/licenses/by-sa/4.0",
                checkedAt: "2026-09-26", verifiedPlace: true,
            },
        } as Spot);
        const box = screen.getByTestId("spot-hero-box");
        expect(box.className.split(/\s+/)).toEqual(expect.arrayContaining(["aspect-[4/3]", "sm:aspect-[12/5]"]));
        const img = screen.getByRole("img", { name: "高屋神社" });
        expect(box.contains(img)).toBe(true);
        const credit = screen.getByRole("link", { name: "Wikimedia Commons" }).closest("p")!;
        expect(box.contains(credit), "出典が写真に重なっている").toBe(false);
        expect(before(box, credit)).toBe(true);
        // 写真の1枚の箱の中は写真だけ（幕の書き方は `bg-gradient-*` も `bg-linear-*` もあるので、クラスでなく中身で見る）。
        // 1枚だけなので数の札も前後のボタンも無い
        expect(Array.from(img.parentElement!.children).map((c) => c.tagName), "写真の上に何か重なっている").toEqual(["IMG"]);
        expect(screen.queryByTestId("spot-hero-count")).toBeNull();
        // 出典の行は本文の列と同じ箱（最大幅まで・1152px を超えると外れた）
        expect(credit.parentElement!.className.split(/\s+/)).toEqual(expect.arrayContaining(["mx-auto", "max-w-5xl", "lg:max-w-6xl"]));
    });

    it("ほかのスポットの行は面の箱に、名前・距離・矢印（距離は iOS と同じ刻み）", () => {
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
        // 見出しは節の見出しの部品（`SectionHead`・2026-10-31 束 2）の中なので、節から引く
        const list = screen.getByRole("heading", { name: "香川県の観光スポット" }).closest("section")!.querySelector("ul")!;
        expect(list.tagName).toBe("UL");
        expect(list.className.split(/\s+/)).toEqual(expect.arrayContaining(["bg-surface", "rounded-2xl", "ring-line"]));
        const rows = Array.from(list.querySelectorAll("a"));
        expect(rows.map((a) => a.getAttribute("href"))).toEqual(["/spots/a", "/spots/b", "/spots/c"]);
        expect(rows[0].textContent).toContain("約12km");
        expect(rows[1].textContent).toContain("1km以内");
        // 座標が無い行は距離を出さない（`NaNkm` を出さない）
        expect(rows[2].textContent).not.toMatch(/km/);
        for (const a of rows) {
            // 名前と地域の二行の行 64（iOS `JPHeight.tallRow`・2026-10-30 束 0b C11）
            expect(a.className.split(/\s+/)).toContain("min-h-[64px]");
            expect(a.querySelectorAll("svg")).toHaveLength(2);   // 印と矢印
        }
    });
});

/**
 * **束 2（2026-10-31）で iOS の `OfficialSpotView` にそろえた所。** どれも直しを戻すと落ちる
 */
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

describe("観光スポットの頁の字と節（束 2）", () => {
    it("題は明朝 36（どの幅でも同じ・2026-12-02 判断: 案の模型の寸法）。読みと地域は 14", () => {
        view({ ...SPOT, reading: "たかやじんじゃ" } as Spot);
        const h1 = screen.getByRole("heading", { level: 1, name: "高屋神社" });
        expect(h1.style.fontSize).toBe("36px");
        expect(screen.getByText("たかやじんじゃ").parentElement!.style.fontSize).toBe("14px");
        expect(screen.getAllByTestId("spot-subtitle-part")[0].parentElement!.style.fontSize).toBe("14px");
    });

    it("節の見出しは眉＋明朝 22（iOS の `sectionHeader`）。眉は iOS と同じ節だけ", () => {
        view();
        const about = screen.getByRole("heading", { level: 2, name: "この観光スポットの魅力" });
        expect(about.style.fontSize).toBe("22px");
        const head = screen.getByTestId("head-spot-charm");
        expect(head.querySelector("p.eyebrow")!.textContent).toBe("概要");
        // 地図の節は眉なし
        expect(screen.getByTestId("head-spot-map").querySelector("p.eyebrow")).toBeNull();
    });

    it("撮影ガイドの文も本文 15（iOS の `JPFont.body`。以前は 14）", () => {
        view({ ...SPOT, timeOfDayGuide: [{ time: "night", text: "ガス灯の夜景" }] } as Spot);
        expect(screen.getByText("ガス灯の夜景").style.fontSize).toBe("15px");
    });

    it("地図の札は行の形（二行の行 64・印 → 題 → 副 → ›）", () => {
        view();
        const row = screen.getByTestId("spot-map-row");
        expect(row.className.split(/\s+/)).toEqual(expect.arrayContaining(["min-h-[64px]", "rounded-2xl", "ring-line"]));
        expect(row.querySelectorAll("svg")).toHaveLength(2);
        expect(row.textContent).toContain("位置はおおよそです");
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
