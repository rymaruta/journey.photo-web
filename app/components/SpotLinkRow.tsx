"use client";

import React, { useState } from "react";
import Link from "next/link";
import { ChevronRightIcon, MapPinIcon } from "@heroicons/react/24/outline";
import type { SpotLink } from "@/lib/data/spotLink";
import { ROUTES } from "@/lib/routes";
import { breakable } from "./SpotList";

const FOCUS = "focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent";

/**
 * 撮影地の頁の「この撮影地にある観光スポット」の1行（写真 56・明朝の名前・地域、右に「地図で見る」）。
 * 出すかどうかはサーバーが決める（`SpotPage` の `guidesFor`・写真が `spotId` で結び付いた公開済みの物だけ）
 */
export default function SpotLinkRow({ spot, locale }: { spot: SpotLink; locale: "ja" | "en" }) {
    const en = locale === "en";
    const [failed, setFailed] = useState(false);
    const cover = failed ? null : spot.cover;
    return (
        <li className="m-0 -mt-px flex min-h-[72px] items-center gap-3 border-y border-line p-0 lg:mt-0 lg:border-b-0" data-testid="spot-guide-link">
            <Link href={`/spots/${spot.slug}`} prefetch={false}
                  className={`flex min-w-0 flex-1 items-center gap-3 self-stretch rounded py-2 text-white hover:text-white/80 transition-colors ${FOCUS}`}
                  style={{ touchAction: "manipulation" }}>
                <span className="relative block h-14 w-14 flex-shrink-0 overflow-hidden rounded-lg bg-surface-4">
                    {/* 写真の無い観光スポットは、場所の印だけ */}
                    {!cover && <MapPinIcon className="absolute inset-0 m-auto h-5 w-5 text-text-3" aria-hidden />}
                    {cover && (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={cover.src} alt={cover.alt} width={56} height={56} loading="lazy" decoding="async"
                             onError={() => setFailed(true)} className="absolute inset-0 h-full w-full object-cover" />
                    )}
                </span>
                <span className="min-w-0 flex-1">
                    <span className="block font-serif text-lg font-bold wrap-anywhere [word-break:auto-phrase]">{breakable(spot.name)}</span>
                    {(spot.region || spot.stage === "review") && (
                        <span className="mt-0.5 block text-xs text-text-3">
                            {spot.stage === "review" && <span className="mr-1.5">{en ? "Draft" : "下書き"}</span>}
                            {spot.region}
                        </span>
                    )}
                    {/* 写真の出典（CC BY の条件）。写真が出ていないときは出さない */}
                    {cover?.credit && <span className="mt-0.5 block text-xs text-text-3 wrap-anywhere" data-testid="spot-link-credit">{cover.credit}</span>}
                </span>
            </Link>
            {spot.coords && (
                <Link href={`${ROUTES.MAP}#14/${spot.coords.lat}/${spot.coords.lng}`} prefetch={false}
                      aria-label={en ? `View ${spot.name} on the map` : `${spot.name}を地図で見る`}
                      className={`inline-flex min-h-11 flex-shrink-0 items-center gap-1 rounded text-sm text-accent hover:text-white transition-colors ${FOCUS}`}
                      style={{ touchAction: "manipulation" }}>
                    {en ? "Map" : "地図で見る"}
                    <ChevronRightIcon className="h-4 w-4" aria-hidden />
                </Link>
            )}
        </li>
    );
}
