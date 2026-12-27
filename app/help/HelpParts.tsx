// app/help/HelpParts.tsx（サーバーコンポーネント）
//
// **使い方（/help）の頁で共通の部品**（2026-11-12・札 journey.photo-ios#517）。
//
// 見た目はデザインの板「黒塗りの真鍮」と今の Web の頁（`SpotTopicPage`・教科書の頁）に合わせる:
// 黒地・h1 は明朝・眉ラベルは真鍮・副文は text-2・札は surface に白8% の縁・本文系の最小 12・押せるもの 44。頁の幅は上の帯と同じ（2026-12-26 の板 Static）。
// 真鍮は黒地の上だけ（絵の写真の色面の上には置かない）。

import React from "react";
import Link from "next/link";
import { ChevronRightIcon } from "@heroicons/react/24/outline";
import type { Metadata } from "next";
import type { Crumb } from "@/app/components/PageCrumbs";
import { ROUTES } from "@/lib/routes";
import { appItunes, siteConfig, generateBreadcrumbStructuredData, shareOgImage, shareImageUrl, INDEXABLE_ROBOTS } from "@/lib/utils/seo";

/** JSON-LD を `<script>` に埋める形（`</script>` で閉じられないように。`SpotTopicPage` と同じ） */
const jsonLd = (data: unknown) => JSON.stringify(data).replace(/</g, "\\u003c").replace(/>/g, "\\u003e");

export function JsonLd({ data }: { data: unknown }) {
    return <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLd(data) }} />;
}

/** 使い方のパンくず（ホーム / 使い方 / …）。各頁では今いる頁の段を画面に出さない（すぐ下の h1 と同じ文）。構造化データは3段のまま */
export function helpCrumbs(current?: Crumb): Crumb[] {
    const base: Crumb[] = [{ name: "ホーム", href: ROUTES.HOME }, { name: "使い方", href: ROUTES.HELP }];
    return current ? [...base, current] : base;
}

export function breadcrumbData(crumbs: Crumb[]) {
    return generateBreadcrumbStructuredData(crumbs.map((c) => ({ name: c.name, url: `${siteConfig.url}${c.href === "/" ? "" : c.href}` })));
}

/** 真鍮の「すべて見る」の形の字のリンク（目次へ戻る道、畳んだ札の中の行き先） */
export function HelpTextLink({ href, children }: { href: string; children: React.ReactNode }) {
    return (
        <Link href={href} prefetch={false} className="inline-flex items-center gap-1 min-h-[44px] rounded text-sm font-semibold text-accent hover:text-accent-strong transition-colors focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent">
            {children}
            <ChevronRightIcon aria-hidden="true" className="h-4 w-4 shrink-0" />
        </Link>
    );
}

/** 頁のメタデータ。題にサイト名は足さない（ルートの `title.template` が足す） */
export function helpMetadata(path: string, title: string, description: string): Metadata {
    const url = `${siteConfig.url}${path}`;
    return {
        title,
        description,
        alternates: { canonical: url },
        itunes: appItunes(url),
        robots: INDEXABLE_ROBOTS,
        openGraph: {
            type: "website",
            locale: siteConfig.locale.ja,
            url,
            siteName: siteConfig.name,
            title,
            description,
            images: [shareOgImage()],
        },
        twitter: {
            card: "summary_large_image",
            title,
            description,
            images: [shareImageUrl()],
        },
    };
}
