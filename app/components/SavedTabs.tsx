import React from "react";
import Link from "next/link";
import { ROUTES } from "../../lib/routes";
import { TAB_BASE, TAB_OFF, TAB_ON, TAB_ROW } from "./tabStyles";

/**
 * 保存した写真（`/saves`）と行きたい場所（`/saved-spots`）の行き来（アプリの「保存」の画面の切り替えと同じ並び）。
 * マイページの右上のしおりの丸から来る。別々の頁なので、タブの役割ではなくリンクで描く
 */
export default function SavedTabs({ current, en }: { current: "photos" | "spots"; en: boolean }) {
    const items = [
        { key: "photos", href: ROUTES.SAVES, label: en ? "Photos" : "写真" },
        { key: "spots", href: ROUTES.SAVED_SPOTS, label: en ? "Want to go" : "行きたい場所" },
    ] as const;
    return (
        <nav aria-label={en ? "Saved" : "保存"} className={`${TAB_ROW} mb-5`} data-testid="saved-tabs">
            {items.map(({ key, href, label }) => (
                <Link key={key} href={href} prefetch={false} aria-current={key === current ? "page" : undefined}
                      className={`${TAB_BASE} min-w-[44px] justify-center no-underline focus:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent ${key === current ? TAB_ON : TAB_OFF}`}
                      style={{ touchAction: "manipulation" }}>
                    {label}
                </Link>
            ))}
        </nav>
    );
}
