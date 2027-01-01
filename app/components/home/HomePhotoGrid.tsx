import React from "react";
import Link from "next/link";
import type { Photo, Locale } from "@/lib/data/photos";
import { ROUTES } from "@/lib/routes";
import { photoAltText } from "@/lib/utils/photoAlt";
import { ROW_ITEM, ROW_LIST } from "@/lib/utils/photoRows";
import { usePlaceTable } from "@/lib/hooks/usePlaceTable";
import { HOME_ROWS } from "../gridSizes";
import { ROW_BLEED, ROW_LINK, RowPhoto, useRowCells } from "../PhotoRows";

/**
 * **ほかの新しい写真**（ログインの前のホームの、ひと回りの写真の後ろ・札 journey.photo-ios#796・2026-12-02）。
 *
 * 切らずに高さをそろえた段。押すと写真の頁（`HomeMosaic` と同じ行き先・先読みしない）。
 * **写真は全部 HTML に出す**（検索の入口）。写真の上には字を重ねない（撮影地は読み上げの名前＝`alt` が持つ）
 */
export default function HomePhotoGrid({ photos, locale }: { photos: readonly Photo[]; locale: Locale }) {
    usePlaceTable();
    const cells = useRowCells(photos, HOME_ROWS);
    if (photos.length === 0) return null;
    return (
        <ul className={`m-0 p-0 list-none ${ROW_LIST} ${ROW_BLEED}`} data-testid="home-photo-grid">
            {photos.map((p, i) => (
                <li key={p.id} className={ROW_ITEM} style={cells[i].style}>
                    <Link href={ROUTES.PHOTO(p.id)} prefetch={false} data-photo-id={p.id} className={ROW_LINK} style={{ touchAction: "manipulation" }}>
                        <RowPhoto photo={p} alt={photoAltText(p, locale)} cell={cells[i]} />
                    </Link>
                </li>
            ))}
        </ul>
    );
}
