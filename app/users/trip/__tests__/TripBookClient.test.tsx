import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, within, fireEvent, waitFor } from "@testing-library/react";

/**
 * **旅の一冊のページ**（`/users/trip?id=<userId>&p=<写真の id>`・iOS の `TripBookView`）。
 *
 * 表紙（写真が全面・白の眉ラベル「旅の一冊」・明朝の題・期間）→ 数（枚・撮影地・km）→
 * たどった場所 → 日ごとのページ。その人の**公開写真だけ**から、棚と同じ規則でまとめる。
 * 「この一冊を送る」は共有の口（`shareUrl`）・**本人の一冊だけ**。
 * 開けるのは本人と、本人が送った印（`t`）をサーバーが認めた人だけ（2027-01-01 owner）。
 */
const mockPublicFetch = vi.hoisted(() => vi.fn());
const mockUserFetch = vi.hoisted(() => vi.fn());
const mockUserPublicFetch = vi.hoisted(() => vi.fn());
const mockShare = vi.hoisted(() => vi.fn());
const toast = vi.hoisted(() => vi.fn());
const auth = vi.hoisted(() => ({ value: { isAuthenticated: false, userId: null as string | null, loading: false } }));

vi.mock("../../../i18n/context", () => ({ useLocale: () => ({ locale: "ja" }) }));
vi.mock("../../../auth/context", () => ({ useAuth: () => auth.value }));
vi.mock("../../../../lib/hooks/useToast", () => ({ useToast: () => ({ showToast: toast }) }));
vi.mock("../../../../lib/utils/api", async (importActual) => {
    const actual = await importActual<typeof import("../../../../lib/utils/api")>();
    return { ...actual, publicFetch: (...a: unknown[]) => mockPublicFetch(...a), userFetch: (...a: unknown[]) => mockUserFetch(...a), userPublicFetch: (...a: unknown[]) => mockUserPublicFetch(...a) };
});
vi.mock("../../../../lib/utils/share", async (importActual) => {
    const actual = await importActual<typeof import("../../../../lib/utils/share")>();
    return { ...actual, shareUrl: (...a: unknown[]) => mockShare(...a) };
});
const statics = vi.hoisted(() => [] as unknown[]);
vi.mock("../../../data/photos.json", () => ({ default: statics }));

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

const answer = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });
const OURS_404 = () => answer(404, { error: "この一冊は見られません" });
const signIn = (userId: string) => { auth.value = { isAuthenticated: true, userId, loading: false }; };

beforeEach(() => {
    mockPublicFetch.mockReset().mockResolvedValue({ ok: true, json: async () => PHOTOS });
    mockUserFetch.mockReset().mockImplementation(async (_path: string, init?: RequestInit) => answer(200, init?.method === "POST" ? { seal: "SEAL" } : { ok: true }));
    mockUserPublicFetch.mockReset().mockImplementation(async () => answer(200, { ok: true }));
    statics.length = 0;
    toast.mockReset();
    mockShare.mockReset().mockResolvedValue("shared");
    auth.value = { isAuthenticated: false, userId: null, loading: false };
});

describe("旅の一冊", () => {
    it("表紙・数・たどった場所・日ごとのページ", async () => {
        render(<TripBookClient userId={OWNER} photoId="fk" seal="SEAL" />);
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
        // 本人が見ている URL（印なし）ではなく、サーバーが作った印の付いた URL を送る
        expect(url).toBe(`${window.location.origin}/users/trip?id=${OWNER}&p=kz1&t=SEAL`);
        const [path, init] = mockUserFetch.mock.calls[0] as [string, RequestInit];
        expect([path, init.method, init.body]).toEqual(["/user/trip-link", "POST", JSON.stringify({ photoId: "kz1" })]);
        expect(title).toBe("金沢の旅");
        expect(text).toBe("金沢の旅\n2026.09.12〜09.14、3日間、3枚\n撮影: 旅人");
    });

    it("人の一冊・ログインしていない人には「この一冊を送る」を出さない（2026-10-21 判断: iOS にそろえる）", async () => {
        for (const value of [
            { isAuthenticated: false, userId: null, loading: false },
            { isAuthenticated: true, userId: "viewer", loading: false },
        ]) {
            auth.value = value;
            const { unmount } = render(<TripBookClient userId={OWNER} photoId="kz1" seal="SEAL" />);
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
        render(<TripBookClient userId={OWNER} photoId="kz1" seal="SEAL" />);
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
            const { unmount } = render(<TripBookClient userId={OWNER} photoId="kz1" seal="SEAL" />);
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
        const { unmount } = render(<TripBookClient userId={OWNER} photoId="g1" seal="SEAL" />);
        expect((await screen.findByTestId("trip-book-word")).textContent).toBe("雨の金沢。\n傘を借りた。");
        expect(screen.getByTestId("trip-book-day").textContent).not.toContain("雨の金沢");
        unmount();
        // 日付でまとまった一冊は、今までどおり写真の下
        mockPublicFetch.mockResolvedValue({ ok: true, json: async () => group.map((p) => ({ ...p, groupId: undefined })) });
        render(<TripBookClient userId={OWNER} photoId="g1" seal="SEAL" />);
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
        render(<TripBookClient userId={OWNER} photoId="t1" seal="SEAL" />);
        const pages = (await screen.findByTestId("trip-book-day")).querySelectorAll("article");
        expect(pages).toHaveLength(6);
        expect(pages[0].querySelector("p")!.textContent).toBe("07:1224mmf/8");
        expect(pages[1].querySelector("p")!.textContent).toBe("f/2");
        const pairs = screen.getAllByTestId("trip-book-pair");
        expect(pairs.map((p) => within(p).getAllByRole("link").map((a) => a.getAttribute("href")!.includes("t3") || a.getAttribute("href")!.includes("t4")))).toEqual([[true, true]]);
    });

    it("終わりに、前と次の一冊（撮った順）と棚への道。無い側は出さない。人には前と次を出さない", async () => {
        signIn(OWNER);
        const older = ["o1", "o2"].map((id) => ({ ...base, id, src: `https://cdn/${id}.jpg`, date: "2025-01-02", location: "札幌" }));
        const newer = ["n1", "n2"].map((id) => ({ ...base, id, src: `https://cdn/${id}.jpg`, date: "2027-01-02", location: "那覇" }));
        mockPublicFetch.mockResolvedValue({ ok: true, json: async () => [...PHOTOS, ...older, ...newer] });
        const linksOf = async (photoId: string, seal?: string) => {
            const { unmount } = render(<TripBookClient userId={OWNER} photoId={photoId} seal={seal} />);
            const out = within(await screen.findByTestId("trip-book-end")).getAllByRole("link").map((a) => [a.textContent, a.getAttribute("href")]);
            unmount();
            return out;
        };
        const mid = await linksOf("kz1");
        expect(mid.map((l) => l[0])).toEqual(["前の一冊札幌の旅", "次の一冊那覇の旅", "棚に戻る"]);
        expect(mid[0][1]).toBe(`/users/trip?id=${OWNER}&p=o1`);
        expect(mid[2][1]).toContain(OWNER);
        expect((await linksOf("o1")).map((l) => l[0])).toEqual(["次の一冊金沢の旅", "棚に戻る"]);
        // 送られたのは1冊だけ。ほかの一冊は開けないし、あることも教えない
        auth.value = { isAuthenticated: false, userId: null, loading: false };
        expect((await linksOf("kz1", "SEAL")).map((l) => l[0])).toEqual(["棚に戻る"]);
    });

    it("一冊に入らない写真（下書き）を指したら「見つかりません」", async () => {
        signIn(OWNER);
        render(<TripBookClient userId={OWNER} photoId="draft" />);
        expect(await screen.findByTestId("trip-book-missing")).toBeTruthy();
        expect(screen.queryByTestId("trip-book")).toBeNull();
    });

    it("読み込めなかったときは「見つかりません」と言わず、読み直しを置く", async () => {
        signIn(OWNER);
        mockPublicFetch.mockRejectedValueOnce(new Error("offline"));
        render(<TripBookClient userId={OWNER} photoId="kz1" />);
        expect(await screen.findByText("旅を読み込めませんでした")).toBeTruthy();
        expect(screen.queryByTestId("trip-book-missing")).toBeNull();
        fireEvent.click(screen.getByRole("button", { name: "もう一度読み込む" }));
        expect(await screen.findByTestId("trip-book")).toBeTruthy();
    });
});

describe("開けるのは本人と、本人が送ったリンクの人だけ", () => {
    const missing = () => screen.findByTestId("trip-book-missing");
    /** 写真を読まず、1枚も描いていない */
    const nothingShown = () => {
        expect(mockPublicFetch).not.toHaveBeenCalled();
        expect(document.querySelector("img")).toBeNull();
        expect(screen.queryByTestId("trip-book")).toBeNull();
    };

    it("印の無い人には、写真を読まずに断る（静的な一覧にあっても）", async () => {
        statics.push(...PHOTOS);
        render(<TripBookClient userId={OWNER} photoId="kz1" />);
        const box = await missing();
        expect(box.textContent).toContain("この一冊は見られません");
        expect(box.textContent).toContain("送り直してもらってください");
        expect(within(box).getByRole("link", { name: "ログインする" }).getAttribute("href"))
            .toBe(`/login?next=${encodeURIComponent(`/users/trip?id=${OWNER}&p=kz1`)}`);
        nothingShown();
    });

    it("ログインした別の人も、印が無ければ断る", async () => {
        signIn("viewer");
        render(<TripBookClient userId={OWNER} photoId="kz1" />);
        const box = await missing();
        expect(within(box).queryByRole("link", { name: "ログインする" })).toBeNull();
        nothingShown();
        expect(mockUserFetch).not.toHaveBeenCalled();
    });

    it("印が通るまで何も出さず、通ったら出す", async () => {
        statics.push(...PHOTOS);
        let pass: (r: Response) => void = () => {};
        mockUserPublicFetch.mockReturnValue(new Promise<Response>((r) => { pass = r; }));
        render(<TripBookClient userId={OWNER} photoId="kz1" seal="SEAL" />);
        await waitFor(() => expect(mockUserPublicFetch).toHaveBeenCalledTimes(1));
        expect(mockUserPublicFetch.mock.calls[0][0]).toBe(`/trip-link?id=${OWNER}&p=kz1&t=SEAL`);
        nothingShown();
        pass(answer(200, { ok: true }));
        expect(await screen.findByTestId("trip-book")).toBeTruthy();
    });

    it("印が違う・写真が消えた・ブロック（サーバーの 404）は同じ言葉で断る", async () => {
        mockUserPublicFetch.mockImplementation(async () => OURS_404());
        render(<TripBookClient userId={OWNER} photoId="kz1" seal="BAD" />);
        expect((await missing()).textContent).toContain("この一冊は見られません");
        nothingShown();
    });

    it("ログイン中は、ブロックの間柄も見る口で確かめる", async () => {
        signIn("viewer");
        mockUserFetch.mockImplementation(async () => OURS_404());
        render(<TripBookClient userId={OWNER} photoId="kz1" seal="SEAL" />);
        await missing();
        expect(mockUserFetch.mock.calls[0][0]).toBe(`/user/trip-link?id=${OWNER}&p=kz1&t=SEAL`);
        expect(mockUserPublicFetch).not.toHaveBeenCalled();
        nothingShown();
    });

    it.each([
        ["通信の失敗", async () => { throw new TypeError("Failed to fetch"); }],
        ["サーバーの失敗", async () => answer(500, { error: "x" })],
        ["回数の上限", async () => answer(429, { error: "x" })],
        ["口がまだ無い", async () => answer(404, { message: "Not Found" })],
    ])("%s は「見られません」と言わず、もう一度を出す", async (_name, fail) => {
        mockUserPublicFetch.mockImplementationOnce(fail);
        render(<TripBookClient userId={OWNER} photoId="kz1" seal="SEAL" />);
        const box = await screen.findByTestId("trip-book-failed");
        nothingShown();
        fireEvent.click(within(box).getByRole("button", { name: "もう一度読み込む" }));
        expect(await screen.findByTestId("trip-book")).toBeTruthy();
    });

    it("本人は印なしで開ける。ログインを確かめている間は断らずに待つ", async () => {
        auth.value = { isAuthenticated: false, userId: null, loading: true };
        const { rerender } = render(<TripBookClient userId={OWNER} photoId="kz1" />);
        expect(screen.getByTestId("trip-book-loading")).toBeTruthy();
        nothingShown();
        signIn(OWNER);
        rerender(<TripBookClient userId={OWNER} photoId="kz1" />);
        expect(await screen.findByTestId("trip-book")).toBeTruthy();
        expect(mockUserFetch).not.toHaveBeenCalled();
        // ログアウトしたら、読んだ一冊も残さない
        auth.value = { isAuthenticated: false, userId: null, loading: false };
        rerender(<TripBookClient userId={OWNER} photoId="kz1" />);
        expect(screen.queryByTestId("trip-book")).toBeNull();
        await missing();
    });

    it("最新を読めず、ビルド時の写真でまとめた一冊には帯を出す。読み直しに失敗しても一冊を消さない", async () => {
        statics.push(...PHOTOS);
        mockPublicFetch.mockRejectedValue(new Error("offline"));
        render(<TripBookClient userId={OWNER} photoId="kz1" seal="SEAL" />);
        const band = await screen.findByTestId("trip-book-band");
        mockUserPublicFetch.mockRejectedValueOnce(new TypeError("Failed to fetch"));
        fireEvent.click(within(band).getByRole("button"));
        await waitFor(() => expect(mockUserPublicFetch).toHaveBeenCalledTimes(2));
        expect(screen.getByTestId("trip-book")).toBeTruthy();
        // 読み直しで印が通らなくなっていたら、そこで閉じる
        mockUserPublicFetch.mockImplementation(async () => OURS_404());
        await waitFor(() => expect(within(screen.getByTestId("trip-book-band")).getByRole("button").getAttribute("aria-disabled")).toBeNull());
        fireEvent.click(within(screen.getByTestId("trip-book-band")).getByRole("button"));
        await missing();
        expect(screen.queryByTestId("trip-book")).toBeNull();
    });

    it("印を作れなければ、開けないリンクを送らずに知らせる", async () => {
        signIn(OWNER);
        mockUserFetch.mockImplementation(async () => answer(404, { message: "Not Found" }));
        render(<TripBookClient userId={OWNER} photoId="kz1" />);
        fireEvent.click(await screen.findByTestId("trip-book-share"));
        await waitFor(() => expect(toast.mock.calls[0]?.slice(0, 2)).toEqual(["リンクを作れませんでした", "error"]));
        expect(mockShare).not.toHaveBeenCalled();
    });
});

it("印つきの URL を、次の頁の参照元（解析へ渡る）に残さない", async () => {
    const { metadata } = await import("../layout");
    expect(metadata.referrer).toBe("strict-origin");
    expect(metadata.robots).toMatchObject({ index: false });
});
