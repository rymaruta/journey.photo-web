"use client";

import React from "react";
import Link from "next/link";
import { ChevronRightIcon } from "@heroicons/react/24/outline";
import type { Photo } from "@/lib/data/photos";
import Thumb from "./Thumb";
import { breakable } from "./SpotList";

const FOCUS = "focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent";

/** 行の左の写真（56・角 10）。写真が無ければ地の色だけの枠（行の高さは動かない） */
export function PlaceThumb({ photo }: { photo: Photo | null }) {
    return (
        <span className="relative block h-14 w-14 flex-shrink-0 overflow-hidden rounded-lg bg-surface-4" aria-hidden="true">
            {photo && <Thumb photo={photo} alt="" sizes="56px" cellAspect={1} />}
        </span>
    );
}

/**
 * **場所の1行**（写真 56・明朝の名前・小さい地域・右に枚数・›）。撮影地の索引と、撮影地の頁の「近くの撮影地」。
 * 上下に線を持ち、1px 重ねる（PC で列に並べても、列ごとに線が切れる）
 */
export function PlaceLine({ href, photo, name, area, value, fullName }: {
    href: string; photo: Photo | null; name: string; area?: string; value: React.ReactNode;
    /** 保存された名前そのまま（省いた字があるとき、どの撮影地か分かるように `title` に残す） */
    fullName?: string;
}) {
    return (
        <li className="-mt-px border-y border-line">
            <Link href={href} prefetch={false} title={fullName}
                  className={`flex h-full min-h-[72px] items-center gap-3 rounded py-2 text-white hover:text-white/80 transition-colors ${FOCUS}`}
                  style={{ touchAction: "manipulation" }}>
                <PlaceThumb photo={photo} />
                <span className="min-w-0 flex-1">
                    <span className="block font-serif text-lg font-bold wrap-anywhere [word-break:auto-phrase]">{breakable(name)}</span>
                    {area && <span className="mt-0.5 block text-xs text-text-3">{area}</span>}
                </span>
                <span className="flex-shrink-0 text-sm text-text-2 tabular-nums">{value}</span>
                <ChevronRightIcon className="h-4 w-4 flex-shrink-0 text-text-3" aria-hidden />
            </Link>
        </li>
    );
}

/** 写真（3:2・角 14）の下に明朝の名前と小さい字の札。索引と、撮影地の頁の「近くの撮影地」（スマホ） */
export function PhotoCard({ href, photo, name, sub, sizes, priority = false, fullName }: {
    href: string; photo: Photo | null; name: string; sub: React.ReactNode; sizes: string; priority?: boolean; fullName?: string;
}) {
    return (
        <Link href={href} prefetch={false} title={fullName} className={`group flex flex-col gap-2.5 rounded-xl ${FOCUS}`}
              style={{ touchAction: "manipulation" }}>
            <span className="relative block w-full overflow-hidden rounded-xl bg-surface-4" style={{ aspectRatio: "3 / 2" }} aria-hidden="true">
                {photo && <Thumb photo={photo} alt="" sizes={sizes} cellAspect={3 / 2} priority={priority} />}
            </span>
            <span className="block">
                <span className="block font-serif text-lg font-bold text-white wrap-anywhere [word-break:auto-phrase] group-hover:underline underline-offset-4">{breakable(name)}</span>
                <span className="block text-sm text-text-2 tabular-nums">{sub}</span>
            </span>
        </Link>
    );
}
