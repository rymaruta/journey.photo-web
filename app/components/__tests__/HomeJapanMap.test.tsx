import React from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { render, fireEvent, screen, cleanup, waitFor, act } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { gzipSync } from "node:zlib";
import HomeJapanMap from "../HomeJapanMap";
import HomeSpotEntry from "../HomeSpotEntry";
import { homeSpotEntryData, homeMapTopSpots, HOME_MAP_TOP_N } from "../../../lib/data/homeSpotEntry";
import { spotAreas, spotIndexItemsForArea } from "../../../lib/data/spotLink";
import { PREFECTURES } from "../../../lib/data/prefectures";
import { MAP_H, MAP_W, OKINAWA_FRAME } from "../../../lib/data/prefectureShapes";
import { viewFor, type RegionName } from "../../../lib/utils/japanMapView";
import { readMapReturn, saveMapReturn } from "../../../lib/utils/mapReturn";
import { ROUTES } from "../../../lib/routes";

// 計測の呼び出しを見る・当たりの計算を壊せるようにする（安全策のテスト）
const trackMock = vi.hoisted(() => vi.fn());
const brokenHit = vi.hoisted(() => ({ on: false }));
vi.mock("../../../lib/utils/analytics", async (orig) => ({ ...(await orig<typeof import("../../../lib/utils/analytics")>()), track: trackMock }));
vi.mock("../../../lib/utils/japanMapHit", async (orig) => {
    const m = await orig<typeof import("../../../lib/utils/japanMapHit")>();
    return {
        ...m,
        hitAt: (...a: Parameters<typeof m.hitAt>) => { if (brokenHit.on) throw new Error("boom"); return m.hitAt(...a); },
        pickHit: (...a: Parameters<typeof m.pickHit>) => { if (brokenHit.on) throw new Error("boom"); return m.pickHit(...a); },
    };
});

/**
 * 2026-11-09: ホームの日本地図（`HomeJapanMap`・案C「地方 → 県・長押し/横寄りでなぞる・離して選択」の作り直し・仕様の正本はデザイナーの提案書 v4）。
 * 47県が本物のリンク・件数は頁側と一致・静的 HTML に href が出る・禁止語なし・SVG が太らない・置き場（タブより上）・操作（地方チップ・タップ・なぞり・一覧・キーボード・URL と戻る）。
 * なぞり判定の状態機械は `lib/utils/__tests__/traceGesture.test.ts`、当たり判定は `japanMapHit.test.ts`、実ブラウザ（本物のタッチ入力）は `scripts/e2e-smoke.mjs`。
 */
const data = homeSpotEntryData();
const tops = homeMapTopSpots();
const html = renderToStaticMarkup(<HomeJapanMap areas={data.areas} tops={tops} />);
const ROOT = join(__dirname, "../../..");
const read = (p: string) => readFileSync(join(ROOT, p), "utf8");
const NAME = new Map(PREFECTURES.map((p) => [p.slug, p.name]));

const links = [...html.matchAll(/<a ([^>]*data-s="([a-z]+)"[^>]*)>/g)].map((m) => ({ attrs: m[1], slug: m[2] }));

describe("日本地図: 47県のリンクは頁側と一致", () => {
    it("県ごとに本物の <a href>・行き先は県の頁・47本・重複なし・文字の一覧（HomeSpotEntry）と同じ集合", () => {
        expect(links).toHaveLength(47);
        const hrefs = links.map((l) => l.attrs.match(/href="([^"]+)"/)?.[1]);
        expect(new Set(hrefs).size).toBe(47);
        const listHtml = renderToStaticMarkup(<HomeSpotEntry data={data} />);
        const listAreaHrefs = [...listHtml.matchAll(/href="(\/spots\/area\/[a-z]+)"/g)].map((m) => m[1]);
        expect([...hrefs].sort()).toEqual([...listAreaHrefs].sort());
        expect([...hrefs].sort()).toEqual(spotAreas().filter((a) => a.region !== null).map((a) => ROUTES.SPOT_AREA(a.slug)).sort());
    });

    it("読み上げの名前は「神奈川県の観光スポット、Nか所」で、N は県の頁が並べる件数", () => {
        for (const [slug, n] of data.areas) {
            const l = links.find((x) => x.slug === slug)!;
            expect(l.attrs, slug).toContain(`aria-label="${NAME.get(slug)}の観光スポット、${n}か所"`);
            expect(n, slug).toBe(spotIndexItemsForArea(slug).length);
        }
    }, 120_000);

    it("静的 HTML（JS なし）では 47 本とも tabindex 無し＝ふつうに Tab で届くリンク", () => {
        for (const l of links) expect(l.attrs).not.toContain("tabindex");
    });

    it("先頭に「地図を飛ばして文字の一覧へ」・地図の下に「すべての県を文字で見る」・どちらも文字の一覧（HomeSpotEntry の nav）へ", () => {
        expect(html).toContain("地図を飛ばして文字の一覧へ");
        expect(html).toContain("すべての県を文字で見る");
        const listHtml = renderToStaticMarkup(<HomeSpotEntry data={data} />);
        expect(listHtml).toContain('id="home-spot-entry-list"');
        expect(html.match(/href="#home-spot-entry-list"/g)).toHaveLength(2);
        expect(html.indexOf("地図を飛ばして")).toBeLessThan(html.indexOf("<svg"));
        expect(html.indexOf("すべての県を文字で見る")).toBeGreaterThan(html.indexOf("</svg>"));
    });

    it("禁止語（撮りどき・この場所・注目スポット）を画面にも読み上げにも出さない", () => {
        const text = html.replace(/<[^>]+>/g, " ") + (html.match(/aria-label="[^"]*"/g) ?? []).join(" ");
        for (const w of ["撮りどき", "この場所", "注目スポット", "捨て"]) expect(text, w).not.toContain(w);
    });
});

describe("日本地図: HTML が太らない", () => {
    it("SVG 全体は 44,000 バイト・gzip 12,000 バイト以下（県名を足す前は約37KB・gzip 約10.7KB。県名で約 +5KB・gzip +0.6KB・実測 42.2KB / 11.3KB）", () => {
        const svg = html.match(/<svg[\s\S]*<\/svg>/)![0];
        expect(Buffer.byteLength(svg)).toBeLessThanOrEqual(44_000);
        expect(gzipSync(svg).length).toBeLessThanOrEqual(12_000);
    });

    it("県の形は defs に1回だけ（<use> で使い回す・パスの二重書きが無い）", () => {
        // 県の形だけを数える（ボタンの印も <path> を持つ）
        expect(html.match(/<path [^>]*data-s=|<path [^>]*class="jm-sh /g)).toHaveLength(47);
        expect((html.match(/<use /g) ?? []).length).toBeLessThan(47 * 3 + 5);
    });
});

// 2026-12-02（札 journey.photo-ios#796）: 地図はホームの下のほうの行「日本地図から探す」に畳んだ（`HomeMoreRows`）。
// 閉じていても HTML に在ること・開く動きは `GalleryPageClient.homeDesign.test.tsx` が描いた結果で見る
describe("日本地図: 置き場（ホームの下の行に畳む）と文字の一覧の保持", () => {
    const gallery = read("app/GalleryPageClient.tsx");
    const page = read("app/page.tsx");
    const rows = read("app/components/home/HomeMoreRows.tsx");

    it("GalleryPageClient: 地図はログインの前とあとのホームに渡し、下の行（<details>）の中に置く", () => {
        expect(gallery.match(/map=\{entryMap\}/g)).toHaveLength(2);
        expect(rows).toContain("<details");
        expect(rows.indexOf("{map}")).toBeGreaterThan(rows.indexOf("<details"));
        expect(rows.indexOf("{map}")).toBeLessThan(rows.indexOf("</details>"));
    });

    it("page.tsx: 地図は1か所だけ組み込み、文字リンクの一覧（HomeSpotEntry）は今の位置（GalleryPageClient の後）に残る", () => {
        expect(page.match(/<HomeJapanMap /g)).toHaveLength(1);
        expect(page).toContain("entryMap={<HomeJapanMap areas={entry.areas} tops={homeMapTopSpots()} />}");
        expect(page.indexOf("<HomeSpotEntry data={entry} />")).toBeGreaterThan(page.indexOf("<GalleryPageClient"));
    });

    it("検索には search 面（surface=search）に地図を出さない: 出すのは home だけ", () => {
        expect(gallery).toContain('surface === "home" && !member ? (');
        expect(gallery.match(/entryMap/g)!.length).toBeLessThanOrEqual(5);
    });
});

describe("日本地図: CSS（なぞり・当たり・縦スクロール）", () => {
    const css = read("app/globals.css");
    const rule = (sel: string) => css.match(new RegExp(`${sel.replace(/[.[\]]/g, "\\$&")}\\s*\\{([^}]*)\\}`))?.[1] ?? "";
    it("縦スクロールは奪わない: 地図は touch-action: pan-y（横寄りの動きだけ JS が受ける）。常に pan-y で、none にしない", () => {
        expect(rule(".jm-wrap")).toMatch(/touch-action:\s*pan-y/);
        expect(rule(".jm")).toMatch(/touch-action:\s*pan-y/);
        expect(css).not.toMatch(/\.jm-wrap[^{]*\{[^}]*touch-action:\s*none/);
    });
    it("長押しで選択・メニュー・拡大鏡が出ない（user-select・-webkit-touch-callout）", () => {
        expect(rule(".jm-wrap")).toMatch(/user-select:\s*none/);
        expect(rule(".jm-wrap")).toMatch(/-webkit-touch-callout:\s*none/);
    });
    it("県の面は自前の当たり判定で取る: リンクの形は当たりを持たない（pointer-events: none）・見た目の形も当たらない", () => {
        expect(css).toMatch(/\.jm a, \.jm a \* \{[^}]*pointer-events:\s*none/);
        expect(css).not.toMatch(/\.jm-halo/);
    });
    it("🔴 縁の太さは画面の px で一定: 県の形は <path> を直に置き（<use> の写しには vector-effect が効かず、関東の拡大で触れた県の白 2px が約 10px になった・2026-11-09 実測）、CSS で non-scaling-stroke", () => {
        expect(css).toMatch(/\.jm-sh, \.jm-ring \{ vector-effect: non-scaling-stroke; \}/);
        expect(html.match(/<path [^>]*class="jm-sh /g)).toHaveLength(47);
        // 県のリンクの当たりの箱は <rect>（<use> で形を写すと、写しが jm-sh の塗りを持って上から描き直し、触れた・選んだ県の色を隠した・2026-11-09 実測）
        expect(html).not.toContain("<use ");
        expect(html.match(/<rect class="jm-hit"/g)).toHaveLength(47);
    });
    it("指の輪 54px・札は高さ 56px・幅 112px 以上・固定欄 36px・地方チップは見た目 36・当たり 44", () => {
        expect(rule(".jm-finger, .jm-prog")).toMatch(/width:\s*54px;\s*height:\s*54px/);
        expect(rule(".jm-tip")).toMatch(/min-width:\s*112px;\s*height:\s*56px/);
        expect(rule(".jm-bar")).toMatch(/height:\s*36px/);
        expect(rule(".jm-rchip, .jm-chip")).toMatch(/min-height:\s*36px;\s*min-width:\s*44px/);
        expect(css).toMatch(/\.jm-rchip::before, \.jm-chip::before \{[^}]*inset:\s*-4px 0/);
    });
    it("動きを減らす設定では、地図の色の変化の動き・長押しの輪の一周を止める", () => {
        expect(css).toMatch(/prefers-reduced-motion: reduce\) \{ \.jm-sh, \.jm-frame \{ transition: none; \} \.jm-prog\.go circle \{ animation-duration: 1ms/);
    });
});

describe("日本地図: 県名（全国は地方名・拡大した地方は県の中に 14px）", () => {
    it("静的 HTML（全国の画面）に地方名 8 つと「沖縄県」が、押せる札（ボタン・`›` つき）で出る・県名（46）は拡大するまで出さない・引き出し線は無い", () => {
        const label = (r: string, text: string) => new RegExp(`<button type="button" tabindex="-1" class="jm-rlabel"[^>]*data-r="${r}"[^>]*>${text}<span aria-hidden="true">›</span></button>`);
        for (const r of ["北海道", "東北", "関東", "中部", "近畿", "中国", "四国", "九州"]) expect(html).toMatch(label(r, r));
        expect(html).toMatch(label("沖縄", "沖縄県"));
        expect(html).not.toContain("jm-rname"); // 押せない字（SVG の text）では出さない（2026-11-12 owner「ガイドもないし」）
        expect(html).not.toContain("jm-lead");
        expect(html).not.toContain('class="jm-name"');
    });

    it("地方名の札は指の近道: 読み上げ・Tab からは外す（同じ操作は地方チップが実ボタンで持つ）。当たりは 44px（見える札 30px＋上下 7px）・幅 44px 以上", () => {
        expect(html).toMatch(/<div class="jm-rlabels" aria-hidden="true"/);
        const css = read("app/globals.css");
        const r = css.match(/\.jm-rlabel \{([^}]*)\}/)?.[1] ?? "";
        expect(r).toMatch(/height:\s*30px/);
        expect(r).toMatch(/min-width:\s*44px/);
        expect(r).toMatch(/touch-action:\s*pan-y/); // 札の上からでも縦スクロールを奪わない
        expect(css).toMatch(/\.jm-rlabel::before \{[^}]*top:\s*-7px;\s*bottom:\s*-7px/);
    });

    it("地方名の札の字は iOS（SpotMapLabelChip: システムの 12pt semibold）と同じ: 本文のシステムの字・12px・600。明朝にしない", () => {
        const r = read("app/globals.css").match(/\.jm-rlabel \{([^}]*)\}/)?.[1] ?? "";
        expect(r).toMatch(/font-family:\s*var\(--font-sans/);
        expect(r).not.toMatch(/font-serif/);
        expect(r).toMatch(/font-size:\s*12px/);
        expect(r).toMatch(/font-weight:\s*600/);
    });

    it("字は読み上げに出さない（県のリンクの名前が読まれる）: 名前の層は aria-hidden", () => {
        expect(html).toMatch(/<g aria-hidden="true" class="jm-names"/);
    });

    it("拡大した地方では、その地方の県の名前が県の中に 14px で出る（縦書きは 1 字ずつ）", async () => {
        const { container } = mountFresh();
        fireEvent.click(screen.getByRole("button", { name: "関東" }));
        const labels = [...container.querySelectorAll("g[data-label]")];
        expect(labels.map((g) => g.getAttribute("data-label")).sort()).toEqual(["chiba", "gunma", "ibaraki", "kanagawa", "saitama", "tochigi", "tokyo"]);
        for (const g of labels) {
            const t = [...g.querySelectorAll("text.jm-name")].map((x) => x.textContent).join("");
            const slug = g.getAttribute("data-label")!;
            expect(NAME.get(slug)!.startsWith(t), slug).toBe(true);
        }
        const css = read("app/globals.css");
        expect(css).toMatch(/\.jm-name\s*\{[^}]*font-size:\s*var\(--jm-fs/);
        expect(container.querySelector("g.jm-names")!.getAttribute("style")).toMatch(/--jm-fs:\s*[\d.]+px/);
    });
});

describe("日本地図: 県ごとの上位の数件（静的データ）", () => {
    it(`国内の全県に 1〜${HOME_MAP_TOP_N} 件・その県のスポットだけ・名前と市区町村だけ`, () => {
        for (const [slug, n] of data.areas) {
            const t = tops[slug];
            expect(t, slug).toBeDefined();
            expect(t.length, slug).toBe(Math.min(n, HOME_MAP_TOP_N));
            const inArea = new Set(spotIndexItemsForArea(slug).map((x) => x.slug));
            for (const row of t) {
                expect(row, slug).toHaveLength(3);
                expect(inArea.has(row[0]), `${slug}: ${row[0]}`).toBe(true);
            }
            expect(new Set(t.map((r) => r[0])).size, slug).toBe(t.length);
        }
    }, 120_000);

    it("並びは「公開済み → 代表写真あり → 台帳の並び」。公開済みがあるのに下書きが先頭に来ない", () => {
        for (const [slug] of data.areas) {
            const items = spotIndexItemsForArea(slug);
            const rank = (x: (typeof items)[number]) => (x.stage === "published" ? 0 : 2) + (x.cover ? 0 : 1);
            const best = Math.min(...items.map(rank));
            const first = items.find((x) => x.slug === tops[slug][0][0])!;
            expect(rank(first), slug).toBe(best);
        }
    }, 120_000);

    it("ホームに足すバイトは小さい（47県ぶんで 16,000 バイト以下）", () => {
        expect(Buffer.byteLength(JSON.stringify(tops))).toBeLessThanOrEqual(16_000);
    });

    it("静的 HTML には一覧を出さない（閉じた状態・県を押すまで何も出ない）", () => {
        expect(html).not.toContain('data-testid="home-japan-map-spots"');
        // 2026-11-20 owner 判断「このでかい枠が常に出てきて嫌だ」: 選んでいないときは枠（帯）そのものを出さない
        expect(html).not.toContain('data-testid="home-japan-map-panel"');
        expect(html).toContain("地方を押すと、県の観光スポットが出ます");
    });
});

describe("日本地図: CSS（下の帯＝常設の枠 164px・再生バー・広い画面）", () => {
    const css = read("app/globals.css");
    it("狭い置き場（900px 未満）は地図の下に貼り付く常設の枠（高さ 164px・押し出さない）。下のタブと再生バー（--mini-player-h）のぶん上がる", () => {
        expect(css).toMatch(/@container jmap \(max-width: 899\.98px\) \{\s*\.jm-sheet \{[^}]*position:\s*sticky;\s*bottom:\s*calc\(var\(--bottom-bar-h, 84px\) \+ var\(--mini-player-h, 0px\) \+ 8px\)[^}]*height:\s*164px;\s*overflow:\s*hidden/);
    });
    it("押す所は 44px 以上: 閉じる 44×44・スポットの行 60px", () => {
        expect(css).toMatch(/\.jm-close\s*\{[^}]*width:\s*44px;\s*height:\s*44px/);
        expect(css).toMatch(/\.jm-spot\s*\{[^}]*min-height:\s*60px/);
    });
    it("押せる状態の見えない部品（地方チップ・一覧チップ・閉じる）は、焦点の輪が真鍮 2px", () => {
        expect(css).toMatch(/\.jm-rchip:focus-visible, \.jm-tlink:focus-visible \{ outline: 2px solid var\(--color-accent\)/);
    });
});

/* ───────── 操作（DOM） ───────── */

// 地図の幅は 358px（390px 画面の左右 16px）。DOM に寸法が無いので、svg の寸法を差し込む
const W = 358;
const TOP = 100;
const mockRect = () => {
    const svg = document.querySelector("svg.jm") as SVGSVGElement;
    const h = (W * MAP_H) / MAP_W;
    svg.getBoundingClientRect = () => ({ left: 0, top: TOP, width: W, height: h, right: W, bottom: TOP + h, x: 0, y: TOP, toJSON() { return {}; } }) as DOMRect;
};
/** 地図の座標（viewBox の単位）→ 画面の px。いまの画面（全国・地方）の viewBox で換算 */
const px = (ux: number, uy: number): [number, number] => {
    const stage = screen.getByTestId("home-japan-map-wrap").getAttribute("data-stage");
    const v = viewFor(stage === "all" ? null : (stage as RegionName));
    const k = W / v.w;
    return [(ux - v.x) * k, TOP + (uy - v.y) * k];
};
const wrapEl = () => screen.getByTestId("home-japan-map-wrap");
const stageOf = () => wrapEl().getAttribute("data-stage");
const panelEl = () => screen.getByTestId("home-japan-map-panel");
/** 帯は県を選んだときだけ出る（2026-11-20 owner 判断）。出ていれば開いている */
const isOpen = () => screen.queryByTestId("home-japan-map-panel") !== null;
const guideText = () => screen.queryByTestId("home-japan-map-guide")?.textContent ?? null;
const tipEl = () => screen.getByTestId("home-japan-map-tip");
const tipText = () => (tipEl().hidden ? null : tipEl().textContent);
const link = (slug: string) => document.querySelector<SVGAElement>(`a[data-s="${slug}"]`)!;
const mountFresh = () => {
    cleanup();
    const r = render(<HomeJapanMap areas={data.areas} tops={tops} />);
    mockRect();
    return r;
};
const ptr = (type: "pointerDown" | "pointerMove" | "pointerUp" | "pointerCancel", x: number, y: number, o: { id?: number; kind?: string } = {}) =>
    fireEvent[type](wrapEl(), { pointerId: o.id ?? 1, pointerType: o.kind ?? "touch", clientX: x, clientY: y, button: 0, isPrimary: (o.id ?? 1) === 1 });
const settle = async (ms: number) => { await act(async () => { vi.advanceTimersByTime(ms); }); };
const tap = async (x: number, y: number) => {
    ptr("pointerDown", x, y); await settle(60); ptr("pointerUp", x, y);
    fireEvent.click(wrapEl(), { clientX: x, clientY: y, detail: 1 });
};

describe("日本地図: 操作（地方チップ・タップ・なぞり・一覧）", () => {
    beforeEach(() => {
        cleanup();
        vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
        window.history.replaceState(null, "", "/");
        sessionStorage.clear();
        trackMock.mockClear();
        brokenHit.on = false;
        window.matchMedia = ((q: string) => ({ matches: /reduce/.test(q), media: q, onchange: null, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, dispatchEvent: () => false })) as typeof window.matchMedia;
    });
    afterEach(() => { vi.useRealTimers(); });

    it("起動: 全国・地方チップは「全国」＋ 9 つ（実ボタン）・全国が選択中・一覧への近道がある", () => {
        mountFresh();
        const chips = [...screen.getByTestId("home-japan-map-chips").querySelectorAll("button")];
        expect(chips.map((c) => c.textContent)).toEqual(["全国", "北海道", "東北", "関東", "中部", "近畿", "中国", "四国", "九州", "沖縄"]);
        expect(chips[0].getAttribute("aria-pressed")).toBe("true");
        expect(stageOf()).toBe("all");
        expect(isOpen()).toBe(false);
        expect(screen.getAllByText(/県の一覧から選ぶ/).length).toBeGreaterThan(0);
    });

    describe("🔴 何も選んでいないときは枠を出さない（2026-11-20 owner「このでかい枠が常に出てきて嫌だ」）", () => {
        it("選んでいないときは帯（枠）が無い。案内は地図の上の小さな1行だけ（text-3・固定欄の中・命令ではない）", () => {
            mountFresh();
            expect(screen.queryByTestId("home-japan-map-panel")).toBeNull();
            expect(document.getElementById("home-japan-map-sheet")).toBeNull();
            expect(document.querySelector(".jm-sheet")).toBeNull();
            const guide = screen.getByTestId("home-japan-map-guide");
            expect(guide.textContent).toBe("地方を押すと、県の観光スポットが出ます");
            expect(guide.className).toContain("text-text-3");
            // 地図の上の端（固定欄 36px の中）。地図の下や別の枠には置かない
            expect(screen.getByTestId("home-japan-map-bar").contains(guide)).toBe(true);
            expect(guide.textContent).not.toContain("選ぶ");
            expect(guide.textContent).not.toContain("・");
        });

        it("「県の一覧から選ぶ」は地図の下の1つだけ（二重に出さない）", () => {
            mountFresh();
            expect(screen.getAllByText(/県の一覧から選ぶ/)).toHaveLength(1);
            expect(document.querySelectorAll(`button[aria-controls="home-japan-map-list"]`)).toHaveLength(1);
            expect(screen.getByTestId("home-japan-map-list-toggle").className).toContain("jm-tlink");
        });

        it("地方を押すと案内は「県を押すと」に替わる（枠は出ない）。県を選ぶと枠が出て案内は消え、閉じると枠の無い状態に戻る", () => {
            mountFresh();
            fireEvent.click(screen.getByRole("button", { name: "関東" }));
            expect(isOpen()).toBe(false);
            expect(guideText()).toBe("関東　県を押すと、観光スポットが出ます");
            fireEvent.click(link("kanagawa"), { detail: 1 });
            expect(isOpen()).toBe(true);
            expect(panelEl().querySelector("h3")!.textContent).toBe("神奈川県");
            expect(screen.getByTestId("home-japan-map-close")).toBeTruthy();
            expect(guideText()).toBeNull();
            expect(screen.getByTestId("home-japan-map-bar").textContent).toBe("関東 を表示中");
            fireEvent.click(screen.getByTestId("home-japan-map-close"));
            expect(screen.queryByTestId("home-japan-map-panel")).toBeNull();
            expect(document.querySelector(".jm-sheet")).toBeNull();
            expect(guideText()).toBe("関東　県を押すと、観光スポットが出ます");
            fireEvent.click(screen.getByRole("button", { name: "全国" }));
            expect(guideText()).toBe("地方を押すと、県の観光スポットが出ます");
        });

        it("北海道（地方を拡大しない県）を選ぶと、固定欄は県名を出し、閉じると全国の案内に戻る", () => {
            mountFresh();
            fireEvent.click(screen.getByRole("button", { name: "北海道" }));
            expect(isOpen()).toBe(true);
            expect(screen.getByTestId("home-japan-map-bar").textContent).toBe("北海道 を表示中");
            fireEvent.click(screen.getByTestId("home-japan-map-close"));
            expect(isOpen()).toBe(false);
            expect(guideText()).toBe("地方を押すと、県の観光スポットが出ます");
        });
    });

    it("地方チップ: 関東を押すと拡大して開く（履歴は積まない・URL は変わらない）。読み上げに「関東を拡大。7県」。全国で戻る", async () => {
        mountFresh();
        const n0 = window.history.length;
        fireEvent.click(screen.getByRole("button", { name: "関東" }));
        expect(stageOf()).toBe("関東");
        expect(screen.getByTestId("home-japan-map-status").textContent).toBe("関東を拡大。7県。");
        expect(window.history.length).toBe(n0);
        expect(window.location.hash).toBe("");
        expect(isOpen()).toBe(false);
        expect(screen.getByRole("button", { name: "関東" }).getAttribute("aria-pressed")).toBe("true");
        expect(guideText()).toBe("関東　県を押すと、観光スポットが出ます");
        // 拡大した地方の外の県は沈む
        expect(document.querySelectorAll("path.jm-dim").length).toBe(40);
        fireEvent.click(screen.getByRole("button", { name: "全国" }));
        expect(stageOf()).toBe("all");
        expect(document.querySelectorAll("path.jm-dim").length).toBe(0);
    });

    it("🔴 拡大の動き（260ms）の途中は data-zoom=\"moving\"、終わると \"still\" で viewBox は関東の最終値（スモークが固定時間ではなくこの印を待つ・webkit で途中の値を読んで落ちた 2026-11-09）", async () => {
        window.matchMedia = ((q: string) => ({ matches: false, media: q, onchange: null, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, dispatchEvent: () => false })) as typeof window.matchMedia;
        mountFresh();
        expect(wrapEl().getAttribute("data-zoom")).toBe("still");
        fireEvent.click(screen.getByRole("button", { name: "関東" }));
        expect(stageOf()).toBe("関東");
        expect(wrapEl().getAttribute("data-zoom")).toBe("moving");
        const v = viewFor("関東");
        const want = `${v.x.toFixed(1)} ${v.y.toFixed(1)} ${v.w.toFixed(1)} ${v.h.toFixed(1)}`;
        expect(want).toBe("201.3 208.0 58.3 74.8");
        expect(document.querySelector("svg.jm")!.getAttribute("viewBox")).not.toBe(want); // 押した直後はまだ全国の側
        await settle(500);
        expect(wrapEl().getAttribute("data-zoom")).toBe("still");
        expect(document.querySelector("svg.jm")!.getAttribute("viewBox")).toBe(want);
        // 動きを減らす設定は即時に切り替わり、印も最初から still
        cleanup();
        window.matchMedia = ((q: string) => ({ matches: /reduce/.test(q), media: q, onchange: null, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, dispatchEvent: () => false })) as typeof window.matchMedia;
        mountFresh();
        fireEvent.click(screen.getByRole("button", { name: "関東" }));
        expect(wrapEl().getAttribute("data-zoom")).toBe("still");
        expect(document.querySelector("svg.jm")!.getAttribute("viewBox")).toBe(want);
    });

    it("北海道・沖縄のチップは拡大せず、直接その県を選ぶ（帯が開く）", () => {
        mountFresh();
        fireEvent.click(screen.getByRole("button", { name: "北海道" }));
        expect(stageOf()).toBe("all");
        expect(isOpen()).toBe(true);
        expect(panelEl().textContent).toContain("北海道");
        fireEvent.click(screen.getByRole("button", { name: "沖縄" }));
        expect(panelEl().textContent).toContain("沖縄県");
        expect(window.location.hash).toBe("#pref=okinawa");
    });

    it("タップ（click で確定）: 全国で関東の上をひと押し → 関東が拡大（県は選ばない）。続けて東京の上をひと押し → 東京を選ぶ", async () => {
        mountFresh();
        await tap(...px(240, 252));
        expect(stageOf()).toBe("関東");
        expect(isOpen()).toBe(false);
        await settle(500); // 直前の確定から 400ms 空ける（二重の click を弾く窓）
        await tap(...px(228.5, 255));
        expect(isOpen()).toBe(true);
        expect(panelEl().textContent).toContain("東京都");
        expect(window.location.hash).toBe("#pref=tokyo");
    });

    it("🔴 pointerup では確定しない（慣性スクロールを指で止めただけで地方が開かない）: 押して離すだけで click が来なければ何も起きない", async () => {
        mountFresh();
        const [x, y] = px(240, 252);
        ptr("pointerDown", x, y); await settle(60); ptr("pointerUp", x, y);
        await settle(600);
        expect(stageOf()).toBe("all");
        // その後に click が来れば（タップ候補が 500ms 以内なら）開く。500ms を過ぎた click は使わない
        fireEvent.click(wrapEl(), { clientX: x, clientY: y, detail: 1 });
        expect(stageOf()).toBe("all");
    });

    it("海をタップ: 遠い海は何も起きない・開いた帯は閉じる", async () => {
        mountFresh();
        await tap(...px(40, 100));
        expect(stageOf()).toBe("all");
        expect(isOpen()).toBe(false);
        fireEvent.click(screen.getByRole("button", { name: "北海道" }));
        expect(isOpen()).toBe(true);
        await settle(500);
        await tap(...px(40, 100));
        expect(isOpen()).toBe(false);
    });

    it("沖縄の枠の中をタップすると沖縄を選ぶ（拡大しない）", async () => {
        mountFresh();
        await tap(...px(OKINAWA_FRAME[0] + OKINAWA_FRAME[2] / 2, OKINAWA_FRAME[1] + OKINAWA_FRAME[3] / 2));
        expect(stageOf()).toBe("all");
        expect(panelEl().textContent).toContain("沖縄県");
    });

    describe("なぞり", () => {
        it("長押し: 249ms ではまだ・250ms でなぞり開始。札は地方名と県数。離すと地方が開く（県は選ばない）", async () => {
            mountFresh();
            const [x, y] = px(240, 252);
            ptr("pointerDown", x, y);
            await settle(249);
            expect(wrapEl().className).not.toContain("jm-tracing");
            expect(tipText()).toBeNull();
            await settle(1);
            expect(wrapEl().className).toContain("jm-tracing");
            expect(tipText()).toBe("関東7県");
            expect(screen.getByTestId("home-japan-map-bar").textContent).toContain("関東");
            ptr("pointerUp", x, y);
            expect(stageOf()).toBe("関東");
            expect(isOpen()).toBe(false);
            expect(tipText()).toBeNull();
            expect(wrapEl().className).not.toContain("jm-tracing");
        });

        it("全国のなぞりの札は地方名（北海道・沖縄だけ県名）", async () => {
            mountFresh();
            const [x, y] = px(290, 60);
            ptr("pointerDown", x, y);
            await settle(260);
            expect(tipText()).toContain("北海道");
            ptr("pointerUp", x, y);
            expect(isOpen()).toBe(true);
        });

        it("横寄りに 8pt 超動かすと、長押しを待たずになぞり開始。縦寄りは始まらない（スクロールに任せる）", async () => {
            mountFresh();
            const [x, y] = px(240, 252);
            ptr("pointerDown", x, y); ptr("pointerMove", x + 12, y + 2);
            expect(wrapEl().className).toContain("jm-tracing");
            ptr("pointerUp", x + 12, y + 2);
            cleanup();
            mountFresh();
            ptr("pointerDown", x, y); ptr("pointerMove", x + 2, y + 12);
            expect(wrapEl().className).not.toContain("jm-tracing");
            ptr("pointerCancel", x + 2, y + 12); // ブラウザがスクロールを始めた
            await settle(1000);
            expect(wrapEl().className).not.toContain("jm-tracing");
            expect(stageOf()).toBe("all");
        });

        it("縦寄りなのに 120ms 経っても pointercancel が来ないときは、なぞり開始", async () => {
            mountFresh();
            const [x, y] = px(240, 252);
            ptr("pointerDown", x, y); ptr("pointerMove", x + 2, y + 12);
            await settle(119);
            expect(wrapEl().className).not.toContain("jm-tracing");
            await settle(1);
            expect(wrapEl().className).toContain("jm-tracing");
        });

        it("拡大した地方の中で、横になぞって離す: 画面に見えていた県を選ぶ（札の県＝選ばれる県）", async () => {
            mountFresh();
            fireEvent.click(screen.getByRole("button", { name: "関東" }));
            const [x, y] = px(222, 262);
            ptr("pointerDown", x, y);
            ptr("pointerMove", x + 20, y);
            const shown = tipText()!;
            expect(shown).toMatch(/県|都|府/);
            ptr("pointerMove", x + 60, y);
            const shown2 = tipText()!;
            ptr("pointerUp", x + 60, y);
            expect(isOpen()).toBe(true);
            const sel = panelEl().querySelector("h3")!.textContent!;
            expect(shown2.startsWith(sel)).toBe(true);
            expect(window.location.hash).toMatch(/^#pref=/);
        });

        it("地図の外へ出ると札が「離すと取り消し」に変わり、そこで離すと取り消し（選択は変わらない）", async () => {
            mountFresh();
            fireEvent.click(screen.getByRole("button", { name: "北海道" }));
            const hash0 = window.location.hash;
            await settle(500);
            const [x, y] = px(240, 252);
            ptr("pointerDown", x, y);
            await settle(260);
            ptr("pointerMove", x, TOP - 40); // 地図の上の外
            expect(tipText()).toContain("離すと取り消し");
            expect(tipEl().className).toContain("jm-cancel");
            ptr("pointerUp", x, TOP - 40);
            expect(stageOf()).toBe("all");
            expect(window.location.hash).toBe(hash0);
            expect(tipText()).toBeNull();
        });

        it("2 本目の指でなぞりを取り消す（選択は変わらない）", async () => {
            mountFresh();
            const [x, y] = px(240, 252);
            ptr("pointerDown", x, y);
            await settle(260);
            expect(wrapEl().className).toContain("jm-tracing");
            ptr("pointerDown", x + 80, y + 80, { id: 2 });
            expect(wrapEl().className).not.toContain("jm-tracing");
            ptr("pointerUp", x + 80, y + 80, { id: 2 });
            ptr("pointerUp", x, y);
            expect(stageOf()).toBe("all");
        });

        it("pointercancel（通話・システム操作）で取り消し", async () => {
            mountFresh();
            const [x, y] = px(240, 252);
            ptr("pointerDown", x, y);
            await settle(260);
            ptr("pointerCancel", x, y);
            expect(wrapEl().className).not.toContain("jm-tracing");
            expect(stageOf()).toBe("all");
        });

        it("なぞり中だけ touchmove の既定動作（スクロール）を止める。なぞっていないときは止めない", async () => {
            mountFresh();
            const move = () => { const e = new Event("touchmove", { bubbles: true, cancelable: true }); wrapEl().dispatchEvent(e); return e.defaultPrevented; };
            expect(move()).toBe(false);
            const [x, y] = px(240, 252);
            ptr("pointerDown", x, y);
            await settle(260);
            expect(move()).toBe(true);
            ptr("pointerUp", x, y);
            expect(move()).toBe(false);
        });

        it("マウスは押さなくても名前の札が出る（輪は出ない）・押してなぞるのは同じ", async () => {
            mountFresh();
            const [x, y] = px(240, 252);
            ptr("pointerMove", x, y, { kind: "mouse" });
            expect(tipText()).toBe("関東7県");
            expect(wrapEl().className).not.toContain("jm-tracing");
            fireEvent.pointerLeave(wrapEl(), { pointerType: "mouse" });
            expect(tipText()).toBeNull();
        });
    });

    /*
     * 2026-11-12 owner「なんも押してないのに県を選ぶというのわかりづらいな。ガイドもないし」。
     * 本番を何も押さずに開いて記録すると、約 0.8 秒後から 2.8 秒、初見の手がかりの動き（ゴースト）が、本物のなぞりと同じ
     * 真鍮の輪・名前の札（「中部 9県」）・地方の強調・固定欄「触れている 中部」を出していた。動きをやめ、地方名を押せる札にした
     */
    describe("何も押さないときは選んでいるように見せない・地方名の札を 1 回押せば開く", () => {
        const visible = () => {
            class IO {
                constructor(private cb: (es: { intersectionRatio: number }[]) => void) {}
                observe() { this.cb([{ intersectionRatio: 1 }]); }
                disconnect() {}
                unobserve() {}
            }
            vi.stubGlobal("IntersectionObserver", IO);
        };
        afterEach(() => { vi.unstubAllGlobals(); });
        /** 選んでいる・触れているように見える物（本物のなぞり・選択と同じ見た目） */
        const looksSelected = () => ({
            finger: !(document.querySelector(".jm-finger") as HTMLElement | null)?.hidden,
            tip: tipText(),
            lit: document.querySelectorAll("path.jm-hov, path.jm-hovr, path.jm-sel").length,
            labelOn: document.querySelectorAll(".jm-on[data-r]").length,
            touching: (screen.getByTestId("home-japan-map-bar").textContent ?? "").includes("触れている"),
            open: isOpen(),
            stage: stageOf(),
        });
        const NOTHING = { finger: false, tip: null, lit: 0, labelOn: 0, touching: false, open: false, stage: "all" };

        it("初めての端末で、地図が全部見えたまま 6 秒待っても、輪・札・強調・「触れている」は一度も出ない（動きを減らす設定でなくても）", async () => {
            localStorage.clear();
            visible();
            window.matchMedia = ((q: string) => ({ matches: false, media: q, onchange: null, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, dispatchEvent: () => false })) as typeof window.matchMedia;
            vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => setTimeout(() => cb(performance.now()), 16) as unknown as number);
            vi.stubGlobal("cancelAnimationFrame", (id: number) => clearTimeout(id));
            mountFresh();
            for (let t = 0; t <= 6000; t += 100) {
                expect(looksSelected(), `${t}ms`).toEqual(NOTHING);
                await settle(100);
            }
            expect(screen.getByTestId("home-japan-map-bar").textContent).toBe("地方を押すと、県の観光スポットが出ます");
            expect(screen.queryByTestId("home-japan-map-hint")).toBeNull(); // 地図の上の一言「長押ししてなぞる」も出さない
            expect(document.body.textContent).not.toContain("長押ししてなぞる");
        });

        it("地方名の札を 1 回押すと、その地方が拡大して開く（県は選ばない・URL は変わらない）。拡大した地方では札を出さない", async () => {
            mountFresh();
            const label = (r: string) => document.querySelector<HTMLButtonElement>(`.jm-rlabel[data-r="${r}"]`)!;
            expect(document.querySelectorAll(".jm-rlabel")).toHaveLength(9);
            fireEvent.click(label("中部"), { detail: 1 });
            expect(stageOf()).toBe("中部");
            expect(isOpen()).toBe(false);
            expect(window.location.hash).toBe("");
            expect(screen.getByTestId("home-japan-map-status").textContent).toBe("中部を拡大。9県。");
            expect(document.querySelectorAll(".jm-rlabel")).toHaveLength(0);
            // 拡大した地方: 枠は出さず、地図の上の1行で次の一手を言う（2026-11-20 owner 判断）
            expect(screen.queryByTestId("home-japan-map-panel")).toBeNull();
            expect(screen.getByTestId("home-japan-map-bar").textContent).toBe("中部　県を押すと、観光スポットが出ます");
            fireEvent.click(screen.getByRole("button", { name: "全国" }));
            expect(stageOf()).toBe("all");
            expect(document.querySelectorAll(".jm-rlabel")).toHaveLength(9);
        });

        it("北海道・沖縄県の札は、1 回押すとその県を選ぶ（帯が開く）", () => {
            mountFresh();
            fireEvent.click(document.querySelector<HTMLButtonElement>('.jm-rlabel[data-r="沖縄"]')!, { detail: 1 });
            expect(isOpen()).toBe(true);
            expect(window.location.hash).toBe("#pref=okinawa");
            expect(panelEl().querySelector("h3")!.textContent).toBe("沖縄県");
        });

        it("札の上から長押ししても、地図のなぞりになる（知っている人の近道は残す）。離すと、なぞった地方が開く", async () => {
            mountFresh();
            const lab = document.querySelector<HTMLButtonElement>('.jm-rlabel[data-r="関東"]')!;
            const [x, y] = px(240, 252);
            fireEvent.pointerDown(lab, { pointerId: 1, pointerType: "touch", clientX: x, clientY: y, button: 0, isPrimary: true });
            await settle(260);
            expect(wrapEl().className).toContain("jm-tracing");
            expect(tipText()).toBe("関東7県");
            ptr("pointerUp", x, y);
            fireEvent.click(lab, { detail: 1 }); // 離したあとに来る click は、なぞりの結果と二重に数えない
            expect(stageOf()).toBe("関東");
            expect(isOpen()).toBe(false);
        });

        it("固定欄の文: 命令の「県を選ぶ」・操作の説明（指を置き、なぞる）・中黒を使わない", () => {
            mountFresh();
            const bar = () => screen.getByTestId("home-japan-map-bar").textContent ?? "";
            for (const go of [() => {}, () => fireEvent.click(screen.getByRole("button", { name: "近畿" }))]) {
                go();
                expect(bar()).not.toContain("選ぶ");
                expect(bar()).not.toContain("なぞる");
                expect(bar()).not.toContain("指を置き");
                expect(bar()).not.toContain("・");
            }
            expect(screen.getByTestId("home-japan-map").textContent).not.toContain("撮りどき");
        });
    });

    describe("安全策: なぞり・当たりの計算で例外が出ても、タップと一覧チップで県へ行ける", () => {
        it("当たりの計算が壊れたまま画面をタップ → 県の一覧を開き、案内を読み上げる。一覧チップで県を選べる", async () => {
            const err = vi.spyOn(console, "error").mockImplementation(() => {});
            mountFresh();
            brokenHit.on = true;
            await tap(...px(240, 252));
            expect(screen.getAllByRole("button", { name: /県の一覧から選ぶ/ })[0].getAttribute("aria-expanded")).toBe("true");
            expect(screen.getByTestId("home-japan-map-status").textContent).toContain("県の一覧から選べます");
            fireEvent.click(screen.getByRole("button", { name: "神奈川県、" + data.areas.find((a) => a[0] === "kanagawa")![1] + "か所" }));
            expect(isOpen()).toBe(true);
            expect(panelEl().textContent).toContain("神奈川県");
            err.mockRestore();
        });

        it("なぞり開始で例外が出ても、次のタップ（click）は受ける（壊れたあとは click をそのままタップとして扱う）", async () => {
            const err = vi.spyOn(console, "error").mockImplementation(() => {});
            mountFresh();
            const [x, y] = px(240, 252);
            brokenHit.on = true;
            ptr("pointerDown", x, y);
            await settle(260); // 長押しの begin の中の pickHit が投げる
            ptr("pointerUp", x, y);
            expect(wrapEl().className).not.toContain("jm-tracing");
            brokenHit.on = false;
            await settle(600);
            fireEvent.click(wrapEl(), { clientX: x, clientY: y, detail: 1 });
            expect(stageOf()).toBe("関東");
            err.mockRestore();
        });
    });

    describe("一覧チップ（地図の外・全県）", () => {
        it("開くと地方ごとに全県が並ぶ（ボタン 47・名前と件数を読み上げる）。押すと、その県の地方へ拡大して県を選ぶ", () => {
            mountFresh();
            fireEvent.click(screen.getAllByRole("button", { name: /県の一覧から選ぶ/ })[0]);
            const list = screen.getByTestId("home-japan-map-list");
            expect(list.querySelectorAll("button[data-pick]")).toHaveLength(47);
            // 地方の囲み 9 と、中部の中の小見出しの囲み 3（北陸、甲信越、東海・2026-12-02）
            expect(list.querySelectorAll(':scope > [role="group"]')).toHaveLength(9);
            expect(list.querySelectorAll('[role="group"] [role="group"]')).toHaveLength(3);
            const kana = list.querySelector<HTMLButtonElement>('button[data-pick="kanagawa"]')!;
            expect(kana.getAttribute("aria-label")).toMatch(/^神奈川県、\d+か所$/);
            fireEvent.click(kana);
            expect(stageOf()).toBe("関東");
            expect(isOpen()).toBe(true);
            expect(kana.getAttribute("aria-pressed")).toBe("true");
        });

        it("触れる・焦点を当てると、地図の県が強調される（連動）", () => {
            mountFresh();
            fireEvent.click(screen.getAllByRole("button", { name: /県の一覧から選ぶ/ })[0]);
            const b = document.querySelector<HTMLButtonElement>('button[data-pick="osaka"]')!;
            fireEvent.mouseEnter(b);
            expect(document.querySelectorAll("path.jm-hov")).toHaveLength(1);
            fireEvent.blur(b);
            fireEvent.focus(b);
            expect(document.querySelectorAll("path.jm-hov")).toHaveLength(1);
            fireEvent.blur(b);
            expect(document.querySelectorAll("path.jm-hov")).toHaveLength(0);
        });
    });

    describe("キーボード", () => {
        it("🔴 全国で矢印で北海道・沖縄へ移り Enter: 県を選んで帯が開き、焦点が帯へ移る（県のリンクの Enter と同じ）", () => {
            for (const [target, keyDir] of [["北海道", "ArrowUp"], ["沖縄", "ArrowDown"]] as const) {
                cleanup();
                window.history.replaceState(null, "", "/");
                mountFresh();
                const wrap = wrapEl();
                wrap.focus();
                const status = () => screen.getByTestId("home-japan-map-status").textContent ?? "";
                fireEvent.keyDown(wrap, { key: "ArrowRight" }); // 最初の矢印で 関東 に止まる
                for (let i = 0; i < 6 && !status().startsWith(target); i++) {
                    fireEvent.keyDown(wrap, { key: keyDir });
                    if (!status().startsWith(target)) fireEvent.keyDown(wrap, { key: "ArrowRight" });
                }
                expect(status().startsWith(target), `${target}: ${status()}`).toBe(true);
                fireEvent.keyDown(wrap, { key: "Enter" });
                expect(isOpen(), target).toBe(true);
                expect(document.activeElement, target).toBe(panelEl());
            }
        });

        it("全国: 地図の枠に Tab で入り、矢印で地方どうしを移り（読み上げ）、Enter で拡大。拡大した地方では県のリンクへ移り、矢印で隣の県・Enter で県を選ぶ・Esc で 帯 → 全国", () => {
            mountFresh();
            const wrap = wrapEl();
            expect(wrap.getAttribute("tabindex")).toBe("0");
            expect(document.querySelectorAll('a[data-s][tabindex="0"]')).toHaveLength(0); // 全国は県のリンクに止まらない
            wrap.focus();
            fireEvent.keyDown(wrap, { key: "ArrowRight" });
            expect(screen.getByTestId("home-japan-map-status").textContent).toMatch(/関東|東北|中部/);
            for (let i = 0; i < 4; i++) fireEvent.keyDown(wrap, { key: "ArrowLeft" });
            fireEvent.keyDown(wrap, { key: "ArrowUp" });
            expect(document.querySelectorAll("path.jm-hovr, path.jm-hov").length).toBeGreaterThan(0);
            // 関東へ移して Enter
            fireEvent.click(screen.getByRole("button", { name: "関東" })); // 近道（キー操作の確定と同じ goRegion）
            fireEvent.click(screen.getByRole("button", { name: "全国" }));
            fireEvent.keyDown(wrap, { key: "Enter" });
            // 拡大した地方: 止まり先は 1 か所
            fireEvent.click(screen.getByRole("button", { name: "関東" }));
            expect(document.querySelectorAll('a[data-s][tabindex="0"]')).toHaveLength(1);
            const stop = document.querySelector<SVGAElement>('a[data-s][tabindex="0"]')!;
            stop.focus();
            fireEvent.keyDown(stop, { key: "ArrowRight" });
            fireEvent.click(link("tochigi"), { detail: 0 });
            expect(isOpen()).toBe(true);
            expect(window.location.hash).toBe("#pref=tochigi");
            expect(document.activeElement).toBe(panelEl()); // 開いたのがキーボードなら焦点は帯へ
            fireEvent.keyDown(panelEl(), { key: "Escape" });
            expect(isOpen()).toBe(false);
            expect(stageOf()).toBe("関東"); // 1 回目の Esc は帯だけ
            fireEvent.keyDown(wrap, { key: "Escape" });
            expect(stageOf()).toBe("all");
        });

        it("県のリンクは本物の <a href>。修飾キーつき・中ボタンは頁へ行く（帯は開かない）・ふつうの click は頁を移動せず帯を開く", () => {
            mountFresh();
            const a = link("osaka");
            expect(a.getAttribute("href")).toBe(ROUTES.SPOT_AREA("osaka"));
            const ev = new MouseEvent("click", { bubbles: true, cancelable: true, metaKey: true, button: 0 });
            a.dispatchEvent(ev);
            expect(isOpen()).toBe(false);
            expect(trackMock).toHaveBeenCalledWith("nav_click", { area: "home_entry", dest: "map_pref" });
            fireEvent.click(a, { detail: 1 });
            expect(isOpen()).toBe(true);
        });
    });

    describe("計測と読み上げ", () => {
        it("map_pref_select は県を選んだときだけ（閉じる・同じ県の選び直し・地方の拡大は数えない）。仕様に無い map_sheet_open・map_spot は送らない", () => {
            mountFresh();
            const calls = () => trackMock.mock.calls.filter((c) => c[0] === "nav_click").map((c) => (c[1] as { dest: string }).dest);
            fireEvent.click(screen.getByRole("button", { name: "関東" }));
            expect(calls()).toEqual([]);
            fireEvent.click(link("tokyo"), { detail: 1 });
            expect(calls()).toEqual(["map_pref_select"]);
            fireEvent.click(link("tokyo"), { detail: 1 }); // 同じ県をもう一度: 変化なし
            expect(calls()).toEqual(["map_pref_select"]);
            fireEvent.click(link("chiba"), { detail: 1 });
            expect(calls()).toEqual(["map_pref_select", "map_pref_select"]);
            fireEvent.click(screen.getByTestId("home-japan-map-close"));
            expect(calls()).toEqual(["map_pref_select", "map_pref_select"]);
            fireEvent.click(link("tokyo"), { detail: 1 });
            fireEvent.click(screen.getByTestId("home-japan-map-spots").querySelector("a")!, { detail: 1 });
            expect(calls()).toEqual(["map_pref_select", "map_pref_select", "map_pref_select"]);
        });

        it("県を選ぶと「神奈川県を選びました。観光スポット Nか所。」を読み上げ、表示する件数と同じ N", () => {
            mountFresh();
            fireEvent.click(link("kanagawa"), { detail: 1 });
            const n = data.areas.find((a) => a[0] === "kanagawa")![1];
            expect(screen.getByTestId("home-japan-map-status").textContent).toBe(`神奈川県を選びました。観光スポット ${n}か所。`);
            expect(panelEl().textContent).toContain(`観光スポット ${n}か所`);
        });
    });

    describe("近くの県のボタン", () => {
        it("押すと県が切り替わり、焦点は帯の中に残る（body へ落ちない）", () => {
            mountFresh();
            fireEvent.click(link("kanagawa"), { detail: 1 });
            const near = panelEl().querySelector<HTMLButtonElement>(".jm-chip")!;
            near.focus();
            const name = near.textContent!;
            fireEvent.click(near);
            expect(panelEl().querySelector("h3")!.textContent).toBe(name);
            expect(document.activeElement).not.toBe(document.body);
            expect(panelEl().contains(document.activeElement)).toBe(true);
        });
    });

    describe("URL（#pref=…）と戻る", () => {
        const pushedState = () => window.history.state as Record<string, unknown> | null;

        it("開くと #pref=<slug> が付き履歴が 1 件増える・切り替えは差し替え（増えない）・閉じると戻して消える。閉じたあと、戻る操作が空振りしない（先頭の履歴に戻っている）", async () => {
            vi.useRealTimers();
            window.history.replaceState({ top: true }, "", "/?tab=a");
            mountFresh();
            const n0 = window.history.length;
            fireEvent.click(link("osaka"), { detail: 1 });
            expect(window.location.hash).toBe("#pref=osaka");
            expect(window.history.length).toBe(n0 + 1);
            expect(pushedState()?.jmSearch).toBe("?tab=a");
            fireEvent.click(link("kyoto"), { detail: 1 });
            expect(window.history.length).toBe(n0 + 1);
            const back = vi.spyOn(window.history, "back");
            fireEvent.click(screen.getByTestId("home-japan-map-close"));
            expect(back).toHaveBeenCalledTimes(1);
            await waitFor(() => expect(isOpen()).toBe(false));
            await waitFor(() => expect(window.location.hash).toBe(""));
            // 積んだ分が消えて、開く前の履歴（印なし）の上にいる＝次の「戻る」は頁の外へ出る（同じ頁で空振りしない）
            expect(window.location.search).toBe("?tab=a");
            expect(pushedState()?.jmPref).toBeUndefined();
            expect(pushedState()?.top).toBe(true);
            back.mockRestore();
        });

        it("🔴 開いたまま別のタブへ替えて（search が変わって）✕ で閉じるとき、back() せず差し替えでハッシュだけ外す（タブが元に戻らない）", async () => {
            vi.useRealTimers();
            window.history.replaceState(null, "", "/?tab=a");
            mountFresh();
            fireEvent.click(link("osaka"), { detail: 1 });
            // タブの切り替え（Next のルーターが search を差し替える）。印は持ち越される
            window.history.replaceState({ ...(window.history.state as object) }, "", "/?tab=b#pref=osaka");
            const back = vi.spyOn(window.history, "back");
            fireEvent.click(screen.getByTestId("home-japan-map-close"));
            expect(back).not.toHaveBeenCalled();
            expect(window.location.search).toBe("?tab=b");
            expect(window.location.hash).toBe("");
            await waitFor(() => expect(isOpen()).toBe(false));
            back.mockRestore();
        });

        it("URL から開いた県（自分が積んでいない）を閉じるときも back() しない（履歴を積み直さず ハッシュだけ外す）", async () => {
            vi.useRealTimers();
            window.history.replaceState(null, "", "/#pref=kagawa");
            mountFresh();
            await waitFor(() => expect(isOpen()).toBe(true));
            expect(panelEl().textContent).toContain("香川県");
            expect(stageOf()).toBe("四国"); // 共有リンクで開いたら、その県の地方へ自動で拡大
            const n0 = window.history.length;
            const back = vi.spyOn(window.history, "back");
            fireEvent.click(screen.getByTestId("home-japan-map-close"));
            expect(back).not.toHaveBeenCalled();
            await waitFor(() => expect(isOpen()).toBe(false));
            expect(window.location.hash).toBe("");
            expect(window.history.length).toBe(n0);
            back.mockRestore();
        });

        it("ブラウザの戻る（popstate）で帯が閉じ、進むで同じ県が開く（地方も合わせる）", async () => {
            vi.useRealTimers();
            mountFresh();
            fireEvent.click(link("osaka"), { detail: 1 });
            expect(stageOf()).toBe("近畿");
            window.history.back();
            await waitFor(() => expect(isOpen()).toBe(false));
            window.history.forward();
            await waitFor(() => expect(isOpen()).toBe(true));
            expect(panelEl().textContent).toContain("大阪府");
            expect(stageOf()).toBe("近畿");
        });

        it("🔴 bfcache で戻った（pageshow の persisted）とき、ハッシュと食い違っていたら合わせる。persisted でない pageshow では動かさない", async () => {
            vi.useRealTimers();
            mountFresh();
            fireEvent.click(link("osaka"), { detail: 1 });
            expect(isOpen()).toBe(true);
            // 画面（帯が開いている）と URL（ハッシュなし）が食い違った状態にする。replaceState が popstate / hashchange を飛ばす環境
            // （happy-dom）でも、部品に届く前に止めて、pageshow だけで合わせさせる
            const mute = (e: Event) => e.stopImmediatePropagation();
            window.addEventListener("popstate", mute, true);
            window.addEventListener("hashchange", mute, true);
            window.history.replaceState(window.history.state, "", "/");
            await new Promise((r) => setTimeout(r, 20));
            window.removeEventListener("popstate", mute, true);
            window.removeEventListener("hashchange", mute, true);
            expect(isOpen()).toBe(true);
            const nopersist = Object.assign(new Event("pageshow"), { persisted: false });
            window.dispatchEvent(nopersist);
            await new Promise((r) => setTimeout(r, 30));
            expect(isOpen()).toBe(true);
            window.dispatchEvent(Object.assign(new Event("pageshow"), { persisted: true }));
            await waitFor(() => expect(isOpen()).toBe(false));
            // 逆向き: 閉じた画面で URL にハッシュが付いて戻ってきたら、開く
            window.addEventListener("popstate", mute, true);
            window.addEventListener("hashchange", mute, true);
            window.history.replaceState(window.history.state, "", "/#pref=kagawa");
            await new Promise((r) => setTimeout(r, 20));
            window.removeEventListener("popstate", mute, true);
            window.removeEventListener("hashchange", mute, true);
            expect(isOpen()).toBe(false);
            window.dispatchEvent(Object.assign(new Event("pageshow"), { persisted: true }));
            await waitFor(() => expect(isOpen()).toBe(true));
            expect(panelEl().textContent).toContain("香川県");
        });

        it("履歴の state に Next の内部の印を持ち越す（戻ったとき Next の popstate が再読込に落ちない）", () => {
            window.history.replaceState({ __NA: true, __PRIVATE_NEXTJS_INTERNALS_TREE: ["x"] }, "", "/");
            mountFresh();
            fireEvent.click(link("osaka"), { detail: 1 });
            expect(pushedState()?.__NA).toBe(true);
            expect(pushedState()?.__PRIVATE_NEXTJS_INTERNALS_TREE).toEqual(["x"]);
        });

        it("知らない県・形の違う値の #pref は無視（全国・閉じたまま）", async () => {
            vi.useRealTimers();
            window.history.replaceState(null, "", "/#pref=atlantis");
            mountFresh();
            await new Promise((r) => setTimeout(r, 20));
            expect(isOpen()).toBe(false);
            expect(stageOf()).toBe("all");
        });

        it("地方の拡大は履歴を積まない（チップ・タップ・なぞり）", async () => {
            mountFresh();
            const n0 = window.history.length;
            fireEvent.click(screen.getByRole("button", { name: "東北" }));
            await settle(500);
            fireEvent.click(screen.getByRole("button", { name: "全国" }));
            await tap(...px(240, 252));
            expect(stageOf()).toBe("関東");
            expect(window.history.length).toBe(n0);
            expect(window.location.hash).toBe("");
        });
    });

    describe("地図へ戻る（位置と県の覚え）", () => {
        it("「すべて見る」「スポット」を押す直前に、県とスクロール位置を覚える（頁を離れる前）", () => {
            mountFresh();
            Object.defineProperty(window, "scrollY", { value: 398, configurable: true });
            fireEvent.click(link("kanagawa"), { detail: 1 });
            fireEvent.click(screen.getByTestId("home-japan-map-open"), { detail: 1 });
            expect(readMapReturn()).toEqual(expect.objectContaining({ pref: "kanagawa", y: 398 }));
            sessionStorage.clear();
            const spot = screen.getByTestId("home-japan-map-spots").querySelector("a")!;
            fireEvent.click(spot, { detail: 1 });
            expect(readMapReturn()).toEqual(expect.objectContaining({ pref: "kanagawa", y: 398 }));
            Object.defineProperty(window, "scrollY", { value: 0, configurable: true });
        });

        it("覚えのある県の #pref で開くと、位置がずれていれば覚えの位置へ寄せる。触れたあとは動かさない", async () => {
            vi.useRealTimers();
            saveMapReturn("kanagawa", 398);
            window.history.replaceState(null, "", "/#pref=kanagawa");
            const spy = vi.spyOn(window, "scrollTo").mockImplementation(() => {});
            Object.defineProperty(window, "scrollY", { value: 0, configurable: true });
            mountFresh();
            await waitFor(() => expect(spy).toHaveBeenCalledWith({ top: 398, behavior: "auto" }));
            spy.mockClear();
            cleanup();
            Object.defineProperty(window, "scrollY", { value: 400, configurable: true });
            mountFresh();
            await new Promise((r) => setTimeout(r, 450));
            expect(spy).not.toHaveBeenCalled();
            cleanup();
            Object.defineProperty(window, "scrollY", { value: 0, configurable: true });
            mountFresh();
            fireEvent.wheel(window);
            await new Promise((r) => setTimeout(r, 450));
            expect(spy).not.toHaveBeenCalled();
            spy.mockRestore();
        });

        // 2026-12-26: `--header-h` は `calc(…)` の字で返り parseFloat が NaN で、帯が 72px の幅でもいつも 56 で寄せていた
        it("覚えの無い #pref で開くと、上の帯の本当の高さのぶん下げて地図の頭へ寄せる", async () => {
            vi.useRealTimers();
            window.history.replaceState(null, "", "/#pref=kanagawa");
            const header = document.createElement("header");
            header.setAttribute("data-site-header", "");
            Object.defineProperty(header, "offsetHeight", { value: 72 });
            document.body.prepend(header);
            // 字のまま返る変数を読む形へ戻っても気づけるように、本物と同じ値を置く
            document.documentElement.style.setProperty("--header-h", "calc(72px + env(safe-area-inset-top, 0px))");
            const spy = vi.spyOn(window, "scrollTo").mockImplementation(() => {});
            const rect = vi.spyOn(Element.prototype, "getBoundingClientRect").mockReturnValue({ top: 500, left: 0, width: 390, height: 400, right: 390, bottom: 900, x: 0, y: 500, toJSON: () => ({}) } as DOMRect);
            try {
                mountFresh();
                await waitFor(() => expect(spy).toHaveBeenCalledWith({ top: 500 - 72 - 8, behavior: "auto" }));
            } finally {
                rect.mockRestore();
                spy.mockRestore();
                header.remove();
                document.documentElement.style.removeProperty("--header-h");
            }
        });

        // 2026-12-26: ログイン前だけの札があとから地図の上に入り、寄せた地図が画面の下へ押し出されていた
        it("寄せたあとで地図の上に物が入ったら、新しい位置へ寄せ直す（触ったあとは動かさない）", async () => {
            for (const touch of [false, true]) {
                window.history.replaceState(null, "", "/#pref=kanagawa");
                let docTop = 500;
                const y = vi.spyOn(window, "scrollY", "get").mockReturnValue(0);
                const rect = vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(() => ({ top: docTop - window.scrollY, left: 0, width: 390, height: 400, right: 390, bottom: 900, x: 0, y: 0, toJSON: () => ({}) }) as DOMRect);
                const spy = vi.spyOn(window, "scrollTo").mockImplementation(((o: ScrollToOptions) => { y.mockReturnValue(o.top ?? 0); }) as typeof window.scrollTo);
                try {
                    mountFresh();
                    // requestAnimationFrame は本物のまま（上の偽の時計に入れていない）
                    await act(async () => { await new Promise((r) => requestAnimationFrame(r)); });
                    expect(spy.mock.calls.map(([o]) => (o as ScrollToOptions).top)).toEqual([500 - 64 - 8]);
                    if (touch) fireEvent.wheel(window);
                    docTop = 706;
                    act(() => { vi.advanceTimersByTime(1500); });
                    // 位置が同じなら2度は動かさない（0.4 秒後に1回だけ）
                    expect(spy.mock.calls.map(([o]) => (o as ScrollToOptions).top)).toEqual(touch ? [428] : [428, 634]);
                } finally {
                    rect.mockRestore();
                    spy.mockRestore();
                    y.mockRestore();
                    cleanup();
                }
            }
        });

        it("閉じると覚えを消す（閉じたあとに戻ってきても開き直さない）", () => {
            mountFresh();
            fireEvent.click(link("kanagawa"), { detail: 1 });
            saveMapReturn("kanagawa", 10);
            fireEvent.click(screen.getByTestId("home-japan-map-close"));
            expect(readMapReturn()).toBeNull();
        });
    });

    it("件数の濃淡は初期オフ。チェックで色の段と凡例が出る", () => {
        mountFresh();
        expect(document.querySelector(".jm-dens")).toBeNull();
        fireEvent.click(screen.getByRole("checkbox", { name: /か所の数の濃淡|数の濃淡|件数の濃淡/ }));
        expect(document.querySelector(".jm-dens")).not.toBeNull();
        expect(screen.getByTestId("home-japan-map-legend")).toBeInTheDocument();
        expect(document.querySelectorAll("path.jm-b0, path.jm-b1, path.jm-b2, path.jm-b3").length).toBe(47);
    });

    it("帯: 0 件の県は「まだ登録がありません」と近くの県を出し、「すべて見る」を出さない", () => {
        cleanup();
        const areas = data.areas.map((a) => (a[0] === "tottori" ? ([a[0], 0] as const) : a));
        render(<HomeJapanMap areas={areas as typeof data.areas} tops={{ ...tops, tottori: [] }} />);
        mockRect();
        fireEvent.click(link("tottori"), { detail: 1 });
        expect(panelEl().textContent).toContain("まだ登録がありません");
        expect(screen.queryByTestId("home-japan-map-open")).toBeNull();
        expect(panelEl().querySelectorAll(".jm-chip").length).toBe(3);
    });

    it("禁止語（撮りどき・この場所・注目スポット・捨て）を、開いた帯・チップ・読み上げにも出さない", () => {
        mountFresh();
        fireEvent.click(link("kanagawa"), { detail: 1 });
        fireEvent.click(screen.getAllByRole("button", { name: /県の一覧から選ぶ/ })[0]);
        const section = screen.getByTestId("home-japan-map");
        const text = section.textContent + [...section.querySelectorAll("[aria-label]")].map((e) => e.getAttribute("aria-label")).join(" ");
        for (const w of ["撮りどき", "この場所", "注目スポット", "捨て"]) expect(text, w).not.toContain(w);
        expect(section.textContent).not.toContain("PHOTO SPOTS");
        expect(section.textContent).toContain("日本地図");
    });
});

/**
 * 地図の「県の一覧から選ぶ」も、中部を北陸、甲信越、東海の小見出しに分ける（2026-12-02・`/spots`、ホームの文字の一覧、
 * 今日の頁と同じ `AreaSubhead`）
 */
describe("日本地図: 県の一覧の中部の小見出し", () => {
    const el = document.createElement("div");
    el.innerHTML = html;
    const list = el.querySelector('[data-testid="home-japan-map-list"]')!;

    it("🔴 中部の中は北陸、甲信越、東海。それぞれの中の県のチップはその3県", () => {
        const subs = [...list.querySelectorAll('[data-testid="home-japan-map-subarea"]')];
        expect(subs.map((s) => s.getAttribute("aria-label"))).toEqual(["北陸", "甲信越", "東海"]);
        const picks = (s: Element) => [...s.querySelectorAll("[data-pick]")].map((b) => b.getAttribute("data-pick"));
        expect(picks(subs[0])).toEqual(["toyama", "ishikawa", "fukui"]);
        expect(picks(subs[1])).toEqual(["niigata", "nagano", "yamanashi"]);
        expect(picks(subs[2])).toEqual(["gifu", "shizuoka", "aichi"]);
        expect(subs[0].closest('[role="group"][aria-label="中部"]')).not.toBeNull();
        // 三重は近畿のまま
        expect(list.querySelector('[role="group"][aria-label="近畿"] [data-pick="mie"]')).not.toBeNull();
    });

    it("小見出しは県のチップの左に置く字（12px）で、読み上げは囲みの名前が言う", () => {
        const heads = [...list.querySelectorAll<HTMLElement>('[data-testid="home-japan-map-subarea"] > p')];
        expect(heads.map((h) => h.textContent)).toEqual(["北陸", "甲信越", "東海"]);
        for (const h of heads) {
            expect(h.getAttribute("class")).toContain("text-text-3");
            expect(h.style.fontSize).toBe("12px");
            expect(h.getAttribute("aria-hidden")).toBe("true");
        }
        // 47県のチップは落とさない
        expect(list.querySelectorAll("[data-pick]").length).toBe(data.areas.length);
    });
});
