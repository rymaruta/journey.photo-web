import type { Metadata } from "next";
import { notFound } from "next/navigation";
import SpotTopicPage from "@/app/components/SpotTopicPage";
import { featureTopics, featureView, FEATURES } from "@/lib/data/spotTopics";
import { topicPageMetadata } from "@/lib/server/spotListIndexable";
import { EMPTY_PARAM_PLACEHOLDER } from "@/lib/server/staticParams";

// 静的エクスポート: 列挙した組のみ生成し、それ以外は 404
export const dynamicParams = false;

/**
 * **地方別・県別の桜の撮影スポット**（`/spots/sakura/<地方か県の綴り>`・2026-11-07）。
 * `MIN_TOPIC_SPOTS` 件以上の地方・県だけ（薄い頁を作らない・`lib/data/spotTopics.ts`）。
 */
export function generateStaticParams() {
    const params = featureTopics("sakura").filter((t) => t.place).map((t) => ({ place: t.place!.slug }));
    return params.length > 0 ? params : [{ place: EMPTY_PARAM_PLACEHOLDER }];
}

export async function generateMetadata({ params }: { params: Promise<{ place: string }> }): Promise<Metadata> {
    const { place } = await params;
    return topicPageMetadata(featureView("sakura", place));
}

export default async function SpotSakuraPlacePage({ params }: { params: Promise<{ place: string }> }) {
    const { place } = await params;
    const view = featureView("sakura", place);
    if (!view) notFound();
    return <SpotTopicPage view={view} eyebrow={FEATURES.sakura.eyebrow} />;
}
