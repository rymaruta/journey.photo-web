import React from "react";
import fs from "node:fs";
import path from "node:path";
import ts from "typescript";
import { describe, it, expect, vi } from "vitest";
import { render } from "@testing-library/react";

/**
 * **画面の言葉の決まり**（2026-12-02・owner「言葉を揃えるをしよう」。iOS の CLAUDE.md の言葉の節と同じ）。
 *   - 「・」「·」で区切らない（名前と数・日付・種類は余白、文の中で並べるときは「、」、2つで1つの物は「と」）
 *   - 「さがす」は「探す」、「払う」は「スワイプ」（ふだん使わない言い方をしない）
 *   - 日本語の表示で英字の眉（「PHOTO SPOTS」「TRIP BOOK」「LIGHT」…）を出さない（英語の表示は英字のままでよい）
 *
 * 上の段は**描いた結果の文**で見る。下の段は、描き切れない全画面の網として、画面に出る文字列（文字列と JSX の文。コメントは見ない）を読む。
 */

vi.mock("next/navigation", () => ({ notFound: () => { throw new Error("NEXT_NOT_FOUND"); }, usePathname: () => "/", useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), useSearchParams: () => new URLSearchParams() }));
vi.mock("../i18n/context", () => ({ useLocale: () => ({ locale: "ja", labels: {} }) }));
vi.mock("../auth/context", () => ({ useAuth: () => ({ isAuthenticated: false, loading: false }) }));
vi.mock("../../lib/utils/api", () => ({ userFetch: vi.fn().mockResolvedValue({ ok: true, json: async () => ({ slugs: [] }) }) }));
vi.mock("../components/GalleryGrid", () => ({ default: () => <div data-testid="grid" /> }));
// 札の山（通信と指の操作）は見ない。頁の頭の見出しと説明だけ
vi.mock("../swipe/SwipeClient", () => ({ default: () => null }));

const DOTS = /[・·]/;
const OLD_WORDS = /さが[しすせそ]|払[うえっわ]/;
/** 日本語の表示の眉に出してはいけない、英字だけの眉 */
const ENGLISH_EYEBROW = /^[A-Z][A-Z0-9 &'/-]*$/;

/** 中黒の前後の字（落ちたときにどこかが分かるように） */
const dotsIn = (text: string) => [...text.matchAll(/.{0,12}[・·].{0,12}/g)].map((m) => m[0]);

/** 見える文（構造化データの <script> は除く） */
const textOf = (el: Element) => {
    const c = el.cloneNode(true) as Element;
    for (const s of c.querySelectorAll("script")) s.remove();
    return (c.textContent ?? "").replace(/\s+/g, " ");
};

/**
 * 頁の「こちらが書いた言葉」だけ（見出し・眉・節の飛び先・導入の文・地方の名前）。
 * 台帳の名前と紹介文（「産寧坂・二年坂」「サグラダ・ファミリア」）は固有名詞とデータなので見ない（札の中＝li の中は外す）
 */
const ownWords = (el: Element) => [...el.querySelectorAll("h1, h2, h3, h4, .eyebrow, nav[aria-label] a, main > p, section > p")]
    .filter((e) => !e.closest("li"))
    .map((e) => textOf(e)).join(" / ");

describe("描いた画面の文（日本語の表示）", async () => {
    const SwipePage = (await import("../swipe/page")).default;
    const swipeMeta = (await import("../swipe/layout")).metadata;
    const Footer = (await import("../components/Footer")).default;
    const SpotTopicPage = (await import("../components/SpotTopicPage")).default;
    const SpotAreaPage = (await import("../spots/area/[area]/page")).default;
    const SpotIndexPage = (await import("../spots/page")).default;
    const TodayPrefPage = (await import("../today/[pref]/page")).default;
    const TodayHubPage = (await import("../today/page")).default;
    const { ToastProvider } = await import("../../lib/hooks/useToast");
    const { FEATURES, featureView, themeView } = await import("@/lib/data/spotTopics");

    it("スワイプの頁: 「払う」ではなく「スワイプ」。題と説明（検索に出る）も同じ", () => {
        const { container } = render(<SwipePage />);
        const text = textOf(container);
        expect(container.querySelector("h1")?.textContent?.trim()).toBe("スワイプで行きたい場所を探す");
        expect(text).toContain("右へスワイプすると行きたい、左へスワイプすると見送る。");
        expect(text).not.toMatch(OLD_WORDS);
        expect(String(swipeMeta.title)).toBe("スワイプで行きたい場所を探す");
        expect(String(swipeMeta.description)).not.toMatch(OLD_WORDS);
    });

    it("フッター: 組の名前は「探す」「学ぶ」・中黒が無い", () => {
        const { container } = render(<Footer />);
        const text = textOf(container);
        expect(text).toContain("探す");
        expect(text).toContain("学ぶ");
        expect(text).not.toMatch(/さがす|まなぶ/);
        expect(dotsIn(text)).toEqual([]);
    });

    it("紅葉の頁: 眉は「紅葉」（以前は「PHOTO SPOTS · AUTUMN FOLIAGE」）", () => {
        const view = featureView("momiji", null)!;
        const { container } = render(<SpotTopicPage view={view} eyebrow={FEATURES.momiji.eyebrow} />);
        expect(container.querySelector("p.eyebrow")?.textContent).toBe("紅葉");
    });

    it("テーマの頁: 眉は日本語", () => {
        const { container } = render(<SpotTopicPage view={themeView("temples-shrines", "kyoto")!} eyebrow={{ ja: "テーマ", en: "Theme" }} />);
        expect(container.querySelector("p.eyebrow")?.textContent).toBe("テーマ");
    });

    it("観光スポットの一覧: 地方の名前は「北海道と東北」「九州と沖縄」・英字の眉が無い・中黒が無い", async () => {
        const el = await SpotIndexPage();
        const { container } = render(<ToastProvider>{el}</ToastProvider>);
        const heads = [...container.querySelectorAll("h2")].map((h) => textOf(h));
        expect(heads.some((h) => h.startsWith("北海道と東北"))).toBe(true);
        expect(heads.some((h) => h.startsWith("九州と沖縄"))).toBe(true);
        for (const e of container.querySelectorAll(".eyebrow")) expect(textOf(e).trim()).not.toMatch(ENGLISH_EYEBROW);
        expect(dotsIn(ownWords(container))).toEqual([]);
        expect(textOf(container)).not.toMatch(OLD_WORDS);
    });

    it("県の頁（京都府）: 導入文は数を並べない1〜2文・眉は日本語・中黒が無い", async () => {
        const el = await SpotAreaPage({ params: Promise.resolve({ area: "kyoto" }) });
        const { container } = render(<ToastProvider>{el}</ToastProvider>);
        const text = textOf(container);
        expect(text).toContain("京都府の観光スポットは");
        for (const e of container.querySelectorAll(".eyebrow")) expect(textOf(e).trim()).not.toMatch(ENGLISH_EYEBROW);
        expect(dotsIn(ownWords(container))).toEqual([]);
        expect(text).not.toMatch(OLD_WORDS);
    });

    it("今日の日の出と日の入り（ハブと県の頁）: 眉は日本語・中黒が無い", async () => {
        for (const el of [await TodayPrefPage({ params: Promise.resolve({ pref: "kyoto" }) }), TodayHubPage()]) {
            const { container, unmount } = render(el);
            for (const e of container.querySelectorAll(".eyebrow")) expect(textOf(e).trim()).not.toMatch(ENGLISH_EYEBROW);
            expect(textOf(container)).toContain("日の出と日の入り");
            expect(dotsIn(ownWords(container))).toEqual([]);
            unmount();
        }
    });
});

describe("文を作る関数", async () => {
    const { areaIntro } = await import("@/lib/data/spotTopics");
    const { visibleSpots } = await import("@/lib/utils/spotGuide");
    const { SPOTS } = await import("@/lib/data/spots");
    const { placeLine } = await import("@/lib/utils/placeName");
    const { countriesLine } = await import("@/lib/utils/travelRoute");
    const { takenMonthLine } = await import("@/lib/utils/takenMonth");
    const { regionLabel, REGIONS } = await import("@/lib/data/prefectures");
    const { collectionCopy } = await import("@/lib/utils/collections");
    const { exifSettingsLine } = await import("@/lib/utils/exifDisplay");
    const { GAP } = await import("@/lib/utils/textGap");

    it("県の頁の導入文: 全県で、数を並べず（「47件」が無い）・中黒が無い・2文まで", () => {
        const byPref = new Map<string, typeof SPOTS>();
        for (const s of visibleSpots(SPOTS)) {
            const p = s.region?.country === "日本" ? s.region.prefecture : undefined;
            if (p) byPref.set(p, [...(byPref.get(p) ?? []), s]);
        }
        const intros = [...byPref.values()].filter((l) => l.length >= 2).map((l) => areaIntro(l));
        expect(intros.length).toBeGreaterThan(30);
        for (const t of intros) {
            expect(t).not.toMatch(DOTS);
            expect(t).not.toMatch(/\d+件/);
            expect(t.split("。").filter(Boolean).length).toBeLessThanOrEqual(2);
            expect(t).not.toMatch(/\d{4}年|まで|撮りどき/);
        }
    });

    it("写真の札の2行目（撮影地の地域）は中黒で終わらない", () => {
        expect(placeLine("パリ")).toBe("地域");
        expect(placeLine("パリ, フランス")).toBe(`フランス${GAP}地域`);
        expect(placeLine("香川県 観音寺市 高屋神社")).toBe("香川県 観音寺市");
    });

    it("人の頁の国の並び: 「、」で並べ、残りは「ほかNか国」", () => {
        expect(countriesLine(["フランス", "スペイン", "日本", "イタリア"])).toBe("フランス、スペイン、日本ほか1か国");
    });

    it("作例の月: 「、」で並べる", () => {
        expect(takenMonthLine([{ takenAt: "2024-03-01" }, { takenAt: "2024-11-02" }])).toBe("作例が撮られた月（撮影日の分かる2枚）: 3月 1枚、11月 1枚");
    });

    it("地方の名前: 鍵は「九州・沖縄」のまま、画面は「九州と沖縄」", () => {
        expect(REGIONS).toContain("九州・沖縄");
        expect(REGIONS.map(regionLabel).join("")).not.toMatch(DOTS);
        expect(regionLabel("九州・沖縄")).toBe("九州と沖縄");
    });

    it("撮影地の頁の説明: 「EXIF」の専門用語と中黒を使わない", () => {
        for (const type of ["location", "tag", "category", "camera"] as const) {
            const d = collectionCopy(type, "京都", 12).description;
            expect(d).not.toMatch(/EXIF|[・·]/);
        }
        expect(collectionCopy("location", "京都", 12).description).toContain("撮った場所とカメラが分かる");
    });

    it("撮影情報の1行: 区切りは余白", () => {
        expect(exifSettingsLine({ aperture: "f/2.8", exposure: "1/250", iso: 100 })).not.toMatch(DOTS);
    });
});

// ── 網: 画面に出る文字列を全部読む ─────────────────────────────

const ROOT = path.resolve(__dirname, "../..");
/** 画面に出ない所（管理者の道具・法の文書・内部の説明）と、固有名詞の表 */
const SKIP_DIRS = /\/(__tests__|admin|terms|privacy|tools\/fix-locations)\//;
const SKIP_FILES = new Set([
    "lib/utils/placeName.ts", // 地名の表（「サグラダ・ファミリア」の「・」は名前の一部）
    "lib/utils/sunTimes.ts", // 国名と時間帯の表（「ボスニア・ヘルツェゴビナ」）
    "lib/server/sitemap.ts", // 運用メモの説明（画面に出ない）
    "lib/utils/spotGuide.ts", // 台帳の検査の文（ビルドの失敗の文）
    "lib/data/spotVisitFactsCore.ts", // 同上
]);
/** 鍵のまま持つ文字列（画面には `regionLabel` で出す）と、行頭の印 */
const ALLOWED = new Set(["九州・沖縄", "北海道・東北", "・"]);

type Hit = { file: string; line: number; text: string };

function sourceFiles(): string[] {
    const out: string[] = [];
    const walk = (dir: string) => {
        for (const f of fs.readdirSync(dir)) {
            const p = path.join(dir, f);
            if (fs.statSync(p).isDirectory()) { if (!SKIP_DIRS.test(`${p}/`)) walk(p); continue; }
            if (/\.(ts|tsx)$/.test(f) && !/\.(test|d)\.tsx?$/.test(f)) out.push(p);
        }
    };
    walk(path.join(ROOT, "app"));
    walk(path.join(ROOT, "lib"));
    return out.filter((p) => !SKIP_FILES.has(path.relative(ROOT, p)));
}

/** 文字列・テンプレートの字・JSX の文（コメントは見ない） */
function strings(file: string, visit: (node: ts.Node, text: string, sf: ts.SourceFile) => void) {
    const src = fs.readFileSync(file, "utf8");
    const sf = ts.createSourceFile(file, src, ts.ScriptTarget.Latest, true, file.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
    const walk = (n: ts.Node) => {
        if (ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n) || ts.isTemplateHead(n) || ts.isTemplateMiddle(n) || ts.isTemplateTail(n)) visit(n, n.text, sf);
        else if (ts.isJsxText(n)) visit(n, n.text.trim(), sf);
        ts.forEachChild(n, walk);
    };
    walk(sf);
}

const at = (file: string, n: ts.Node, sf: ts.SourceFile, text: string): Hit =>
    ({ file: path.relative(ROOT, file), line: sf.getLineAndCharacterOfPosition(n.getStart()).line + 1, text });

/** 外国の地名の「・」（カタカナの名前の中の点）は名前の一部 */
const FOREIGN_NAME = /^[\p{Script=Katakana}ー＝・]+(州|県|郡|地方|地域圏|島)?$/u;

describe("網: 画面に出る文字列（app と lib）", () => {
    const files = sourceFiles();

    it("「・」「·」で区切らない", () => {
        const hits: Hit[] = [];
        for (const f of files) strings(f, (n, text, sf) => {
            if (!DOTS.test(text) || ALLOWED.has(text) || FOREIGN_NAME.test(text)) return;
            if (ts.isImportDeclaration(n.parent)) return;
            hits.push(at(f, n, sf, text));
        });
        expect(hits).toEqual([]);
    });

    it("「さがす」「払う（スワイプの意味）」を使わない（学ぶの頁の「ブロアーで払う」などの掃除の言葉は別）", () => {
        const hits: Hit[] = [];
        for (const f of files) strings(f, (n, text, sf) => {
            if (/さが[しすせそ]/.test(text)) hits.push(at(f, n, sf, text));
            // 学ぶの頁（lib/data/learn）の「払う」は掃除の言葉（「ブロアーで払う」）なので見ない
            else if (/払[うえっわ]/.test(text) && !path.relative(ROOT, f).startsWith("lib/data/learn/")) hits.push(at(f, n, sf, text));
        });
        expect(hits).toEqual([]);
    });

    it("英字だけの眉を、日本語の表示にそのまま出さない（`eyebrow=\"LIGHT\"` のような直書き・`eyebrow` の段の英字だけの文）", () => {
        const hits: Hit[] = [];
        for (const f of files) {
            if (!f.endsWith(".tsx")) continue;
            const src = fs.readFileSync(f, "utf8");
            const sf = ts.createSourceFile(f, src, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
            const walk = (n: ts.Node) => {
                // <X eyebrow="PHOTO SPOTS" />
                if (ts.isJsxAttribute(n) && n.name.getText(sf) === "eyebrow" && n.initializer && ts.isStringLiteral(n.initializer)
                    && ENGLISH_EYEBROW.test(n.initializer.text)) hits.push(at(f, n, sf, n.initializer.text));
                // <p className="… eyebrow …">SUMMARY</p>
                if (ts.isJsxElement(n)) {
                    const cls = n.openingElement.attributes.properties.find((a) => ts.isJsxAttribute(a) && a.name.getText(sf) === "className");
                    const v = cls && ts.isJsxAttribute(cls) && cls.initializer && ts.isStringLiteral(cls.initializer) ? cls.initializer.text : "";
                    if (/(^|\s)eyebrow(\s|$)/.test(v)) {
                        for (const c of n.children) if (ts.isJsxText(c) && ENGLISH_EYEBROW.test(c.text.trim()) && c.text.trim()) hits.push(at(f, c, sf, c.text.trim()));
                    }
                }
                ts.forEachChild(n, walk);
            };
            walk(sf);
        }
        expect(hits).toEqual([]);
    });
});
