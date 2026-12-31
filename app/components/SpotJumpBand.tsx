"use client";

import React from "react";
import Link from "next/link";
import { CHIP_OFF, CHIP_SIZE, CHIP_HIT } from "./chipStyles";
import { BLEED } from "./SpotList";
import { focusTarget } from "./focusTarget";

/** スマホで、流しても見出しの下に残る帯（地は黒、下に線）。帯か、帯を包む箱に付ける（箱は節の並びと同じ親に置く） */
export const JUMP_STICKY = "max-lg:sticky max-lg:top-[var(--header-h)] max-lg:z-20 max-lg:-mx-4 max-lg:px-4 max-lg:sm:-mx-6 max-lg:sm:px-6 max-lg:border-b max-lg:border-line max-lg:bg-bg max-lg:py-1";

/**
 * **頁の中の節へ飛ぶチップの帯**（`/spots` の地方と、海外の頁の大陸。iOS の地方のチップ）。
 * 電話は横1行（端で切れていて、続きがあると分かる）、PC は折り返す。今いる節のチップに印（字の下の真鍮の線と
 * `aria-current`）を付け、見える所まで横に送る。今の節は水和のあとに画面の位置から決める
 */
export default function SpotJumpBand({ items, label, testId, className = "" }: {
    items: ReadonlyArray<{ id: string; label: string }>; label: string; testId?: string; className?: string;
}) {
    const row = React.useRef<HTMLUListElement>(null);
    const [here, setHere] = React.useState<string | null>(null);
    const ids = items.map((j) => j.id).join(" ");
    React.useEffect(() => {
        if (typeof IntersectionObserver === "undefined") return;
        const targets = ids.split(" ").flatMap((id) => {
            const el = document.getElementById(id);
            return el ? [{ id, el: el.closest("section, details") ?? el }] : [];
        });
        const seen = new Set<Element>();
        // 上は見出しと帯の下から、下は画面の半分まで。そこに掛かる節のうち、いちばん上が「今」
        const io = new IntersectionObserver((list) => {
            for (const e of list) { if (e.isIntersecting) seen.add(e.target); else seen.delete(e.target); }
            setHere(targets.find((t) => seen.has(t.el))?.id ?? null);
        }, { rootMargin: "-140px 0px -50% 0px" });
        for (const t of targets) io.observe(t.el);
        return () => io.disconnect();
    }, [ids]);
    React.useEffect(() => {
        const ul = row.current;
        const chip = ul?.querySelector<HTMLElement>("[aria-current]");
        if (!ul || !chip || ul.scrollWidth <= ul.clientWidth) return;
        const box = ul.getBoundingClientRect(), at = chip.getBoundingClientRect();
        ul.scrollLeft += at.left + at.width / 2 - (box.left + box.width / 2);
    }, [here]);
    return (
        <nav aria-label={label} data-testid={testId} className={className}>
            <ul ref={row} className={`flex gap-x-3 overflow-x-auto no-scrollbar m-0 py-1 lg:-my-1 ${BLEED} lg:flex-wrap lg:gap-x-1.5 lg:gap-y-2.5`} style={{ listStyle: "none" }}>
                {items.map((j) => (
                    <li key={j.id} className="shrink-0">
                        <Link href={`#${j.id}`} prefetch={false} onClick={focusTarget} aria-current={here === j.id ? "location" : undefined}
                              className={`${CHIP_HIT} inline-flex items-center rounded-full whitespace-nowrap ${CHIP_OFF} transition-colors ${here === j.id ? "underline decoration-accent decoration-2 underline-offset-[5px]" : ""}`}
                              style={CHIP_SIZE}>
                            {j.label}
                        </Link>
                    </li>
                ))}
            </ul>
        </nav>
    );
}
