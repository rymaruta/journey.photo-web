import React from "react";
import Link from "next/link";
import { EmptyState } from "./StateViews";
import type { Photo, Locale } from "@/lib/data/photos";
import { getLabels } from "../i18n/labels";
import { useFavorites } from "../../lib/hooks/useFavorites";
import { useLocalFavoritesShown } from "../../lib/hooks/useLocalFavoritesShown";
import { HeartIcon } from "@heroicons/react/24/solid";
import { HeartIcon as HeartOutlineIcon, Square2StackIcon } from "@heroicons/react/24/outline";
import { photoHref } from "../../lib/utils/photoKind";
import Thumb from "./Thumb";
import { PhotoZoomSource } from "./PhotoZoom";
import { photoAltText } from "../../lib/utils/photoAlt";
import { usePlaceTable } from "../../lib/hooks/usePlaceTable";
import { photoOwnTitle } from "../../lib/utils/photoTitle";
import { editorialLargeIndexes, shortPlace } from "../../lib/utils/editorialLayout";
import { categoryLabel as categoryNameOf } from "../../lib/utils/collections";

type Props = {
    photos: Photo[];
    locale: Locale;
    categoryDisplayMap?: Record<string, string>;
    /**
     * 静的ページの無い新着写真をその場でモーダル表示できる画面（ホーム）が渡す。
     * 渡されていれば、/?photo=<id> への遷移ではなく直接モーダルを開く。
     */
    onOpenPhoto?: (photoId: string) => boolean;
    /**
     * **静的ページのある写真も、その場で開く**（既定は false）。
     * `<Link href="/photo/<id>">` はそのまま残る（内部リンクを消さない）。変えるのは「押したときに遷移を止めるか」だけ
     */
    openInPlace?: boolean;
    /**
     * **先に読む枚数**（既定 8）。この格子が画面の最初のものでない画面は小さくする
     * ——画面に出ていない写真が、LCP の1枚と帯域を奪い合う
     */
    priorityCount?: number;
    /**
     * **「さがす」の写真の札**（iOS の `SearchGrid`・2026-10-31 束 1 S9）: 縦 3:4・角 14・隙間 10。
     * 題・撮影地の帯はそのまま。既定（4:3・角なし・隙間 4/6）は他の画面の形
     */
    searchTiles?: boolean;
    /**
     * `<picture>` の `sizes`。**画面の容器ごとに違うので呼ぶ側が必ず渡す。既定値は置かない**
     * ——容器の違う画面で黙って間違った値が使われる
     */
    sizes: string;
    /** 列数のクラス。⚠️ **`sizes` と必ず対で変える**（申告と実寸がずれると、違う候補を落とす・`gridSizes.ts`） */
    columnsClassName?: string;
    /**
     * **並べ方**。`grid` は 4:3 の格子。`editorial` は iOS の `PhotoGrid`（板 12）と同じ
     * **大きく1枚（16:10）→ 2枚（1:1）→ 2枚**で、768px 以上は4列・大きい1枚は 2×2。
     * `editorial` では `columnsClassName` は読まない。`sizes` は2枚の段の1枚、`heroSizes` は大きい1枚
     */
    layout?: "grid" | "editorial";
    /** `editorial` の大きい1枚の `sizes`（`layout="editorial"` のときは必ず渡す） */
    heroSizes?: string;
};

/**
 * 大きい1枚の形。スマホは 16:10、768px 以上は 2×2 のマスを**正方形**で取る
 * （隣の段に高さを任せると、隣に段が無い並びで高さがほぼ 0 になる）
 */
export const HERO_ASPECT = "aspect-[16/10] md:aspect-square";
/**
 * `Thumb` に渡すマスの比。スマホ 16:10 と PC 1:1 の2つあるので、**画素がより要る方（1:1）**で申告する
 * （横長の写真は正方形のマスの方が高さで決まり、大きい候補が要る。16:10 で申告すると PC で粗い候補を選ぶ）
 */
const HERO_CELL_ASPECT = 1;

/** iOS の `PhotoGrid` の隙間（段どうし・段の中）と札の角 */
const EDITORIAL_GAP = 10;
const EDITORIAL_RADIUS = 18;


/**
 * 最初に描く枚数と、下端に近づいたときに足す枚数。全部を一度に DOM へ置くと、中位のスマホで
 * 1,000枚なら約3秒何も反応しない。重いのは DOM を作ることなので、`content-visibility` ではなく**作らない**。
 * 60 はどの幅でも数画面ぶん
 */
export const GRID_INITIAL_VISIBLE = 60;
export const GRID_STEP = 60;

export default function GalleryGrid({
    photos,
    locale,
    categoryDisplayMap = {},
    onOpenPhoto,
    openInPlace = false,
    priorityCount = 8,
    sizes,
    // 既定は `GRID_SIZES_5XL` / `GRID_SIZES_6XL` が前提にしている列数
    columnsClassName = "grid-cols-2 sm:grid-cols-3 lg:grid-cols-4",
    layout = "grid",
    heroSizes,
    searchTiles = false,
}: Props) {
    usePlaceTable();
    const labels = React.useMemo(() => getLabels(locale), [locale]);
    const emptyMessage = labels.gallery?.emptyMessage ?? (locale === "en" ? "No photos found." : "該当する写真がありません。");
    const total = photos?.length ?? 0;
    const [visible, setVisible] = React.useState(GRID_INITIAL_VISIBLE);
    const sentinelRef = React.useRef<HTMLDivElement>(null);

    // **絞り込みが変わったら最初から。** 深くスクロールしてから絞り込むと、
    // 数件しかないのに何百枚ぶんの枠が残る
    React.useEffect(() => { setVisible(GRID_INITIAL_VISIBLE); }, [photos]);

    React.useEffect(() => {
        if (visible >= total) return;
        // 監視できない環境（古いブラウザ・jsdom）では全部出す。
        // **出さない方に倒すと、その環境では写真が60枚で打ち切られる**
        if (typeof IntersectionObserver === "undefined") { setVisible(total); return; }
        const el = sentinelRef.current;
        if (!el) return;
        // 下端に着く前に足す（800px ＝ スマホで約1画面ぶん手前）
        const io = new IntersectionObserver((entries) => {
            if (entries.some((e) => e.isIntersecting)) setVisible((v) => Math.min(v + GRID_STEP, total));
        }, { rootMargin: "800px 0px" });
        io.observe(el);
        // **`visible` を依存に入れて作り直す。** 足したあとも番兵が画面に
        // 入ったままだと、交差の状態が変わらないので二度と呼ばれない（＝止まる）
        return () => io.disconnect();
    }, [visible, total]);

    if (!photos || photos.length === 0) {
        // 空は共通の形（`StateViews`・iOS の `EmptyState`）
        return <EmptyState message={emptyMessage} testId="grid-empty" />;
    }

    const shown = photos.slice(0, visible);
    const editorial = layout === "editorial";
    // 大きく出す番号（並び全体で数える＝続きを読み込んでもリズムが崩れない）
    const large = editorial ? editorialLargeIndexes(shown) : null;

    return (
        <>
        {/* 写真同士は少し余白を空けて呼吸させる（ユーザー好みで gap-0 から変更）。
            `editorial` は iOS の `PhotoGrid`: 端の余白 10（本文の 16 から 6 戻す）・隙間 10。
            768px 以上は4列で、大きい1枚（2×2）の右に2枚の段を2つ詰める（`grid-flow-dense`）。
            「さがす」（`searchTiles`）は隙間 10 の格子（束 1 S9） */}
        <div
            className={editorial
                ? "grid grid-cols-2 md:grid-cols-4 md:grid-flow-dense -mx-[6px] md:mx-0"
                : `grid ${columnsClassName} ${searchTiles ? "gap-2.5" : "gap-1 sm:gap-1.5"}`}
            style={editorial ? { gap: EDITORIAL_GAP } : undefined}
            data-layout={layout}
            data-tiles={searchTiles ? "search" : undefined}
        >
            {shown.map((p, idx) => {
                // 題が無ければ空。サーバーが入れていた「無題」も題として扱わない（`photoTitle.ts`）
                // 言語ごとに「無題」を落とす（`photoOwnTitle`。写真ページの h1 と同じ判定）
                const localizedTitle = photoOwnTitle(p, locale);
                // alt の組み方は `photoAlt.ts` に1本化した。**ここだけに入っていて
                // 写真ページ本体・モーダル・OGP に無かった**ので、効かせたい1枚
                // （画像検索が見る本体画像）にだけ効いていなかった
                const localizedAlt = photoAltText(p, locale);
                const placeholderColor = p.dominantColor ?? "var(--color-surface)";
                const objectPosition =
                    p.focalPoint ? `${Math.round(p.focalPoint.x * 100)}% ${Math.round(p.focalPoint.y * 100)}%` : undefined;

                return (
                    <GalleryItem
                        key={p.id}
                        photo={p}
                        index={idx}
                        localizedTitle={localizedTitle}
                        localizedAlt={localizedAlt}
                        placeholderColor={placeholderColor}
                        objectPosition={objectPosition}
                        categoryDisplayMap={categoryDisplayMap}
                        onOpenPhoto={onOpenPhoto}
                        openInPlace={openInPlace}
                        priorityCount={priorityCount}
                        sizes={large?.has(idx) ? (heroSizes ?? sizes) : sizes}
                        searchTiles={searchTiles}
                        tile={large ? (large.has(idx) ? "hero" : "pair") : "grid"}
                        lead={editorial && idx === 0}
                        locale={locale}
                    />
                );
            })}
        </div>
        {/* 続きを読み込む番兵。**見た目は何も足さない**——下まで送ると
            勝手に増える（ボタンを置くとデザインの追加になる） */}
        {visible < total && <div ref={sentinelRef} data-testid="gallery-sentinel" aria-hidden={true} style={{ height: 1 }} />}
        </>
    );
}

// 個別のギャラリーアイテムコンポーネント（エラーハンドリング用、メモ化）
const GalleryItem = React.memo(function GalleryItem({
    photo,
    index,
    localizedTitle,
    localizedAlt,
    placeholderColor,
    objectPosition,
    categoryDisplayMap,
    onOpenPhoto,
    openInPlace,
    priorityCount,
    sizes,
    searchTiles = false,
    tile = "grid",
    lead = false,
    locale = "ja",
}: {
    photo: Photo;
    index: number;
    localizedTitle: string;
    localizedAlt: string;
    placeholderColor: string;
    objectPosition?: string;
    categoryDisplayMap?: Record<string, string>;
    onOpenPhoto?: (photoId: string) => boolean;
    openInPlace?: boolean;
    priorityCount?: number;
    sizes: string;
    searchTiles?: boolean;
    /** 札の形: `grid` … 4:3 の格子、`hero` … 大きい1枚（16:10・PC は 2×2）、`pair` … 2枚の段の1枚（1:1） */
    tile?: "grid" | "hero" | "pair";
    /** 先頭の1枚に撮影地・@撮った人・いいねを重ねる（iOS の `LeadCaption`・板 12） */
    lead?: boolean;
    locale?: Locale;
}) {
    const { isFavorite } = useFavorites();
    // 2026-11-09: 未ログイン・判定中は端末の古いお気に入りで塗らない（`useLocalFavoritesShown`）
    const showLocalFavorites = useLocalFavoritesShown();
    const isFav = showLocalFavorites && isFavorite(photo.id);
    /**
     * 2枚目以降の枚数（1投稿に複数枚）。**壊れた要素は数えない**
     * ——本番のデータは何でもありうるので、`src` を持つものだけ数える
     * （数え違えると「1/3」と出して開くと2枚、になる）
     */
    const extraCount = Array.isArray(photo.extraImages)
        ? photo.extraImages.filter((i) => typeof i?.src === "string" && !!i.src).length
        : 0;
    const isPriority = index < (priorityCount ?? 8);
    // 分類の表示名。**帯を出すかどうかの判定と同じ値で描く**——別々に書くと
    // 片方だけの変異がどちらも観測できなくなる（`2bba4291` の型）
    const categoryLabel = categoryDisplayMap?.[photo.category ?? ""] ?? "";
    const href = photoHref(photo);
    // **その場で開く条件は2つ。** (1) 静的ページが無い写真（`/?photo=<id>` は今いる URL なので、遷移しても何も起きない）。
    // (2) 呼ぶ側が `openInPlace` を立てた画面。どちらでも `<Link href>` は残る
    const opensHere = !!onOpenPhoto && (openInPlace || href.startsWith("/?photo="));

    if (tile !== "grid") {
        return (
            <EditorialTile
                photo={photo} tile={tile} lead={lead} locale={locale}
                localizedTitle={localizedTitle} localizedAlt={localizedAlt}
                placeholderColor={placeholderColor} objectPosition={objectPosition}
                category={categoryDisplayMap?.[photo.category ?? ""] || categoryNameOf(photo.category, getLabels(locale).category?.names ?? {})}
                href={href} opensHere={opensHere} onOpenPhoto={onOpenPhoto}
                isPriority={isPriority} sizes={sizes} isFav={isFav} extraCount={extraCount}
            />
        );
    }

    return (
        <div className="w-full m-0 p-0">
            {/* タップで個別ページへ直接遷移する。静的ページが無い新着写真は、ホームがモーダルで表示する。
                
                **先読みはしない（`prefetch={false}`）**——先読みは行き先の HTML そのものを取りに行き、カードが画面に
                出入りするたびに毎回たしかめに行く。写真そのものと帯域を奪い合う（実測は `CLAUDE.md` の表示速度の節）。
                遷移が遅いと感じたら `router.prefetch` を `onTouchStart` で撃つのが次の一手 */}
            <Link
                href={href}
                prefetch={false}
                onClick={opensHere ? (e) => {
                    // 新しいタブ・別ウィンドウで開く操作は邪魔しない
                    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
                    if (onOpenPhoto(photo.id)) e.preventDefault();
                } : undefined}
                className="block w-full p-0 border-0 bg-transparent cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-white/30"
                aria-label={localizedTitle ? `${localizedTitle} を開く` : "写真を開く"}
                title={localizedTitle}
                style={{ touchAction: "manipulation", WebkitTapHighlightColor: "transparent" } as React.CSSProperties}
                data-photo-id={photo.id}
            >
                <div
                    className={`relative w-full overflow-hidden ${searchTiles ? "rounded-xl" : ""}`}
                    style={{ paddingTop: searchTiles ? "133.333%" : "75%", backgroundColor: placeholderColor, fontSize: 0, lineHeight: 0 }}
                >
                    <div className="absolute inset-0" aria-hidden={true} />

                    {/* AVIF/WebP・256/512 を <picture> で出し分け（派生が無ければ従来サムネにフォールバック）。blur-up 内包。
                        押すと、この場所から写真が広がって開く（`PhotoZoomSource`） */}
                    <PhotoZoomSource photoId={photo.id}>
                        <Thumb
                            photo={photo}
                            alt={localizedAlt}
                            sizes={sizes}
                            priority={isPriority}
                            objectPosition={objectPosition}
                            // マスは 4:3（上の paddingTop: 75%）
                            cellAspect={searchTiles ? 3 / 4 : 4 / 3}
                        />
                    </PhotoZoomSource>

                                {/* お気に入りアイコン */}
                                {isFav && (
                                    // 白いハートは明るい写真（雪・曇り空）に溶けるので、
                                    // 隣の「1/N」と同じく暗い丸い地に載せる
                                    <div className="absolute top-2 right-2 z-10 rounded-full bg-black/60 p-1">
                                        <HeartIcon className="w-4 h-4 sm:w-5 sm:h-5 text-white" />
                                    </div>
                                )}

                                {/* **複数枚なら枚数を出す**（モックの「1/5」）。お気に入り（右上）と重ならないよう左上に置く */}
                                {extraCount > 0 && (
                                    <p
                                        className="absolute top-2 left-2 z-10 rounded-full bg-black/60 backdrop-blur-sm text-white pointer-events-none"
                                        style={{ fontSize: "12px", lineHeight: "13px", padding: "3px 7px" }}
                                        aria-hidden="true"
                                    >
                                        1/{extraCount + 1}
                                    </p>
                                )}

                                {/* **題も分類も無ければ、帯ごと出さない。** 題の無い写真に
                                    空の行を敷くと、写真の下だけ黒くなって理由が分からない
                                    （owner:「タイトルなくてもいいよ」） */}
                                {/* 題の帯は**読み上げから外す**（2026-09-30）。リンクの名前（`aria-label`
                                    「◯◯ を開く」）が題を読むので、ここを読ませると二重になる。
                                    撮影地の無い写真は alt が題と同じ文になり、Lighthouse の
                                    image-redundant-alt が一覧の全枚で落ちていた（実測 /tag/finland 12件） */}
                                {(localizedTitle || categoryLabel) && (
                                <div
                                    aria-hidden="true"
                                    className="absolute left-0 right-0 bottom-0 px-2"
                                    style={{
                                        background: "linear-gradient(180deg, rgba(0,0,0,0) 0%, rgba(0,0,0,0.6) 100%)",
                                    }}
                                >
                                    {/* 中の行は空でも高さを持たない（中身が無い block は
                                        行ボックスを作らない）ので、出し分けはしない
                                        ——**観測できない条件を置かない**（`bf3df612`）。
                                        黒く見えるのは上の帯だけなので、判定もそこ1つ */}
                                    <div className="py-1 sm:py-2">
                                        <div
                                            className="text-sm font-semibold text-white truncate"
                                            title={localizedTitle}
                                        >
                                            {localizedTitle}
                                        </div>
                                        <div
                                            className="text-xs text-white/60 truncate"
                                            title={categoryLabel}
                                        >
                                            {categoryLabel}
                                        </div>
                                    </div>
                                </div>
                                )}
                            </div>
                        </Link>
                    </div>
                );
});

/**
 * **集約の頁の1枚**（iOS の `PhotoTile`／先頭は `LeadCaption`・板 12）。
 *
 *   形     大きい1枚 16:10（768px 以上は 2×2）・2枚の段 1:1・角 18・白8%の縁
 *   字     先頭の1枚: 撮影地・@撮った人・右にいいね（0 のときは出さない）／ほか: 分類・題。写真の上なので白だけ
 *   印     複数枚は右上の重なった四角。お気に入りは左上
 *
 * リンク・その場で開く・先読みしないの決まりは `GalleryItem` と同じ
 */
function EditorialTile({
    photo, tile, lead, locale, localizedTitle, localizedAlt, placeholderColor, objectPosition, category,
    href, opensHere, onOpenPhoto, isPriority, sizes, isFav, extraCount,
}: {
    photo: Photo; tile: "hero" | "pair"; lead: boolean; locale: Locale;
    localizedTitle: string; localizedAlt: string; placeholderColor: string; objectPosition?: string; category: string;
    href: string; opensHere: boolean; onOpenPhoto?: (photoId: string) => boolean;
    isPriority: boolean; sizes: string; isFav: boolean; extraCount: number;
}) {
    const hero = tile === "hero";
    const isJa = locale !== "en";
    // 先頭の1枚の大きい字は撮影地（無ければ題）・@は名前があるときだけ（iOS の `CollectionScreen.leadHeadline`／`leadAuthor`）
    const headline = lead ? (shortPlace(photo.location) || localizedTitle) : "";
    const author = lead && photo.displayName?.trim() ? `@${photo.displayName.trim()}` : "";
    const likes = lead ? (photo.likes ?? 0) : 0;
    const showLead = lead && (!!headline || !!author || likes > 0);
    const showCaption = !lead && (!!localizedTitle || !!category);
    return (
        <div className={`m-0 p-0 ${hero ? "col-span-2 md:row-span-2" : ""}`} data-tile={tile}>
            <Link
                href={href}
                prefetch={false}
                onClick={opensHere ? (e) => {
                    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
                    if (onOpenPhoto?.(photo.id)) e.preventDefault();
                } : undefined}
                className={`relative block w-full overflow-hidden focus:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent ${hero ? HERO_ASPECT : "aspect-square"}`}
                aria-label={localizedTitle ? `${localizedTitle} を開く` : "写真を開く"}
                title={localizedTitle}
                style={{ borderRadius: EDITORIAL_RADIUS, backgroundColor: placeholderColor, touchAction: "manipulation", WebkitTapHighlightColor: "transparent" } as React.CSSProperties}
                data-photo-id={photo.id}
            >
                <PhotoZoomSource photoId={photo.id}>
                    <Thumb photo={photo} alt={localizedAlt} sizes={sizes} priority={isPriority}
                           objectPosition={objectPosition} cellAspect={hero ? HERO_CELL_ASPECT : 1} />
                </PhotoZoomSource>
                {/* 白8%の縁（iOS の `strokeBorder(white 0.08)`）。写真の上に内側で描く */}
                <span aria-hidden="true" className="absolute inset-0 ring-1 ring-inset ring-line pointer-events-none" style={{ borderRadius: EDITORIAL_RADIUS }} />

                {isFav && (
                    <span className="absolute top-2.5 left-2.5 z-10 inline-flex rounded-full bg-black/60 p-1">
                        <HeartIcon aria-hidden="true" className="w-4 h-4 text-white" />
                    </span>
                )}
                {extraCount > 0 && (
                    <>
                        <Square2StackIcon aria-hidden="true" className="absolute text-white pointer-events-none"
                                          style={{ top: 10, right: 10, width: 18, height: 18, filter: "drop-shadow(0 0 3px rgba(0,0,0,0.5))" }} />
                        <span className="sr-only">{isJa ? "、複数枚の投稿" : ", Multiple photos"}</span>
                    </>
                )}

                {showLead && (
                    <div aria-hidden="true" data-testid="lead-caption"
                         className="absolute inset-x-0 bottom-0 flex items-end gap-2 pointer-events-none"
                         style={{ padding: "48px 14px 12px", background: "linear-gradient(180deg, rgba(0,0,0,0) 0%, rgba(0,0,0,0.78) 100%)" }}>
                        <div className="min-w-0 flex-1">
                            {headline && (
                                <p className="m-0 font-serif font-bold text-white line-clamp-2" style={{ fontSize: "22px", lineHeight: 1.3 }}>{headline}</p>
                            )}
                            {author && <p className="m-0 text-white/70 truncate" style={{ fontSize: "12px", lineHeight: "16px", marginTop: 2 }}>{author}</p>}
                        </div>
                        {likes > 0 && (
                            <span className="flex-shrink-0 inline-flex items-center gap-1 text-white tabular-nums" style={{ fontSize: "12px", lineHeight: "16px" }}>
                                <HeartOutlineIcon style={{ width: 14, height: 14, strokeWidth: 2 }} />
                                {likes.toLocaleString()}
                            </span>
                        )}
                    </div>
                )}
                {showCaption && (
                    <div aria-hidden="true"
                         className="absolute inset-x-0 bottom-0 pointer-events-none"
                         style={{ padding: 14, background: "linear-gradient(180deg, rgba(0,0,0,0) 0%, rgba(0,0,0,0.75) 100%)" }}>
                        {category && <p className="m-0 eyebrow text-white/75 truncate">{category}</p>}
                        {localizedTitle && (
                            <p className="m-0 font-semibold text-white line-clamp-2" style={{ fontSize: "17px", lineHeight: "22px", marginTop: category ? 3 : 0 }}>{localizedTitle}</p>
                        )}
                    </div>
                )}
            </Link>
        </div>
    );
}
