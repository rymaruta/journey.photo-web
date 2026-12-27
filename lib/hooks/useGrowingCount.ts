"use client";

import { useEffect, useRef, useState } from "react";

/**
 * **長い写真の並びを、下端に近づくたびに足す**（`GalleryGrid` と `PhotoColumns` で共通）。
 * 返す `sentinelRef` を並びのすぐ下の空の箱に付ける。`resetKey`（並びの配列）が変わったら最初の数に戻す
 */
export function useGrowingCount(total: number, initial: number, step: number, resetKey: unknown) {
    const [visible, setVisible] = useState(initial);
    const sentinelRef = useRef<HTMLDivElement>(null);

    // **絞り込みが変わったら最初から。** 深くスクロールしてから絞り込むと、
    // 数件しかないのに何百枚ぶんの枠が残る
    useEffect(() => { setVisible(initial); }, [resetKey, initial]);

    useEffect(() => {
        if (visible >= total) return;
        // 監視できない環境（古いブラウザ・jsdom）では全部出す。
        // **出さない方に倒すと、その環境では写真が60枚で打ち切られる**
        if (typeof IntersectionObserver === "undefined") { setVisible(total); return; }
        const el = sentinelRef.current;
        if (!el) return;
        // 下端に着く前に足す（800px ＝ スマホで約1画面ぶん手前）
        const io = new IntersectionObserver((entries) => {
            if (entries.some((e) => e.isIntersecting)) setVisible((v) => Math.min(v + step, total));
        }, { rootMargin: "800px 0px" });
        io.observe(el);
        // **`visible` を依存に入れて作り直す。** 足したあとも番兵が画面に
        // 入ったままだと、交差の状態が変わらないので二度と呼ばれない（＝止まる）
        return () => io.disconnect();
    }, [visible, total, step]);

    return { visible, sentinelRef };
}
