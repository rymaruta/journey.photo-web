"use client";

// 写真の頁の回遊導線: 関連写真を 4 列の格子で見せる。
// タップでその写真の個別ページへ遷移する（サイト内の内部リンク＝SEOにも有利）。

import React from "react";
import Thumb from "./Thumb";
import Link from "next/link";
import { MoreLink } from "./SectionHead";
import type { Photo } from "@/lib/data/photos";
import { photoOwnTitle } from "@/lib/utils/photoTitle";
import { relatedPhotoAlt } from "@/lib/utils/photoAlt";
import { usePlaceTable } from "@/lib/hooks/usePlaceTable";
import { ROUTES } from "../../lib/routes";

/**
 * 関連の写真の1枚の幅（4列、すき間 2。iOS の `DetailPhotoGrid`）。
 *   672px まで    画面 − 左右 16×2 − 2×3 を4で割る（390 で 88）
 *   1023px まで   本文が 672 で頭打ち: (672 − 32 − 6) / 4 = 158.5
 *   1024px 以上   2列に並べた片側（最大 536）: (536 − 6) / 4 = 132.5
 */
export const RELATED_SIZES = "(max-width:672px) calc(25vw - 9px), (max-width:63.99rem) 159px, 133px";
/** PC の右の列（360）に置くとき: (360 − 6) / 4 = 88.5 */
const RELATED_SIZES_SIDE = "(max-width:672px) calc(25vw - 9px), (max-width:63.99rem) 159px, 89px";

type Props = {
    id: string;
    title: string;
    photos: Photo[];
    locale: "ja" | "en";
    /**
     * 題も撮影地も alt も無い写真の alt（例「luzhjさんの写真」）。無ければ「写真」のまま。
     * 2026-10-22: 本番の写真ページで関連写真の alt が「写真」だけ4枚あった
     */
    fallbackAlt?: string;
    /** 見出しの右の行き先（「地図で見る」） */
    more?: { href: string; label: string };
    /** 格子の下の1行（枚数と撮った所） */
    note?: string;
    /** 続きの節は見出しにしない（同じ人の見出しを2つ立てない） */
    headingAs?: "h2" | "p";
    /** PC の右の列（360）に置く */
    side?: boolean;
    className?: string;
    testId?: string;
};

/** 写真の題は出さない（題は alt と title が持つ）。並べる数は減らさない——写真から写真への内部リンク（SEO・回遊） */
export default function RelatedPhotos({ id, title, photos, locale, fallbackAlt, more, note, headingAs: Heading = "h2", side = false, className = "", testId = "related-photos" }: Props) {
    usePlaceTable();
    if (!photos || photos.length === 0) return null;

    return (
        <section aria-labelledby={id} className={`min-w-0 ${className}`} data-testid={testId}>
            <div className="mb-2.5 flex min-h-[44px] items-center justify-between gap-3">
                <Heading id={id} className="m-0 min-w-0 font-serif text-[18px] leading-6 font-bold text-white break-words">{title}</Heading>
                {more && <MoreLink href={more.href} label={more.label} />}
            </div>
            {/* 角を丸めるのは格子の外側だけ */}
            <div className="grid grid-cols-4 gap-[2px] overflow-hidden rounded-field">
                {photos.map((p) => {
                    // 題は空なら出さない（旧い「無題」も落とす）。画像の alt は名前が要るので代わりの題
                    const t = photoOwnTitle(p, (locale === "en" ? "en" : "ja"));
                    const named = relatedPhotoAlt(p, locale, fallbackAlt);
                    return (
                        // **先読みしない。** 一覧で何本も出るリンクなので、画面に入るたびに
                        // 行き先の RSC の控え（`no-cache` 配信）を落とし直す。理由と実測は
                        // `app/components/GalleryGrid.tsx` のカードのコメントに書いた
                        <Link
                            key={p.id}
                            href={ROUTES.PHOTO(p.id)}
                            prefetch={false}
                            data-photo-id={p.id}
                            // 輪は写真の上に内側で描く（外側だと格子の角で切れる。箱の影だと写真に隠れる）
                            className="relative block aspect-square overflow-hidden focus:outline-hidden focus-visible:after:absolute focus-visible:after:inset-0 focus-visible:after:z-10 focus-visible:after:ring-2 focus-visible:after:ring-inset focus-visible:after:ring-white focus-visible:after:content-['']"
                            style={{ backgroundColor: p.dominantColor ?? "var(--color-surface)", touchAction: "manipulation", WebkitTapHighlightColor: "transparent" }}
                            title={t || undefined}
                        >
                            <Thumb photo={p} alt={named} sizes={side ? RELATED_SIZES_SIDE : RELATED_SIZES} cellAspect={1} />
                        </Link>
                    );
                })}
            </div>
            {note && <p className="m-0 mt-2.5 text-xs text-text-3 tabular-nums">{note}</p>}
        </section>
    );
}
