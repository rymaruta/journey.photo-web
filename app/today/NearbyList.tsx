// app/today/NearbyList.tsx
//
// 近くの観光スポットの一覧（県の頁とハブの現在地で共通）。名前は明朝、右に距離と矢印。字だけ——最初に読む画像を増やさない

import React from "react";
import Link from "next/link";
import { ChevronRightIcon } from "@heroicons/react/24/outline";
import { distanceLabel } from "@/lib/utils/journey";
import { CARD } from "./todayShape";

export type NearbyItem = { slug: string; name: string; km: number; sub: React.ReactNode };

export default function NearbyList({ items, testId }: { items: readonly NearbyItem[]; testId?: string }) {
    return (
        <ol className={`m-0 list-none divide-y divide-line px-4 py-0 ${CARD}`} data-testid={testId}>
            {items.map((s) => (
                <li key={s.slug}>
                    <Link href={`/spots/${s.slug}`} prefetch={false}
                          className="flex min-h-[56px] items-center gap-3 py-2 text-white hover:text-white/80 transition-colors rounded focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent">
                        <span className="min-w-0 flex-1">
                            <span className="block font-serif text-lg font-bold wrap-anywhere [word-break:auto-phrase]">{s.name}</span>
                            {s.sub && <span className="block text-xs text-text-3">{s.sub}</span>}
                        </span>
                        <span className="shrink-0 text-sm tabular-nums text-text-2">{distanceLabel(s.km, true)}</span>
                        <ChevronRightIcon aria-hidden="true" className="h-4 w-4 shrink-0 text-text-3" />
                    </Link>
                </li>
            ))}
        </ol>
    );
}
