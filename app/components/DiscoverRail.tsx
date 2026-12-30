"use client";

import React from "react";
import Link from "next/link";
import type { Photo, Locale } from "@/lib/data/photos";
import {
    collectEntries, collectionPath, collectionIndexPath, slugify, isIndexableCollection, photosInCollection, type CollectionEntry,
} from "@/lib/utils/collections";
import { resolveNotFoundRedirect } from "@/lib/utils/notFoundRedirect";
import { dedupeCameraName } from "@/lib/utils/cameraName";
import Thumb from "./Thumb";
import { CHIP_OFF, CHIP_SIZE, CHIP_HIT, CHIP_ROW } from "./chipStyles";
import { placeParts, placeLine } from "../../lib/utils/placeParts";
import { usePlaceTable } from "../../lib/hooks/usePlaceTable";
import { MoreLink } from "./SectionHead";
import { BLEED } from "./SpotList";

/**
 * ホームの PC の右の柱＝**写真で見つける発見エリア**。
 *
 * ## なぜ `DiscoverSections` と別の部品なのか
 *
 * `DiscoverSections` は**「さがす」の面**（`variant="page"`）と柱
 * （`variant="rail"`）を1つで賄っていたが、柱の方だけ「文字の一覧」に
 * 見えていた（小さい 56px の四角＋文字の行・文字チップ）。
 * owner:「右側の DiscoverSections を、写真を使った視覚的な発見エリアへ
 * 再設計する」。**面の方は変えない**ので、柱だけを別部品にした。
 *
 * ⚠️ **`DiscoverSections.tsx` には1文字も触っていない。** あのファイルは
 * **PR #141（検索URLの同期）が書き換えている最中**で、触ると
 * 「現在 Open の PR の修正を巻き戻さない」に反する。
 *
 * ## 数え方と行き先は1か所のまま
 *
 * `collectEntries` / `collectionPath` / `resolveNotFoundRedirect` を
 * **そのまま使う**（`DiscoverSections` と同じ関数）。自前で数え直すと、
 * 柱の枚数と飛んだ先の枚数が食い違う（撮影地は「緩い一致」で数えるため）。
 *
 * ## リンクは `<Link prefetch={false}>`
 *
 * 🔴 **この部品は素の `<a>` のまま本番に出ていた（2026-09-24）。**
 * 書かれた当時（9/23）は「`/search?…` へ `<Link>` で飛ぶとクエリが落ちて
 * 全件になる」ので素の `<a>` にしてあり、**このコメント自身が
 * 「#141 が入ったら `<Link>` に寄せる」と書いていた**。
 * #141 は **9/23 に本番反映済み**（`55d27db3`）で、面の中
 * （`DiscoverSections`）は既に `<Link>` に直っている——**この枝だけが
 * 取り残され、そのまま出た**。
 *
 * 代償は `DiscoverSections` が実測して書いている:
 * **押すたびに HTML を1本落とし直す（gzip 15,477 B ／ `<Link>` の
 * RSC の控えは 3,934 B）。**
 *
 * ⚠️ **守りが死んだ側に残っていたので、誰も捕まえられなかった。**
 * 「柱も `<Link>`」を見るテストは `DiscoverSections` の
 * `variant="rail"`（もう本体から呼ばれない）側に在った。
 * **コードを移したら、守りも一緒に移す。**
 *
 * `prefetch={false}` は公開ページの決まり（`app/__tests__/linkPrefetch.test.ts`）。
 *
 * ## 出さないもの
 *
 * 架空の数字は1つも出さない（owner の指示書）。ここに出るのは
 * **カテゴリ・撮影地・機材・タグと、その実際の枚数**だけ。
 *
 * ## タグは検索に載るページへの内部リンク（2026-09-29）
 *
 * ホームの新着を iOS と同じ写真の並び（`HomeMosaic`）にして、カードに付いていた
 * タグのリンクが消えた。**検索に載るタグページ（`isIndexableCollection`）8本への
 * リンクがホームから全部なくなった**ので、ここで持つ。**載らないタグは出さない**
 * （薄いページへ内部リンクを集めない）。行き先は `/search` へ振り替えず、タグページそのもの。
 * 撮影地・カテゴリ・機材も 2026-10-22 から、検索に出す集約ページへは直接張る（下の `linkTo`）。
 * **「すべて見る」は出さない**——タグの索引ページ（`/tag`）は作っていない
 * （`collectionIndexPath` の注記・サイトマップも3種だけ）。出すと全訪問者に 404 へのリンクになる。
 * ⚠️ 柱は高さに収める箱で、よくある PC の画面（1280×800 など）ではこの節は中を送らないと
 * 見えない（前から撮影地〜機材で箱からあふれている）。リンクとしては HTML にあるので検索には効く
 */
type Props = {
    /** 絞り込み前の全写真（柱は「いま何があるか」を出す面なので、絞り込みに連動させない） */
    photos: Photo[];
    locale: Locale;
    /** カテゴリのスラッグ → 表示名（`GalleryPageClient` が持っているものをそのまま） */
    categoryDisplayMap: Record<string, string>;
};

/** 柱に出す数。**多くしない**——柱は画面の高さに収める箱で、中で送らせたくない */
const SHOWN_SPOTS = 4;
const SHOWN_CATEGORIES = 4;
const SHOWN_CAMERAS = 4;
/** タグは**検索に載るものだけ**なので、上限はその数に任せる（今は8つ） */
const SHOWN_TAGS = 12;

/** `collectEntries` と同じ規則でスラッグにする（写真の生の値から） */
function keyOf(photo: Photo, type: "category" | "location" | "camera"): string {
    if (type === "category") return slugify(photo.category ?? "", "category");
    if (type === "location") return slugify(photo.location ?? "", "location");
    return slugify(dedupeCameraName(photo.exif?.camera) ?? "", "camera");
}

/** その集約の代表写真（新しい順の先頭）。無ければ undefined */
function coverOf(photos: Photo[], type: "category" | "location" | "camera", slug: string): Photo | undefined {
    return photos.find((p) => keyOf(p, type) === slug);
}

/**
 * 行き先。**検索に出す集約ページならそのページ、出さない（noindex の）ものは「さがす」の検索結果。**
 *
 * 2026-10-22 判断・2026-10-22 owner 了承（SEO の直し・本番と GSC で確認）: 以前は owner の指示（2026-09-22）で
 * 全部「さがす」の検索結果（`/search?…`）へ振り替えていたが、`/search` は `robots.txt` で `Disallow`＝
 * 検索エンジンには行き止まりで、トップから12本のリンクが検索に何も渡していなかった。
 * 2026-10-22 レビュー: noindex の薄い集約ページへ内部リンクを集めても意味が無いので、**検索に出すページ
 * （`isIndexableCollection`・数え方は `collectionMetadata` と同じ `photosInCollection`）にだけ**張り、
 * それ以外は前のとおり検索結果へ（写像は 404 救済の `resolveNotFoundRedirect` の1本）
 */
function linkTo(photos: Photo[], type: "category" | "location" | "camera", slug: string): string {
    const path = collectionPath(type, slug);
    if (isIndexableCollection(photosInCollection(photos, type, slug).length, type)) return path;
    return resolveNotFoundRedirect(path) ?? path;
}

/** 小見出し（明朝 17＋右に「すべて見る」）。区画の眉「写真から探す」の下に4つ並ぶので、節の見出し（22）より小さくする */
function SubHead({ id, title, href, more }: { id: string; title: string; href?: string; more: string }) {
    return (
        <div className="flex items-center justify-between gap-3 min-h-[44px] mb-2">
            <h2 id={id} className="m-0 font-serif font-bold text-white" style={{ fontSize: "17px", lineHeight: "24px" }}>{title}</h2>
            {/* 行き先の無い節（タグ）は「すべて見る」を出さない */}
            {href && <MoreLink href={href} label={more} />}
        </div>
    );
}

export default function DiscoverRail({ photos, locale, categoryDisplayMap }: Props) {
    usePlaceTable();
    const isJa = locale !== "en";
    const more = isJa ? "すべて見る" : "See all";
    const countOf = (n: number) => (isJa ? `${n}枚` : `${n} ${n === 1 ? "photo" : "photos"}`);

    const categories = React.useMemo(
        () => collectEntries(photos, "category").slice(0, SHOWN_CATEGORIES), [photos]);
    const spots = React.useMemo(
        () => collectEntries(photos, "location").slice(0, SHOWN_SPOTS), [photos]);
    const cameras = React.useMemo(
        () => collectEntries(photos, "camera").slice(0, SHOWN_CAMERAS), [photos]);
    const tags = React.useMemo(
        () => collectEntries(photos, "tag").filter((e) => isIndexableCollection(e.count, "tag")).slice(0, SHOWN_TAGS), [photos]);

    const cover = React.useCallback(
        (type: "category" | "location" | "camera", e: CollectionEntry) => coverOf(photos, type, e.slug),
        [photos]);

    const chip = (key: string, href: string, label: React.ReactNode, count: number) => (
        <li key={key}>
            <Link href={href} prefetch={false} className={`${CHIP_HIT} inline-flex items-center gap-1.5 rounded-full ${CHIP_OFF} transition-colors`}
                  style={{ ...CHIP_SIZE, touchAction: "manipulation" }}>
                {label}
                <span className="text-text-3 tabular-nums" style={{ fontSize: "12px" }}>{countOf(count)}</span>
            </Link>
        </li>
    );

    if (spots.length + categories.length + cameras.length + tags.length === 0) return null;
    return (
        <nav aria-label={isJa ? "写真から探す" : "Browse photos"} data-testid="home-discover">
            <p aria-hidden="true" className="m-0 mb-2 eyebrow eyebrow-line text-accent">{isJa ? "写真から探す" : "Browse photos"}</p>
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)] lg:gap-x-16 lg:gap-y-8 lg:items-start">
            {spots.length > 0 && (
                <section aria-labelledby="rail-spots" className="min-w-0">
                    {/* **「人気」とは呼ばない。** 数えているのは投稿の枚数だけ */}
                    <SubHead id="rail-spots" title={isJa ? "撮影地から探す" : "By place"}
                             href={collectionIndexPath("location")} more={more} />
                    <ul className={`flex gap-3 overflow-x-auto no-scrollbar snap-x m-0 p-0 ${BLEED} lg:grid lg:grid-cols-4 lg:gap-4`} style={{ listStyle: "none" }}>
                        {spots.map((s) => {
                            const c = cover("location", s);
                            const line = placeLine(s.label, isJa);
                            return (
                                <li key={s.slug} className="shrink-0 w-[140px] lg:w-auto min-w-0 snap-start">
                                    <Link href={linkTo(photos, "location", s.slug)} prefetch={false}
                                          className="block rounded-xl text-white no-underline focus:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent"
                                          style={{ touchAction: "manipulation" }}>
                                        <span className="relative block overflow-hidden rounded-xl bg-surface-4" style={{ aspectRatio: "1 / 1" }}>
                                            {c && <Thumb photo={c} alt="" sizes="(min-width: 64rem) 143px, 140px" cellAspect={1} />}
                                        </span>
                                        {/* 見出しは具体的な部分だけ、地域は下の行（`placeParts`）。地域が長くても**枚数は切らない** */}
                                        <span className="block mt-2 font-serif font-bold wrap-anywhere" style={{ fontSize: "15px", lineHeight: "22px" }} title={s.label}>{placeParts(s.label).title}</span>
                                        <span className="flex text-text-3" style={{ fontSize: "12px", lineHeight: "16px" }}>
                                            {line && <span className="truncate min-w-0">{line}</span>}
                                            <span className={`shrink-0 tabular-nums${line ? " ml-1.5" : ""}`}>{countOf(s.count)}</span>
                                        </span>
                                    </Link>
                                </li>
                            );
                        })}
                    </ul>
                </section>
            )}

            {categories.length > 0 && (
                <section aria-labelledby="rail-categories" className="min-w-0">
                    <SubHead id="rail-categories" title={isJa ? "カテゴリから探す" : "By category"}
                             href={collectionIndexPath("category")} more={more} />
                    <ul className="flex justify-between lg:justify-start gap-2 lg:gap-6 m-0 p-0" style={{ listStyle: "none" }}>
                        {categories.map((c) => {
                            const cv = cover("category", c);
                            return (
                                <li key={c.slug} className="min-w-[64px] lg:w-[88px] lg:min-w-0">
                                    <Link href={linkTo(photos, "category", c.slug)} prefetch={false}
                                          className="flex flex-col items-center gap-2 text-center text-white no-underline rounded-xl focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent"
                                          style={{ touchAction: "manipulation" }}>
                                        <span className="relative block flex-shrink-0 rounded-full overflow-hidden bg-surface-4 w-[64px] lg:w-full aspect-square">
                                            {cv && <Thumb photo={cv} alt="" sizes="(min-width: 64rem) 88px, 64px" cellAspect={1} />}
                                        </span>
                                        <span style={{ fontSize: "13px", lineHeight: "18px" }}>{categoryDisplayMap[c.slug] ?? c.label}</span>
                                    </Link>
                                </li>
                            );
                        })}
                    </ul>
                </section>
            )}

            {/* 機材とタグは PC で 1:2 に並べる。機材は写真にしない（紐づく写真は「その機材で撮った1枚」で、機材の絵ではない） */}
            <div className="grid grid-cols-1 gap-6 lg:col-span-2 lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)] lg:gap-x-16 lg:items-start">
                {cameras.length > 0 && (
                    <section aria-labelledby="rail-cameras" className="min-w-0">
                        <SubHead id="rail-cameras" title={isJa ? "機材から探す" : "By camera"}
                                 href={collectionIndexPath("camera")} more={more} />
                        <ul className={CHIP_ROW} style={{ listStyle: "none" }}>
                            {cameras.map((c) => chip(c.slug, linkTo(photos, "camera", c.slug), c.label, c.count))}
                        </ul>
                    </section>
                )}
                {tags.length > 0 && (
                    <section aria-labelledby="rail-tags" className="min-w-0">
                        <SubHead id="rail-tags" title={isJa ? "タグから探す" : "By tag"} more={more} />
                        <ul className={CHIP_ROW} style={{ listStyle: "none" }}>
                            {tags.map((t) => chip(t.slug, collectionPath("tag", t.slug), `#${t.label.replace(/^#/, "")}`, t.count))}
                        </ul>
                    </section>
                )}
            </div>
            </div>
        </nav>
    );
}
