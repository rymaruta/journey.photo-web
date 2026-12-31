import SpotFeaturePage, { featureMetadata, featurePlaceParams } from "@/app/components/SpotFeaturePage";

// 静的エクスポート: 列挙した組のみ生成し、それ以外は 404
export const dynamicParams = false;

type Props = { params: Promise<{ place: string }> };

/** **地方別・県別の紅葉の撮影スポット**（`/spots/momiji/<地方か県の綴り>`） */
export const generateStaticParams = () => featurePlaceParams("momiji");

export async function generateMetadata({ params }: Props) {
    return featureMetadata("momiji", (await params).place);
}

export default async function SpotMomijiPlacePage({ params }: Props) {
    return <SpotFeaturePage feature="momiji" place={(await params).place} />;
}
