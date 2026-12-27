import type { ReactNode } from "react";
import { ChevronDownIcon } from "@heroicons/react/24/outline";
import { Lang } from "./SpotList";

// app/components/TopicFold.tsx
//
// 撮影スポットの入口（`/spots`）と県の頁の、文字の札（季節×種類・市区町村・テーマ）を畳む段（2026-11-10・
// 札 rymaruta/journey.photo-ios#516 の案A）。`<details>` なので閉じていても中のリンクは HTML に全部ある。
// サーバーでもクライアントでも描ける（状態を持たない）

/**
 * **開け閉めの段の1つ**（2026-11-10・案A、形は 2026-12-26 の板）。閉じていても中のリンクは HTML に全部ある
 * （検索の入口・URL は変えない）。行は 52・題 15 の 600・右に行き先の頁の数・下向きの印は開くと上を向く
 */
export default function TopicFold({ id, title, pages, open, children }: {
    id: string; title: ReactNode; /** 中のリンクの数＝行き先の頁の数 */ pages: number; /** 最初から開けておく */ open?: boolean; children: ReactNode;
}) {
    return (
        <details id={id} open={open} className="group border-b border-line" data-testid="spots-topic-fold">
            <summary className="flex items-center gap-3 min-h-[52px] cursor-pointer list-none [&::-webkit-details-marker]:hidden text-base text-white hover:bg-white/5 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent">
                <span className="flex-1 min-w-0 font-semibold">{title}</span>
                <span className="shrink-0 tabular-nums text-sm text-text-3"><Lang ja={`${pages}ページ`} en={`${pages} page${pages === 1 ? "" : "s"}`} /></span>
                <ChevronDownIcon aria-hidden="true" className="shrink-0 w-4 h-4 text-text-3 transition-transform group-open:rotate-180 motion-reduce:transition-none" />
            </summary>
            <div className="pt-1 pb-4">{children}</div>
        </details>
    );
}
