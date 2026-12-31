import React from "react";
import { EmptyState } from "./StateViews";
import type { Photo, Locale } from "@/lib/data/photos";
import { getLabels } from "../i18n/labels";
import { useFavorites } from "../../lib/hooks/useFavorites";
import { useLocalFavoritesShown } from "../../lib/hooks/useLocalFavoritesShown";
import { PhotoIcon } from "@heroicons/react/24/outline";
import { useGrowingCount } from "../../lib/hooks/useGrowingCount";
import { photoHref } from "../../lib/utils/photoKind";
import PhotoCaptionTile from "./PhotoCaptionTile";
import { photoAltText } from "../../lib/utils/photoAlt";
import { usePlaceTable } from "../../lib/hooks/usePlaceTable";
import { photoOwnTitle } from "../../lib/utils/photoTitle";
import { columnFrame } from "../../lib/utils/photoColumns";
import { ROW_ITEM, ROW_LIST, rowsOf, type RowsLayout } from "../../lib/utils/photoRows";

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
     * **段の組み方**（`gridSizes.ts` の `SEARCH_ROWS`・`SPOT_ROWS`）。写真を切らずに高さをそろえて並べ、`<picture>` の
     * `sizes` もここから1枚ずつ出す。画面の容器ごとに違うので呼ぶ側が必ず渡す（既定値は置かない——容器の違う画面で
     * 黙って間違った `sizes` を使わないため。省けば型検査が落ちる）
     */
    rows: RowsLayout;
    /**
     * 写真の下に題や人を出すか（既定 true）。`false` は写真だけ（「探す」）: 1023px までは端から端・すき間 2・角 0。
     * 題と人は読み上げの名前に残る
     */
    captions?: boolean;
};

/**
 * 最初に描く枚数と、下端に近づいたときに足す枚数。
 *
 * **一覧は全部を一度に DOM へ置いていた。** 枚数に比例して重くなり、
 * Chromium で実測（390x844・CPU 4倍遅い＝中位のスマホ相当・画像はモック）:
 *
 *   枚数   要素数    描き終わるまで   いちばん長い詰まり
 *     30     465          632ms              248ms
 *    300   3,165        1,231ms              739ms
 *  1,000  10,165        2,226ms            2,704ms   ← 2.7秒 何も反応しない
 *  3,000  30,165        3,585ms            8,778ms   ← 8.8秒
 *
 * `content-visibility: auto` も試したが 1割ほどしか効かない（重いのは
 * 描画ではなく DOM を作ること）。**作らない**のが唯一効く。
 *
 * 60 は スマホで約30段・PC で約15段＝どの幅でも数画面ぶん。段の組み（`rowsOf`）もこの枚数ごとに閉じるので、
 * 続きを足しても前の写真は動かない。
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
    rows,
    captions = true,
}: Props) {
    usePlaceTable();
    const labels = React.useMemo(() => getLabels(locale), [locale]);
    const emptyMessage = labels.gallery?.emptyMessage ?? (locale === "en" ? "No photos found." : "該当する写真がありません。");
    const total = photos?.length ?? 0;
    const { visible, sentinelRef } = useGrowingCount(total, GRID_INITIAL_VISIBLE, GRID_STEP, photos);
    // 写真の比だけで決まるので、読み込みの前後で動かない（`photoRows.ts`）
    const shown = React.useMemo(() => (photos ?? []).slice(0, visible), [photos, visible]);
    const cells = React.useMemo(() => {
        const frames = shown.map((p) => columnFrame(p));
        const placed = rowsOf(frames.map((x) => x.frame), rows);
        return frames.map((x, i) => ({ ...x, ...placed[i] }));
    }, [shown, rows]);

    if (!photos || photos.length === 0) {
        // 空は共通の形（`StateViews`・iOS の `EmptyState`）
        return <EmptyState icon={PhotoIcon} message={emptyMessage} testId="grid-empty" />;
    }

    return (
        <>
        {/* 札（`PhotoCaptionTile`）は題と人を写真の下に出す。**写真の上には字を重ねない**（2026-12-28 owner）。
            写真は切らず、段の高さをそろえる（`rows`）。すき間は横 12・縦 20、PC は 16 と 24 */}
        <div className={`${ROW_LIST} ${captions ? "gap-x-3 gap-y-5 lg:gap-x-4 lg:gap-y-6" : "-mx-4 sm:-mx-6 lg:mx-0 gap-[2px] lg:gap-4"}`} data-layout="rows" data-captions={captions}>
            {shown.map((p, idx) => {
                // 題が無ければ空。サーバーが入れていた「無題」も題として扱わない（`photoTitle.ts`）
                // 言語ごとに「無題」を落とす（`photoOwnTitle`。写真ページの h1 と同じ判定）
                const localizedTitle = photoOwnTitle(p, locale);
                // alt の組み方は `photoAlt.ts` に1本化した。**ここだけに入っていて
                // 写真ページ本体・モーダル・OGP に無かった**ので、効かせたい1枚
                // （画像検索が見る本体画像）にだけ効いていなかった
                const localizedAlt = photoAltText(p, locale);
                return (
                    <GalleryItem
                        key={p.id}
                        photo={p}
                        index={idx}
                        localizedTitle={localizedTitle}
                        localizedAlt={localizedAlt}
                        cell={cells[idx]}
                        categoryDisplayMap={categoryDisplayMap}
                        onOpenPhoto={onOpenPhoto}
                        openInPlace={openInPlace}
                        priorityCount={priorityCount}
                        captions={captions}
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
    cell,
    categoryDisplayMap,
    onOpenPhoto,
    openInPlace,
    priorityCount,
    captions,
    locale = "ja",
}: {
    photo: Photo;
    index: number;
    localizedTitle: string;
    localizedAlt: string;
    /** 段の中の幅・`sizes`・枠の比 */
    cell: { style: React.CSSProperties; sizes: string; frame: number; exact: boolean };
    categoryDisplayMap?: Record<string, string>;
    onOpenPhoto?: (photoId: string) => boolean;
    openInPlace?: boolean;
    priorityCount?: number;
    captions: boolean;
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
    // 分類の表示名
    const categoryLabel = categoryDisplayMap?.[photo.category ?? ""] ?? "";
    const href = photoHref(photo);
    // **その場で開く条件は2つ。** (1) 静的ページが無い写真（`/?photo=<id>` は今いる URL なので、遷移しても何も起きない）。
    // (2) 呼ぶ側が `openInPlace` を立てた画面。どちらでも `<Link href>` は残る
    const opensHere = !!onOpenPhoto && (openInPlace || href.startsWith("/?photo="));

    // 新しいタブや別ウィンドウで開く操作は邪魔しない
    const openHere = opensHere ? (e: React.MouseEvent) => {
        if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
        if (onOpenPhoto(photo.id)) e.preventDefault();
    } : undefined;

    /*
     * タップで個別ページへ直接遷移する。まだ静的ページが無い新着写真は
     * ROUTES.PHOTO が /?photo=<id> を返し、ホームがモーダルで表示する。
     *
     * **先読みはしない（`prefetch={false}`）。**
     * Next の `<Link>` は既定で「画面に入ったら先読み」で、一覧は
     * カードが30枚ある。**先読みが引くのは行き先のHTML（1本およそ55KB）と
     * セグメントの `.txt` 数本**——静的書き出しなので RSC の口が無く、
     * 文書そのものを取りに行く（重いのはHTMLの方で、実測でトップの
     * 先読みの86%）。しかも **`deploy-static-site.js` はどちらも
     * `no-cache`（毎回たしかめる） で配る**（`isHtmlOrTxt`）——つまりカードが
     * 画面に出入りするたびに**毎回落とし直す**。
     *
     * 実測（`out/` を手元に配り、往復80msを足して5回の中央値）:
     *
     *     先読みあり  1訪問あたり 142要求 / **1.74 MB**（生）  タップ→表示 150ms
     *     先読みなし  1訪問あたり   1要求 /    18 KB          タップ→表示 233ms
     *
     * **1.72 MB を落とさなくなる代わりに、最初のタップが +83ms。**
     * 1枚も開かずに帰る人にも毎回 1.7MB 掛かっていたので、
     * 写真そのものと帯域を奪い合う方が高くつく（このサイトの優先度は
     * 表示速度）。写真が増えるほど差は開く。
     *
     * ⚠️ **この +83ms は「速い回線で、しばらく置いてから押した」ときの数字。**
     * 回線を絞って（1.6Mbps）**すぐ押す**と符号が逆転し、
     * **先読みなしの方が 94ms 速い**（先読みの要求が先に並んでいて、
     * タップの取得がその後ろに付くため）。条件によっては代償ですらない。
     *
     * ⚠️ **JS が減るのは初回訪問だけ。** `_next/**` は
     * `max-age=31536000, immutable` で配られ、Service Worker も
     * キャッシュ優先で持つ。毎回効くのは `no-cache` の HTML と
     * `.txt` のぶん（写真ページで約1MB）。
     *
     * ⚠️ **`prefetch={false}` は hover / touchstart の先読みも止める**
     * （`next/dist/client/app-dir/link.js` の `prefetchEnabled`）。
     * タップの手前で温める形（`router.prefetch` を `onTouchStart` で）
     * にすれば 83ms の大半は取り戻せるはずだが、**この環境では
     * 実機のタップ間隔を作れないので測れない**——測れないものを
     * 入れない。遷移が遅いと感じたらそこが次の一手。
     */
    return (
        <div className={ROW_ITEM} style={cell.style}>
            <PhotoCaptionTile
                photo={photo} href={href} onOpen={openHere} title={localizedTitle} alt={localizedAlt} category={categoryLabel}
                sizes={cell.sizes} frame={cell.frame} exact={cell.exact} priority={isPriority} liked={isFav} extraCount={extraCount} captions={captions} locale={locale}
            />
        </div>
    );
});
