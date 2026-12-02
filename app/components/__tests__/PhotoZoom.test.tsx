import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render } from "@testing-library/react";
import { PhotoZoomSource, PhotoZoomTarget } from "../PhotoZoom";
import { photoZoomName, resetPhotoZoomState, runPhotoZoom } from "@/lib/utils/photoZoom";

/**
 * 写真を開く動きの部品（`PhotoZoomSource`・`PhotoZoomTarget`）。押した札を覚え、頁を移る描画の中で動きを始めること。
 */
let vtCalls: Array<() => void> = [];
function setEnv({ vt, reduce }: { vt: boolean; reduce: boolean }): void {
    if (vt) {
        (document as unknown as { startViewTransition: (u: () => void) => unknown }).startViewTransition = (u) => {
            vtCalls.push(u);
            return { finished: Promise.resolve() };
        };
    } else delete (document as unknown as { startViewTransition?: unknown }).startViewTransition;
    window.matchMedia = ((q: string) => ({
        matches: reduce && q.includes("reduce"), media: q, addEventListener: () => {}, removeEventListener: () => {},
    })) as unknown as typeof window.matchMedia;
}
// happy-dom は配置を計算しないので、札にも頁の写真にも画面の中の位置を持たせる
const rect = { top: 100, left: 10, width: 180, height: 180, right: 190, bottom: 280, x: 10, y: 100, toJSON: () => ({}) } as DOMRect;

function Grid() {
    return (
        <div>
            {["p1", "p2", "p1"].map((id, i) => (
                <a key={i} href={`/photo/${id}`} data-testid={`tile-${i}`} onClick={(e) => e.preventDefault()}>
                    <PhotoZoomSource photoId={id}><span /></PhotoZoomSource>
                </a>
            ))}
        </div>
    );
}

beforeEach(() => {
    vtCalls = [];
    resetPhotoZoomState();
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue(rect);
    vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => { cb(0); return 0; });
    Object.defineProperty(window, "innerHeight", { value: 844, configurable: true });
    Object.defineProperty(window, "innerWidth", { value: 390, configurable: true });
});
afterEach(() => {
    delete (document as unknown as { startViewTransition?: unknown }).startViewTransition;
    (window as unknown as { matchMedia?: unknown }).matchMedia = undefined;
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    document.body.innerHTML = "";
});

describe("PhotoZoomSource（格子の札）", () => {
    it("写真の箱は親いっぱいの1枚で、写真の id の印を持つ。名前は動く前は持たない", () => {
        setEnv({ vt: true, reduce: false });
        const { getByTestId } = render(<Grid />);
        const box = getByTestId("tile-1").querySelector<HTMLElement>("[data-photo-zoom-source]")!;
        expect(box.getAttribute("data-photo-zoom-source")).toBe("p2");
        expect(box.className).toContain("absolute inset-0");
        expect(box.style.getPropertyValue("view-transition-name")).toBe("");
    });

    it("リンクを押すと押した札を覚え、窓はその札から広がる（同じ写真の別の札ではない）", () => {
        setEnv({ vt: true, reduce: false });
        const { getByTestId } = render(<Grid />);
        act(() => { fireEvent.click(getByTestId("tile-2")); });
        runPhotoZoom("p1", "open", () => {});
        expect(vtCalls).toHaveLength(1);
        const named = (i: number) => getByTestId(`tile-${i}`).querySelector<HTMLElement>("[data-photo-zoom-source]")!.style.getPropertyValue("view-transition-name");
        expect(named(2)).toBe(photoZoomName("p1"));
        expect(named(0)).toBe("");
    });

    it("動きを減らす設定・対応しないブラウザでは、押しても動かさない", () => {
        for (const env of [{ vt: true, reduce: true }, { vt: false, reduce: false }]) {
            setEnv(env);
            vtCalls = [];
            const { getByTestId, unmount } = render(<Grid />);
            act(() => { fireEvent.click(getByTestId("tile-0")); });
            const update = vi.fn();
            runPhotoZoom("p1", "open", update);
            expect(update).toHaveBeenCalledTimes(1);
            expect(vtCalls).toHaveLength(0);
            unmount();
        }
    });
});

describe("PhotoZoomTarget（写真の頁の写真）", () => {
    it("格子で押してから写真の頁へ移ると、描けた瞬間に札の写しから広げる", () => {
        setEnv({ vt: true, reduce: false });
        const grid = render(<Grid />);
        act(() => { fireEvent.click(grid.getByTestId("tile-0")); });
        grid.unmount();
        const page = render(<PhotoZoomTarget photoId="p1"><span /></PhotoZoomTarget>);
        expect(vtCalls).toHaveLength(1);
        vtCalls[0]();
        const target = page.container.querySelector<HTMLElement>("[data-photo-zoom-target='p1']")!;
        expect(target.style.getPropertyValue("view-transition-name")).toBe(photoZoomName("p1"));
        expect(document.querySelector("[data-photo-zoom-ghost]")).toBeNull();
    });

    it("直に開いた写真の頁（押していない）では何もしない", () => {
        setEnv({ vt: true, reduce: false });
        render(<PhotoZoomTarget photoId="p1"><span /></PhotoZoomTarget>);
        expect(vtCalls).toHaveLength(0);
    });
});
