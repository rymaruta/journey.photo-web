"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { ROUTES } from "../../lib/routes";
import { useLocale } from "../i18n/context";

/** iOS CompositionCatalogView に対応する撮影ガイドの第一段階。画像は端末内のみで使用する。 */
const GUIDES = [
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
type GuideId = (typeof GUIDES)[number]["id"];

export default function CompositionGuidePage() {
  const { locale } = useLocale();
  const isJa = locale !== "en";
  const [active, setActive] = useState<GuideId>("thirds");
  const [showLines, setShowLines] = useState(true);
  const [lineOpacity, setLineOpacity] = useState(0.35);
  const [rotation, setRotation] = useState(0);
  const [flipped, setFlipped] = useState(false);
  const [variant, setVariant] = useState(0);
  const [photoUrl, setPhotoUrl] = useState<string | null>(null);
  useEffect(() => () => { if (photoUrl) URL.revokeObjectURL(photoUrl); }, [photoUrl]);
  const guide = GUIDES.find((item) => item.id === active)!;
  const variants = active === "symmetry" ? ["左右", "上下"] : active === "horizon" ? ["下寄り", "上寄り"] : active === "diagonals" ? ["左上→右下", "左下→右上", "両方向"] : active === "otherRatios" ? ["3:2", "2:1", "XPan 65:24", "√2:1"] : active === "triangle" ? ["上向き", "下向き"] : active === "lShape" ? ["左下", "右下", "左上", "右上"] : active === "zShape" || active === "sCurve" || active === "cCurve" ? ["標準", "左右反転"] : null;
  const cropRatio = active === "otherRatios" ? [2 / 3, 1 / 2, 24 / 65, 1 / Math.SQRT2][variant] : null;
  const cropWidth = cropRatio === null ? 0 : Math.min(300, 400 * cropRatio);
  const cropHeight = cropRatio === null ? 0 : Math.min(400, 300 / cropRatio);
  return (
    <main className="min-h-screen bg-bg text-white px-4 pt-10 pb-20">
      <div className="mx-auto max-w-xl space-y-6">
        <Link href={ROUTES.HOME} prefetch={false} className="inline-flex min-h-11 items-center text-sm text-white/70">← {isJa ? "ホームへ" : "Home"}</Link>
        <header className="space-y-2">
          <p className="eyebrow text-accent">{isJa ? "撮影ガイド" : "SHOOTING GUIDE"}</p>
          <h1 className="text-3xl font-semibold">{isJa ? "構図一覧" : "Composition guide"}</h1>
          <p className="text-sm leading-relaxed text-white/70">{isJa ? "構図を選び、自分の写真にガイド線を重ねて確認できます。" : "Choose a composition and preview guide lines over your own photo."}</p>
          <p className="text-sm leading-relaxed text-white/70">{isJa ? `三分割、日の丸、黄金螺旋、対角線など、${GUIDES.length}種類の構図を並べています。それぞれに向いている被写体と、構えるときのコツを添えました。` : `${GUIDES.length} compositions, each with the subjects it suits and a tip for framing.`}</p>
          <p className="text-sm font-medium text-white">{isJa ? "写真は端末内だけで表示し、アップロードしません。" : "Your photo stays on this device and is not uploaded."}</p>
        </header>
        <div className="space-y-2" aria-label={isJa ? "構図を選ぶ" : "Choose a composition"}>
          {GUIDES.map((item) => <button key={item.id} type="button" onClick={() => { setActive(item.id); setVariant(0); }} aria-pressed={active === item.id} className={`flex w-full min-h-14 items-center justify-between border-b border-line px-2 text-left ${active === item.id ? "text-[#C9A66B]" : "text-white"}`}>
            <span><strong className="block text-sm">{isJa ? item.ja : item.en}</strong><span className="text-xs text-white/60">{isJa ? item.sceneJa : item.sceneEn}</span></span><span aria-hidden="true">›</span>
          </button>)}
        </div>
        <section className="space-y-4" aria-label={isJa ? "構図の確認" : "Composition preview"}>
          <h2 className="text-xl font-semibold">{isJa ? guide.ja : guide.en}</h2>
          {variants && <fieldset className="space-y-2">
            <legend className="text-sm text-white/75">{isJa ? "構図の向きと比率" : "Guide variant"}</legend>
            <div className="flex flex-wrap gap-2">{variants.map((name, index) => <button key={name} type="button" onClick={() => setVariant(index)} aria-pressed={variant === index} className={`min-h-11 rounded-xl border px-3 text-sm ${variant === index ? "border-[#C9A66B] text-[#C9A66B]" : "border-white/20"}`}>{name}</button>)}</div>
          </fieldset>}
          <div className="relative mx-auto aspect-[3/4] w-full max-w-[270px] overflow-hidden rounded-2xl border border-white/15 bg-gradient-to-br from-slate-600 to-slate-900">
            {photoUrl && <img src={photoUrl} alt={isJa ? "端末内の写真" : "Local photo"} className="absolute inset-0 h-full w-full object-cover" />}
            {showLines && <svg viewBox="0 0 300 400" className="absolute inset-0 h-full w-full" aria-label={isJa ? "構図ガイド線" : "Composition guidelines"}>
              <g fill="none" stroke="#fff" strokeWidth="2" strokeOpacity={lineOpacity} transform={`translate(150 200) rotate(${rotation}) scale(${flipped ? -1 : 1} 1) translate(-150 -200)`}>
                {active === "thirds" && <><path d="M100 0V400M200 0V400M0 133.33H300M0 266.67H300" /></>}
                {active === "hinomaru" && <><circle cx="150" cy="200" r="35" /><path d="M150 140V260M90 200H210" /></>}
                {active === "diagonals" && <path d={variant === 0 ? "M0 0L300 400" : variant === 1 ? "M0 400L300 0" : "M0 0L300 400M300 0L0 400"} />}
                {active === "halves" && <path d="M150 0V400M0 266.667H300" />}
                {active === "symmetry" && (variant === 0 ? <path d="M150 0V400" /> : <path d="M0 200H300" />)}
                {active === "horizon" && <path d="M0 200H300" />}
                {active === "grid4" && <path d="M75 0V400M150 0V400M225 0V400M0 100H300M0 200H300M0 300H300" />}
                {active === "squareGrid" && <path d="M50 0V400M100 0V400M150 0V400M200 0V400M250 0V400M0 50H300M0 100H300M0 150H300M0 200H300M0 250H300M0 300H300M0 350H300" />}
                {active === "tianzige" && <path d="M150 0V400M0 200H300" />}
                {active === "mizige" && <path d="M150 0V400M0 200H300M0 0L300 400M300 0L0 400" />}
                {active === "phiGrid" && <path d="M114.59 0V400M185.41 0V400M0 152.786H300M0 247.214H300" />}
                {active === "thirdsDiagonals" && <path d="M100 0V400M200 0V400M0 133.33H300M0 266.67H300M0 0L300 400M300 0L0 400" />}
                {active === "triangle" && <path d={variant === 0 ? "M150 72L252 320L48 320Z" : "M150 328L252 80L48 80Z"} />}
                {active === "radial" && <path d="M150 200L0 0M150 200L150 0M150 200L300 0M150 200L0 200M150 200L300 200M150 200L0 400M150 200L150 400M150 200L300 400" />}
                {active === "square" && <rect x="0" y="50" width="300" height="300" />}
                {active === "ratio4x5" && <rect x="0" y="12.5" width="300" height="375" />}
                {active === "ratio9x16" && <rect x="37.5" y="0" width="225" height="400" />}
                {active === "ratio16x9" && <rect x="0" y="115.625" width="300" height="168.75" />}
                {active === "goldenSpiral" && <path d="M0 400H300V0H0V247H185V94H70V209H141V138H97V182H124" />}
                {active === "fibonacciGrid" && <path d="M185 0V400M0 247H300M0 94H185M70 94V247M70 209H185M141 94V209" />}
                {active === "goldenTriangle" && <path d="M0 0L300 400M300 0L96 128M0 400L204 272" />}
                {active === "diagonal45" && <path d="M0 0L300 300M300 0L0 300M0 100L300 400M300 100L0 400" />}
                {active === "obliqueThirds" && <path d="M0 0L300 400M0 133L200 400M100 0L300 267" />}
                {active === "dynamicSymmetry" && <path d="M0 0L300 400M300 0L0 400M0 0L300 225M300 0L0 225M0 400L300 175M300 400L0 175" />}
                {active === "armature" && <path d="M0 0L300 400M300 0L0 400M0 0L300 225M300 0L0 225M0 400L300 175M300 400L0 175M150 0V400" />}
                {active === "rootRectangle" && <rect x="0" y="93.934" width="300" height="212.132" />}
                {active === "tunnel" && <><ellipse cx="150" cy="200" rx="114" ry="152" /><circle cx="150" cy="200" r="3" fill="#fff" /></>}
                {active === "frameWithin" && <rect x="36" y="48" width="228" height="304" rx="15" />}
                {active === "negativeSpace" && <><rect x="182" y="250" width="36" height="48" /><circle cx="200" cy="274" r="3" fill="#fff" /></>}
                {active === "lShape" && <path d={["M66 56V320H258", "M234 56V320H42", "M66 344V80H258", "M234 344V80H42"][variant]} />}
                {active === "zShape" && <path d={variant === 0 ? "M48 88H252L48 312H252" : "M252 88H48L252 312H48"} />}
                {active === "sCurve" && <path d={variant === 0 ? "M105 24C285 120 15 280 195 376" : "M195 24C15 120 285 280 105 376"} />}
                {active === "cCurve" && <path d={variant === 0 ? "M216 56C24 40 24 360 216 344" : "M84 56C276 40 276 360 84 344"} />}
                {active === "otherRatios" && <rect x={(300 - cropWidth) / 2} y={(400 - cropHeight) / 2} width={cropWidth} height={cropHeight} />}
                {active === "grid6x4" && <path d="M75 0V400M150 0V400M225 0V400M0 66.667H300M0 133.333H300M0 200H300M0 266.667H300M0 333.333H300" />}
                {active === "iphone" && <path d="M100 0V400M200 0V400M0 133.33H300M0 266.67H300" />}
                {active === "level" && <path d="M40 200H260M20 185V215M280 185V215" />}
              </g>
            </svg>}
          </div>
          <label className="flex min-h-11 cursor-pointer items-center justify-center rounded-xl border border-white/20 px-4 text-sm">
            {isJa ? "自分の写真で構図を確認" : "Try with your photo"}
            <input type="file" accept="image/*" className="sr-only" onChange={(event) => { const file = event.currentTarget.files?.[0]; setPhotoUrl(file ? URL.createObjectURL(file) : null); event.currentTarget.value = ""; }} />
          </label>
          <p className="text-xs text-white/60">{isJa ? "写真は端末内だけで表示し、アップロードしません。" : "Your photo stays on this device and is not uploaded."}</p>
          <label className="flex min-h-11 items-center justify-between gap-3 text-sm"><span>{isJa ? "ガイド線を表示" : "Show guide lines"}</span><input type="checkbox" checked={showLines} onChange={(event) => setShowLines(event.target.checked)} className="h-5 w-5 accent-[#C9A66B]" /></label>
          <div className="flex flex-wrap gap-2" aria-label={isJa ? "ガイド線の向き" : "Guide orientation"}>
            <button type="button" onClick={() => setRotation((value) => (value + 90) % 360)} className="min-h-11 rounded-xl border border-white/20 px-4 text-sm">{isJa ? "右へ90°回転" : "Rotate right 90°"}</button>
            <button type="button" onClick={() => setFlipped((value) => !value)} aria-pressed={flipped} className="min-h-11 rounded-xl border border-white/20 px-4 text-sm">{isJa ? "左右反転" : "Flip horizontally"}</button>
            <button type="button" onClick={() => { setRotation(0); setFlipped(false); }} className="min-h-11 rounded-xl border border-white/20 px-4 text-sm">{isJa ? "向きをリセット" : "Reset orientation"}</button>
          </div>
          <label className="flex flex-col gap-2 text-sm">
            <span>{isJa ? "ガイド線の濃さ" : "Guide line opacity"} ({Math.round(lineOpacity * 100)}%)</span>
            <input type="range" min="0.15" max="0.7" step="0.05" value={lineOpacity} onChange={(event) => setLineOpacity(Number(event.target.value))} aria-label={isJa ? "ガイド線の濃さ" : "Guide line opacity"} className="w-full accent-[#C9A66B]" />
          </label>
          {photoUrl && <button type="button" onClick={() => setPhotoUrl(null)} className="min-h-11 rounded-xl border border-white/20 px-4 text-sm">{isJa ? "写真を取り除く" : "Remove photo"}</button>}
          <p data-testid="composition-tip" className="text-sm leading-relaxed text-white/75">{isJa ? guide.tipJa : guide.tipEn}</p>
        </section>
      </div>
    </main>
  );
}
