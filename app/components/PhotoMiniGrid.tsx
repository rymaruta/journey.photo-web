"use client";

import React from "react";
import Link from "next/link";
import type { Photo, Locale } from "@/lib/data/photos";
import { ROUTES } from "@/lib/routes";
import { photoAltText } from "@/lib/utils/photoAlt";
import { usePlaceTable } from "@/lib/hooks/usePlaceTable";
import { MINI_GRID_SIZES } from "./gridSizes";
import { PhotoZoomSource } from "./PhotoZoom";
import Thumb from "./Thumb";

/**
 * **小さい正方形の格子**（スマホ3列、PC 6列・すき間 4・角 6）。写真の少ない頁の「ほかにこんな写真も」。
 * 主の写真より軽く見せる。題は出さず、名前は画像の `alt` が持つ
 */
export default function PhotoMiniGrid({ photos, locale }: { photos: readonly Photo[]; locale: Locale }) {
    usePlaceTable();
    return (
        <ul className="m-0 grid grid-cols-3 gap-1 p-0 lg:grid-cols-6" style={{ listStyle: "none" }} data-testid="photo-mini-grid">
            {photos.map((p) => (
                <li key={p.id} className="m-0 min-w-0 p-0">
                    <Link href={ROUTES.PHOTO(p.id)} prefetch={false} data-photo-id={p.id}
                          className="relative block aspect-square overflow-hidden rounded-md focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-bg"
                          style={{ backgroundColor: p.dominantColor ?? "var(--color-surface-4)", touchAction: "manipulation" }}>
                        <PhotoZoomSource photoId={p.id}>
                            <Thumb photo={p} alt={photoAltText(p, locale)} sizes={MINI_GRID_SIZES} cellAspect={1} />
                        </PhotoZoomSource>
                    </Link>
                </li>
            ))}
        </ul>
    );
}
