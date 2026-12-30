// app/components/CollectionIndexPage.tsx（サーバーコンポーネント）
// 種別ごとの**索引ページ**（`/category` `/location` `/camera`）。
// 中身はエントリの一覧だけ。写真のある札（地域、カテゴリ、カメラ）と行（場所）に並べる。

import { notFound } from "next/navigation";
import { loadAllPhotos } from "@/lib/server/photos";
import {
    collectEntries,
    collectionPath,
    collectionIndexPath,
    collectionIndexCopy,
    photosInCollection,
    categoryDisplayName,
    type CollectionType,
} from "@/lib/utils/collections";
import { dedupeCameraName } from "@/lib/utils/cameraName";
import { placeListParts } from "@/lib/utils/placeParts";
import { slimForCover } from "@/lib/utils/related";
import { siteConfig, generateBreadcrumbStructuredData } from "@/lib/utils/seo";
import type { Photo } from "@/lib/data/photos";
import { CollectionCrumbs } from "./CollectionHead";
import { HeadCount, Lang } from "./SpotList";
import { PhotoCard, PlaceLine } from "./PlaceLine";
import SectionHead from "./SectionHead";
import { SPOT_H1, SPOT_MAIN } from "./spotListShape";
import { COLLECTION_EYEBROW, COLLECTION_INDEX_EN, INDEX_CARD_GRID, INDEX_CARD_SIZES } from "./collectionShape";

const jsonLd = (data: unknown) => JSON.stringify(data).replace(/</g, "\\u003c").replace(/>/g, "\\u003e");

/**
 * 🔴 **「すべて見る」の行き先そのもの。**
 *
 * 2026-09-22 に実ビルド（151 HTML）で数えた:
 *
 *     トップ → /category/*   0本
 *     トップ → /location/*   0本
 *     トップ → /camera/*     0本
 *     トップ → /tag/*       49本（写真カードのタグのチップ）
 *
 * ホームの柱は owner の指示で `/search?…` を向いていて、その `/search` は
 * **`robots.txt` で `Disallow`**——検索エンジンから見ると行き止まりなので、
 * 柱はリンクを1本も渡していない。
 *
 * ⚠️ **集約ページが孤立していたわけではない**（同じ実測で、noindex でない
 * 60ページのうち `/category/*` へ37・`/location/*` へ22・`/camera/*` へ34 が
 * 張っている＝主に写真ページから。トップから2クリックでは届く）。
 * 足りなかったのは**トップからの1本**と、「すべて見る」の行き先。
 *
 * **枠だけ置かない。** この索引は `collectEntries` が返すものを全部並べる
 * ので、「すべて見る」という言葉が実際に正しい。エントリが0件なら
 * `notFound()`（空の索引を置かない）。
 */
export default async function CollectionIndexPage({ type }: { type: CollectionType }) {
    const photos = await loadAllPhotos();
    const entries = collectEntries(photos, type);
    if (entries.length === 0) notFound();

    const { heading, description, breadcrumb } = collectionIndexCopy(type, entries.length);
    const pageUrl = `${siteConfig.url}${collectionIndexPath(type)}`;

    const breadcrumbData = generateBreadcrumbStructuredData([
        { name: "ホーム", url: siteConfig.url },
        { name: breadcrumb, url: pageUrl },
    ]);

    /**
     * 見せる名前。**集約ページの見出しと同じ規則で出す**
     * （カテゴリは英語スラッグの日本語名、カメラは二重のメーカー名を畳む）
     * ——ここだけ別の名前にすると、押した先の題と食い違う。
     */
    const labelOf = (slug: string, label: string): string =>
        type === "category" ? (categoryDisplayName(slug) ?? label)
            : type === "camera" ? (dedupeCameraName(label) ?? label)
                : label;

    /** その項目の1枚目（一覧の順＝新しい順）。札と行の写真に使う分だけ渡す */
    const coverOf = (slug: string, row = false): Photo | null => {
        const first = photosInCollection(photos, type, slug)[0];
        return first ? slimForCover(first, row) : null;
    };

    return (
        <>
            <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLd(breadcrumbData) }} />
            <main className={SPOT_MAIN}>
                <CollectionCrumbs items={[{ href: "/", name: "ホーム", nameEn: "Home" }]} current={breadcrumb} currentEn={COLLECTION_INDEX_EN[type]} />
                <p aria-hidden="true" className="m-0 mt-1 eyebrow text-accent lg:mt-3"><Lang {...COLLECTION_EYEBROW[type]} /></p>
                <h1 className={`${SPOT_H1} mt-2 lg:mt-3`}>{heading}</h1>
                <p className="m-0 mt-2 max-w-[40rem] text-base text-text-2 lg:mt-3">{description}</p>

                {/* **全部並べる**（`collectEntries` の順＝枚数の多い順）。
                    枚数を添えるのは、押す前にどれが厚いページか分かるようにするため */}
                {type === "location" ? (
                    <LocationGroups entries={entries} coverOf={coverOf} />
                ) : (
                    <ul className={`${INDEX_CARD_GRID} mt-8 lg:mt-12`} style={{ listStyle: "none" }}>
                        {entries.map((e, i) => (
                            <li key={e.slug} className="min-w-0">
                                <PhotoCard href={collectionPath(type, e.slug)} photo={coverOf(e.slug)} sizes={INDEX_CARD_SIZES} priority={i < 2}
                                           name={type === "tag" ? `#${labelOf(e.slug, e.label)}` : labelOf(e.slug, e.label)}
                                           sub={<PhotoCount n={e.count} />} />
                            </li>
                        ))}
                    </ul>
                )}
            </main>
        </>
    );
}

function PhotoCount({ n }: { n: number }) {
    return <Lang ja={`${n}枚`} en={n === 1 ? "1 photo" : `${n} photos`} />;
}

/**
 * **撮影地の索引は「地域」と「場所」に分けて並べる**（2026-09-30 のレビュー: 「フランス」
 * 「パリ」「フランス ヴェルサイユ」が同じ一覧に並び、地域の写真の束と具体的な撮影地の
 * 違いが伝わらない・長い住所がそのまま見出しになる）。写真の多い地域が先（2026-12-26 の板）。
 *
 * 見出しは具体的な部分だけ（`placeListParts`）、地域は小さく添える。郵便番号、番地、道路名は出さない。
 * **行き先は元の文字列のスラッグのまま**（`collectionPath`）——共有 URL・保存済みの場所は変わらない。
 * 分け方は文字列からの推定なので、「場所」を公式の撮影スポットとは名乗らない。
 */
function LocationGroups({ entries, coverOf }: { entries: { slug: string; label: string; count: number }[]; coverOf: (slug: string, row?: boolean) => Photo | null }) {
    const rows = entries.map((e) => ({ ...e, parts: placeListParts(e.label) }));
    const areas = rows.filter((r) => r.parts.kind !== "place");
    const places = rows.filter((r) => r.parts.kind === "place");
    const count = (n: number) => <HeadCount><Lang ja={`${n}か所`} en={n === 1 ? "1 place" : `${n} places`} /></HeadCount>;
    return (
        <>
            {areas.length > 0 && (
                <section aria-labelledby="loc-areas" className="mt-8 lg:mt-12">
                    <SectionHead id="loc-areas" className="mb-2" eyebrow={<Lang ja="地域" en="AREAS" />}
                                 title={<><Lang ja="国や地域から探す" en="Browse by country or area" />{count(areas.length)}</>} />
                    <p className="m-0 mb-4 text-sm text-text-2">
                        <Lang ja="国、都道府県、市区町村の名前で集めた写真（その地域の中のいろいろな場所を含みます）"
                              en="Photos grouped by country, prefecture or city, including many places within each area." />
                    </p>
                    <ul className={INDEX_CARD_GRID} style={{ listStyle: "none" }}>
                        {areas.map((e, i) => (
                            <li key={e.slug} className="min-w-0">
                                <PhotoCard href={collectionPath("location", e.slug)} photo={coverOf(e.slug)} sizes={INDEX_CARD_SIZES} priority={i < 2}
                                           name={e.parts.title} fullName={e.label}
                                           sub={<>{e.parts.context && <span className="mr-3">{e.parts.context}</span>}<PhotoCount n={e.count} /></>} />
                            </li>
                        ))}
                    </ul>
                </section>
            )}
            {places.length > 0 && (
                <section aria-labelledby="loc-places" className="mt-10 lg:mt-16">
                    <SectionHead id="loc-places" className="mb-2" eyebrow={<Lang ja="場所" en="PLACES" />}
                                 title={<><Lang ja="場所の名前から探す" en="Browse by place name" />{count(places.length)}</>} />
                    <p className="m-0 mb-2 text-sm text-text-2"><Lang ja="撮影した場所の名前で集めた写真" en="Photos grouped by the name of the place." /></p>
                    <ul className="m-0 p-0 lg:grid lg:grid-cols-2 lg:gap-x-10 xl:grid-cols-3" style={{ listStyle: "none" }}>
                        {places.map((e) => (
                            <PlaceLine key={e.slug} href={collectionPath("location", e.slug)} photo={coverOf(e.slug, true)}
                                       name={e.parts.title} area={e.parts.context} fullName={e.label} value={<PhotoCount n={e.count} />} />
                        ))}
                    </ul>
                </section>
            )}
        </>
    );
}
