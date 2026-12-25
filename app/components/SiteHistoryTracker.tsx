"use client";

// app/components/SiteHistoryTracker.tsx
//
// サイトの中で道が変わった回数を数える（`lib/utils/siteHistory.ts`）。描く物は無い。
// 写真の頁の戻る（‹）が、来た頁へ戻ってよいかを決めるのに使う（2026-12-21・最高の案「新しい案」7）

import { useEffect } from "react";
import { usePathname } from "next/navigation";
import { noteSitePath } from "../../lib/utils/siteHistory";

export default function SiteHistoryTracker() {
    const pathname = usePathname();
    useEffect(() => {
        if (pathname) noteSitePath(pathname);
    }, [pathname]);
    return null;
}
