"use client";

import React, { useRef, useState } from "react";
import Link from "next/link";
import { ChevronRightIcon, MapPinIcon } from "@heroicons/react/24/outline";
import { CameraIcon } from "@heroicons/react/24/solid";
import PlaceName from "../../components/PlaceName";
import { useSheetHeight } from "../../../lib/hooks/useBottomBarHeight";
import { useEscapeKey } from "../../../lib/hooks/useEscapeKey";

export type SavedPick = { key: string; name: string; href: string; src?: string; /** 距離と地域 */ note: string };

/**
 * 行きたい場所の地図の下の札（iOS `SavedSpotsMapView`・スマホだけ）。選ぶ前は案内、選んだら写真 56 と名前で、札ごと
 * その場所の頁へのリンク。いつも出ているので下のタブは隠さず、その上に中身を置く。画面には固定せず地図の下端に置く（下へ送ったとき、フッターを覆わない）。`map-sheet` を付けて、地図に
 * 隠れる高さを測らせる（`PhotoMap` の `coveredHeight`）。
 * 横向きの低い画面では、下に敷くと地図が残らないので、左上の小さい札にする（操作のボタンは右上、Apple のロゴは左下）
 */
export default function SavedPinCard({ pick, unplaced, onShowUnplaced, onClear, en }: {
    pick: SavedPick | null;
    /** 地図に置けない場所の数 */
    unplaced: number;
    onShowUnplaced: () => void;
    onClear: () => void;
    en: boolean;
}) {
    const ref = useRef<HTMLDivElement>(null);
    const [failedSrc, setFailedSrc] = useState<string | null>(null);
    useSheetHeight(ref);
    useEscapeKey(!!pick, onClear);
    return (
        <div ref={ref} data-testid="saved-pin-card"
             className="map-sheet lg:hidden absolute -inset-x-4 sm:-inset-x-6 bottom-0 z-30 rounded-t-3xl bg-surface-5 px-4 pt-4 pb-[calc(var(--bottom-bar-h,84px)_+_var(--mini-player-h,0px)_+_12px)] ring-1 ring-line [@media(max-height:500px)_and_(orientation:landscape)]:left-0 [@media(max-height:500px)_and_(orientation:landscape)]:right-auto [@media(max-height:500px)_and_(orientation:landscape)]:top-3 [@media(max-height:500px)_and_(orientation:landscape)]:bottom-auto [@media(max-height:500px)_and_(orientation:landscape)]:w-[42%] [@media(max-height:500px)_and_(orientation:landscape)]:max-w-[320px] [@media(max-height:500px)_and_(orientation:landscape)]:rounded-2xl [@media(max-height:500px)_and_(orientation:landscape)]:px-3 [@media(max-height:500px)_and_(orientation:landscape)]:py-1.5">
            {/* 押したピンは読み上げで伝える（フォーカスは地図に残す＝続けてほかのピンを押せる） */}
            <div aria-live="polite">
                {pick ? (
                    <Link href={pick.href} prefetch={false} data-testid="saved-pin-link"
                          className="flex items-center gap-3 min-h-[56px] rounded-field text-white hover:text-white/80 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent" style={{ touchAction: "manipulation" }}>
                        <span className="flex-none flex items-center justify-center w-[56px] h-[56px] overflow-hidden rounded-lg bg-surface-4 text-accent [@media(max-height:500px)_and_(orientation:landscape)]:w-[44px] [@media(max-height:500px)_and_(orientation:landscape)]:h-[44px]">
                            {pick.src && failedSrc !== pick.src
                                // eslint-disable-next-line @next/next/no-img-element
                                ? <img src={pick.src} alt="" width={56} height={56} decoding="async" onError={() => setFailedSrc(pick.src!)} className="w-full h-full object-cover" />
                                : <CameraIcon aria-hidden="true" className="w-[24px] h-[24px]" />}
                        </span>
                        <span className="min-w-0 flex-1">
                            <span className="block font-serif font-bold line-clamp-2" style={{ fontSize: "17px", lineHeight: "24px" }}><PlaceName name={pick.name} /></span>
                            {pick.note && <span className="block truncate text-text-2 tabular-nums" style={{ fontSize: "12px", lineHeight: "16px" }}>{pick.note}</span>}
                        </span>
                        <span className="flex-none inline-flex items-center gap-1 font-semibold" style={{ fontSize: "13px", lineHeight: "18px" }}>
                            <span className="[@media(max-height:500px)_and_(orientation:landscape)]:sr-only">{en ? "Open" : "開く"}</span>
                            <ChevronRightIcon aria-hidden="true" className="w-[16px] h-[16px]" />
                        </span>
                    </Link>
                ) : (
                    <p className="m-0 flex items-center gap-3 min-h-[56px] text-text-2 [@media(max-height:500px)_and_(orientation:landscape)]:min-h-[44px]" style={{ fontSize: "15px", lineHeight: "20px" }}>
                        <MapPinIcon aria-hidden="true" className="flex-none w-[20px] h-[20px] text-accent" />
                        {en ? "Tap a pin to open that place" : "ピンを押すと、その場所を開けます"}
                    </p>
                )}
            </div>
            {unplaced > 0 && <UnplacedButton n={unplaced} onClick={onShowUnplaced} en={en} />}
        </div>
    );
}

/** 「地図に置けない場所 Nか所 ›」 */
export function UnplacedButton({ n, onClick, en }: { n: number; onClick: () => void; en: boolean }) {
    return (
        <button type="button" onClick={onClick} data-testid="saved-map-unplaced"
                className="inline-flex items-center gap-1 min-h-[44px] rounded text-text-3 tabular-nums hover:text-white focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent"
                style={{ fontSize: "13px", lineHeight: "18px", touchAction: "manipulation" }}>
            {en ? `${n} not on the map` : `地図に置けない場所 ${n}か所`}
            <ChevronRightIcon aria-hidden="true" className="w-[14px] h-[14px]" />
        </button>
    );
}
