import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { renderHook, act } from "@testing-library/react";
import { preloadImage, useImagePreloader } from "../useImagePreloader";

type MockImg = {
    src: string;
    onload: (() => void) | null;
    onerror: (() => void) | null;
};

let lastImg: MockImg;

beforeEach(() => {
    lastImg = { src: "", onload: null, onerror: null };
    vi.stubGlobal("Image", function () {
        lastImg = { src: "", onload: null, onerror: null };
        return new Proxy(lastImg, {
            set(target, prop, value) {
                (target as Record<string, unknown>)[prop as string] = value;
                // src が設定されたら何もしない（onload/onerror はテストで手動発火）
                return true;
            },
        });
    });
});

afterEach(() => {
    vi.unstubAllGlobals();
});

describe("preloadImage", () => {
    it("onload が発火すると Promise が resolve する", async () => {
        const p = preloadImage("https://example.com/img.jpg");
        lastImg.onload?.();
        await expect(p).resolves.toBeUndefined();
    });

    it("onerror が発火すると Promise が reject する", async () => {
        const p = preloadImage("https://example.com/bad.jpg");
        lastImg.onerror?.();
        await expect(p).rejects.toThrow("Failed to load image");
    });

    it("src が img.src にセットされる", () => {
        preloadImage("https://example.com/x.jpg");
        expect(lastImg.src).toBe("https://example.com/x.jpg");
    });
});

describe("useImagePreloader", () => {
    it("同じ URL を 2 回 preload しても Image は 1 回しか作られない", () => {
        let count = 0;
        vi.stubGlobal("Image", function () {
            count++;
            return { src: "", onload: null, onerror: null };
        });

        const { result } = renderHook(() => useImagePreloader());
        act(() => {
            result.current.preload("https://example.com/dup.jpg");
            result.current.preload("https://example.com/dup.jpg");
        });
        expect(count).toBe(1);
    });

    it("異なる URL はそれぞれプリロードされる", () => {
        let count = 0;
        vi.stubGlobal("Image", function () {
            count++;
            return { src: "", onload: null, onerror: null };
        });

        const { result } = renderHook(() => useImagePreloader());
        act(() => {
            result.current.preloadMultiple(["a.jpg", "b.jpg", "c.jpg"]);
        });
        expect(count).toBe(3);
    });
});
