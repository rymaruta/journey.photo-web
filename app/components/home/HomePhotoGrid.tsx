import React from "react";
import Link from "next/link";
import type { Photo, Locale } from "@/lib/data/photos";
import { ROUTES } from "@/lib/routes";
import { photoAltText } from "@/lib/utils/photoAlt";
import { usePlaceTable } from "@/lib/hooks/usePlaceTable";
import Thumb from "../Thumb";
import { PhotoZoomSource } from "../PhotoZoom";

/**
 * **ほかの新しい写真**（ログインの前のホームの、ひと回りの写真の後ろ・札 journey.photo-ios#796・2026-12-02）。
 *
 * 案の模型（`.p-grid3`）どおり 3 列の正方形・隙間 4・角なし。押すと写真の頁（`HomeMosaic` と同じ行き先・先読みしない）。
 * **写真は全部 HTML に出す**（検索の入口。前のホームの写真の並びと同じ数のリンク）。写真の上には字を重ねない
 * （撮影地は読み上げの名前＝`alt` が持つ）。
 *
 * 2026-12-02 判断: さがすの格子（`GalleryGrid`）は使い回さない。あちらは並べ替え・題・件数の札まで持つ「さがす」の部品で、
 * ホームは写真の頁へのリンクを並べるだけなので、ここで小さく持つ。写真を開く動きの札（`PhotoZoomSource`）は同じ部品を使う
 */
export default function HomePhotoGrid({ photos, locale }: { photos: readonly Photo[]; locale: Locale }) {
    usePlaceTable();
    if (photos.length === 0) return null;
    return (
        <ul className="-mx-4 sm:mx-0 m-0 p-0 grid grid-cols-3" style={{ gap: 4, listStyle: "none" }} data-testid="home-photo-grid">
            {photos.map((p) => (
                <li key={p.id} className="m-0 p-0 min-w-0">
                    <Link href={ROUTES.PHOTO(p.id)} prefetch={false} data-photo-id={p.id}
                          className="relative block overflow-hidden focus:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent"
                          style={{ aspectRatio: "1 / 1", backgroundColor: p.dominantColor ?? "var(--color-surface)", touchAction: "manipulation" }}>
                        {/* 押すと、ここから写真が広がって開く（`PhotoZoomSource`） */}
                        <PhotoZoomSource photoId={p.id}>
                            <Thumb photo={p} alt={photoAltText(p, locale)} sizes="(min-width: 1024px) 213px, 33vw" cellAspect={1} />
                        </PhotoZoomSource>
                    </Link>
                </li>
            ))}
        </ul>
    );
}
