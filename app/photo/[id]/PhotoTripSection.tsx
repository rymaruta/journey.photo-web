"use client";

import React from "react";
import Link from "next/link";
import {
    ArrowTopRightOnSquareIcon, BookOpenIcon, CameraIcon, ChevronRightIcon, MapIcon, MapPinIcon, SunIcon,
} from "@heroicons/react/24/outline";
import SaveSpotButton, { TRIP_TILE, TRIP_TEXT, TRIP_ICON, TRIP_MIN_H } from "../../components/SaveSpotButton";
import { CARD } from "../../components/rowStyles";
import type { SpotLink } from "@/lib/data/spotLink";
import {
    nextGoldenHour, goldenLineParts, directionsUrl, inspiredUploadHref, type NextGolden,
} from "@/lib/utils/photoTrip";

const ROW_FOCUS = "focus:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent";

/**
 * 写真の頁の「**撮影地**」の節（板 Photo_detail の4・2026-12-26。以前は「次の旅へ」）。
 *
 * 場所についての物をここ1か所に集める: 場所の頁への行 →「行きたい」「地図で見る」「経路を調べる」→
 * いつ光がきれいか → この写真を見て撮った1枚を投稿する。判断は全部 `lib/utils/photoTrip.ts`。ここは並べるだけ。
 *
 * ## 出すもの（**持っているものだけ**。何も無ければ節ごと出さない）
 *
 *  - **場所の行** … 観光スポットが引ければその頁へ、引けなければ撮影地の写真の一覧へ。静的 HTML に焼く内部リンク
 *    （以前は写真の裾に重ねていた1行）
 *  - **行きたい** … 写真が台帳のスポット（`spot`）を指すときだけ。撮影スポットのページと同じ鍵なので、
 *    どこで押しても状態がそろう
 *  - **地図で見る** … 撮影地マップのこの写真の位置（以前は「その他」の中）
 *  - **経路を調べる** … Google マップの経路（外へ出るリンク）
 *  - **次のゴールデンアワー** … 時計（`zone`）が分かるときだけ。**描くのは水和の後**——
 *    「今」は静的HTMLを建てた時刻ではないので、HTMLには焼かない（建てた日の時刻が残る）
 *  - **この写真を見て撮った1枚を投稿する** … 投稿画面へ（`/user/upload?inspiredBy=<id>`）。
 *    投稿画面が元の写真を読んで「この写真を見て撮影」の欄に出し、保存に載せる（`inspiredPickFrom`）
 */
export default function PhotoTripSection({
    spot, place, placeHref, mapHref, directionsTo, zone, inspiredPhotoId, locale,
}: {
    /** 写真が指す台帳のスポット（サーバーで解いたもの）。無ければ「行きたい」を出さない */
    spot: SpotLink | null;
    /** 写真に書かれた撮影地（`placeNameAndRegion`）。無ければ name が空 */
    place: { name: string; region: string };
    /** 撮影地の写真の一覧。撮影地が無ければ null */
    placeHref: string | null;
    /** 撮影地マップのこの写真の位置。座標が無ければ null */
    mapHref: string | null;
    /** 経路の行き先（`directionsTarget`）。無ければ経路を出さない */
    directionsTo: { lat: number; lng: number } | null;
    /** 光の時刻を言う時計（`photoLightZone`）。無ければ「いつ」を出さない */
    zone: string | null;
    /** 「この写真を見て撮った1枚を投稿する」の元の写真。出さないなら null */
    inspiredPhotoId: string | null;
    locale: string;
}) {
    const isJa = locale !== "en";
    const [golden, setGolden] = React.useState<NextGolden | null>(null);
    React.useEffect(() => {
        setGolden(directionsTo && zone ? nextGoldenHour(directionsTo, zone, new Date()) : null);
    }, [directionsTo, zone]);

    const routeHref = directionsUrl(directionsTo);
    const row = spot
        ? { href: `/spots/${spot.slug}`, kind: isJa ? "観光スポット" : "Photo spot", name: spot.name, region: spot.region, Icon: BookOpenIcon, testId: "photo-spot-guide" }
        : placeHref && place.name
            ? { href: placeHref, kind: isJa ? "撮影地の写真" : "Photos from here", name: place.name, region: place.region, Icon: MapPinIcon, testId: "photo-place-link" }
            : null;
    const cells = (spot ? 1 : 0) + (mapHref ? 1 : 0) + (routeHref ? 1 : 0);
    if (!row && cells === 0 && !inspiredPhotoId) return null;

    const line = golden ? goldenLineParts(golden, isJa) : null;
    const routeName = spot?.name || place.name;
    const columns = cells === 3 ? "grid-cols-[repeat(3,auto)]" : cells === 2 ? "grid-cols-2" : "grid-cols-1";

    return (
        <section aria-label={isJa ? "撮影地" : "Location"} data-testid="photo-trip">
            <p className="m-0 eyebrow eyebrow-line text-accent" aria-hidden="true">{isJa ? "撮影地" : "Location"}</p>

            {(row || cells > 0) && (
                <div className={`mt-3 ${CARD}`}>
                    {row && (
                        <Link href={row.href} prefetch={false} data-testid={row.testId}
                              className={`flex items-center gap-3 rounded-t-2xl py-3 pl-3 pr-4 text-white no-underline transition-colors hover:bg-white/5 ${ROW_FOCUS}`}
                              style={{ touchAction: "manipulation" }}>
                            <span aria-hidden="true" className="flex h-14 w-14 flex-shrink-0 items-center justify-center rounded-lg bg-surface-2 text-accent">
                                <row.Icon style={{ width: 24, height: 24 }} />
                            </span>
                            <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                                <span className="text-xs text-text-3">{row.kind}</span>
                                <span className="font-serif text-lg font-bold break-words">{row.name}</span>
                                {row.region && <span className="text-xs text-text-3">{row.region}</span>}
                            </span>
                            <ChevronRightIcon aria-hidden="true" className="h-4 w-4 flex-shrink-0 text-text-3" />
                        </Link>
                    )}
                    {cells > 0 && (
                        <div className={`grid ${columns} divide-x divide-line ${row ? "border-t border-line" : ""}`}>
                            {spot && (
                                <SaveSpotButton slug={spot.slug} name={spot.name} locale={isJa ? "ja" : "en"} kind="spot" variant="trip" />
                            )}
                            {mapHref && (
                                <Link href={mapHref} prefetch={false} className={`${TRIP_TILE} no-underline`} data-testid="photo-trip-map"
                                      style={{ minHeight: TRIP_MIN_H, touchAction: "manipulation" }}>
                                    <MapIcon className={TRIP_ICON} aria-hidden="true" />
                                    <span className={TRIP_TEXT}>{isJa ? "地図で見る" : "Map"}</span>
                                </Link>
                            )}
                            {routeHref && (
                                <a href={routeHref} target="_blank" rel="noopener noreferrer"
                                   className={`${TRIP_TILE} no-underline`}
                                   aria-label={isJa
                                       ? `${routeName || "撮影地"}への経路を調べる（Google マップを開く）`
                                       : `Directions to ${routeName || "where this was taken"} (opens Google Maps)`}
                                   data-testid="photo-trip-directions"
                                   style={{ minHeight: TRIP_MIN_H, touchAction: "manipulation" }}>
                                    <ArrowTopRightOnSquareIcon className={TRIP_ICON} aria-hidden="true" />
                                    <span className={TRIP_TEXT}>{isJa ? "経路を調べる" : "Directions"}</span>
                                </a>
                            )}
                        </div>
                    )}
                </div>
            )}

            {line && (
                <div className="mt-4 flex gap-2 text-text-2" data-testid="photo-trip-golden">
                    <SunIcon className="mt-px h-4 w-4 flex-shrink-0 text-accent" aria-hidden="true" />
                    <div className="min-w-0">
                        <p className="m-0 flex flex-wrap gap-x-2 text-sm">
                            <span>{line.label}</span>
                            <span className="font-semibold text-white tabular-nums">{line.time}</span>
                        </p>
                        <p className="m-0 mt-0.5 text-xs text-text-3">{line.note}</p>
                    </div>
                </div>
            )}

            {inspiredPhotoId && (
                <Link href={inspiredUploadHref(inspiredPhotoId)} prefetch={false}
                      className={`mt-4 flex min-h-[56px] items-center gap-3 px-4 py-2 text-white no-underline transition-colors hover:bg-white/5 ${CARD} ${ROW_FOCUS}`}
                      data-testid="photo-trip-inspired"
                      style={{ touchAction: "manipulation" }}>
                    <CameraIcon aria-hidden="true" className="h-5 w-5 flex-shrink-0 text-accent" />
                    <span className="min-w-0 flex-1 text-base font-semibold">{isJa ? "この写真を見て撮った1枚を投稿する" : "Post a photo inspired by this one"}</span>
                    <ChevronRightIcon aria-hidden="true" className="h-4 w-4 flex-shrink-0 text-text-3" />
                </Link>
            )}
        </section>
    );
}
