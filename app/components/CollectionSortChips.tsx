"use client";

import React from "react";
import ChipCheck from "./ChipCheck";
import { CHIP_OFF, CHIP_ON, CHIP_SIZE, CHIP_HIT, CHIP_ROW } from "./chipStyles";
import { COLLECTION_SORTS, type CollectionSort } from "@/lib/utils/photoOrder";

/** 並べ替えのチップの名前（iOS の `GallerySort.chipLabel`） */
const SORT_LABEL: Record<CollectionSort, { ja: string; en: string }> = {
    popular: { ja: "人気", en: "Popular" },
    new: { ja: "新着", en: "New" },
    taken: { ja: "撮影日", en: "Date taken" },
};

/** 集まりの写真の並べ替え（人気、新着、撮影日）。集約の頁と、探すの色と機材の棚で同じ */
export default function CollectionSortChips({ sort, onSort, en, testId, className = "" }: {
    sort: CollectionSort; onSort: (next: CollectionSort) => void; en: boolean; testId: string; className?: string;
}) {
    return (
        <div role="group" aria-label={en ? "Sort" : "並べ替え"} className={`${CHIP_ROW} ${className}`} data-testid={testId}>
            {COLLECTION_SORTS.map((s) => (
                <button key={s} type="button" aria-pressed={sort === s} onClick={() => onSort(s)}
                        className={`${CHIP_HIT} inline-flex items-center justify-center gap-1 rounded-full transition-colors ${sort === s ? CHIP_ON : CHIP_OFF}`}
                        style={{ ...CHIP_SIZE, touchAction: "manipulation" }}>
                    {sort === s && <ChipCheck />}
                    {SORT_LABEL[s][en ? "en" : "ja"]}
                </button>
            ))}
        </div>
    );
}
