import React from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render as rtlRender, screen, fireEvent, within, act } from "@testing-library/react";
import { resetPhotoZoomState } from "@/lib/utils/photoZoom";
import { ToastProvider, useToast } from "../../../lib/hooks/useToast";

/**
 * 撮影スポット詳細の画面。
 *
 * ここで固定したいのは4つ:
 *
 *  1. **クチコミの欄を置かない**（投稿する口も裁く仕組みも無い）
 *  2. **タブは3つとも DOM に在る**——`/location/*` は検索に載っている
 *     ページなので、切り替えで本文が HTML から消えてはいけない
 *  3. **無い情報を作らない**——撮影時期が無ければ「—」。推測で埋めない
 *  4. **`geoApprox` を正確な GPS と区別する**
 */
vi.mock("../../i18n/context", () => ({ useLocale: () => ({ locale: "ja", labels: {} }) }));
// 共有の中身は `share.test.ts` が見る。ここで見たいのは**何を渡したか**
const shareMocks = vi.hoisted(() => ({
    shareUrl: vi.fn(async () => "shared" as const),
    copyToClipboard: vi.fn(async () => true),
    shareToTwitter: vi.fn(),
    shareToLine: vi.fn(),
}));
vi.mock("../../../lib/utils/share", () => shareMocks);
vi.mock("../../auth/context", () => ({ useAuth: () => ({ isAuthenticated: false, loading: false }) }));
/**
 * グリッドの中身はここの関心ではない（`GalleryGrid.test.tsx` が見る）。
 *
 * ただし**受け取った props は出す**——このページが
 * 「その場で開く」を頼んでいるか、頼まれた側が何を返すかは、ここの関心。
 */
vi.mock("../GalleryGrid", () => ({
    default: ({ photos, onOpenPhoto, openInPlace, priorityCount }: {
        photos: Array<{ id: string }>;
        onOpenPhoto?: (id: string) => boolean;
        openInPlace?: boolean;
        priorityCount?: number;
    }) => (
        <div data-testid="grid" data-open-in-place={String(!!openInPlace)} data-priority={String(priorityCount)}>
            {photos.map((p) => (
                <button key={p.id} type="button" onClick={() => { lastOpenResult.value = onOpenPhoto?.(p.id); }}>
                    {p.id}
                </button>
            ))}
            <button type="button" onClick={() => { lastOpenResult.value = onOpenPhoto?.("居ない写真"); }}>
                居ない写真を開く
            </button>
        </div>
    ),
}));
// **ビューアは使い回し**（`GalleryModal`）。あちらの中身は
// `GalleryModal` 自身のテストが見るので、ここでは「開いたか・どれを・
// 送れるか」だけを出す
vi.mock("../GalleryModal", () => ({
    default: ({ photos, currentIndex, onClose, onNext, onPrev }: {
        photos: Array<{ id: string }>; currentIndex: number;
        onClose: () => void; onNext: () => void; onPrev: () => void;
    }) => (
        // 本物の窓と同じく、写真の箱に写真を開く動きの印を持たせる（無いと動きが窓の写真を待つ）
        <div data-testid="modal" data-current={photos[currentIndex]?.id} data-photo-zoom-target={photos[currentIndex]?.id}>
            <button type="button" onClick={onPrev}>前へ</button>
            <button type="button" onClick={onNext}>次へ</button>
            <button type="button" onClick={onClose}>閉じる</button>
        </div>
    ),
}));
// **サムネは先読みの頼み方だけ出す**（2026-10-31 束 2）。中身は `Thumb` 自身のテストが見る。
// この環境では本物の `<img>` が読めずに失敗の絵へ替わるので、帯に「先読みしない」を頼んでいるかを見られない
vi.mock("../Thumb", () => ({
    default: ({ alt, priority, sizes }: { alt: string; priority?: boolean; sizes?: string }) => (
        // eslint-disable-next-line @next/next/no-img-element
        <img alt={alt} data-priority={String(!!priority)} data-sizes={sizes} />
    ),
}));
/** `onOpenPhoto` の戻り値を試験から覗くための箱 */
const lastOpenResult = vi.hoisted(() => ({ value: undefined as boolean | undefined }));

import SpotPageClient from "../SpotPageClient";
import { SPOT_PAIR_SIZES, spotStripSizes } from "../gridSizes";

/**
 * **`ToastProvider` の中で描く。** 保存ボタンが `useToast` を使うため。
 * 本番では `app/layout.tsx` が全ページを包んでいる（そこを外すと
 * どの画面でも同じ例外になるので、ここで包むのは筋が通っている）。
 */
const render = (ui: React.ReactElement) => rtlRender(<ToastProvider>{ui}</ToastProvider>);

const base = {
    slug: "パリ",
    name: "パリ",
    canonicalUrl: "https://journey-photo.com/location/パリ",
    // **既定は「書かれていない」。** 台帳（`content/spot-master.json`）は
    // owner が書くまで空なので、こちらが本番でいちばん多い姿
    reading: null,
    summary: null,
    heading: "パリの写真",
    description: "パリで撮影した旅の写真3枚を掲載。",
    photos: [{ id: "p1" }, { id: "p2" }] as never,
    nearbyPhotos: [] as never,
    facts: { photoCount: 2, photographerCount: 1, period: null, cameras: [], tags: [] },
    coords: null,
    broader: [],
    narrower: [],
    nearby: [],
    related: [],
};

beforeEach(() => { vi.clearAllMocks(); });

describe("観光スポット詳細", () => {
    // 2026-09-30 のレビュー: spotId で紐付いた公式ガイドへ辿れる（無ければ何も出さない）
    it("spotId で紐付いた公式ガイドへのカードを出す・無ければ出さない", () => {
        const { unmount } = render(<SpotPageClient {...base} guides={[{
            slug: "opera-garnier", name: "オペラ・ガルニエ", region: "フランス パリ", cover: null, stage: "published",
        } as never]} />);
        const card = screen.getByTestId("spot-guide-link");
        expect(card.querySelector("a")?.getAttribute("href")).toBe("/spots/opera-garnier");
        unmount();
        render(<SpotPageClient {...base} />);
        expect(screen.queryByTestId("spot-guide-link")).toBeNull();
    });

    it("見出しにスポット名が出る", () => {
        render(<SpotPageClient {...base} />);
        expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("パリの写真");
    });

    // **クチコミは作らない。** 投稿する口も、荒れたものを裁く仕組みも
    // 持っていないのに枠だけ置くと、0件のまま残るか誰も見ない投稿欄になる
    it("クチコミも評価も置かない", () => {
        const { container } = render(<SpotPageClient {...base} />);
        expect(screen.queryByText(/クチコミ|レビュー|口コミ/)).toBeNull();
        expect(container.textContent).not.toMatch(/[★☆]|評価/);
        // 投稿する口（入力欄）も無い
        expect(container.querySelector("textarea")).toBeNull();
    });

    /**
     * 🔴 **節は隠さない**（2026-09-22・タブを畳んだ）。
     *
     * 元はタブ3つ（概要／写真／地図）で、選ばれていない中身を `hidden` で
     * 隠していた。その形が守っていたのは「**検索に載っているページなので、
     * 本文が HTML から消えてはいけない**」という一点。
     *
     * 節に畳んだので、隠す仕組みごと無くなった。**戻さないための見張り**が
     * これ——`hidden` の節が1つでも現れたら落ちる。
     */
    it("`hidden` で隠している節が1つも無い", () => {
        const { container } = render(<SpotPageClient {...base} />);
        expect(container.querySelectorAll("[hidden]").length).toBe(0);
    });

    /**
     * **3つぶんの中身が、1回の描画で全部在る。**
     *
     * 「タブを押さないと出ない」が無いこと＝静的HTMLに全部載ること。
     * 中身そのもの（統計・写真・地図の案内）で見る——`hidden` の有無だけ
     * だと、中身を条件で出し分ける形に変えたときに素通りする。
     */
    it("概要・写真・地図の中身が、切り替えなしで全部出る", () => {
        const { container } = render(<SpotPageClient {...base} coords={{ lat: 48.86, lng: 2.34, approx: true }} />);
        expect(container.textContent).toContain(base.description);          // 概要
        expect(screen.getByTestId("spot-facts").textContent).toContain("2枚");   // 数
        expect(screen.getByTestId("spot-photo-strip")).toBeTruthy();         // 写真
        expect(screen.getByRole("link", { name: "地図で見る" })).toBeTruthy();   // 地図
    });

    // **タブという仕掛けごと持たない。** 残っていると「隠す入れ物」が
    // いつの間にか戻る足場になる
    it("タブの仕掛けを持たない", () => {
        render(<SpotPageClient {...base} />);
        expect(screen.queryAllByRole("tab").length).toBe(0);
        expect(screen.queryByRole("tablist")).toBeNull();
    });

    // **無い情報を作らない。** 値の無い項目は「—」も出さず、項目ごと置かない（2026-12-26 の板）
    it("撮影時期が無ければ、項目ごと出さない（勝手に埋めない）", () => {
        const { container } = render(<SpotPageClient {...base} />);
        expect(container.textContent).not.toContain("撮影時期");
        expect(container.textContent).not.toContain("—");
        expect(screen.getByTestId("spot-facts").querySelectorAll("dt")).toHaveLength(2);
    });

    it("撮影時期があれば、年と月で範囲を出す", () => {
        render(<SpotPageClient {...base} facts={{ ...base.facts, period: { from: "2023-05-01", to: "2024-10-12" } }} />);
        expect(screen.getByTestId("spot-facts").querySelector("div:last-child dd")!.textContent).toBe("2023年5月〜2024年10月");
    });

    /**
     * **カメラのチップの飛び先は、スラッグでなければならない。**
     *
     * `collectionPath` は正規化しない（デコードして1回エンコードするだけ）。
     * 生の機種名を渡していたので `/camera/SONY%20ILCE-7M3` を出していたが、
     * 実体は `out/camera/sony-ilce-7m3.html`——`dynamicParams = false` の
     * 静的書き出しなので、**カメラのチップが出る全ページでハード404**
     * （実ビルドの `out/location/パリ.html` で確認した）。
     */
    it("カメラのチップは、生の機種名ではなくスラッグへ飛ぶ", () => {
        render(<SpotPageClient {...base} facts={{ ...base.facts, cameras: [{ name: "SONY ILCE-7M3", count: 2 }] }} />);
        // 節を縦に並べたので、チップは最初から見えている（切り替え不要）
        const link = screen.getByRole("link", { name: /SONY ILCE-7M3/ });
        expect(link.getAttribute("href")).toBe("/camera/sony-ilce-7m3");
        expect(link.getAttribute("href")).not.toContain("%20");
    });

    it("所在地は、渡された広い撮影地だけを出す（国名を当てに行かない）", () => {
        // **`rerender` は使わない**——`ToastProvider` の包みが外れる
        const { unmount } = render(<SpotPageClient {...base} />);
        expect(screen.queryByText("フランス")).toBeNull();
        unmount();
        render(<SpotPageClient {...base} broader={[{ label: "フランス", count: 4, path: "/location/%E3%83%95" }]} />);
        expect(screen.getByRole("link", { name: "フランス" })).toBeTruthy();
    });

    /**
     * **所在地を `/` 区切りの住所のようには描かない。**
     *
     * 一度そう描いていたが、この並びは**広い順であることを保証できない**
     * ——`photoIsInLocation` は名前として含むかの判定なので `"パリ"` と `"フランス"` は
     * 互いに含まず、どちらが広いかをこのデータは知らない。住所の形に
     * 描くと、知らない順序を主張することになる（実在する
     * `/location/パリ,-フランス` で「パリ / フランス」と**狭い→広い**に
     * 描かれていた）。
     */
    it("所在地を住所の形（/ 区切り）に描かない", () => {
        render(<SpotPageClient {...base} broader={[
            { label: "パリ", count: 3, path: "/location/p" },
            { label: "フランス", count: 4, path: "/location/f" },
        ]} />);
        const region = screen.getByRole("link", { name: "パリ" }).parentElement!;
        // リンクとリンクの間に区切り記号を置かない
        expect(region.textContent).not.toContain("/");
        // 代わりに、この並びが何なのかを読み上げに伝える
        expect(region.textContent).toContain("この撮影地を含む広い撮影地");
    });
});

describe("地図タブ", () => {
    it("座標が無ければ「位置がまだ無い」と言い切る（空の地図を出さない）", () => {
        render(<SpotPageClient {...base} />);
        expect(screen.getByText("この撮影地は、まだ地図に出せる位置がありません。")).toBeTruthy();
    });

    // **`geoApprox` を正確な GPS と区別する**（`sanitizeCoords` の丸めの断りも出す）
    it("推定の位置なら、そう断る", () => {
        const { container } = render(<SpotPageClient {...base} coords={{ lat: 48.86, lng: 2.34, approx: true }} />);
        expect(container.textContent).toContain("地名から引いた、おおよその位置です。");
    });

    it("正確な位置なら「地名から引いた」とは書かない", () => {
        const { container } = render(<SpotPageClient {...base} coords={{ lat: 48.86, lng: 2.34, approx: false }} />);
        expect(container.textContent).toContain("約1km");
        expect(container.textContent).not.toContain("地名から引いた");
    });
});

// 2026-10-31 束 2: 呼び名を「近くの撮影地」に（写真から導く場所＝撮影地）。スマホは札を横に流し、PC は行
describe("近くの撮影地", () => {
    const nearby = [
        { label: "ヴェルサイユ", count: 2, path: "/location/v", km: 17.3, approx: true, cover: null },
        { label: "山中湖", count: 2, path: "/location/y", km: 0.8, approx: false, cover: null },
    ];

    it("渡された順（距離順）でそのまま並べる", () => {
        render(<SpotPageClient {...base} nearby={nearby} />);
        const list = screen.getByRole("heading", { name: "近くの撮影地" }).closest("section")!;
        const labels = within(list).getAllByRole("link").map((a) => a.textContent);
        expect(labels[0]).toContain("ヴェルサイユ");
        expect(labels[1]).toContain("山中湖");
    });

    // **距離の粒度を偽らない。** 元が約1kmに丸めてあるので小数第1位まで。
    // 推定に基づくぶんには「約」を付ける
    it("推定に基づく距離には「約」を付ける", () => {
        render(<SpotPageClient {...base} nearby={nearby} />);
        const list = screen.getByRole("heading", { name: "近くの撮影地" }).closest("section")!;
        const links = within(list).getAllByRole("link");
        expect(links[0].textContent).toContain("約17km");
        expect(links[1].textContent).toContain("0.8km");
        expect(links[1].textContent).not.toContain("約");
    });

    it("0件なら節ごと出ない", () => {
        render(<SpotPageClient {...base} />);
        expect(screen.queryByRole("heading", { name: "近くの撮影地" })).toBeNull();
    });
});

/**
 * ── ヘッダーと代表画像（モック①②・2026-09-22）─────────────
 *
 * ここで固定したいのは「**動かない枠を置かない**」こと。モックの
 * 「1/10」は*送れる*ことが前提の数字で、送れないのに出すと
 * owner の「デザインだけ完成して操作できない画面は作らない」に反する。
 */
describe("観光スポット詳細: ヘッダーと代表画像", () => {
    it("パンくずは「ホーム › 撮影地の一覧」（`router.back()` を使わない＝サイトの外へ出さない）", () => {
        render(<SpotPageClient {...base} />);
        const nav = screen.getByRole("navigation");
        expect(within(nav).getAllByRole("link").map((a) => [a.textContent, a.getAttribute("href")]))
            .toEqual([["ホーム", "/"], ["撮影地の一覧", "/location"]]);
    });

    it("写真の上に、字もボタンも載せない", () => {
        render(<SpotPageClient {...base} />);
        const box = screen.getByTestId("spot-carousel");
        expect(box.textContent).toBe("");
        expect(box.querySelector("button")).toBeNull();
    });

    it("共有は canonical を渡す（`window.location` から組み立てない）", async () => {
        vi.stubGlobal("navigator", Object.assign(Object.create(navigator), { share: vi.fn() }));
        try {
            render(<SpotPageClient {...base} />);
            fireEvent.click(screen.getByRole("button", { name: "共有する" }));
            const sheet = screen.getByRole("dialog", { name: "この撮影地を共有する" });
            fireEvent.click(within(sheet).getByRole("button", { name: "共有する" }));
            await act(async () => {});
            expect(shareMocks.shareUrl).toHaveBeenCalledWith(
                "https://journey-photo.com/location/パリ", "パリの写真", base.description, "spot",
            );
            expect(screen.queryByRole("dialog")).toBeNull();
        } finally {
            vi.unstubAllGlobals();
        }
    });

    // **場所には「相手」が居ない。** 通報・ブロックは人や投稿への操作なので並べない。
    // 端末の共有の窓が無い環境（この試験の環境）では、いちばん上の「共有する」の行を出さない
    it("共有のシートに出るのは、コピーと X と LINE だけ", () => {
        render(<SpotPageClient {...base} />);
        fireEvent.click(screen.getByRole("button", { name: "共有する" }));
        const rows = screen.getByRole("dialog").querySelectorAll("li button");
        expect([...rows].map((b) => b.textContent)).toEqual([
            "リンクをコピーする", "X で共有する（別のサイトを開きます）", "LINE で共有する（別のサイトを開きます）"]);
        fireEvent.click(rows[1]);
        expect(shareMocks.shareToTwitter).toHaveBeenCalledWith("https://journey-photo.com/location/パリ", "パリの写真", "spot");
    });

    it("リンクをコピーできなかったら、そう言って次の一手を添える", async () => {
        shareMocks.copyToClipboard.mockResolvedValueOnce(false);
        const seen = vi.fn();
        const Spy = () => { const { toasts } = useToast(); seen(toasts.map((t) => [t.message, t.detail])); return null; };
        rtlRender(<ToastProvider><Spy /><SpotPageClient {...base} /></ToastProvider>);
        fireEvent.click(screen.getByRole("button", { name: "共有する" }));
        fireEvent.click(screen.getByRole("button", { name: "リンクをコピーする" }));
        await act(async () => {});
        expect(seen).toHaveBeenLastCalledWith([["リンクをコピーできませんでした", "もう一度お試しください。"]]);
    });

    it("代表画像は1枚目で、押すとその写真へ行ける", () => {
        render(<SpotPageClient {...base} />);
        const link = screen.getByRole("link", { name: "この写真を開く" });
        expect(link.getAttribute("href")).toContain("p1");
    });

    // **「1/N」は実際に動く数字。** 送れないのに出すと、数字が状態ではなく
    // 飾りになる（モック②は「枚数と現在の表示位置」と書いている）
    it("次の写真を押すと 1/2 → 2/2 になり、行き先も入れ替わる", () => {
        render(<SpotPageClient {...base} />);
        expect(screen.getByText("1 / 2")).toBeTruthy();
        fireEvent.click(screen.getByRole("button", { name: "次の写真" }));
        expect(screen.getByText("2 / 2")).toBeTruthy();
        expect(screen.getByRole("link", { name: "この写真を開く" }).getAttribute("href")).toContain("p2");
    });

    it("端では折り返す（前の写真で最後の1枚へ）", () => {
        render(<SpotPageClient {...base} />);
        fireEvent.click(screen.getByRole("button", { name: "前の写真" }));
        expect(screen.getByText("2 / 2")).toBeTruthy();
    });

    it("1枚しか無ければ「1/1」も前/次も出さない", () => {
        render(<SpotPageClient {...base} photos={[{ id: "only" }] as never} />);
        expect(screen.getByRole("link", { name: "この写真を開く" })).toBeTruthy();
        expect(screen.queryByText("1 / 1")).toBeNull();
        expect(screen.queryByRole("button", { name: "次の写真" })).toBeNull();
    });

    it("左右のキーでも送れて、送るたびに何枚目かを読む", () => {
        render(<SpotPageClient {...base} />);
        const hero = screen.getByRole("link", { name: "この写真を開く" });
        fireEvent.keyDown(hero, { key: "ArrowRight" });
        expect(screen.getByText("2枚中 2枚目").getAttribute("aria-live")).toBe("polite");
        fireEvent.keyDown(screen.getByTestId("spot-carousel"), { key: "ArrowLeft" });
        expect(screen.getByText("2枚中 1枚目")).toBeTruthy();
    });

    it("写真に焦点を置いたまま送ると、焦点も次の写真へ移る（続けて矢印で送れる）", () => {
        render(<SpotPageClient {...base} photos={["a", "b", "c", "d", "e", "f"].map((id) => ({ id })) as never} />);
        screen.getByRole("link", { name: "この写真を開く" }).focus();
        for (let i = 2; i <= 6; i++) {
            fireEvent.keyDown(document.activeElement!, { key: "ArrowRight" });
            expect(screen.getByText(`6枚中 ${i}枚目`)).toBeTruthy();
            expect(document.activeElement?.closest("li")?.getAttribute("aria-hidden")).toBe("false");
        }
    });

    it("前後のボタンで送ったときは、焦点を写真へ奪わない", () => {
        render(<SpotPageClient {...base} />);
        const next = screen.getByRole("button", { name: "次の写真" });
        next.focus();
        fireEvent.click(next);
        expect(document.activeElement).toBe(next);
    });

    it("PC の共有の小さい窓は、焦点が外へ出たら閉じる", () => {
        vi.stubGlobal("matchMedia", (q: string) => ({ matches: q === "(min-width: 64rem)", addEventListener() {}, removeEventListener() {} }));
        try {
            render(<SpotPageClient {...base} />);
            fireEvent.click(screen.getByRole("button", { name: "共有する" }));
            const pop = screen.getByTestId("share-popover");
            const rows = pop.querySelectorAll<HTMLElement>("[data-share-row]");
            act(() => rows[1].focus());
            expect(screen.queryByTestId("share-popover")).not.toBeNull();
            act(() => screen.getByRole("link", { name: "この写真を開く" }).focus());
            expect(screen.queryByTestId("share-popover")).toBeNull();
        } finally { vi.unstubAllGlobals(); }
    });

    it("写真の下に、題（押すとその場で拡大）と投稿者を出す", async () => {
        render(<SpotPageClient {...base} photos={[{ id: "p1", title: "朝の凱旋門", displayName: "みなと" }] as never} />);
        const cap = screen.getByTestId("spot-carousel-caption");
        expect(cap.textContent).toBe("朝の凱旋門写真: みなと");
        const link = within(cap).getByRole("link", { name: "朝の凱旋門" });
        expect(link.getAttribute("href")).toContain("p1");
        fireEvent.click(link);
        expect((await screen.findByTestId("modal")).getAttribute("data-current")).toBe("p1");
    });

    it("写真が無ければ代表画像の枠ごと出さない", () => {
        render(<SpotPageClient {...base} photos={[] as never} />);
        expect(screen.queryByRole("link", { name: "この写真を開く" })).toBeNull();
    });
});

/**
 * ── その場で拡大（モック⑧・2026-09-22）──────────────────
 *
 * **2つ目のビューアを作らない**（`GalleryModal` を使い回す）。
 * ここで見たいのは「頼み方」と「開けなかったときに黙らないこと」。
 */
/**
 * 2026-10-31 束 2: 「この撮影地の写真」は iOS と同じ**横に流す帯**（`spot-photo-strip`）。
 * 帯の写真は全部この画面の写真なので、以前の「知らない写真なら false」（格子の約束）の筋は無くなった
 */
const strip = () => screen.getByTestId("spot-photo-strip");
const stripLink = (id: string) => strip().querySelector(`a[data-photo-id="${id}"]`) as HTMLAnchorElement;

describe("観光スポット詳細: その場で拡大", () => {
    it("帯の写真を押すと遷移を止めてその場で開く（`href` は写真ページのまま）", async () => {
        render(<SpotPageClient {...base} />);
        const link = stripLink("p2");
        expect(link.getAttribute("href")).toContain("p2");
        const ev = new MouseEvent("click", { bubbles: true, cancelable: true });
        fireEvent(link, ev);
        expect(ev.defaultPrevented).toBe(true);
        expect((await screen.findByTestId("modal")).getAttribute("data-current")).toBe("p2");
    });

    it("最初はビューアを描かない", () => {
        render(<SpotPageClient {...base} />);
        expect(screen.queryByTestId("modal")).toBeNull();
    });

    // **ビューアは後ろへ回してある**（`next/dynamic`）ので、押してすぐには
    // 描かれない。`findBy*` で待つ——同期で見ると、読み込みの速さに
    // 結果が左右されるテストになる
    it("押した写真でビューアが開き、閉じると消える", async () => {
        render(<SpotPageClient {...base} />);
        fireEvent.click(stripLink("p2"));
        expect((await screen.findByTestId("modal")).getAttribute("data-current")).toBe("p2");
        fireEvent.click(screen.getByRole("button", { name: "閉じる" }));
        expect(screen.queryByTestId("modal")).toBeNull();
    });

    it("ビューアの送りは端で折り返す", async () => {
        render(<SpotPageClient {...base} />);
        fireEvent.click(stripLink("p1"));
        await screen.findByTestId("modal");
        fireEvent.click(screen.getByRole("button", { name: "前へ" }));
        expect(screen.getByTestId("modal").getAttribute("data-current")).toBe("p2");
        fireEvent.click(screen.getByRole("button", { name: "次へ" }));
        expect(screen.getByTestId("modal").getAttribute("data-current")).toBe("p1");
    });

    /**
     * 🔴 **端末の「戻る」でビューアが閉じる**（ページごと離脱しない）。
     *
     * `/location/*` は検索の着地点。積まないまま開くと、戻るで
     * **サイトの外**（前に見ていた別のサイト）へ出る。
     * 履歴の作法そのものは `useViewerHistory.test.ts` が見る。ここで見るのは
     * **この画面がそれを使っているか**。
     */
    it("戻るでビューアが閉じる（ページごと離脱しない）", async () => {
        render(<SpotPageClient {...base} />);
        fireEvent.click(stripLink("p1"));
        expect(await screen.findByTestId("modal")).toBeTruthy();
        fireEvent(window, new PopStateEvent("popstate"));
        expect(screen.queryByTestId("modal"), "戻るで閉じていない＝ページごと離脱する").toBeNull();
    });

    it("新しいタブで開く操作は止めない", () => {
        render(<SpotPageClient {...base} />);
        const ev = new MouseEvent("click", { bubbles: true, cancelable: true, metaKey: true });
        fireEvent(stripLink("p1"), ev);
        expect(ev.defaultPrevented).toBe(false);
        expect(screen.queryByTestId("modal")).toBeNull();
    });
});

/**
 * ── 地図に寄せる・周辺のスポットのカード（モック⑥⑨・2026-09-22）───
 *
 * ⚠️ **コミット済みの `app/data/photos.json` は座標を1件も持たない**
 * （30枚とも）。だから本番で見える姿は**手元のビルドでは出ない**
 * ——ここが唯一「出る側」を固定している場所になる。
 */
describe("観光スポット詳細: 地図と周辺のスポット", () => {
    const coords = { lat: 35.4234, lng: 138.8765, approx: true };

    // **地図タブは `hidden` で隠れている**（3つとも DOM に残す設計なので、
    // 読み上げの木からは外れる）。既存の地図タブのテストと同じく id で取る
    it("「地図で見る」はこの場所に寄せて開く（#ズーム/緯度/経度）", () => {
        render(<SpotPageClient {...base} coords={coords} />);
        const link = screen.getByRole("link", { name: "地図で見る" });
        // ズームは PHOTO_LINK_ZOOM（12）。座標は小数4桁（約11m）まで
        expect(link.getAttribute("href")).toBe("/map#12/35.4234/138.8765");
    });

    // **座標が無ければ寄せようがない。** 出すのは素の /map で、
    // 「位置がまだありません」と言い切る側の文面が出る
    it("座標が無ければハッシュを付けない", () => {
        render(<SpotPageClient {...base} coords={null} />);
        const link = screen.getByRole("link", { name: "撮影地マップを開く" });
        expect(link.getAttribute("href")).toBe("/map");
    });

    it("周辺のスポットのカードに、そのスポットの1枚が出る", () => {
        const nearby = [{
            label: "山中湖", count: 2, path: "/location/y", km: 0.8, approx: false,
            cover: { id: "n1", src: "https://x/uploads/n1.jpg", title: "湖", location: "山中湖" },
        }] as never;
        render(<SpotPageClient {...base} nearby={nearby} />);
        const list = screen.getByRole("heading", { name: "近くの撮影地" }).closest("section")!;
        expect(within(list).getAllByRole("img").length).toBe(1);
    });

    // **代わりの絵を置かない。** 「写真がある場所」のカードで、持って
    // いない絵を見せることになる
    it("絵を持たないスポットのカードには、絵の枠ごと出さない", () => {
        const nearby = [{ label: "山中湖", count: 2, path: "/location/y", km: 0.8, approx: false, cover: null }] as never;
        render(<SpotPageClient {...base} nearby={nearby} />);
        const list = screen.getByRole("heading", { name: "近くの撮影地" }).closest("section")!;
        expect(within(list).queryAllByRole("img").length).toBe(0);
        // 名前・距離・枚数は出る（カードそのものは消さない）
        expect(list.textContent).toContain("山中湖");
        expect(list.textContent).toContain("0.8km");
        expect(list.textContent).toContain("2枚");
    });

    // **評価と♡は出さない**（評価の仕組みが無く、「行きたい」は本人しか
    // 読めない＝公開の集計が無い）。モック⑨には在るが、実データが無い
    it("カードに評価も「行きたい」も出さない", () => {
        const nearby = [{ label: "山中湖", count: 2, path: "/location/y", km: 0.8, approx: false, cover: null }] as never;
        render(<SpotPageClient {...base} nearby={nearby} />);
        const list = screen.getByRole("heading", { name: "近くの撮影地" }).closest("section")!;
        expect(list.textContent).not.toMatch(/★|☆|4\.\d|評価/);
        expect(within(list).queryByRole("button")).toBeNull();
    });
});

/**
 * ── ふりがなと概要（モック③⑤・`content/spot-master.json`）─────
 *
 * **owner が書くまで空。** だからいちばん多い姿は「両方 null」で、
 * そのとき**枠ごと出ない**ことがこの節の主眼。
 */
describe("観光スポット詳細: ふりがなと概要", () => {
    // **「空の行を描く」も出さないうちに入る。** 中身で見ると、
    // `{reading !== undefined && …}` のような変異が**空の `<p>` を描いても
    // 素通りする**（実測でそうなった）。印で見れば、描いた時点で落ちる
    it("書かれていなければ、ふりがなの行を出さない", () => {
        render(<SpotPageClient {...base} />);
        expect(screen.queryByTestId("spot-reading")).toBeNull();
    });

    it("書かれていれば、見出しの下にふりがなが出る", () => {
        render(<SpotPageClient {...base} reading="たかやじんじゃ" />);
        const h1 = screen.getByRole("heading", { level: 1 });
        expect(h1.nextElementSibling).toBe(screen.getByTestId("spot-reading"));
        expect(screen.getByTestId("spot-reading").textContent).toBe("たかやじんじゃ");
    });

    it("概要は、書かれていれば本文に出る", () => {
        render(<SpotPageClient {...base} summary="雲海に浮かぶ鳥居。" />);
        expect(screen.getByTestId("spot-summary").textContent).toBe("雲海に浮かぶ鳥居。");
    });

    // **「空の段落を描く」も出したうちに入る。** 中身で見ると、
    // `{summary !== undefined && …}` の変異が素通りする（実測）
    it("概要が無ければ、その枠ごと出さない（定型文で埋めない）", () => {
        const { container } = render(<SpotPageClient {...base} />);
        expect(screen.queryByTestId("spot-summary")).toBeNull();
        // 既にある説明文（`collectionCopy`）は出る
        expect(container.textContent).toContain(base.description);
    });

    // 🔴 **台帳の値を見出しや説明文に混ぜない。** 混ぜると `<title>` と
    // `<meta name=description>` が 14ページぶん動く（URL は変わらなくても
    // 検索結果の見え方が変わる＝「SEO を壊さない」と言えなくなる）
    it("ふりがなも概要も、見出しと説明文には混ざらない", () => {
        render(<SpotPageClient {...base} reading="たかやじんじゃ" summary="雲海に浮かぶ鳥居。" />);
        expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(base.heading);
        const { container } = render(<SpotPageClient {...base} reading="X" summary="Y" />);
        const paras = [...container.querySelectorAll("p")].map((p) => p.textContent);
        // 説明文の段落は**そのまま**（読みや概要を足した文になっていない）
        expect(paras).toContain(base.description);
    });
});

/**
 * ── ヒーローと格子の関係（レビューの指摘3・4）─────────────
 */
describe("観光スポット詳細: ヒーローと格子", () => {
    // **格子は折り返しのずっと下**（実測 y=1064 / 画面 844・390px）。
    // 既定の8枚 `priority` は、画面に出ていない写真で LCP と帯域を奪い合う
    it("帯の写真は先読みしない（遅延読み込み）", () => {
        render(<SpotPageClient {...base} photos={[{ id: "p1", src: "https://x/uploads/p1.jpg" }, { id: "p2", src: "https://x/uploads/p2.jpg" }] as never} />);
        const imgs = Array.from(strip().querySelectorAll("img"));
        expect(imgs).toHaveLength(2);
        for (const img of imgs) {
            expect(img.getAttribute("data-priority")).toBe("false");
            expect(img.getAttribute("data-sizes")).toBe(SPOT_PAIR_SIZES);
        }
    });

    // **同じ画面で同じ写真の振る舞いを2通りにしない。**
    // ヒーローも格子と同じく「その場で拡大」
    it("代表画像を押すと、遷移せずその場で開く", async () => {
        render(<SpotPageClient {...base} />);
        const hero = screen.getByRole("link", { name: "この写真を開く" });
        const ev = new MouseEvent("click", { bubbles: true, cancelable: true });
        fireEvent(hero, ev);
        expect(ev.defaultPrevented, "遷移を止めていない＝その場で開いていない").toBe(true);
        expect((await screen.findByTestId("modal")).getAttribute("data-current")).toBe("p1");
    });

    // 🔴 **`href` は残す。** 消すと検索に載っているこのページから
    // 写真の個別ページへの内部リンクが1本減る
    it("代表画像の `href` は写真ページのまま", () => {
        render(<SpotPageClient {...base} />);
        expect(screen.getByRole("link", { name: "この写真を開く" }).getAttribute("href")).toContain("p1");
    });
});

/** 2026-12-26 の板（Collections_location）の形。どれも直しを戻すと落ちる */
describe("撮影地の頁の形", () => {
    const area = (label: string) => ({ label, count: 5, path: `/location/${label}` });

    it("題の文はそのまま、先頭の地域だけ小さい行に分けて広い撮影地へのリンクにする", () => {
        render(<SpotPageClient {...base} name="山口県 長門市 元乃隅神社" heading="山口県 長門市 元乃隅神社の写真"
            broader={[area("山口県"), area("山口県 長門市"), area("日本")]} />);
        const h1 = screen.getByRole("heading", { level: 1 });
        expect(h1.textContent).toBe("山口県 長門市 元乃隅神社の写真");
        expect(within(h1).getAllByRole("link").map((a) => [a.textContent, a.getAttribute("href")]))
            .toEqual([["山口県", "/location/山口県"], ["長門市", "/location/山口県 長門市"]]);
        // 題に出てこない広い撮影地だけ、題の下のピンの行に出す
        const line = screen.getByTestId("spot-place-line");
        expect(within(line).getAllByRole("link").map((a) => a.textContent)).toEqual(["日本"]);
        expect(line.textContent).not.toMatch(/[・·]/);
    });

    it("広い撮影地の頁が無い地域は、リンクにせず字だけ", () => {
        render(<SpotPageClient {...base} name="香川県 観音寺市 高屋神社" heading="香川県 観音寺市 高屋神社の写真" />);
        const h1 = screen.getByRole("heading", { level: 1 });
        expect(h1.textContent).toBe("香川県 観音寺市 高屋神社の写真");
        expect(within(h1).queryByRole("link")).toBeNull();
    });

    it("主の操作は「行きたい場所に入れる」1つ（白）、下に「地図で見る」「共有する」（線）", () => {
        render(<SpotPageClient {...base} coords={{ lat: 48.86, lng: 2.34, approx: false }} />);
        const box = screen.getByTestId("spot-actions");
        const items = [...box.querySelectorAll("a, button")];
        expect(items.map((el) => el.textContent)).toEqual(["行きたい場所に入れる", "地図で見る", "共有する"]);
        expect(items.filter((el) => el.className.includes("bg-primary"))).toHaveLength(1);
    });

    it("位置が無ければ「地図で見る」を出さず、共有だけ", () => {
        render(<SpotPageClient {...base} />);
        expect(screen.queryByRole("link", { name: "地図で見る" })).toBeNull();
        expect(screen.getByRole("button", { name: "共有する" })).toBeTruthy();
    });

    it("節の並びは、写真 → 説明 → 観光スポット → 近く → ほかの撮影地。見出しの大きさは1種類", () => {
        render(<SpotPageClient {...base} related={[{ label: "香川県 観音寺市 高屋神社", count: 3, path: "/location/t" }]}
            guides={[{ slug: "a", name: "A", region: null, cover: null, stage: "published" } as never]}
            nearby={[{ label: "山中湖", count: 2, path: "/location/y", km: 0.8, approx: false, cover: null }]} />);
        const h2 = screen.getAllByRole("heading", { level: 2 });
        expect(h2.map((h) => h.textContent)).toEqual([
            "この撮影地の写真2枚", "この撮影地について", "この撮影地にある観光スポット", "近くの撮影地", "ほかの撮影地"]);
        for (const h of h2) expect(h.style.fontSize).toBe("22px");
        // チップは名前と地域に分ける。行き先は変えない
        const chip = screen.getByRole("link", { name: /高屋神社/ });
        expect(chip.textContent).toBe("高屋神社香川県 観音寺市3");
        expect(chip.getAttribute("href")).toBe("/location/t");
        expect(chip.style.minHeight).toBe("36px");
    });

    it("「中にある撮影地」のチップは、今の頁の地域を繰り返さない", () => {
        render(<SpotPageClient {...base} name="山口県" heading="山口県の写真" narrower={[{ label: "山口県 長門市 元乃隅神社", count: 5, path: "/location/m" }]} />);
        expect(screen.getByRole("link", { name: /元乃隅神社/ }).textContent).toBe("元乃隅神社長門市5");
    });

    it("写真が1枚の頁は、同じ写真を並べる区画を出さない。2枚は半分ずつ、3枚からは高さをそろえた帯。どちらも切り抜かない", () => {
        const P = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `p${i}`, src: "https://x/a.jpg", width: 3000, height: 2000 })) as never;
        const one = render(<SpotPageClient {...base} photos={P(1)} />);
        expect(screen.queryByTestId("spot-photo-strip")).toBeNull();
        expect(document.querySelector('a[href*="p0"]')).toBeTruthy();
        one.unmount();
        const two = render(<SpotPageClient {...base} photos={P(2)} />);
        expect((strip().querySelector("a > span") as HTMLElement).style.aspectRatio).toMatch(/^1\.5\b/);
        two.unmount();
        render(<SpotPageClient {...base} photos={P(3)} />);
        expect((strip().querySelector("a > span") as HTMLElement).style.aspectRatio).toMatch(/^1\.5\b/);
        expect((strip().querySelector("li") as HTMLElement).className).toContain("w-[calc(148px*var(--f))]");
        expect(strip().querySelector("img")!.getAttribute("data-sizes")).toBe(spotStripSizes(1.5));
    });
});

/**
 * **帯のリンクと絵の数**（2026-10-31 束 2 の確かめ）。リンクは写真の数だけ・絵は最初の 60 枚だけ
 */
describe("撮影地の頁: 帯のリンクと絵の数", () => {
    it("写真が3枚以上でも、写真ページへのリンク（/photo/）は写真の数と同じ", async () => {
        const { default: index } = await import("@/app/data/photo-index.json");
        const ids = (index as { photoIds: string[] }).photoIds.slice(0, 5);
        render(<SpotPageClient {...base} photos={ids.map((id) => ({ id, src: `https://x/uploads/${id}.jpg` })) as never} />);
        const links = screen.getByTestId("spot-photo-strip").querySelectorAll('a[href^="/photo/"]');
        expect(links).toHaveLength(5);
    });

    it("61 枚以上でもリンクは全部出し、絵は最初の 60 枚だけ読む（監視できる環境）", () => {
        const io = vi.fn(function (this: unknown) { return { observe: vi.fn(), unobserve: vi.fn(), disconnect: vi.fn(), takeRecords: () => [] }; });
        vi.stubGlobal("IntersectionObserver", io);
        try {
            const many = Array.from({ length: 65 }, (_, i) => ({ id: `m${i}`, src: `https://x/uploads/m${i}.jpg` }));
            render(<SpotPageClient {...base} photos={many as never} />);
            const strip = screen.getByTestId("spot-photo-strip");
            expect(strip.querySelectorAll("a[data-photo-id]")).toHaveLength(65);
            expect(strip.querySelectorAll("img")).toHaveLength(60);
            // 絵の無い札もリンクの名前を持つ
            expect(strip.querySelectorAll("a[data-photo-id]")[64].textContent).not.toBe("");
            expect(io).toHaveBeenCalled();
        } finally {
            vi.unstubAllGlobals();
        }
    });
});

describe("観光スポット詳細: 写真を開く動き", () => {
    const rect = { top: 100, left: 10, width: 118, height: 157, right: 128, bottom: 257, x: 10, y: 100, toJSON: () => ({}) } as DOMRect;
    afterEach(() => {
        delete (document as unknown as { startViewTransition?: unknown }).startViewTransition;
        (window as unknown as { matchMedia?: unknown }).matchMedia = undefined;
        vi.restoreAllMocks();
        resetPhotoZoomState();
    });

    it("大きい1枚と写真の帯の写真を PhotoZoomSource で包む（写真の印を持つ）", () => {
        render(<SpotPageClient {...base} />);
        const strip = screen.getByTestId("spot-photo-strip");
        expect(Array.from(strip.querySelectorAll("[data-photo-zoom-source]")).map((e) => e.getAttribute("data-photo-zoom-source"))).toEqual(["p1", "p2"]);
        const hero = screen.getByTestId("spot-carousel").querySelector("[data-photo-zoom-source]");
        expect(hero?.getAttribute("data-photo-zoom-source")).toBe("p1");
    });

    it("帯の写真を押すと、startViewTransition の中で窓が開く", async () => {
        const calls: Array<() => unknown> = [];
        (document as unknown as { startViewTransition: (u: () => unknown) => unknown }).startViewTransition = (u) => {
            calls.push(u);
            return { finished: Promise.resolve() };
        };
        window.matchMedia = ((q: string) => ({ matches: false, media: q, addEventListener: () => {}, removeEventListener: () => {} })) as unknown as typeof window.matchMedia;
        vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue(rect);
        render(<SpotPageClient {...base} />);
        const link = screen.getByTestId("spot-photo-strip").querySelectorAll("a")[1];
        act(() => { fireEvent.click(link); });
        expect(calls).toHaveLength(1);
        expect(screen.queryByTestId("modal")).toBeNull();          // 今の画面を写してから開く
        // 更新（窓の写真を待つところまで）が終わるのを待つ。待たないと、試験のあとに続きが走る
        await act(async () => { await calls[0](); });
        expect(screen.getByTestId("modal").getAttribute("data-current")).toBe("p2");
    });
});
