"use client";

import React, { useState } from "react";
import type { SpotPin } from "../../lib/data/spotLink";
import type { SavedSpots } from "../../lib/hooks/useSavedSpots";
import { distanceLabel, haversineKm } from "../../lib/utils/journey";
import { ROUTES } from "../../lib/routes";
import { spotRowThumbPath } from "../../lib/utils/spotThumbPath";
import PlaceName from "../components/PlaceName";
import SaveSpotButton from "../components/SaveSpotButton";
import { BTN_LINE } from "../components/buttonStyles";
import MapListRow, { ROW_NAME, ROW_NAME_SIZE } from "./MapListRow";

/** 1回に足す件数。**全件（7,500件）を一度に並べない**。減らすのは絞り込みで、残りは押して足す */
const PAGE = 30;

/**
 * 地図に出ている観光スポットの一覧（地図の「観光スポット」のタブ）。
 *
 * **「人気」「評価」「訪問者数」「写真の枚数」は出さない**（owner の指示 2026-09-22。並べると順位の表に見える）。
 * 並びは渡された順（見えている範囲の中を近い順・`sortByViewport`）。地図を動かして並びが変わっても、広げた件数は保つ
 * （`pageKey`＝絞り込みの結果が同じ間は同じ一覧とみなす）。0件の案内は呼ぶ側（`MapPageClient`）が出す
 */
export default function MapSpotList({ spots, locale, pageKey = spots, from, saved }: {
    /** 絞り込み（語と範囲）を通したあとのスポット */
    spots: readonly SpotPin[];
    locale: "ja" | "en";
    /** 件数を先頭の30件に戻す合図。並べ替えただけの配列を渡すときは、並べる前の配列を渡す */
    pageKey?: unknown;
    /** 距離の起点（地図の中心。並びの起点と同じ）。まだ分からなければ距離を出さない */
    from?: { lat: number; lng: number };
    /** 並べる頁が1回だけ引いた行きたい場所。渡すと行の右に旗を出す */
    saved?: SavedSpots;
}) {
    const en = locale === "en";
    // **どの配列に対する件数かを一緒に持つ**（絞り込みが変わったら先頭に戻る。effect で戻さない）
    const [pager, setPager] = useState<{ of: unknown; n: number }>({ of: pageKey, n: PAGE });
    const limit = pager.of === pageKey ? pager.n : PAGE;
    const left = (spots.length - limit).toLocaleString("en-US");

    return (
        <>
            <ul className="list-none m-0 p-0" data-testid="map-spot-list">
                {spots.slice(0, limit).map((s) => (
                    <li key={s.slug}>
                        {/* 写真を出してよいかの判断はサーバー側で済んでいる（`hasSpotRowThumb`） */}
                        <MapListRow href={`${ROUTES.SPOTS}/${s.slug}`} src={s.thumb ? spotRowThumbPath(s.slug) : undefined} testId="map-spot-row" round
                                    action={saved && <SaveSpotButton slug={s.slug} name={s.name} locale={locale} kind="spot" variant="icon" place={s.region || undefined}
                                                                     image={s.thumb ? spotRowThumbPath(s.slug) : undefined} spots={saved} />}>
                            <span className={ROW_NAME} style={ROW_NAME_SIZE}><PlaceName name={s.name} /></span>
                            <span className="block truncate text-text-3 mt-0.5" style={{ fontSize: "12px", lineHeight: "16px" }}>
                                {/* 確かめていない行は、そう名乗る */}
                                {s.draft && <span className="mr-1.5">{en ? "Draft" : "観光スポット（下書き）"}</span>}
                                {from && <span className="mr-2 tabular-nums">{distanceLabel(haversineKm(from, s), !en)}</span>}
                                {s.region}
                            </span>
                        </MapListRow>
                    </li>
                ))}
            </ul>
            {spots.length > limit && (
                <button type="button" onClick={() => setPager({ of: pageKey, n: limit + PAGE })}
                        className={`mt-4 w-full ${BTN_LINE} hover:bg-white/10 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent`}
                        style={{ touchAction: "manipulation" }} data-testid="map-spot-more">
                    {en ? `Show more (${left} left)` : `さらに表示する（残り${left}か所）`}
                </button>
            )}
        </>
    );
}
