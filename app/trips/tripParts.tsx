"use client";

import React from "react";
import { BriefcaseIcon, ExclamationTriangleIcon, MapPinIcon } from "@heroicons/react/24/outline";
import type { TripPlan } from "../../lib/hooks/useTripPlans";
import { tripPeriodText } from "../../lib/utils/tripDates";

// 旅行プランの一覧と、開いたプランで同じ形にする部品

/** 場所の小さい写真（一覧の札 64・角 12、日程の行 44・角 10）。写真の無い所はピン、場所がまだ無いプランは旅行かばん。隣の字が名前を言うので alt は空 */
export function PlacePicture({ src, empty = false, large = false }: { src?: string; empty?: boolean; large?: boolean }) {
    const [failedSrc, setFailedSrc] = React.useState<string | null>(null);
    const Icon = empty ? BriefcaseIcon : MapPinIcon;
    const side = large ? 64 : 44;
    return (
        <span className={`flex-none flex items-center justify-center overflow-hidden bg-surface-2 text-text-3 ${large ? "w-[64px] h-[64px] rounded-field" : "w-[44px] h-[44px] rounded-lg"}`}>
            {src && failedSrc !== src
                // `next/image` は静的書き出しで最適化が効かない
                // eslint-disable-next-line @next/next/no-img-element
                ? <img src={src} alt="" width={side} height={side} loading="lazy" decoding="async"
                       onError={() => setFailedSrc(src)} className="w-full h-full object-cover" />
                : <Icon aria-hidden="true" strokeWidth={1.6} style={{ width: 20, height: 20 }} />}
        </span>
    );
}

/**
 * 期間、場所の数、共有の人数、「帰着済み」。区切りの字は置かず、余白で分ける。1つずつは途中で折らない。
 * 日付の無いプランは「日付未定」と言う。`period` を切るのは、すぐ下の日付の欄が期間を言う所（スマホの日程）
 */
export function PlanMeta({ plan, en, period = true, home = false, className }: { plan: TripPlan; en: boolean; period?: boolean; home?: boolean; className: string }) {
    const count = plan.days.reduce((n, d) => n + d.items.length, 0);
    const parts = [
        period && (tripPeriodText(plan.startDate, plan.endDate, en) || (en ? "No dates yet" : "日付未定")),
        count === 0
            ? (en ? "No places yet" : "まだ場所がありません")
            : (en ? `${count} place${count !== 1 ? "s" : ""}` : `${count}か所`),
        plan.shared && (en ? `Shared with ${plan.shared.memberCount}` : `${plan.shared.memberCount}人で共有`),
        home && (en ? "Back home" : "帰着済み"),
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
