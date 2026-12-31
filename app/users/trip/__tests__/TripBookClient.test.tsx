import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, within, fireEvent, waitFor } from "@testing-library/react";

/**
 * **旅の一冊のページ**（`/users/trip?id=<userId>&p=<写真の id>`・iOS の `TripBookView`）。
 *
 * 表紙（写真が全面・白の眉ラベル「旅の一冊」・明朝の題・期間）→ 数（枚・撮影地・km）→
 * たどった場所 → 日ごとのページ。その人の**公開写真だけ**から、棚と同じ規則でまとめる。
 * 「この一冊を送る」は共有の口（`shareUrl`）・**本人の一冊だけ**。ブロックの関係なら出さない。
 */
const mockPublicFetch = vi.hoisted(() => vi.fn());
const mockUserFetch = vi.hoisted(() => vi.fn());
const mockShare = vi.hoisted(() => vi.fn());
const auth = vi.hoisted(() => ({ value: { isAuthenticated: false, userId: null as string | null, loading: false } }));

vi.mock("../../../i18n/context", () => ({ useLocale: () => ({ locale: "ja" }) }));
vi.mock("../../../auth/context", () => ({ useAuth: () => auth.value }));
vi.mock("../../../../lib/hooks/useToast", () => ({ useToast: () => ({ showToast: vi.fn() }) }));
vi.mock("../../../../lib/utils/api", async (importActual) => {
    const actual = await importActual<typeof import("../../../../lib/utils/api")>();
    return { ...actual, publicFetch: (...a: unknown[]) => mockPublicFetch(...a), userFetch: (...a: unknown[]) => mockUserFetch(...a) };
});
vi.mock("../../../../lib/utils/share", async (importActual) => {
    const actual = await importActual<typeof import("../../../../lib/utils/share")>();
    return { ...actual, shareUrl: (...a: unknown[]) => mockShare(...a) };
});
vi.mock("../../../data/photos.json", () => ({ default: [] }));

import TripBookClient from "../TripBookClient";

const OWNER = "owner-1";
const base = { userId: OWNER, category: "travel", tags: [], published: true, displayName: "旅人" };
const PHOTOS = [
    { ...base, id: "kz1", src: "https://cdn/1.jpg", date: "2026-09-12", location: "金沢", coords: { lat: 36.56, lng: 136.65 }, title: "ひがし茶屋街", likes: 2 },
    { ...base, id: "kz2", src: "https://cdn/2.jpg", date: "2026-09-12", location: "金沢", title: "兼六園", likes: 9 },
    { ...base, id: "fk", src: "https://cdn/3.jpg", date: "2026-09-14", location: "福井", coords: { lat: 36.06, lng: 136.22 }, description: "帰りに寄った。" },
    // 下書き・フォロワー限定は入れない
    { ...base, id: "draft", src: "https://cdn/4.jpg", date: "2026-09-13", location: "富山", published: false },
    { ...base, id: "fol", src: "https://cdn/5.jpg", date: "2026-09-13", location: "富山", audience: "followers" },
];

beforeEach(() => {
    mockPublicFetch.mockReset().mockResolvedValue({ ok: true, json: async () => PHOTOS });
    mockUserFetch.mockReset().mockResolvedValue({ ok: true, json: async () => ({ blockedIds: [] }) });
    mockShare.mockReset().mockResolvedValue("shared");
    auth.value = { isAuthenticated: false, userId: null, loading: false };
});

describe("旅の一冊", () => {
    it("表紙・数・たどった場所・日ごとのページ", async () => {
        render(<TripBookClient userId={OWNER} photoId="fk" />);
        const book = await screen.findByTestId("trip-book");
        // 題は明朝の h1（いちばん多い撮影地）。眉ラベルは黒地の上なので真鍮
        const h1 = within(book).getByRole("heading", { level: 1 });
        expect(h1.textContent).toBe("金沢の旅");
        expect(h1.className).toContain("font-serif");
        const eyebrow = screen.getByTestId("trip-book-eyebrow");
        expect(eyebrow.querySelector(".sr-only")!.textContent).toBe("旅の一冊");
        expect(eyebrow.textContent).not.toContain("自動");
        expect(eyebrow.textContent).not.toContain("TRIP BOOK");
        expect(eyebrow.className).toContain("text-accent");
        expect(book.textContent).toContain("2026.09.12〜09.143日間");
        // 表紙はいいねがいちばん多い1枚
        expect(screen.getByTestId("trip-book-cover").querySelector("img")?.getAttribute("src")).toContain("2.jpg");
        // 数: 3枚・2撮影地・約 67km（下書き・限定は入らない）
        const stats = screen.getByTestId("trip-book-stats");
        // dl は札（dt）が先・数（dd）が後（見た目は逆順に描く）
        expect(stats.textContent).toMatch(/^枚3撮影地2移動（直線）6\dkm$/);
        expect(stats.querySelectorAll(".tabular-nums").length).toBeGreaterThanOrEqual(3);
        // たどった場所: 金沢 → 福井（読み上げは「1日目 金沢、3日目 福井」）
        const route = screen.getByTestId("trip-book-route");
        expect(within(route).getByRole("img").getAttribute("aria-label")).toBe("1日目 金沢、3日目 福井");
        // 日ごとの段: 1日目（2枚）と3日目（1枚）。撮っていない日は段を作らない
        const days = screen.getAllByTestId("trip-book-day");
        expect(days.map((d) => d.querySelectorAll("article").length)).toEqual([2, 1]);
        expect(days[1].textContent).toContain("3日目09.14");
        expect(days[1].textContent).toContain("帰りに寄った。");
        // 写真は写真のページへ
        expect(within(days[0]).getAllByRole("link")[0].getAttribute("href")).toContain("kz1");
    });

    it("「この一冊を送る」は共有の口に、題と期間と撮った人を渡す（本人の一冊）", async () => {
        auth.value = { isAuthenticated: true, userId: OWNER, loading: false };
        render(<TripBookClient userId={OWNER} photoId="kz1" />);
        fireEvent.click(await screen.findByTestId("trip-book-share"));
        await waitFor(() => expect(mockShare).toHaveBeenCalledTimes(1));
        const [url, title, text] = mockShare.mock.calls[0] as string[];
        expect(url).toBe(window.location.href);
        expect(title).toBe("金沢の旅");
        expect(text).toBe("金沢の旅\n2026.09.12〜09.14、3日間、3枚\n撮影: 旅人");
    });

    it("人の一冊・ログインしていない人には「この一冊を送る」を出さない（2026-10-21 判断: iOS にそろえる）", async () => {
        for (const value of [
            { isAuthenticated: false, userId: null, loading: false },
            { isAuthenticated: true, userId: "viewer", loading: false },
            // ログインを確かめている間も出さない（本人と分かってから）
            { isAuthenticated: false, userId: null, loading: true },
        ]) {
            auth.value = value;
            const { unmount } = render(<TripBookClient userId={OWNER} photoId="kz1" />);
            await screen.findByTestId("trip-book");
            await waitFor(() => expect(screen.getAllByTestId("trip-book-day").length).toBeGreaterThan(0));
            expect(screen.queryByTestId("trip-book-share"), JSON.stringify(value)).toBeNull();
            unmount();
        }
    });

    it("「この一冊を送る」の帯は、再生バーが出ている間そのぶん上がる（--mini-player-h）", async () => {
        auth.value = { isAuthenticated: true, userId: OWNER, loading: false };
        render(<TripBookClient userId={OWNER} photoId="kz1" />);
        const bar = await screen.findByTestId("trip-book-share-bar");
        expect(bar.className).toContain("sticky");
        expect(bar.style.bottom).toContain("--bottom-bar-h");
        expect(bar.style.bottom).toContain("--mini-player-h");
    });

    it("たどった場所は1枚の図（role=img は並びの ol ではなく div に付ける）", async () => {
        render(<TripBookClient userId={OWNER} photoId="kz1" />);
        const route = await screen.findByTestId("trip-book-route");
        const img = within(route).getByRole("img");
        expect(img.tagName).toBe("DIV");
        expect(route.querySelector("ol, li")).toBeNull();
        expect(route.textContent).toMatch(/^移動（直線）6\d km12$/);
        // 名前は図の下に1か所1行。押すとその日の段へ
        const links = within(screen.getByTestId("trip-book-stops")).getAllByRole("link");
        expect(links.map((a) => a.textContent)).toEqual(["11日目金沢", "23日目福井"]);
        for (const a of links) expect(document.getElementById(a.getAttribute("href")!.slice(1))?.dataset.testid).toBe("trip-book-day");
        expect(screen.getAllByTestId("trip-book-day").map((d) => d.textContent!.match(/\d+枚/)?.[0])).toEqual(["2枚", "1枚"]);
    });

    it("距離が数えられなければ、代わりに日数（「—」を見せない）", async () => {
        const draw = async (rows: unknown[]) => {
            mockPublicFetch.mockResolvedValue({ ok: true, json: async () => rows });
            const { unmount } = render(<TripBookClient userId={OWNER} photoId="kz1" />);
            const t = (await screen.findByTestId("trip-book-stats")).textContent;
            unmount();
            return t;
        };
        const bare = PHOTOS.map((p) => ({ ...p, coords: undefined }));
        expect(await draw(bare)).toBe("枚3撮影地2日数3日間");
        expect(await draw(bare.slice(0, 2))).toBe("枚2撮影地1日帰り1日");
    });

    it("旅の写真から上げた一冊で、説明が1枚だけなら、表紙の下のひとことに1回だけ出す", async () => {
        const group = [
            { ...base, id: "g1", src: "https://cdn/g1.jpg", date: "2026-05-01", location: "金沢", groupId: "trip-1", description: { ja: ["雨の金沢。", "傘を借りた。"] } },
            { ...base, id: "g2", src: "https://cdn/g2.jpg", date: "2026-05-01", location: "金沢", groupId: "trip-1" },
        ];
        mockPublicFetch.mockResolvedValue({ ok: true, json: async () => group });
        const { unmount } = render(<TripBookClient userId={OWNER} photoId="g1" />);
        expect((await screen.findByTestId("trip-book-word")).textContent).toBe("雨の金沢。\n傘を借りた。");
        expect(screen.getByTestId("trip-book-day").textContent).not.toContain("雨の金沢");
        unmount();
        // 日付でまとまった一冊は、今までどおり写真の下
        mockPublicFetch.mockResolvedValue({ ok: true, json: async () => group.map((p) => ({ ...p, groupId: undefined })) });
        render(<TripBookClient userId={OWNER} photoId="g1" />);
        expect((await screen.findByTestId("trip-book-day")).textContent).toContain("雨の金沢");
        expect(screen.queryByTestId("trip-book-word")).toBeNull();
    });

    it("写真の下に撮影時刻と設定。題も文も無い縦長は2枚並び、続けて1段まで", async () => {
        const tall = (id: string) => ({ ...base, id, src: `https://cdn/${id}.jpg`, date: "2026-05-01", location: "金沢", width: 600, height: 900 });
        mockPublicFetch.mockResolvedValue({ ok: true, json: async () => [
            { ...tall("t1"), title: "朝の橋", exif: { dateTimeOriginal: "2026-05-01T07:12:09", focalLength: "24mm", aperture: "8" } },
            // EXIF の日が撮影日と違えば、時刻は出さない
            { ...tall("t2"), title: "昼の橋", exif: { dateTimeOriginal: "2026-04-30T12:00:00", aperture: "f/2" } },
            tall("t3"), tall("t4"), tall("t5"), tall("t6"),
        ] });
        render(<TripBookClient userId={OWNER} photoId="t1" />);
        const pages = (await screen.findByTestId("trip-book-day")).querySelectorAll("article");
        expect(pages).toHaveLength(6);
        expect(pages[0].querySelector("p")!.textContent).toBe("07:1224mmf/8");
        expect(pages[1].querySelector("p")!.textContent).toBe("f/2");
        const pairs = screen.getAllByTestId("trip-book-pair");
        expect(pairs.map((p) => within(p).getAllByRole("link").map((a) => a.getAttribute("href")!.includes("t3") || a.getAttribute("href")!.includes("t4")))).toEqual([[true, true]]);
    });

    it("終わりに、前と次の一冊（撮った順）と棚への道。無い側は出さない", async () => {
        const older = ["o1", "o2"].map((id) => ({ ...base, id, src: `https://cdn/${id}.jpg`, date: "2025-01-02", location: "札幌" }));
        const newer = ["n1", "n2"].map((id) => ({ ...base, id, src: `https://cdn/${id}.jpg`, date: "2027-01-02", location: "那覇" }));
        mockPublicFetch.mockResolvedValue({ ok: true, json: async () => [...PHOTOS, ...older, ...newer] });
        const linksOf = async (photoId: string) => {
            const { unmount } = render(<TripBookClient userId={OWNER} photoId={photoId} />);
            const out = within(await screen.findByTestId("trip-book-end")).getAllByRole("link").map((a) => [a.textContent, a.getAttribute("href")]);
            unmount();
            return out;
        };
        const mid = await linksOf("kz1");
        expect(mid.map((l) => l[0])).toEqual(["前の一冊札幌の旅", "次の一冊那覇の旅", "棚に戻る"]);
        expect(mid[0][1]).toBe(`/users/trip?id=${OWNER}&p=o1`);
        expect(mid[2][1]).toContain(OWNER);
        expect((await linksOf("o1")).map((l) => l[0])).toEqual(["次の一冊金沢の旅", "棚に戻る"]);
    });

    it("一冊に入らない写真（下書き）を指したら「見つかりません」", async () => {
        render(<TripBookClient userId={OWNER} photoId="draft" />);
        expect(await screen.findByTestId("trip-book-missing")).toBeTruthy();
        expect(screen.queryByTestId("trip-book")).toBeNull();
    });

    it("読み込めなかったときは「見つかりません」と言わず、読み直しを置く", async () => {
        mockPublicFetch.mockRejectedValueOnce(new Error("offline"));
        render(<TripBookClient userId={OWNER} photoId="kz1" />);
        expect(await screen.findByText("旅を読み込めませんでした")).toBeTruthy();
        expect(screen.queryByTestId("trip-book-missing")).toBeNull();
        fireEvent.click(screen.getByRole("button", { name: "もう一度読み込む" }));
        expect(await screen.findByTestId("trip-book")).toBeTruthy();
    });

    it("ブロックしている人の一冊は出さない", async () => {
        auth.value = { isAuthenticated: true, userId: "viewer", loading: false };
        mockUserFetch.mockResolvedValue({ ok: true, json: async () => ({ blockedIds: [OWNER] }) });
        render(<TripBookClient userId={OWNER} photoId="kz1" />);
        expect(await screen.findByTestId("trip-book-missing")).toBeTruthy();
    });
});
