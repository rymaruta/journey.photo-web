"use client";

import React from "react";
import Link from "next/link";
import { CameraIcon } from "@heroicons/react/24/solid";
import type { SpotPin } from "../../lib/data/spotLink";
import { ROUTES } from "../../lib/routes";
import { useSpotCover } from "../../lib/hooks/useSpotCover";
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
 *
 * **「人気」「評価」「訪問者数」は出さない**——数えていないものを出さない（owner の指示 2026-09-22）
 */
export default function MapSpotSheet({ spot, onClose, locale }: {
    spot: SpotPin;
    onClose: () => void;
    locale: "ja" | "en";
}) {
    const en = locale === "en";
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
                        <span className="block overflow-hidden rounded-xl bg-surface-4" style={{ aspectRatio: `${cover.width} / ${cover.height}` }} data-testid="map-spot-photo">
                            <SpotPhoto src={cover.src} alt={cover.alt} cell={cover.width / cover.height} onFail={onFail}
                                       sizes={tall ? "160px" : "(min-width: 64rem) 326px, (min-width: 37rem) 560px, calc(100vw - 32px)"}
                                       className="block w-full h-full object-contain" />
                        </span>
                        {!tall && cover.credit && <TopicCreditLine credit={cover.credit} en={en} className="mt-2" />}
                    </div>
                )}
                <div className="min-w-0 flex-1">
                    <div className={`flex flex-wrap items-baseline gap-x-3 gap-y-1 lg:flex-col ${cover && !tall ? "map-sheet__low-text mt-2" : ""}`}>
                        <p className="m-0 font-serif font-bold text-white" style={{ fontSize: "22px", lineHeight: "28px" }}><PlaceName name={spot.name} /></p>
                        {spot.region && <p className="m-0 text-text-2" style={{ fontSize: "13px", lineHeight: "18px" }}>{spot.region}</p>}
                    </div>
                    {tall && cover?.credit && <TopicCreditLine credit={cover.credit} en={en} className="mt-2" />}
                </div>
            </div>
            <div className="flex flex-wrap items-start gap-2 mt-3">
                {/* 写真のある画面の主ボタンは白 */}
                <Link href={`${ROUTES.SPOTS}/${spot.slug}`} prefetch={false} data-testid="map-spot-guide-link"
                      className={`flex-1 ${SHEET_MAIN}`} style={{ touchAction: "manipulation" }}>
                    {en ? "See photo spot" : "観光スポットを見る"}
                </Link>
                <SaveSpotButton slug={spot.slug} name={spot.name} locale={locale} kind="spot" place={spot.region || undefined}
                                image={cover?.src} />
            </div>
        </MapSheetFrame>
    );
}

const SHEET_BTN = "inline-flex items-center justify-center whitespace-nowrap focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent";
/** シートの主ボタン（白・44）と、横に並べる線のボタン */
export const SHEET_MAIN = `${SHEET_BTN} min-h-[44px] px-[20px] text-[15px] font-semibold rounded-full bg-primary text-ink hover:brightness-110`;
export const SHEET_SUB = `${SHEET_BTN} ${BTN_LINE} hover:bg-white/10`;
