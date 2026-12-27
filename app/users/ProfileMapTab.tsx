"use client";

import React, { useCallback, useMemo, useState } from "react";
import dynamic from "next/dynamic";
import { photosWithCoords, type MapSelection } from "../components/PhotoMap";
import MapPhotoSheet from "../map/MapPhotoSheet";
import { MapIcon } from "@heroicons/react/24/outline";
import { EmptyState } from "../components/StateViews";
import type { Photo } from "@/lib/data/photos";

// 地図は押して開いたときだけ読む。人のページの最初の JS に載せない（Apple の地図・予備の地図のコードは、さらに地図を作るときに読む）
const PhotoMap = dynamic(() => import("../components/PhotoMap"), { ssr: false });

/**
 * **人のページの「マップ」の札**（iOS の `ProfileTab.map` → `MyPhotosMap`・2026-10-31 束 1 U6・U9）。
 * その人の公開写真のうち座標のあるものだけを、撮影地マップと同じピン・同じ下のシートで出す。
 * 以前の Web は「訪れた場所」のチップ（多い順に 3 つ）だった——iOS はチップを外し、この札で地図に出す。
 * 座標のある写真が 1 枚も無ければ空の案内（地図の枠を出さない）
 */
export default function ProfileMapTab({ photos, locale, onShowPosts }: {
    photos: readonly Photo[]; locale: "ja" | "en";
    /** 0件のとき、投稿のタブへ戻す */
    onShowPosts: () => void;
}) {
    const pins = useMemo(() => photosWithCoords(photos), [photos]);
    const [sheet, setSheet] = useState<MapSelection | null>(null);
    const onSelect = useCallback((s: MapSelection | null) => setSheet(s), []);

    if (pins.length === 0) {
        return (
            <EmptyState
                icon={MapIcon}
                title={locale === "en" ? "No photos with a location yet" : "撮影地の分かる写真は\nまだありません"}
                message={locale === "en" ? "Pins will appear here once photos with a location are public." : "撮影地の入った写真が公開されると、ここの地図にピンが立ちます。"}
                action={{ label: locale === "en" ? "See posts" : "投稿を見る", onClick: onShowPosts }}
                lineAction
                testId="profile-map-empty"
            />
        );
    }
    return (
        <div className="relative" data-testid="profile-map">
            <PhotoMap
                photos={pins}
                locale={locale}
                onSelect={onSelect}
                selectedId={sheet ? sheet.photos[sheet.index]?.id ?? null : null}
                sheetOpen={!!sheet}
                initialFit="pins"
                className="h-[62vh] min-h-[320px] lg:h-[560px]"
            />
            {sheet && (
                <MapPhotoSheet
                    photos={sheet.photos}
                    index={sheet.index}
                    onIndexChange={(i) => setSheet((s) => (s ? { ...s, index: i } : s))}
                    onClose={() => setSheet(null)}
                    locale={locale}
                />
            )}
        </div>
    );
}
