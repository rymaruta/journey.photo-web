import SavedSpotsMapClient from "./SavedSpotsMapClient";

/**
 * 行きたい場所を地図で見る（`/saved-spots/map`）。印は `/app/data/map-pins.json` から取る（`useSpotPins`。
 * 全部を props で渡すと頁が 1.7MB になる・2026-12-28）
 */
export default function SavedSpotsMapPage() {
    return <SavedSpotsMapClient />;
}
