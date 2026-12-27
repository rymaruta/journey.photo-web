"use client";

import React from "react";
import Link from "next/link";
import { ChevronDownIcon } from "@heroicons/react/24/outline";
import type { Photo, Locale } from "@/lib/data/photos";
import { ROUTES } from "@/lib/routes";
import { photoAltText } from "@/lib/utils/photoAlt";
import { BTN_LINE } from "../buttonStyles";
import Thumb from "../Thumb";
import { PhotoZoomSource } from "../PhotoZoom";
import { HOME_GRID_COLUMN_SIZES, HOME_GRID_SIZES } from "../gridSizes";
import { currentPlace, forgetCameBack, peekCameBack } from "@/lib/utils/returnState";

/** 最初に見せる数（PC 6列×2段、スマホ 3列×4段） */
export const HOME_GRID_FIRST = 12;

/** 続きを開いた格子の名前。写真の頁から「戻る」で帰ったときに開いた形へ戻す（畳むと、見ていた写真が消える） */
const openedGrids = new Set<string>();

/**
 * **残りの写真の詰めた格子**（正方形・間 4・角 6・2026-12-26 の板 Home）。最初は 12 枚を見せ、ボタンでその場に続きを開く。
 *
 * **写真のリンクは、見えない続きも最初から全部 HTML に出す**（検索の入口）。隠している間は画像を読みに行かない（`loading="lazy"`）。
 * 続きを開いて写真の頁へ行き、「戻る」で帰ったときは、開いたまま出す（`gridId` で格子を見分ける）。
 * 写真の上には字を重ねない（撮影地は読み上げの名前＝`alt` が持つ）
 */
export default function HomePhotoGrid({ gridId, photos, locale, layout = "page", moreLabel }: {
    /** 1つの頁に何個も並ぶので、どの格子を開いたかを分ける名前 */
    gridId: string;
    photos: readonly Photo[];
    locale: Locale;
    /** `page` は PC で 6 列、`column`（640 の列）は 3 列のまま */
    layout?: "page" | "column";
    moreLabel: string;
}) {
    const [open, setOpen] = React.useState(false);
    const list = React.useRef<HTMLUListElement>(null);
    // 描いたあと、画面に出る前に戻す。最初の描画は畳んだ形なので、静的な HTML と食い違わない
    React.useLayoutEffect(() => {
        const at = currentPlace();
        if (!peekCameBack(at)) openedGrids.delete(gridId);
        // eslint-disable-next-line react-hooks/set-state-in-effect -- 戻ったときの1回だけ。描画中に読むと水和が食い違う
        else if (openedGrids.has(gridId)) setOpen(true);
        return () => forgetCameBack(at);
    }, [gridId]);
    if (photos.length === 0) return null;
    const rest = photos.length - HOME_GRID_FIRST;
    const showRest = () => {
        setOpen(true);
        openedGrids.add(gridId);
        // 押したボタンは消えるので、開いた最初の1枚へ焦点を渡す（キーボードと読み上げが頁の頭へ戻らない）
        requestAnimationFrame(() => list.current?.children[HOME_GRID_FIRST]?.querySelector("a")?.focus({ preventScroll: true }));
    };
    return (
        <>
            <ul ref={list} className={`m-0 p-0 grid grid-cols-3 ${layout === "page" ? "lg:grid-cols-6" : ""}`} style={{ gap: 4, listStyle: "none" }} data-testid="home-photo-grid">
                {photos.map((p, i) => (
                    <li key={p.id} className="m-0 p-0 min-w-0" hidden={!open && i >= HOME_GRID_FIRST}>
                        <Link href={ROUTES.PHOTO(p.id)} prefetch={false} data-photo-id={p.id}
                              className="relative block overflow-hidden rounded-xs focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent"
                              style={{ aspectRatio: "1 / 1", backgroundColor: p.dominantColor ?? "var(--color-surface-4)", touchAction: "manipulation" }}>
                            {/* 押すと、ここから写真が広がって開く（`PhotoZoomSource`） */}
                            <PhotoZoomSource photoId={p.id}>
                                <Thumb photo={p} alt={photoAltText(p, locale)} sizes={layout === "page" ? HOME_GRID_SIZES : HOME_GRID_COLUMN_SIZES} cellAspect={1} />
                            </PhotoZoomSource>
                        </Link>
                    </li>
                ))}
            </ul>
            {!open && rest > 0 && (
                <div className={layout === "page" ? "mt-4 lg:mt-6 lg:flex lg:justify-center" : "mt-4"}>
                    <button type="button" onClick={showRest} data-testid="home-photo-grid-more"
                            className={`${BTN_LINE} w-full ${layout === "page" ? "lg:w-auto" : ""} inline-flex items-center justify-center gap-2 hover:bg-white/5 transition-colors focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent`}
                            style={{ lineHeight: "20px", touchAction: "manipulation" }}>
                        {moreLabel}
                        <span className="font-normal text-text-3 tabular-nums">{locale === "en" ? `${rest} more` : `あと${rest}枚`}</span>
                        <ChevronDownIcon aria-hidden="true" style={{ width: 20, height: 20 }} />
                    </button>
                </div>
            )}
        </>
    );
}
