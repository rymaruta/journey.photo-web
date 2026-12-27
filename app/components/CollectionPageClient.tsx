"use client";

import React from "react";
import Link from "next/link";
import { CollectionCrumbs } from "./CollectionHead";
import PhotoColumns from "./PhotoColumns";
import PhotoMiniGrid from "./PhotoMiniGrid";
import SectionHead from "./SectionHead";
import { COLLECTION_EYEBROW, COLLECTION_INDEX_EN } from "./collectionShape";
import { SPOT_H1, SPOT_MAIN } from "./spotListShape";
import { CHIP_OFF, CHIP_ON, CHIP_SIZE, CHIP_HIT, CHIP_ROW } from "./chipStyles";
import { useLocale } from "../i18n/context";
import type { Photo } from "@/lib/data/photos";
import { collectionIndexCopy, collectionIndexPath, type CollectionType } from "@/lib/utils/collections";
import { COLLECTION_SORTS, sortForCollection, type CollectionSort } from "@/lib/utils/photoOrder";

type RelatedLink = { label: string; count: number; path: string };

type Props = {
    photos: Photo[];
    heading: string;
    description: string;
    breadcrumb: string;
    // **型を書き下さない。** 種類が増えたときにここだけ古いままになる
    // （`camera` を足したとき実際に tsc が止めた）
    type?: CollectionType;
    related?: RelatedLink[];
    /** 写真が少ないページにだけ出す「ほかにこんな写真も」 */
    nearby?: Photo[];
};

const RELATED_HEADING: Record<CollectionType, { ja: string; en: string }> = {
    tag: { ja: "関連タグ", en: "Related tags" },
    location: { ja: "ほかの撮影地", en: "More locations" },
    category: { ja: "ほかのカテゴリ", en: "More categories" },
    camera: { ja: "ほかのカメラ", en: "More cameras" },
};

/** 並べ替えのチップの名前（iOS の `GallerySort.chipLabel`） */
const SORT_LABEL: Record<CollectionSort, { ja: string; en: string }> = {
    popular: { ja: "人気", en: "Popular" },
    new: { ja: "新着", en: "New" },
    taken: { ja: "撮影日", en: "Date taken" },
};

/**
 * タグ、カテゴリ、カメラの頁の本体（2026-12-26 の板 Collections_list）。
 *
 *     パンくず → 眉（真鍮）→ 明朝の題 → 説明（検索に載せる文）
 *     枚数と並べ替えのチップ（人気、新着、撮影日。既定は人気）。スマホは説明の下で左にチップ、PC は題の右
 *     写真（`PhotoColumns`・切り抜かず、字は写真の下）
 *     写真の少ない頁だけ「ほかにこんな写真も」（小さい正方形）→ 関連のチップ
 *
 * 見えるパンくずは構造化データ（`CollectionPage`）と同じ段。タグには一覧の頁が無いので、自分の頁の名前を字で出す
 */
export default function CollectionPageClient({ photos, heading, description, breadcrumb, type = "tag", related = [], nearby = [] }: Props) {
    const { locale } = useLocale();
    const en = locale === "en";
    const [sort, setSort] = React.useState<CollectionSort>("popular");
    const sorted = React.useMemo(() => sortForCollection(photos, sort), [photos, sort]);
    const count = photos.length;
    const home = { href: "/", name: "ホーム", nameEn: "Home" };

    return (
        <main className={SPOT_MAIN}>
            {type === "tag"
                ? <CollectionCrumbs items={[home]} current={breadcrumb} currentEn={breadcrumb.replace(/^タグ: /, "Tag: ")} />
                : <CollectionCrumbs items={[home, {
                    href: collectionIndexPath(type), name: collectionIndexCopy(type, 0).breadcrumb, nameEn: COLLECTION_INDEX_EN[type] ?? "",
                }]} />}

            <div className="lg:grid lg:grid-cols-[minmax(0,1fr)_auto] lg:items-end lg:gap-x-10">
                <header data-testid="collection-heading">
                    <p aria-hidden="true" className="m-0 mt-1 eyebrow text-accent lg:mt-3">{COLLECTION_EYEBROW[type][en ? "en" : "ja"]}</p>
                    <h1 className={`${SPOT_H1} mt-2 lg:mt-3`}>{heading}</h1>
                    <p className="m-0 mt-2 max-w-[40rem] text-base text-text-2 lg:mt-3">{description}</p>
                </header>
                <div className="mt-4 flex items-center justify-between gap-4 lg:mt-0 lg:justify-end">
                    {/* 写真が1枚なら並べ替えても同じなので出さない */}
                    {count > 1 && (
                        <div role="group" aria-label={en ? "Sort" : "並べ替え"} className={`${CHIP_ROW} lg:order-2`} data-testid="collection-sort">
                            {COLLECTION_SORTS.map((s) => (
                                <button
                                    key={s}
                                    type="button"
                                    aria-pressed={sort === s}
                                    onClick={() => setSort(s)}
                                    className={`${CHIP_HIT} inline-flex items-center justify-center rounded-full transition-colors ${sort === s ? CHIP_ON : CHIP_OFF}`}
                                    style={{ ...CHIP_SIZE, touchAction: "manipulation" }}
                                >
                                    {SORT_LABEL[s][en ? "en" : "ja"]}
                                </button>
                            ))}
                        </div>
                    )}
                    <p className="m-0 flex-shrink-0 text-sm text-text-2 tabular-nums" data-testid="collection-count">
                        {en ? `${count} ${count === 1 ? "photo" : "photos"}` : `${count}枚`}
                    </p>
                </div>
            </div>

            <div className="mt-5 lg:mt-8">
                <PhotoColumns photos={sorted} locale={locale} />
            </div>

            {/* **写真が少ないページにだけ。** 1枚だけのページは「見るものが1つ」で終わる。
                近い写真を出すと読む価値が出て、押せば個別ページへ回遊する */}
            {nearby.length > 0 && (
                <section aria-labelledby="collection-nearby" className="mt-10 lg:mt-16">
                    <SectionHead id="collection-nearby" className="mb-4" eyebrow={en ? "MORE PHOTOS" : "みんなの写真"} title={en ? "You might also like" : "ほかにこんな写真も"} />
                    <PhotoMiniGrid photos={nearby} locale={locale} />
                </section>
            )}

            {/* 同タイプの他ページへの相互リンク（回遊・SEO）。押せるチップ（`chipStyles`） */}
            {related.length > 0 && (
                <section aria-labelledby="collection-related" className="mt-10 lg:mt-16">
                    <SectionHead id="collection-related" className="mb-4" eyebrow={en ? "SEE ALSO" : "あわせて見る"} title={RELATED_HEADING[type]?.[en ? "en" : "ja"] ?? "関連ページ"} />
                    <ul className={CHIP_ROW} data-testid="collection-related">
                        {related.map((r) => (
                            // **先読みしない。** 一覧で何本も出るリンクなので、画面に入るたびに
                            // 行き先の RSC の控え（`no-cache` 配信）を落とし直す。理由と実測は
                            // `app/components/GalleryGrid.tsx` のカードのコメントに書いた
                            <li key={r.path} className="m-0 p-0">
                                <Link
                                    href={r.path}
                                    prefetch={false}
                                    className={`${CHIP_HIT} inline-flex items-center gap-1.5 rounded-full transition-colors ${CHIP_OFF}`}
                                    style={{ ...CHIP_SIZE, touchAction: "manipulation" }}
                                >
                                    {type === "tag" ? `#${r.label}` : r.label}
                                    <span className="text-white/60 tabular-nums" style={{ fontSize: "12px" }}>{r.count}</span>
                                </Link>
                            </li>
                        ))}
                    </ul>
                </section>
            )}
        </main>
    );
}
