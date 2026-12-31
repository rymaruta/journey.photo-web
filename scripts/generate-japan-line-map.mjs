#!/usr/bin/env node
// 旅の一行に置く小さい日本地図（`app/components/JapanLineMap.tsx`）の県の形を作る。
//
// Usage: node scripts/generate-japan-line-map.mjs <japan-prefectures.json> > lib/data/japanLineMap.ts
//
// 入力は journey.photo-ios の `Sources/JourneyPhoto/Resources/japan-prefectures.json`（Natural Earth・パブリックドメイン）。
// 作り方は iOS の `PrefectureMapGeometry.build` と `JapanLineMapShapes` と同じ:
// 本土の外接箱を幅いっぱいに、北緯30度より南の島（小笠原など）は描かない、沖縄は左上に本土と同じ縮尺で置く。
// 幅 33 に縮めて 0.3 より近い点をまとめ、点が3つ残らない島は落とす（県のいちばん大きい形は残す）。
// 出すパスは 10 倍の整数（viewBox の幅 330）
import fs from "node:fs";
import path from "node:path";

const shapes = JSON.parse(fs.readFileSync(process.argv[2], "utf8"));
const prefTs = fs.readFileSync(path.join(import.meta.dirname, "..", "lib", "data", "prefectures.ts"), "utf8");
const slugs = [...prefTs.matchAll(/\{ name: "([^"]+)", slug: "([a-z]+)"/g)].map((m) => [m[1], m[2]]);
if (shapes.length !== 47 || slugs.length !== 47) throw new Error(`県が47ではない: ${shapes.length} / ${slugs.length}`);

const WIDTH = 33, STEP = 0.3, PAD = 16, OKINAWA = "沖縄県", rad = Math.PI / 180;
const box = (rings) => {
    const p = rings.flat();
    const lng = p.map((q) => q[0]), lat = p.map((q) => q[1]);
    return { w: Math.min(...lng), e: Math.max(...lng), s: Math.min(...lat), n: Math.max(...lat) };
};
const meanLat = (r) => r.reduce((a, p) => a + p[1], 0) / r.length;
const rings = new Map(shapes.map((s) => [s.n, s.r.filter((r) => r.length >= 3 && (s.n === OKINAWA || meanLat(r) >= 30))]));
const main = box([...rings].filter(([n]) => n !== OKINAWA).flatMap(([, r]) => r));
const cos = (b) => Math.cos(((b.s + b.n) / 2) * rad);
const k = 1000 / ((main.e - main.w) * cos(main));
const ok = box(rings.get(OKINAWA));
const project = (name) => (name === OKINAWA
    ? ([x, y]) => [PAD + (x - ok.w) * cos(ok) * k, PAD + (ok.n - y) * k]
    : ([x, y]) => [(x - main.w) * cos(main) * k, (main.n - y) * k]);

const scale = WIDTH / 1000;
const area = (r) => Math.abs(r.reduce((a, p, i) => { const q = r[(i + 1) % r.length]; return a + p[0] * q[1] - q[0] * p[1]; }, 0));
function thin(polygons) {
    const scaled = polygons.map((r) => r.map(([x, y]) => [x * scale, y * scale]));
    const kept = scaled.map((r) => r.reduce((out, p) => {
        const last = out.at(-1);
        if (!last || Math.abs(p[0] - last[0]) + Math.abs(p[1] - last[1]) >= STEP) out.push(p);
        return out;
    }, [])).filter((r) => r.length >= 3);
    return kept.length ? kept : [scaled.reduce((a, b) => (area(b) > area(a) ? b : a))];
}
const toPath = (r) => {
    const pts = r.map(([x, y]) => [Math.round(x * 10), Math.round(y * 10)]);
    const rel = pts.slice(1).map(([x, y], i) => `${x - pts[i][0]} ${y - pts[i][1]}`);
    return `M${pts[0].join(" ")}l${rel.join(" ").replace(/ -/g, "-")}z`;
};

console.log(`// lib/data/japanLineMap.ts（**生成物**・手で直さない）
//
// 旅の一行の小さい日本地図の47県の形。作り方は \`scripts/generate-japan-line-map.mjs\`。
// 出どころは Natural Earth（パブリックドメイン）。[スラッグ, パス d]。単位は viewBox（幅 330）

export const LINE_MAP_W = ${WIDTH * 10};
export const LINE_MAP_H = ${Math.round((main.n - main.s) * k * scale * 10)};

export const LINE_MAP_SHAPES: readonly (readonly [slug: string, d: string])[] = [`);
for (const [name, slug] of slugs) console.log(`    ["${slug}", "${thin(rings.get(name).map((r) => r.map(project(name)))).map(toPath).join("")}"],`);
console.log("];");
