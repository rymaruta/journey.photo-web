import React from "react";
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup, waitFor, within } from "@testing-library/react";
import { renderToStaticMarkup } from "react-dom/server";

vi.mock("next/link", () => ({
    default: ({ href, children, ...rest }: { href: string; children: React.ReactNode; prefetch?: boolean }) => {
        const attrs: Record<string, unknown> = { ...rest };
        delete attrs.prefetch;
        return <a href={href} {...attrs}>{children}</a>;
    },
}));

import SpotIndexPage from "../spots/page";
import SpotAreaPage from "../spots/area/[area]/page";
import { LocaleProvider } from "../i18n/context";
import SpotIndexClient from "../components/SpotIndexClient";
import SpotAreaIndexClient from "../components/SpotAreaIndexClient";
import { spotAreas, visibleSpotsInArea, spotIndexItemsForArea, type SpotIndexItem, type SpotArea } from "../../lib/data/spotLink";
import { spotIndexPhotos, COUNTRY_TILES, SEASON_SHELF, type SpotIndexPhotos } from "../../lib/data/spotIndexPhotos";
import { countryTopics, homeSeasonalSpots, spotIndexTopics, cityLinksForPrefecture } from "../../lib/data/spotTopics";
import { OVERSEAS_SLUG } from "../../lib/data/prefectures";

/**
 * 🔴 **撮影スポットの入口（`/spots`）と県の頁を写真の格子にした**（2026-11-10・札 rymaruta/journey.photo-ios#516 の案A・owner 承認）。
 *
 * 見張ること:
 * - **検索の入口を落とさない**: 県名・件数・スポット名のリンク、畳んだ切り口のリンクが静的 HTML に全部ある
 * - **写真の出典（CC BY・CC BY-SA）は畳まず常に出る**（2026-11-10 秘書室の判断）。札の「出典」は実在する行を指す
 * - **写真が無い・読めない札は「名前だけの札」**（壊れた画像の印を出さない）。水和の前に読み損ねた写真も拾う
 */
const dom = (html: string) => {
    const el = document.createElement("div");
    el.innerHTML = html;
    return el;
};

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe("/spots の静的 HTML", () => {
    const html = renderToStaticMarkup(<LocaleProvider><SpotIndexPage /></LocaleProvider>);
    const root = dom(html);
    const photos = spotIndexPhotos(new Date());

    it("国内の全県の札が、県名と件数を持つ県の頁へのリンクで出る", () => {
        const areas = spotAreas().filter((a) => a.slug !== OVERSEAS_SLUG);
        expect(areas.length).toBeGreaterThan(40);
        for (const a of areas) {
            const link = root.querySelector(`a[data-testid="spots-area-tile"][href="/spots/area/${a.slug}"]`);
            expect(link, a.slug).not.toBeNull();
            expect(link!.textContent, a.slug).toContain(a.name);
            expect(link!.textContent, a.slug).toContain(`${a.count}か所`);
        }
        // 写真のある県は写真の札（0 なら代表写真の選び方が繋がっていない）
        const withPhoto = root.querySelectorAll('a[data-testid="spots-area-tile"][data-photo="1"] img');
        expect(withPhoto.length).toBe(Object.keys(photos.areaCovers).length);
        expect(withPhoto.length).toBeGreaterThan(40);
        for (const img of withPhoto) {
            expect(img.getAttribute("loading")).toBe("lazy");
            // 🔴 写真の上に字も押せる物も重ねない（2026-12-26 の板）
            expect(img.parentElement!.textContent).toBe("");
            expect(img.parentElement!.children).toHaveLength(1);
        }
        // 🔴 電話の3列の札は、3倍の細かさの画面で 360 の版（`tile`）。480 の版になると、48枚で約1MB 増える
        const small = root.querySelector('a[href="/spots/area/aomori"] img')!;
        const need = 390 * 3 * Number(small.getAttribute("sizes")!.match(/(\d+)vw$/)![1]) / 100;
        expect(need).toBeGreaterThan(240);
        expect(need).toBeLessThanOrEqual(360);
        expect(small.getAttribute("srcset")).toMatch(/\/spots\/tile\/[^ ]+\.avif 360w/);
    });

    // 2026-12-02 判断（札 journey.photo-ios#797・アプリの `PrefectureAreas`）: 地方は9つ。中部は北陸、甲信越、東海の小見出し。
    // 北海道と沖縄は、電話では見出しと写真が横に並ぶ1枚（2026-12-26 の板から見出しがある）。以前は北海道を東北の節に、沖縄を九州の節にまとめていた
    it("🔴 地方はアプリと同じ9つ（北海道、東北、関東、中部、近畿、中国、四国、九州、沖縄）", () => {
        const heads = [...root.querySelectorAll("h2[id^='spots-region-']")].map((h) => h.id.replace("spots-region-", ""));
        expect(heads).toEqual(["北海道", "東北", "関東", "中部", "近畿", "中国", "四国", "九州", "沖縄", "overseas"]);
        const solo = [...root.querySelectorAll('[data-testid="spots-solo-area"] h2')].map((h) => h.id);
        expect(solo).toEqual(["spots-region-北海道", "spots-region-沖縄"]);
        const jumps = [...root.querySelectorAll('[data-testid="spots-jump-band"] a')].map((a) => a.textContent);
        expect(jumps.slice(0, 10)).toEqual(["北海道", "東北", "関東", "中部", "近畿", "中国", "四国", "九州", "沖縄", "海外"]);
        for (const a of root.querySelectorAll('[data-testid="spots-jump-band"] a')) {
            const id = decodeURIComponent(a.getAttribute("href")!.slice(1));
            expect(root.querySelector(`[id="${id}"]`), `飛び先が無い: ${id}`).not.toBeNull();
        }
        // 県の一覧の見出しと近道に、8地方の鍵の名前（「北海道と東北」「九州と沖縄」）を出さない。
        // 季節やテーマの地方別の頁（URL が `kyushu-okinawa` の頁）は URL と検索の入口なので、名前もそのまま
        const listWords = [...root.querySelectorAll("h2[id^='spots-region-'], [data-testid='spots-jump-band']")].map((e) => e.textContent).join("");
        expect(listWords).not.toContain("北海道と東北");
        expect(listWords).not.toContain("九州と沖縄");
    });

    it("🔴 北海道と沖縄も見出しを持ち、県の札は1枚。沖縄は九州の節に入らない", () => {
        for (const slug of ["hokkaido", "okinawa"]) {
            const tile = root.querySelector(`a[href="/spots/area/${slug}"]`)!;
            expect(tile.getAttribute("data-solo"), slug).toBe("1");
            // 電話は見出しの下に幅いっぱいの 2.6:1（iOS と同じ・2026-12-31）、PC はほかの県と同じ正方形
            const frame = tile.querySelector("img")!.parentElement!.className;
            expect(frame, slug).toContain("aspect-[2.6/1]");
            expect(frame, slug).toContain("lg:aspect-square");
            const section = tile.closest("section")!;
            expect(section.querySelectorAll("h2"), slug).toHaveLength(1);
            expect(section.querySelectorAll("a[data-testid='spots-area-tile']"), slug).toHaveLength(1);
        }
        const kyushu = root.querySelector("#spots-region-九州")!.closest("section")!;
        expect(kyushu.querySelector('a[href="/spots/area/okinawa"]')).toBeNull();
        expect(kyushu.querySelector('a[href="/spots/area/kagoshima"]')).not.toBeNull();
        const aomori = root.querySelector('a[href="/spots/area/aomori"]')!;
        expect(aomori.getAttribute("data-solo")).toBeNull();
        // 角は板の 14（JPRadius.m「写真の札」・段の名前 rounded-xl＝14px）
        expect(aomori.querySelector("img")!.parentElement!.className).toContain("aspect-square");
        expect(aomori.querySelector("img")!.parentElement!.className).toContain("rounded-xl");
    });

    it("🔴 PC は9列。地方が使う列は県の数と同じで、6段に収まる（1枚だけ次の段に落ちない）", () => {
        const spans = [...root.querySelectorAll('[data-testid="spots-domestic"] section')].map((el) => {
            const span = Number(el.className.match(/lg:col-span-(\d)/)![1]);
            expect(span).toBe(el.querySelectorAll('a[data-testid="spots-area-tile"]').length);
            return span;
        });
        const lines: number[] = [];
        for (const n of spans) {
            if (lines.length > 0 && lines[lines.length - 1] + n <= 9) lines[lines.length - 1] += n; else lines.push(n);
        }
        expect(lines).toEqual([7, 7, 9, 7, 9, 8]);
    });

    it("地方の見出しに県の数え方（1都6県、2府5県）を出す", () => {
        expect(root.querySelector("#spots-region-関東")!.textContent).toMatch(/^関東1都6県[\d,]+か所$/);
        expect(root.querySelector("#spots-region-近畿")!.textContent).toMatch(/^近畿2府5県[\d,]+か所$/);
        expect(root.querySelector("#spots-region-東北")!.textContent).toMatch(/^東北6県[\d,]+か所$/);
    });

    it("🔴 中部は北陸、甲信越、東海の小見出し。三重県は近畿のまま", () => {
        const chubu = root.querySelector("#spots-region-中部")!.closest("section")!;
        const subs = [...chubu.querySelectorAll('[data-testid="spots-subarea"]')];
        expect(subs.map((h) => h.textContent)).toEqual(["北陸", "甲信越", "東海"]);
        const under = (h: Element) => [...h.parentElement!.nextElementSibling!.querySelectorAll("a[data-testid='spots-area-tile']")].map((a) => a.getAttribute("href")!.split("/").pop());
        expect(under(subs[0])).toEqual(["toyama", "ishikawa", "fukui"]);
        expect(under(subs[1])).toEqual(["niigata", "nagano", "yamanashi"]);
        expect(under(subs[2])).toEqual(["gifu", "shizuoka", "aichi"]);
        const kinki = root.querySelector("#spots-region-近畿")!.closest("section")!;
        expect(kinki.querySelector('a[href="/spots/area/mie"]')).not.toBeNull();
        expect(kinki.querySelector('[data-testid="spots-subarea"]')).toBeNull();
    });

    it(`海外は件数の多い ${COUNTRY_TILES} か国の札と、「すべての国と地域を見る」の札`, () => {
        const top = countryTopics().slice(0, COUNTRY_TILES);
        const tiles = [...root.querySelectorAll('a[data-testid="spots-country-tile"]')];
        expect(tiles.map((a) => a.getAttribute("href"))).toEqual(top.map((c) => `/spots/area/overseas/${c.code}`));
        tiles.forEach((a, i) => {
            expect(a.textContent).toContain(top[i].name);
            expect(a.textContent).toContain(`${top[i].spots.length}か所`);
        });
        const all = root.querySelector('a[data-testid="spots-all-countries"]')!;
        expect(all.getAttribute("href")).toBe("/spots/area/overseas");
        expect(all.textContent).toBe(`すべての国と地域を見る${countryTopics().length}の国と地域`);
    });

    it("今の季節の棚はホームと同じ選び方（homeSeasonalSpots）", () => {
        const want = homeSeasonalSpots(new Date(), undefined, SEASON_SHELF)!;
        const cards = [...root.querySelectorAll('a[data-testid="season-shelf-card"]')];
        expect(cards.map((a) => a.getAttribute("href"))).toEqual(want.spots.map((s) => `/spots/${s.slug}`));
        expect(root.querySelector('[data-testid="spots-season-shelf"] a[href="' + want.href + '"]')).not.toBeNull();
    });

    // 2026-12-26: 横に流す枠は上下も切るので、札の外側に描くキーボードの枠（2px）が上・左・下で消えていた（実ブラウザで確認）
    it("季節の棚は、キーボードの枠が切れない余白を上下と PC の左右に持つ", () => {
        const row = root.querySelector('[data-testid="season-shelf-row"]')!.className.split(" ");
        for (const c of ["overflow-x-auto", "py-1", "lg:px-1", "lg:scroll-px-1"]) expect(row).toContain(c);
        for (const c of ["lg:px-0", "lg:overflow-visible"]) expect(row).not.toContain(c);
    });

    it("畳んだ切り口（季節・桜紅葉雪・季節とテーマ・市区町村・テーマ）のリンクは HTML に全部ある", () => {
        const t = spotIndexTopics();
        const links = [...t.seasons, ...t.sakura, ...t.momiji, ...t.snow, ...t.seasonThemes, ...t.cities, ...t.themes.flatMap((g) => g.links)];
        expect(links.length).toBeGreaterThan(100);
        const index = root.querySelector('[data-testid="spots-topic-index"]')!;
        // 行き先は1回だけ集めて引く（1本ずつ querySelector で探すと、本数の2乗で遅くなり、混んだ CI で 5 秒を超えた）
        const hrefs = new Set(Array.from(index.querySelectorAll("a[href]"), (a) => a.getAttribute("href")));
        expect(links.map((l) => l.href).filter((href) => !hrefs.has(href))).toEqual([]);
        // 段は <details>。4本だけの「季節」を最初から開き、ほかは閉じておく（段の数は頁の数で言う）
        const folds = index.querySelectorAll("details");
        expect(folds.length).toBeGreaterThanOrEqual(4);
        expect([...folds].filter((d) => d.hasAttribute("open")).map((d) => d.id)).toEqual(["spots-by-season"]);
        for (const d of folds) expect(d.querySelector("summary")!.textContent, d.id).toMatch(/\d+ページ$/);
    });

    it("🔴 写真の出典は畳まずに出て、札の「出典」はどれも実在する行を指す", () => {
        const credits = root.querySelector('[data-testid="photo-credits"]')!;
        expect(credits).not.toBeNull();
        expect(credits.closest("details"), "写真の出典が畳まれている").toBeNull();
        const items = credits.querySelectorAll('[data-testid="photo-credit-item"]');
        expect(items.length).toBe(photos.credits.length);
        expect(items.length).toBeGreaterThan(20);
        photos.credits.forEach((c, i) => {
            expect(items[i].id).toBe(`photo-credit-${c.key}`);
            expect(items[i].textContent).toContain(c.name);
            expect(items[i].textContent).toContain(c.credit.author);
            if (c.credit.license) expect(items[i].textContent).toContain(c.credit.license);
        });
        const marks = [...root.querySelectorAll('a[data-testid="credit-link"]')];
        // 出典の要る写真の札には全部「出典」（棚・県・国）
        const needMark = [...(photos.seasonal?.spots.map((s) => s.cover) ?? []), ...Object.values(photos.areaCovers), ...photos.countries.flatMap((c) => c.cover ? [c.cover] : [])]
            .filter((c) => c.creditKey).length;
        expect(marks.length).toBe(needMark);
        for (const m of marks) {
            const id = m.getAttribute("href")!.slice(1);
            expect(root.querySelector(`[id="${id}"]`), id).not.toBeNull();
            // 「出典」は札のリンクの外（リンクの中にリンクを入れない）
            expect(m.parentElement!.closest("a")).toBeNull();
        }
    });

    it("札に渡すのは写真の場所と出典の鍵だけ（出典の中身は一覧に1回）", () => {
        const keys = new Set<string>();
        for (const c of Object.values(photos.areaCovers)) for (const k of Object.keys(c)) keys.add(k);
        expect([...keys].sort()).toEqual(["creditKey", "creditName", "src"]);
        expect(new Set(photos.credits.map((c) => c.key)).size).toBe(photos.credits.length);
    });

    // 2026-11-10 確かめ役の指摘 1: 北海道の札の写真の代替文が「阿寒湖」で、読み上げが「阿寒湖 北海道 120」になっていた
    it("🔴 札の写真は飾り（alt が空）——棚・県・国の写真のどれも", () => {
        const imgs = root.querySelectorAll('img[data-testid="spot-photo"]');
        expect(imgs.length).toBeGreaterThan(40);
        for (const img of imgs) expect(img.getAttribute("alt"), img.getAttribute("src")!).toBe("");
    });

    // 2026-11-10 確かめ役の指摘 4: 出典の読み上げが札の名前（北海道）だけで、何の写真か言っていなかった
    it("県の札の「出典」は「写真の出典: 写っているスポット（県）」と読む", () => {
        const hk = photos.areaCovers.hokkaido;
        expect(hk?.creditKey).toBeTruthy();
        const mark = root.querySelector('a[data-testid="spots-area-tile"][href="/spots/area/hokkaido"]')!.parentElement!
            .querySelector('a[data-testid="credit-link"]')!;
        expect(mark.getAttribute("aria-label")).toBe(`写真の出典: ${hk.creditName}（北海道）`);
    });

    // 2026-11-10 確かめ役の指摘 2: 出典の説明が内部の呼び名（「札の写真の…」）だった
    it("🔴 画面の文・読み上げに内部の呼び名「札」を出さない（地名の札幌・札所などは除く）", () => {
        expect(root.querySelector('[data-testid="photo-credits"] > p')!.textContent)
            .toBe("写真の作者とライセンスです。写真の下の「出典」を押すと、ここのその写真の行へ移ります。");
        const texts = [root.textContent ?? "", ...[...root.querySelectorAll("[aria-label]")].map((e) => e.getAttribute("aria-label")!)];
        for (const t of texts) expect(t.replace(PLACE_FUDA, "")).not.toContain("札");
    });
});

/** 地名・寺社の語に入る「札」（札幌・札所など）。画面の文に出る「札」の見張りから外す */
const PLACE_FUDA = /札(幌|所|沼|内|前|苅|弦|滑|比内|楽|森|実|的)|(棟|高|絵|お)札/g;

describe("県の頁の静的 HTML（全県）", () => {
    it("どの県でも、スポット名のリンクが全部あり、写真の出典が畳まずに出て、市区町村のリンクも残る", async () => {
        const areas = spotAreas().filter((a) => a.slug !== OVERSEAS_SLUG);
        let cards = 0;
        for (const a of areas) {
            const root = dom(renderToStaticMarkup(<LocaleProvider>{await SpotAreaPage({ params: Promise.resolve({ area: a.slug }) })}</LocaleProvider>));
            const items = spotIndexItemsForArea(a.slug);
            expect(items.map((i) => i.slug)).toEqual(visibleSpotsInArea(a.slug).map((s) => s.slug));
            for (const it of items) {
                // 写真のある所は札、無い所は行（2026-12-26 の板）
                const link = root.querySelector(`a[data-testid="${it.cover ? "spot-card" : "spot-row"}"][href="/spots/${it.slug}"]`);
                expect(link, `${a.slug}/${it.slug}`).not.toBeNull();
                expect(link!.textContent).toContain(it.name);
                cards++;
            }
            const withCredit = items.filter((i) => i.cover?.credit);
            const list = root.querySelector('[data-testid="photo-credits"]');
            if (withCredit.length > 0) {
                expect(list, a.slug).not.toBeNull();
                expect(list!.closest("details"), a.slug).toBeNull();
                expect(list!.querySelectorAll('[data-testid="photo-credit-item"]').length, a.slug).toBe(withCredit.length);
                expect(list!.textContent, a.slug).not.toMatch(/札の/);
            }
            // 札の写真は飾り（名前は札の題が言う・2026-11-10 確かめ役の指摘 1）
            for (const img of root.querySelectorAll('img[data-testid="spot-photo"]')) expect(img.getAttribute("alt"), a.slug).toBe("");
            // 札の「出典」はどれも実在する行を指し、札のリンクの外にある
            const marks = [...root.querySelectorAll('a[data-testid="credit-link"]')];
            expect(marks.length, a.slug).toBe(withCredit.length);
            const ids = new Set([...root.querySelectorAll('[data-testid="photo-credit-item"]')].map((e) => e.id));
            for (const m of marks) {
                expect(ids.has(m.getAttribute("href")!.slice(1)), m.getAttribute("href")!).toBe(true);
                expect(m.parentElement!.closest("a")).toBeNull();
            }
            for (const l of cityLinksForPrefecture(a.slug)) {
                const el = root.querySelector(`[data-testid="area-city-links"] a[href="${l.href}"]`);
                expect(el, l.href).not.toBeNull();
                // 2026-12-26 の板から畳まない（「〇〇で探す」の節）
                expect(el!.closest("details")).toBeNull();
            }
        }
        expect(cards).toBeGreaterThan(1000);
    }, 120_000);
});

describe("写真が無い・読めない札", () => {
    const ITEMS: SpotIndexItem[] = [
        {
            slug: "abukuma", name: "あぶくま洞", region: "福島県 田村市", stage: "published", summary: "鍾乳洞。",
            cover: { src: "/images/spots/thumb/abukuma.jpg", alt: "あぶくま洞の鍾乳石",
                credit: { author: "Σ64", license: "CC BY-SA 4.0", licenseUrl: "https://creativecommons.org/licenses/by-sa/4.0/" } },
        },
        { slug: "nophoto", name: "写真なしの滝", region: "福島県 西郷村", stage: "published", cover: null },
    ];
    const renderArea = () => render(<LocaleProvider><SpotIndexClient spots={ITEMS} area={{ name: "福島県", nameEn: "Fukushima" }} /></LocaleProvider>);

    it("県の頁: 写真のある所は札（3:2・名前・市区町村・説明・写真の下に「出典」）、無い所は行", () => {
        renderArea();
        const card = screen.getByTestId("spot-card");
        const row = screen.getByTestId("spot-row");
        expect(card.getAttribute("data-photo")).toBe("1");
        // 写真は飾り（名前を2回読まない）。リンクの読み上げは題と市区町村
        expect(card.querySelector("img")!.getAttribute("alt")).toBe("");
        expect(within(screen.getByTestId("spot-grid")).getAllByRole("link")[0]).toBe(card);
        expect(screen.getByRole("link", { name: /^あぶくま洞\s*田村市/ })).toBe(card);
        expect(screen.queryByRole("link", { name: /あぶくま洞.*あぶくま洞/ })).toBeNull();
        expect(card.textContent).toContain("田村市");
        expect(card.textContent).not.toContain("福島県");
        expect(card.querySelector("img")!.parentElement!.className).toContain("aspect-[3/2]");
        // 写真の上に字や押せる物を置かない
        expect(card.querySelector("img")!.parentElement!.textContent).toBe("");
        // 少ない県は、スマホでも説明を出す（多い県だけ隠す・`spotAreaCards.test.tsx`）
        expect(screen.getByTestId("spot-card-summary").className).not.toContain("max-lg:hidden");
        const mark = screen.getByTestId("credit-link");
        expect(mark.getAttribute("href")).toBe("#photo-credit-abukuma");
        expect(mark.getAttribute("aria-label")).toBe("写真の出典: あぶくま洞");
        expect(mark.closest("a[data-testid=spot-card]")).toBeNull();
        expect(within(screen.getByTestId("spots-without-photo")).getByTestId("spot-row")).toBe(row);
        expect(row.querySelector("img")).toBeNull();
        expect(row.textContent).toBe("写真なしの滝西郷村");
    });

    it("県の頁: 「絞り込みを外す」を押すと「すべて」へフォーカスを渡す（消えたボタンに置き去りにしない）", () => {
        render(<LocaleProvider><SpotIndexClient spots={ITEMS.map((s) => ({ ...s, category: "滝" }))} area={{ name: "福島県", nameEn: "Fukushima" }} /></LocaleProvider>);
        fireEvent.click(screen.getByRole("switch", { name: /滝/ }));
        const clear = screen.getByRole("button", { name: "絞り込みを外す" });
        clear.focus();
        fireEvent.click(clear);
        expect(screen.queryByRole("button", { name: "絞り込みを外す" })).toBeNull();
        expect(document.activeElement).toBe(screen.getByRole("switch", { name: "すべて" }));
    });

    it("県の頁: 写真が読めなければ同じ大きさの枠に替わり、「出典」も消える（出典の一覧は残す）", () => {
        renderArea();
        const img = screen.getAllByTestId("spot-card")[0].querySelector("img")!;
        fireEvent.error(img);   // 1回目は札用の版を外して小さい版に戻す（`SpotPhoto`）
        expect(screen.getAllByTestId("spot-card")[0].getAttribute("data-photo")).toBe("1");
        fireEvent.error(img);
        const card = screen.getAllByTestId("spot-card")[0];
        expect(card.getAttribute("data-photo")).toBe("0");
        expect(card.querySelector("img")).toBeNull();
        expect(screen.getAllByText("あぶくま洞").length).toBe(1 + 1);   // 札の名前・出典の一覧（枠の中に名前を重ねない）
        expect(screen.queryByTestId("credit-link")).toBeNull();
        expect(screen.getByTestId("photo-credits")).toBeTruthy();
    });

    it("🔴 水和の前に読み損ねた写真（付いた時点で壊れている）も、確かめてから名前だけの札に替える", async () => {
        // 同じ場所をもう1回読むと失敗する（本物のブラウザで写真が届かないとき）
        class FailingImage { onerror: (() => void) | null = null; set src(_v: string) { queueMicrotask(() => this.onerror?.()); } }
        vi.stubGlobal("Image", FailingImage);
        renderArea();
        await waitFor(() => expect(screen.getAllByTestId("spot-card")[0].getAttribute("data-photo")).toBe("0"));
    });

    it("確かめの読み直しが何も言わなければ（読めた・まだ）、写真の札のまま", async () => {
        class SilentImage { onerror: (() => void) | null = null; set src(_v: string) { /* 何も起きない */ } }
        vi.stubGlobal("Image", SilentImage);
        renderArea();
        await new Promise((r) => setTimeout(r, 20));
        expect(screen.getAllByTestId("spot-card")[0].getAttribute("data-photo")).toBe("1");
    });

    it("/spots: 県・国・今の季節の札も、読めなければ枠の中に名前を1回だけ（件数は残る）", () => {
        const AREAS: SpotArea[] = [
            { slug: "hokkaido", name: "北海道", nameEn: "Hokkaido", region: "北海道", count: 41, publishedCount: 41 },
            { slug: "aomori", name: "青森県", nameEn: "Aomori", region: "東北", count: 3, publishedCount: 3 },
            { slug: "overseas", name: "海外", nameEn: "Outside Japan", region: null, count: 5, publishedCount: 5 },
        ];
        const credit = { author: "A", license: "CC BY-SA 3.0" };
        const photos: SpotIndexPhotos = {
            areaCovers: { hokkaido: { src: "/h.jpg", creditKey: "akan", creditName: "阿寒湖" } },
            countries: [{ code: "fr", name: "フランス", nameEn: "France", href: "/spots/area/overseas/fr", count: 5, cover: { src: "/f.jpg" } }],
            countryTotal: 60,
            seasonal: { season: "autumn", href: "/spots/season/autumn", total: 9, spots: [{ slug: "akan", name: "阿寒湖", region: "北海道 釧路市", cover: { src: "/h.jpg", creditKey: "akan", creditName: "阿寒湖" } }] },
            credits: [{ key: "akan", name: "阿寒湖", credit }],
        };
        const { container } = render(<LocaleProvider><SpotAreaIndexClient areas={AREAS} total={49} draftCount={0} photos={photos} /></LocaleProvider>);
        const tile = (slug: string) => container.querySelector(`a[data-testid="spots-area-tile"][href="/spots/area/${slug}"]`)!;
        const hk = tile("hokkaido");
        expect(hk.getAttribute("data-photo")).toBe("1");
        // 写真の無い県は最初から名前だけ
        expect(tile("aomori").getAttribute("data-photo")).toBe("0");
        // 北海道は1県だけの地方なので、1枚の節（青森県は東北の節）
        expect(hk.closest("section")).not.toBe(tile("aomori").closest("section"));
        expect(hk.getAttribute("data-solo")).toBe("1");
        // 🔴 読み上げは名前と件数だけ（写真の代替文「阿寒湖」を混ぜない）。「出典」は写っているスポット（県）
        expect(screen.getByRole("link", { name: /^北海道\s*41か所$/ })).toBe(hk);
        // 棚の札は「阿寒湖 北海道 釧路市」（名前を2回読まない）
        expect(screen.getByRole("link", { name: /^阿寒湖\s*北海道 釧路市$/ }).getAttribute("data-testid")).toBe("season-shelf-card");
        expect(screen.getByRole("link", { name: "写真の出典: 阿寒湖（北海道）" })).toBeTruthy();
        // 棚の札は写っているスポットそのものなので、名前だけ
        expect(screen.getByRole("link", { name: "写真の出典: 阿寒湖" })).toBeTruthy();
        const imgs = [...container.querySelectorAll("img")];
        expect(imgs).toHaveLength(3);
        for (const img of imgs) expect(img.getAttribute("alt")).toBe("");
        for (const img of imgs) fireEvent.error(img);
        expect(hk.getAttribute("data-photo")).toBe("0");
        expect(hk.textContent).toContain("41");
        expect(screen.getByTestId("spots-country-tile").getAttribute("data-photo")).toBe("0");
        expect(screen.getByTestId("season-shelf-card").getAttribute("data-photo")).toBe("0");
        expect(container.querySelectorAll("img")).toHaveLength(0);
        expect(screen.queryAllByTestId("credit-link")).toHaveLength(0);
        // 名前を枠の中と下に2回書かない（棚・国の札）
        expect(screen.getByTestId("season-shelf-card").textContent).toBe("阿寒湖北海道 釧路市");
        expect(screen.getByTestId("spots-country-tile").textContent).toBe("フランス5か所");
        // 出典の一覧は残る
        expect(screen.getByTestId("photo-credit-item").id).toBe("photo-credit-akan");
        expect(screen.getByTestId("spots-all-countries").textContent).toContain("60の国と地域");
    });
});
