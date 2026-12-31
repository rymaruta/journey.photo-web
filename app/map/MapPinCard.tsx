"use client";

import React, { useState } from "react";
import Link from "next/link";
import { ChevronRightIcon } from "@heroicons/react/24/outline";
import { CameraIcon } from "@heroicons/react/24/solid";
import { photoLinkTitle } from "../../lib/utils/photoTitle";
import { publicImageUrl } from "../../lib/utils/seo";
import { ROUTES } from "../../lib/routes";
import type { MapPhoto } from "../components/PhotoMap";
import MapPhotoSheet, { type MapPhotoSheetProps } from "./MapPhotoSheet";
import MapSheetFrame, { SheetClose } from "./MapSheetFrame";
import { SHEET_MAIN, SHEET_SUB } from "./MapSpotSheet";
import { num } from "./mapParts";

/** 頭の写真の次から並べる見本の数 */
const SAMPLES = 2;

const small = (p: MapPhoto) => p.thumbSm || p.thumbSrc || p.src;

/**
 * スマホで写真のピンを押したときの低い札（iOS の `spotCard`）。地図を覆いきらない。PC は `MapPhotoSheet` をそのまま出す。
 *
 * 1枚なら札の段がその写真へのリンク。何枚かあれば「N枚の写真を見る」で同じ場所に `MapPhotoSheet` を開き（送り、説明）、
 * 閉じるとこの札へ戻る。フォーカスは、入れ替わるたびに `MapSheetFrame` がピンへ戻してから次の × へ移す
 */
export default function MapPinCard(props: MapPhotoSheetProps) {
    const { photos, index, onIndexChange, onClose, locale, relatedTotal = 0, relatedHref = "" } = props;
    const en = locale === "en";
    const [open, setOpen] = useState(false);
    const [failedSrc, setFailedSrc] = useState<string | null>(null);
    const total = photos.length;
    const photo = photos[Math.min(Math.max(index, 0), total - 1)];
    if (!photo) return null;
    if (open) return <MapPhotoSheet {...props} onClose={() => setOpen(false)} strip />;

    const name = (photo.location ?? "").trim() || (en ? "No place name" : "場所の名前なし");
    const src = small(photo);
    const at = Math.min(Math.max(index, 0), total - 1);
    const rest = photos.map((p, i) => ({ p, i })).filter(({ i }) => i !== at);
    const shown = rest.slice(0, SAMPLES);
    const more = rest.length - shown.length;
    const show = (i: number) => { onIndexChange(i); setOpen(true); };
    const seeAll = en ? "See photos here" : "この撮影地の写真を見る";
    const face = "flex w-[36px] h-[36px] items-center justify-center overflow-hidden rounded-md bg-surface-4";
    const tap = "flex items-center justify-center w-[44px] h-[44px] rounded-md focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent";
    // 撮影地の頁は、2枚以上ある所だけ（1枚の所は、写真の頁と中身が同じになる）
    const place = relatedHref && Math.max(total, relatedTotal) > 1 ? (
        <Link href={relatedHref} prefetch={false} className={`flex-1 ${SHEET_SUB}`} style={{ touchAction: "manipulation" }} data-testid="map-sheet-location-link">
            {en ? "Place details" : "撮影地の詳細"}
        </Link>
    ) : null;

    const head = (
        <>
            <span className="flex-none flex items-center justify-center w-[64px] h-[64px] overflow-hidden rounded-field bg-surface-4 text-accent">
                {src && failedSrc !== src
                    // eslint-disable-next-line @next/next/no-img-element
                    ? <img src={publicImageUrl(src)} alt="" width={64} height={64} decoding="async" onError={() => setFailedSrc(src)} className="w-full h-full object-cover" />
                    : <CameraIcon aria-hidden="true" className="w-[24px] h-[24px]" />}
            </span>
            <span className="min-w-0 flex-1">
                <span className="block truncate font-serif font-bold text-white" style={{ fontSize: "17px", lineHeight: "24px" }}>{name}</span>
                <span className="block text-text-2 tabular-nums" style={{ fontSize: "13px", lineHeight: "18px" }}>
                    {en ? `${num(total)} photo${total === 1 ? "" : "s"} nearby` : `この周辺の写真${num(total)}枚`}
                </span>
            </span>
        </>
    );

    return (
        <MapSheetFrame label={en ? "Photos at this pin" : "このピンの写真"} testId="map-pin-card" onClose={onClose}>
            <div className="flex items-center gap-1 pt-2">
                {total === 1 ? (
                    <Link href={ROUTES.PHOTO(photo.id)} prefetch={false} data-testid="map-pin-card-link"
                          aria-label={en ? `Open ${photoLinkTitle(photo, locale)}` : `「${photoLinkTitle(photo, locale)}」の写真を開く`}
                          className="flex min-w-0 flex-1 items-center gap-3 rounded-field focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent">
                        {head}
                        <ChevronRightIcon aria-hidden="true" className="flex-none w-[16px] h-[16px] text-text-3" />
                    </Link>
                ) : <div className="flex min-w-0 flex-1 items-center gap-3">{head}</div>}
                {shown.length > 0 && (
                    <ul className="flex-none flex list-none m-0 p-0" data-testid="map-pin-samples">
                        {shown.map(({ p, i }) => (
                            // 狭い画面では名前を優先して、見本は1枚に
                            <li key={p.id} className="[&:nth-child(2)]:max-[374px]:hidden">
                                <button type="button" onClick={() => show(i)} aria-label={photoLinkTitle(p, locale)} className={tap} style={{ touchAction: "manipulation" }}>
                                    {/* eslint-disable-next-line @next/next/no-img-element */}
                                    <span className={face}><img src={publicImageUrl(small(p))} alt="" width={36} height={36} loading="lazy" decoding="async" className="w-full h-full object-cover" /></span>
                                </button>
                            </li>
                        ))}
                        {more > 0 && (
                            <li>
                                <button type="button" onClick={() => setOpen(true)} aria-label={seeAll} className={tap} style={{ touchAction: "manipulation" }}>
                                    <span className={`${face} text-text-2 tabular-nums`} style={{ fontSize: "12px" }}>+{num(more)}</span>
                                </button>
                            </li>
                        )}
                    </ul>
                )}
                <SheetClose label={en ? "Close this photo" : "この写真を閉じる"} onClose={onClose} />
            </div>
            {(total > 1 || place) && (
                <div className="flex flex-wrap gap-2 mt-3">
                    {total > 1 && (
                        <button type="button" onClick={() => setOpen(true)} className={`flex-1 ${SHEET_MAIN}`} style={{ touchAction: "manipulation" }} data-testid="map-pin-open">
                            {en ? `See ${num(total)} photos` : `${num(total)}枚の写真を見る`}
                        </button>
                    )}
                    {place}
                </div>
            )}
        </MapSheetFrame>
    );
}
