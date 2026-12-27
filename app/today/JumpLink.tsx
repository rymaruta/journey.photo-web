"use client";

// 頁の中の別の節へ送るリンク（「県を選ぶ」「月ごとの表を見る」「ほかの県を選ぶ」）。押した人のフォーカスも行き先へ移す

import React from "react";
import Link from "next/link";
import { focusTarget } from "@/app/components/focusTarget";
import { LINE_BTN, TEXT_BTN } from "./todayShape";

export default function JumpLink({ to, look, testId, children }: { to: string; look: "line" | "text"; testId?: string; children: React.ReactNode }) {
    return (
        <Link href={`#${to}`} prefetch={false} onClick={focusTarget} data-testid={testId} className={look === "line" ? LINE_BTN : TEXT_BTN}>
            {children}
        </Link>
    );
}
