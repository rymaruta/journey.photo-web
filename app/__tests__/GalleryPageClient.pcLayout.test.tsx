import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import { ja } from "../i18n/labels";
import { MOSAIC_HERO_SIZES } from "../components/gridSizes";
import { PAGE_BOX } from "../components/spotListShape";

/**
 * **PC は別設計**（owner の指示書 4・11・17:「PCではスマートフォン画面を
 * そのまま横に引き伸ばすのではなく、Webサイトとして最適なレイアウトを
 * 設計してください」）。ホームと「さがす」に入れたのは:
 *
 * | 画面 | < 1024px | ≥ 1024px |
 * |---|---|---|
 * | ホーム（ログイン前） | 1列 | 1列のまま、節ごとに PC の並び（2026-12-26） |
 * | 探す | 1列 | 見出しの右に検索欄とチップ、下は節ごとに PC の並び（2026-12-26） |
 *
 * ⚠️ **jsdom はメディアクエリを解かない**ので、ここで見られるのは
 * 「どういう木を組んだか」まで。実際の幅は Chromium で測ってある
 * （台帳の「PC の設計を入れた」の節に実測表）。だから
 * **クラス名そのものを見る**——`lg:` が落ちればこのテストが落ちる。
 */
const mockShowToast = vi.hoisted(() => vi.fn());

vi.mock("../auth/context", () => ({ useAuth: () => ({ isAuthenticated: false, userId: null, loading: false }) }));
vi.mock("../i18n/context", () => ({ useLocale: () => ({ locale: "ja", labels: ja }) }));
vi.mock("../../lib/hooks/useToast", () => ({ useToast: () => ({ showToast: mockShowToast }) }));
vi.mock("../components/GalleryModal", () => ({ default: () => null }));
vi.mock("../components/SearchParamWatcher", () => ({ default: () => null }));
vi.mock("@/lib/utils/log", () => ({ log: { warn: vi.fn(), error: vi.fn(), info: vi.fn() } }));

// **`GalleryGrid` は本物を使わない**が、`sizes` と列数は受け取って覚える
// ——この2つは対で変えないといけない（`gridSizes.ts`）
const gridProps = vi.hoisted(() => ({ sizes: "", columns: undefined as string | undefined }));
vi.mock("../components/GalleryGrid", () => ({
    default: (p: { sizes: string; columnsClassName?: string }) => {
        gridProps.sizes = p.sizes;
        gridProps.columns = p.columnsClassName;
        return <div data-testid="grid" />;
    },
}));

// **機材も入れておく。** 入れないと柱の「機材から探す」の節が
// 丸ごと出ず（データが無い節は描かない）、その節の見出しのリンクも
// 一緒に消える＝見張りが空回りする
const PHOTOS = [
    { id: "p1", src: "https://cdn/a.jpg", title: "あ", category: "landscape", location: "東京", tags: ["旅"], date: "2026-01-01", createdAt: "2026-01-01", exif: { camera: "SONY ILCE-7M3" } },
    { id: "p2", src: "https://cdn/b.jpg", title: "い", category: "landscape", location: "東京", tags: ["旅"], date: "2026-01-02", createdAt: "2026-01-02", exif: { camera: "SONY ILCE-7M3" } },
];
vi.mock("../../lib/hooks/usePhotos", () => ({ usePhotos: () => ({ photos: PHOTOS, loaded: true }) }));

const GalleryPageClient = (await import("../GalleryPageClient")).default;

beforeEach(() => {
    mockShowToast.mockReset();
    window.history.replaceState({}, "", "/");
    // **毎回まっさらにする。** 残したままだと、`GalleryGrid` が丸ごと
    // 描かれなくなっても前のテストが置いた値で下の検査が通る
    gridProps.sizes = "";
    gridProps.columns = undefined;
});

describe("PC の設計（指示書 4・11・17）", () => {
    describe("ホーム", () => {
        // 2026-12-26（板 Home_guest_pc）: ログインしていない人の PC は右の柱をやめ、頁の幅（中身 1120）を使う1列にした。
        // 横に引き伸ばさない約束は、それぞれの節が自分の PC の並び（大きい1枚の右に小さい4枚など）を持つことで守る
        it("🔴 PC でも右の柱を持たず、写真の並びは大きい1枚の右に小さい4枚（同じ節を2度描かない）", () => {
            const { container } = render(<GalleryPageClient surface="home" />);
            expect(container.querySelector("main aside"), "柱が残っている").toBeNull();
            const list = container.querySelector('[data-testid="home-latest"] ol')!;
            expect(list.className, "PC の並びが無い＝スマホの2列のまま横に伸びる").toMatch(/lg:grid-cols-/);
            expect(MOSAIC_HERO_SIZES, "`sizes` を対で動かしていない").toContain("662px");
        });

        it("🔴 「写真から探す」は幅によらず出す（以前は PC だけ。スマホの人には入口が無かった）", () => {
            render(<GalleryPageClient surface="home" />);
            const nav = screen.getByRole("navigation", { name: "写真から探す" });
            expect(nav.closest(".hidden"), "狭い画面で隠れている").toBeNull();
            for (const t of ["カテゴリ", "撮影地", "機材"]) expect(nav.textContent).toContain(t);
        });

        it("🔴 「写真から探す」の項目: 検索に出す集約ページへは直接、noindex のものは「さがす」の検索結果へ（2026-10-22）", () => {
            const { container } = render(<GalleryPageClient surface="home" />);
            const all = [...container.querySelectorAll("[data-testid=home-discover] a")].map((a) => a.getAttribute("href") ?? "");
            expect(all.length, "リンクが無い").toBeGreaterThan(0);
            for (const href of all) {
                expect(href, `想定外の行き先: ${href}`).toMatch(/^\/(search\?|(category|location|camera|tag)(\/[^/]+)?$)/);
            }
        });

        /**
         * 🔴 **トップから集約ページへ渡る1本。**
         *
         * 実ビルド（151 HTML・2026-09-22）で数えると、トップ →
         * `/category/*` `/location/*` `/camera/*` は **0本**だった。
         * 柱の項目は owner の指示で `/search?…` を向いていて、その
         * `/search` は `robots.txt` で `Disallow`＝行き止まり。
         * `/tag/*` だけは写真カードのチップで49本あった。
         *
         * **索引ページは実在する**（`app/category/page.tsx` ほか）ので、
         * 「すべて見る」は枠だけではない——`#125` で落とした死にコードと
         * 同じ形に戻っていないことを、ここで縛る。
         */
        it("🔴 節の見出しから索引ページへ行ける（トップ→集約ページの唯一の1本）", () => {
            const { container } = render(<GalleryPageClient surface="home" />);
            const hrefs = [...container.querySelectorAll("[data-testid=home-discover] a")].map((a) => a.getAttribute("href") ?? "");
            for (const want of ["/category", "/location", "/camera"]) {
                expect(hrefs, `${want} への「すべて見る」が無い`).toContain(want);
            }
            // 文言まで見る（枠だけ置いて押せない形に戻っていないこと）
            expect(container.querySelector("[data-testid=home-discover]")?.textContent ?? "").toContain("すべて見る");
        });
    });

    describe("さがす", () => {
        // 2026-10-31 束 1 W7（PC の幅の決まり）: 左の絞り込みの柱をやめ、電話と同じ 1 列の順（検索欄 → 対象 → 節 → 結果）
        it("🔴 PC でも左の柱を置かず、電話と同じ 1 列の順（検索欄 → 対象のチップ → 結果）", () => {
            const { container } = render(<GalleryPageClient surface="search" />);
            const surface = screen.getByTestId("search-surface");
            expect(surface.className).not.toMatch(/lg:grid/);
            expect(container.querySelector(".lg\\:sticky")).toBeNull();
            // 頭の段だけは PC で2列（左に見出し、右に検索欄とチップ・2026-12-26 の板 Search）。結果は入れない
            const headRow = screen.getByRole("heading", { level: 1 }).closest(".lg\\:grid")!;
            expect(headRow.contains(screen.getByRole("searchbox"))).toBe(true);
            expect(headRow.contains(screen.getByTestId("search-results-head"))).toBe(false);
            const field = screen.getByRole("searchbox");
            const scope = screen.getByTestId("search-scope");
            const head = screen.getByTestId("search-results-head");
            expect(field.compareDocumentPosition(scope) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
            expect(scope.compareDocumentPosition(head) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
        });

        it("🔴 グリッドの `sizes` と列数は対で「さがす」用のものを渡す（電話 2 列 → 768 で 3 → 1024 で 4・W3）", () => {
            render(<GalleryPageClient surface="search" />);
            expect(gridProps.columns, "列数を渡していない").toBe("grid-cols-2 md:grid-cols-3 lg:grid-cols-4");
            expect(gridProps.sizes, "容器が変わったのに `sizes` が据え置き").toContain("268px");
        });

        it("🔴 ホームと「さがす」は一覧の頁と同じ箱を使う", () => {
            // 中身 1120（箱 1184）＝観光スポットの一覧の頁と同じ箱（`PAGE_BOX`・2026-12-26）
            for (const surface of ["search", "home"] as const) {
                const r = render(<GalleryPageClient surface={surface} />);
                const cls = r.container.querySelector("main")!.className;
                expect(cls, `${surface}: 頁の箱が違う`).toContain(PAGE_BOX);
                r.unmount();
            }
        });
    });

    describe("見出し", () => {
        it("🔴 「さがす」の見出しはトップと別の文", () => {
            const home = render(<GalleryPageClient surface="home" />);
            const homeH1 = [...home.container.querySelectorAll("h1")].map((h) => h.textContent);
            home.unmount();
            render(<GalleryPageClient surface="search" />);
            const searchH1 = [...screen.getAllByRole("heading", { level: 1 })].map((h) => h.textContent);
            expect(searchH1[0], "トップと同じ見出しを名乗っている").not.toBe(homeH1[0]);
            expect(searchH1[0]).toBe("写真を探す");
        });

        it("サイトの一言（`subtitle`）はトップにだけ置く", () => {
            const { container } = render(<GalleryPageClient surface="search" />);
            expect(container.querySelector("#site-subtitle"), "「さがす」にサイトの看板が出ている").toBeNull();
        });
    });
});
