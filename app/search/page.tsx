import GalleryPageClient from "../GalleryPageClient";
import { homeSpotEntryData } from "../../lib/data/homeSpotEntry";
import { homePlaceCards } from "../../lib/data/homePlaceTiles";
import { searchSeasonCards } from "../../lib/data/searchSeasons";
import { PlaceSection, SeasonSection } from "./SearchHubs";
import CompositionSection from "./CompositionSection";

/**
 * 写真をさがす。**絞り込み・件数・サムネのグリッド**を持つ面。
 *
 * トップは1列のカードフィードになったので、**サムネを並べて探すのはこちら**
 * （`surface="search"`）。一覧で見るのと、流し読みで1枚ずつ見るのは別の
 * 体験なので面を分けている。集約ページの404救済もここへ振る
 * （`lib/utils/notFoundRedirect.ts`）。
 *
 * **`noindex`**（レイアウト側）。絞り込みの結果は URL の組み合わせだけ
 * 無限にあり、どれも集約ページ（`/tag/*` など）と中身が重なる。
 * 構造化データも置かない（索引に入れないページなので機械向けの申告は要らない）。
 *
 * 場所、季節、構図の段はここで描いて渡す（台帳を読むのはサーバーだけ。`GalleryPageClient` はホームと同じ部品なので、
 * 向こうで import するとホームの JS に入る）。色と機材は `app/search/DiscoverSections.tsx` の中
 */
export default function SearchPage() {
    const { areas } = homeSpotEntryData();
    const places = homePlaceCards(areas);
    const seasons = searchSeasonCards(new Date());
    return (
        <GalleryPageClient surface="search" search={{
            places: <PlaceSection cards={places} />,
            seasons: <SeasonSection cards={seasons} />,
            composition: <CompositionSection />,
            // 候補の面に渡すのは名前と件数だけに絞る
            suggest: {
                places: places.map(({ pref, label, labelEn, count }) => ({ pref, label, labelEn, count })),
                seasons: seasons.map(({ key, label, labelEn, href, count }) => ({ key, label, labelEn, href, count })),
                areas,
            },
        }} />
    );
}
