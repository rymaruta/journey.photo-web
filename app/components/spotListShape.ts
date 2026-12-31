// app/components/spotListShape.ts
//
// 一覧の頁に共通の形と寸法。**サーバー部品（`SpotTopicPage`・郷土料理の頁）からも値で読む**ので、
// `"use client"` の `SpotList.tsx` には置かない（サーバーから読むと中身の無い参照になり、頁が落ちる）

import type { TopicCredit } from "@/lib/data/spotTopics";

/** 頁の幅（中身 1120・スマホの左右は 16）。ホーム、探す、一覧で同じ */
export const PAGE_BOX = "mx-auto w-full max-w-[1184px] px-4 sm:px-6 lg:px-8";
/** 観光スポットの頁の箱。上の余白は頁が決める */
export const SPOT_FRAME = `min-h-screen text-white text-pretty bg-bg ${PAGE_BOX} pb-10`;
/** 一覧の頁。上の余白はパンくずの当たり（44）が持つ */
export const SPOT_MAIN = `${SPOT_FRAME} lg:pt-2`;

/** 頁の題（明朝・スマホ 32/38、PC 40/48）。文節で折る */
export const SPOT_H1 = "font-serif text-[32px] leading-[38px] lg:text-[40px] lg:leading-[48px] font-bold m-0 min-w-0 wrap-anywhere [word-break:auto-phrase]";

/** 札と行が受け取る形（`TopicCard`・`SpotIndexItem` から作る） */
export type SpotTileItem = {
    slug: string;
    name: string;
    /** 名前の下の行（場所か種類） */
    sub?: string;
    /** 種類（神社、城など）。スマホの行の2行目だけに出す（県の頁） */
    kind?: string;
    summary?: string;
    /** 季節の一文・撮り方のこつ。`label` は真鍮の頭の語（「秋」「撮り方」） */
    note?: { label: string; text: string };
    /** `alt` は切り口の頁だけが渡す（県の頁の写真は飾り・`SpotPhoto` の注記） */
    cover?: { src: string; alt?: string; credit: TopicCredit | null } | null;
};

/** 札の「出典」の行き先の一覧（写真のある所だけ） */
export const creditItems = (items: readonly SpotTileItem[]) =>
    items.flatMap((s) => (s.cover?.credit ? [{ key: s.slug, name: s.name, credit: s.cover.credit }] : []));
