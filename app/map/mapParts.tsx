"use client";

import React, { useLayoutEffect, useRef } from "react";
import { TAB_BASE, TAB_OFF, TAB_ON, TAB_ROW } from "../components/tabStyles";

// 地図の頁（/map と、行きたい場所の地図）で同じ形にする部品

/**
 * 地図の高さ。スマホは地図の上端（`--map-top`）から画面のいちばん下まで（下のタブの後ろまで敷く。Apple のロゴと「リーガル」は
 * `PhotoMap` の `bleed` がタブの上へ上げる）。下限は 280px と「見えている高さ（画面 − ヘッダー − タブ − 24）」の小さい方
 * ——横向きの iPhone で、地図の下へ抜けにくくしない（`iosSafeArea.test.ts` が値で確かめる）。
 * PC は見出しの下から、断り文を残して画面の下まで
 */
export const MAP_HEIGHT = "h-[max(min(280px,calc(100dvh_-_var(--header-h)_-_var(--bottom-bar-h,calc(max(22px,env(safe-area-inset-bottom,0px))_+_62px))_-_24px)),calc(100dvh_-_var(--map-top,320px)))] lg:h-[calc(100vh_-_var(--header-h)_-_72px)] lg:min-h-[480px]";

/** 一覧の行の骨組み（出来上がりと同じ高さ） */
export function MapRowBones({ n, round = false }: { n: number; /** 観光スポットの行（丸 40） */ round?: boolean }) {
    return (
        <div aria-hidden="true">
            {Array.from({ length: n }, (_, i) => (
                <div key={i} className="flex items-center gap-3 min-h-[72px] py-2 border-b border-line">
                    <span className={`flex-none bg-surface-4 ${round ? "w-[40px] h-[40px] rounded-full" : "w-[56px] h-[56px] rounded-lg"}`} />
                    <span className="flex-1 flex flex-col gap-2">
                        <span className="block h-4 w-[56%] rounded-sm bg-surface-4" />
                        <span className="block h-3 w-[34%] rounded-sm bg-surface-4" />
                    </span>
                </div>
            ))}
        </div>
    );
}

export type ListTab = "spots" | "photos";
export type MapListTab = { key: ListTab; label: string; count: number | null };
export const num = (n: number) => n.toLocaleString("en-US");

/** 地図の上端と、浮かせた物の間 */
const OVERLAY_GAP = 8;

/**
 * 地図の枠の上端（頁の上からの px）を `--map-top` に出す。スマホの地図は、ここから画面のいちばん下まで（`MAP_HEIGHT`）。
 * 上に並ぶもの（題、現在地の知らせ）で上端が変わるので、それらの大きさが変わるたびに測り直す。
 *
 * 地図の上に物を浮かせる頁（`/map` のスマホ）は `overlayRef` を付ける。親に、地図の上端の位置 `--map-y`（浮かせる物の置き場所）と、
 * 浮かせた物の高さ `--map-overlay-top`（`PhotoMap` の操作のボタンがその下へ逃げる）も出す
 */
export function useMapTop(key: string) {
    const headRef = useRef<HTMLDivElement>(null);
    const mapColRef = useRef<HTMLDivElement>(null);
    const overlayRef = useRef<HTMLDivElement>(null);
    useLayoutEffect(() => {
        const col = mapColRef.current;
        if (!col) return;
        const measure = () => {
            const top = (col.querySelector(".photo-map-frame") ?? col).getBoundingClientRect().top + window.scrollY;
            if (Number.isFinite(top) && top > 0) col.style.setProperty("--map-top", `${Math.round(top)}px`);
            const parent = col.parentElement;
            if (!parent || !overlayRef.current) return;
            parent.style.setProperty("--map-y", `${Math.round(top - parent.getBoundingClientRect().top - window.scrollY)}px`);
            // PC では流れの中に戻る（`lg:contents`）ので 0
            const over = overlayRef.current.offsetHeight;
            parent.style.setProperty("--map-overlay-top", over > 0 ? `${over + OVERLAY_GAP}px` : "0px");
        };
        measure();
        window.addEventListener("resize", measure);
        const ro = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measure);
        ro?.observe(col);
        if (headRef.current) ro?.observe(headRef.current);
        if (overlayRef.current) ro?.observe(overlayRef.current);
        return () => { window.removeEventListener("resize", measure); ro?.disconnect(); };
    }, [key]);
    return { headRef, mapColRef, overlayRef };
}

/** 一覧のタブ（観光スポット、写真）。左右のキーで替える。中身は `map-panel-<key>` */
export function MapListTabs({ tabs, active, onChange, label }: { tabs: readonly MapListTab[]; active: ListTab; onChange: (t: ListTab) => void; label: string }) {
    const onKey = (e: React.KeyboardEvent) => {
        if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
        e.preventDefault();
        const next: ListTab = active === "spots" ? "photos" : "spots";
        onChange(next);
        document.getElementById(`map-tab-${next}`)?.focus();
    };
    return (
        <div role="tablist" aria-label={label} className={TAB_ROW}>
            {tabs.map((t) => {
                const on = active === t.key;
                return (
                    <button key={t.key} type="button" role="tab" id={`map-tab-${t.key}`} aria-selected={on}
                            aria-controls={`map-panel-${t.key}`} tabIndex={on ? 0 : -1}
                            onClick={() => onChange(t.key)} onKeyDown={onKey}
                            className={`${TAB_BASE} ${on ? TAB_ON : TAB_OFF}`} style={{ touchAction: "manipulation" }}>
                        {t.label}
                        {t.count !== null && <span className="ml-1.5 font-normal tabular-nums">{num(t.count)}</span>}
                    </button>
                );
            })}
        </div>
    );
}
