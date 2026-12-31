"use client";

import React from "react";
import Link from "next/link";
import { ChevronRightIcon } from "@heroicons/react/24/outline";
import { CameraIcon } from "@heroicons/react/24/solid";
import type { SpotPin } from "../../lib/data/spotLink";
import { ROUTES } from "../../lib/routes";
import { useSpotCover } from "../../lib/hooks/useSpotCover";
import type { SavedSpots } from "../../lib/hooks/useSavedSpots";
import { directionsUrl } from "../../lib/utils/photoTrip";
import SaveSpotButton from "../components/SaveSpotButton";
import SpotPhoto, { usePhotoFailed } from "../components/SpotPhoto";
import TopicCreditLine from "../components/TopicCreditLine";
import PlaceName from "../components/PlaceName";
import { BTN_LINE } from "../components/buttonStyles";
import MapSheetFrame, { SheetClose } from "./MapSheetFrame";

/**
 * 地図で**観光スポットのピン**を押したときに出る中身。
 *
 * 写真は押したあとにその1件だけ取りに行き（`useSpotCover`）、**切り抜かずに**出す。出典は写真と必ず一緒に
 * （CC BY・CC BY-SA の条件）。届くまでと、代表写真の無い所は、写真と出典の欄ごと出さない。
 * 縦長の写真と、低い画面のスマホでは、写真を左、字を右に並べる（シートが地図を覆いきらない）。
 * することは iOS の札と同じ順: 行きたい（主）と経路を同じ幅で並べ、その下に頁へのリンク。写真と名前も頁へ開く。
 *
 * **「人気」「評価」「訪問者数」は出さない**——数えていないものを出さない（owner の指示 2026-09-22）
 */
export default function MapSpotSheet({ spot, onClose, locale, saved }: {
    spot: SpotPin;
    onClose: () => void;
    locale: "ja" | "en";
    /** 頁が1回だけ引いた行きたい場所。無ければボタンが自分で引く */
    saved?: SavedSpots;
}) {
    const en = locale === "en";
    const href = `${ROUTES.SPOTS}/${spot.slug}`;
    const found = useSpotCover(spot.slug);
    const [failed, onFail] = usePhotoFailed(found?.src);
    const cover = failed ? null : found;
    const tall = !!cover && cover.height > cover.width;
    // 横に並べる形: 縦長の写真はいつも、横長は低い画面のスマホだけ（`map-sheet__low`）
    const beside = tall ? "flex gap-3 items-start" : "map-sheet__low";
    const photoBox = tall ? "flex-none w-[40%] max-w-[160px]" : "map-sheet__low-photo";

    return (
        <MapSheetFrame label={en ? "Photo spot" : "この観光スポット"} testId="map-spot-sheet" onClose={onClose}>
            <div className="flex items-center justify-between h-[44px]">
                {/* 地図のピンと同じ印。確かめていない行は、そう名乗る */}
                <p className="m-0 flex items-center gap-2 eyebrow text-text-2">
                    <span aria-hidden="true" className="inline-flex items-center justify-center w-[24px] h-[24px] rounded-full bg-accent text-ink">
                        <CameraIcon className="w-[14px] h-[14px]" />
                    </span>
                    {spot.draft ? (en ? "Draft (unreviewed)" : "下書き（未確認）") : (en ? "Photo spot" : "観光スポット")}
                </p>
                <SheetClose label={en ? "Close this photo spot" : "この観光スポットを閉じる"} onClose={onClose} />
            </div>
            <div className={cover ? beside : ""}>
                {cover && (
                    <div className={photoBox}>
                        <Link href={href} prefetch={false} className="block overflow-hidden rounded-xl bg-surface-4 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent" style={{ aspectRatio: `${cover.width} / ${cover.height}` }} data-testid="map-spot-photo">
                            <SpotPhoto src={cover.src} alt={cover.alt} cell={cover.width / cover.height} onFail={onFail}
                                       sizes={tall ? "160px" : "(min-width: 64rem) 326px, (min-width: 37rem) 560px, calc(100vw - 32px)"}
                                       className="block w-full h-full object-contain" />
                        </Link>
                        {!tall && cover.credit && <TopicCreditLine credit={cover.credit} en={en} className="mt-2" />}
                    </div>
                )}
                <div className="min-w-0 flex-1">
                    <div className={`flex flex-wrap items-baseline gap-x-3 gap-y-1 lg:flex-col ${cover && !tall ? "map-sheet__low-text mt-2" : ""}`}>
                        <p className="m-0 font-serif font-bold text-white" style={{ fontSize: "22px", lineHeight: "28px" }}><Link href={href} prefetch={false} className="hover:text-white/80 rounded focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent"><PlaceName name={spot.name} /></Link></p>
                        {spot.region && <p className="m-0 text-text-2" style={{ fontSize: "13px", lineHeight: "18px" }}>{spot.region}</p>}
                    </div>
                    {tall && cover?.credit && <TopicCreditLine credit={cover.credit} en={en} className="mt-2" />}
                </div>
            </div>
            {/* 読めなかった回は、ボタンの代わりに断りの字が出るので1列に */}
            <div className={`grid gap-2 mt-3 ${saved?.failed ? "" : "grid-cols-2"}`}>
                {/* 写真のある画面の主ボタンは白 */}
                <SaveSpotButton slug={spot.slug} name={spot.name} locale={locale} kind="spot" variant="primary" compact
                                place={spot.region || undefined} image={cover?.src} spots={saved} />
                <a href={directionsUrl({ lat: spot.lat, lng: spot.lng }) ?? undefined} target="_blank" rel="noopener noreferrer" data-testid="map-spot-directions"
                   aria-label={en ? "Directions (Google Maps)" : "経路を調べる（Google マップ）"}
                   className={SHEET_SUB} style={{ touchAction: "manipulation" }}>
                    {en ? "Directions" : "経路"}
                </a>
            </div>
            <Link href={href} prefetch={false} data-testid="map-spot-guide-link"
                  className="flex items-center justify-between min-h-[44px] mt-3 border-t border-line font-semibold text-white hover:text-white/80 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent"
                  style={{ fontSize: "15px", lineHeight: "20px", touchAction: "manipulation" }}>
                {en ? "See photo spot" : "観光スポットを見る"}
                <ChevronRightIcon aria-hidden="true" className="flex-none w-[16px] h-[16px] text-text-3" />
            </Link>
        </MapSheetFrame>
    );
}

const SHEET_BTN = "inline-flex items-center justify-center whitespace-nowrap focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent";
/** シートの主ボタン（白・44）と、横に並べる線のボタン */
export const SHEET_MAIN = `${SHEET_BTN} min-h-[44px] px-[20px] text-[15px] font-semibold rounded-full bg-primary text-ink hover:brightness-110`;
export const SHEET_SUB = `${SHEET_BTN} ${BTN_LINE} hover:bg-white/10`;
