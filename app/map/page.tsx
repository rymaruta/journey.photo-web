import { preconnect, preload } from "react-dom";
import MapPageClient from "./MapPageClient";
import { spotPins } from "../../lib/data/spotLink";
import { MAP_PINS_URL } from "../../lib/utils/mapPins";
import { mapBootScript } from "../../lib/map/mapBoot";
import { MAPKIT_SCRIPT_URL } from "../../lib/map/mapkitLoader";

/** 一覧の最初の1画面分（`MapSpotList` の `PAGE` と同じ数）。検索が読むリンクと、印が届くまでの一覧に使う */
const FIRST_ROWS = 30;

/**
 * 撮影地マップ（`/map`）の**サーバー側の殻**。
 *
 * 🔴 **台帳は画面のコードから読まない**（`MapPageClient` は `"use client"` なので、`content/spots.json` の全文が
 * チャンクに載る）。**印の全部を props でも渡さない**——props は HTML に埋まり、1万か所で頁が 1.7MB になって、
 * 電話で地図が出るのが遅れていた（2026-12-28 owner「Appleの地図が重い」）。渡すのは最初の30行と全体の数だけ。
 * 全部は `/app/data/map-pins.json` から取る（`useSpotPins`）。
 *
 * 印のファイル（約 310KB）は優先を下げる——頁を動かす部品と回線を取り合うと、地図の用意が遅れる。
 * 印のファイルと Apple の地図の最初の部品は、頁を読みながら先に取り始める（順番に待たない）。部品を読むだけでは
 * 地図の表示の回数は増えない（数えるのは、鍵を取って地図を作ったとき）
 */
export default function MapPage() {
    preload(MAP_PINS_URL, { as: "fetch", crossOrigin: "anonymous", fetchPriority: "low" });
    preconnect(new URL(MAPKIT_SCRIPT_URL).origin, { crossOrigin: "anonymous" });
    preload(MAPKIT_SCRIPT_URL, { as: "script", crossOrigin: "anonymous" });
    const apiBase = process.env.NEXT_PUBLIC_USE_LOCAL_API === "true" ? undefined : process.env.NEXT_PUBLIC_USER_API_BASE_URL;
    const pins = spotPins();
    return (
        <>
            {apiBase && <script dangerouslySetInnerHTML={{ __html: mapBootScript(apiBase) }} />}
            <MapPageClient firstSpots={pins.slice(0, FIRST_ROWS)} total={pins.length} />
        </>
    );
}
