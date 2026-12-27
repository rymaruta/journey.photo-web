"use client";

// app/components/SpotRows.tsx
//
// ほかの撮影スポットの一覧の行（印 → 名前・地域 → 距離 → 矢印）。撮影地ページ（近くの・同じ県の）と、
// 写真ページの「近くの撮影スポット」（2026-10-22）で共用する。`SpotGuideClient` から切り出した
// （写真ページが撮影地ページの部品を丸ごと読み込まないように）。

import React from "react";
import Link from "next/link";
import { MapPinIcon, ChevronRightIcon } from "@heroicons/react/24/outline";
import { distanceLabel } from "@/lib/utils/journey";
import { spotRowThumbPath } from "@/lib/utils/spotThumbPath";
import SpotThumbMark, { SPOT_MARK_PX } from "./SpotThumbMark";
import { CARD_LIST, ROW_TALL, ROW_ICON, ROW_TITLE, ROW_SUB, ROW_VALUE, ROW_CHEVRON } from "./rowStyles";

/**
 * 一覧の1行（`km` はこのスポットからの距離・両方に座標があるときだけ）。
 * `thumb` は丸い印に出す写真の小さい版が在る印（サーバーが `hasSpotRowThumb` で決める・場所は `spotRowThumbPath(slug)`）
 */
export type SpotRow = { slug: string; name: string; region?: string; km?: number; thumb?: true };

/** 写真の無い行の印の箱。写真の丸（40）と同じ幅にして、写真のある行とない行で題の左端をそろえる */
const MARK_BOX = "flex-shrink-0 inline-flex items-center justify-center text-text-3";

const ROW_COLUMNS = {
    1: "border-t border-line",
    2: "lg:grid lg:grid-cols-2 lg:gap-x-10",
    3: "border-t border-line lg:grid lg:grid-cols-2 lg:gap-x-10 xl:grid-cols-3",
} as const;

/**
 * 観光スポットの頁の一覧（2026-12-26・板 Spot_detail 14）: 札に入れず線で分け、角 10 の写真 56・名前は明朝 17。PC は3列、
 * 1024 では名前が切れるので2列
 * （`columns={1}` は 400 の柱の中＝1列のまま、`2` は `/spots` の検索の結果＝1280 でも2列・すぐ上の小さい題とのあいだに線を引かない）。
 * 写真の頁の「近くの観光スポット」は同じ行を札に入れる（`card`・板 Photo_detail の14）
 */
export function SpotLineRows({ rows, isJa, columns = 3, card = false }: { rows: SpotRow[]; isJa: boolean; columns?: 1 | 2 | 3; card?: boolean }) {
    return (
        <ul className={card ? "m-0 rounded-2xl bg-surface ring-1 ring-inset ring-line py-0 pl-3 pr-4 divide-y divide-line" : `m-0 p-0 ${ROW_COLUMNS[columns]}`} style={{ listStyle: "none" }}>
            {rows.map((n) => {
                const dist = n.km === undefined ? "" : distanceLabel(n.km, isJa);
                return (
                    <li key={n.slug} className={card ? undefined : "border-b border-line"}>
                        <Link href={`/spots/${n.slug}`} prefetch={false}
                              className="flex h-full min-h-[72px] items-center gap-3 py-2 text-white hover:text-white/80 transition-colors focus:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent">
                            <SquareThumb src={n.thumb ? spotRowThumbPath(n.slug) : undefined} />
                            <span className="min-w-0 flex-1">
                                <span className="block truncate font-serif text-lg font-bold">{n.name}</span>
                                {n.region && <span className="block truncate text-xs text-text-3">{n.region}</span>}
                            </span>
                            {dist && <span className="flex-shrink-0 text-sm text-text-2 tabular-nums">{dist}</span>}
                            <ChevronRightIcon className="h-4 w-4 flex-shrink-0 text-text-3" aria-hidden />
                        </Link>
                    </li>
                );
            })}
        </ul>
    );
}

/** 行の左の写真（56・角 10）。写真が無い・読めないときはピンの印。大きさを先に取るので行の高さは動かない */
function SquareThumb({ src }: { src?: string }) {
    const [failedSrc, setFailedSrc] = React.useState<string | null>(null);
    return (
        <span className="flex h-14 w-14 flex-shrink-0 items-center justify-center overflow-hidden rounded-lg bg-surface-4 text-text-3" data-testid={src && failedSrc !== src ? "spot-row-photo" : undefined}>
            {src && failedSrc !== src
                // eslint-disable-next-line @next/next/no-img-element
                ? <img src={src} alt="" width={56} height={56} loading="lazy" decoding="async" onError={() => setFailedSrc(src)} className="h-full w-full object-cover" />
                : <MapPinIcon className="h-5 w-5" aria-hidden />}
        </span>
    );
}

/**
 * ほかのスポットの一覧（iOS の `nearbyRow`: 面の箱に、印 → 名前 → 距離 → 矢印）。
 * **距離は計算したもの**（言い方は `distanceLabel`＝iOS の `NearbyPhotos.label` と同じ刻み）。
 * 地域の行は Web だけ残す（同じ県の一覧で市の違いが分かる）
 */
export default function SpotRows({ rows, isJa }: { rows: SpotRow[]; isJa: boolean }) {
    // 2026-10-30 束 0b C11: 共通の札と行（`rowStyles.ts`・名前と地域の二行の行 64・白8%の縁・角 16・印 28・題 15 semibold・副 12）
    return (
        <ul className={CARD_LIST} style={{ listStyle: "none" }}>
            {rows.map((n) => {
                const dist = n.km === undefined ? "" : distanceLabel(n.km, isJa);
                return (
                    <li key={n.slug}>
                        <Link href={`/spots/${n.slug}`} prefetch={false} className={ROW_TALL}>
                            <SpotThumbMark
                                src={n.thumb ? spotRowThumbPath(n.slug) : undefined}
                                fallback={<span className={MARK_BOX} style={{ width: SPOT_MARK_PX, height: SPOT_MARK_PX }}><MapPinIcon className={ROW_ICON} aria-hidden /></span>} />
                            <span className="min-w-0 flex-1 py-2">
                                <span className={ROW_TITLE}>{n.name}</span>
                                {n.region && <span className={ROW_SUB}>{n.region}</span>}
                            </span>
                            {dist && <span className={ROW_VALUE}>{dist}</span>}
                            <ChevronRightIcon className={ROW_CHEVRON} aria-hidden />
                        </Link>
                    </li>
                );
            })}
        </ul>
    );
}
