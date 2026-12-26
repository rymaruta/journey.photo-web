"use client";

// app/components/SpotPhotoParts.tsx
//
// **撮影スポットの写真の札に共通の部品**（2026-11-10・札 rymaruta/journey.photo-ios#516 の案A）。
// `/spots`（県・国・いまの季節の札）と県の頁（スポットの格子）が使う。
//
// - 写真そのものは `SpotPhoto.tsx`（ホームや季節の頁の札も同じ部品を使う）
// - `CreditMark`: 札の右上の「©」。頁の下の「写真の出典」の、その写真の項目へ移る
// - `PhotoCredits`: 頁の下の「写真の出典」。**畳まず常に出す**（2026-11-10 秘書室の判断。CC BY・CC BY-SA は
//   作者とライセンスの表示が条件で、どの写真の表示かが分かる形にする＝スポットの名前で並べる）

import React from "react";
import Link from "next/link";
import type { TopicCredit } from "@/lib/data/spotTopics";
import { useLocale } from "@/app/i18n/context";
import SectionHead from "./SectionHead";
import { TopicCreditLine } from "./SpotTopicLists";

/** 「写真の出典」の項目の `id`（札の © の行き先） */
export const photoCreditId = (key: string) => `photo-credit-${key}`;

/**
 * 札の右上の「©」（写真の上なので白・ガラスの丸 24px・当たり 44）。札のリンクの**外**に置く
 * （リンクの中にリンクを入れない）。押すと頁の下の、その写真の出典の項目へ移る。
 * 読み上げは**写っているスポットの名前**（`name`）。県・国の札では札の名前（`place`）を括弧で添える
 * （「写真の出典: 阿寒湖（北海道）」・2026-11-10 確かめ役の指摘。写真は飾りなので、何の写真かはここでしか言えない）
 */
export function CreditMark({ creditKey, name, place }: { creditKey: string; name: string; place?: string }) {
    const { locale } = useLocale();
    const en = locale === "en";
    const what = place ? (en ? `${name} (${place})` : `${name}（${place}）`) : name;
    return (
        <Link href={`#${photoCreditId(creditKey)}`} prefetch={false}
           aria-label={en ? `Photo credit: ${what}` : `写真の出典: ${what}`}
           data-testid="credit-mark"
           className="absolute top-0 right-0 z-10 flex items-center justify-center w-11 h-11 rounded-full focus:outline-hidden focus-visible:ring-2 focus-visible:ring-white">
            <span aria-hidden="true"
                  className="flex items-center justify-center w-6 h-6 rounded-full text-white ring-1 ring-inset ring-line"
                  style={{ fontSize: "12px", lineHeight: "12px", background: "rgba(0,0,0,.55)", backdropFilter: "blur(18px)", WebkitBackdropFilter: "blur(18px)" }}>
                ©
            </span>
        </Link>
    );
}

export type PhotoCreditItem = { key: string; name: string; credit: TopicCredit };

/**
 * **頁の下の「写真の出典」**（畳まない）。1項目＝スポットの名前＋作者・ライセンス（文面へ）・出典（Commons へ）。
 * 項目の `id` が札の © の行き先（`<Link>` の移動は `:target` を立てないので、行き先の縁取りはしない）
 */
export function PhotoCredits({ items }: { items: PhotoCreditItem[] }) {
    const { locale } = useLocale();
    const en = locale === "en";
    if (items.length === 0) return null;
    return (
        <section className="mt-10 mb-7" aria-labelledby="photo-credits" data-testid="photo-credits">
            <SectionHead id="photo-credits" eyebrow={en ? "CREDITS" : "クレジット"}
                title={<>{en ? "Photo credits" : "写真の出典"}
                    <span aria-hidden="true" className="ml-2 align-baseline font-sans font-normal tabular-nums text-text-2" style={{ fontSize: "13px" }}>
                        {en ? `${items.length}` : `${items.length}枚`}
                    </span></>} />
            <p className="m-0 mb-3 text-text-3" style={{ fontSize: "12px", lineHeight: "18px" }}>
                {en
                    ? "Photo authors and licenses, by place. The © on a photo leads here."
                    // 画面の文に内部の呼び名（「札」）を出さない（2026-11-10 確かめ役の指摘）
                    : "写真の作者とライセンスです。写真の右上の © から、その写真の項目に移れます。"}
            </p>
            <ol className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-x-6 m-0 p-0" style={{ listStyle: "none" }}>
                {items.map((c) => (
                    <li key={c.key} id={photoCreditId(c.key)} data-testid="photo-credit-item"
                        className="scroll-mt-24 py-1.5 border-b border-line">
                        {/* 1項目を1段落に（2026-11-10 実測: 名前と表示を2段にすると /spots の電話で一覧が 3,668px になった） */}
                        <p className="m-0 text-white/60 wrap-anywhere" style={{ fontSize: "12px", lineHeight: "18px" }}>
                            <span className="text-white font-semibold" style={{ fontSize: "13px" }}>{c.name}</span>
                            {"　"}
                            <TopicCreditLine credit={c.credit} inline />
                        </p>
                    </li>
                ))}
            </ol>
        </section>
    );
}
