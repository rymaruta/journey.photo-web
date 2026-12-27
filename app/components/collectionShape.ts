// app/components/collectionShape.ts
//
// 撮影地、カテゴリ、カメラ、タグの索引と頁に共通の言葉。サーバー部品（索引）からも値で読むので、
// `"use client"` のファイルには置かない（サーバーから読むと中身の無い参照になる）

import type { CollectionType } from "@/lib/utils/collections";

/**
 * 題の上の眉。**何で集めた一覧か**を先に読ませる。
 * 飾りなので読み上げには出さない（題が同じことを言う）
 */
export const COLLECTION_EYEBROW: Record<CollectionType, { ja: string; en: string }> = {
    tag: { ja: "タグ", en: "TAG" },
    location: { ja: "撮影地", en: "PLACE" },
    category: { ja: "カテゴリ", en: "CATEGORY" },
    camera: { ja: "カメラ", en: "CAMERA" },
};

/** 索引の頁の名前（パンくず）。英語の表示で使う。タグは索引の頁が無い */
export const COLLECTION_INDEX_EN: Partial<Record<CollectionType, string>> = {
    location: "Places", category: "Categories", camera: "Cameras",
};

/** 索引の札の写真（3:2）。スマホは2列（すき間 12）、PC は4列（中身 1120・すき間 24） */
export const INDEX_CARD_GRID = "grid grid-cols-2 gap-x-3 gap-y-6 lg:grid-cols-4 lg:gap-x-6 lg:gap-y-8 m-0 p-0";
export const INDEX_CARD_SIZES = "(min-width: 74rem) 262px, (min-width: 64rem) calc(25vw - 34px), (min-width: 40rem) calc(50vw - 30px), calc(50vw - 22px)";
