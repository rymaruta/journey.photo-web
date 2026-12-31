import SpotFeaturePage, { featureMetadata } from "@/app/components/SpotFeaturePage";

/** **雪景色の撮影スポットのまとめ**（`/spots/snow`）。地方別・県別の頁への入口。台帳に1件も無ければ 404 */
export const generateMetadata = () => featureMetadata("snow", null);

export default function SpotSnowPage() {
    return <SpotFeaturePage feature="snow" place={null} />;
}
