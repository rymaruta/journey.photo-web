"use client";

// app/components/TocSpy.tsx（教科書の章と、規約・プライバシー）
//
// 目次の「いま読んでいる節」に印（`aria-current`）を付ける（2026-12-26 の板 Learn 9）。
// 目次の中身は書き出しの HTML にあり、ここは印だけ。JavaScript が無ければ印が出ないだけで、目次は使える。

import { useEffect } from "react";

export default function TocSpy({ navId, fromTop = false }: { navId: string; /** 頁の頭では、最初の節に印を付ける */ fromTop?: boolean }) {
    useEffect(() => {
        if (typeof IntersectionObserver === "undefined") return;
        const links = [...document.querySelectorAll<HTMLAnchorElement>(`#${navId} a[href^="#"]`)];
        const targets = links.map((a) => document.getElementById(a.hash.slice(1)));
        // 画面の上から 1/4 の線を越えている、いちばん後ろの節。節と節のすき間でも印は前の節に残る
        const mark = () => {
            const line = window.innerHeight / 4;
            let on = fromTop ? 0 : -1;
            targets.forEach((t, i) => { if (t && t.getBoundingClientRect().top <= line) on = i; });
            links.forEach((a, i) => (i === on ? a.setAttribute("aria-current", "location") : a.removeAttribute("aria-current")));
        };
        const io = new IntersectionObserver(mark, { rootMargin: "-25% 0px -75% 0px" });
        targets.forEach((t) => t && io.observe(t));
        return () => io.disconnect();
    }, [navId, fromTop]);
    return null;
}
