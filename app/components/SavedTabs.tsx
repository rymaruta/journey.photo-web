import React from "react";
import Link from "next/link";
import { ROUTES } from "../../lib/routes";
import { HIT_44 } from "./chipStyles";
import { TAB_BASE, TAB_OFF, TAB_ON, TAB_ROW } from "./tabStyles";

/**
 * 「保存」の2つの頁（写真 `/saves`、行きたい場所 `/saved-spots`）の札（2026-12-31 owner）。札はリンク。
 * 題は両方とも「保存」で、`ListPageHeader` の `tabs` に渡す。入口はマイページの右上のしおり
 */
export default function SavedTabs({ current, locale }: { current: "photos" | "places"; locale: string }) {
    const en = locale === "en";
    return (
        <nav aria-label={en ? "Saved items" : "保存した物"} className={`${TAB_ROW} mt-2 self-stretch`}>
            {([["photos", ROUTES.SAVES, en ? "Photos" : "写真"], ["places", ROUTES.SAVED_SPOTS, en ? "Want to go" : "行きたい場所"]] as const).map(([key, href, label]) => (
                <Link key={key} href={href} replace prefetch={false} aria-current={key === current ? "page" : undefined}
                      className={`${HIT_44} ${TAB_BASE} no-underline focus:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent ${key === current ? TAB_ON : TAB_OFF}`}
                      style={{ touchAction: "manipulation" }}>
                    {label}
                </Link>
            ))}
        </nav>
    );
}
