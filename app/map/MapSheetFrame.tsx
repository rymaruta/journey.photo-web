"use client";

import React, { useEffect, useRef } from "react";
import { XMarkIcon } from "@heroicons/react/24/outline";
import { useEscapeKey } from "../../lib/hooks/useEscapeKey";
import { useSheetHeight } from "../../lib/hooks/useBottomBarHeight";

/**
 * 押したピンの中身の入れ物（写真と観光スポットで同じ）。
 *
 * - **1024px 未満**は画面のいちばん下から幅いっぱいのシート。下のタブに重ねて隠す。地図は触れるまま（`aria-modal` は付けない）
 *   ＝共通の `SheetFrame`（後ろを暗くして止める窓）とは別の物
 * - **1024px 以上**は左の列の札（`.map-sheet` が普通の流れに戻す）。地図に重ねると、地図の操作のボタンを覆う
 *
 * 開いたら閉じるボタンへフォーカスを移し、閉じたら元へ戻す（移さないと、読み上げは開いたことを知らせず、
 * 閉じると次の Tab が頁の先頭からになる）。高さは `--sheet-h` に出し、お知らせ（`Toast`）がシートの上に出る
 */
export default function MapSheetFrame({ label, testId, onClose, children }: {
    label: string;
    testId: string;
    onClose: () => void;
    children: React.ReactNode;
}) {
    const ref = useRef<HTMLDivElement>(null);
    useEscapeKey(true, onClose);
    useSheetHeight(ref);
    useEffect(() => {
        const before = document.activeElement as HTMLElement | null;
        ref.current?.querySelector<HTMLElement>("[data-sheet-close]")?.focus({ preventScroll: true });
        return () => {
            if (before && before.isConnected && typeof before.focus === "function") before.focus({ preventScroll: true });
        };
    }, []);
    return (
        <div ref={ref} role="dialog" aria-modal="false" aria-label={label} data-testid={testId}
             // 再生バーと下のタブ（z-40）より前、ヘッダー（z-50）より後ろ
             className="map-sheet fixed inset-x-0 bottom-0 z-[45] max-h-[calc(100dvh_-_var(--header-h)_-_48px)] overflow-y-auto overscroll-contain rounded-t-3xl bg-surface-5 px-4 pt-2 pb-[max(24px,env(safe-area-inset-bottom,0px))] ring-1 ring-line lg:mt-3 lg:max-h-none lg:overflow-visible lg:rounded-2xl lg:bg-surface lg:pt-0 lg:pb-3.5">
            <span aria-hidden="true" className="block mx-auto w-[36px] h-[5px] rounded-full bg-white/30 lg:hidden" />
            <div className="mx-auto max-w-[560px] lg:max-w-none">{children}</div>
        </div>
    );
}

/** 閉じる（当たり 44）。開いたときのフォーカスの行き先 */
export function SheetClose({ label, onClose, className = "" }: { label: string; onClose: () => void; className?: string }) {
    return (
        <button type="button" data-sheet-close="" onClick={onClose} aria-label={label}
                className={`flex-none inline-flex items-center justify-center w-[44px] h-[44px] -mr-2.5 rounded-full text-white hover:bg-white/10 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent ${className}`}
                style={{ touchAction: "manipulation" }}>
            <XMarkIcon aria-hidden="true" className="w-[20px] h-[20px]" />
        </button>
    );
}
