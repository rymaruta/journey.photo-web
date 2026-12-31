import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import type { Photo } from "@/lib/data/photos";

/**
 * 行きたい場所の地図（iOS `SavedSpotsMapView`）。マイページの「地図で見る」の行き先。
 *
 * 見るのは3つ: **保存したものだけを地図に渡す**（全スポットを渡さない）・
 * 「まだ」「失敗」「地図に出せるものが無い」を混ぜない・未ログインはログインへ。
 */
const auth = vi.hoisted(() => ({ isAuthenticated: true, loading: false }));
vi.mock("../../../auth/context", () => ({ useAuth: () => auth }));
vi.mock("../../../i18n/context", () => ({ useLocale: () => ({ locale: "ja", labels: {} }) }));
const photosState = vi.hoisted(() => ({ photos: [] as Photo[], loaded: true, failed: false }));
vi.mock("../../../../lib/hooks/usePhotos", () => ({ usePhotos: () => photosState }));
const saved = vi.hoisted(() => ({ slugs: [] as string[], pending: false, failed: false, retry: vi.fn() }));
vi.mock("../../../../lib/hooks/useSavedSpots", () => ({ useSavedSpots: () => saved }));

type MapProps = {
    spots: { slug: string }[]; photos: { id: string }[]; selectedSpotSlug: string | null;
    onSelectSpot: (slug: string) => void; onSelect: (s: unknown) => void; onLocated: (at: { lat: number; lng: number }) => void;
    onFailedChange: (failed: boolean) => void; failedExtra?: React.ReactNode;
};
// 地図本体は jsdom で描けない。渡された値だけ見る
const mapProps = vi.hoisted(() => ({ last: null as null | MapProps }));
vi.mock("../../../components/PhotoMap", () => ({
    default: (p: MapProps) => { mapProps.last = p; return <div data-testid="photo-map">{p.failedExtra}</div>; },
    photosWithCoords: (ps: Photo[]) => ps.filter((p) => (p as unknown as { lat?: number }).lat !== undefined).map((p) => ({ ...p, coords: { lat: 1, lng: 1 } })),
}));
vi.mock("../../../map/MapPhotoSheet", () => ({ default: () => null }));
vi.mock("../../../map/MapSpotSheet", () => ({ default: () => null }));

const pinsState = vi.hoisted(() => ({ pins: [] as unknown[] | null, failed: false, retry: vi.fn() }));
// 置けない場所の名前（検索の索引は引かない）
vi.mock("../../../components/home/SavedSpotsShelf", () => ({
    useSavedSpotCards: (keys: readonly string[]) => keys.map((key) => ({ key, name: `名前${key}`, href: `/spots/${key}` })),
}));
vi.mock("../../../../lib/hooks/useSpotPins", () => ({ useSpotPins: () => pinsState }));

const Client = (await import("../SavedSpotsMapClient")).default;

const show = (pins: unknown[]) => { pinsState.pins = pins; return render(<Client />); };
const pin = (slug: string) => ({ slug, name: slug, region: "", lat: 1, lng: 1 });

beforeEach(() => {
    auth.isAuthenticated = true;
    auth.loading = false;
    photosState.photos = [];
    photosState.loaded = true;
    saved.slugs = [];
    saved.pending = false;
    saved.failed = false;
    mapProps.last = null;
    pinsState.failed = false;
});

describe("行きたい場所の地図", () => {
    it("印のファイルを待つ間は「地図に出せる場所がありません」と言わない。読めなければ取り直せる", () => {
        saved.slugs = ["SPOT-a"];
        pinsState.pins = null;
        const { rerender } = render(<Client />);
        expect(screen.queryByText("地図に出せる場所がありません")).toBeNull();
        expect(screen.queryByText("行きたい場所を読み込めませんでした")).toBeNull();
        pinsState.failed = true;
        rerender(<Client />);
        expect(screen.getByText("行きたい場所を読み込めませんでした")).toBeInTheDocument();
        fireEvent.click(screen.getByRole("button", { name: /もう一度/ }));
        expect(pinsState.retry).toHaveBeenCalled();
    });

    it("保存した観光スポットのピンだけを地図に渡す", () => {
        saved.slugs = ["SPOT-a"];
        show([pin("a"), pin("b")]);
        expect(screen.getByTestId("photo-map")).toBeTruthy();
        expect(mapProps.last?.spots.map((s) => s.slug)).toEqual(["a"]);
        expect(screen.getByRole("heading", { level: 1 }).className).toContain("font-serif");
        expect(screen.getByTestId("saved-map-count").textContent).toBe("観光スポット 1か所を地図に出しています");
        // 片方しか無いのでタブは置かない。一覧（PC）にも入れた物だけ
        expect(screen.queryByRole("tab")).toBeNull();
        expect(screen.getAllByTestId("map-spot-row")).toHaveLength(1);
    });

    it("スマホは下の札: 案内 → 押した場所へのリンク → 同じピンで戻る。距離は現在地を押した人だけ", () => {
        saved.slugs = ["SPOT-a"];
        show([{ ...pin("a"), region: "香川県" }]);
        const card = screen.getByTestId("saved-pin-card");
        expect(within(card).getByText("ピンを押すと、その場所を開けます")).toBeInTheDocument();
        act(() => mapProps.last!.onSelectSpot("a"));
        expect(mapProps.last!.selectedSpotSlug).toBe("a");
        const link = within(card).getByTestId("saved-pin-link");
        expect(link.getAttribute("href")).toBe("/spots/a");
        expect(link.textContent).toBe("a香川県開く");
        act(() => mapProps.last!.onLocated({ lat: 1, lng: 1 }));
        expect(within(card).getByTestId("saved-pin-link").textContent).toContain("1km以内");
        act(() => mapProps.last!.onSelectSpot("a"));
        expect(within(card).queryByTestId("saved-pin-link")).toBeNull();
        act(() => mapProps.last!.onSelectSpot("a"));
        fireEvent.keyDown(document.body, { key: "Escape" });
        expect(within(card).queryByTestId("saved-pin-link")).toBeNull();
    });

    it("位置の分からない場所は別に数え、押すと名前を並べる。写真が届くまでは数えない", () => {
        saved.slugs = ["SPOT-a", "どこか"];
        photosState.loaded = false;
        const { rerender } = show([pin("a")]);
        expect(screen.queryByTestId("saved-map-unplaced")).toBeNull();
        photosState.loaded = true;
        rerender(<Client />);
        const button = within(screen.getByTestId("saved-pin-card")).getByTestId("saved-map-unplaced");
        expect(button.textContent).toBe("地図に置けない場所 1か所");
        fireEvent.click(button);
        const sheet = screen.getByRole("dialog", { name: "地図に置けない場所" });
        expect(within(sheet).getByRole("link", { name: "名前どこか" })).toBeInTheDocument();
        fireEvent.click(within(sheet).getByRole("button", { name: "閉じる" }));
        expect(screen.queryByRole("dialog")).toBeNull();
    });

    it("地図を作れなかったら札を出さない（「もう一度読み込む」を隠さない）。置けない場所は失敗の箱から開ける", () => {
        saved.slugs = ["SPOT-a", "どこか"];
        show([pin("a")]);
        expect(screen.getByTestId("saved-pin-card")).toBeInTheDocument();
        act(() => mapProps.last!.onFailedChange(true));
        expect(screen.queryByTestId("saved-pin-card")).toBeNull();
        expect(screen.queryByText("ピンを押すと、その場所を開けます")).toBeNull();
        fireEvent.click(within(screen.getByTestId("photo-map")).getByTestId("saved-map-unplaced"));
        expect(screen.getByRole("dialog", { name: "地図に置けない場所" })).toBeInTheDocument();
        act(() => mapProps.last!.onFailedChange(false));
        expect(screen.getByTestId("saved-pin-card")).toBeInTheDocument();
    });

    it("横向きの低い画面では、札は左上の小さい形（地図と操作のボタンを覆わない）", () => {
        saved.slugs = ["SPOT-a"];
        show([pin("a")]);
        const low = "[@media(max-height:500px)_and_(orientation:landscape)]:";
        expect(screen.getByTestId("saved-pin-card").className.split(" ")).toEqual(expect.arrayContaining([`${low}top-3`, `${low}bottom-auto`, `${low}w-[42%]`, `${low}right-auto`]));
    });

    it("1か所も入れていない人には、探す一手を出す", () => {
        show([pin("a")]);
        expect(screen.getByText("まだ行きたい場所がありません")).toBeInTheDocument();
        expect(screen.getByRole("link", { name: "観光スポットを探す" }).getAttribute("href")).toBe("/map");
    });

    it("一覧の並びは、行きたい場所に入れた順（台帳の順ではない）", () => {
        saved.slugs = ["SPOT-b", "SPOT-a"];
        show([pin("a"), pin("b")]);
        expect(screen.getAllByTestId("map-spot-row").map((r) => r.getAttribute("href"))).toEqual(["/spots/b", "/spots/a"]);
    });

    it("観光スポットと写真の両方があれば、一覧はタブで替える", () => {
        saved.slugs = ["SPOT-a", "パリ"];
        photosState.photos = [{ id: "p1", src: "https://cdn/p1.jpg", location: "パリ", published: true, lat: 1, title: { ja: "塔" } } as unknown as Photo];
        show([pin("a"), pin("b")]);
        expect(screen.getByTestId("saved-map-count").textContent).toBe("観光スポット 1か所と写真 1枚を地図に出しています");
        expect(screen.getByTestId("map-photo-row")).not.toBeVisible();
        fireEvent.click(screen.getByRole("tab", { name: /^写真/ }));
        expect(screen.getByTestId("map-photo-row")).toBeVisible();
        expect(screen.getByTestId("map-spot-row")).not.toBeVisible();
    });

    it("読み込み中は地図も「ありません」も出さない", () => {
        saved.pending = true;
        show([pin("a")]);
        expect(screen.queryByTestId("photo-map")).toBeNull();
        expect(screen.getByRole("status").textContent).toContain("読み込み中");
        expect(screen.queryByText("地図に出せる場所がありません")).toBeNull();
    });

    it("失敗は失敗として出し、再試行を置く（0件と言わない）", () => {
        saved.failed = true;
        show([pin("a")]);
        expect(screen.getByText("行きたい場所を読み込めませんでした")).toBeTruthy();
        expect(screen.getByRole("button", { name: "もう一度読み込む" })).toBeTruthy();
        expect(screen.queryByText("地図に出せる場所がありません")).toBeNull();
    });

    it("座標のあるものが1つも無ければ、その旨と一覧への戻りを出す", () => {
        saved.slugs = ["SPOT-zzz"];
        show([pin("a")]);
        expect(screen.queryByTestId("photo-map")).toBeNull();
        expect(screen.getByText("地図に出せる場所がありません")).toBeTruthy();
        // 何が出せなかったかを、名前で言う
        expect(within(screen.getByTestId("saved-map-unplaced-list")).getByRole("link", { name: "名前SPOT-zzz" })).toBeInTheDocument();
        expect(screen.getAllByRole("link", { name: /一覧に戻る/ })[0].getAttribute("href")).toBe("/saved-spots");
    });

    it("未ログインはログインへ（戻り先つき）", () => {
        auth.isAuthenticated = false;
        show([pin("a")]);
        const link = screen.getByRole("link", { name: "ログインする" });
        expect(link.getAttribute("href")).toContain("/login");
        expect(link.getAttribute("href")).toContain(encodeURIComponent("/saved-spots"));
        // 新規登録も同じ所に1回で（札 journey.photo-ios#630、2026-11-15）
        expect(screen.getByRole("link", { name: "新規登録する" }).getAttribute("href")).toBe("/signup?next=%2Fsaved-spots");
    });
});
