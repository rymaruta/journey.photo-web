// scripts/spot-tiles.ts
//
// **`/spots` の県と国の小さい札の写真を作る**（短い辺 360px の AVIF・`public/images/spots/tile/<slug>.avif`・2026-12-28）。
//
// 電話の3列の札は約 111px で、3倍の細かさの画面では 333px 要る。短い辺 240px のサムネでは 0.72 倍と粗く、
// 480px の札用の版を48枚あまり読ませると開いた直後に約1MB 増える。360px の AVIF なら、サムネの JPEG と同じくらいの重さで足りる。
// 作るのはこの頁に出す写真だけ（60枚ほど）。コミットせず、ビルドの前に作る（`deploy.yml`）。無い札は、画面がサムネへ戻す（`SpotPhoto`）。
//
//     npx tsx scripts/spot-tiles.ts

import fs from "node:fs";
import path from "node:path";
import { spotIndexPhotos } from "../lib/data/spotIndexPhotos";
import { SPOT_TILE_DIR, SPOT_TILE_SHORT } from "../lib/utils/spotThumbPath";
import { CARD_QUALITY, SRC_DIR, makeSpotThumb } from "./spot-thumbs.mjs";

export async function makeSpotTiles(outDir = path.join(SRC_DIR, path.basename(SPOT_TILE_DIR))): Promise<string[]> {
    const { areaCovers, countries } = spotIndexPhotos();
    const names = new Set([...Object.values(areaCovers), ...countries.map((c) => c.cover)]
        .flatMap((c) => (c ? [path.basename(c.src, ".jpg")] : [])));
    // 前の回の写真を残さない（札の写真は台帳で変わる）
    fs.rmSync(outDir, { recursive: true, force: true });
    fs.mkdirSync(outDir, { recursive: true });
    const made: string[] = [];
    for (const name of names) {
        const src = path.join(SRC_DIR, `${name}.jpg`);
        if (!fs.existsSync(src)) continue;
        const { data } = await makeSpotThumb(src, { short: SPOT_TILE_SHORT, quality: CARD_QUALITY, format: "avif" });
        fs.writeFileSync(path.join(outDir, `${name}.avif`), data);
        made.push(name);
    }
    return made;
}

if (process.argv[1] && path.basename(process.argv[1]) === "spot-tiles.ts") {
    void makeSpotTiles().then((made) => console.log(`[spot-tiles] 作った ${made.length}`), (e) => { console.error(e); process.exit(1); });
}
