import type { Metadata } from "next";
import { ROUTES } from "../../lib/routes";
import { appItunes, INDEXABLE_ROBOTS, shareImageUrl, shareOgImage, siteConfig } from "../../lib/utils/seo";

// 観光スポットをスワイプで選ぶ（`/swipe`・2026-11-11。2026-12-02 に「払う」から「スワイプ」へ）。**ログイン不要の公開頁で、検索に出す**（題と説明を持つ。
// 頁の頭の見出しと説明は静的な HTML に入る・札の山は画面が `/app/data/swipe.json` から読む）。
// robots は手書きせず `INDEXABLE_ROBOTS` を引く（手書きすると親の googleBot の指定が消える・seo.ts の注記）
const SWIPE_TITLE = "スワイプで行きたい場所を探す";
const SWIPE_DESCRIPTION =
    "観光スポットの写真を1枚ずつ見て、右へスワイプすると行きたい、左へスワイプすると見送る。ログインなしで始められ、選んだ場所は地図と旅行プランで見られます。";
const URL = `${siteConfig.url}${ROUTES.SWIPE}`;

export const metadata: Metadata = {
    title: SWIPE_TITLE,
    description: SWIPE_DESCRIPTION,
    alternates: { canonical: URL },
    itunes: appItunes(URL),
    robots: INDEXABLE_ROBOTS,
    openGraph: {
        type: "website",
        locale: siteConfig.locale.ja,
        url: URL,
        siteName: siteConfig.name,
        title: SWIPE_TITLE,
        description: SWIPE_DESCRIPTION,
        images: [shareOgImage()],
    },
    twitter: {
        card: "summary_large_image",
        title: SWIPE_TITLE,
        description: SWIPE_DESCRIPTION,
        images: [shareImageUrl()],
        creator: siteConfig.twitterHandle,
    },
};

export default function Layout({ children }: { children: React.ReactNode }) {
    return children;
}
