import React from "react";

/** iOS の CompositionCatalogView と同じ37種類。頭の18種類が「基本の構図」、残りが「そのほかのガイド線」 */
export const GUIDES = [
    { id: "thirds", ja: "三分割", en: "Rule of thirds", sceneJa: "風景、人物、街並み", sceneEn: "Landscapes, portraits and streets", tipJa: "被写体を縦横の交点に置くと、余白に視線の流れが生まれます。", tipEn: "Place your subject at an intersection to create visual flow." },
    { id: "hinomaru", ja: "日の丸", en: "Centered (Hinomaru)", sceneJa: "人物、花、印象的な建築", sceneEn: "Portraits, flowers and architecture", tipJa: "主役を中央に置き、周囲の背景をシンプルに整えます。", tipEn: "Center the subject and simplify the background." },
    { id: "diagonals", ja: "対角線", en: "Diagonals", sceneJa: "道路、橋、山並み", sceneEn: "Roads, bridges and ridgelines", tipJa: "斜めの線を意識すると、奥行きや動きを表現できます。", tipEn: "Use diagonal lines to emphasize depth and movement." },
    { id: "halves", ja: "二分割と十字", en: "Halves / cross", sceneJa: "水平線、建築", sceneEn: "Horizons and architecture", tipJa: "中央で上下左右を分け、形の対比を意識します。", tipEn: "Divide the frame in half to emphasize contrast." },
    { id: "symmetry", ja: "シンメトリー", en: "Symmetry", sceneJa: "反射、建物、回廊", sceneEn: "Reflections and architecture", tipJa: "左右の形が釣り合う位置を探します。", tipEn: "Align matching shapes across the center." },
    { id: "horizon", ja: "水平線", en: "Horizon", sceneJa: "海、湖、夕景", sceneEn: "Seascapes, lakes and sunsets", tipJa: "水平を保ち、空と地面の比率を調整します。", tipEn: "Keep the horizon level and balance sky and ground." },
    { id: "grid4", ja: "4×4", en: "4×4 grid", sceneJa: "建築、細かな配置", sceneEn: "Architecture and precise framing", tipJa: "細かい格子を使って要素の位置と間隔を揃えます。", tipEn: "Use the grid to align objects and spacing." },
    { id: "squareGrid", ja: "方眼", en: "Square grid", sceneJa: "建築、パターン", sceneEn: "Architecture and patterns", tipJa: "縦横の反復を確認し、歪みを抑えます。", tipEn: "Check repeating lines and minimize distortion." },
    { id: "tianzige", ja: "田字格", en: "Tian grid", sceneJa: "建築、静物", sceneEn: "Architecture and still life", tipJa: "中央の縦横線を基準に四隅のバランスを整えます。", tipEn: "Balance the four quadrants around the center." },
    { id: "mizige", ja: "米字格", en: "Mi grid", sceneJa: "建築、放射状の被写体", sceneEn: "Architecture and radiating subjects", tipJa: "中心から四隅への対角線を使って視線を導きます。", tipEn: "Guide the eye with lines from the center to each corner." },
    { id: "phiGrid", ja: "ファイグリッド", en: "Phi grid", sceneJa: "風景、人物", sceneEn: "Landscapes and portraits", tipJa: "黄金比に近い位置に被写体を置いて余白を整えます。", tipEn: "Use golden-ratio divisions to balance the frame." },
    { id: "thirdsDiagonals", ja: "3×3＋対角", en: "Thirds + diagonals", sceneJa: "街並み、道路", sceneEn: "Streets and roads", tipJa: "三分割と対角線の交点を意識します。", tipEn: "Use intersections of thirds and diagonals." },
    { id: "triangle", ja: "三角", en: "Triangle", sceneJa: "山、人物の配置", sceneEn: "Mountains and subject groups", tipJa: "三角形の頂点に視線を集めて安定感を出します。", tipEn: "Arrange subjects around a triangle for stability." },
    { id: "radial", ja: "放射線", en: "Radial lines", sceneJa: "建築、トンネル", sceneEn: "Architecture and tunnels", tipJa: "線が集まる一点に主役を置きます。", tipEn: "Place the focal point where the lines converge." },
    { id: "square", ja: "1:1", en: "1:1", sceneJa: "真上から見た料理、花、左右対称の建物", sceneEn: "Flat lays, flowers and symmetrical buildings", tipJa: "上下と左右の余白を同じくらいにそろえると、中央に置いた主役が落ち着きます。", tipEn: "Even out the margins on all sides so a centered subject feels settled." },
    { id: "ratio4x5", ja: "4:5", en: "4:5", sceneJa: "人物の上半身、縦に長い建物", sceneEn: "Half-length portraits and tall buildings", tipJa: "頭の上に少し空きを残し、足もとの余計な物を枠の外へ出します。", tipEn: "Leave a little room above the head and push clutter below out of the frame." },
    { id: "ratio9x16", ja: "9:16", en: "9:16", sceneJa: "滝、塔、路地、ストーリーの写真", sceneEn: "Waterfalls, towers, alleys and stories", tipJa: "足もとから空まで縦に積み、文字やボタンが重なる上下の端に主役を置かないようにします。", tipEn: "Stack the scene from ground to sky and keep the subject away from the top and bottom edges." },
    { id: "ratio16x9", ja: "16:9", en: "16:9", sceneJa: "山並み、海、夜景の街", sceneEn: "Ridgelines, seas and city lights", tipJa: "空と地面を減らして横の広がりを見せ、主役を左右どちらかへ寄せます。", tipEn: "Trim sky and ground to show the width, and set the subject to one side." },
    { id: "goldenSpiral", ja: "黄金螺旋", en: "Golden spiral", sceneJa: "花、貝、らせん階段", sceneEn: "Flowers, shells and spiral stairs", tipJa: "渦が巻き込む先に主役を置き、外側の弧に沿って脇役や道を流します。", tipEn: "Put the subject where the spiral tightens and let paths follow the outer curve." },
    { id: "fibonacciGrid", ja: "フィボナッチ格子", en: "Fibonacci grid", sceneJa: "静物、料理、店先", sceneEn: "Still life, food and shopfronts", tipJa: "いちばん小さなマスに主役を、大きなマスに背景を入れて、大小の差をつけます。", tipEn: "Give the smallest cell to the subject and the largest to the background." },
    { id: "goldenTriangle", ja: "黄金三角形", en: "Golden triangles", sceneJa: "斜面、階段、寝転ぶ人", sceneEn: "Slopes, stairs and reclining figures", tipJa: "長い対角線に稜線や手すりを重ね、短い線とぶつかる所に主役を置きます。", tipEn: "Lay a ridge or handrail on the long diagonal and place the subject where a short line meets it." },
    { id: "diagonal45", ja: "45°の対角", en: "45° diagonals", sceneJa: "影、横断歩道、階段の手すり", sceneEn: "Shadows, crossings and handrails", tipJa: "影や段差の線を45°にそろえると、平らな場面にも勢いが出ます。", tipEn: "Match shadows or steps to 45° to add energy to a flat scene." },
    { id: "obliqueThirds", ja: "斜めの三分割", en: "Oblique thirds", sceneJa: "坂道、川岸、列に並ぶ物", sceneEn: "Sloping streets, riverbanks and rows", tipJa: "平行な斜めの線で画面を3つの帯に分け、手前、主役、奥を1つずつ入れます。", tipEn: "Split the frame into three slanted bands for foreground, subject and distance." },
    { id: "dynamicSymmetry", ja: "ダイナミックシンメトリー", en: "Dynamic symmetry", sceneJa: "踊る人、祭り、スポーツ", sceneEn: "Dancers, festivals and sports", tipJa: "体や腕の向きを斜めの線に合わせ、線どうしが交わる所に顔を置きます。", tipEn: "Align limbs with the slanted lines and put the face where they cross." },
    { id: "armature", ja: "アーマチュア", en: "Armature", sceneJa: "群像、市場、にぎやかな街角", sceneEn: "Groups, markets and busy corners", tipJa: "人や物が多い場面で、顔や手を線の交点に散らし、視線の通り道を作ります。", tipEn: "In crowded scenes, spread faces and hands over the crossings to lead the eye." },
    { id: "rootRectangle", ja: "ルート長方形", en: "Root rectangle", sceneJa: "横に長い建物、海岸線", sceneEn: "Long buildings and coastlines", tipJa: "√2の枠に主役を収め、上下にはみ出す空や地面は切り落とすつもりで構えます。", tipEn: "Fit the subject in the √2 frame and plan to crop the sky and ground outside it." },
    { id: "tunnel", ja: "トンネル", en: "Tunnel", sceneJa: "並木道、洞窟、アーチ", sceneEn: "Tree-lined paths, caves and arches", tipJa: "まわりを暗く落とし、明るい出口の中心に主役を置いて奥へ引き込みます。", tipEn: "Keep the edges dark and place the subject in the bright opening." },
    { id: "frameWithin", ja: "額縁", en: "Frame within a frame", sceneJa: "窓、鳥居、門、木の枝", sceneEn: "Windows, torii, gates and branches", tipJa: "手前の窓や枝で四辺を囲み、枠ではなく奥の主役にピントを合わせます。", tipEn: "Surround the scene with a window or branches and focus on the subject beyond." },
    { id: "negativeSpace", ja: "余白", en: "Negative space", sceneJa: "空、雪原、霧、壁", sceneEn: "Sky, snowfields, fog and walls", tipJa: "主役は小さく端に寄せ、何もない面を広く残して静けさを出します。", tipEn: "Keep the subject small and off to one side, and leave the empty area wide." },
    { id: "lShape", ja: "L字", en: "L shape", sceneJa: "木と地面、塔と街、崖と海", sceneEn: "A tree and the ground, a tower and its town", tipJa: "縦の柱と横の地面でL字を作り、空いた角に光や遠景を入れます。", tipEn: "Form an L with an upright and the ground, then let light or distance fill the open corner." },
    { id: "zShape", ja: "Z字", en: "Z shape", sceneJa: "つづら折りの道、棚田、看板の並ぶ通り", sceneEn: "Switchbacks, terraces and signed streets", tipJa: "上の横線から斜めに下り、下の横線で止まるように、目を引く物を順に並べます。", tipEn: "Place points of interest along the top, down the slant and across the bottom." },
    { id: "sCurve", ja: "S字", en: "S curve", sceneJa: "川、海岸道路、参道", sceneEn: "Rivers, coastal roads and approaches", tipJa: "曲がる道や川を手前から奥まで入れ、終わりに山や建物を置きます。", tipEn: "Follow a winding road or river from front to back and end it on a landmark." },
    { id: "cCurve", ja: "C字", en: "C curve", sceneJa: "入り江、皿の縁、曲がり角", sceneEn: "Coves, plate rims and bends", tipJa: "弧の内側を空けておき、そこに船や人など主役を1つだけ入れます。", tipEn: "Leave the inside of the curve open and place a single subject there." },
    { id: "otherRatios", ja: "3:2、2:1、XPan、√2", en: "3:2, 2:1, XPan, √2", sceneJa: "映画のような横長の景色、プリント用の写真", sceneEn: "Cinematic scenes and prints", tipJa: "3:2は標準、2:1とXPanは横の広がり、√2は用紙向けです。撮る前に仕上がりの形を決めます。", tipEn: "3:2 is standard, 2:1 and XPan stretch wide, √2 suits paper. Decide before you shoot." },
    { id: "grid6x4", ja: "6×4", en: "6×4 grid", sceneJa: "窓の並ぶビル、棚、タイル", sceneEn: "Window façades, shelves and tiles", tipJa: "くり返す窓や棚をマス目にそろえ、1マスだけ違う物を入れて目を留めます。", tipEn: "Line up repeating windows or shelves, then let one cell break the pattern." },
    { id: "iphone", ja: "iPhone 標準", en: "iPhone default", sceneJa: "旅のスナップ、ふだんの1枚", sceneEn: "Travel snaps and everyday shots", tipJa: "カメラの設定で出せるグリッドと同じ線です。迷ったら地平線を横線に、人を縦線に合わせます。", tipEn: "The same lines as the Camera app grid. Rest the horizon on one and a person on another." },
    { id: "level", ja: "水準器", en: "Level", sceneJa: "海、湖、建物の正面、真上からの料理", sceneEn: "Seas, lakes, façades and flat lays", tipJa: "地平線や床の線を中央の線と平行にします。傾けるなら、はっきり傾けます。", tipEn: "Keep the horizon parallel to the line. If you tilt, tilt on purpose." },
] as const;
export type GuideId = (typeof GUIDES)[number]["id"];
export const BASIC_COUNT = 18;

/** 向きと比率を選べる構図の選択肢（並びは `guidePath` の `variant` の番号） */
const FLIP = [{ ja: "標準", en: "Standard" }, { ja: "左右反転", en: "Mirrored" }];
export const VARIANTS: Partial<Record<GuideId, ReadonlyArray<{ ja: string; en: string }>>> = {
    symmetry: [{ ja: "左右", en: "Left and right" }, { ja: "上下", en: "Top and bottom" }],
    horizon: [{ ja: "下寄り", en: "Low" }, { ja: "上寄り", en: "High" }],
    diagonals: [{ ja: "左上→右下", en: "Top left → bottom right" }, { ja: "左下→右上", en: "Bottom left → top right" }, { ja: "両方向", en: "Both" }],
    otherRatios: ["3:2", "2:1", "XPan 65:24", "√2:1"].map((r) => ({ ja: r, en: r })),
    triangle: [{ ja: "上向き", en: "Pointing up" }, { ja: "下向き", en: "Pointing down" }],
    lShape: [{ ja: "左下", en: "Bottom left" }, { ja: "右下", en: "Bottom right" }, { ja: "左上", en: "Top left" }, { ja: "右上", en: "Top right" }],
    zShape: FLIP, sCurve: FLIP, cCurve: FLIP,
};

/** 枠に合わせて伸び縮みしてよい線（分割の位置が割合で決まる物）。300×400 の中に描いてある */
const STRETCH: Partial<Record<GuideId, string | string[]>> = {
    thirds: "M100 0V400M200 0V400M0 133.33H300M0 266.67H300",
    halves: "M150 0V400M0 266.667H300",
    grid4: "M75 0V400M150 0V400M225 0V400M0 100H300M0 200H300M0 300H300",
    tianzige: "M150 0V400M0 200H300",
    mizige: "M150 0V400M0 200H300M0 0L300 400M300 0L0 400",
    phiGrid: "M114.59 0V400M185.41 0V400M0 152.786H300M0 247.214H300",
    thirdsDiagonals: "M100 0V400M200 0V400M0 133.33H300M0 266.67H300M0 0L300 400M300 0L0 400",
    radial: "M150 200L0 0M150 200L150 0M150 200L300 0M150 200L0 200M150 200L300 200M150 200L0 400M150 200L150 400M150 200L300 400",
    goldenSpiral: "M0 400H300V0H0V247H185V94H70V209H141V138H97V182H124",
    fibonacciGrid: "M185 0V400M0 247H300M0 94H185M70 94V247M70 209H185M141 94V209",
    obliqueThirds: "M0 0L300 400M0 133L200 400M100 0L300 267",
    grid6x4: "M75 0V400M150 0V400M225 0V400M0 66.667H300M0 133.333H300M0 200H300M0 266.667H300M0 333.333H300",
    iphone: "M100 0V400M200 0V400M0 133.33H300M0 266.67H300",
    diagonals: ["M0 0L300 400", "M0 400L300 0", "M0 0L300 400M300 0L0 400"],
    symmetry: ["M150 0V400", "M0 200H300"],
    triangle: ["M150 72L252 320L48 320Z", "M150 328L252 80L48 80Z"],
    lShape: ["M66 56V320H258", "M234 56V320H42", "M66 344V80H258", "M234 344V80H42"],
    zShape: ["M48 88H252L48 312H252", "M252 88H48L252 312H48"],
    sCurve: ["M105 24C285 120 15 280 195 376", "M195 24C15 120 285 280 105 376"],
    cCurve: ["M216 56C24 40 24 360 216 344", "M84 56C276 40 276 360 84 344"],
};

/** 切り取りの枠の比（横 ÷ 縦）。伸ばすと 1:1 が 1:1 でなくなるので、枠に収まる大きさを毎回計算する */
const CROP: Partial<Record<GuideId, number>> = {
    square: 1, ratio4x5: 4 / 5, ratio9x16: 9 / 16, ratio16x9: 16 / 9, rootRectangle: Math.SQRT2,
};
/** 長い辺 ÷ 短い辺。向きは枠（写真の縦横）に合わせる */
const OTHER_RATIOS = [3 / 2, 2, 65 / 24, Math.SQRT2];

const n = (v: number) => Math.round(v * 100) / 100;
const line = (...p: number[]) => `M${n(p[0])} ${n(p[1])}L${n(p[2])} ${n(p[3])}`;

function crop(ratio: number, w: number, h: number): string {
    const cw = Math.min(w, h * ratio), ch = cw / ratio;
    return `M${n((w - cw) / 2)} ${n((h - ch) / 2)}h${n(cw)}v${n(ch)}h${n(-cw)}Z`;
}

/**
 * ガイド線の形。枠は写真の縦横の比になるので、**横 w・縦 h の枠に対して**線を作る。
 * 割合で決まる線は伸ばし、比・45°・直角・正方形・円が意味を持つ線は計算する
 */
export function guidePath(id: GuideId, variant: number, w: number, h: number): string {
    const flat = STRETCH[id];
    if (flat) {
        // 300×400 の座標を枠へ写す（使っている命令は M L H V C Z と、その絶対座標だけ）
        return (typeof flat === "string" ? flat : flat[variant] ?? flat[0]).replace(/([MLHVC])([^MLHVCZ]+)/g, (_, c: string, args: string) =>
            c + args.trim().split(/[\s,]+/).map((v, i) => n(Number(v) * (c === "V" || (c !== "H" && i % 2 === 1) ? h / 400 : w / 300))).join(" "));
    }
    const s = Math.min(w, h);
    if (CROP[id]) return crop(CROP[id]!, w, h);
    if (id === "otherRatios") { const r = OTHER_RATIOS[variant] ?? 1.5; return crop(w > h ? r : 1 / r, w, h); }
    if (id === "horizon") return line(0, h * (variant === 0 ? 2 : 1) / 3, w, h * (variant === 0 ? 2 : 1) / 3);
    if (id === "squareGrid") {
        let d = "";
        const cell = s / 6;
        for (let k = 0; k * cell < Math.max(w, h) / 2 - 0.01; k++) {
            for (const v of k ? [k * cell, -k * cell] : [0]) {
                if (Math.abs(v) < w / 2 - 0.01) d += line(w / 2 + v, 0, w / 2 + v, h);
                if (Math.abs(v) < h / 2 - 0.01) d += line(0, h / 2 + v, w, h / 2 + v);
            }
        }
        return d;
    }
    if (id === "diagonal45") return line(0, 0, s, s) + line(w, 0, w - s, s) + line(0, h, s, h - s) + line(w, h, w - s, h - s);
    if (id === "goldenTriangle") {
        // 対角線へ、残りの2つの角から直角に下ろす
        const t = (w * w) / (w * w + h * h);
        return line(0, 0, w, h) + line(w, 0, w * t, h * t) + line(0, h, w * (1 - t), h * (1 - t));
    }
    // ダイナミックシンメトリーとアーマチュア: 2本の対角線と、角から対角線に直角に交わる線
    const [rx, ry] = h >= w ? [w, (w * w) / h] : [(h * h) / w, h];
    const dynamic = line(0, 0, w, h) + line(w, 0, 0, h)
        + line(0, 0, rx, ry) + line(w, 0, w - rx, ry) + line(0, h, rx, h - ry) + line(w, h, w - rx, h - ry);
    if (id === "dynamicSymmetry") return dynamic;
    return dynamic + line(w / 2, 0, w / 2, h);
}

/** 円や点など、形を崩せない物の印。枠の真ん中を原点にして、300×400 に対する大きさで描く */
function Marks({ id, w, h }: { id: GuideId; w: number; h: number }) {
    const k = Math.min(w / 300, h / 400);
    switch (id) {
        case "hinomaru": return <><circle cx={w / 2} cy={h / 2} r={35 * k} /><path d={line(w / 2, h / 2 - 60 * k, w / 2, h / 2 + 60 * k) + line(w / 2 - 60 * k, h / 2, w / 2 + 60 * k, h / 2)} /></>;
        case "tunnel": return <><ellipse cx={w / 2} cy={h / 2} rx={w * 0.38} ry={h * 0.38} /><circle cx={w / 2} cy={h / 2} r={3 * k} fill="#fff" /></>;
        case "frameWithin": return <rect x={w * 0.12} y={h * 0.12} width={w * 0.76} height={h * 0.76} rx={15 * k} />;
        case "negativeSpace": return <><rect x={w * 2 / 3 - 18 * k} y={h * 0.685 - 24 * k} width={36 * k} height={48 * k} /><circle cx={w * 2 / 3} cy={h * 0.685} r={3 * k} fill="#fff" /></>;
        case "level": return <path d={line(w * 0.133, h / 2, w * 0.867, h / 2) + line(w * 0.067, h / 2 - 15 * k, w * 0.067, h / 2 + 15 * k) + line(w * 0.933, h / 2 - 15 * k, w * 0.933, h / 2 + 15 * k)} />;
        default: return null;
    }
}
const MARKS: ReadonlySet<GuideId> = new Set(["hinomaru", "tunnel", "frameWithin", "negativeSpace", "level"]);

/** 一覧の行の小さな図（幅 44・縦横 3:4・角 8）。名前が隣にあるので読み上げない */
export function GuideThumb({ id }: { id: GuideId }) {
    return (
        <svg viewBox="0 0 300 400" aria-hidden="true" fill="none" stroke="#fff" strokeOpacity="0.7"
             className="w-11 shrink-0 rounded-[8px] bg-white/6 ring-1 ring-inset ring-white/25 [&_*]:[vector-effect:non-scaling-stroke]">
            {MARKS.has(id) ? <Marks id={id} w={300} h={400} /> : <path d={guidePath(id, 0, 300, 400)} />}
        </svg>
    );
}

/** 見本か写真に重ねるガイド線。`ratio` は枠の縦横の比（横 ÷ 縦） */
export function GuideLines({ id, variant, ratio, rotation, flipped, opacity, label }: {
    id: GuideId; variant: number; ratio: number; rotation: number; flipped: boolean; opacity: number; label: string;
}) {
    const h = 400, w = h * ratio;
    // 90°・270° のときは縦横を入れ替えた枠に描いてから回す（回しても写真の端まで届く）
    const [gw, gh] = rotation % 180 ? [h, w] : [w, h];
    return (
        <svg viewBox={`0 0 ${n(w)} ${h}`} preserveAspectRatio="none" role="img" aria-label={label} className="absolute inset-0 h-full w-full [&_*]:[vector-effect:non-scaling-stroke]">
            <g fill="none" stroke="#fff" strokeWidth="2" strokeOpacity={opacity}
               transform={`translate(${n(w / 2)} ${h / 2}) rotate(${rotation}) scale(${flipped ? -1 : 1} 1) translate(${n(-gw / 2)} ${n(-gh / 2)})`}>
                {MARKS.has(id) ? <Marks id={id} w={gw} h={gh} /> : <path d={guidePath(id, variant, gw, gh)} />}
            </g>
        </svg>
    );
}
