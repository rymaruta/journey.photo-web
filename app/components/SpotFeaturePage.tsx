import { notFound } from "next/navigation";
import SpotTopicPage from "./SpotTopicPage";
import { featureTopics, featureView, FEATURES, type FeatureKey } from "@/lib/data/spotTopics";
import { topicPageMetadata } from "@/lib/server/spotListIndexable";
import { withPlaceholderParam } from "@/lib/server/staticParams";

/** 桜・紅葉・雪景色の頁（`/spots/<特集>` と `/spots/<特集>/<地方か県の綴り>`）。`place` が null ならまとめ */
export default function SpotFeaturePage({ feature, place }: { feature: FeatureKey; place: string | null }) {
    const view = featureView(feature, place);
    if (!view) notFound();
    return <SpotTopicPage view={view} eyebrow={FEATURES[feature].eyebrow} />;
}

export const featureMetadata = (feature: FeatureKey, place: string | null) => topicPageMetadata(featureView(feature, place));

/** 頁を建てる地方・県（`MIN_TOPIC_SPOTS` 件以上・`lib/data/spotTopics.ts`） */
export const featurePlaceParams = (feature: FeatureKey) =>
    withPlaceholderParam(featureTopics(feature).flatMap((t) => (t.place ? [{ place: t.place.slug }] : [])), "place");
