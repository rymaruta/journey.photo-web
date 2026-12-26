"use client";

// 使えないときの知らせ（灰の三角 → 何が起きたか → どうすればよいか → 次の一手）。札の中と、一覧の代わりに置く小さい形。
// 赤にしない——見ている人の誤りではない

import React from "react";
import { ExclamationTriangleIcon } from "@heroicons/react/24/outline";
import OfflineIcon from "@/app/components/OfflineIcon";

export default function TodayNote({ title, note, offline = false, testId, className = "", children }: {
    title: string; note: string; offline?: boolean; testId?: string; className?: string;
    /** 次の一手（線のボタンと、字のボタン） */
    children: React.ReactNode;
}) {
    const Icon = offline ? OfflineIcon : ExclamationTriangleIcon;
    return (
        <div className={`flex items-start gap-3 ${className}`} data-testid={testId}>
            <Icon aria-hidden="true" className="mt-px h-5 w-5 shrink-0 text-text-3" strokeWidth={1.6} />
            <div className="min-w-0 flex-1">
                <p className="m-0 text-base font-semibold text-white">{title}</p>
                <p className="m-0 mt-1 text-sm text-text-2">{note}</p>
                <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2">{children}</div>
            </div>
        </div>
    );
}
