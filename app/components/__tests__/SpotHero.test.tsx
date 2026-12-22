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

describe("写真の箱の高さ", () => {
    it("開いた画面に「行きたい」が入るように、スマホは画面の 32%・PC は 50%（最大 520px）で止める", () => {
        view({ cover: COVER, samples: [sample(1)] });
        const box = screen.getByTestId("spot-hero-box");
        expect(box.className.split(/\s+/)).toEqual(expect.arrayContaining(["max-h-[max(32svh,180px)]", "sm:max-h-[min(50svh,520px)]"]));
        // 上の指定より強い、直書きの高さを残さない
        expect(box.style.maxHeight).toBe("");
    });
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
        // 1枚も出せなければ出典の升ごと畳む（見えない升だけが黒い空白として残らない）
        expect(screen.queryByTestId("spot-hero-credits")).toBeNull();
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
        expect(currentCredit()).toBe("S1 / 写真: 作者1 / CC BY-SA 4.0 / Wikimedia Commons");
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

    it("前と次のボタン（PC の幅だけ・当たり 44）。端では消さずに押せない形（止まり先が飛ばない）。輪は白", () => {
        view({ cover: COVER, samples: [sample(1)] });
        const prev = screen.getByRole("button", { name: "前の写真" });
        const next = screen.getByRole("button", { name: "次の写真" });
        expect(prev.getAttribute("aria-disabled")).toBe("true");
        expect(next.hasAttribute("aria-disabled")).toBe(false);
        expect(next.className.split(/\s+/)).toEqual(expect.arrayContaining(["hidden", "sm:inline-flex", "w-11", "h-11", "focus-visible:ring-white"]));
        next.focus();
        fireEvent.click(next);
        expect(count()).toBe("写真 2 / 2");
        // 端に来ても同じボタンのまま（消えない）で、止まり先も残る
        expect(screen.getByRole("button", { name: "次の写真" })).toBe(next);
        expect(next.getAttribute("aria-disabled")).toBe("true");
        expect(document.activeElement).toBe(next);
        fireEvent.click(next);
        expect(count()).toBe("写真 2 / 2");
        fireEvent.click(prev);
        expect(count()).toBe("写真 1 / 2");
    });

    it("列は読み上げの区切り（「〈名前〉の写真」）。1枚ずつは「写真 n / N」で、「写真」を2度言わない。止まったときの輪は白", () => {
        view({ cover: COVER, samples: [sample(1)] });
        const track = screen.getByRole("region", { name: "豊川稲荷の写真" });
        expect(track).toBe(screen.getByTestId("spot-hero-track"));
        expect(track.className).toContain("focus-visible:ring-white");
        expect(track.className).not.toContain("ring-accent");
        for (const s of screen.getAllByTestId("spot-hero-slide")) expect(s.hasAttribute("aria-roledescription")).toBe(false);
        expect(screen.getAllByRole("group").map((g) => g.getAttribute("aria-label"))).toEqual(["写真 1 / 2", "写真 2 / 2"]);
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
    it("🔴 1枚目は先に高い優先度、2枚目は先に低い優先度、3枚目から後は遅れて読む。どの写真も HTML に出る", () => {
        view({ cover: COVER, samples: [sample(1), sample(2), sample(3)] });
        const [a, b, c, d] = imgs();
        expect([a, b, c, d].map((i) => i.getAttribute("loading"))).toEqual(["eager", "eager", "lazy", "lazy"]);
        expect(a.getAttribute("fetchpriority")).toBe("high");
        expect(b.getAttribute("fetchpriority")).toBe("low");
        expect(c.hasAttribute("fetchpriority")).toBe(false);
        expect(b.getAttribute("alt")).toBe("豊川稲荷の写真（撮影: 作者1）");
        expect(d.getAttribute("src")).toContain("S3");
    });

    it("🔴 スマホでは 960px の版を選ばせる（申告は 320px）。640px 以上は枠の幅", () => {
        view({ samples: [sample(1)] });
        const img = imgs()[0];
        expect(img.getAttribute("sizes")).toBe("(min-width: 640px) calc(100vw - 36px), 320px");
        expect(img.getAttribute("srcset")).toContain("500px-S1.jpg 500w");
        expect(img.getAttribute("srcset")).toContain("960px-S1.jpg 960w");
        expect(img.getAttribute("src")).toContain("960px-S1.jpg");
    });

    it("遅れて読む画像は、読もうとして失敗した時点で外れ、そのとき数も直る（まだ読んでいない画像は触らない）", async () => {
        // 3枚目（S2）はまだ読んでいない（complete でない）。decode を呼ぶと断られる作りにして、呼ばれないことを見る
        const decode = vi.spyOn(HTMLImageElement.prototype, "decode").mockImplementation(function (this: HTMLImageElement) {
            return this.src.includes("S2") ? Promise.reject(new Error("not loaded")) : Promise.resolve();
        });
        vi.spyOn(HTMLImageElement.prototype, "complete", "get").mockImplementation(function (this: HTMLImageElement) {
            return !this.src.includes("S2");
        });
        view({ cover: COVER, samples: [sample(1), sample(2)] });
        await new Promise((r) => setTimeout(r, 0));
        expect(count()).toBe("写真 1 / 3");
        expect(decode.mock.contexts.some((c) => (c as HTMLImageElement).src.includes("S2"))).toBe(false);
        // 送って近づき、読もうとして失敗した
        fireEvent.error(imgs().find((i) => i.src.includes("S2"))!);
        expect(count()).toBe("写真 1 / 2");
    });

    it("読めずに外した作例を親へ知らせる（頁の最後の注記を出せた写真だけで書くため）", () => {
        const gone = vi.fn();
        render(<SpotHero spot={{ name: "豊川稲荷" }} region="" isJa cover={COVER} showCoverCredit samples={[sample(1), sample(2)]} onSamplesGone={gone} />);
        fireEvent.error(imgs()[0]); // 代表写真は知らせない
        expect(gone).not.toHaveBeenCalled();
        fireEvent.error(imgs()[0]);
        expect(gone).toHaveBeenCalledWith(["https://commons.wikimedia.org/wiki/File:S1.jpg"]);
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

describe("class の書き方", () => {
    it("写真の枠の class に余分な空白が無い（代表写真・作例・遅れて読む写真のどれも）", () => {
        view({ cover: COVER, samples: [sample(1), sample(2)] });
        for (const s of screen.getAllByTestId("spot-hero-slide")) {
            const c = s.getAttribute("class")!;
            expect(c, c).not.toMatch(/\s{2,}|^\s|\s$/);
        }
        const [cover, , third] = screen.getAllByTestId("spot-hero-slide");
        expect(cover.className).not.toContain("bg-bg");
        expect(third.className).toContain("[content-visibility:auto]");
    });
});
