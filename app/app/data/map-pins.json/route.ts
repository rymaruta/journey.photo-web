import { spotPins } from "@/lib/data/spotLink";
import { packPins } from "@/lib/utils/mapPins";

/**
 * **地図の印**（`/app/data/map-pins.json`）。`/map` と `/saved-spots/map` が読む（`useSpotPins`・アプリは読まない）。
 * ビルドのときに1回だけ組み立てる。配り方は `spot-search.json` と同じ
 */
export const dynamic = "force-static";

export function GET(): Response {
    return new Response(JSON.stringify(packPins(spotPins())), {
        headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "public, max-age=3600" },
    });
}
