"use client";

import React, { useCallback, useEffect } from "react";
import Link from "next/link";
import { ChevronLeftIcon, ChevronRightIcon, MapPinIcon } from "@heroicons/react/24/outline";
import type { MapPhoto } from "../components/PhotoMap";
import { getLocalizedParagraphs } from "../../lib/data/photos";
import { photoLinkTitle, photoTitleFor } from "../../lib/utils/photoTitle";
import { formatStoredDateTime } from "../../lib/utils/photoDate";
import { publicImageUrl } from "../../lib/utils/seo";
import { ROUTES } from "../../lib/routes";
import { isBehindPriorityOverlay } from "../../lib/hooks/useFocusTrap";
import MapSheetFrame, { SheetClose } from "./MapSheetFrame";
import { SHEET_MAIN, SHEET_SUB } from "./MapSpotSheet";

/** 関連写真のサムネを並べる数。これを超えたぶんは「+N」に畳む */
const RELATED_SHOWN = 3;

export type MapPhotoSheetProps = {
    photos: readonly MapPhoto[];
    index: number;
    onIndexChange: (next: number) => void;
    onClose: () => void;
    locale: "ja" | "en";
    /** 同じ撮影地の別の写真（この写真自身は含まない） */
    related?: readonly MapPhoto[];
    /** 同じ撮影地の写真の総数（この写真を含む）。「+N」の N を出すのに使う */
    relatedTotal?: number;
    /** 「撮影地を見る」の行き先（`/location/<スラッグ>`）。無ければ出さない */
    relatedHref?: string;
};

/**
 * 地図で押した写真のピンの中身（板 Map_main_sp_photo_sheet）。**地図の中には描かない**——地図の高さに縛られて
 * 枠の外へ出たり、画像が遅れて入るたびに測り直しが走ったりする（以前のポップアップで踏んだ）。
 *
 * スマホは `MapPinCard`（低い札）から開く。写真を左、字を右。PC（左の列の札）は写真が幅いっぱい。同じピンに何枚かあるときは、上の矢印と左右のキーで送る
 */
export default function MapPhotoSheet({
    photos, index, onIndexChange, onClose, locale, related = [], relatedTotal = 0, relatedHref = "", strip = false,
}: MapPhotoSheetProps & {
    /** 束の写真を小さく並べて選べるようにする（スマホの「N枚の写真を見る」） */
    strip?: boolean;
}) {
    const en = locale === "en";
    const total = photos.length;
    // **範囲に丸める。** 束が描き直されて枚数が減ったときに、
    // `photos[index]` が undefined になって画面ごと落ちるのを防ぐ
    const safeIndex = total === 0 ? 0 : Math.min(Math.max(index, 0), total - 1);
    const photo = photos[safeIndex];

    const go = useCallback((delta: number) => {
        if (total < 2) return;
        // 端では折り返す（モーダルの前後送りと同じ）
        onIndexChange((safeIndex + delta + total) % total);
    }, [safeIndex, total, onIndexChange]);

    // 左右で送る。**capture で拾う**——地図を押した直後は地図の容器にフォーカスが
    // 移っていることがあり、その間の矢印は地図の部品（MapLibre の keyboard など）が
    // 受けて止める（地図が動く）。bubble で張るとここへ届かない。**入力欄の中の矢印は触らない**（同じ画面に
    // 検索欄・投稿シートの入力欄が開きうる。カーソル移動を横取りしない）
    useEffect(() => {
        const onKey = (e: KeyboardEvent) => {
            if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
            // 同意画面が上にある間は、見えない裏の写真を送らない
            if (isBehindPriorityOverlay()) return;
            const t = e.target as HTMLElement | null;
            if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
            // PC は一覧のタブがシートの隣に見えている。タブの上の矢印はタブのもの（選んでいない側へは矢印でしか行けない）
            if (t?.closest?.("[role=tablist]")) return;
            e.preventDefault();
            e.stopPropagation();   // 地図を動かさない（シートが開いている間は送りが優先）
            go(e.key === "ArrowRight" ? 1 : -1);
        };
        window.addEventListener("keydown", onKey, true);
        return () => window.removeEventListener("keydown", onKey, true);
    }, [go]);

    if (!photo) return null;

    // 題が無い（「無題」を含む）写真は「<撮影地>の写真」/「写真」（`photoTitleFor`。
    // 写真ページの `<title>` と同じ言い方）。札の形は変えない——文字だけ
    const title = photoTitleFor(photo, en ? "en" : "ja").text;
    const location = typeof photo.location === "string" ? photo.location.trim() : "";
    // 説明は1段落だけ出す（シートは一覧の入口で、全文は個別ページ）
    const description = getLocalizedParagraphs(photo.description, locale)[0] ?? "";
    // 撮影日。owner が入力した `date` を先に見て、無ければ EXIF。
    // **`toLocaleString` は使わない**——静的書き出しは UTC で走るので、
    // 閲覧者のゾーンとの食い違いでハイドレーションがずれ、日付だけの値は
    // UTC より西で前日になる（`lib/utils/photoDate.ts`）
    const date = formatStoredDateTime(photo.date, locale)
        ?? formatStoredDateTime(photo.exif?.dateTimeOriginal, locale)
        ?? "";
    const thumb = photo.thumbSrc || photo.src;
    const shown = related.slice(0, RELATED_SHOWN);
    // 「+N」は**並べた3枚の先にまだ在る枚数**。総数から、この写真と並べたぶんを引く
    const more = Math.max(0, relatedTotal - 1 - shown.length);

    // 写真の縦横の比。分からない古い写真は 4:3 の枠に全体を収める
    const ratio = photo.width && photo.height ? `${photo.width} / ${photo.height}` : "4 / 3";
    const close = <SheetClose label={en ? "Close this photo" : "この写真を閉じる"} onClose={onClose} className={total > 1 ? "" : "-mt-2.5"} />;
    const arrow = "inline-flex items-center justify-center w-[44px] h-[44px] rounded-full text-white hover:bg-white/10 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent";

    return (
        <MapSheetFrame label={en ? "Photo at this location" : "この撮影地の写真"} testId="map-photo-sheet" onClose={onClose}>
            {/* 何枚目か。**1枚のときは出さない**（送れない矢印を置かない）。「×」は題と同じ行へ */}
            {total > 1 && (
                <div className="flex items-center justify-between h-[44px]">
                    <div className="flex items-center gap-1 -ml-3">
                        <button type="button" onClick={() => go(-1)} aria-label={en ? "Previous photo" : "前の写真"} className={arrow} style={{ touchAction: "manipulation" }}>
                            <ChevronLeftIcon aria-hidden="true" className="w-[20px] h-[20px]" />
                        </button>
                        {/* 送るたびに読み上げる（見えている数字と同じことを言う） */}
                        <span className="text-text-2 tabular-nums" style={{ fontSize: "13px", lineHeight: "18px" }} aria-live="polite">{safeIndex + 1} / {total}</span>
                        <button type="button" onClick={() => go(1)} aria-label={en ? "Next photo" : "次の写真"} className={arrow} style={{ touchAction: "manipulation" }}>
                            <ChevronRightIcon aria-hidden="true" className="w-[20px] h-[20px]" />
                        </button>
                    </div>
                    {close}
                </div>
            )}

            {strip && total > 1 && (
                <ul className="flex gap-2 list-none m-0 -mx-4 px-4 pt-1 pb-3 overflow-x-auto" data-testid="map-sheet-strip">
                    {photos.map((p, i) => (
                        <li key={p.id} className="flex-none">
                            <button type="button" onClick={() => onIndexChange(i)} aria-label={photoLinkTitle(p, locale)} aria-current={i === safeIndex ? "true" : undefined}
                                    className={`block w-[56px] h-[56px] overflow-hidden rounded-lg bg-surface-4 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent ${i === safeIndex ? "ring-2 ring-white" : ""}`}
                                    style={{ touchAction: "manipulation" }}>
                                {/* eslint-disable-next-line @next/next/no-img-element */}
                                <img src={publicImageUrl(p.thumbSm || p.thumbSrc || p.src)} alt="" width={56} height={56} loading="lazy" decoding="async" className="w-full h-full object-cover" />
                            </button>
                        </li>
                    ))}
                </ul>
            )}

            <div className={`flex gap-3 items-start lg:flex-col ${total > 1 ? "" : "pt-4 lg:pt-3.5"}`}>
                <Link href={ROUTES.PHOTO(photo.id)} prefetch={false} aria-label={en ? `Open ${title}` : `「${title}」の写真を開く`}
                      className="map-sheet__thumb flex-none block w-[148px] lg:w-full rounded-lg lg:rounded-xl overflow-hidden bg-surface-4 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent">
                    {thumb && (
                        // 出す URL はサイトのドメインに揃える（`Thumb` と同じ理由）。静的書き出しなので素の img
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={publicImageUrl(thumb)} alt="" loading="lazy" decoding="async"
                             className="block w-full max-h-[190px] lg:max-h-[340px] object-contain" style={{ aspectRatio: ratio }} />
                    )}
                </Link>
                <div className="min-w-0 flex-1 lg:w-full">
                    <div className="flex items-start justify-between gap-2">
                        <Link href={ROUTES.PHOTO(photo.id)} prefetch={false} className="min-w-0 font-semibold text-white hover:text-white/80 wrap-anywhere"
                              style={{ fontSize: "17px", lineHeight: "24px" }}>
                            {title}
                        </Link>
                        {total === 1 && close}
                    </div>
                    {location && (
                        <p className="m-0 mt-1 flex items-start gap-1.5 text-text-2" style={{ fontSize: "13px", lineHeight: "18px" }}>
                            <MapPinIcon aria-hidden="true" className="flex-none w-[16px] h-[16px] mt-px text-accent" />
                            <span className="font-serif font-bold wrap-anywhere">{location}</span>
                        </p>
                    )}
                    {date && <p className="m-0 mt-2 text-text-3 tabular-nums" style={{ fontSize: "12px", lineHeight: "16px" }}>{date}</p>}
                </div>
            </div>

            {description && (
                // 2行で切る（ここは入口で、全文は写真の頁）
                <p className="map-sheet__desc m-0 mt-3 text-text-2 wrap-anywhere line-clamp-2" style={{ fontSize: "13px", lineHeight: "18px" }}>{description}</p>
            )}

            {/* 同じ撮影地の別の写真。**実データだけ**——無ければ欄ごと出さない */}
            {shown.length > 0 && (
                <div className="mt-3 flex flex-wrap items-center gap-2">
                    <p id="map-sheet-related" className="m-0 mr-1 text-text-3" style={{ fontSize: "12px", lineHeight: "16px" }}>{en ? "Photos of the same place" : "同じ撮影地の写真"}</p>
                    <ul className="flex gap-2 list-none m-0 p-0" aria-labelledby="map-sheet-related" data-testid="map-sheet-related">
                        {shown.map((r) => (
                            <li key={r.id}>
                                <Link href={ROUTES.PHOTO(r.id)} prefetch={false} aria-label={photoLinkTitle(r, locale)}
                                      className="block w-[48px] h-[48px] overflow-hidden rounded-md bg-surface-4 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent">
                                    {/* eslint-disable-next-line @next/next/no-img-element */}
                                    <img src={publicImageUrl(r.thumbSm || r.thumbSrc || r.src)} alt="" width={48} height={48} loading="lazy" decoding="async" className="w-full h-full object-cover" />
                                </Link>
                            </li>
                        ))}
                        {more > 0 && relatedHref && (
                            <li>
                                <Link href={relatedHref} prefetch={false} aria-label={en ? `See ${more} more photos of the same place` : `同じ撮影地の写真をあと${more}枚見る`}
                                      className="flex items-center justify-center w-[48px] h-[48px] rounded-md bg-white/10 text-text-2 tabular-nums hover:bg-white/20 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent"
                                      style={{ fontSize: "13px" }}>
                                    +{more}
                                </Link>
                            </li>
                        )}
                    </ul>
                </div>
            )}

            {/* 撮影地が無い写真では「撮影地を見る」の行き先が作れないので、「写真を見る」だけを幅いっぱいに */}
            <div className="flex gap-2 mt-4">
                <Link href={ROUTES.PHOTO(photo.id)} prefetch={false} className={`flex-1 ${SHEET_MAIN}`} style={{ touchAction: "manipulation" }}>
                    {en ? "See photo" : "写真を見る"}
                </Link>
                {relatedHref && (
                    <Link href={relatedHref} prefetch={false} className={SHEET_SUB} style={{ touchAction: "manipulation" }} data-testid="map-sheet-location-link">
                        {en ? "See place" : "撮影地を見る"}
                    </Link>
                )}
            </div>
        </MapSheetFrame>
    );
}
