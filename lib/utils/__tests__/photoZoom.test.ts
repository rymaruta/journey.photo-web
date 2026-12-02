import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
    PHOTO_ZOOM_CLASS,
    SOURCE_ATTR,
    TARGET_ATTR,
    arriveAtPhotoPage,
    canPhotoZoom,
    holdPhotoZoomReturn,
    photoZoomName,
    rememberPressedSource,
    resetPhotoZoomState,
    returnToSource,
    runPhotoZoom,
    sourceFromEventTarget,
} from "../photoZoom";

/**
 * 写真を開く動き（2026-12-02 owner「写真を開く動きも推奨で」）。
 * 名前の付け方・動きを減らす設定・対応しないブラウザ・押した札の覚え方・3つの道を、動きで確かめる。
 */

let vtCalls: Array<{ update: () => void }> = [];

function installViewTransitions(): void {
    (document as unknown as { startViewTransition: (u: () => void) => { finished: Promise<void> } }).startViewTransition = (update) => {
        vtCalls.push({ update });
        return { finished: Promise.resolve() };
    };
}
function setReducedMotion(reduce: boolean): void {
    window.matchMedia = ((q: string) => ({
        matches: reduce && q.includes("prefers-reduced-motion: reduce"),
        media: q, addEventListener: () => {}, removeEventListener: () => {},
    })) as unknown as typeof window.matchMedia;
}
type Rect = { top: number; left: number; width: number; height: number };
/** 画面の中に箱を置く（happy-dom は配置を計算しないので、位置を決めて返す） */
function placeBox(attr: string, photoId: string, rect: Rect = { top: 100, left: 10, width: 180, height: 180 }): HTMLElement {
    const el = document.createElement("div");
    el.setAttribute(attr, photoId);
    el.getBoundingClientRect = () => ({ ...rect, right: rect.left + rect.width, bottom: rect.top + rect.height, x: rect.left, y: rect.top, toJSON: () => ({}) }) as DOMRect;
    document.body.appendChild(el);
    return el;
}
const FULL: Rect = { top: 0, left: 0, width: 390, height: 400 };
const press = (el: Element) => rememberPressedSource({ target: el } as unknown as Event);
const ghost = () => document.querySelector<HTMLElement>("[data-photo-zoom-ghost]");
const nameOf = (el: HTMLElement | null) => el?.style.getPropertyValue("view-transition-name") ?? "";

beforeEach(() => {
    vtCalls = [];
    resetPhotoZoomState();
    Object.defineProperty(window, "innerHeight", { value: 844, configurable: true });
    Object.defineProperty(window, "innerWidth", { value: 390, configurable: true });
    vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => { cb(0); return 0; });
});
afterEach(() => {
    delete (document as unknown as { startViewTransition?: unknown }).startViewTransition;
    (window as unknown as { matchMedia?: unknown }).matchMedia = undefined;
    document.body.innerHTML = "";
    vi.unstubAllGlobals();
    vi.useRealTimers();
});

describe("photoZoomName（名前の付け方）", () => {
    it("写真の id から決まり、CSS の名前に使える字だけになる", () => {
        for (const id of ["a129394d-f386-4795-9623-2d6e915d20c7", "白鳥 と/湖", "x.y#z", "123"]) {
            expect(photoZoomName(id)).toBe(photoZoomName(id));
            expect(photoZoomName(id)).toMatch(/^photo-zoom-[A-Za-z0-9_-]+$/);
        }
        expect(photoZoomName("a129394d-f386")).toBe("photo-zoom-a129394d-f386");
    });

    it("違う写真が同じ名前にならない（置き換えた字と、元から `_` を含む id がぶつからない）", () => {
        const ids = ["a/b", "a_2f_b", "a_b", "a.b", "a b", "ab"];
        expect(new Set(ids.map(photoZoomName)).size).toBe(ids.length);
    });
});

describe("動かしてよいか", () => {
    it("対応しないブラウザ（startViewTransition が無い）では動かさない", () => {
        setReducedMotion(false);
        expect(canPhotoZoom()).toBe(false);
    });
    it("動きを減らす設定では動かさない", () => {
        installViewTransitions();
        setReducedMotion(true);
        expect(canPhotoZoom()).toBe(false);
    });
    it("対応していて、動きを減らす設定でなければ動かす", () => {
        installViewTransitions();
        setReducedMotion(false);
        expect(canPhotoZoom()).toBe(true);
    });
});

describe("押した札の覚え方", () => {
    it("札の中を押しても、札を包むリンクを Enter で押しても、その札を拾う", () => {
        const link = document.createElement("a");
        const box = placeBox(SOURCE_ATTR, "p1");
        const img = document.createElement("img");
        box.appendChild(img);
        link.appendChild(box);
        document.body.appendChild(link);
        expect(sourceFromEventTarget(img)).toBe(box);
        expect(sourceFromEventTarget(link)).toBe(box);
        expect(sourceFromEventTarget(document.body)).toBeNull();
    });
});

describe("道 3: その場で開く窓（runPhotoZoom）", () => {
    it("対応しないブラウザでは、今の動き（その場ですぐ開く）", () => {
        setReducedMotion(false);
        press(placeBox(SOURCE_ATTR, "p1"));
        const update = vi.fn();
        runPhotoZoom("p1", "open", update);
        expect(update).toHaveBeenCalledTimes(1);
    });

    it("動きを減らす設定では、広げずにすぐ切り替える（startViewTransition を呼ばない）", () => {
        installViewTransitions();
        setReducedMotion(true);
        press(placeBox(SOURCE_ATTR, "p1"));
        const update = vi.fn();
        runPhotoZoom("p1", "open", update);
        expect(update).toHaveBeenCalledTimes(1);
        expect(vtCalls).toHaveLength(0);
    });

    it("押した札から窓の写真へ広げる: 札に名前を付けて始め、更新のあとは窓の写真が同じ名前を持つ", () => {
        installViewTransitions();
        setReducedMotion(false);
        placeBox(SOURCE_ATTR, "p1");
        const source = placeBox(SOURCE_ATTR, "p1", { top: 400, left: 200, width: 180, height: 180 });
        press(source);
        let target: HTMLElement | null = null;
        const update = vi.fn(() => { target = placeBox(TARGET_ATTR, "p1", FULL); });
        runPhotoZoom("p1", "open", update);
        // まだ開かない（ブラウザが今の画面を写したあとに開く）
        expect(update).not.toHaveBeenCalled();
        expect(vtCalls).toHaveLength(1);
        // 名前は押した札だけ（同じ写真の別の札は持たない）
        expect(nameOf(source)).toBe(photoZoomName("p1"));
        expect(source.style.getPropertyValue("view-transition-class")).toBe(PHOTO_ZOOM_CLASS);
        expect(document.querySelectorAll(`[style*="view-transition-name"]`)).toHaveLength(1);
        vtCalls[0].update();
        expect(update).toHaveBeenCalledTimes(1);
        expect(nameOf(source)).toBe("");
        expect(nameOf(target)).toBe(photoZoomName("p1"));
    });

    it("押してから時間のたった覚え（通知・共有リンクで開いた）では動かさない", () => {
        installViewTransitions();
        setReducedMotion(false);
        vi.useFakeTimers();
        press(placeBox(SOURCE_ATTR, "p1"));
        vi.advanceTimersByTime(10_000);
        const update = vi.fn();
        runPhotoZoom("p1", "open", update);
        expect(update).toHaveBeenCalledTimes(1);
        expect(vtCalls).toHaveLength(0);
    });

    it("閉じると、窓の写真から画面に見えている札へ縮む", () => {
        installViewTransitions();
        setReducedMotion(false);
        const target = placeBox(TARGET_ATTR, "p1", FULL);
        const source = placeBox(SOURCE_ATTR, "p1");
        runPhotoZoom("p1", "close", () => target.remove());
        expect(nameOf(target)).toBe(photoZoomName("p1"));
        vtCalls[0].update();
        expect(nameOf(source)).toBe(photoZoomName("p1"));
    });

    it("戻る先の札が画面に見えていなければ、縮めずに閉じる（画面の外へ飛ぶ動きを作らない）", () => {
        installViewTransitions();
        setReducedMotion(false);
        placeBox(TARGET_ATTR, "p1", FULL);
        placeBox(SOURCE_ATTR, "p1", { top: 2000, left: 10, width: 180, height: 180 });
        const update = vi.fn();
        runPhotoZoom("p1", "close", update);
        expect(update).toHaveBeenCalledTimes(1);
        expect(vtCalls).toHaveLength(0);
    });
});

describe("道 1: 格子から写真の頁へ", () => {
    it("押した札の写しを元の位置に置き、写真の頁の写真へ広げる。動き始めまで頁の写真は隠す", () => {
        installViewTransitions();
        setReducedMotion(false);
        const source = placeBox(SOURCE_ATTR, "p1", { top: 300, left: 10, width: 180, height: 180 });
        press(source);
        source.remove();   // 頁が移って格子が消えた
        const target = placeBox(TARGET_ATTR, "p1", FULL);
        // rAF を止めて、動き始める前の形を見る
        let frame: FrameRequestCallback | null = null;
        vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => { frame = cb; return 0; });
        arriveAtPhotoPage("p1", target);
        expect(ghost()?.style.top).toBe("300px");
        expect(ghost()?.style.position).toBe("fixed");
        expect(ghost()?.getAttribute("aria-hidden")).toBe("true");
        expect(target.style.visibility).toBe("hidden");
        frame!(0);
        expect(nameOf(ghost())).toBe(photoZoomName("p1"));
        vtCalls[0].update();
        expect(ghost()).toBeNull();
        expect(target.style.visibility).toBe("");
        expect(nameOf(target)).toBe(photoZoomName("p1"));
    });

    it("押していない（検索・共有リンクで直に開いた）写真の頁では何もしない", () => {
        installViewTransitions();
        setReducedMotion(false);
        arriveAtPhotoPage("p1", placeBox(TARGET_ATTR, "p1", FULL));
        expect(vtCalls).toHaveLength(0);
        expect(ghost()).toBeNull();
    });

    it("動きを減らす設定では、押していても何もしない", () => {
        installViewTransitions();
        setReducedMotion(true);
        const source = placeBox(SOURCE_ATTR, "p1");
        press(source);
        source.remove();
        arriveAtPhotoPage("p1", placeBox(TARGET_ATTR, "p1", FULL));
        expect(vtCalls).toHaveLength(0);
        expect(ghost()).toBeNull();
    });
});

describe("道 2: 写真の頁から戻るで格子へ", () => {
    it("同じ描画で押した番目の札が描けたら、頁の写真の写しからその札へ縮める", () => {
        installViewTransitions();
        setReducedMotion(false);
        placeBox(SOURCE_ATTR, "p1");
        const second = placeBox(SOURCE_ATTR, "p1", { top: 400, left: 10, width: 180, height: 180 });
        press(second);
        document.body.innerHTML = "";
        const target = placeBox(TARGET_ATTR, "p1", FULL);
        holdPhotoZoomReturn("p1", target);
        target.remove();
        // 戻って格子が描き直された（別の要素）。上から2番目（押した札）だけが受け取る
        const a = placeBox(SOURCE_ATTR, "p1");
        const b = placeBox(SOURCE_ATTR, "p1", { top: 400, left: 10, width: 180, height: 180 });
        returnToSource("p1", a);
        expect(vtCalls).toHaveLength(0);
        returnToSource("p1", b);
        expect(vtCalls).toHaveLength(1);
        expect(nameOf(ghost())).toBe(photoZoomName("p1"));
        vtCalls[0].update();
        expect(ghost()).toBeNull();
        expect(nameOf(b)).toBe(photoZoomName("p1"));
        expect(nameOf(a)).toBe("");
    });

    it("同じ描画で札が描けなければ（札の無い頁へ戻った）、何もしない", async () => {
        installViewTransitions();
        setReducedMotion(false);
        holdPhotoZoomReturn("p1", placeBox(TARGET_ATTR, "p1", FULL));
        await Promise.resolve();
        returnToSource("p1", placeBox(SOURCE_ATTR, "p1"));
        expect(vtCalls).toHaveLength(0);
        expect(ghost()).toBeNull();
    });

    it("動きを減らす設定では、写しを預けない", () => {
        installViewTransitions();
        setReducedMotion(true);
        holdPhotoZoomReturn("p1", placeBox(TARGET_ATTR, "p1", FULL));
        returnToSource("p1", placeBox(SOURCE_ATTR, "p1"));
        expect(vtCalls).toHaveLength(0);
        expect(ghost()).toBeNull();
    });
});

describe("戻るを続けて押したとき・始められなかったとき", () => {
    it("1秒以内に2回戻っても（500ms あけて）、なめらかなスクロールと錨は元の書き方に戻る", () => {
        installViewTransitions();
        setReducedMotion(false);
        vi.useFakeTimers();
        const html = document.documentElement;
        html.style.scrollBehavior = "smooth";
        html.style.overflowAnchor = "";
        holdPhotoZoomReturn("p1", placeBox(TARGET_ATTR, "p1", FULL));
        expect(html.style.scrollBehavior).toBe("auto");
        expect(html.style.overflowAnchor).toBe("none");
        vi.advanceTimersByTime(500);
        holdPhotoZoomReturn("p2", placeBox(TARGET_ATTR, "p2", FULL));
        // 1回目の 1秒では戻さない（2回目から 1秒延ばす）
        vi.advanceTimersByTime(600);
        expect(html.style.scrollBehavior).toBe("auto");
        vi.advanceTimersByTime(500);
        expect(html.style.scrollBehavior).toBe("smooth");
        expect(html.style.overflowAnchor).toBe("");
        html.style.scrollBehavior = "";
    });

    it("startViewTransition が投げたら、窓はそのまま開き、名前は残らない", () => {
        setReducedMotion(false);
        (document as unknown as { startViewTransition: () => never }).startViewTransition = () => { throw new Error("InvalidStateError"); };
        const source = placeBox(SOURCE_ATTR, "p1");
        press(source);
        const update = vi.fn();
        expect(() => runPhotoZoom("p1", "open", update)).not.toThrow();
        expect(update).toHaveBeenCalledTimes(1);
        expect(nameOf(source)).toBe("");
    });

    it("写しから広げるときに投げたら、写しを消し、頁の写真を見せ、名前を外す", () => {
        setReducedMotion(false);
        (document as unknown as { startViewTransition: () => never }).startViewTransition = () => { throw new Error("InvalidStateError"); };
        const source = placeBox(SOURCE_ATTR, "p1");
        press(source);
        source.remove();
        const target = placeBox(TARGET_ATTR, "p1", FULL);
        expect(() => arriveAtPhotoPage("p1", target)).not.toThrow();
        expect(ghost()).toBeNull();
        expect(target.style.visibility).toBe("");
        expect(nameOf(target)).toBe("");
    });
});

describe("窓の写真を待つ間", () => {
    it("窓の写真が出なければ、待つのは決まった間だけで終わる（試験や頁のあとに続きを残さない）", async () => {
        installViewTransitions();
        setReducedMotion(false);
        vi.useFakeTimers();
        const source = placeBox(SOURCE_ATTR, "p1");
        press(source);
        const update = vi.fn();
        runPhotoZoom("p1", "open", update);
        const done = (vtCalls[0].update as unknown as () => Promise<void>)();
        expect(update).toHaveBeenCalledTimes(1);
        await vi.advanceTimersByTimeAsync(1000);
        await expect(done).resolves.toBeUndefined();
        expect(vi.getTimerCount()).toBe(0);
        expect(nameOf(source)).toBe("");
    });
});
