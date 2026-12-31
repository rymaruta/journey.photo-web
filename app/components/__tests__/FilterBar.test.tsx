import React from "react";
import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import FilterBar from "../FilterBar";
import type { FilterValues } from "../../../lib/types/gallery";

const baseValues: FilterValues = { category: "all", selectedTags: [], query: "", sort: "new", scope: "all" };

function setup(over: Partial<React.ComponentProps<typeof FilterBar>> = {}) {
    const onChange = vi.fn();
    render(
        <>
        {/* 並べ替えは、写真の見出しの右（この id の置き場）へ描かれる */}
        <div id="search-sort-slot" />
        <FilterBar
            categories={["nature", "landscape"]}
            tags={["swan", "lake", "moss", "tree", "paris", "night", "igloo", "sauna"]}
            values={baseValues}
            onChange={onChange}
            locale="ja"
            {...over}
        />
        </>,
    );
    return { onChange };
}

describe("FilterBar", () => {
    it("チップは iOS の色: 未選択は白7%＋白8%の縁＋#D4D4D4、選択中は暗い真鍮の地＋真鍮の600", () => {
        setup({ values: { ...baseValues, category: "nature", selectedTags: ["swan"] } });
        const cls = (el: HTMLElement) => el.className.split(/\s+/);
        for (const off of [screen.getByRole("switch", { name: /lake/ })]) {
            expect(cls(off)).toEqual(expect.arrayContaining(["bg-chip", "text-chip-text", "ring-1", "ring-inset", "ring-line"]));
            expect(off.className).not.toContain("bg-white/[0.07]");
            // キーボードの輪がある（以前は focus:ring-0 で、Tab で移ると縁まで消えていた）
            expect(cls(off)).toEqual(expect.arrayContaining(["focus-visible:ring-2", "focus-visible:ring-accent"]));
            expect(cls(off)).not.toContain("focus:ring-0");
        }
        for (const on of [screen.getByRole("switch", { name: /swan/ })]) {
            expect(cls(on)).toEqual(expect.arrayContaining(["bg-accent-soft", "text-accent", "font-semibold", "ring-accent/55"]));
            expect(cls(on)).not.toContain("ring-line");
            // 輪は内側（外側だと行で上下が切れる）
            expect(cls(on)).toEqual(expect.arrayContaining(["ring-inset", "focus-visible:ring-2", "focus-visible:ring-accent"]));
            expect(on.querySelector('[data-testid="chip-check"]'), "選んだチップに印が無い").toBeTruthy();
        }
    });

    it("カテゴリは丸 56＋名前 12。写真はその分類の1枚、選ぶと白い輪", () => {
        const cover = { id: "c1", src: "https://journey-photo.com/uploads/c1.jpg" } as never;
        setup({ values: { ...baseValues, category: "nature" }, categoryCovers: { nature: cover } });
        const on = screen.getByRole("button", { name: "自然" }), off = screen.getByRole("button", { name: "風景" });
        const dot = (b: HTMLElement) => b.querySelector('[data-testid="category-circle"]')!;
        expect(dot(on).className.split(/\s+/)).toEqual(expect.arrayContaining(["w-[56px]", "h-[56px]", "rounded-full", "ring-white"]));
        expect(dot(off).className).not.toContain("ring-white");
        expect(dot(on).childElementCount, "写真が無い").toBeGreaterThan(0);
        expect(dot(off).childElementCount, "写真の無い分類に写真を出している").toBe(0);
        expect(on.style.fontSize).toBe("12px");
        expect(on.textContent).toBe("自然");
    });

    it("検索欄を押す、字を打つ、↓ で候補を開き（焦点が入っただけでは開かない）、確定キーで待たずに語を送る。キャンセルは欄を空にする", () => {
        const onOpenSearch = vi.fn(), onSubmitSearch = vi.fn(), onCancelSearch = vi.fn();
        const { onChange } = setup({ onOpenSearch, onSubmitSearch, onCancelSearch });
        const field = screen.getByRole("searchbox") as HTMLInputElement;
        fireEvent.focus(field);
        expect(onOpenSearch, "Tab で通り抜けただけで開いた").not.toHaveBeenCalled();
        fireEvent.click(field);
        expect(onOpenSearch).toHaveBeenCalledTimes(1);
        fireEvent.change(field, { target: { value: "京都" } });
        fireEvent.keyDown(field, { key: "Enter" });
        expect(onChange).toHaveBeenCalledWith({ query: "京都" });
        expect(onSubmitSearch).toHaveBeenCalledWith("京都");
        fireEvent.click(screen.getByRole("button", { name: "キャンセル" }));
        expect(onCancelSearch).toHaveBeenCalledTimes(1);
        expect(field.value).toBe("");
    });

    it("候補が閉じているときの ↓ と、字を打ったときも候補を開く", () => {
        const onOpenSearch = vi.fn();
        setup({ onOpenSearch });
        const field = screen.getByRole("searchbox");
        fireEvent.keyDown(field, { key: "ArrowDown" });
        expect(onOpenSearch).toHaveBeenCalledTimes(1);
        fireEvent.change(field, { target: { value: "京" } });
        expect(onOpenSearch).toHaveBeenCalledTimes(2);
        fireEvent.change(field, { target: { value: "" } });
        expect(onOpenSearch).toHaveBeenCalledTimes(2);
    });

    it("「すべて」と各カテゴリのチップが描画され、選択中に aria-pressed が付く", () => {
        setup();
        expect(screen.getByRole("button", { name: "すべて" })).toHaveAttribute("aria-pressed", "true");
        expect(screen.getByRole("button", { name: "自然" })).toHaveAttribute("aria-pressed", "false");
        expect(screen.getByRole("button", { name: "風景" })).toBeInTheDocument();
    });

    it("カテゴリチップのクリックで onChange が呼ばれる", () => {
        const { onChange } = setup();
        fireEvent.click(screen.getByRole("button", { name: "自然" }));
        expect(onChange).toHaveBeenCalledWith({ category: "nature" });
    });

    it("タグチップのクリックで selectedTags がトグルされる", () => {
        const { onChange } = setup();
        fireEvent.click(screen.getByRole("switch", { name: /swan/ }));
        expect(onChange).toHaveBeenCalledWith({ selectedTags: ["swan"] });
    });

    it("選択済みタグをクリックすると解除される", () => {
        const { onChange } = setup({ values: { ...baseValues, selectedTags: ["swan"] } });
        fireEvent.click(screen.getByRole("switch", { name: /swan/ }));
        expect(onChange).toHaveBeenCalledWith({ selectedTags: [] });
    });

    // **同じタグが2つに割れていた。** 集約ページの404救済は
    // `?tags=<スラッグ>` に振り替えるので、選択が `mount-fuji`、チップが
    // `Mount Fuji` という食い違いが普通に起きる。完全一致で見ていた頃は、
    // 生のチップが未選択のまま並び、押しても外れずに**2つ目が足される**
    // だけだった。
    it("スラッグ形で選ばれていても、生のタグのチップが選択済みになる", () => {
        setup({ tags: ["Mount Fuji", "night"], values: { ...baseValues, selectedTags: ["mount-fuji"] } });
        expect(screen.getByRole("switch", { name: /Mount Fuji/ }),
            "同じタグなのに選択済みになっていない").toHaveAttribute("aria-checked", "true");
    });

    it("スラッグ形の選択を、生のタグのチップから解除できる", () => {
        const { onChange } = setup({
            tags: ["Mount Fuji", "night"],
            values: { ...baseValues, selectedTags: ["mount-fuji"] },
        });
        fireEvent.click(screen.getByRole("switch", { name: /Mount Fuji/ }));
        expect(onChange, "押しても外れず、2つ目が足されている").toHaveBeenCalledWith({ selectedTags: [] });
    });

    it("大文字違いも同じタグとして扱う", () => {
        setup({ tags: ["Fuji"], values: { ...baseValues, selectedTags: ["fuji"] } });
        expect(screen.getByRole("switch", { name: /Fuji/ })).toHaveAttribute("aria-checked", "true");
    });

    it("渡されたタグはすべて1行に並ぶ（展開ボタンは廃止）", () => {
        setup(); // 8 タグ
        expect(screen.getByRole("switch", { name: /swan/ })).toBeInTheDocument();
        expect(screen.getByRole("switch", { name: /sauna/ })).toBeInTheDocument();
        expect(screen.queryByRole("button", { name: "Show" })).toBeNull();
        expect(screen.queryByRole("button", { name: "閉じる" })).toBeNull();
    });

    it("クリアボタンはタグ選択時のみ表示され、クリックで全解除する", () => {
        const { onChange } = setup({ values: { ...baseValues, selectedTags: ["swan", "lake"] } });
        const clear = screen.getByRole("button", { name: "タグを外す" });
        fireEvent.click(clear);
        expect(onChange).toHaveBeenCalledWith({ selectedTags: [] });
    });

    it("タグ未選択ならクリアボタンは出ない", () => {
        setup();
        expect(screen.queryByRole("button", { name: "タグを外す" })).toBeNull();
    });

    // 以前は辞書に actions が無く、日本語UIでも英語の "Clear" が出ていた。
    // 言語ごとに正しい文言が出ることを固定する。
    it("クリアボタンの文言は言語で切り替わる", () => {
        setup({ locale: "en", values: { ...baseValues, selectedTags: ["swan"] } });
        expect(screen.getByRole("button", { name: "Clear tags" })).toBeInTheDocument();
        expect(screen.queryByRole("button", { name: "タグを外す" })).toBeNull();
    });

    // 欄の ✕ と段の「タグを外す」は、消えるものが違う
    it("欄の ✕ は「検索を消す」。言葉だけを消し、選んだタグは残す", () => {
        vi.useFakeTimers();
        try {
            const { onChange } = setup({ values: { ...baseValues, query: "京都", selectedTags: ["swan"] } });
            fireEvent.click(screen.getByRole("button", { name: "検索を消す" }));
            vi.advanceTimersByTime(350);
            expect(onChange).toHaveBeenCalledWith({ query: "" });
            expect(onChange).not.toHaveBeenCalledWith(expect.objectContaining({ selectedTags: [] }));
        } finally {
            vi.useRealTimers();
        }
    });

    it("検索入力は300msのデバウンス後に onChange が呼ばれる", async () => {
        vi.useFakeTimers();
        try {
            const { onChange } = setup();
            fireEvent.change(screen.getByRole("searchbox"), { target: { value: "京都" } });
            expect(onChange).not.toHaveBeenCalled();
            vi.advanceTimersByTime(350);
            expect(onChange).toHaveBeenCalledWith({ query: "京都" });
        } finally {
            vi.useRealTimers();
        }
    });

    it("並び替えメニューを開いて選択できる", () => {
        const { onChange } = setup();
        fireEvent.click(screen.getByRole("button", { name: /新しい順/ }));
        fireEvent.click(screen.getByRole("option", { name: "古い順" }));
        expect(onChange).toHaveBeenCalledWith({ sort: "old" });
    });
});

// **外側タップで閉じるのが `mousedown` だけだった。**
//
// iOS は「押せない要素」に互換マウスイベントを合成しないことがあるので、
// グリッドの余白をタップしても閉じない（このリポジトリは `globals.css` に
// 「button/a に cursor:pointer が無いとタップが効かない」という同種の記録を
// 既に持っている）。スマホには Esc も無いので、閉じ損なうと開きっぱなし。
describe("並び替えメニューを閉じる", () => {
    it("外側の pointerdown で閉じる", () => {
        setup();
        fireEvent.click(screen.getByRole("button", { name: /並べ替え/ }));
        expect(screen.getByRole("listbox")).toBeInTheDocument();

        fireEvent.pointerDown(document.body);

        expect(screen.queryByRole("listbox"), "外側をタップしても閉じない").toBeNull();
    });

    it("メニューの中の pointerdown では閉じない", () => {
        setup();
        fireEvent.click(screen.getByRole("button", { name: /並べ替え/ }));
        const menu = screen.getByRole("listbox");

        fireEvent.pointerDown(menu);

        expect(screen.getByRole("listbox"), "中を触っただけで閉じている").toBeInTheDocument();
    });
});

/**
 * **`aria-controls` は、指す先が在るときだけ書く。**
 *
 * 並び替えの一覧（`id="sort-menu"`）は開いたときだけ描かれる。無条件に
 * 書いていたので、**閉じているトップページ**が存在しない id を指していた
 * （2026-09-12 に `out/` の141ページを走査して判明。`HeaderNav` と同じ形が
 * 2か所にあった）。状態は `aria-expanded` が伝える。
 */
describe("並び替えボタンの aria-controls", () => {
    it("閉じている間は、存在しない id を指さない", () => {
        setup();
        const btn = screen.getByRole("button", { expanded: false, name: /並べ替え 新しい順/ });
        expect(btn.getAttribute("aria-controls"), "閉じているのに id を指している").toBeNull();
        expect(document.getElementById("sort-menu")).toBeNull();
    });

    it("開いたら指す。そしてその id は実在する", () => {
        setup();
        fireEvent.click(screen.getByRole("button", { expanded: false, name: /並べ替え 新しい順/ }));
        const btn = screen.getByRole("button", { expanded: true });
        const ref = btn.getAttribute("aria-controls");
        expect(ref, "開いているのに指していない").toBe("sort-menu");
        expect(document.getElementById(ref!), "指す先が存在しない").not.toBeNull();
    });
});

/**
 * **PC の形**（2026-12-26 の板 Search_results_pc）。jsdom はメディアクエリを解かないので、ここで見られるのはクラスまで。
 * 位置は実ブラウザの絵で板と見比べた
 */
describe("PC の形", () => {
    it("🔴 並べ替えの一覧は右にそろえる（ボタンは頁の右の端なので、左にそろえると画面の外へ出る）", () => {
        setup();
        fireEvent.click(screen.getByRole("button", { expanded: false, name: /並べ替え/ }));
        const cls = document.getElementById("sort-menu")!.className.split(/\s+/);
        expect(cls).toContain("right-0");
        expect(cls).not.toContain("lg:left-0");
    });

    it("🔴 チップの段は PC で折り返す（横に送るのは指の作法）", () => {
        setup();
        const rows = [...document.querySelectorAll("div")].filter((d) => d.className.includes("overflow-x-auto"));
        expect(rows.length, "横に送る段が見つからない").toBeGreaterThan(0);
        for (const r of rows) {
            // 送る箱を PC では無かったことにし（`contents`）、チップを外の折り返す箱へ直に並べる
            expect(r.className, "PC でも横に送る箱のまま").toContain("lg:contents");
            expect(r.parentElement!.className, "PC で折り返させていない").toContain("lg:flex-wrap");
        }
    });

    it("カテゴリもタグも無ければ、名前だけの段を出さない", () => {
        setup({ categories: [], tags: [] });
        expect(screen.queryByTestId("search-category-chips")).toBeNull();
        expect(screen.queryByTestId("filter-tag-chips")).toBeNull();
    });
});
