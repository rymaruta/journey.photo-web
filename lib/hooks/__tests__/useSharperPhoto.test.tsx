import React from "react";
import { act, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useSharperPhoto } from "../useSharperPhoto";

/** 読みに行った大きい版。`ok` で読めるかを決める */
const probes: string[] = [];
let ok = true;
let arrived = true;
const back = { revert: (): boolean => false };

function Photo({ width, large }: { width: number; large?: string }) {
    const ref = React.useRef<HTMLImageElement | null>(null);
    const [src, revert] = useSharperPhoto(() => ref.current, "/small.jpg", large);
    React.useEffect(() => { back.revert = revert; }, [revert]);
    return <img alt="" src={src} ref={(el) => {
        ref.current = el;
        if (!el) return;
        Object.defineProperties(el, { complete: { get: () => arrived, configurable: true }, naturalWidth: { value: 960, configurable: true }, naturalHeight: { value: 640, configurable: true } });
        el.getBoundingClientRect = () => ({ width, height: width / 1.5 }) as DOMRect;
    }} />;
}
const settle = () => act(async () => { await vi.advanceTimersByTimeAsync(400); });

beforeEach(() => {
    vi.useFakeTimers();
    probes.length = 0;
    ok = true;
    arrived = true;
    vi.stubGlobal("Image", class { fetchPriority = ""; set src(v: string) { probes.push(v); } decode() { return ok ? Promise.resolve() : Promise.reject(new Error("x")); } });
    vi.stubGlobal("devicePixelRatio", 2);
    vi.spyOn(document, "readyState", "get").mockReturnValue("complete");
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe("useSharperPhoto", () => {
    it("足りない画面では、先に今の版を出し、あとから大きい版に替える", async () => {
        const { container } = render(<Photo width={680} large="/large.jpg" />);
        const img = container.querySelector("img")!;
        expect(img.getAttribute("src")).toBe("/small.jpg");
        await settle();
        expect(img.getAttribute("src")).toBe("/large.jpg");
        // 替えた版が読めなかったら、元へ戻せる（写真ごと消さない）
        act(() => { expect(back.revert()).toBe(true); });
        expect(img.getAttribute("src")).toBe("/small.jpg");
        expect(back.revert()).toBe(false);
    });

    it("今の版がまだ届いていなければ、届くのを待ってから替える（頁の中の移動）", async () => {
        arrived = false;
        const { container } = render(<Photo width={680} large="/large.jpg" />);
        const img = container.querySelector("img")!;
        await settle();
        expect(probes).toEqual([]);
        arrived = true;
        act(() => { img.dispatchEvent(new Event("load")); });
        await settle();
        expect(img.getAttribute("src")).toBe("/large.jpg");
    });

    it("スマホ（350 の幅を 3 倍で描く＝9% 足りない）でも替える", async () => {
        vi.stubGlobal("devicePixelRatio", 3);
        const { container } = render(<Photo width={350} large="/large.jpg" />);
        await settle();
        expect(container.querySelector("img")!.getAttribute("src")).toBe("/large.jpg");
    });

    it("今の版で足りる画面では、大きい版を取りに行かない", async () => {
        render(<Photo width={480} large="/large.jpg" />);
        await settle();
        expect(probes).toEqual([]);
    });

    it("大きい版が読めなければ、今の版のまま", async () => {
        ok = false;
        const { container } = render(<Photo width={680} large="/large.jpg" />);
        await settle();
        expect(probes).toEqual(["/large.jpg"]);
        expect(container.querySelector("img")!.getAttribute("src")).toBe("/small.jpg");
    });
});
