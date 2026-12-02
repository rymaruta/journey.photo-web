import React from "react";
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import type { SpotSample } from "@/lib/data/spotSamples";
import type { SpotCoverImage } from "@/lib/data/spots";
import SpotHero from "../SpotHero";

/**
 * **観光スポットの頁の上の写真の列**（2026-12-02 判断・案の模型の「4 Web の観光スポットの頁」）。
 * 代表写真と作例を横に送れる1つの列にした。数の出し方・読めない画像を外す・出典が替わる・送り方を、描いた結果で見る。
 */

const COVER: SpotCoverImage = {
    src: "/images/spots/toyokawa-inari.jpg", alt: "豊川稲荷", title: "Toyokawa Inari 01", aspectRatio: 1.5,
    credit: "Akonnchiroll", license: "cc-by-sa", licenseLabel: "CC BY-SA 4.0",
    licenseUrl: "https://creativecommons.org/licenses/by-sa/4.0",
    sourceUrl: "https://commons.wikimedia.org/wiki/File:Toyokawa_Inari_01.jpg",
    checkedAt: "2026-10-11", verifiedPlace: true,
};
const sample = (n: number, extra: Partial<SpotSample> = {}): SpotSample => ({
    src: `https://upload.wikimedia.org/wikipedia/commons/thumb/a/ab/S${n}.jpg/1280px-S${n}.jpg`, width: 1280, height: 853,
    author: `作者${n}`, license: "CC BY-SA 4.0", licenseUrl: "https://creativecommons.org/licenses/by-sa/4.0",
    sourceUrl: `https://commons.wikimedia.org/wiki/File:S${n}.jpg`, title: `S${n}`, ...extra,
});

const view = (props: { cover?: SpotCoverImage; samples?: SpotSample[]; showCoverCredit?: boolean } = {}) => render(
    <SpotHero spot={{ name: "豊川稲荷" }} region="愛知県 豊川市" isJa
              cover={props.cover} showCoverCredit={props.showCoverCredit ?? Boolean(props.cover)} samples={props.samples ?? []} />,
);
const imgs = () => Array.from(screen.getByTestId("spot-hero").querySelectorAll("img"));
const count = () => screen.queryByTestId("spot-hero-count")?.textContent ?? null;
/** 今見えている出典の行（ほかの写真の出典は同じ升に重ねて見えなくしてある） */
const currentCredit = () => document.querySelector("[data-testid='spot-hero-credit'][data-current='true']")!.textContent;

afterEach(() => {
    vi.restoreAllMocks();
});

describe("写真の数", () => {
    it("代表写真と作例を1つの列に並べ、右上に「1 / 3」（読み上げは「写真 1 / 3」）", () => {
        view({ cover: COVER, samples: [sample(1), sample(2)] });
        expect(imgs()).toHaveLength(3);
        expect(count()).toBe("写真 1 / 3");
        expect(screen.getByTestId("spot-hero-count").getAttribute("aria-live")).toBe("polite");
        // 写真ごとに「写真 n / 3」と名乗る
        const slides = screen.getAllByTestId("spot-hero-slide");
        expect(slides.map((s) => s.getAttribute("aria-label"))).toEqual(["写真 1 / 3", "写真 2 / 3", "写真 3 / 3"]);
        // 右の端に次の写真をのぞかせる（36px）
        expect(slides[0].style.width).toBe("calc(100% - 36px)");
    });

    it("1枚なら数も前後のボタンも出さず、写真は箱の幅いっぱい。キーの止まり先にもしない", () => {
        view({ cover: COVER });
        expect(count()).toBeNull();
        expect(screen.queryByTestId("spot-hero-prev")).toBeNull();
        expect(screen.queryByTestId("spot-hero-next")).toBeNull();
        expect(screen.getByTestId("spot-hero-slide").style.width).toBe("100%");
        expect(screen.getByTestId("spot-hero-slide").hasAttribute("aria-label")).toBe(false);
        expect(screen.getByTestId("spot-hero-track").hasAttribute("tabindex")).toBe(false);
    });

    it("作例だけでも列になる（代表写真の無い頁）", () => {
        view({ samples: [sample(1), sample(2)] });
        expect(count()).toBe("写真 1 / 2");
        expect(screen.queryByTestId("spot-map-hero")).toBeNull();
    });
});

describe("読めない画像は列から外す", () => {
    it("🔴 読めなかった1枚は出典ごと外し、数も出せた枚数にする（5枚と言って2枚しか出ない、を作らない）", () => {
        view({ cover: COVER, samples: [sample(1), sample(2)] });
        fireEvent.error(imgs()[1]);
        expect(imgs()).toHaveLength(2);
        expect(count()).toBe("写真 1 / 2");
        // 外した写真の出典は見せない（升の高さを保つため、見えない形で HTML には残す）
        const gone = screen.getAllByTestId("spot-hero-credit").find((c) => c.textContent!.includes("作者1"))!;
        expect(gone.className).toContain("invisible");
        expect(gone.getAttribute("aria-hidden")).toBe("true");
        fireEvent.keyDown(screen.getByTestId("spot-hero-track"), { key: "ArrowRight" });
        expect(currentCredit()).toContain("作者2");
        // もう1枚読めなければ1枚＝数を出さない
        fireEvent.error(imgs()[1]);
        expect(imgs()).toHaveLength(1);
        expect(count()).toBeNull();
    });

    it("全部読めなければ地図の形。箱の高さは写真のときのまま（下が飛ばない）", () => {
        view({ cover: COVER, samples: [sample(1)] });
        for (const img of imgs()) fireEvent.error(img);
        expect(imgs()).toHaveLength(0);
        expect(screen.getByTestId("spot-map-hero").textContent).toContain("代表写真はまだありません");
        expect(screen.getByTestId("spot-hero-box").className).toContain("aspect-[4/3]");
        // 出典は1つも見せない（升は見えないまま高さを保つ＝下が飛ばない）
        expect(document.querySelector("[data-testid='spot-hero-credit'][data-current='true']")).toBeNull();
        for (const c of screen.getAllByTestId("spot-hero-credit")) expect(c.className).toContain("invisible");
    });

    it("水和の前に失敗し終えた画像（onError が届かない）も、水和のあとに decode で見つけて外す", async () => {
        // 2枚目だけ壊れている（decode が断られ、幅が 0）
        vi.spyOn(HTMLImageElement.prototype, "decode").mockImplementation(function (this: HTMLImageElement) {
            return this.src.includes("S1") ? Promise.reject(new Error("broken")) : Promise.resolve();
        });
        view({ cover: COVER, samples: [sample(1), sample(2)] });
        await waitFor(() => expect(imgs()).toHaveLength(2));
        expect(count()).toBe("写真 1 / 2");
        expect(imgs().some((i) => i.src.includes("S1"))).toBe(false);
    });

    it("decode が断っても、描けている画像（幅がある）は外さない", async () => {
        vi.spyOn(HTMLImageElement.prototype, "decode").mockRejectedValue(new Error("busy"));
        vi.spyOn(HTMLImageElement.prototype, "naturalWidth", "get").mockReturnValue(1280);
        view({ cover: COVER, samples: [sample(1)] });
        await new Promise((r) => setTimeout(r, 0));
        expect(imgs()).toHaveLength(2);
    });

    it("写真が1枚も無い頁は、はじめから低い地図の形", () => {
        view({});
        expect(screen.getByTestId("spot-map-hero")).toBeTruthy();
        expect(screen.getByTestId("spot-hero-box").className).toContain("aspect-[2/1]");
    });
});

describe("出典の行は今見ている写真の分", () => {
    it("🔴 送ると出典が替わる。全部の出典は HTML に入り、今の1枚だけ見える", () => {
        view({ cover: COVER, samples: [sample(1)] });
        expect(currentCredit()).toBe("Toyokawa Inari 01 / 写真: Akonnchiroll / CC BY-SA 4.0 / Wikimedia Commons（一部を切り抜いて表示）");
        const all = screen.getAllByTestId("spot-hero-credit");
        expect(all).toHaveLength(2);
        expect(all[1].className).toContain("invisible");
        expect(all[1].getAttribute("aria-hidden")).toBe("true");
        // 出典のリンクは見えない写真の分も HTML にある（検索・表示条件）
        expect(all[1].querySelector('a[href="https://commons.wikimedia.org/wiki/File:S1.jpg"]')).toBeTruthy();

        fireEvent.keyDown(screen.getByTestId("spot-hero-track"), { key: "ArrowRight" });
        expect(count()).toBe("写真 2 / 2");
        expect(currentCredit()).toBe("作例S1 / 写真: 作者1 / CC BY-SA 4.0 / Wikimedia Commons");
        expect(all[0].className).toContain("invisible");
    });

    it("出典の要らない代表写真（運営の写真）は出典の行を出さない", () => {
        view({ cover: { ...COVER, license: "owner", licenseLabel: undefined }, showCoverCredit: false });
        expect(screen.queryByTestId("spot-hero-credits")).toBeNull();
    });

    it("代表写真は枠に合わせて切り抜き、作例は切り抜かない（元の縦横比のまま）", () => {
        view({ cover: COVER, samples: [sample(1)] });
        expect(imgs()[0].className).toContain("object-cover");
        expect(imgs()[1].className).toContain("object-contain");
    });
});

describe("送り方", () => {
    it("矢印のキーで前後へ。端では止まる", () => {
        view({ cover: COVER, samples: [sample(1), sample(2)] });
        const track = screen.getByTestId("spot-hero-track");
        expect(track.getAttribute("tabindex")).toBe("0");
        fireEvent.keyDown(track, { key: "ArrowLeft" });
        expect(count()).toBe("写真 1 / 3");
        fireEvent.keyDown(track, { key: "ArrowRight" });
        fireEvent.keyDown(track, { key: "ArrowRight" });
        fireEvent.keyDown(track, { key: "ArrowRight" });
        expect(count()).toBe("写真 3 / 3");
        fireEvent.keyDown(track, { key: "ArrowLeft" });
        expect(count()).toBe("写真 2 / 3");
    });

    it("前と次のボタン（PC の幅だけ・当たり 44）。端のボタンは出さない", () => {
        view({ cover: COVER, samples: [sample(1)] });
        expect(screen.queryByRole("button", { name: "前の写真" })).toBeNull();
        const next = screen.getByRole("button", { name: "次の写真" });
        expect(next.className.split(/\s+/)).toEqual(expect.arrayContaining(["hidden", "sm:inline-flex", "w-11", "h-11"]));
        fireEvent.click(next);
        expect(count()).toBe("写真 2 / 2");
        expect(screen.queryByRole("button", { name: "次の写真" })).toBeNull();
        fireEvent.click(screen.getByRole("button", { name: "前の写真" }));
        expect(count()).toBe("写真 1 / 2");
    });

    it("指で送ったら（スクロール）、いちばん左に寄った写真の番号になる", async () => {
        view({ cover: COVER, samples: [sample(1), sample(2)] });
        const track = screen.getByTestId("spot-hero-track");
        const slides = screen.getAllByTestId("spot-hero-slide");
        for (const s of slides) Object.defineProperty(s, "offsetWidth", { configurable: true, value: 354 });
        Object.defineProperty(track, "scrollWidth", { configurable: true, value: 354 * 3 + 8 });
        Object.defineProperty(track, "clientWidth", { configurable: true, value: 390 });
        track.scrollLeft = 358;
        fireEvent.scroll(track);
        await waitFor(() => expect(count()).toBe("写真 2 / 3"));
        // 送りきった端は最後の1枚
        track.scrollLeft = 354 * 3 + 8 - 390;
        fireEvent.scroll(track);
        await waitFor(() => expect(count()).toBe("写真 3 / 3"));
    });

    it("ボタンとキーの送りは滑らせる。「動きを減らす」の設定では滑らせない", () => {
        const scrollTo = vi.fn();
        Object.defineProperty(HTMLElement.prototype, "scrollTo", { configurable: true, value: scrollTo });
        const had = Object.getOwnPropertyDescriptor(window, "matchMedia");
        const mq = (matches: boolean) => Object.defineProperty(window, "matchMedia", { configurable: true, value: () => ({ matches }) });

        mq(false);
        const { unmount } = view({ cover: COVER, samples: [sample(1)] });
        fireEvent.keyDown(screen.getByTestId("spot-hero-track"), { key: "ArrowRight" });
        expect(scrollTo).toHaveBeenLastCalledWith(expect.objectContaining({ behavior: "smooth" }));
        unmount();

        mq(true);
        view({ cover: COVER, samples: [sample(1)] });
        fireEvent.keyDown(screen.getByTestId("spot-hero-track"), { key: "ArrowRight" });
        expect(scrollTo).toHaveBeenLastCalledWith(expect.objectContaining({ behavior: "auto" }));
        if (had) Object.defineProperty(window, "matchMedia", had); else delete (window as { matchMedia?: unknown }).matchMedia;
        delete (HTMLElement.prototype as { scrollTo?: unknown }).scrollTo;
    });
});

describe("検索と読み込み", () => {
    it("最初の1枚は先に読む（fetchpriority=high）。どの写真も HTML に出て、作例の alt は場所の名前つき", () => {
        view({ cover: COVER, samples: [sample(1)] });
        expect(imgs()[0].getAttribute("fetchpriority")).toBe("high");
        expect(imgs()[0].getAttribute("loading")).not.toBe("lazy");
        expect(imgs()[1].getAttribute("fetchpriority")).toBe("low");
        expect(imgs()[1].getAttribute("alt")).toBe("豊川稲荷の写真（作例、撮影: 作者1）");
    });

    it("画像を保存させる道（ダウンロード・元画像への直リンク）を作らない", () => {
        view({ cover: COVER, samples: [sample(1)] });
        const hero = screen.getByTestId("spot-hero");
        expect(hero.querySelector("a[download]")).toBeNull();
        for (const a of Array.from(hero.querySelectorAll("a"))) {
            expect(a.getAttribute("href"), a.textContent!).not.toMatch(/upload\.wikimedia\.org|\/images\/spots\//);
        }
        for (const img of imgs()) expect(img.getAttribute("draggable")).toBe("false");
    });
});
