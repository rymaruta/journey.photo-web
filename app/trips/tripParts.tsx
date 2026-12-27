"use client";

import React from "react";
import { BriefcaseIcon, ExclamationTriangleIcon, MapPinIcon } from "@heroicons/react/24/outline";
import type { TripPlan } from "../../lib/hooks/useTripPlans";
import { tripPeriodText } from "../../lib/utils/tripDates";

// 旅行プランの一覧と、開いたプランで同じ形にする部品

/** 場所の小さい写真 56。写真の無い所はピン、場所がまだ無いプランは旅行かばん。隣の字が名前を言うので alt は空 */
export function PlacePicture({ src, empty = false }: { src?: string; empty?: boolean }) {
    const [failedSrc, setFailedSrc] = React.useState<string | null>(null);
    const Icon = empty ? BriefcaseIcon : MapPinIcon;
    return (
        <span className="flex-none flex items-center justify-center overflow-hidden w-[56px] h-[56px] rounded-lg bg-surface-2 text-text-3">
            {src && failedSrc !== src
                // `next/image` は静的書き出しで最適化が効かない
                // eslint-disable-next-line @next/next/no-img-element
                ? <img src={src} alt="" width={56} height={56} loading="lazy" decoding="async"
                       onError={() => setFailedSrc(src)} className="w-full h-full object-cover" />
                : <Icon aria-hidden="true" strokeWidth={1.6} style={{ width: 20, height: 20 }} />}
        </span>
    );
}

/** 期間、場所の数、共有の人数。区切りの字は置かず、余白で分ける。1つずつは途中で折らない */
export function PlanMeta({ plan, en, className }: { plan: TripPlan; en: boolean; className: string }) {
    const count = plan.days.reduce((n, d) => n + d.items.length, 0);
    const parts = [
        tripPeriodText(plan.startDate, plan.endDate, en),
        count === 0
            ? (en ? "No places yet" : "まだ場所がありません")
            : (en ? `${count} place${count !== 1 ? "s" : ""}` : `${count}か所`),
        plan.shared && (en ? `Shared with ${plan.shared.memberCount}` : `${plan.shared.memberCount}人で共有`),
    ].filter(Boolean);
    return (
        <span className={`flex flex-wrap tabular-nums ${className}`}>
            {parts.map((part) => <span key={String(part)} className="whitespace-nowrap">{part}</span>)}
        </span>
    );
}

/** できなかった理由（作る欄、保存、削除の、起きた所のすぐ下に出す） */
export function Failure({ children, icon = false, className = "" }: { children: string; icon?: boolean; className?: string }) {
    return (
        <p role="alert" className={`m-0 flex items-start gap-2 text-danger whitespace-pre-line [word-break:auto-phrase] ${className}`} style={{ fontSize: "13px", lineHeight: "18px" }}>
            {icon && <ExclamationTriangleIcon aria-hidden="true" className="flex-none mt-px" style={{ width: 16, height: 16 }} />}
            <span className="min-w-0">{children}</span>
        </p>
    );
}
