import React from "react";
import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import type { Photo } from "@/lib/data/photos";

vi.mock("../../components/Thumb", () => ({ default: ({ photo }: { photo: Photo }) => <span data-thumb={photo.id} /> }));

/**
 * 🔴 **`<Link>` に印を付けてから数える。**
 *
 * 以前ここは `a.hasAttribute("data-prefetch")` が false であることで
 * 「素の `<a>` か」を見ていたが、**Next の `<Link>` はその属性を出さない**
 * （DOM に出るのは素の `<a href>`）ので、**`<a>` でも `<Link>` でも常に true**
 * ——柱を `<Link>` に戻す変異を当てても**13件とも緑**だった（実測）。
 *
 * だから本物の `<Link>` を、**見分けの付く印を持つ `<a>`** に置き換える。
 * こうすると「柱に印が無い」と「面の中には印が在る」を両方見られる
 * ——**後者が無いと、mock が効かなくなった日にまた何も検証しなくなる**
 * （`vi.mock` は黙る。台帳の「🔴 `vi.mock` は黙る」の節）。
 */
vi.mock("next/link", () => ({
    default: ({ href, children, prefetch, ...rest }: {
        href: string; children: React.ReactNode; prefetch?: boolean;
    } & React.AnchorHTMLAttributes<HTMLAnchorElement>) => {
        // `prefetch` は DOM の属性ではない（そのまま撒くと React が警告を出す）
        void prefetch;
        return <a data-next-link="1" href={typeof href === "string" ? href : ""} {...rest}>{children}</a>;
    },
}));

import DiscoverSections from "../DiscoverSections";

const photo = (id: string, extra: Partial<Photo> = {}): Photo => ({
    id, src: `https://cdn/${id}.jpg`, title: id, ...extra,
} as unknown as Photo);

const render1 = (photos: Photo[], map: Record<string, string> = {}) =>
    render(<DiscoverSections photos={photos} locale="ja" categoryDisplayMap={map} />);

vi.mock("../../components/GalleryGrid", () => ({
    default: ({ photos }: { photos: Photo[] }) =>
        <div data-testid="open-grid">{photos.map((p) => p.id).join(",")}</div>,
}));

// 2026-10-31 束 1 S4・S5・S7・S8: iOS の発見の面（撮影地 → おすすめ → 色 → 機材）
describe("段の順と、段へ飛ぶチップ", () => {
    const all = [
        photo("a", { location: "東京", dominantColor: "#3a7bd5", category: "landscape", exif: { focalLength: "24mm" } } as Partial<Photo>),
        photo("b", { location: "東京" }),
    ];
    const heading = (id: string, text: string) => <section aria-labelledby={id}><h2 id={id}>{text}</h2></section>;

    it("場所、季節、色、機材、構図のチップが、その順で段の見出しを指す", () => {
        render(<DiscoverSections photos={all} locale="ja" categoryDisplayMap={{}} places={heading("discover-places", "場所から探す")}
                                 seasons={heading("discover-seasons", "季節で探す")} composition={heading("discover-composition", "構図のガイド")} />);
        const links = [...screen.getByRole("navigation", { name: "探し方" }).querySelectorAll("a")];
        expect(links.map((a) => a.textContent)).toEqual(["場所", "季節", "色", "機材", "構図"]);
        for (const a of links) expect(document.getElementById(a.getAttribute("href")!.slice(1)), `${a.textContent} の行き先が無い`).toBeTruthy();
        expect(links.some((a) => a.hasAttribute("aria-current")), "頭では、どのチップにも印を付けない").toBe(false);
        // 押すと見出しへ焦点が移る
        fireEvent.click(links[2]);
        expect(document.activeElement?.id).toBe("discover-colors");
    });

    it("英語の名前", () => {
        render(<DiscoverSections photos={all} locale="en" categoryDisplayMap={{}} places={heading("discover-places", "x")} />);
        expect([...screen.getByRole("navigation", { name: "Browse by" }).querySelectorAll("a")].map((a) => a.textContent)).toEqual(["Places", "Colors", "Gear"]);
    });

    it("出す段が無いチップは出さない。段が1つなら、チップの列ごと出さない", () => {
        const { container } = render(<DiscoverSections photos={[]} locale="ja" categoryDisplayMap={{}} places={heading("discover-places", "場所から探す")} />);
        expect(screen.queryByTestId("search-jump")).toBeNull();
        expect([...container.querySelectorAll("h2")].map((h) => h.textContent)).toEqual(["場所から探す"]);
    });
});

describe("さがす: 発見の節", () => {
    it("撮影地の札は 3:2・角 14・名前は写真の下（明朝 17・写真に字を重ねない）・枚数を出さない", () => {
        const { container } = render1([
            photo("a", { location: "香川県 観音寺市 高屋神社" }), photo("b", { location: "香川県 観音寺市 高屋神社" }),
        ]);
        const card = container.querySelector('a[href*="/location/"]') as HTMLElement;
        const box = card.querySelector('[data-testid="place-photo"]')!;
        expect(box.className.split(/\s+/)).toEqual(expect.arrayContaining(["aspect-[3/2]", "rounded-xl"]));
        expect(box.textContent, "写真の上に字を重ねている").toBe("");
        const name = card.querySelector(".font-serif") as HTMLElement;
        expect(name.textContent).toBe("高屋神社");
        expect(name.style.fontSize).toBe("17px");
        expect(card.textContent, "枚数を外した").not.toMatch(/枚/);
    });

    it("🔴 国の名前だけの撮影地は札にしない（「フランス」の札を出さない・iOS の `spotName`）", () => {
        const { container } = render1([photo("a", { location: "フランス" }), photo("b", { location: "パリ" })]);
        const names = [...container.querySelectorAll('a[href*="/location/"]')].map((a) => a.textContent);
        expect(names).toEqual(["パリ"]);
    });

    it("🔴 同じ名前の撮影地は1枚の札にまとめる（「パリ」と「パリ, フランス」を2枚の「パリ」にしない）", () => {
        const { container } = render1([
            photo("a", { location: "パリ" }), photo("b", { location: "パリ" }), photo("c", { location: "パリ, フランス" }),
        ]);
        const names = [...container.querySelectorAll('a[href*="/location/"]')].map((a) => a.textContent);
        expect(names).toEqual(["パリ"]);
    });

    it("🔴 撮影地は枚数順。「人気」とは呼ばない（数えているのは枚数だけ）。見出しの右は「地図で見る」", () => {
        const { container } = render1([
            photo("a", { location: "東京" }), photo("b", { location: "東京" }), photo("c", { location: "パリ" }),
        ]);
        const links = [...container.querySelectorAll('a[href*="/location/"]')].map((a) => a.textContent);
        expect(links[0], "枚数順になっていない").toContain("東京");
        expect(container.textContent, "数えていない「人気」を名乗っている").not.toMatch(/人気|おすすめ観光スポット/);
        expect(screen.getByRole("link", { name: "地図で見る" }).getAttribute("href")).toBe("/map");
    });

    it("おすすめ（S4）: owner が選んだ写真をカテゴリごとに、切らずに高さをそろえた帯で・「すべて見る」はカテゴリの頁へ", () => {
        render1([
            photo("a", { category: "landscape", featured: true }), photo("b", { category: "landscape", featured: true }),
            photo("c", { category: "nature" }),
        ], { landscape: "風景" });
        const picks = screen.getByTestId("discover-picks");
        const tiles = [...picks.querySelectorAll("a")];
        expect(tiles.map((a) => a.getAttribute("href"))).toEqual(expect.arrayContaining([expect.stringContaining("a"), expect.stringContaining("b")]));
        // 大きさの分からない写真は 4:3 の枠
        expect(tiles[0].style.aspectRatio).toMatch(/^1\.3333/);
        expect(tiles[0].parentElement!.className.split(/\s+/)).toEqual(expect.arrayContaining(["w-[calc(160px*var(--f))]", "lg:w-(--l)"]));
        expect(tiles[0].parentElement!.style.getPropertyValue("--l")).not.toBe("");
        expect(screen.getByRole("heading", { name: "おすすめ" })).toBeTruthy();
        // 日本語の表示の眉はカテゴリの名前だけ（英字の PICKS を出さない・2026-12-02）
        expect(document.body.textContent).toContain("風景おすすめ");
        expect(document.body.textContent).not.toContain("PICKS");
    });

    it("色から探す（S8）: 写真の丸 64＋色の名前。押すとその色の写真が開き、押し直すと閉じる", () => {
        render1([
            photo("a", { dominantColor: "#3a7bd5", category: "landscape" }),
            photo("b", { dominantColor: "#ff8c00", category: "landscape" }),
            photo("c", { dominantColor: "#ff8c00", category: "food" }),
        ]);
        const colors = screen.getByTestId("discover-colors");
        const btns = [...colors.querySelectorAll("button")];
        expect(btns.map((b) => b.getAttribute("aria-label"))).toEqual(["青（空と海）、1枚", "オレンジ（夕日）、1枚"]);
        // 丸は 64 まで。列がそれより狭い幅（320）では列に合わせて縮む（固定だと隣の丸に重なった）
        const dot = btns[0].querySelector("span") as HTMLElement;
        expect(dot.className).toMatch(/w-full max-w-\[64px\] aspect-square/);
        expect(dot.style.width).toBe("");
        expect(colors.className, "5 等分の位置に左から").toContain("grid-cols-5");
        fireEvent.click(btns[1]);
        expect(btns[1].getAttribute("aria-pressed")).toBe("true");
        expect(screen.getByTestId("open-grid").textContent, "料理の写真は夕日に入れない").toBe("b");
        const shelf = screen.getByTestId("discover-open-shelf");
        // 棚の頭は iOS の形: 眉「色」→ 題「夕日」→ 枚数と色の名前
        expect(shelf.querySelector(".eyebrow")!.textContent).toBe("色");
        expect(shelf.querySelector("h3")!.textContent).toBe("夕日");
        expect(shelf.querySelector("h3 + p")!.textContent).toMatch(/1枚.*オレンジ/);
        expect(screen.queryByTestId("discover-shelf-sort"), "1枚の棚に並べ替えを出している").toBeNull();
        // 押した区画のすぐ下に開く（機材の下まで飛ばさない）
        expect(shelf.previousElementSibling!.contains(colors)).toBe(true);
        fireEvent.click(btns[1]);
        expect(screen.queryByTestId("open-grid")).toBeNull();
    });

    it("機材から探す（S7）: 札 3 枚（広角・標準・望遠と範囲）。押すとその焦点距離の写真。機種の索引へも行ける", () => {
        render1([
            photo("a", { exif: { camera: "SONY ILCE-7M3", focalLength: "24mm" } }),
            photo("b", { exif: { camera: "SONY ILCE-7M3", focalLength: "50mm" } }),
            photo("c", { exif: { camera: "Canon EOS R6", focalLength: "200mm" } }),
        ]);
        const gear = screen.getByTestId("discover-gear");
        const btns = [...gear.querySelectorAll("button")];
        expect(btns.map((b) => b.getAttribute("aria-label"))).toEqual(["広角で撮る 〜35mm", "標準で撮る 36〜70mm", "望遠で撮る 71mm〜"]);
        expect(btns[0].className).toContain("min-h-[96px]");
        fireEvent.click(btns[2]);
        expect(screen.getByTestId("open-grid").textContent).toBe("c");
        const shelf = screen.getByTestId("discover-open-shelf");
        expect(shelf.querySelector("h3")!.textContent).toBe("望遠で撮る");
        expect(shelf.querySelector("h3 + p")!.textContent).toMatch(/1枚.*焦点距離 71mm〜/);
        expect(shelf.textContent).toContain("遠くを引き寄せる");
        expect(screen.getByRole("link", { name: /機種で見る/ }).getAttribute("href")).toBe("/camera");
    });

    it("棚は並べ替えられる（人気で始まり、撮影日へ）", () => {
        render1([
            photo("old", { exif: { focalLength: "24mm" }, likes: 9, date: "2025-01-01" } as Partial<Photo>),
            photo("new", { exif: { focalLength: "28mm" }, likes: 1, date: "2026-01-01" } as Partial<Photo>),
        ]);
        fireEvent.click(screen.getByRole("button", { name: "広角で撮る 〜35mm" }));
        expect(screen.getByTestId("open-grid").textContent).toBe("old,new");
        fireEvent.click(screen.getByRole("button", { name: "撮影日" }));
        expect(screen.getByTestId("open-grid").textContent).toBe("new,old");
    });

    it("🔴 データが無い節は丸ごと出さない（空の枠を置かない）", () => {
        const { container } = render1([photo("a", { category: "landscape" })]);
        expect(container.querySelector('a[href*="/location/"]'), "撮影地が無いのに節が出ている").toBeNull();
        expect(screen.queryByTestId("discover-gear"), "機材が無いのに節が出ている").toBeNull();
        expect(screen.queryByText(/写真の多い撮影地/)).toBeNull();
    });

    it("代表写真は、その撮影地に入る写真から選ぶ（別の綴りで保存された写真にも当たる）", () => {
        const { container } = render1([photo("p1", { location: "パリ" }), photo("p2", { location: "パリ, フランス" })]);
        const card = container.querySelector('a[href*="/location/"]')!;
        expect(card.querySelector("[data-thumb]")?.getAttribute("data-thumb")).toBe("p1");
    });

    it("撮影地・おすすめのリンクは先読みしない（本物の `<Link>` を通る）", () => {
        const { container } = render1([photo("a", { location: "東京" }), photo("b", { location: "東京" })]);
        const links = [...container.querySelectorAll("a")];
        expect(links.length).toBeGreaterThan(0);
        for (const a of links) expect(a.getAttribute("data-next-link"), "素の <a> になっている").toBe("1");
    });
});

// アプリ v2 の節の見出し（iOS の `JPSectionHeading`）: 眉＋消える線 → 明朝 22 の題 → 灰の「すべて見る」
describe("さがす: 節の見出しはアプリ v2 の形", () => {
    it("眉（読み上げに出さない）・明朝の題・真鍮の「すべて見る」", () => {
        const { container } = render1([photo("a", { location: "香川県 観音寺市 高屋神社" })]);
        const heads = [...container.querySelectorAll('[data-testid="discover-section-head"]')];
        expect(heads.length).toBeGreaterThan(0);
        for (const h of heads) {
            const eb = h.querySelector("p.eyebrow")!;
            expect(eb, "眉が無い").toBeTruthy();
            expect(eb.className).toContain("eyebrow-line");
            expect(eb.getAttribute("aria-hidden")).toBe("true");
            const h2 = h.querySelector("h2")!;
            expect(h2.className).toContain("font-serif");
            expect((h2 as HTMLElement).style.fontSize).toBe("22px");
            const more = h.querySelector("a");
            // 色・季節など、実在する「すべて見る」ページがない節にはリンクを置かない。
            if (more) {
                expect(more.className).toContain("text-accent");
                expect(more.className).toContain("min-h-[44px]");
                expect(more.getAttribute("href")).toBeTruthy();
            } else {
                expect(["discover-colors"]).toContain(h.querySelector("h2")?.id);
            }
        }
    });
});
