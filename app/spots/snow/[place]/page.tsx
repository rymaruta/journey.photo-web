import SpotFeaturePage, { featureMetadata, featurePlaceParams } from "@/app/components/SpotFeaturePage";

// 静的エクスポート: 列挙した組のみ生成し、それ以外は 404
export const dynamicParams = false;

type Props = { params: Promise<{ place: string }> };

/** **地方別・県別の雪景色の撮影スポット**（`/spots/snow/<地方か県の綴り>`） */
export const generateStaticParams = () => featurePlaceParams("snow");

export async function generateMetadata({ params }: Props) {
    return featureMetadata("snow", (await params).place);
}

export default async function SpotSnowPlacePage({ params }: Props) {
    return <SpotFeaturePage feature="snow" place={(await params).place} />;
}
