import "react";
import { describe, expect, it } from "vitest";
import { renderToString } from "react-dom/server";
import { render, screen, fireEvent } from "@testing-library/react";
import ChapterPage, { generateStaticParams } from "../[slug]/page";
import { CHAPTERS } from "@/lib/data/learn/chapters";

describe("教科書の章の頁", () => {
    it("書き終えた章ぶんの静的な頁を作る", () => {
        expect(generateStaticParams().map((p) => p.slug)).toEqual(CHAPTERS.map((c) => c.slug));
    });

    it("見出し・目次・節・まとめ・練習・クイズ・次へ、が出る（ピントとぼけ）", async () => {
        const { container } = render(await ChapterPage({ params: Promise.resolve({ slug: "focus-and-blur" }) }));
        expect(screen.getByRole("heading", { level: 1 }).className).toContain("font-serif");
        expect(screen.getAllByTestId("learn-section").length).toBeGreaterThanOrEqual(6);
        expect(screen.getAllByTestId("learn-diagram").length).toBeGreaterThanOrEqual(1);
        expect(screen.getAllByTestId("learn-drill").length).toBeGreaterThanOrEqual(3);
        // 「次に読む」は1か所。前後の章と、関連の頁で同じ行き先を2度出さない。アプリの札は足もとの1枚だけ（本文に持たない）
        const next = Array.from(container.querySelectorAll("[data-testid=learn-next] a")).map((a) => a.getAttribute("href"));
        expect(new Set(next).size).toBe(next.length);
        expect(next).toEqual(expect.arrayContaining(["/learn/camera-basics", "/learn/motion", "/learn"]));
        expect(screen.queryByTestId("app-install-card")).toBeNull();
        // 目次は節の全部＋「まとめ、練習、クイズ」を指し、行き先が頁の中にある
        const toc = Array.from(container.querySelectorAll("nav[aria-labelledby=learn-toc-title] a")).map((a) => a.getAttribute("href")!.slice(1));
        expect(toc.length).toBe(screen.getAllByTestId("learn-section").length + 1);
        for (const id of toc) expect(container.querySelector(`[id="${id}"]`), id).not.toBeNull();
        expect(container.querySelectorAll("script[type='application/ld+json']").length).toBe(2);
    });

    it("クイズ: 選ぶと正誤と理由が出て、選び終わると点数が出る", async () => {
        render(await ChapterPage({ params: Promise.resolve({ slug: "focus-and-blur" }) }));
        const quiz = screen.getByTestId("learn-quiz");
        const fieldsets = quiz.querySelectorAll("fieldset");
        // 載ったあと（useEffect 後）は、選ぶまで理由が伏せられる
        expect(quiz.querySelectorAll("[data-testid=learn-quiz-why]").length).toBe(0);
        fieldsets.forEach((f) => fireEvent.click(f.querySelector("button")!));
        expect(quiz.querySelectorAll("[data-testid=learn-quiz-why]").length).toBe(fieldsets.length);
        expect(screen.getByRole("status").textContent).toMatch(/問中 \d+ 問正解/);
    });
});

describe("動き始める前の HTML（検索・JavaScript なし）", () => {
    it("クイズ: 押せない選択肢は出さず、答えと解説を閉じた形で全部持つ", async () => {
        const c = CHAPTERS.find((x) => x.slug === "motion")!;
        const root = document.createElement("div");
        root.innerHTML = renderToString(await ChapterPage({ params: Promise.resolve({ slug: "motion" }) }));
        const quiz = root.querySelector("[data-testid=learn-quiz]")!;
        expect(quiz.querySelectorAll("button").length).toBe(0);
        expect(Array.from(quiz.querySelectorAll("details [data-testid=learn-quiz-answer]")).map((x) => x.textContent)).toEqual(c.quiz.map((q) => q.why));
        expect(quiz.querySelectorAll("details[open]").length).toBe(0);
    });

    it("露出の道具: つまみは見せず（読み上げにも出さず）、いまの設定と、読み込めないときの文を持つ", async () => {
        const { default: ExposureLab } = await import("../camera-basics/ExposureLab");
        const root = document.createElement("div");
        root.innerHTML = renderToString(<ExposureLab />);
        expect(root.querySelector("[data-testid=exposure-waiting]")!.textContent).toMatch(/F5\.6.*1\/125秒.*ISO 100.*読み込めませんでした/);
        for (const x of root.querySelectorAll("input, button")) expect(x.closest(".invisible")).not.toBeNull();
    });
});

describe("第1章（カメラの使い方 完全入門）も、他の章と同じ部品でそろっている", () => {
    it("図・まとめ・練習・確認クイズ・露出のシミュレーターが出る", async () => {
        const { default: BasicsPage } = await import("../camera-basics/page");
        render(await BasicsPage());
        expect(screen.getAllByTestId("learn-diagram").length).toBeGreaterThanOrEqual(5);
        expect(screen.getAllByTestId("learn-drill").length).toBeGreaterThanOrEqual(3);
        expect(screen.getByTestId("learn-quiz")).toBeTruthy();
        expect(screen.getAllByTestId("learn-lesson").length).toBeGreaterThanOrEqual(10);
    });
});

describe("本文の中の観光スポットへのリンク（2026-11-11・#527）", () => {
    it("章の本文の [文字](/spots/…) はリンクとして出て、印の文字は画面に残らない（動きの章）", async () => {
        const { container } = render(await ChapterPage({ params: Promise.resolve({ slug: "motion" }) }));
        const a = container.querySelector('a[href="/spots/fukuroda-falls"]');
        expect(a?.textContent).toBe("袋田の滝");
        expect(a?.getAttribute("data-testid")).toBe("learn-inline-link");
        expect(screen.getAllByTestId("learn-inline-link").length).toBeGreaterThanOrEqual(3);
        expect(container.textContent).not.toMatch(/\]\(\/spots/);
    });

    it("第1章の本文・撮影の手引きの中のリンクも出る", async () => {
        const { default: BasicsPage } = await import("../camera-basics/page");
        const { container } = render(await BasicsPage());
        expect(container.querySelector('a[href="/spots/snow"]')?.textContent).toBe("雪景色の観光スポット");
        expect(container.querySelector('a[href="/spots/kegon-falls"]')?.textContent).toBe("華厳の滝");
        expect(container.textContent).not.toMatch(/\]\(\/spots/);
    });
});
