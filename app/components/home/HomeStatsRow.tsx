"use client";

import React from "react";
import type { HomeStats } from "@/lib/data/homeHero";

/**
 * **ホームの最初の画面の数**（観光スポット、国と地域、都道府県）。2026-12-16 ひゃんさん「おすすめで」で、数え上がる動きを入れた。
 *
 * - HTML には**本当の数（ビルドで台帳から数えた最終の値）**をそのまま入れる。検索エンジンと JS が無い人はその数を読む
 * - 動くのは**画面に入ったときに1回だけ**、約1秒で止まる。同じタブで戻ったり開き直したりしても繰り返さない（`sessionStorage`）
 * - **動きを減らす設定の人には動かさない**（最初から最終の数）
 * - ちらつかせないため、描く前に走る小さな台本（`COUNT_UP_SCRIPT`）が、動かす人の数だけ先に 0 にしておく。
 *   JS の本体が来なかったときは、台本が4秒後に本当の数へ戻す（0 のまま残さない）
 */
export const COUNT_UP_KEY = "jp-home-countup";
export const COUNT_UP_MS = 1000;

/** 数の行の直後に置く。動かすと決めたら数を 0 にして印（`data-counting`）を付ける */
export const COUNT_UP_SCRIPT = [
    "(function(d){",
    "try{if(!d||matchMedia('(prefers-reduced-motion: reduce)').matches||sessionStorage.getItem('" + COUNT_UP_KEY + "'))return}catch(e){return}",
    "var s=d.querySelectorAll('[data-count-to]'),i;",
    "d.setAttribute('data-counting','');for(i=0;i<s.length;i++)s[i].textContent='0';",
    "d.__jpCountTimer=setTimeout(function(){d.removeAttribute('data-counting');",
    "for(i=0;i<s.length;i++)s[i].textContent=Number(s[i].getAttribute('data-count-to')).toLocaleString('en-US')},4000)",
    "})(document.currentScript&&document.currentScript.previousElementSibling)",
].join("");

/** 0 から n まで。始めは速く、終わりはゆっくり止まる */
export function countAt(n: number, t: number): number {
    if (t >= 1) return n;
    if (t <= 0) return 0;
    const eased = 1 - Math.pow(1 - t, 3);
    return Math.round(n * eased);
}

type CountingDl = HTMLDListElement & { __jpCountTimer?: ReturnType<typeof setTimeout> };

export default function HomeStatsRow({ stats, locale }: { stats: HomeStats; locale: "ja" | "en" }) {
    const en = locale === "en";
    const ref = React.useRef<CountingDl>(null);

    React.useEffect(() => {
        const dl = ref.current;
        if (!dl || !dl.hasAttribute("data-counting")) return;
        // 本体が来たので、台本の「4秒後に戻す」は要らない
        if (dl.__jpCountTimer) clearTimeout(dl.__jpCountTimer);
        const spans = Array.from(dl.querySelectorAll<HTMLElement>("[data-count-to]"));
        const finish = () => {
            dl.removeAttribute("data-counting");
            for (const s of spans) s.textContent = Number(s.dataset.countTo).toLocaleString("en-US");
        };
        if (typeof IntersectionObserver !== "function" || typeof requestAnimationFrame !== "function") { finish(); return; }
        let frame = 0;
        const io = new IntersectionObserver((entries) => {
            if (!entries.some((e) => e.isIntersecting)) return;
            io.disconnect();
            try { sessionStorage.setItem(COUNT_UP_KEY, "1"); } catch { /* 数えた印を残せなくても動きは出す */ }
            const start = performance.now();
            const step = (now: number) => {
                const t = (now - start) / COUNT_UP_MS;
                for (const s of spans) s.textContent = countAt(Number(s.dataset.countTo), t).toLocaleString("en-US");
                if (t < 1) frame = requestAnimationFrame(step);
                else finish();
            };
            frame = requestAnimationFrame(step);
        }, { threshold: 0.6 });
        io.observe(dl);
        return () => {
            io.disconnect();
            cancelAnimationFrame(frame);
            // 途中で離れたら本当の数にしておく（0 や途中の数を残さない）
            finish();
        };
    }, []);

    return (
        <>
            <dl ref={ref} className="m-0 mt-4 pt-3 lg:mt-8 lg:pt-5 flex items-stretch border-t border-line" data-testid="home-stats" suppressHydrationWarning>
                {([
                    [stats.spots, en ? "Tourist spots" : "観光スポット"],
                    [stats.countries, en ? "Countries and regions" : "国と地域"],
                    [stats.prefectures, en ? "Prefectures" : "都道府県"],
                ] as const).map(([n, label], i) => (
                    <div key={label} className={`flex-1 min-w-0 flex flex-col-reverse justify-end gap-0.5 ${i > 0 ? "border-l border-line pl-4 lg:pl-6" : ""}`}>
                        <dt className="text-text-3" style={{ fontSize: "12px", lineHeight: "16px" }}>{label}</dt>
                        <dd className="m-0 font-semibold text-white tabular-nums" style={{ fontSize: "22px", lineHeight: "28px", letterSpacing: "-0.01em" }}>
                            {/* 台本が先に 0 にするので、水和の食い違いはこの文字だけ許す */}
                            <span data-count-to={n} suppressHydrationWarning>{n.toLocaleString("en-US")}</span>
                        </dd>
                    </div>
                ))}
            </dl>
            <script dangerouslySetInnerHTML={{ __html: COUNT_UP_SCRIPT }} />
        </>
    );
}
