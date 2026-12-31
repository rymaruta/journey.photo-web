import SpotFeaturePage, { featureMetadata, featurePlaceParams } from "@/app/components/SpotFeaturePage";

// 静的エクスポート: 列挙した組のみ生成し、それ以外は 404
export const dynamicParams = false;

type Props = { params: Promise<{ place: string }> };

/** **地方別・県別の桜の撮影スポット**（`/spots/sakura/<地方か県の綴り>`） */
export const generateStaticParams = () => featurePlaceParams("sakura");

export async function generateMetadata({ params }: Props) {
    return featureMetadata("sakura", (await params).place);
}

export default async function SpotSakuraPlacePage({ params }: Props) {
    return <SpotFeaturePage feature="sakura" place={(await params).place} />;
}
