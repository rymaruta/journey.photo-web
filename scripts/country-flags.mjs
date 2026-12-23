// scripts/country-flags.mjs
//
// 国旗の絵を `public/flags/` に置く（2026-12-23 owner「国旗もつけたい」）。
//
//   npm pack flag-icons@7.2.3 && tar xzf flag-icons-7.2.3.tgz
//   node scripts/country-flags.mjs package
//
// 元は flag-icons（MIT・`public/licenses/flag-icons-LICENSE.txt`）の 4x3 の SVG。**台帳の国（`COUNTRY_SHARD_KEYS`）の分だけ**。
// 紋章の細かい国旗は SVG が重い（スペイン 91KB・セルビア 184KB）ので、`MAX_SVG` を超えるものは 240×180 の WebP（1枚 2〜6KB）にする。
// どちらで置いたかは `lib/utils/countryFlag.ts` の `RASTER_FLAGS`。食い違いは `countryFlag.test.ts` が落とす。
// 絵文字の国旗は使わない（Windows で出ない）
import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";

const MAX_SVG = 3000;
const source = process.argv[2];
if (!source) { console.error("flag-icons を展開した場所を渡してください"); process.exit(1); }
const root = path.join(import.meta.dirname, "..");
const table = fs.readFileSync(path.join(root, "lib/data/spotFeedShards.ts"), "utf8");
const keys = /COUNTRY_SHARD_KEYS[^{]*\{([\s\S]*?)\n\};/.exec(table)[1];
const codes = [...keys.matchAll(/: "([a-z]{2})"/g)].map((m) => m[1]).sort();
const out = path.join(root, "public/flags");
fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });
const raster = [];
let total = 0;
for (const code of codes) {
    const svg = fs.readFileSync(path.join(source, "flags/4x3", `${code}.svg`));
    let file = `${code}.svg`, body = svg;
    if (svg.length > MAX_SVG) {
        file = `${code}.webp`;
        body = await sharp(svg, { density: 108 }).resize(240, 180).webp({ quality: 80, effort: 6 }).toBuffer();
        raster.push(code);
    }
    fs.writeFileSync(path.join(out, file), body);
    total += body.length;
}
fs.copyFileSync(path.join(source, "LICENSE"), path.join(root, "public/licenses/flag-icons-LICENSE.txt"));
console.log(`${codes.length} 枚・${total} バイト`);
console.log(`RASTER_FLAGS: ${raster.join(" ")}`);
