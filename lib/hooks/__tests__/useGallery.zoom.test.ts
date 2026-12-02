import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { act, renderHook } from "@testing-library/react";
import useGallery from "../useGallery";
import type { Photo } from "../../data/photos";
import { SOURCE_ATTR, TARGET_ATTR, rememberPressedSource, resetPhotoZoomState } from "../../utils/photoZoom";

/**
 * ホームの窓（`GalleryModal`）を開く・閉じるが、写真を開く動き（`runPhotoZoom`）を通ること。
 * 動かせないときは今までどおりその場で開く（既存の `useGallery.test.ts` がそちらを広く見ている）。
 */
const photos: Photo[] = [
    { id: "p1", src: "a.jpg", title: { ja: "一", en: "One" }, date: "2024-01-01" },
    { id: "p2", src: "b.jpg", title: { ja: "二", en: "Two" }, date: "2024-01-02" },
] as Photo[];

let pending: Array<() => void> = [];
const press = (el: Element) => rememberPressedSource({ target: el } as unknown as Event);
function box(attr: string, id: string): HTMLElement {
    const el = document.createElement("div");
    el.setAttribute(attr, id);
    el.getBoundingClientRect = () => ({ top: 100, left: 10, width: 180, height: 180, right: 190, bottom: 280, x: 10, y: 100, toJSON: () => ({}) }) as DOMRect;
    document.body.appendChild(el);
    return el;
}

beforeEach(() => {
    window.history.replaceState({}, "", "/");
    pending = [];
    resetPhotoZoomState();
    Object.defineProperty(window, "innerHeight", { value: 844, configurable: true });
    Object.defineProperty(window, "innerWidth", { value: 390, configurable: true });
    (document as unknown as { startViewTransition: (u: () => void) => unknown }).startViewTransition = (u) => {
        pending.push(u);
        return { finished: Promise.resolve() };
    };
    window.matchMedia = ((q: string) => ({ matches: false, media: q, addEventListener: () => {}, removeEventListener: () => {} })) as unknown as typeof window.matchMedia;
});
afterEach(() => {
    delete (document as unknown as { startViewTransition?: unknown }).startViewTransition;
    (window as unknown as { matchMedia?: unknown }).matchMedia = undefined;
    document.body.innerHTML = "";
});

describe("useGallery と写真を開く動き", () => {
    it("格子で押した写真は、動きの中で開く（ブラウザが今の画面を写してから開く）", () => {
        const { result } = renderHook(() => useGallery(photos));
        press(box(SOURCE_ATTR, "p2"));
        let opened = false;
        act(() => { opened = result.current.openById("p2"); });
        // 遷移を止めるかの答えは、開く前にすぐ返す
        expect(opened).toBe(true);
        expect(pending).toHaveLength(1);
        expect(result.current.openPhotoId).toBeUndefined();
        act(() => { pending[0](); });
        expect(result.current.openPhotoId).toBe("p2");
    });

    it("閉じると、窓の写真から札へ縮む動きの中で閉じる", () => {
        const { result } = renderHook(() => useGallery(photos));
        act(() => { result.current.openById("p1"); });   // 押していない（共有リンク）＝その場で開く
        expect(result.current.openPhotoId).toBe("p1");
        expect(pending).toHaveLength(0);
        box(TARGET_ATTR, "p1");
        box(SOURCE_ATTR, "p1");
        act(() => { result.current.close(); });
        expect(pending).toHaveLength(1);
        expect(result.current.openPhotoId).toBe("p1");
        act(() => { pending[0](); });
        expect(result.current.openPhotoId).toBeUndefined();
    });

    it("動きを減らす設定では、すぐ開いてすぐ閉じる", () => {
        window.matchMedia = ((q: string) => ({ matches: q.includes("reduce"), media: q, addEventListener: () => {}, removeEventListener: () => {} })) as unknown as typeof window.matchMedia;
        const { result } = renderHook(() => useGallery(photos));
        press(box(SOURCE_ATTR, "p2"));
        box(TARGET_ATTR, "p2");
        act(() => { result.current.openById("p2"); });
        expect(result.current.openPhotoId).toBe("p2");
        act(() => { result.current.close(); });
        expect(result.current.openPhotoId).toBeUndefined();
        expect(pending).toHaveLength(0);
    });
});
