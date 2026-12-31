"use client";

import React, { useRef } from "react";
import { MedalArt, MedalName, formatMedalDate } from "../../components/MedalShelf";
import SheetFrame, { SheetTitle } from "../../components/SheetFrame";
import SpacedParts from "../../components/SpacedParts";
import { BTN_LINE } from "../../components/buttonStyles";
import type { BadgeProgressEntry, ShelfItem } from "../../../lib/data/badgeShelf";
import { countLine, howTo } from "./badgeGuide";

/** 棚のメダルを1つ押したときのシート。まだのものは、もらい方。持っているものは、取った日と今の数 */
export default function MedalSheet({ item, at, progress, locale, onClose }: {
    item: ShelfItem;
    /** いまの段を取った日（ISO） */
    at?: string;
    progress: BadgeProgressEntry | undefined;
    locale: "ja" | "en";
    onClose: () => void;
}) {
    const en = locale === "en";
    const closeRef = useRef<HTMLButtonElement | null>(null);
    const date = item.owned && at ? formatMedalDate(at, locale) : "";
    const count = item.owned ? countLine(item.key, progress, locale) : null;
    return (
        <SheetFrame labelledBy="medal-sheet-title" onClose={onClose} initialFocusRef={closeRef} testId="medal-sheet">
            <div className="flex flex-col items-center text-center">
                <MedalArt item={{ ...item, owned: true }} className="w-[150px] h-[150px]" />
                <div className="mt-4"><SheetTitle id="medal-sheet-title"><MedalName label={item.label} /></SheetTitle></div>
                {item.owned ? (
                    <>
                        {date && <p className="m-0 mt-1.5 text-sm text-text-2 tabular-nums">{en ? `Earned ${date}` : `${date}に受け取りました`}</p>}
                        {count && <p className="m-0 mt-3 text-sm text-white tabular-nums"><SpacedParts parts={count} /></p>}
                        {item.sub && <p className="m-0 mt-1 text-sm text-text-2 tabular-nums">{item.sub}</p>}
                    </>
                ) : (
                    <p className="m-0 mt-1.5 text-base leading-[26px] text-text-2 whitespace-pre-line [word-break:auto-phrase]">{howTo(item.key, progress, locale)}</p>
                )}
            </div>
            <button ref={closeRef} type="button" onClick={onClose} style={{ touchAction: "manipulation" }}
                    className={`${BTN_LINE} mt-6 w-full transition hover:bg-white/5 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent`}>
                {en ? "Close" : "閉じる"}
            </button>
        </SheetFrame>
    );
}
