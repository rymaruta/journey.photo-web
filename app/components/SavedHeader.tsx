import React from "react";
import Link from "next/link";
import { ROUTES } from "../../lib/routes";
import ListPageHeader from "./ListPageHeader";
import { TAB_BASE, TAB_OFF, TAB_ON, TAB_ROW } from "./tabStyles";

/**
 * 「保存」の見出し（2026-12-31 owner）。中は「写真」（`/saves`）と「行きたい場所」（`/saved-spots`）の2つの頁で、
 * 札はリンク。入口はマイページの右上のしおり
 */
export default function SavedHeader({ current, locale, description }: {
    current: "photos" | "places"; locale: string; description: React.ReactNode;
}) {
    const en = locale === "en";
    return (
        <ListPageHeader titleId="site-title" title={en ? "Saved" : "保存"}>
            <nav aria-label={en ? "Saved items" : "保存した物"} className={`${TAB_ROW} mt-1`}>
                {([["photos", ROUTES.SAVES, en ? "Photos" : "写真"], ["places", ROUTES.SAVED_SPOTS, en ? "Want to go" : "行きたい場所"]] as const).map(([key, href, label]) => (
                    <Link key={key} href={href} replace prefetch={false} aria-current={key === current ? "page" : undefined}
                          className={`${TAB_BASE} min-w-[44px] justify-center ${key === current ? TAB_ON : TAB_OFF}`} style={{ touchAction: "manipulation" }}>
                        {label}
                    </Link>
                ))}
            </nav>
            {/* 説明は札の下（2つの頁で札の位置がそろう） */}
            <p className="m-0 mt-2 text-text-2" style={{ fontSize: "13px", lineHeight: 1.6 }}>{description}</p>
        </ListPageHeader>
    );
}
