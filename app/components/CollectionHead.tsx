"use client";

import React from "react";
import { useLocale } from "../i18n/context";
import { Crumbs } from "./SpotList";

/** 集まりの頁のパンくず。最後の段（自分の頁）も字で出す（索引とタグの頁。撮影地などの頁は索引までで止める） */
export function CollectionCrumbs({ items, current, currentEn }: {
    items: ReadonlyArray<{ href: string; name: string; nameEn: string }>; current?: string; currentEn?: string;
}) {
    const { locale } = useLocale();
    return <Crumbs items={items} current={locale === "en" ? (currentEn ?? current) : current} />;
}
