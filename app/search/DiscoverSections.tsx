"use client";

import React from "react";
import Link from "next/link";
import type { Photo } from "@/lib/data/photos";
import { collectEntries, collectionPath, collectionIndexPath, slugify, type CollectionEntry } from "@/lib/utils/collections";
import Thumb from "../components/Thumb";
import { PhotoZoomSource } from "../components/PhotoZoom";
import SharedSectionHead from "../components/SectionHead";
import { placeParts } from "@/lib/utils/placeParts";
import { CameraIcon } from "@heroicons/react/24/outline";
import { featuredGroups } from "@/lib/utils/featured";
import { colorShelves, gearShelves, COLOR_TEXT, GEAR_HINT, GEAR_TEXT } from "@/lib/utils/searchShelves";
import { photoAltText } from "@/lib/utils/photoAlt";
import { usePlaceTable } from "@/lib/hooks/usePlaceTable";
import { columnFrame } from "@/lib/utils/photoColumns";
import { rowsOf } from "@/lib/utils/photoRows";
import { ROUTES } from "@/lib/routes";
import { sortForCollection, type CollectionSort } from "@/lib/utils/photoOrder";

import GalleryGrid from "../components/GalleryGrid";
import SpacedParts from "../components/SpacedParts";
import CollectionSortChips from "../components/CollectionSortChips";
import SpotJumpBand, { JUMP_STICKY } from "../components/SpotJumpBand";
import { BLEED } from "../components/SpotList";
import { PICK_ROWS, SEARCH_ROWS, SEARCH_PLACE_SIZES } from "../components/gridSizes";

/**
 * 「さがす」の発見の面（最終版モックの中段・owner の指示書 7）。
 *
 * **実データが無い節は丸ごと出さない。** 指示書:「デザイン画像に描かれている
 * 架空の統計、写真件数、フォロワー数、人気順位、レビュー、評価…は、実際の
 * データが存在しない限り表示しないでください」「人気スポットは、実際の集計
 * データが存在する場合にのみ人気として表示してください」。
 *
 * だからモックの節のうち、ここで作るのは**数えられるものだけ**:
 *
 * | モックの節 | 実装 | 理由 |
 * |---|---|---|
 * | カテゴリの丸いチップ | ✅ そのカテゴリの最新の1枚を絵にする | `category` は実データにある |
 * | 撮影スポット | ✅ 撮影地を**枚数順**に（「人気」とは呼ばない） | 集計は枚数だけ。閲覧数も保存数も数えていない |
 * | 機材から探す | ✅ 広角・標準・望遠（iOS の `GearGroups`・実焦点距離で分ける。範囲を札に出して隠さない）＋機種別の索引（`/camera`） | 2026-10-31 束 1 S7: 以前は「35mm換算が無いので分けると嘘」として機種名だけだった。iOS 1.1.48 が範囲を明示して分けたので合わせた |
 * | 注目スポット・今週末に行きたい場所 | ❌ | 運営が選ぶ仕組みも、行きたい数の公開集計も無い |
 * | 色から探す | ✅ iOS の `ColorFamilies`（空・海…の 5 つ・外の景色の分類だけ）`searchShelves.ts` | |
 *
 * 数え方は**本体の関数をそのまま使う**（`collectEntries`）。撮影地の緩い一致
 * （「パリ」と「パリ, フランス」）もあちらが持っている——自前で数え直すと、
 * チップの数と飛んだ先の枚数が食い違う。
 */
type Props = {
    /** 絞り込み前の全写真（節は「いま何があるか」を出す面なので、絞り込みに連動させない） */
    photos: Photo[];
    locale: string;
    /** カテゴリのスラッグ → 表示名（`GalleryPageClient` が持っているものをそのまま） */
    categoryDisplayMap: Record<string, string>;
    /** 「今日の一問」（PC は撮影地の右の列に置く） */
    quiz?: React.ReactNode;
    /** 場所から探す、季節で探す、構図のガイド（`app/search/page.tsx` が描いて渡す） */
    places?: React.ReactNode;
    seasons?: React.ReactNode;
    composition?: React.ReactNode;
};

/** 撮影地の札の数（PC は4列2段） */
const SHOWN = 8;

/** `collectEntries` と同じ規則でスラッグにする（写真の生の値から） */
function slugOf(raw: string, type: "category" | "location"): string {
    return slugify(raw, type);
}

/** 行き先は集約ページ（検索に載せている面なので、内部リンクはそちらへ） */
function linkTo(type: "category" | "location" | "camera", slug: string): string {
    return collectionPath(type, slug);
}

/** その集約の代表写真（新しい順の先頭）。無ければ undefined */
function coverOf(photos: Photo[], match: (p: Photo) => boolean): Photo | undefined {
    return photos.find(match);
}

/**
 * 節の項目のリンク。**全部 `<Link>`。**
 *
 * 🔴 **以前はここだけ素の `<a>` にしていた。** `<Link>` で `/search?…` へ
 * 飛ぶとクエリが落ちて全件になっていたため（実測: `/search?category=landscape`
 * を直接ひらくと16枚・押すと `/search`・30枚）。
 *
 * 根っこは `useGallery` にあった——`history` の呼び出しを全部記録すると:
 *
 *     1889.6ms  pushState     /search?category=landscape   ← Next の <Link>
 *     1953.2ms  replaceState  /search                      ← useGallery が消す
 *
 * **URL は一度は正しくなっていた。** 消していたのは `urlFilters` の依存が
 * `[clientRender]` だけで、水和のときに一度読んだきり読み直さなかったから。
 * そちらを直した（`lib/hooks/useGallery.ts` の `subscribeToUrl`）ので、
 * 回避策は要らない。
 *
 * ⚠️ **戻したときの見張りは `useGallery` 側**（`urlFilters` が URL に追随する）。
 * ここを `<a>` に戻しても壊れはしないが、**押すたびに HTML を1本落とし直す**
 * （実測 gzip 15,477 B ／ `<Link>` の RSC の控えは 3,934 B）。
 */
function ItemLink({ href, className, style, children }: {
    href: string; className: string;
    style?: React.CSSProperties; children: React.ReactNode;
}) {
    return <Link href={href} prefetch={false} className={className} style={style}>{children}</Link>;
}

/**
 * 節の見出しと「すべて見る ›」。**`id` は見える `<h2>` に付ける。**
 *
 * 以前は `aria-labelledby` のために `sr-only` の `<h2>` を**同じ文字列で
 * もう1つ**置いていた。見た目は変わらないが、**読み上げでは同じ見出しが
 * 2回読まれる**（3節で6つ）。見える方に `id` を付ければ1つで足りる。
 *
 * 🔴 **「すべて見る ›」は一度 枠ごと落としてから、行き先を作って戻した。**
 *
 * 落とした理由: `href` を受け取る形で書いてあったのに、**3か所の呼び出しが
 * どれも渡していない**＝一度も描かれたことが無かった（実ビルドの
 * `out/search.html` に「すべて見る」は0件）。
 *
 * 戻した理由（2026-09-22・実ビルド151 HTML で数えた）:
 *
 *     トップ → /category/*   0本      トップ → /tag/*  49本
 *     トップ → /location/*   0本      （写真カードのタグのチップ）
 *     トップ → /camera/*     0本
 *
 * 柱の項目は owner の指示で `/search?…` を向いていて、その `/search` は
 * **`robots.txt` で `Disallow`**＝検索エンジンから見ると行き止まり。
 * つまり**トップは集約ページへリンクを1本も渡していなかった**。
 *
 * ⚠️ **枠だけ置かない**（落としたときと同じ形に戻さない）。行き先は
 * `collectionIndexPath` が返す**実在する索引ページ**（`app/category/page.tsx`
 * ほか）で、そこは `collectEntries` の全件を並べる＝「すべて見る」が本当。
 * 見張りは `DiscoverSections.test.tsx` の「見出しから索引ページへ行ける」。
 */
function SectionHead(props: { id: string; eyebrow: string; title: string; href?: string; moreLabel?: string }) {
    // 形はホームの「おすすめ」と共通の部品（`app/components/SectionHead.tsx`）
    return <SharedSectionHead {...props} testId="discover-section-head" className={HEAD} />;
}

/** 節の見出しの下（板 `.sec-head` の 16） */
const HEAD = "mb-4";

/** 開いた色か機材の棚（iOS の `CollectionPhotosScreen` の頭）: 眉 → 題 → 枚数と分け方 → 一言 → 並べ替え → 写真 */
function OpenShelf({ order, eyebrow, title, note, hint, photos, isJa, categoryDisplayMap, onOpenPhoto }: {
    /** スマホで、押した区画のすぐ下に置く並び */
    order: "order-6" | "order-7";
    eyebrow: string; title: string; note: string; hint?: string; photos: Photo[]; isJa: boolean;
    categoryDisplayMap: Record<string, string>; onOpenPhoto?: (photoId: string) => boolean;
}) {
    const [sort, setSort] = React.useState<CollectionSort>("popular");
    const sorted = React.useMemo(() => sortForCollection(photos, sort), [photos, sort]);
    const n = photos.length;
    return (
        <section aria-labelledby="discover-shelf" data-testid="discover-open-shelf"
                 className={`${order} max-lg:-mt-5 pt-4 border-t border-line lg:order-4 lg:col-span-3 lg:mt-8 lg:pt-6`}>
            <p aria-hidden="true" className="m-0 eyebrow text-accent">{eyebrow}</p>
            <h3 id="discover-shelf" className="m-0 mt-1.5 font-serif font-bold" style={{ fontSize: "22px", lineHeight: "28px" }}>{title}</h3>
            <p className="m-0 mt-1 text-text-2 tabular-nums" style={{ fontSize: "13px", lineHeight: "18px" }}>
                <SpacedParts parts={[isJa ? `${n}枚` : `${n} photo${n === 1 ? "" : "s"}`, note]} />
            </p>
            {hint && <p className="m-0 text-text-2" style={{ fontSize: "13px", lineHeight: "18px" }}>{hint}</p>}
            {n > 1 && <CollectionSortChips sort={sort} onSort={setSort} en={!isJa} testId="discover-shelf-sort" className="mt-3" />}
            <div className="mt-4">
                <GalleryGrid photos={sorted} locale={isJa ? "ja" : "en"} categoryDisplayMap={categoryDisplayMap} priorityCount={4}
                             onOpenPhoto={onOpenPhoto} rows={SEARCH_ROWS} captions={false} />
            </div>
        </section>
    );
}

/**
 * **「探す」の、何も探していない間の面**（段の順は iOS の `SearchScope`）。
 *
 *     スマホ  場所 → 季節 → 今日の一問 → 撮影地（横に送る）→ おすすめ → 色 → 機材 → 構図
 *     PC      場所（6列）／ 撮影地（4列2段）と今日の一問 ／ 季節、色、機材の3列 ／ おすすめ（8列）／ 構図
 *
 * - 頭は段へ飛ぶチップの1列（`SpotJumpBand`）。出している段だけ。1つなら出さない
 * - 場所、季節、構図は `app/search/page.tsx` が描いて渡す（ホームの JS を太らせない）
 * - 撮影地: 写真の多い順（「人気」とは呼ばない）。名前は写真の下。国だけの札は出さない
 * - 色と機材: 押すと、その写真を**押した区画のすぐ下**（PC は3列の下に全幅）に開く。どちらか1つだけ開き、押し直すと閉じる
 *
 * 並べ替えは CSS だけ（`order-*`）。スマホでは中の箱を `contents` にして1列に並べる。木は1つで、同じ節を2度描かない
 */
export default function DiscoverSections({ photos, locale, categoryDisplayMap, onOpenPhoto, quiz, places, seasons, composition }: Props & {
    /** 静的ページの無い新着写真をその場で開く（下の格子と同じもの） */
    onOpenPhoto?: (photoId: string) => boolean;
}) {
    const placeTable = usePlaceTable();
    const isJa = locale !== "en";
    const row = `flex gap-3 overflow-x-auto no-scrollbar m-0 ${BLEED} lg:grid`;

    // 撮影地: 枚数の多い順（数え方は集約ページと同じ `collectEntries`）。**国だけの撮影地は出さない**（iOS の `spotName`）
    const spots = React.useMemo(
        () => {
            // **同じ名前の札は1枚にまとめる**（iOS の `popularSpots`・「パリ」と「パリ, フランス」を2枚の「パリ」にしない）。
            // 先に来た（枚数の多い）方の行き先を使う
            const seen = new Set<string>();
            return collectEntries(photos, "location")
                .filter((e) => placeParts(e.label).kind !== "country")
                .filter((e) => {
                    const key = placeParts(e.label).title.normalize("NFKC").toLowerCase().replace(/\s+/g, "");
                    if (seen.has(key)) return false;
                    seen.add(key);
                    return true;
                })
                .slice(0, SHOWN);
        },
        // `placeTable`: 海外の表が後から届いたら、名前の切り分けをやり直す
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [photos, placeTable],
    );
    const featured = React.useMemo(() => featuredGroups(photos, categoryDisplayMap)[0] ?? null, [photos, categoryDisplayMap]);
    const picks = React.useMemo(() => {
        const list = featured?.photos ?? [];
        const frames = list.map((p) => columnFrame(p));
        const placed = rowsOf(frames.map((x) => x.frame), PICK_ROWS);
        return list.map((photo, i) => {
            const frame = Number(frames[i].frame.toFixed(4));
            const { "--l": l, "--lr": lr } = placed[i].style as Record<string, string>;
            const style = { "--f": frame, "--l": l, ...(lr ? { "--lr": lr } : {}) } as React.CSSProperties;
            // 1023px までは高さ 160 の帯、その先は段（`PICK_ROWS`）
            return { photo, frame, exact: frames[i].exact, style, sizes: `(max-width:63.99rem) ${Math.round(160 * frame)}px, ${placed[i].sizes}` };
        });
    }, [featured]);
    const colors = React.useMemo(() => colorShelves(photos), [photos]);
    const gear = React.useMemo(() => gearShelves(photos), [photos]);
    const [open, setOpen] = React.useState<string | null>(null);

    const coverFor = React.useCallback((entry: CollectionEntry) =>
        coverOf(photos, (p) => {
            if (typeof p.location !== "string" || !p.location) return false;
            return collectionPath("location", entry.slug) === collectionPath("location", slugOf(p.location, "location"));
        }), [photos]);

    const openColor = open?.startsWith("color:") ? colors.find((c) => `color:${c.family}` === open) : undefined;
    const openGear = open?.startsWith("gear:") ? gear.find((g) => `gear:${g.group}` === open) : undefined;
    const FOCUS = "focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent";

    const jumps = [
        ...(places ? [{ id: "discover-places", label: isJa ? "場所" : "Places" }] : []),
        ...(seasons ? [{ id: "discover-seasons", label: isJa ? "季節" : "Season" }] : []),
        ...(colors.length > 0 ? [{ id: "discover-colors", label: isJa ? "色" : "Colors" }] : []),
        ...(gear.length > 0 ? [{ id: "discover-gear", label: isJa ? "機材" : "Gear" }] : []),
        ...(composition ? [{ id: "discover-composition", label: isJa ? "構図" : "Composition" }] : []),
    ];

    return (
        <div className="mt-3 lg:mt-6" data-testid="discover-sections">
            {jumps.length > 1 && <SpotJumpBand items={jumps} label={isJa ? "探し方" : "Browse by"} testId="search-jump" className={JUMP_STICKY} />}
            {/* 飛んだ先の見出しが、上の帯とチップに隠れない（眉のぶんも足す） */}
            <div className="mt-5 lg:mt-8 flex flex-col gap-10 lg:gap-16 [&_h2]:scroll-mt-[calc(var(--header-h)+92px)] lg:[&_h2]:scroll-mt-[calc(var(--header-h)+44px)]">
            {places && <div className="order-1">{places}</div>}
            <div className={`contents ${spots.length > 0 ? "lg:order-2 lg:grid lg:gap-12 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)] lg:items-start" : "lg:order-2 lg:block"}`}>
                {quiz && <div className={`order-3 ${spots.length > 0 ? "lg:order-2" : "lg:max-w-[357px]"}`} data-testid="search-quiz-row">{quiz}</div>}
                {spots.length > 0 && (
                    <section aria-labelledby="discover-spots" className="min-w-0 order-4 lg:order-1">
                        {/* **「人気」とは呼ばない。** 数えているのは投稿の枚数だけで、閲覧数も保存数も持っていない（指示書 7） */}
                        <SectionHead id="discover-spots" eyebrow={isJa ? "撮影地" : "Places"} title={isJa ? "写真の多い撮影地" : "Places with the most photos"}
                                     href={ROUTES.MAP} moreLabel={isJa ? "地図で見る" : "View on map"} />
                        <ul className={`${row} lg:grid-cols-4 lg:gap-x-3 lg:gap-y-5`} style={{ listStyle: "none" }}>
                            {spots.map((s) => {
                                const cover = coverFor(s);
                                return (
                                    <li key={s.slug} className="flex-none w-[156px] lg:w-auto min-w-0">
                                        <ItemLink href={linkTo("location", s.slug)} className={`block rounded-xl text-white no-underline ${FOCUS}`} style={{ touchAction: "manipulation" }}>
                                            <span className="relative block aspect-[3/2] rounded-xl overflow-hidden bg-surface-4" data-testid="place-photo">
                                                {cover && <Thumb photo={cover} alt="" sizes={SEARCH_PLACE_SIZES} cellAspect={3 / 2} />}
                                            </span>
                                            <span className="block mt-2 font-serif font-bold wrap-anywhere" title={s.label} style={{ fontSize: "17px", lineHeight: "24px" }}>
                                                {placeParts(s.label).title}
                                            </span>
                                        </ItemLink>
                                    </li>
                                );
                            })}
                        </ul>
                    </section>
                )}
            </div>

            <div className="contents lg:order-3 lg:grid lg:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)_minmax(0,1fr)] lg:gap-x-10 lg:items-start">
                {seasons && <div className="order-2 lg:order-1 min-w-0">{seasons}</div>}

                {featured && (
                    <section aria-labelledby="discover-picks" className="order-5 lg:col-span-3 lg:mt-16 min-w-0">
                        <SectionHead id="discover-picks" eyebrow={featured.label} title={isJa ? "おすすめ" : "Picks"}
                                     href={linkTo("category", featured.slug)} moreLabel={isJa ? "すべて見る" : "See all"} />
                        {/* 写真は切らない。スマホは高さ 160 でそろえて横に送り、PC は段に組む */}
                        <ul className={`flex items-start gap-3 overflow-x-auto no-scrollbar m-0 ${BLEED} lg:flex-wrap`} style={{ listStyle: "none" }} data-testid="discover-picks">
                            {picks.map(({ photo: p, frame, exact, style, sizes }) => (
                                <li key={p.id} className="flex-none w-[calc(160px*var(--f))] lg:w-(--l) lg:mr-[var(--lr,0px)]" style={style}>
                                    <ItemLink href={ROUTES.PHOTO(p.id)} className={`relative block rounded-xl overflow-hidden bg-surface-4 ${FOCUS}`} style={{ aspectRatio: String(frame), touchAction: "manipulation" }}>
                                        <PhotoZoomSource photoId={p.id}>
                                            <Thumb photo={p} alt={photoAltText(p, isJa ? "ja" : "en")} sizes={sizes} cellAspect={exact ? frame : undefined} className={exact ? "" : "object-contain!"} />
                                        </PhotoZoomSource>
                                    </ItemLink>
                                </li>
                            ))}
                        </ul>
                    </section>
                )}

                {colors.length > 0 && (
                    <section aria-labelledby="discover-colors" className="order-6 lg:order-2">
                        <SectionHead id="discover-colors" eyebrow={isJa ? "色" : "Colors"} title={isJa ? "色から探す" : "Browse by color"} />
                        {/* 5 等分の位置に左から詰める（色が 3 つでも丸が左右に離れて浮かない・iOS #419 ③） */}
                        <ul className="grid grid-cols-5 gap-1 lg:gap-3 m-0 p-0" style={{ listStyle: "none" }} data-testid="discover-colors">
                            {colors.map((c) => {
                                const key = `color:${c.family}`;
                                const on = open === key;
                                const t = COLOR_TEXT[c.family];
                                return (
                                    <li key={c.family} className="min-w-0">
                                        <button type="button" onClick={() => setOpen(on ? null : key)} aria-pressed={on}
                                                aria-label={isJa ? `${t.label.ja}（${t.note.ja}）、${c.count}枚` : `${t.label.en} (${t.note.en}), ${c.count} photos`}
                                                className={`flex flex-col items-center gap-2 w-full pt-1 rounded-xl ${FOCUS}`}
                                                style={{ touchAction: "manipulation" }}>
                                            <span className={`relative block w-full max-w-[64px] aspect-square rounded-full overflow-hidden bg-surface-4 ${on ? "ring-2 ring-accent ring-offset-2 ring-offset-bg" : ""}`}>
                                                <Thumb photo={c.photos[0]} alt="" sizes="64px" cellAspect={1} />
                                            </span>
                                            <span aria-hidden="true" className="block text-center">
                                                <span className={`block font-semibold ${on ? "text-accent" : "text-white"}`} style={{ fontSize: "13px", lineHeight: "18px" }}>{isJa ? t.label.ja : t.label.en}</span>
                                                <span className="block text-text-3" style={{ fontSize: "12px", lineHeight: "16px" }}>{isJa ? t.note.ja : t.note.en}</span>
                                            </span>
                                        </button>
                                    </li>
                                );
                            })}
                        </ul>
                    </section>
                )}
                {openColor && (
                    <OpenShelf key={open} order="order-6" eyebrow={isJa ? "色" : "Colors"}
                               title={isJa ? COLOR_TEXT[openColor.family].note.ja : COLOR_TEXT[openColor.family].note.en}
                               note={isJa ? COLOR_TEXT[openColor.family].label.ja : COLOR_TEXT[openColor.family].label.en}
                               photos={openColor.photos} isJa={isJa} categoryDisplayMap={categoryDisplayMap} onOpenPhoto={onOpenPhoto} />
                )}

                {gear.length > 0 && (
                    <section aria-labelledby="discover-gear" className="order-7 lg:order-3">
                        {/* 機種名で探す（`/camera/*`）は索引へ（Web だけ・内部リンク） */}
                        <SectionHead id="discover-gear" eyebrow={isJa ? "機材" : "Gear"} title={isJa ? "機材から探す" : "Browse by gear"}
                                     href={collectionIndexPath("camera")} moreLabel={isJa ? "機種で見る" : "By camera"} />
                        <ul className="grid grid-cols-3 gap-2 m-0 p-0" style={{ listStyle: "none" }} data-testid="discover-gear">
                            {gear.map((g) => {
                                const key = `gear:${g.group}`;
                                const on = open === key;
                                const t = GEAR_TEXT[g.group];
                                return (
                                    <li key={g.group} className="flex min-w-0">
                                        <button type="button" onClick={() => setOpen(on ? null : key)} aria-pressed={on}
                                                aria-label={isJa ? `${t.label.ja} ${t.range.ja}` : `${t.label.en} ${t.range.en}`}
                                                className={`w-full min-h-[96px] flex flex-col items-start gap-1 rounded-xl p-3 text-left bg-surface ring-1 ring-inset hover:bg-surface-2 transition-colors focus:outline-hidden focus-visible:ring-2 ${on ? "ring-accent focus-visible:ring-accent-strong" : "ring-line focus-visible:ring-accent"}`}
                                                style={{ touchAction: "manipulation" }}>
                                            <CameraIcon aria-hidden="true" className={on ? "text-accent" : "text-text-2"} style={{ width: 20, height: 20, strokeWidth: 1.6 }} />
                                            <span aria-hidden="true" className="block mt-1 text-white" style={{ fontSize: "15px", lineHeight: "22px" }}>{isJa ? t.label.ja : t.label.en}</span>
                                            <span aria-hidden="true" className="block text-text-3 tabular-nums" style={{ fontSize: "12px", lineHeight: "16px" }}>{isJa ? t.range.ja : t.range.en}</span>
                                        </button>
                                    </li>
                                );
                            })}
                        </ul>
                    </section>
                )}
                {openGear && (
                    <OpenShelf key={open} order="order-7" eyebrow={isJa ? "機材" : "Gear"}
                               title={isJa ? GEAR_TEXT[openGear.group].label.ja : GEAR_TEXT[openGear.group].label.en}
                               note={isJa ? `焦点距離 ${GEAR_TEXT[openGear.group].range.ja}` : GEAR_TEXT[openGear.group].range.en}
                               hint={isJa ? GEAR_HINT[openGear.group].ja : GEAR_HINT[openGear.group].en}
                               photos={openGear.photos} isJa={isJa} categoryDisplayMap={categoryDisplayMap} onOpenPhoto={onOpenPhoto} />
                )}
            </div>
            {composition && <div className="order-8 lg:order-4 min-w-0">{composition}</div>}
            </div>
        </div>
    );
}
