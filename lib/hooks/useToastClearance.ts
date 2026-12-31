import { useCallback, useEffect, useState } from "react";

/**
 * 画面の下に貼り付く帯の高さを `--post-bar-h` に出す。読み手は `Toast`（知らせを帯の上へ逃がす）。
 * 帯は再生バーの上に載るので、そのぶんも足す。背の低い画面で貼り付けない帯（`static`）は数えない。
 * 返す関数を帯の `ref` に付ける。帯が消えたら変数ごと消す
 */
export function useToastClearance(): (el: HTMLElement | null) => void {
    const [el, setEl] = useState<HTMLElement | null>(null);
    useEffect(() => {
        if (!el) return;
        const root = document.documentElement;
        const publish = () => {
            if (getComputedStyle(el).position === "static") root.style.removeProperty("--post-bar-h");
            else root.style.setProperty("--post-bar-h", `calc(${el.offsetHeight}px + var(--mini-player-h, 0px))`);
        };
        publish();
        const observer = typeof ResizeObserver !== "undefined" ? new ResizeObserver(publish) : null;
        observer?.observe(el);
        window.addEventListener("resize", publish);
        return () => {
            observer?.disconnect();
            window.removeEventListener("resize", publish);
            root.style.removeProperty("--post-bar-h");
        };
    }, [el]);
    return useCallback((node: HTMLElement | null) => setEl(node), []);
}
