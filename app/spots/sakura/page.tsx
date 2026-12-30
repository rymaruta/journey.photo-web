import SpotFeaturePage, { featureMetadata } from "@/app/components/SpotFeaturePage";

/** **桜の撮影スポットのまとめ**（`/spots/sakura`）。地方別・県別の頁への入口。台帳に1件も無ければ 404 */
export const generateMetadata = () => featureMetadata("sakura", null);

export default function SpotSakuraPage() {
    return <SpotFeaturePage feature="sakura" place={null} />;
}
