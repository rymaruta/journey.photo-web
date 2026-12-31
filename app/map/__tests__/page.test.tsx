// @vitest-environment jsdom
// ↑ happy-dom では結果が変わる（原因は未調査。2026-09-30 の切り替えで落ちたもの）。DOM のテストの既定は happy-dom（vitest.config.ts）
import React from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, within, act, fireEvent } from "@testing-library/react";
import type { Photo } from "@/lib/data/photos";
import { ROUTES } from "@/lib/routes";
import { resetReturnStateForTest } from "@/lib/utils/returnState";

// 撮影地マップ（/map）。地図そのもの（Apple の地図・予備の MapLibre）は jsdom で描けないので
// 差し替え、**何を地図に渡したか**と、地図の外側の文言・一覧を見る。

const photosState = vi.hoisted(() => ({ current: [] as Photo[], loaded: true, failed: false }));
vi.mock("../../../lib/hooks/usePhotos", () => ({
    usePhotos: () => ({ loaded: photosState.loaded, failed: photosState.failed, photos: photosState.current, retry: vi.fn() }),
}));
vi.mock("../../i18n/context", () => ({
    useLocale: () => ({ locale: "ja", labels: {} }),
}));
// 地図に渡った写真の ID を並べるだけの偽物
const mapProps = vi.hoisted(() => ({
    last: null as null | { ids: string[] },
    select: null as null | ((s: unknown) => void),
    searchArea: null as null | ((b: unknown) => void),
    /** 「現在地」を使ったことにする口 */
    located: null as null | (() => void),
    viewport: null as null | ((v: unknown) => void),
    areaActive: false,
    areaLabel: "",
    /** 地図を作れなかったことにする口 */
    failedChange: null as null | ((failed: boolean) => void),
    sheetOpen: false,
    spotSlugs: [] as string[],
    /** 地図に渡したスポットの配列そのもの（同じ配列か＝描き直さないかを見る） */
    spotsArray: null as unknown,
    selectSpot: null as null | ((slug: string) => void),
    selectedSpotSlug: null as string | null,
}));
vi.mock("../../components/PhotoMap", async (importOriginal) => {
    const real = await importOriginal<typeof import("../../components/PhotoMap")>();
    return {
        ...real,
        default: ({ photos, onSelect, onSearchArea, areaActive, sheetOpen, spots, onSelectSpot, selectedSpotSlug, onLocated, areaLabel, bottomAction, onViewportChange, onFailedChange }: {
            photos: readonly Photo[]; onSelect?: (s: unknown) => void;
            onSearchArea?: (b: unknown) => void; areaActive?: boolean; sheetOpen?: boolean;
            spots?: readonly { slug: string }[]; onSelectSpot?: (slug: string) => void;
            selectedSpotSlug?: string | null; onLocated?: () => void;
            areaLabel?: string; bottomAction?: React.ReactNode; onViewportChange?: (v: unknown) => void; onFailedChange?: (failed: boolean) => void;
        }) => {
            mapProps.last = { ids: photos.map((p) => p.id) };
            // ピンを押したことにする口（本物の地図は jsdom で描けない）
            mapProps.select = onSelect ?? null;
            mapProps.searchArea = onSearchArea ?? null;
            mapProps.located = onLocated ?? null;
            mapProps.areaActive = !!areaActive;
            mapProps.areaLabel = areaLabel ?? "";
            mapProps.viewport = onViewportChange ?? null;
            mapProps.failedChange = onFailedChange ?? null;
            mapProps.sheetOpen = !!sheetOpen;
            mapProps.spotSlugs = (spots ?? []).map((sp) => sp.slug);
            mapProps.spotsArray = spots;
            mapProps.selectSpot = onSelectSpot ?? null;
            mapProps.selectedSpotSlug = selectedSpotSlug ?? null;
            return <div data-testid="photo-map">map:{photos.length}{bottomAction}</div>;
        },
    };
});

/**
 * 公式撮影地ガイドの台帳は差し替える。
 *
 * `content/spots.json` はいま空（人が書く棚）。実データに寄りかかると、
 * 台帳に1件入った日に**この判定が別のことを見る**。
 */
const ledger = vi.hoisted(() => ({
    pins: [] as Array<{
        slug: string; name: string; region: string; lat: number; lng: number;
        draft?: true;
    }>,
}));
vi.mock("../../../lib/data/spotLink", () => ({ spotPins: () => ledger.pins }));
/** 印のファイル（`useSpotPins`）。ふだんは全部届いている。`waiting` と `failed` は届く前と読めなかったとき */
const pinsState = vi.hoisted(() => ({ waiting: false, failed: false, short: 0, retry: vi.fn() }));
vi.mock("../../../lib/hooks/useSpotPins", () => ({
    useSpotPins: () => ({ pins: pinsState.waiting || pinsState.failed ? null : pinsState.short ? ledger.pins.slice(pinsState.short) : ledger.pins, failed: pinsState.failed, retry: pinsState.retry }),
}));

// `SaveSpotButton`（シートの「行きたい」）が読むもの
const authState = vi.hoisted(() => ({ isAuthenticated: true, loading: false }));
vi.mock("../../auth/context", () => ({ useAuth: () => authState }));
const userFetch = vi.hoisted(() => vi.fn());
vi.mock("../../../lib/utils/api", () => ({ userFetch }));
vi.mock("../../../lib/hooks/useToast", () => ({ useToast: () => ({ showToast: vi.fn() }) }));

const MapPage = (await import("../page")).default;

/** PC の幅にする（既定はスマホの形）。後始末は `afterEach` */
const goWide = () => vi.stubGlobal("matchMedia", (media: string) => ({ media, matches: true, addEventListener: () => {}, removeEventListener: () => {} }));
afterEach(() => { vi.unstubAllGlobals(); });

const base = (id: string, extra: Partial<Photo> = {}): Photo => ({
    id, src: `https://cdn/${id}.jpg`, userId: "u1", title: { ja: id }, location: `場所${id}`,
    published: true, createdAt: "2026-01-01T00:00:00.000Z", ...extra,
});

beforeEach(() => {
    photosState.current = [];
    photosState.loaded = true;
    photosState.failed = false;
    mapProps.last = null;
    mapProps.select = null;
    mapProps.searchArea = null;
    mapProps.areaActive = false;
    mapProps.sheetOpen = false;
    mapProps.spotSlugs = [];
    mapProps.selectSpot = null;
    mapProps.selectedSpotSlug = null;
    ledger.pins = [];
    pinsState.waiting = false;
    pinsState.failed = false;
    pinsState.short = 0;
    authState.isAuthenticated = true;
    authState.loading = false;
    userFetch.mockReset();
    userFetch.mockResolvedValue({ ok: true, json: async () => ({ slugs: [] }) });
});

describe("/map の印が届く前と、読めなかったとき", () => {
    const many = Array.from({ length: 40 }, (_, i) => ({ slug: `s${i}`, name: `場所${i}`, region: "", lat: 35, lng: 135 }));

    it("届く前から、地図の枠、全部の数、最初の30行を出す。印はまだ渡さない", () => {
        ledger.pins = many;
        pinsState.waiting = true;
        render(<MapPage />);
        expect(screen.getByTestId("photo-map")).toBeInTheDocument();
        expect(mapProps.spotSlugs).toEqual([]);
        expect(screen.getByTestId("map-count")).toHaveTextContent("観光スポット 40か所");
        expect(screen.getAllByTestId("map-spot-row")).toHaveLength(30);
    });

    it("HTML と印の版がずれても、絞っていないのに「N か所中」と言わない", () => {
        ledger.pins = many;
        pinsState.short = 2;
        render(<MapPage />);
        expect(screen.getByTestId("map-count")).toHaveTextContent("観光スポット 38か所");
        expect(screen.getByTestId("map-count")).not.toHaveTextContent("か所中");
    });

    it("届く前に探しても「条件に合うものが無い」とは言わない", async () => {
        ledger.pins = many;
        pinsState.waiting = true;
        render(<MapPage />);
        fireEvent.change(screen.getByTestId("map-search-input"), { target: { value: "無い名前" } });
        await screen.findByTestId("map-spot-searching");
        expect(screen.queryByText("条件に合う観光スポットがありません")).toBeNull();
    });

    it("読めなければそう言い、「もう一度」で取り直す。最初の行は残す", () => {
        ledger.pins = many;
        pinsState.failed = true;
        render(<MapPage />);
        expect(screen.getByTestId("map-count")).toHaveTextContent("観光スポットの印を読み込めませんでした");
        expect(screen.getAllByTestId("map-spot-row")).toHaveLength(30);
        fireEvent.click(screen.getByTestId("map-photos-retry"));
        expect(pinsState.retry).toHaveBeenCalled();
    });
});

describe("/map", () => {
    it("地図に出せる物が無ければ「まだ」と言い、地図は描かない。写真を投稿する行き先を出す", () => {
        photosState.current = [base("a"), base("b")];   // 地名はあるが座標が無い
        render(<MapPage />);
        expect(screen.getByText("まだ地図に出せる写真がありません")).toBeInTheDocument();
        expect(screen.queryByTestId("photo-map"), "0枚なのに地図を描いている").toBeNull();
        expect(screen.getByRole("link", { name: "写真を投稿する" })).toHaveAttribute("href", ROUTES.UPLOAD);
        // 写真の編集から場所を選べることも伝える
        expect(screen.getByText(/「地図に出す位置」を選ぶと/)).toBeInTheDocument();
    });

    // 手元の断面に座標が無いだけで、API の一覧には有ることがある（実測: 4秒の
    // 回線で「0枚・まだありません」が出たあと 18枚に変わった）
    it("一覧がまだ届いていなければ「読み込んでいます」と言い、「まだありません」とも「0枚」とも言わない", () => {
        photosState.loaded = false;
        render(<MapPage />);
        expect(screen.getByTestId("map-count").textContent).toBe("場所を読み込んでいます");
        expect(screen.getByText("地図を読み込んでいます").getAttribute("aria-busy")).toBe("true");
        expect(screen.queryByText("まだ地図に出せる写真がありません")).toBeNull();
        expect(screen.queryByTestId("photo-map")).toBeNull();
    });

    it("届いていなくても、手元の断面に座標があれば地図を出す", () => {
        photosState.loaded = false;
        photosState.current = [base("a", { coords: { lat: 35.68, lng: 139.77 } })];
        render(<MapPage />);
        expect(screen.getByTestId("photo-map")).toBeInTheDocument();
        expect(screen.getByTestId("map-count").textContent).toBe("写真 1枚");
    });

    it("取りに行って駄目だったなら、そう言う（「まだ」でも「読み込んでいます」でもなく）", () => {
        photosState.loaded = false;
        photosState.failed = true;
        render(<MapPage />);
        expect(screen.getByText("場所を読み込めませんでした").closest("[aria-busy=true]")).toBeNull();
        expect(screen.queryByText(/読み込んでいます/)).toBeNull();
        expect(screen.queryByText("まだ地図に出せる写真がありません")).toBeNull();
        // その場で読み直せる
        expect(screen.getByRole("button", { name: "もう一度読み込む" })).toBeInTheDocument();
    });

    it("写真だけ読めなかったら、観光スポットの地図はそのままにして、写真を読み直すボタンを出す", () => {
        photosState.loaded = false;
        photosState.failed = true;
        ledger.pins = [{ slug: "takaya-jinja", name: "高屋神社", region: "香川県", lat: 34.1, lng: 133.6 }];
        render(<MapPage />);
        expect(screen.getByTestId("photo-map")).toBeInTheDocument();
        expect(screen.getByTestId("map-count").textContent).toBe("観光スポット 1か所写真を読み込めませんでした");
        expect(screen.getByTestId("map-photos-retry")).toBeInTheDocument();
    });

    it("座標を持つ公開写真だけを地図に渡す（非公開・座標なし・NaN は外す）", () => {
        photosState.current = [
            base("a", { coords: { lat: 35.68, lng: 139.77 } }),
            base("b", { coords: { lat: 48.86, lng: 2.35 }, published: false }),     // 非公開
            base("c"),                                                              // 座標なし
            base("d", { coords: { lat: Number.NaN, lng: 2 } }),                     // 読めない座標
            base("e", { coords: { lat: 51.51, lng: -0.13 }, geoApprox: true }),
        ];
        render(<MapPage />);
        expect(mapProps.last?.ids).toEqual(["a", "e"]);
        expect(screen.getByTestId("map-count").textContent).toBe("写真 2枚");
    });

    it("地名から引いた座標が混じるときだけ、その枚数を注記する", () => {
        photosState.current = [
            base("a", { coords: { lat: 35.68, lng: 139.77 } }),
            base("e", { coords: { lat: 51.51, lng: -0.13 }, geoApprox: true }),
        ];
        render(<MapPage />);
        expect(screen.getByTestId("map-approx-note-wide").textContent).toContain("写真1枚は、地名から決めた場所に置いています。");
    });

    it("全部が正確な座標なら、おおよその注記は出さない", () => {
        photosState.current = [base("a", { coords: { lat: 35.68, lng: 139.77 } })];
        render(<MapPage />);
        expect(screen.getByTestId("map-approx-note-wide").textContent, "0枚なのに注記が出ている").toBe("ピンの位置は、約1km単位のおおよその場所です。");
    });

    // 地図を操作できない環境（読み上げ・キーボード）向け。地図と同じ写真へ辿れる。
    // **`sr-only` の一覧はこの見える一覧に置き換えた**（2026-09-22）。両方置くと
    // 同じリンクが2組 DOM に並び、片方だけ直す事故が起きる
    it("地図上の写真と同じ集合を、リンクの一覧としても出す", () => {
        photosState.current = [
            base("a", { coords: { lat: 35.68, lng: 139.77 } }),
            base("b", { coords: { lat: 48.86, lng: 2.35 }, published: false }),
            base("c", { coords: { lat: 51.51, lng: -0.13 } }),
        ];
        render(<MapPage />);
        const list = screen.getByRole("list", { name: "地図上の写真", hidden: true });
        const links = within(list).getAllByRole("link", { hidden: true });
        // `ROUTES.PHOTO` はビルド済みの写真だけ `/photo/<id>` にし、それ以外は
        // `/?photo=<id>`（モーダル）へ回す。ここではその規則に従う
        expect(links.map((a) => a.getAttribute("href"))).toEqual([ROUTES.PHOTO("a"), ROUTES.PHOTO("c")]);
        // 行の主役は撮影地（地図の一覧なので、探しているのは場所）
        expect(within(list).getByText("場所a")).toBeInTheDocument();
        expect(within(list).getByText("場所c")).toBeInTheDocument();
    });

    // 絞り込み（①のチップと検索欄）。規則そのものは `lib/utils/mapFilter.ts` の
    // 純関数が見る。ここは**画面が繋がっているか**だけ
    it("チップは、いま地図に在るカテゴリだけを出す（決め打ちで並べない）", () => {
        photosState.current = [
            base("a", { coords: { lat: 35.68, lng: 139.77 }, category: "風景" }),
            base("b", { coords: { lat: 48.86, lng: 2.35 }, category: "建物" }),
            base("c", { coords: { lat: 51.51, lng: -0.13 }, category: "建築" }),
        ];
        render(<MapPage />);
        const chips = within(screen.getByTestId("map-category-chips")).getAllByRole("switch");
        // 「建物」と「建築」は同じ `architecture` に畳まれる（集約ページと同じ物差し）
        expect(chips.map((b) => b.textContent)).toEqual(["すべて", "建築", "風景"]);
        // モックの絵にある「グルメ」「街並み」は実データに無いので出さない
        expect(screen.queryByText("グルメ")).toBeNull();
    });

    it("チップを押すと、そのカテゴリだけが地図に渡る（押し直すと外れる）", () => {
        photosState.current = [
            base("a", { coords: { lat: 35.68, lng: 139.77 }, category: "風景" }),
            base("b", { coords: { lat: 48.86, lng: 2.35 }, category: "建築" }),
        ];
        render(<MapPage />);
        const chip = screen.getByRole("switch", { name: "建築" });
        fireEvent.click(chip);
        expect(mapProps.last?.ids).toEqual(["b"]);
        expect(chip).toHaveAttribute("aria-checked", "true");
        // **絞っているときは分数で出す**（「写真 1枚」だと
        // サイト全体で1枚しか位置情報を持っていないと読める）
        expect(screen.getByTestId("map-count").textContent).toBe("写真 2枚中 1枚");

        fireEvent.click(chip);
        expect(mapProps.last?.ids).toEqual(["a", "b"]);
    });

    /**
     * **撮影地が無い写真では、リンクの文字が id になっていた。**
     *
     * GPS 付きの写真を上げると座標だけ入り、撮影地は空のまま（実データも
     * 30枚中13枚が空）。読み上げは36文字の UUID を読み上げることになる。
     */
    it("撮影地が無ければ題を出す（id を読み上げさせない）", () => {
        photosState.current = [
            base("11111111-2222-3333-4444-555555555555", {
                coords: { lat: 35.68, lng: 139.77 }, location: undefined, title: { ja: "夜明けの港" },
            }),
        ];
        render(<MapPage />);
        const list = screen.getByRole("list", { name: "地図上の写真", hidden: true });
        const link = within(list).getAllByRole("link", { hidden: true })[0];
        expect(link.textContent, "id がそのまま出ている").toBe("夜明けの港");
    });

    /**
     * **空白だけの撮影地は「無い」と同じに扱う。** `||` だけだと真になり、
     * リンクの文字が空＝**名前の無いリンク**になる（読み上げは URL を
     * 読み始めるので、id が出るより悪い）。
     */
    it("撮影地が空白だけなら題を出す（名前の無いリンクを作らない）", () => {
        photosState.current = [
            base("11111111-2222-3333-4444-555555555555", {
                coords: { lat: 35.68, lng: 139.77 }, location: "   ", title: { ja: "夜明けの港" },
            }),
        ];
        render(<MapPage />);
        const list = screen.getByRole("list", { name: "地図上の写真", hidden: true });
        const link = within(list).getAllByRole("link", { hidden: true })[0];
        expect(link.textContent?.trim(), "リンクの文字が空").not.toBe("");
        expect(link.textContent).toBe("夜明けの港");
    });

    it("撮影地も題も無ければ「写真」と出す", () => {
        photosState.current = [
            base("11111111-2222-3333-4444-555555555555", {
                coords: { lat: 35.68, lng: 139.77 }, location: undefined, title: undefined,
            }),
        ];
        render(<MapPage />);
        const list = screen.getByRole("list", { name: "地図上の写真", hidden: true });
        expect(within(list).getAllByRole("link", { hidden: true })[0].textContent).toBe("写真");
    });

    // ④「このエリアを検索」。範囲の判定そのものは `lib/utils/mapFilter.ts` の
    // 純関数が見る。ここは画面が繋がっているか
    describe("このエリアを検索", () => {
        const spread = [
            base("near", { coords: { lat: 35.5, lng: 139.5 } }),
            base("far", { coords: { lat: 10, lng: 10 } }),
        ];

        it("範囲を決めると、その中の写真だけが地図と一覧に残る", () => {
            photosState.current = spread;
            render(<MapPage />);
            act(() => { mapProps.searchArea?.({ south: 35, west: 139, north: 36, east: 140 }); });
            expect(mapProps.last?.ids).toEqual(["near"]);
            // 地図の表示中は、地図の下のカプセルが数と × を出す。地図の見えないリストでは、ここで言う
            expect(mapProps.areaLabel).toBe("この範囲の写真1枚");
            expect(screen.queryByTestId("map-area-note")).toBeNull();
            fireEvent.click(screen.getByTestId("map-view-list"));
            expect(screen.getByTestId("map-area-note").textContent).toContain("この範囲だけを表示しています");
            expect(screen.getByTestId("map-count").textContent).toBe("写真 2枚中 1枚");
            expect(mapProps.areaActive, "地図側のボタンが解除の文言に変わらない").toBe(true);
        });

        // **押しても一覧へ切り替えない。** 切り替えると地図の列が `display: none` に
        // なり、「範囲を外す」が地図の上に在るので押した直後に届かなくなる
        // （Playwright で実測して直した）
        it("押しても地図のままにする（解除のボタンごと消さない）", () => {
            photosState.current = spread;
            render(<MapPage />);
            act(() => { mapProps.searchArea?.({ south: 35, west: 139, north: 36, east: 140 }); });
            expect(screen.getByTestId("photo-map")).toBeInTheDocument();
        });

        it("まだ届いていない物と読めなかった物の数は、カプセルでも言わない", async () => {
            const TOKYO = { south: 35, west: 139, north: 36, east: 140 };
            ledger.pins = [{ slug: "t", name: "東京の所", region: "", lat: 35.6, lng: 139.7 }, { slug: "o", name: "大阪の所", region: "", lat: 34.7, lng: 135.5 }];
            photosState.current = spread;
            pinsState.failed = true;
            const { rerender } = render(<MapPage />);
            act(() => { mapProps.searchArea?.(TOKYO); });
            expect(mapProps.areaLabel).toBe("この範囲の写真1枚");
            photosState.current = [];
            photosState.loaded = false;
            rerender(<MapPage />);
            expect(mapProps.areaLabel).toBe("この範囲だけを表示");
            pinsState.failed = false;
            rerender(<MapPage />);
            expect(mapProps.areaLabel).toBe("この範囲の観光スポット1か所");
            photosState.current = spread;
            photosState.loaded = true;
            rerender(<MapPage />);
            expect(mapProps.areaLabel).toBe("この範囲の写真1枚 1か所");
        });

        it("地図を作れなかったら、PC でも左の列で範囲を外せる（カプセルが出ないため）", () => {
            photosState.current = spread;
            render(<MapPage />);
            act(() => { mapProps.searchArea?.({ south: 35, west: 139, north: 36, east: 140 }); });
            expect(screen.queryByTestId("map-area-note")).toBeNull();
            act(() => { mapProps.failedChange?.(true); });
            expect(screen.getByTestId("map-area-note").className.split(" ")).not.toContain("lg:hidden");
            fireEvent.click(screen.getByTestId("map-area-clear"));
            expect(mapProps.last?.ids).toEqual(["near", "far"]);
        });

        it("断りの「範囲を外す」で外す", () => {
            photosState.current = spread;
            render(<MapPage />);
            act(() => { mapProps.searchArea?.({ south: 35, west: 139, north: 36, east: 140 }); });
            fireEvent.click(screen.getByTestId("map-view-list"));
            fireEvent.click(screen.getByRole("button", { name: "範囲を外す" }));
            expect(screen.queryByTestId("map-area-note")).toBeNull();
            expect(mapProps.last?.ids).toEqual(["near", "far"]);
        });

        it("`null` が来たら範囲を外す（地図側のボタンから）", () => {
            photosState.current = spread;
            render(<MapPage />);
            act(() => { mapProps.searchArea?.({ south: 35, west: 139, north: 36, east: 140 }); });
            act(() => { mapProps.searchArea?.(null); });
            expect(screen.queryByTestId("map-area-note")).toBeNull();
            expect(mapProps.areaActive).toBe(false);
        });
    });

    // **ピンの中身は地図の外に出した。** 地図の中のポップアップは地図の
    // 高さに縛られ、低い画面では枠の外へ出ていた（実測 390x844 で3枚
    // 465px・地図の上へ 183px はみ出し、うち1枚は表示も操作もできなかった）
    describe("押した写真の札（PC）", () => {
        beforeEach(goWide);
        const withCoords = (id: string, extra: Partial<Photo> = {}) =>
            base(id, { coords: { lat: 35.68, lng: 139.77 }, ...extra });

        it("ピンを押すまでは出さない", () => {
            photosState.current = [withCoords("a")];
            render(<MapPage />);
            expect(screen.queryByTestId("map-photo-sheet")).toBeNull();
        });

        it("ピンを押すと、その写真がシートに出る", () => {
            const photos = [withCoords("a"), withCoords("b")];
            photosState.current = photos;
            render(<MapPage />);
            act(() => { mapProps.select?.({ photos: [photos[1]], index: 0 }); });
            const sheet = screen.getByTestId("map-photo-sheet");
            // **シートの中を見る。** 同じ題は左の一覧にも出ているので、
            // 画面全体から探すと2件見つかる
            expect(within(sheet).getByText("b")).toBeTruthy();
        });

        it("束を押すと「1 / 3」で送れる", () => {
            const photos = ["a", "b", "c"].map((id) => withCoords(id));
            photosState.current = photos;
            render(<MapPage />);
            act(() => { mapProps.select?.({ photos, index: 0 }); });
            expect(screen.getByText("1 / 3")).toBeTruthy();

            fireEvent.click(screen.getByRole("button", { name: "次の写真" }));
            expect(screen.getByText("2 / 3")).toBeTruthy();
            expect(within(screen.getByTestId("map-photo-sheet")).getByText("b")).toBeTruthy();
        });

        it("地図の余白を押すと閉じる（`null` が来る）", () => {
            const photos = [withCoords("a")];
            photosState.current = photos;
            render(<MapPage />);
            act(() => { mapProps.select?.({ photos, index: 0 }); });
            expect(screen.getByTestId("map-photo-sheet")).toBeTruthy();

            act(() => { mapProps.select?.(null); });
            expect(screen.queryByTestId("map-photo-sheet")).toBeNull();
        });

        // **押した瞬間の写真オブジェクトを抱えない。** 開いている間に一覧が
        // 更新されたとき（手元の断面を API の一覧が置き換える・編集・非公開）、
        // 古い題や、もう地図に無い写真を出し続ける
        it("一覧が更新されたら、シートも新しい中身になる", () => {
            const photos = [withCoords("a", { title: { ja: "古い題" } })];
            photosState.current = photos;
            const { rerender } = render(<MapPage />);
            act(() => { mapProps.select?.({ photos, index: 0 }); });
            expect(within(screen.getByTestId("map-photo-sheet")).getByText("古い題")).toBeTruthy();

            photosState.current = [withCoords("a", { title: { ja: "新しい題" } })];
            rerender(<MapPage />);
            expect(screen.queryByText("古い題")).toBeNull();
            expect(within(screen.getByTestId("map-photo-sheet")).getByText("新しい題")).toBeTruthy();
        });

        it("開いている写真が一覧から消えたら、シートは畳まれる", () => {
            const photos = [withCoords("a"), withCoords("b")];
            photosState.current = photos;
            const { rerender } = render(<MapPage />);
            act(() => { mapProps.select?.({ photos: [photos[0]], index: 0 }); });
            expect(screen.getByTestId("map-photo-sheet")).toBeTruthy();

            photosState.current = [withCoords("b")];   // a が非公開になった
            rerender(<MapPage />);
            expect(screen.queryByTestId("map-photo-sheet")).toBeNull();
        });

        it("束のうち一部が消えたら、残りだけで数え直す", () => {
            const photos = ["a", "b", "c"].map((id) => withCoords(id));
            photosState.current = photos;
            const { rerender } = render(<MapPage />);
            act(() => { mapProps.select?.({ photos, index: 0 }); });
            expect(screen.getByText("1 / 3")).toBeTruthy();

            photosState.current = [photos[0], photos[2]];
            rerender(<MapPage />);
            expect(screen.getByText("1 / 2")).toBeTruthy();
        });

        // モックの③「関連写真もすぐ見られ、『この場所の写真を見る』からさらに探索」。
        // **同じ撮影地は文字列の完全一致で見る**（集約ページの緩い一致で寄せると、
        // 地図の上では別のピンの写真が「この場所」として並ぶ）
        it("同じ撮影地の別の写真を帯に出し、残りを「+N」に畳む", () => {
            const here = { coords: { lat: 35.42, lng: 138.88 }, location: "山中湖, 山梨" };
            const photos = ["a", "b", "c", "d", "e"].map((id) => base(id, { ...here }));
            photosState.current = [...photos, base("z", { coords: { lat: 48.86, lng: 2.35 }, location: "パリ" })];
            render(<MapPage />);
            act(() => { mapProps.select?.({ photos: [photos[0]], index: 0 }); });

            const strip = screen.getByTestId("map-sheet-related");
            // 3枚並べて、残り1枚は「+1」（自分を除いた4枚のうち3枚を出す）
            expect(within(strip).getAllByRole("link")).toHaveLength(4);
            expect(within(strip).getByText("+1")).toBeInTheDocument();
            // 別の撮影地の写真は混ぜない
            const hrefs = within(strip).getAllByRole("link").map((a) => a.getAttribute("href"));
            expect(hrefs).not.toContain(ROUTES.PHOTO("z"));
            expect(hrefs, "自分自身を関連に出している").not.toContain(ROUTES.PHOTO("a"));
        });

        it("「撮影地を見る」は撮影地の集約ページへ行く", () => {
            const photos = [base("a", { coords: { lat: 35.42, lng: 138.88 }, location: "山中湖, 山梨" })];
            photosState.current = photos;
            render(<MapPage />);
            act(() => { mapProps.select?.({ photos, index: 0 }); });
            expect(screen.getByTestId("map-sheet-location-link"))
                .toHaveAttribute("href", "/location/%E5%B1%B1%E4%B8%AD%E6%B9%96%2C-%E5%B1%B1%E6%A2%A8");
        });

        // 撮影地の無い写真（GPS 付きで上げると座標だけ入る）では行き先が作れない
        it("撮影地が無ければ「撮影地を見る」を出さない", () => {
            const photos = [base("a", { coords: { lat: 35.42, lng: 138.88 }, location: undefined })];
            photosState.current = photos;
            render(<MapPage />);
            act(() => { mapProps.select?.({ photos, index: 0 }); });
            expect(screen.queryByTestId("map-sheet-location-link")).toBeNull();
            expect(screen.queryByTestId("map-sheet-related")).toBeNull();
            // 行き止まりにはしない（「写真を見る」は残る）
            expect(screen.getByRole("link", { name: "写真を見る" })).toBeInTheDocument();
        });

        // シートは画面の下 275px を覆う（Chromium で実測）。地図の操作ボタンと
        // 「このエリアを検索」がその下に入ると、95% 不透明な面越しに薄く見えた
        // まま押せない——このリポジトリが何度も踏んでいる形（`2922526f`）
        it("開いている間は、地図に「シートが開いている」と伝える", () => {
            const photos = [base("a", { coords: { lat: 35.42, lng: 138.88 } })];
            photosState.current = photos;
            render(<MapPage />);
            expect(mapProps.sheetOpen).toBe(false);
            act(() => { mapProps.select?.({ photos, index: 0 }); });
            expect(mapProps.sheetOpen, "操作のボタンがシートの下に残る").toBe(true);
        });

        it("閉じるボタンで閉じる", () => {
            const photos = [withCoords("a")];
            photosState.current = photos;
            render(<MapPage />);
            act(() => { mapProps.select?.({ photos, index: 0 }); });
            fireEvent.click(screen.getByRole("button", { name: "この写真を閉じる" }));
            expect(screen.queryByTestId("map-photo-sheet")).toBeNull();
        });
    });
});

/** スマホの地図（iOS の地図の形・2026-12-31）。検索と種類は地図の上、一覧は下の真ん中のボタンから、押したピンは低い札 */
describe("スマホの地図の形", () => {
    const here = { coords: { lat: 35.42, lng: 138.88 } };
    const search = async (value: string) => {
        fireEvent.change(screen.getByTestId("map-search-input"), { target: { value } });
        await act(async () => { await new Promise((r) => setTimeout(r, 300)); });
    };

    it("題（h1）は残し、種類は丸を押した時だけ出す。選ぶと閉じて、欄の中の × で外せる", () => {
        photosState.current = [base("a", { ...here, category: "nature" }), base("b", { ...here, category: "food" })];
        render(<MapPage />);
        expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("撮影地マップ");
        const chips = screen.getByTestId("map-category-chips");
        const filter = screen.getByRole("button", { name: "種類で絞る" });
        expect(chips.className).toContain("max-lg:hidden");
        expect(filter.getAttribute("aria-expanded")).toBe("false");
        fireEvent.click(filter);
        expect(filter.getAttribute("aria-expanded")).toBe("true");
        expect(chips.className).not.toContain("max-lg:hidden");

        fireEvent.click(within(chips).getAllByRole("switch")[1]);
        expect(chips.className).toContain("max-lg:hidden");
        expect(document.activeElement).toBe(filter);
        expect(mapProps.last?.ids).toHaveLength(1);
        fireEvent.click(screen.getByTestId("map-category-clear"));
        expect(mapProps.last?.ids).toHaveLength(2);
        expect(screen.queryByTestId("map-category-clear")).toBeNull();
        expect(document.activeElement).toBe(filter);
    });

    it("絞って1つも残らなければ、地図の上で言って1回で外せる", async () => {
        photosState.current = [base("a", here)];
        render(<MapPage />);
        expect(screen.queryByTestId("map-none-clear")).toBeNull();
        await search("どこにも無い語");
        fireEvent.click(screen.getByTestId("map-none-clear"));
        expect(mapProps.last?.ids).toEqual(["a"]);
    });

    it("1枚のピンは、札の段がその写真へのリンク。一覧のボタンは出さない", () => {
        const photos = [base("a", { ...here, location: "山中湖" })];
        photosState.current = photos;
        render(<MapPage />);
        act(() => { mapProps.select?.({ photos, index: 0 }); });
        const card = screen.getByTestId("map-pin-card");
        expect(within(card).getByText("山中湖")).toBeInTheDocument();
        expect(within(card).getByText("この周辺の写真1枚")).toBeInTheDocument();
        expect(within(card).getByTestId("map-pin-card-link")).toHaveAttribute("href", ROUTES.PHOTO("a"));
        expect(within(card).queryByTestId("map-pin-open")).toBeNull();
        // 撮影地の頁は2枚以上ある所だけ
        expect(within(card).queryByTestId("map-sheet-location-link")).toBeNull();
    });

    it("束のピンは「N枚の写真を見る」で送れる一覧が開き、閉じると札へ戻る", () => {
        const photos = ["a", "b", "c", "d"].map((id) => base(id, { ...here, location: "山中湖" }));
        photosState.current = photos;
        render(<MapPage />);
        act(() => { mapProps.select?.({ photos, index: 0 }); });
        const card = screen.getByTestId("map-pin-card");
        expect(within(card).getByText("この周辺の写真4枚")).toBeInTheDocument();
        expect(within(card).getByRole("button", { name: "この撮影地の写真を見る" }).textContent).toBe("+1");
        expect(within(card).getByTestId("map-sheet-location-link").getAttribute("href")).toContain("/location/");

        fireEvent.click(screen.getByRole("button", { name: "4枚の写真を見る" }));
        expect(screen.getByText("1 / 4")).toBeInTheDocument();
        fireEvent.click(within(screen.getByTestId("map-sheet-strip")).getAllByRole("button")[2]);
        expect(screen.getByText("3 / 4")).toBeInTheDocument();
        fireEvent.click(screen.getByRole("button", { name: "この写真を閉じる" }));
        expect(screen.queryByTestId("map-photo-sheet")).toBeNull();
        fireEvent.click(within(screen.getByTestId("map-pin-card")).getByRole("button", { name: "この写真を閉じる" }));
        expect(screen.queryByTestId("map-pin-card")).toBeNull();
    });

    it("リストの並びの字は、見えている範囲の外が近くても合う（範囲の中が先）", async () => {
        ledger.pins = [
            { slug: "side", name: "横に外れた所", region: "", lat: 35.0, lng: 135.06 },
            { slug: "up", name: "上の端の所", region: "", lat: 35.08, lng: 135.0 },
        ];
        render(<MapPage />);
        act(() => { mapProps.viewport?.({ center: { lat: 35, lng: 135 }, bounds: { south: 34.91, west: 134.95, north: 35.09, east: 135.05 } }); });
        await act(async () => { fireEvent.click(screen.getByTestId("map-view-list")); });
        expect(screen.getAllByTestId("map-spot-row").map((r) => r.getAttribute("href"))).toEqual(["/spots/up", "/spots/side"]);
        expect(screen.getByTestId("map-spot-order").textContent).toContain("見えている範囲を先に");
    });

    it("リストの観光スポットは、地図の中心からの距離と旗を出す。引くのはリストを開いてから1回だけ", async () => {
        photosState.current = [base("a", here)];
        ledger.pins = [
            { slug: "far", name: "遠い所", region: "山形県", lat: 38.58, lng: 140.53 },
            { slug: "near", name: "近い所", region: "山梨県", lat: 35.43, lng: 138.88 },
        ];
        render(<MapPage />);
        expect(userFetch, "地図を開いただけで行きたい場所を引いている").not.toHaveBeenCalled();
        expect(screen.getByTestId("map-spot-order").textContent).toBe("");
        act(() => { mapProps.viewport?.({ center: { lat: 35.42, lng: 138.88 }, bounds: { south: 35, west: 138, north: 36, east: 139 } }); });
        await act(async () => { fireEvent.click(screen.getByTestId("map-view-list")); });
        expect(screen.getByTestId("map-spot-order").textContent).toBe("見えている範囲を先に、中心から近い順");
        const rows = screen.getAllByTestId("map-spot-row");
        expect(rows[0].textContent).toContain("近い所");
        expect(rows[0].textContent).toContain("約1.1km");
        expect(userFetch).toHaveBeenCalledTimes(1);
        userFetch.mockResolvedValueOnce({ ok: true, json: async () => ({ slugs: ["SPOT-near"] }) });
        const flag = screen.getByRole("button", { name: "行きたい（近い所）" });
        // 旗はリンクの外（押しても頁へ飛ばない）
        expect(flag.closest("a")).toBeNull();
        await act(async () => { fireEvent.click(flag); });
        expect(userFetch).toHaveBeenLastCalledWith("/user/spots", expect.objectContaining({ body: JSON.stringify({ slug: "SPOT-near" }) }));
    });
});

/**
 * 公式撮影地ガイドのピンを押したとき。
 *
 * owner のコアの鎖（さがす → 撮影地ガイド → **マップ** → 行きたい場所 →
 * 旅行プラン → 写真SNS）で、地図から次の2つへ繋ぐのがこのシートの役目。
 */
describe("公式撮影地ガイドのピン", () => {
    const PIN = { slug: "takaya-jinja", name: "高屋神社", region: "香川県 観音寺市", lat: 34.1, lng: 133.6 };
    const P = (id: string): Photo => ({
        id, src: `https://cdn/${id}.jpg`, userId: "u1", title: { ja: `写真${id}` },
        location: "山中湖", coords: { lat: 35.42, lng: 138.88 }, published: true,
        createdAt: "2026-01-01T00:00:00.000Z",
    } as Photo);

    /// **写真が1枚も無いと地図ごと出ない**（既存の判断）ので、1枚置く
    const show = () => { photosState.current = [P("a")]; ledger.pins = [PIN]; render(<MapPage />); };

    /**
     * **公式スポットの一覧は、行そのものがガイドへのリンク。**
     *
     * `MapPhotoList` が同じ理由でそうしている——「押すと選ぶだけ、にすると
     * 読み上げの人が辿り着けない」。地図を操作できない人にとって、ここが
     * ガイドへの**唯一の経路**になる。
     */
    describe("公式スポットの一覧", () => {
        it("行がガイドへのリンクになっている", () => {
            show();
            const list = screen.getByTestId("map-spot-list");
            const link = within(list).getByRole("link", { name: /高屋神社/ });
            expect(link.getAttribute("href")).toBe("/spots/takaya-jinja");
        });

        it("地域も出す（どこの場所か分かるように）", () => {
            show();
            expect(within(screen.getByTestId("map-spot-list")).getByText(/香川県 観音寺市/)).toBeTruthy();
        });

        /// タブで見せる方を替えるが、**どちらのリンクも HTML に残す**（検索と読み上げの経路）
        it("写真の一覧とはタブで替える。隠れている方のリンクも DOM に残る", () => {
            show();
            const photosTab = screen.getByRole("tab", { name: /^写真/ });
            expect(screen.getByRole("tab", { name: /^観光スポット/ })).toHaveAttribute("aria-selected", "true");
            expect(screen.getByTestId("map-list")).not.toBeVisible();
            expect(screen.getByTestId("map-list").querySelector("a")).toBeTruthy();
            fireEvent.keyDown(screen.getByRole("tab", { name: /^観光スポット/ }), { key: "ArrowRight" });
            expect(photosTab).toHaveAttribute("aria-selected", "true");
            expect(document.activeElement).toBe(photosTab);
            expect(screen.getByTestId("map-list")).toBeVisible();
            expect(screen.getByTestId("map-spot-list")).not.toBeVisible();
            expect(screen.getByTestId("map-spot-list").querySelector("a")).toBeTruthy();
        });

        /// 台帳が空なら節ごと出さない（空の見出しを置かない）
        it("スポットが0件なら節ごと出さない", () => {
            photosState.current = [P("a")];
            ledger.pins = [];
            render(<MapPage />);
            expect(screen.queryByTestId("map-spot-list")).toBeNull();
            expect(screen.queryByText("公式観光スポット")).toBeNull();
        });

        /// 数えていないものを出さない（owner の指示 2026-09-22）
        it("「人気」「評価」「枚数」を出さない", () => {
            show();
            expect(screen.getByTestId("map-spot-list").textContent).not.toMatch(/人気|評価|枚|件/);
        });
    });

    /**
     * 代表写真。地図の HTML には載せず、押したときにその1件だけ取りに行く（`useSpotCover`）。
     * 権利の判断は配る側（`spotBody`）で済ませてあるので、画面は在れば出す、無ければ枠ごと出さないだけ
     */
    describe("シートの代表写真", () => {
        const CREDIT = { author: "丸田 竜平", license: "CC BY-SA 4.0", licenseUrl: "https://creativecommons.org/licenses/by-sa/4.0", sourceUrl: "https://commons.wikimedia.org/wiki/File:X.jpg" };
        const COVER = { src: "/spots/takaya.jpg", alt: "高屋神社の鳥居", width: 960, height: 640, credit: CREDIT };
        /** スポットごとに綴りを替える（取ったものは頁の間は控えるので、同じ綴りだと前の試験の写真が出る） */
        const open = async (slug: string, body: unknown, ok = true) => {
            const fetchMock = vi.fn(async () => ({ ok, json: async () => body }));
            vi.stubGlobal("fetch", fetchMock);
            photosState.current = [P("a")];
            ledger.pins = [{ ...PIN, slug }];
            render(<MapPage />);
            expect(fetchMock, "押す前に取りに行っている").not.toHaveBeenCalled();
            await act(async () => { mapProps.selectSpot?.(slug); });
            return { sheet: screen.getByTestId("map-spot-sheet"), fetchMock };
        };
        afterEach(() => { vi.unstubAllGlobals(); });

        it("写真の無い所と、取れなかったときは枠ごと出さない（空の灰色を置かない）", async () => {
            const { sheet, fetchMock } = await open("c-none", { slug: "c-none" });
            expect(fetchMock).toHaveBeenCalledWith("/app/data/spots/c-none.json");
            expect(sheet.querySelector("img")).toBeNull();
            expect(within(sheet).queryByTestId("topic-credit")).toBeNull();
        });

        it("取れなかったとき（404）も、名前とボタンはそのまま出す", async () => {
            const { sheet } = await open("c-404", null, false);
            expect(sheet.querySelector("img")).toBeNull();
            expect(within(sheet).getByText("高屋神社")).toBeTruthy();
        });

        it("在れば切り抜かずに出し、作者とライセンスと出典を必ず添える", async () => {
            const { sheet } = await open("c-yes", { slug: "c-yes", cover: COVER });
            const img = within(sheet).getByRole("img");
            expect(img.getAttribute("src")).toContain("takaya.jpg");
            expect(img.getAttribute("alt")).toBe("高屋神社の鳥居");
            expect(img.className).toContain("object-contain");
            expect(within(sheet).getByTestId("topic-credit").textContent).toBe("写真: 丸田 竜平、CC BY-SA 4.0、Wikimedia Commons");
            expect(within(sheet).getByRole("link", { name: "Wikimedia Commons" }).getAttribute("href")).toBe(CREDIT.sourceUrl);
        });

        it("写真が読めなければ、出典ごと下げる", async () => {
            const { sheet } = await open("c-broken", { slug: "c-broken", cover: COVER });
            fireEvent.error(within(sheet).getByRole("img"));
            expect(within(sheet).queryByRole("img")).toBeNull();
            expect(within(sheet).queryByTestId("topic-credit")).toBeNull();
        });

        it("出典の要らない写真（運営が撮ったもの）は、出典の行を出さない", async () => {
            const { sheet } = await open("c-own", { slug: "c-own", cover: { ...COVER, credit: null } });
            expect(within(sheet).getByRole("img")).toBeTruthy();
            expect(within(sheet).queryByTestId("topic-credit")).toBeNull();
        });
    });

    /**
     * **スポットも写真と同じ絞り込みで絞る**（2026-09-30 のレビュー: 「銀山温泉」で探しても
     * 絞られるのは写真だけ・スポットの一覧とピンは全件のまま）。件数は写真と別に数える
     */
    describe("絞り込みとスポット", () => {
        const GINZAN = { slug: "ginzan-onsen", name: "銀山温泉", region: "山形県 尾花沢市", lat: 38.58, lng: 140.53 };
        /** 検索欄は 250ms 待ってから絞る（`MapControls` の debounce） */
        const typeQuery = async (value: string) => {
            fireEvent.change(screen.getByTestId("map-search-input"), { target: { value } });
            await act(async () => { await new Promise((r) => setTimeout(r, 300)); });
        };
        const many = (n: number) => Array.from({ length: n }, (_, i) => ({ ...PIN, slug: `s${i}`, name: `スポット${i}` }));

        it("語で絞ると、スポットの一覧とピンも絞られる（地域でも当たる）", async () => {
            photosState.current = [P("a")];
            ledger.pins = [PIN, GINZAN];
            render(<MapPage />);
            await typeQuery("銀山温泉");
            expect(mapProps.spotSlugs).toEqual(["ginzan-onsen"]);
            expect(within(screen.getByTestId("map-spot-list")).queryByText("高屋神社")).toBeNull();
            await typeQuery("香川");
            expect(mapProps.spotSlugs).toEqual(["takaya-jinja"]);
        });

        it("写真の数と観光スポットの数を混ぜずに数える", async () => {
            photosState.current = [P("a")];
            ledger.pins = [PIN, GINZAN];
            render(<MapPage />);
            await typeQuery("銀山温泉");
            expect(screen.getByTestId("map-count").textContent).toBe("観光スポット 2か所中 1か所、写真 1枚中 0枚");
        });

        it("当たるスポットが無ければ理由を言い、条件をまとめて外せる", async () => {
            photosState.current = [P("a")];
            ledger.pins = [PIN];
            render(<MapPage />);
            await typeQuery("銀山温泉");
            expect(mapProps.spotSlugs).toEqual([]);
            expect(screen.getAllByText("条件に合う観光スポットがありません")).toHaveLength(1);
            fireEvent.click(screen.getByRole("button", { name: "条件をすべて外す" }));
            expect(mapProps.spotSlugs).toEqual(["takaya-jinja"]);
            expect((screen.getByTestId("map-search-input") as HTMLInputElement).value).toBe("");
        });

        // iOS と同じ（journey.photo-ios#876）。種類は写真の分類なので、絞るのは写真だけ
        it("写真のカテゴリで絞っても、スポットのピン、一覧、件数は残る", () => {
            photosState.current = [{ ...P("a"), category: "風景" } as Photo, { ...P("b"), category: "建築" } as Photo];
            ledger.pins = [PIN, GINZAN];
            render(<MapPage />);
            fireEvent.click(screen.getByRole("switch", { name: "風景" }));
            expect(screen.getByTestId("map-count").textContent, "写真は絞られる").toBe("観光スポット 2か所、写真 2枚中 1枚");
            expect([...mapProps.spotSlugs].sort()).toEqual(["ginzan-onsen", "takaya-jinja"]);
            expect(within(screen.getByTestId("map-spot-list")).getByText("高屋神社")).toBeTruthy();
        });

        it("カテゴリと語を重ねたら、スポットは語だけで絞る", async () => {
            photosState.current = [{ ...P("a"), category: "風景" } as Photo];
            ledger.pins = [PIN, GINZAN];
            render(<MapPage />);
            fireEvent.click(screen.getByRole("switch", { name: "風景" }));
            await typeQuery("銀山温泉");
            expect(mapProps.spotSlugs).toEqual(["ginzan-onsen"]);
        });

        it("「このエリアを検索」でスポットも範囲の中だけになる", () => {
            photosState.current = [P("a")];
            ledger.pins = [PIN, GINZAN];
            render(<MapPage />);
            act(() => { mapProps.searchArea?.({ south: 38, west: 140, north: 39, east: 141 }); });
            expect(mapProps.spotSlugs).toEqual(["ginzan-onsen"]);
            expect(screen.getByTestId("map-count").textContent).toContain("観光スポット 2か所中 1か所");
        });

        it("位置情報のある写真が0枚でも、スポットがあれば地図を出す", () => {
            photosState.current = [];
            ledger.pins = [PIN];
            render(<MapPage />);
            expect(screen.getByTestId("photo-map")).toBeTruthy();
            expect(mapProps.spotSlugs).toEqual(["takaya-jinja"]);
            expect(screen.getByTestId("map-count").textContent).toBe("観光スポット 1か所、写真 0枚");
        });

        it("写真がまだ届いていない間は「0枚」と言わない", () => {
            photosState.current = [];
            photosState.loaded = false;
            ledger.pins = [PIN];
            render(<MapPage />);
            expect(screen.getByTestId("map-count").textContent).toContain("写真を読み込んでいます");
            expect(screen.getByTestId("map-count").textContent).not.toContain("0枚");
            photosState.loaded = true;
        });

        /// スマホで長い一覧が地図より前に来ない（「一覧」を押したときだけ）
        it("スマホでは、地図の表示中はスポットの一覧を隠し、「リストで見る」で出す", () => {
            photosState.current = [P("a")];
            ledger.pins = [PIN];
            render(<MapPage />);
            const wrap = screen.getByTestId("map-lists");
            expect(wrap.className).toContain("hidden");
            expect(wrap.className).toContain("lg:block");
            fireEvent.click(screen.getByTestId("map-view-list"));
            expect(screen.getByTestId("map-lists").className).not.toContain("hidden");
            // 押したボタンは消えるので、替わりのボタンへフォーカスを移す（置き去りにしない）
            expect(screen.queryByTestId("map-view-list")).toBeNull();
            expect(document.activeElement).toBe(screen.getByTestId("map-view-map"));
        });

        // cfc451eb のレビュー 3: 地図の語も読み・英語名・別名に当てる（「さがす」と同じ索引）
        it("読み・英語名でも、スポットのピンが絞られる（名前の索引を共有）", async () => {
            const { resetSpotSearchIndex } = await import("../../../lib/hooks/useSpotSearchIndex");
            resetSpotSearchIndex();
            const fetchMock = vi.fn(async () => ({ ok: true, json: async () => [
                { s: "ginzan-onsen", n: "銀山温泉", e: "Ginzan Onsen", r: "ぎんざんおんせん", g: "山形県 尾花沢市" },
                { s: "takaya-jinja", n: "高屋神社", r: "たかやじんじゃ", g: "香川県 観音寺市" },
            ] }));
            vi.stubGlobal("fetch", fetchMock);
            photosState.current = [P("a")];
            ledger.pins = [PIN, GINZAN];
            render(<MapPage />);
            await typeQuery("ぎんざん");
            await act(async () => { await new Promise((r) => setTimeout(r, 50)); });
            expect(mapProps.spotSlugs).toEqual(["ginzan-onsen"]);
            await typeQuery("Ginzan");
            expect(mapProps.spotSlugs).toEqual(["ginzan-onsen"]);
        });

        // cfc451eb のレビュー 2: 選んだ場所を見失わせない
        it("選んでいるスポットは、絞り込みで外れてもピンを残す（シートだけ残さない）・一覧と件数には足さない", async () => {
            photosState.current = [P("a")];
            ledger.pins = [PIN, GINZAN];
            render(<MapPage />);
            await act(async () => { mapProps.selectSpot?.("takaya-jinja"); });
            await typeQuery("銀山温泉");
            expect([...mapProps.spotSlugs].sort()).toEqual(["ginzan-onsen", "takaya-jinja"]);
            expect(screen.getByTestId("map-spot-sheet")).toBeTruthy();
            expect(within(screen.getByTestId("map-spot-list")).queryByText("高屋神社")).toBeNull();
            expect(screen.getByTestId("map-count").textContent).toContain("観光スポット 2か所中 1か所");
        });

        // 1b658978 のレビュー 2: 選ぶたびに地図へ新しい配列を渡すと、全部のピンが描き直される
        it("表示中のスポットを選んでも、地図に渡す配列は変わらない（描き直さない）", async () => {
            photosState.current = [P("a")];
            ledger.pins = [PIN, GINZAN];
            render(<MapPage />);
            const before = mapProps.spotsArray;
            await act(async () => { mapProps.selectSpot?.("takaya-jinja"); });
            expect(mapProps.spotsArray).toBe(before);
        });

        // 1b658978 のレビュー: 索引を待つ間は「無い」と言わない・失敗したら待ち続けない
        it("名前の索引を待つ間は「探しています」、取れなければ「当たらない」と言う", async () => {
            const { resetSpotSearchIndex } = await import("../../../lib/hooks/useSpotSearchIndex");
            resetSpotSearchIndex();
            let release: (v: unknown) => void = () => {};
            vi.stubGlobal("fetch", vi.fn(() => new Promise((r) => { release = r; })));
            photosState.current = [P("a")];
            ledger.pins = [PIN];
            render(<MapPage />);
            await typeQuery("ぎんざん");
            expect(screen.getByTestId("map-spot-searching").textContent).toContain("探しています");
            await act(async () => { release({ ok: false, json: async () => null }); await new Promise((r) => setTimeout(r, 20)); });
            expect(screen.queryByTestId("map-spot-searching")).toBeNull();
            expect(screen.getByText("条件に合う観光スポットがありません")).toBeInTheDocument();
        });

        afterEach(() => { vi.unstubAllGlobals(); photosState.loaded = true; });

        it("写真がまだ届いていない間は、写真の一覧も「該当なし」と言わない", () => {
            photosState.current = [];
            photosState.loaded = false;
            ledger.pins = [PIN];
            render(<MapPage />);
            expect(screen.getByTestId("map-photos-loading").textContent).toContain("写真を読み込んでいます");
            expect(screen.queryByText("条件に合う写真がありません")).toBeNull();
            photosState.loaded = true;
        });

        it("一覧は30件ずつ（全件を一度に並べない）", () => {
            photosState.current = [P("a")];
            ledger.pins = many(95);
            render(<MapPage />);
            expect(within(screen.getByTestId("map-spot-list")).getAllByRole("link")).toHaveLength(30);
            fireEvent.click(screen.getByTestId("map-spot-more"));
            expect(within(screen.getByTestId("map-spot-list")).getAllByRole("link")).toHaveLength(60);
            fireEvent.click(screen.getByTestId("map-spot-more"));
            expect(within(screen.getByTestId("map-spot-list")).getAllByRole("link")).toHaveLength(90);
            fireEvent.click(screen.getByTestId("map-spot-more"));
            expect(within(screen.getByTestId("map-spot-list")).getAllByRole("link")).toHaveLength(95);
            expect(screen.queryByTestId("map-spot-more")).toBeNull();
        });
    });

    it("台帳のスポットを地図へ渡す", () => {
        show();
        expect(mapProps.spotSlugs).toEqual(["takaya-jinja"]);
    });

    it("押すとシートが出て、名前と地域を出す", async () => {
        show();
        await act(async () => { mapProps.selectSpot?.("takaya-jinja"); });
        const sheet = screen.getByTestId("map-spot-sheet");
        expect(within(sheet).getByText("高屋神社")).toBeTruthy();
        expect(within(sheet).getByText("香川県 観音寺市")).toBeTruthy();
        // 眉は「撮影スポット」（iOS の札と同じ。「公式」は付けない・2026-10-31 束 2）
        expect(within(sheet).getByText("観光スポット")).toBeTruthy();
    });

    /// 🔴 **「公式」と名乗るのは人が確かめた行だけ。** 運営未確認の下書きは
    /// シートでも一覧でも「下書き」と名乗る（2026-09-24 の台帳は 1,417件が
    /// 未確認のまま「公式」を名乗っていた）
    it("下書きのピンは「公式」と名乗らない", async () => {
        photosState.current = [P("a")];
        ledger.pins = [{ ...PIN, draft: true }];
        render(<MapPage />);
        await act(async () => { mapProps.selectSpot?.("takaya-jinja"); });
        const sheet = screen.getByTestId("map-spot-sheet");
        expect(within(sheet).getByText("下書き（未確認）")).toBeTruthy();
        expect(within(sheet).queryByText("観光スポット")).toBeNull();
        expect(screen.queryByText("公式観光スポット")).toBeNull();
        // 一覧の行も同じ名乗り（2026-10-30・束 0a で「撮影地ガイド（下書き）」から札とそろえた）
        expect(within(screen.getByTestId("map-spot-list")).getByText("観光スポット（下書き）", { exact: false })).toBeTruthy();
    });

    /// 🔴 **地図 → ガイド**（コアの鎖の次の輪）
    it("撮影ガイドへの導線が `/spots/<slug>` を指す", async () => {
        show();
        await act(async () => { mapProps.selectSpot?.("takaya-jinja"); });
        expect(screen.getByTestId("map-spot-guide-link").getAttribute("href")).toBe("/spots/takaya-jinja");
    });

    /// 🔴 **地図 → 行きたい場所**（同上）。鍵の形は `savedSpotKey` が持つ
    it("「行きたい」で保存すると、頭の付いた鍵を送る", async () => {
        show();
        await act(async () => { mapProps.selectSpot?.("takaya-jinja"); });
        const btn = await screen.findByRole("button", { name: "行きたい場所に入れる" });
        userFetch.mockResolvedValueOnce({ ok: true, json: async () => ({ slugs: ["SPOT-takaya-jinja"] }) });
        await act(async () => { fireEvent.click(btn); });
        expect(userFetch).toHaveBeenLastCalledWith(
            "/user/spots",
            expect.objectContaining({ body: JSON.stringify({ slug: "SPOT-takaya-jinja" }) }),
        );
    });

    /// **シートは1枚だけ。** 同じ場所に出るので、重なると下が読めない
    it("写真のピンを押すと、スポットのシートは閉じる", async () => {
        show();
        await act(async () => { mapProps.selectSpot?.("takaya-jinja"); });
        expect(screen.queryByTestId("map-spot-sheet")).toBeTruthy();
        await act(async () => { mapProps.select?.({ photos: [P("a")], index: 0 }); });
        expect(screen.queryByTestId("map-spot-sheet")).toBeNull();
        expect(screen.queryByTestId("map-pin-card")).toBeTruthy();
    });

    it("スポットのピンを押すと、写真のシートは閉じる", async () => {
        show();
        await act(async () => { mapProps.select?.({ photos: [P("a")], index: 0 }); });
        expect(screen.queryByTestId("map-pin-card")).toBeTruthy();
        await act(async () => { mapProps.selectSpot?.("takaya-jinja"); });
        expect(screen.queryByTestId("map-pin-card")).toBeNull();
    });

    /// 開いているスポットを地図へ伝える（そのピンを目立たせるため）
    it("開いているスポットを地図へ伝える", async () => {
        show();
        await act(async () => { mapProps.selectSpot?.("takaya-jinja"); });
        expect(mapProps.selectedSpotSlug).toBe("takaya-jinja");
    });

    it("閉じるとシートが消える", async () => {
        show();
        await act(async () => { mapProps.selectSpot?.("takaya-jinja"); });
        await act(async () => { fireEvent.click(screen.getByRole("button", { name: "この観光スポットを閉じる" })); });
        expect(screen.queryByTestId("map-spot-sheet")).toBeNull();
    });

    /**
     * **台帳から下りたスポットはシートを畳む。** 押した瞬間の object を
     * 抱えず、スラッグから引き直しているので自然にそうなる（写真と同じ判断）。
     */
    it("台帳に無いスラッグではシートを出さない", async () => {
        show();
        await act(async () => { mapProps.selectSpot?.("kieta"); });
        expect(screen.queryByTestId("map-spot-sheet")).toBeNull();
    });
});

/**
 * 地図で探して1か所見て「戻る」と、語も絞り込みもリストの表示も消えていた（2026-12-21）。
 * **戻ったときだけ**戻す。新しく開いた地図に、前に打った語を残さない
 */
describe("1か所見て戻ったとき", () => {
    const P = (id: string, category: string): Photo => base(id, { category, coords: { lat: 35.42, lng: 138.88 } });
    const PIN = { slug: "takaya-jinja", name: "高屋神社", region: "香川県 観音寺市", lat: 34.1, lng: 133.6 };
    const GINZAN = { ...PIN, slug: "ginzan-onsen", name: "銀山温泉", region: "山形県 尾花沢市", lat: 38.58, lng: 140.53 };
    const typeQuery = async (value: string) => {
        fireEvent.change(screen.getByTestId("map-search-input"), { target: { value } });
        await act(async () => { await new Promise((r) => setTimeout(r, 300)); });
    };
    const field = () => screen.getByTestId("map-search-input") as HTMLInputElement;
    /** 端末の「戻る」。リンクを押した移動では `popstate` は来ない */
    const goBack = () => window.dispatchEvent(new PopStateEvent("popstate"));

    beforeEach(() => {
        window.sessionStorage.clear();
        resetReturnStateForTest();
        photosState.current = [P("a", "nature"), P("b", "food")];
        ledger.pins = [PIN, GINZAN];
    });

    it("語とリストの表示を戻す。地図は「地図で見る」を押すまで作らない（隠れた枠で作ると広げ具合が狂う）", async () => {
        const first = render(<MapPage />);
        await typeQuery("銀山温泉");
        fireEvent.click(screen.getByTestId("map-view-list"));
        first.unmount();

        goBack();
        render(<MapPage />);
        expect(field().value).toBe("銀山温泉");
        expect(screen.getByTestId("map-view-map"), "リストの表示が戻っていない").toBeInTheDocument();
        const list = within(screen.getByTestId("map-spot-list"));
        expect(list.getByText("銀山温泉")).toBeInTheDocument();
        expect(list.queryByText("高屋神社"), "絞り込みが戻っていない").toBeNull();

        expect(screen.queryByTestId("photo-map")).toBeNull();
        fireEvent.click(screen.getByTestId("map-view-map"));
        expect(screen.getByTestId("photo-map")).toBeInTheDocument();
    });

    it("カテゴリと「このエリアを検索」の範囲も戻す（地図の表示のままなら地図もすぐ出す）", () => {
        const first = render(<MapPage />);
        fireEvent.click(within(screen.getByTestId("map-category-chips")).getAllByRole("switch")[1]);
        const picked = mapProps.last?.ids;
        expect(picked).toHaveLength(1);
        act(() => { mapProps.searchArea?.({ south: 35, west: 138, north: 36, east: 139 }); });
        first.unmount();

        goBack();
        render(<MapPage />);
        expect(mapProps.last?.ids).toEqual(picked);
        expect(mapProps.areaActive).toBe(true);
        expect(screen.getByTestId("photo-map")).toBeInTheDocument();
    });

    it("新しく開いたときは戻さない（前に打った語を残さない）", async () => {
        const first = render(<MapPage />);
        await typeQuery("銀山温泉");
        fireEvent.click(screen.getByTestId("map-view-list"));
        first.unmount();

        const second = render(<MapPage />);
        expect(field().value).toBe("");
        expect(screen.getByTestId("map-view-list"), "地図の表示で始まっていない").toBeInTheDocument();
        expect(mapProps.spotSlugs).toHaveLength(2);
        second.unmount();

        // そのあと別の頁から戻っても、出るのは新しく開いた方の形
        goBack();
        render(<MapPage />);
        expect(field().value).toBe("");
    });

    it("壊れた控えでは既定のまま開く", () => {
        window.sessionStorage.setItem("photo-map:filter", JSON.stringify({ query: { ja: "x" }, view: 3, area: { south: "a" }, category: null }));
        goBack();
        render(<MapPage />);
        expect(field().value).toBe("");
        expect(screen.queryByTestId("map-area-note")).toBeNull();
        expect(mapProps.last?.ids).toEqual(["a", "b"]);
    });

    // 現在地へ寄ったあとの範囲は、端末のだいたいの位置そのもの（`mapView.ts` も控えない）
    it("「現在地」を使ったら、範囲と見ている所を控えない", () => {
        render(<MapPage />);
        act(() => { mapProps.located?.(); });
        act(() => { mapProps.searchArea?.({ south: 35, west: 138, north: 36, east: 139 }); });
        const saved = JSON.parse(window.sessionStorage.getItem("photo-map:filter") ?? "null") as { area: unknown; viewport: unknown };
        expect(saved.area).toBeNull();
        expect(saved.viewport).toBeNull();
    });
});
