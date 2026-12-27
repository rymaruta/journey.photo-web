import React from "react";
import Link from "next/link";
import { ChevronRightIcon } from "@heroicons/react/24/outline";

export type Crumb = { name: string; href: string };

/**
 * 読み物の頁（教科書・使い方・規約）のパンくず（13・当たり 44）。最後の段（今いる頁）はリンクにせず `aria-current`。
 * `current`: 今いる頁の段を画面に出すか。`lg` は PC だけ（スマホは読み上げに残す）、`none` は出さない（すぐ下の h1 と同じ文になる頁）
 */
export default function PageCrumbs({ crumbs, current = "shown" }: { crumbs: Crumb[]; current?: "shown" | "lg" | "none" }) {
    const shown = current === "none" ? crumbs.slice(0, -1) : crumbs;
    return (
        <nav aria-label="パンくずリスト" className="-ml-1 text-sm text-text-2">
            <ol className="m-0 p-0 list-none flex flex-wrap items-center gap-x-1">
                {shown.map((c, i) => {
                    const last = i === crumbs.length - 1;
                    return (
                        <li key={c.href} className={`inline-flex items-center gap-1 ${last && current === "lg" ? "max-lg:sr-only" : ""}`}>
                            {i > 0 && <ChevronRightIcon aria-hidden="true" className="h-3.5 w-3.5 shrink-0 text-text-3" />}
                            {last ? (
                                <span aria-current="page" className="px-1">{c.name}</span>
                            ) : (
                                <Link href={c.href} prefetch={false} className="inline-flex items-center min-h-[44px] min-w-[44px] px-1 rounded hover:text-white transition-colors focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent">
                                    {c.name}
                                </Link>
                            )}
                        </li>
                    );
                })}
            </ol>
        </nav>
    );
}
