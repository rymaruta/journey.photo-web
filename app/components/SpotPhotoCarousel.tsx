"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ChevronLeftIcon, ChevronRightIcon } from "@heroicons/react/24/outline";
import type { Photo } from "@/lib/data/photos";
import { ROUTES } from "@/lib/routes";
import { photoFrameAspect } from "@/lib/utils/editorialLayout";
import { photoAltText } from "@/lib/utils/photoAlt";
import { usePlaceTable } from "@/lib/hooks/usePlaceTable";
import { photoOwnTitle } from "@/lib/utils/photoTitle";
import { SPOT_HERO_SINGLE_SIZES, SPOT_HERO_SIZES } from "./gridSizes";
import { PhotoZoomSource } from "./PhotoZoom";
import Thumb from "./Thumb";

/** 写真と写真の間（px） */
const GAP = 4;

const ARROW = "inline-flex h-11 w-11 items-center justify-center rounded-full text-white hover:bg-white/10 transition-colors focus:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent";

/** 修飾キー付きや右クリックは、ブラウザの動き（新しいタブなど）に任せる */
export function openInPlace(e: React.MouseEvent, open: () => boolean) {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
    if (open()) e.preventDefault();
}

/**
 * **撮影地の頁のいちばん上の写真**（2026-12-26 の板 Collections_location）。写真の上には何も載せない。
 *
 *   スマホ  端から端。横に送り、右に次の写真をのぞかせる（36px）。題と投稿者、「1 / 5」はその下の行
 *   PC      左の列いっぱい・角 14。前後のボタンも下の行。左右のキーでも送れる
 *
 * 枠の比は1枚目に合わせ、ほかの写真は切らずに中へ収める（送っても下の字が動かない）。
 * 並びは渡された順（投稿の新しい順）で、運営が選んだ「注目」ではない。
 * 絵は今の前後だけ読む。リンクと名前は「この撮影地の写真」の帯が全部持つ
 */
export default function SpotPhotoCarousel({ photos, locale, onOpen }: {
    photos: Photo[]; locale: "ja" | "en"; onOpen: (photoId: string) => boolean;
}) {
    usePlaceTable();
    const en = locale === "en";
    const n = photos.length;
    const [shown, setShown] = useState(0);
    const boxRef = useRef<HTMLUListElement>(null);
    /** ボタンやキーで送っている行き先。着くまでの途中の位置で数を書き換えない */
    const target = useRef<number | null>(null);
    const settle = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
    useEffect(() => () => clearTimeout(settle.current), []);
    /** 写真のリンクに焦点があるまま送ったか。離れた写真のリンクは消えるので、焦点を次の写真へ渡す（続けて矢印が効く） */
    const carryFocus = useRef(false);
    useEffect(() => {
        if (!carryFocus.current) return;
        carryFocus.current = false;
        boxRef.current?.children[shown]?.querySelector("a")?.focus({ preventScroll: true });
    }, [shown]);

    const step = () => (boxRef.current?.firstElementChild as HTMLElement | null)?.offsetWidth ?? 0;
    const sync = useCallback(() => {
        const el = boxRef.current;
        const w = step();
        if (!el || !w) return;
        setShown(Math.min(n - 1, Math.max(0, Math.round(el.scrollLeft / (w + GAP)))));
    }, [n]);
    const onScroll = () => {
        clearTimeout(settle.current);
        settle.current = setTimeout(() => { target.current = null; sync(); }, 120);
        if (target.current === null) sync();
    };
    const go = (delta: number) => {
        const next = (shown + delta + n) % n;
        // 端で折り返すときは、間の写真を全部流さない
        const wrap = Math.abs(next - shown) > 1;
        const still = typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches;
        target.current = next;
        carryFocus.current = !!boxRef.current?.contains(document.activeElement);
        setShown(next);
        boxRef.current?.scrollTo?.({ left: next * (step() + GAP), behavior: wrap || still ? "instant" : "smooth" });
    };

    if (n === 0) return null;
    const { frame } = photoFrameAspect(photos[0]);
    const now = photos[shown] ?? photos[0];
    const title = photoOwnTitle(now, locale);
    const near = shown === 0 ? 1 : 2;

    return (
        <section aria-label={en ? "Photos of this place" : "この撮影地の写真"} className="m-0 min-w-0"
                 onKeyDown={(e) => {
                     if (n < 2 || (e.key !== "ArrowLeft" && e.key !== "ArrowRight")) return;
                     e.preventDefault();
                     go(e.key === "ArrowLeft" ? -1 : 1);
                 }}>
            <ul ref={boxRef} onScroll={onScroll} onPointerDown={() => { target.current = null; }}
                className="relative -mx-4 flex gap-1 overflow-x-auto no-scrollbar snap-x snap-mandatory p-0 sm:-mx-6 lg:mx-0 lg:rounded-xl"
                style={{ listStyle: "none" }} data-testid="spot-carousel">
                {photos.map((p, i) => {
                    const { exact } = photoFrameAspect(p);
                    return (
                        <li key={p.id} aria-hidden={i !== shown} className={`m-0 flex-shrink-0 snap-start p-0 ${n > 1 ? "w-[calc(100%-40px)] lg:w-full" : "w-full"}`}>
                            <div className="relative w-full overflow-hidden lg:max-h-[680px]"
                                 style={{
                                     aspectRatio: String(Number(frame.toFixed(4))),
                                     // 比の違う写真の余りは、その写真の色（右にのぞくのが真っ黒にならない）。大きさの分からない写真は黒に近い地
                                     backgroundColor: exact ? (p.dominantColor ?? "var(--color-surface-4)") : "var(--color-surface)",
                                 }}>
                                {Math.abs(i - shown) <= near && (
                                    <Link href={ROUTES.PHOTO(p.id)} prefetch={false} tabIndex={i === shown ? undefined : -1}
                                          aria-label={en ? "Open this photo" : "この写真を開く"}
                                          onClick={(e) => openInPlace(e, () => onOpen(p.id))}
                                          className="absolute inset-0 block focus:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent"
                                          style={{ touchAction: "manipulation", WebkitTapHighlightColor: "transparent" }}>
                                        <PhotoZoomSource photoId={p.id}>
                                            <Thumb photo={p} alt={photoAltText(p, locale)} sizes={n > 1 ? SPOT_HERO_SIZES : SPOT_HERO_SINGLE_SIZES}
                                                   // 検索から来た人の最初の画面でいちばん大きい絵
                                                   priority={i === 0} className="object-contain!" />
                                        </PhotoZoomSource>
                                    </Link>
                                )}
                            </div>
                        </li>
                    );
                })}
            </ul>
            <div className="mt-2 flex items-center justify-between gap-3 text-xs text-text-3 lg:mt-1 lg:min-h-11" data-testid="spot-carousel-caption">
                <p className="m-0 min-w-0">
                    {title && (
                        <Link href={ROUTES.PHOTO(now.id)} prefetch={false} onClick={(e) => openInPlace(e, () => onOpen(now.id))}
                              className="relative mr-3 text-accent underline underline-offset-4 decoration-accent/60 wrap-anywhere hover:text-white before:absolute before:inset-x-0 before:-inset-y-[15px] before:content-['']"
                              style={{ touchAction: "manipulation" }}>{title}</Link>
                    )}
                    {now.displayName?.trim() && <span className="inline-block">{en ? "Photo: " : "写真: "}{now.displayName.trim()}</span>}
                </p>
                {n > 1 && (
                    <div className="flex flex-shrink-0 items-center lg:-mr-3">
                        <button type="button" onClick={() => go(-1)} aria-label={en ? "Previous photo" : "前の写真"} className={`${ARROW} max-lg:hidden`} style={{ touchAction: "manipulation" }}>
                            <ChevronLeftIcon className="h-5 w-5" aria-hidden />
                        </button>
                        {/* 送るたびに読むのは下の1文だけ */}
                        <span className="text-center text-text-2 tabular-nums lg:min-w-10 lg:text-sm" aria-hidden="true" data-testid="spot-hero-count">{shown + 1} / {n}</span>
                        <button type="button" onClick={() => go(1)} aria-label={en ? "Next photo" : "次の写真"} className={`${ARROW} max-lg:hidden`} style={{ touchAction: "manipulation" }}>
                            <ChevronRightIcon className="h-5 w-5" aria-hidden />
                        </button>
                        <p className="sr-only" aria-live="polite">{en ? `Photo ${shown + 1} of ${n}` : `${n}枚中 ${shown + 1}枚目`}</p>
                    </div>
                )}
            </div>
        </section>
    );
}
