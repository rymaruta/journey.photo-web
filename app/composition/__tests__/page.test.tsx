import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import CompositionGuidePage from "../page";
import { GUIDES, guidePath } from "../guides";

const locale = vi.hoisted(() => ({ current: "ja" }));
vi.mock("../../i18n/context", () => ({ useLocale: () => ({ locale: locale.current }) }));
vi.mock("next/link", () => ({ default: ({ children, href, ...props }: React.AnchorHTMLAttributes<HTMLAnchorElement>) => <a href={href} {...props}>{children}</a> }));

const names = ["三分割", "二分割と十字", "シンメトリー", "日の丸", "水平線", "4×4", "方眼", "田字格", "米字格", "ファイグリッド", "黄金螺旋", "フィボナッチ格子", "黄金三角形", "対角線", "3×3＋対角", "45°の対角", "斜めの三分割", "ダイナミックシンメトリー", "アーマチュア", "ルート長方形", "三角", "放射線", "トンネル", "額縁", "余白", "L字", "Z字", "S字", "C字", "1:1", "4:5", "9:16", "16:9", "3:2、2:1、XPan、√2", "6×4", "iPhone 標準", "水準器"];

describe("撮影ガイド", () => {
  beforeEach(() => { locale.current = "ja"; });

  it("iOS版と同じ37構図を選択できる", () => {
    render(<CompositionGuidePage />);
    expect(names).toHaveLength(37);
    const buttons = screen.getAllByRole("button").filter((button) => button.querySelector("strong"));
    expect(buttons).toHaveLength(37);
    for (const name of names) {
      const button = buttons.find((item) => item.querySelector("strong")?.textContent === name);
      expect(button, name).toBeDefined();
      fireEvent.click(button!);
      expect(button).toHaveAttribute("aria-pressed", "true");
      expect(screen.getByLabelText("構図ガイド線")).toBeInTheDocument();
    }
  });

  it("iOSと同じ35%を初期値とし、15〜70%の範囲で線の濃さを変えられる", () => {
    render(<CompositionGuidePage />);
    const opacity = screen.getByRole("slider", { name: "ガイド線の濃さ" });
    expect(opacity).toHaveAttribute("min", "0.15");
    expect(opacity).toHaveAttribute("max", "0.7");
    expect(opacity).toHaveValue("0.35");
    fireEvent.change(opacity, { target: { value: "0.7" } });
    expect(opacity).toHaveValue("0.7");
    expect(screen.getByText(/70%/)).toBeInTheDocument();
  });

  it("回転・左右反転・リセットを操作できる", () => {
    render(<CompositionGuidePage />);
    const guide = screen.getByLabelText("構図ガイド線");
    const group = guide.querySelector("g");
    expect(group?.getAttribute("transform")).toContain("rotate(0)");
    fireEvent.click(screen.getByRole("button", { name: "右へ90°回転" }));
    expect(group?.getAttribute("transform")).toContain("rotate(90)");
    const flip = screen.getByRole("button", { name: "左右反転" });
    fireEvent.click(flip);
    expect(flip).toHaveAttribute("aria-pressed", "true");
    expect(group?.getAttribute("transform")).toContain("scale(-1 1)");
    fireEvent.click(screen.getByRole("button", { name: "向きをリセット" }));
    expect(group?.getAttribute("transform")).toContain("rotate(0)");
    expect(flip).toHaveAttribute("aria-pressed", "false");
  });

  it("iOS構図のバリエーションを切り替えられる", () => {
    render(<CompositionGuidePage />);
    const symmetry = screen.getAllByRole("button").find((item) => item.querySelector("strong")?.textContent === "シンメトリー");
    fireEvent.click(symmetry!);
    const vertical = screen.getByRole("button", { name: "上下" });
    fireEvent.click(vertical);
    expect(vertical).toHaveAttribute("aria-pressed", "true");
    const ratios = screen.getAllByRole("button").find((item) => item.querySelector("strong")?.textContent === "3:2、2:1、XPan、√2");
    fireEvent.click(ratios!);
    const xpan = screen.getByRole("button", { name: "XPan 65:24" });
    fireEvent.click(xpan);
    expect(xpan).toHaveAttribute("aria-pressed", "true");
  });

  it("三角とL字のiOSバリエーションを切り替えられる", () => {
    render(<CompositionGuidePage />);
    const buttons = screen.getAllByRole("button");
    const triangle = buttons.find((item) => item.querySelector("strong")?.textContent === "三角");
    fireEvent.click(triangle!);
    const down = screen.getByRole("button", { name: "下向き" });
    fireEvent.click(down);
    expect(down).toHaveAttribute("aria-pressed", "true");
    const lShape = buttons.find((item) => item.querySelector("strong")?.textContent === "L字");
    fireEvent.click(lShape!);
    const topRight = screen.getByRole("button", { name: "右上" });
    fireEvent.click(topRight);
    expect(topRight).toHaveAttribute("aria-pressed", "true");
  });

  it("ガイド線を表示・非表示に切り替えられる", () => {
    render(<CompositionGuidePage />);
    expect(screen.getByLabelText("構図ガイド線")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("switch", { name: "ガイド線を表示", checked: true }));
    expect(screen.queryByLabelText("構図ガイド線")).toBeNull();
    expect(screen.getByRole("switch", { name: "ガイド線を表示" })).toHaveAttribute("aria-checked", "false");
  });

  it("パンくずはホームへ戻り、端末内だけの注記は写真を選ぶボタンのすぐ下に1回だけ", () => {
    render(<CompositionGuidePage />);
    const crumbs = screen.getByRole("navigation");
    expect(within(crumbs).getByRole("link", { name: "ホーム" })).toHaveAttribute("href", "/");
    expect(within(crumbs).getByText("構図ガイド")).toHaveAttribute("aria-current", "page");
    expect(screen.getAllByText(/37種類の構図を並べています/).length).toBeGreaterThan(0);
    const notes = screen.getAllByText("写真は端末内だけで表示し、アップロードしません。");
    expect(notes).toHaveLength(1);
    expect(notes[0].previousElementSibling).toBe(screen.getByRole("button", { name: "自分の写真を選ぶ" }));
  });

  it("一覧は「基本の構図」18種類と「そのほかのガイド線」19種類に分かれる", () => {
    render(<CompositionGuidePage />);
    const sections = [/基本の構図/, /そのほかのガイド線/].map((name) => screen.getByRole("region", { name }));
    expect(sections.map((el) => within(el).getByRole("heading", { level: 2 }).textContent)).toEqual(["基本の構図18種類", "そのほかのガイド線19種類"]);
    expect(sections.map((el) => within(el).getAllByRole("button").length)).toEqual([18, 19]);
  });

  it("英語の表示では、向きと比率の選択肢も英語", () => {
    locale.current = "en";
    render(<CompositionGuidePage />);
    fireEvent.click(screen.getByRole("button", { name: /^Diagonals/ }));
    const names = within(screen.getByRole("group", { name: "Guide variant" })).getAllByRole("button").map((b) => b.textContent);
    expect(names).toHaveLength(3);
    for (const name of names) expect(name).not.toMatch(/[ぁ-んァ-ヶ一-龠]/);
  });

  // 37種のうち19種が同じ「構図の配置を確認」だった（2026-12-25）
  it.each([["ja", "構図の配置を確認|位置関係を確認"], ["en", "Composition placement|Compare your subject placement"]])("どの構図にも、ほかと重ならない説明がある（%s）", (lang, generic) => {
    locale.current = lang;
    render(<CompositionGuidePage />);
    const buttons = screen.getAllByRole("button").filter((button) => button.querySelector("strong"));
    const scenes = buttons.map((button) => button.querySelector("span span")!.textContent!);
    const tips = buttons.map((button) => {
      fireEvent.click(button);
      return screen.getByTestId("composition-tip").textContent!;
    });
    for (const texts of [scenes, tips]) {
      expect(texts).toHaveLength(37);
      expect(new Set(texts).size, texts.filter((t, i) => texts.indexOf(t) !== i).join()).toBe(37);
      for (const t of texts) {
        expect(t.length).toBeGreaterThan(3);
        expect(t).not.toMatch(new RegExp(generic));
        expect(t).not.toMatch(/[・·]/);
      }
    }
  });
});

describe("自分の写真を入れる", () => {
  let images: Array<{ onload?: () => void; onerror?: () => void; naturalWidth: number; naturalHeight: number; src: string }> = [];
  const revoke = vi.fn();
  beforeEach(() => {
    locale.current = "ja";
    images = [];
    revoke.mockClear();
    let n = 0;
    vi.stubGlobal("Image", class { naturalWidth = 0; naturalHeight = 0; src = ""; constructor() { images.push(this); } });
    vi.spyOn(URL, "createObjectURL").mockImplementation(() => `blob:${++n}`);
    vi.spyOn(URL, "revokeObjectURL").mockImplementation(revoke);
  });
  afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });
  const choose = () => fireEvent.change(document.querySelector("input[type=file]")!, { target: { files: [new File(["x"], "a.jpg", { type: "image/jpeg" })] } });
  const load = (i: number, w: number, h: number) => act(() => { images[i].naturalWidth = w; images[i].naturalHeight = h; images[i].onload!(); });
  const frame = () => screen.getByTestId("composition-frame");

  it("枠は写真の縦横の比になり、ボタンは「別の写真を選ぶ」「写真を取り除く」になる", () => {
    render(<CompositionGuidePage />);
    expect(frame().style.getPropertyValue("--r")).toBe("0.75");
    choose();
    load(0, 3000, 2000);
    expect(frame().style.getPropertyValue("--r")).toBe("1.5");
    expect(frame().querySelector("svg")).toHaveAttribute("viewBox", "0 0 600 400");
    expect(frame().querySelector("img")).toHaveAttribute("src", "blob:1");
    expect(screen.getByRole("button", { name: "別の写真を選ぶ" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "写真を取り除く" }));
    expect(frame().querySelector("img")).toBeNull();
    expect(revoke).toHaveBeenCalledWith("blob:1");
    expect(screen.getByRole("button", { name: "自分の写真を選ぶ" })).toBeInTheDocument();
  });

  it("開けないときはそう言って次の一手を残し、開けている写真と選んだ構図は消さない", () => {
    render(<CompositionGuidePage />);
    choose();
    act(() => images[0].onerror!());
    expect(screen.getByRole("alert").textContent).toBe("この写真は開けませんでした。JPEG や PNG などの写真を選んでください。");
    expect(screen.getByLabelText("構図ガイド線")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "別の写真を選ぶ" })).toBeInTheDocument();
    choose();
    load(1, 1000, 1000);
    expect(screen.getByRole("alert").textContent).toBe("");
    choose();
    act(() => images[2].onerror!());
    expect(frame().querySelector("img")).toHaveAttribute("src", "blob:2");
  });

  it("続けて選んだら、遅れて届いた前の写真に戻さない", () => {
    render(<CompositionGuidePage />);
    choose();
    choose();
    load(1, 1000, 1000);
    load(0, 3000, 2000);
    expect(frame().querySelector("img")).toHaveAttribute("src", "blob:2");
  });
});

describe("ガイド線の形は、写真の縦横の比が変わっても正しい", () => {
  /** 切り取りの枠の 横÷縦 */
  const cropRatio = (d: string) => { const m = d.match(/h([\d.]+)v([\d.]+)/)!; return Number(m[1]) / Number(m[2]); };
  const lines = (d: string) => [...d.matchAll(/M([\d.-]+) ([\d.-]+)L([\d.-]+) ([\d.-]+)/g)].map((m) => m.slice(1).map(Number));
  const SIZES = [[300, 400], [600, 400], [225, 400], [400, 400]];

  it.each(SIZES)("%i×%i: 比の枠はその比のまま、枠からはみ出さない", (w, h) => {
    for (const [id, r] of [["square", 1], ["ratio4x5", 0.8], ["ratio9x16", 9 / 16], ["ratio16x9", 16 / 9], ["rootRectangle", Math.SQRT2]] as const) {
      const d = guidePath(id, 0, w, h);
      expect(cropRatio(d), id).toBeCloseTo(r, 1);
      const [, cw, ch] = d.match(/h([\d.]+)v([\d.]+)/)!.map(Number);
      expect(cw).toBeLessThanOrEqual(w + 0.01);
      expect(ch).toBeLessThanOrEqual(h + 0.01);
    }
  });

  it.each(SIZES)("%i×%i: 45°は45°、黄金三角形とダイナミックシンメトリーは対角線に直角", (w, h) => {
    for (const [x1, y1, x2, y2] of lines(guidePath("diagonal45", 0, w, h))) expect(Math.abs(x2 - x1)).toBeCloseTo(Math.abs(y2 - y1), 1);
    const [main, a, b] = lines(guidePath("goldenTriangle", 0, w, h));
    for (const s of [a, b]) expect(((s[2] - s[0]) * (main[2] - main[0]) + (s[3] - s[1]) * (main[3] - main[1])) / (w * h)).toBeCloseTo(0, 2);
    const dyn = lines(guidePath("dynamicSymmetry", 0, w, h));
    // 左上から引く線は、右上から左下への対角線に直角
    expect(((dyn[2][2] - dyn[2][0]) * (dyn[1][2] - dyn[1][0]) + (dyn[2][3] - dyn[2][1]) * (dyn[1][3] - dyn[1][1])) / (w * h)).toBeCloseTo(0, 2);
  });

  it("三分割は横長でも3等分、方眼はどの枠でも正方形", () => {
    expect(guidePath("thirds", 0, 600, 400)).toBe("M200 0V400M400 0V400M0 133.33H600M0 266.67H600");
    const xs = lines(guidePath("squareGrid", 0, 600, 400)).filter(([x1, , x2]) => x1 === x2).map(([x]) => x).sort((p, q) => p - q);
    const ys = lines(guidePath("squareGrid", 0, 600, 400)).filter(([, y1, , y2]) => y1 === y2).map(([, y]) => y).sort((p, q) => p - q);
    expect(xs[1] - xs[0]).toBeCloseTo(ys[1] - ys[0], 1);
  });

  it("#<構図> で来たら、その構図を開く。知らない名前は三分割のまま", () => {
    const chosen = () => screen.getAllByRole("button", { pressed: true }).map((b) => b.querySelector("strong")?.textContent).filter(Boolean);
    window.history.replaceState(null, "", "/composition#hinomaru");
    const { unmount } = render(<CompositionGuidePage />);
    expect(chosen()).toEqual(["日の丸"]);
    window.history.replaceState(null, "", "/composition#symmetry");
    act(() => { window.dispatchEvent(new Event("hashchange")); });
    expect(chosen()).toEqual(["シンメトリー"]);
    unmount();
    window.history.replaceState(null, "", "/composition#unknown");
    render(<CompositionGuidePage />);
    expect(chosen()).toEqual(["三分割"]);
    window.history.replaceState(null, "", "/composition");
  });

  it("水平線の「下寄り」と「上寄り」は、別の高さに引く", () => {
    expect(guidePath("horizon", 0, 300, 400)).toBe("M0 266.67L300 266.67");
    expect(guidePath("horizon", 1, 300, 400)).toBe("M0 133.33L300 133.33");
  });

  it("90°回しても、線は枠の端まで届く", () => {
    render(<CompositionGuidePage />);
    fireEvent.click(screen.getByRole("button", { name: "右へ90°回転" }));
    const g = screen.getByLabelText("構図ガイド線").querySelector("g")!;
    // 縦横を入れ替えた枠（400×300）に描いてから回す
    expect(g.getAttribute("transform")).toContain("translate(-200 -150)");
    expect(g.querySelector("path")!.getAttribute("d")).toContain("H400");
  });

  it("どの構図も、数でない座標を出さない", () => {
    for (const { id } of GUIDES) for (let v = 0; v < 4; v++) expect(guidePath(id, v, 533.3, 400), id).not.toMatch(/NaN|undefined|Infinity/);
  });
});
