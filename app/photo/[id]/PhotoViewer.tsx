"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { HeartIcon } from "@heroicons/react/24/solid";
import { ArrowUpOnSquareIcon, HeartIcon as HeartIconOutline, MapPinIcon, XMarkIcon, ChevronLeftIcon, ChevronRightIcon } from "@heroicons/react/24/outline";
import { useFocusTrap, isBehindPriorityOverlay } from "../../../lib/hooks/useFocusTrap";
import { useEscapeKey } from "../../../lib/hooks/useEscapeKey";
import { lockBodyScroll, unlockBodyScroll } from "../../../lib/utils/scrollLock";
import { publicImageUrl } from "../../../lib/utils/seo";
import { NO_TAP, doubleTapAction, isDoubleTap, type TapMark } from "../../../lib/utils/doubleTap";
import { hapticTap } from "../../../lib/utils/haptics";
import type { PhotoImage } from "@/lib/data/photos";
import Thumb from "../../components/Thumb";

/**
 * **写真を全画面で見る**（iOS の `PhotoViewerView`・板 14 PhotoViewer・2026-10-21）。
 * 写真ページのヒーローを押すと開く。
 *
 * - 両指で広げて拡大（1〜4倍）。**離しても倍率を保つ**。拡大中は1本指で動かす
 *   （PC はホイール・トラックパッドのつまみ、キーボードの `+` `-` `0`）
 * - **2回叩いていいね**。決まりは一覧のモーダルと同じ1つ（`lib/utils/doubleTap.ts`）——
 *   いいね済みは消さない・**拡大中の2回叩きは倍率を戻す**
 * - 等倍のとき: 横に払って前後の写真、下に払って閉じる。前後の写真へ送ったら倍率を戻す
 * - Esc で閉じる・フォーカスを閉じ込める・閉じたら開いたボタンへ戻す（`useFocusTrap`）
 * - **写真には何も重ねない**（2026-12-26・板 Photo_viewer）。操作と字は帯に置く。
 *   スマホは上の帯（閉じる、枚数、共有）と下の帯（小さい写真の列、題、撮影地と撮影情報、いいね）。
 *   PC は上の帯に全部、前後だけ写真の左右の外。横向きの低い画面では、字を隠して下の帯を1段にする
 *   拡大した写真は帯の間で広がる（PC は端から端まで）
 */

export type ViewerImage = PhotoImage;

type Props = {
    images: readonly ViewerImage[];
    index: number;
    onIndexChange: (index: number) => void;
    /** 何枚目の写真の alt（題 → 撮影地。写真ページと同じ規則） */
    altFor: (index: number) => string;
    /** ダイアログの名前（写真の題か代わりの題） */
    title: string;
    /** 撮影地の名前（題が撮影地から作られていれば渡さない） */
    place?: string;
    /** 撮影設定（「24mm」「f/8」…） */
    settings?: string[];
    onShare: () => void;
    liked: boolean;
    likeCount: number;
    likePending?: boolean;
    /** いいねを切り替える（下のハート）。2回叩きは「付ける」ときだけこれを呼ぶ */
    onToggleLike: () => void;
    onClose: () => void;
    locale: "ja" | "en";
    /**
     * 閉じたときにフォーカスを戻す先（写真を包むボタン）。**明示する**——iOS の Safari は
     * ボタンを押してもフォーカスを当てないので、「開いた瞬間のフォーカス」に頼ると
     * 閉じたときにページの先頭（body）へ落ちる
     */
    restoreRef?: React.RefObject<HTMLElement | null>;
};

export const MAX_SCALE = 4;
const SWIPE_PX = 50;
const CLOSE_SWIPE_PX = 80;
/** これより動いたら「叩いた」ではなく「動かした」 */
const MOVE_SLOP = 8;

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

export default function PhotoViewer({
    images, index, onIndexChange, altFor, title, place, settings, onShare, liked, likeCount, likePending = false,
    onToggleLike, onClose, locale, restoreRef,
}: Props) {
    const en = locale === "en";
    const dialogRef = useRef<HTMLDivElement | null>(null);
    const closeRef = useRef<HTMLButtonElement | null>(null);
    const stageRef = useRef<HTMLDivElement | null>(null);
    const imgRef = useRef<HTMLImageElement | null>(null);
    const stripRef = useRef<HTMLDivElement | null>(null);

    const [scale, setScale] = useState(1);
    const [offset, setOffset] = useState({ x: 0, y: 0 });
    /** 指で動かしている最中（その間は動きの補間を切る） */
    const [gesturing, setGesturing] = useState(false);
    const [burst, setBurst] = useState(0);

    const scaleRef = useRef(scale);
    useEffect(() => { scaleRef.current = scale; }, [scale]);
    const offsetRef = useRef(offset);
    useEffect(() => { offsetRef.current = offset; }, [offset]);

    const total = images.length;
    const safeIndex = clamp(index, 0, Math.max(0, total - 1));
    const current = images[safeIndex];

    useFocusTrap(true, dialogRef, restoreRef, closeRef);
    useEscapeKey(true, onClose);
    useEffect(() => {
        lockBodyScroll();
        return () => unlockBodyScroll();
    }, []);

    const resetZoom = useCallback(() => {
        scaleRef.current = 1;
        offsetRef.current = { x: 0, y: 0 };
        setScale(1);
        setOffset({ x: 0, y: 0 });
    }, []);
    // **どの経路で送っても倍率と位置を戻す**（拡大したまま次の写真が出ない）。
    // 描画の中で前の添字と比べて戻す（エフェクトで戻すと、拡大した1コマが次の写真に出る）
    const [shownIndex, setShownIndex] = useState(safeIndex);
    if (shownIndex !== safeIndex) {
        setShownIndex(safeIndex);
        setScale(1);
        setOffset({ x: 0, y: 0 });
    }
    const lastTapRef = useRef<TapMark>(NO_TAP);
    useEffect(() => { lastTapRef.current = NO_TAP; }, [safeIndex]);

    // 送ったら、小さい写真の列も今の1枚を真ん中へ（列の中だけを動かす）
    useEffect(() => {
        const strip = stripRef.current;
        const now = strip?.children[safeIndex] as HTMLElement | undefined;
        if (strip && now) strip.scrollLeft = now.offsetLeft - (strip.clientWidth - now.offsetWidth) / 2;
    }, [safeIndex]);

    const go = useCallback((delta: number) => {
        if (total < 2) return;
        onIndexChange((safeIndex + delta + total) % total);
    }, [total, safeIndex, onIndexChange]);

    /** 拡大した写真がはみ出す分だけ動かせる（外の黒を引き出さない） */
    const clampOffset = useCallback((o: { x: number; y: number }, s: number) => {
        const stage = stageRef.current;
        const img = imgRef.current;
        if (!stage || !img) return o;
        // 写真は枠の真ん中に居るとは限らない（PC は下にだけ余白がある）ので、写真の置き場所から数える
        const axis = (at: number, size: number, frame: number, v: number) => {
            const half = (size * s) / 2, center = at + size / 2;
            return half * 2 <= frame ? 0 : clamp(v, frame - center - half, half - center);
        };
        return {
            x: axis(img.offsetLeft, img.offsetWidth, stage.clientWidth, o.x),
            y: axis(img.offsetTop, img.offsetHeight, stage.clientHeight, o.y),
        };
    }, []);

    const zoomTo = useCallback((next: number) => {
        const s = clamp(next, 1, MAX_SCALE);
        if (s <= 1.01) { resetZoom(); return; }
        const prev = scaleRef.current;
        scaleRef.current = s;
        setScale(s);
        setOffset((o) => clampOffset({ x: o.x * (s / prev), y: o.y * (s / prev) }, s));
    }, [clampOffset, resetZoom]);

    // ---- 指の操作（Pointer Events。マウス・指・ペンを同じ口で） ----
    const pointers = useRef(new Map<number, { x: number; y: number }>());
    const gesture = useRef<{
        start: { x: number; y: number; ox: number; oy: number } | null;
        pinch: { dist: number; scale: number } | null;
        moved: boolean;
        pinched: boolean;
    }>({ start: null, pinch: null, moved: false, pinched: false });

    const distance = () => {
        const [a, b] = [...pointers.current.values()];
        return Math.hypot(a.x - b.x, a.y - b.y);
    };

    const onPointerDown = (e: React.PointerEvent) => {
        if (e.pointerType === "mouse" && e.button !== 0) return;
        e.currentTarget.setPointerCapture?.(e.pointerId);
        pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
        const g = gesture.current;
        if (pointers.current.size === 1) {
            g.moved = false;
            g.pinched = false;
            g.start = { x: e.clientX, y: e.clientY, ox: offsetRef.current.x, oy: offsetRef.current.y };
        } else if (pointers.current.size === 2) {
            g.pinch = { dist: distance() || 1, scale: scaleRef.current };
            g.pinched = true;
            g.moved = true;
        }
        setGesturing(true);
    };

    const onPointerMove = (e: React.PointerEvent) => {
        if (!pointers.current.has(e.pointerId)) return;
        pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
        const g = gesture.current;
        if (pointers.current.size >= 2 && g.pinch) {
            const s = clamp(g.pinch.scale * (distance() / g.pinch.dist), 1, MAX_SCALE);
            const prev = scaleRef.current;
            scaleRef.current = s;
            setScale(s);
            setOffset((o) => clampOffset({ x: o.x * (s / prev), y: o.y * (s / prev) }, s));
            return;
        }
        if (!g.start) return;
        const dx = e.clientX - g.start.x, dy = e.clientY - g.start.y;
        if (Math.hypot(dx, dy) > MOVE_SLOP) g.moved = true;
        // 拡大中だけ写真を動かす。等倍のときは払う向きを離したときに読む
        if (scaleRef.current > 1) setOffset(clampOffset({ x: g.start.ox + dx, y: g.start.oy + dy }, scaleRef.current));
    };

    const onPointerEnd = (e: React.PointerEvent) => {
        if (!pointers.current.has(e.pointerId)) return;
        pointers.current.delete(e.pointerId);
        const g = gesture.current;
        if (pointers.current.size === 1) {
            // 2本指の片方を離した: 残った指から動かし直す（跳ねない）
            const [rest] = [...pointers.current.values()];
            g.pinch = null;
            g.start = { x: rest.x, y: rest.y, ox: offsetRef.current.x, oy: offsetRef.current.y };
            return;
        }
        if (pointers.current.size > 0) return;
        setGesturing(false);
        if (g.pinched) {
            g.pinch = null;
            if (scaleRef.current <= 1.01) resetZoom();
            return;
        }
        if (!g.start || scaleRef.current > 1 || e.type === "pointercancel") return;
        const dx = e.clientX - g.start.x, dy = e.clientY - g.start.y;
        if (Math.abs(dx) > SWIPE_PX && Math.abs(dx) > Math.abs(dy)) go(dx < 0 ? 1 : -1);
        else if (dy > CLOSE_SWIPE_PX && dy > Math.abs(dx)) onClose();
    };

    /** 叩いた（動かしていない）ときだけ。2回目なら決まりに従う */
    const onStageClick = (e: React.MouseEvent) => {
        if (gesture.current.moved) { gesture.current.moved = false; return; }
        const tap = { t: Date.now(), x: e.clientX, y: e.clientY };
        if (!isDoubleTap(lastTapRef.current, tap)) { lastTapRef.current = tap; return; }
        lastTapRef.current = NO_TAP;
        const action = doubleTapAction({ isZoomed: scaleRef.current > 1, alreadyLiked: liked });
        if (action === "resetZoom") { resetZoom(); return; }
        if (action === "like") onToggleLike();
        else hapticTap();
        setBurst(tap.t);
    };

    // ホイール・トラックパッドのつまみで拡大（ページは固定してあるので奪ってよい）。
    // React の onWheel は受け身（preventDefault が効かない）なので自分で張る
    useEffect(() => {
        const el = stageRef.current;
        if (!el) return;
        const onWheel = (e: WheelEvent) => {
            e.preventDefault();
            const factor = Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.002));
            zoomTo(scaleRef.current * factor);
        };
        el.addEventListener("wheel", onWheel, { passive: false });
        return () => el.removeEventListener("wheel", onWheel);
    }, [zoomTo]);

    // 矢印で前後・`+` `-` `0` で拡大（Esc は `useEscapeKey`）
    useEffect(() => {
        const onKey = (e: KeyboardEvent) => {
            if (isBehindPriorityOverlay()) return;
            if (e.key === "ArrowRight") { e.preventDefault(); go(1); }
            else if (e.key === "ArrowLeft") { e.preventDefault(); go(-1); }
            else if (e.key === "+" || e.key === "=") { e.preventDefault(); zoomTo(scaleRef.current * 1.5); }
            else if (e.key === "-") { e.preventDefault(); zoomTo(scaleRef.current / 1.5); }
            else if (e.key === "0") { e.preventDefault(); resetZoom(); }
        };
        window.addEventListener("keydown", onKey);
        return () => window.removeEventListener("keydown", onKey);
    }, [go, zoomTo, resetZoom]);

    if (!current) return null;
    const zoomed = scale > 1;
    const arrow = "inline-flex h-[44px] w-[44px] items-center justify-center rounded-full ring-1 ring-inset ring-line-strong text-white hover:bg-white/10 transition-colors focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent absolute top-1/2 -mt-1.5";

    return (
        <div
            ref={dialogRef}
            role="dialog"
            aria-modal="true"
            aria-label={en ? `${title} (full screen)` : `${title}（全画面）`}
            className="fixed inset-0 z-50 flex flex-col bg-black text-white select-none"
            data-testid="photo-viewer"
        >
            {/* 上の帯: 左に閉じる、真ん中に「1 / N」、右に共有（PC はその左にいいね）。時計の帯（ホーム画面から起動したとき）の下に置く */}
            <div className="relative flex-none" style={{ paddingTop: "env(safe-area-inset-top, 0px)" }}>
                <div className="relative flex h-14 items-center px-2 lg:h-16 lg:px-6">
                    <button
                        ref={closeRef}
                        type="button"
                        onClick={onClose}
                        className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center gap-2 rounded-md text-base text-white hover:text-white/80 transition-colors focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent lg:px-2"
                        style={{ touchAction: "manipulation" }}
                    >
                        <XMarkIcon aria-hidden="true" className="h-6 w-6" />
                        <span className="max-lg:sr-only">{en ? "Close" : "閉じる"}</span>
                    </button>
                    {total > 1 && (
                        <>
                            <p aria-hidden="true" className="absolute left-1/2 m-0 -translate-x-1/2 text-sm text-text-2 tabular-nums">
                                {safeIndex + 1} / {total}
                            </p>
                            <p className="sr-only" aria-live="polite">
                                {en ? `Photo ${safeIndex + 1} of ${total}` : `${total}枚中 ${safeIndex + 1}枚目`}
                            </p>
                        </>
                    )}
                    <button type="button" onClick={onShare} aria-label={en ? "Share" : "共有する"}
                            className="ml-auto inline-flex h-[44px] w-[44px] items-center justify-center rounded-md text-white hover:text-white/80 transition-colors focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent"
                            style={{ touchAction: "manipulation" }}>
                        <ArrowUpOnSquareIcon aria-hidden="true" className="h-6 w-6" />
                    </button>
                </div>
            </div>

            <div
                ref={stageRef}
                className="relative flex min-h-0 flex-1 items-center justify-center overflow-hidden lg:px-24 lg:pb-8"
                style={{ touchAction: "none", cursor: zoomed ? "grab" : "zoom-in" }}
                onPointerDown={onPointerDown}
                onPointerMove={onPointerMove}
                onPointerUp={onPointerEnd}
                onPointerCancel={onPointerEnd}
                onClick={onStageClick}
                data-testid="photo-viewer-stage"
                data-scale={scale.toFixed(2)}
            >
                <picture className="contents">
                    {current.srcAvif && <source type="image/avif" srcSet={publicImageUrl(current.srcAvif)} />}
                    <img
                        ref={imgRef}
                        key={current.src}
                        src={publicImageUrl(current.src)}
                        alt={altFor(safeIndex)}
                        draggable={false}
                        onContextMenu={(e) => e.preventDefault()}
                        className="max-w-full max-h-full object-contain"
                        style={{
                            transform: `translate3d(${offset.x}px, ${offset.y}px, 0) scale(${scale})`,
                            transition: gesturing ? "none" : "transform 200ms ease-out",
                            WebkitTouchCallout: "none",
                        }}
                    />
                </picture>
                {burst > 0 && (
                    <div key={burst} className="absolute inset-0 flex items-center justify-center pointer-events-none" aria-hidden="true">
                        <HeartIcon className="w-24 h-24 text-white drop-shadow-[0_4px_16px_rgba(0,0,0,0.5)] heart-burst"
                                   onAnimationEnd={() => setBurst(0)} />
                    </div>
                )}
            </div>

            {/* 前後（PC は写真の左右の外）。スマホは払うか、下の小さい写真で送る */}
            {total > 1 && !zoomed && (
                <div className="hidden lg:contents">
                    <button type="button" onClick={() => go(-1)} aria-label={en ? "Previous photo" : "前の写真"}
                            className={`${arrow} left-[26px]`} style={{ touchAction: "manipulation" }}>
                        <ChevronLeftIcon aria-hidden="true" className="h-5 w-5" />
                    </button>
                    <button type="button" onClick={() => go(1)} aria-label={en ? "Next photo" : "次の写真"}
                            className={`${arrow} right-[26px]`} style={{ touchAction: "manipulation" }}>
                        <ChevronRightIcon aria-hidden="true" className="h-5 w-5" />
                    </button>
                </div>
            )}

            {/* 下の帯（スマホ）。PC では帯が消え、いいねは上の帯に置かれる */}
            <div className="flex-none lg:contents" style={{ paddingBottom: "env(safe-area-inset-bottom, 0px)" }}>
                <div className="flex flex-col pb-2 [@media(max-height:500px)]:flex-row [@media(max-height:500px)]:items-center lg:contents">
                    {total > 1 && (
                        <div ref={stripRef} role="group" aria-label={en ? "Photos in this post" : "この投稿の写真"}
                             className="relative flex min-w-0 gap-1.5 overflow-x-auto no-scrollbar px-4 py-2 [@media(max-height:500px)]:flex-1 lg:hidden"
                             data-testid="photo-viewer-strip">
                            {images.map((img, i) => (
                                <button key={`${i}-${img.src}`} type="button" onClick={() => onIndexChange(i)}
                                        aria-label={en ? `Photo ${i + 1}` : `${i + 1}枚目`} aria-current={i === safeIndex ? "true" : undefined}
                                        className={`relative h-[52px] w-[52px] flex-shrink-0 overflow-hidden rounded-[8px] bg-surface-2 after:pointer-events-none after:absolute after:inset-0 after:rounded-[8px] after:ring-inset after:content-[''] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${i === safeIndex ? "after:ring-[2.5px] after:ring-white" : "opacity-65 after:ring-1 after:ring-white/25 focus-visible:opacity-100"}`}
                                        style={{ touchAction: "manipulation" }}>
                                    <Thumb photo={img} alt="" sizes="52px" cellAspect={1} />
                                </button>
                            ))}
                        </div>
                    )}
                    <div className="flex min-h-[56px] items-end gap-3 pl-4 pr-2 [@media(max-height:500px)]:ml-auto [@media(max-height:500px)]:items-center lg:contents">
                        <div className="min-w-0 flex-1 pb-1 [@media(max-height:500px)]:hidden lg:hidden" data-testid="photo-viewer-caption">
                            <p className="m-0 line-clamp-2 break-words font-serif text-xl font-bold">{title}</p>
                            {(place || !!settings?.length) && (
                                <p className="m-0 mt-1 flex flex-wrap items-center gap-x-3 text-sm text-text-2">
                                    {place && (
                                        <span className="flex min-w-0 items-center gap-1">
                                            <MapPinIcon aria-hidden="true" className="h-3.5 w-3.5 flex-shrink-0" />
                                            <span className="truncate">{place}</span>
                                        </span>
                                    )}
                                    {!!settings?.length && (
                                        <span className="flex flex-wrap gap-x-2 tabular-nums">
                                            {settings.map((v) => <span key={v}>{v}</span>)}
                                        </span>
                                    )}
                                </p>
                            )}
                        </div>
                        <button
                            type="button"
                            onClick={onToggleLike}
                            disabled={likePending}
                            aria-pressed={liked}
                            // 数が見えているときは読み上げの名前にも入れる（見えている字と名前を食い違わせない）
                            aria-label={likeCount > 0
                                ? (en ? `Like (${likeCount.toLocaleString()})` : `いいねする ${likeCount.toLocaleString()}件`)
                                : (en ? "Like" : "いいねする")}
                            className="inline-flex min-h-[44px] min-w-[44px] flex-shrink-0 items-center justify-center gap-2 rounded-md px-2 text-white hover:text-white/80 transition-colors disabled:opacity-60 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent lg:absolute lg:right-[76px] lg:top-[10px]"
                            style={{ touchAction: "manipulation" }}
                        >
                            {liked
                                ? <HeartIcon aria-hidden="true" className="h-6 w-6" />
                                : <HeartIconOutline aria-hidden="true" className="h-6 w-6" />}
                            {likeCount > 0 && <span className="text-base tabular-nums">{likeCount.toLocaleString()}</span>}
                        </button>
                    </div>
                </div>
            </div>
        </div>
    );
}
