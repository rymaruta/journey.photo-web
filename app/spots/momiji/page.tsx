import SpotFeaturePage, { featureMetadata } from "@/app/components/SpotFeaturePage";

/** **紅葉の撮影スポットのまとめ**（`/spots/momiji`）。地方別・県別の頁への入口。台帳に1件も無ければ 404 */
export const generateMetadata = () => featureMetadata("momiji", null);

export default function SpotMomijiPage() {
    return <SpotFeaturePage feature="momiji" place={null} />;
}
