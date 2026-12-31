"use client";

import React from "react";
import Link from "next/link";
import { BookOpenIcon, ChevronRightIcon, MapPinIcon } from "@heroicons/react/24/outline";
import SaveSpotButton from "../../components/SaveSpotButton";
import type { SpotLink } from "@/lib/data/spotLink";

/** 折り返しは「1行に入らなければ次の部品を下へ」（iOS の `PlaceWishLayout`） */
const LINE = "flex flex-wrap items-center gap-x-3";
const LINK = "flex min-h-[44px] min-w-0 items-center gap-1.5 rounded-sm text-sm text-text-2 no-underline hover:text-white transition-colors focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent";
const ICON = "h-4 w-4 flex-shrink-0";
const CHEVRON = "h-3 w-3 flex-shrink-0 text-text-3";
const TAP = { touchAction: "manipulation" } as const;

const nameKey = (s: string) => s.normalize("NFKC").toLowerCase().replace(/\s+/g, "");

/** 撮影地の頭の名前と観光スポットの名前が同じか。外れても2行に分かれるだけなので、字がそろうときだけ同じとみなす */
export function placeSharesSpotName(place: string, spot: string): boolean {
    const head = nameKey(place.split(/[(（・･/／]/)[0]);
    return head !== "" && head === nameKey(spot);
}

/**
 * 題の下の場所の行（iOS の `placeRows`）: 撮影地 →（結ばれていれば）観光スポット。同じ名前なら1行に寄せる。
 * 「行きたい」は旗が指す場所の行の右に置く。**行のリンクの中には入れない**
 */
export default function PhotoPlaceRows({ place, placeHref, placeSlug, spot, locale }: {
    place: { name: string; region: string };
    /** 撮影地の頁。日常の写真は一覧に入らないので null（字だけ） */
    placeHref: string | null;
    /** 撮影地の「行きたい」の鍵（撮影地の頁と同じ） */
    placeSlug: string;
    spot: SpotLink | null;
    locale: "ja" | "en";
}) {
    if (!place.name && !spot) return null;
    const en = locale === "en";
    const joined = !!spot && placeSharesSpotName(place.name, spot.name);
    const region = place.region || (joined ? spot.region : "");
    const words = (
        <>
            <MapPinIcon aria-hidden="true" className={ICON} />
            <span className="flex min-w-0 flex-wrap gap-x-[6px]">
                <span className="break-words font-medium text-white">{place.name}</span>
                {region && <span className="text-text-3">{region}</span>}
            </span>
        </>
    );
    const wish = spot
        ? <SaveSpotButton slug={spot.slug} name={spot.name} locale={locale} kind="spot" variant="pill" />
        : placeHref && <SaveSpotButton slug={placeSlug} name={place.name} locale={locale} variant="pill" />;
    const spotRow = spot && (
        <Link href={`/spots/${spot.slug}`} prefetch={false} data-testid="photo-place-spot"
              aria-label={en ? `Photo spot: ${spot.name}` : `観光スポット: ${spot.name}`}
              className={`${LINK} ${joined ? "" : "grow"}`} style={TAP}>
            {!joined && <BookOpenIcon aria-hidden="true" className={ICON} />}
            <span className="flex min-w-0 flex-wrap gap-x-[6px]">
                <span>{en ? "Photo spot" : "観光スポット"}</span>
                {!joined && <span className="break-words font-medium text-white">{spot.name}</span>}
            </span>
            <ChevronRightIcon aria-hidden="true" className={CHEVRON} />
        </Link>
    );
    return (
        <div className="mt-1" data-testid="photo-place">
            {place.name && (
                <div className={LINE}>
                    {placeHref ? (
                        <Link href={placeHref} prefetch={false} className={`${LINK} grow`} style={TAP} data-testid="photo-place-open">
                            {words}
                            {!joined && <ChevronRightIcon aria-hidden="true" className={CHEVRON} />}
                        </Link>
                    ) : <p className="m-0 flex min-h-[44px] min-w-0 grow items-center gap-1.5 text-sm text-text-2">{words}</p>}
                    {joined && spotRow}
                    {(joined || !spot) && wish}
                </div>
            )}
            {spot && !joined && <div className={LINE}>{spotRow}{wish}</div>}
        </div>
    );
}
