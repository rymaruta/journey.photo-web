import React from "react";
import Link from "next/link";
import { EmptyState } from "./StateViews";
import type { Photo, Locale } from "@/lib/data/photos";
import { getLabels } from "../i18n/labels";
import { useFavorites } from "../../lib/hooks/useFavorites";
import { useLocalFavoritesShown } from "../../lib/hooks/useLocalFavoritesShown";
import { HeartIcon } from "@heroicons/react/24/solid";
import { photoHref } from "../../lib/utils/photoKind";
import { MultiMark, ROW_BLEED, ROW_LINK, RowPhoto, useRowCells, type RowCell } from "./PhotoRows";
import { photoAltText } from "../../lib/utils/photoAlt";
import { usePlaceTable } from "../../lib/hooks/usePlaceTable";
import { photoOwnTitle } from "../../lib/utils/photoTitle";
import { ROW_ITEM, ROW_LIST, type RowsLayout } from "../../lib/utils/photoRows";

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
     * **段の組み方と箱の幅**（`gridSizes.ts`）。`<picture>` の `sizes` もここから1枚ずつ出す。
     * **頁の容器ごとに違うので呼ぶ側が必ず渡す。既定値は置かない**——容器の違う頁で黙って間違った `sizes` が使われる
     */
    rows: RowsLayout;
};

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
    rows,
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

    const shown = React.useMemo(() => (photos ?? []).slice(0, visible), [photos, visible]);
    const cells = useRowCells(shown, rows);

    if (!photos || photos.length === 0) {
        // 空は共通の形（`StateViews`・iOS の `EmptyState`）
        return <EmptyState message={emptyMessage} testId="grid-empty" />;
    }

    return (
        <>
        {/* 切らずに高さをそろえた段。**写真の上に字を重ねない**（題と分類は読み上げの名前と `title` が持つ） */}
        <div className={`${ROW_LIST} ${ROW_BLEED}`} data-layout="rows">
            {shown.map((p, idx) => (
                <GalleryItem
                    key={p.id}
                    photo={p}
                    cell={cells[idx]}
                    category={categoryDisplayMap[p.category ?? ""] ?? ""}
                    onOpenPhoto={onOpenPhoto}
                    openInPlace={openInPlace}
                    priority={idx < priorityCount}
                    locale={locale}
                />
            ))}
        </div>
        {/* 続きを読み込む番兵。**見た目は何も足さない**——下まで送ると
            勝手に増える（ボタンを置くとデザインの追加になる） */}
        {visible < total && <div ref={sentinelRef} data-testid="gallery-sentinel" aria-hidden={true} style={{ height: 1 }} />}
        </>
    );
}

const GalleryItem = React.memo(function GalleryItem({ photo, cell, category, onOpenPhoto, openInPlace, priority, locale }: {
    photo: Photo;
    cell: RowCell;
    category: string;
    onOpenPhoto?: (photoId: string) => boolean;
    openInPlace: boolean;
    priority: boolean;
    locale: Locale;
}) {
    const { isFavorite } = useFavorites();
    // 2026-11-09: 未ログイン・判定中は端末の古いお気に入りで塗らない（`useLocalFavoritesShown`）
    const showLocalFavorites = useLocalFavoritesShown();
    const isFav = showLocalFavorites && isFavorite(photo.id);
    // 複数枚の投稿か。**壊れた要素は数えない**（`src` を持つものだけ。印があるのに開くと1枚、を作らない）
    const multi = Array.isArray(photo.extraImages) && photo.extraImages.some((i) => typeof i?.src === "string" && !!i.src);
    // 題が無ければ空。言語ごとに「無題」を落とす（`photoOwnTitle`。写真ページの h1 と同じ判定）
    const title = photoOwnTitle(photo, locale);
    const href = photoHref(photo);
    // **その場で開く条件は2つ。** (1) 静的ページが無い写真（`/?photo=<id>` は今いる URL なので、遷移しても何も起きない）。
    // (2) 呼ぶ側が `openInPlace` を立てた画面。どちらでも `<Link href>` は残る
    const opensHere = !!onOpenPhoto && (openInPlace || href.startsWith("/?photo="));

    return (
        <div className={ROW_ITEM} style={cell.style}>
            {/* **先読みはしない（`prefetch={false}`）**——先読みは行き先の HTML そのものを取りに行き、カードが画面に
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
                className={ROW_LINK}
                aria-label={`${title ? `${title} を開く` : "写真を開く"}${multi ? (locale === "en" ? ", Multiple photos" : "、複数枚の投稿") : ""}`}
                title={[title, category].filter(Boolean).join("\u3000") || undefined}
                style={{ touchAction: "manipulation", WebkitTapHighlightColor: "transparent" }}
                data-photo-id={photo.id}
            >
                {/* alt の組み方は `photoAlt.ts` に1本化（写真ページの本体、モーダル、OGP と同じ） */}
                <RowPhoto photo={photo} alt={photoAltText(photo, locale)} cell={cell} priority={priority}>
                    {/* お気に入り。白いハートは明るい写真（雪・曇り空）に溶けるので、暗い丸い地に載せる */}
                    {isFav && (
                        <span className="absolute top-2 left-2 inline-flex rounded-full bg-black/60 p-1">
                            <HeartIcon aria-hidden="true" className="w-4 h-4 text-white" />
                        </span>
                    )}
                    {multi && <MultiMark />}
                </RowPhoto>
            </Link>
        </div>
    );
});
