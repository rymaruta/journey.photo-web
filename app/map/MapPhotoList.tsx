"use client";

import React from "react";
import { MapPinIcon } from "@heroicons/react/24/outline";
import type { MapPhoto } from "../components/PhotoMap";
import { photoOwnTitle } from "../../lib/utils/photoTitle";
import { publicImageUrl } from "../../lib/utils/seo";
import { formatStoredDateTime } from "../../lib/utils/photoDate";
import { ROUTES } from "../../lib/routes";
import MapListRow, { ROW_NAME, ROW_NAME_SIZE } from "./MapListRow";

/**
 * 地図に出ている写真の一覧（地図の「写真」のタブ）。**人気、評価、いいねの数は出さない**
 * （owner の指示 2026-09-22）。出すのは写真が実際に持っている値だけ。0件の案内は呼ぶ側（`MapPageClient`）が出す
 */
export default function MapPhotoList({ photos, locale }: { photos: readonly MapPhoto[]; locale: "ja" | "en" }) {
    const en = locale === "en";
    return (
        <ul className="list-none m-0 p-0" aria-label={en ? "Photos on the map" : "地図上の写真"} data-testid="map-list">
            {photos.map((p) => {
                // 旧い「無題」は題として扱わない（空なら下の「写真」に落ちる）
                const title = photoOwnTitle(p, en ? "en" : "ja");
                const location = (p.location ?? "").trim();
                const date = formatStoredDateTime(p.date, locale)
                    ?? formatStoredDateTime(p.exif?.dateTimeOriginal, locale)
                    ?? "";
                const thumb = p.thumbSm || p.thumbSrc || p.src;
                return (
                    <li key={p.id}>
                        <MapListRow href={ROUTES.PHOTO(p.id)} src={thumb ? publicImageUrl(thumb) : undefined} testId="map-photo-row">
                            {/* **撮影地を主にする**（地図の一覧なので、探しているのは場所）。無い写真は題、それも無ければ「写真」
                                ——リンクの名前が id になると、読み上げが36文字を読む */}
                            {location ? (
                                <>
                                    <span className="flex items-start gap-1">
                                        <MapPinIcon aria-hidden="true" className="flex-none w-[16px] h-[16px] mt-1 text-accent" />
                                        <span className={`min-w-0 ${ROW_NAME}`} style={ROW_NAME_SIZE}>{location}</span>
                                    </span>
                                    {title && <span className="block truncate text-text-2" style={{ fontSize: "13px", lineHeight: "18px" }}>{title}</span>}
                                </>
                            ) : (
                                <span className="block font-semibold text-white line-clamp-2" style={{ fontSize: "15px", lineHeight: "22px" }}>
                                    {title || (en ? "Photo" : "写真")}
                                </span>
                            )}
                            {date && <span className="block text-text-3 tabular-nums" style={{ fontSize: "12px", lineHeight: "16px" }}>{date}</span>}
                        </MapListRow>
                    </li>
                );
            })}
        </ul>
    );
}
