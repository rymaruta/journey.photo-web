// app/learn/_parts/Diagrams.tsx（サーバーコンポーネント）
//
// **教科書の図**（2026-11-04。2026-12-26 の板 Learn で、スマホは縦に積む形に組み直した）。
// 章のデータ（`Block.t === "diagram"`）が id で指す。
// 以前は幅 560 の1枚の SVG で、スマホでは右が切れて横に動かしていた。今は絵だけを小さい SVG にし、
// 並びと字は HTML で組む（同じ中身を、狭い画面では縦に、広い画面では横に並べる。中身を2つ持たない）。
// 数値はすべて**目安**（図の下の説明に「目安」と書く）。全体を `role="img"` と `aria-label` で読み上げる。

import React from "react";
import type { DiagramId } from "@/lib/data/learn/diagramIds";

const BRASS = "#C9A66B";
const WHITE = "#F0F0F0";
const DIM = "#9A9A9A";
const LINE = "rgba(255,255,255,0.14)";

const NOTE = "m-0 text-xs text-text-3";
const FRAME = "ring-1 ring-inset ring-line-strong rounded-lg";

function Fig({ label, className = "", children }: { label: string; className?: string; children: React.ReactNode }) {
    return <div role="img" aria-label={label} className={`text-white [word-break:auto-phrase] ${className}`}>{children}</div>;
}

const Pic = ({ box, children, className = "" }: { box: string; children: React.ReactNode; className?: string }) => (
    <svg viewBox={box} aria-hidden="true" className={`block w-full h-auto ${className}`}>{children}</svg>
);

/** 絵と字の組。スマホは絵の右に字、広い画面は絵の下に字 */
function Panel({ pic, title, sub, brass, picWidth = "7.5rem" }: { pic: React.ReactNode; title: string; sub?: string; brass?: string; picWidth?: string }) {
    return (
        <div className="grid grid-cols-[var(--pic)_minmax(0,1fr)] items-center gap-4 sm:block sm:text-center" style={{ "--pic": picWidth } as React.CSSProperties}>
            {pic}
            <div className="sm:mt-3">
                <p className="m-0 text-base font-semibold">{title}</p>
                {sub && <p className={`${NOTE} mt-0.5`}>{sub}</p>}
                {brass && <p className="m-0 mt-0.5 text-xs text-accent">{brass}</p>}
            </div>
        </div>
    );
}

/** F値ごとの絞りの穴。直径は F値に反比例（面積は F値の2乗に反比例＝1段ごとに半分） */
function ApertureSizes() {
    return (
        <Fig label="F値ごとの絞りの穴の大きさ。F値が小さいほど穴が大きく、1段ごとに光の量は半分になる" className="[--f1_4:72px] sm:[--f1_4:92px]">
            <div className="grid grid-cols-4 gap-x-1 gap-y-4 text-center sm:flex sm:justify-between sm:gap-0">
                {[1.4, 2, 2.8, 4, 5.6, 8, 11, 16].map((f) => (
                    <div key={f} data-f={f}>
                        <div className={`flex items-center justify-center ${f < 5 ? "h-[72px]" : "h-6"} sm:h-[92px]`}>
                            <span className={`block aspect-square rounded-full ring-[1.6px] ring-inset ring-accent ${f < 4 ? "bg-accent/18" : ""}`}
                                  style={{ width: `calc(var(--f1_4) * ${(1.4 / f).toFixed(3)})` }} />
                        </div>
                        <p className="m-0 mt-1 sm:mt-5 text-sm sm:text-base font-semibold tabular-nums">F{f}</p>
                    </div>
                ))}
            </div>
            <p className={`${NOTE} mt-4 sm:hidden`}>上の段ほど穴が大きく、光が多く、背景がぼける。下の段ほど光が少なく、くっきり。</p>
            <p className={`${NOTE} mt-3 hidden sm:flex justify-between`}><span>← 穴が大きい、光が多い、背景がぼける</span><span>穴が小さい、光が少ない、くっきり →</span></p>
        </Fig>
    );
}

/** ピントの合う奥行き（被写界深度）の浅い／深い。帯は左端と幅（%）で、被写体（50%）を必ず含む */
function DepthOfField() {
    const items = [
        { t: "浅い", s: "F値が小さい、近づく、望遠", left: 44, width: 12, c: "ここだけシャープ、前後はぼける" },
        { t: "深い", s: "F値が大きい、離れる、広角", left: 24, width: 64, c: "広い範囲がシャープ" },
    ];
    return (
        <Fig label="ピントが合って見える範囲（被写界深度）。左は浅く背景が大きくぼける。右は深く奥まで見える" className="grid gap-5 sm:grid-cols-2 sm:gap-10">
            {items.map((d) => (
                <div key={d.t} className="sm:text-center">
                    <p className="m-0 text-base font-semibold">{d.t}<span className="ml-3 text-xs font-normal text-text-3 sm:ml-0 sm:block">{d.s}</span></p>
                    <div className="relative mt-2 h-[72px] border-b border-line-strong sm:h-24">
                        <span className="absolute inset-y-0 border-x border-dashed border-accent bg-accent/18" style={{ left: `${d.left}%`, width: `${d.width}%` }} data-band={`${d.left},${d.width}`} />
                        <svg viewBox="0 0 40 34" aria-hidden="true" className="absolute left-0 top-1/2 h-[26px] w-[30px] -translate-y-1/2" fill="none" stroke={WHITE} strokeWidth="1.8">
                            <rect x="1" y="2" width="27" height="30" rx="4" /><circle cx="33" cy="17" r="6" />
                        </svg>
                        <span className="absolute left-1/2 top-1/2 h-5 w-5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-primary" />
                    </div>
                    <p className={`${NOTE} mt-2 text-center`}>ピントを合わせた所</p>
                    <p className="m-0 mt-0.5 text-center text-xs text-accent">{d.c}</p>
                </div>
            ))}
        </Fig>
    );
}

/** シャッタースピードと動きの写り方。右へ動くので、流れた跡は左に残る */
function ShutterMotion() {
    const items = [
        { t: "1/1000 秒", s: "止める", trail: 0 },
        { t: "1/60 秒", s: "少し流れる", trail: 34 },
        { t: "1/4 秒", s: "大きく流れる", trail: 110 },
    ];
    return (
        <Fig label="同じ速さで動く被写体のシャッタースピード別の写り方。速いと止まり、遅いと流れた線になる">
            <p className={`${NOTE} sm:text-center`}>右へ動く被写体（目安）</p>
            <div className="mt-2 grid gap-2 sm:grid-cols-3 sm:gap-3">
                {items.map((it) => (
                    <div key={it.t} className="grid grid-cols-[minmax(0,1fr)_96px] items-center gap-4 sm:block sm:text-center">
                        <div className={`relative h-14 overflow-hidden sm:h-24 ${FRAME}`}>
                            {it.trail > 0 && <span className="absolute right-10 top-1/2 h-[18px] -translate-y-1/2 bg-linear-to-l from-primary/85 to-primary/0" style={{ width: it.trail }} />}
                            <span className="absolute right-[30px] top-1/2 h-5 w-5 -translate-y-1/2 rounded-full bg-primary" />
                        </div>
                        <div className="sm:mt-3">
                            <p className="m-0 text-base font-semibold tabular-nums">{it.t}</p>
                            <p className="m-0 text-xs text-accent">{it.s}</p>
                        </div>
                    </div>
                ))}
            </div>
        </Fig>
    );
}

/** 露出の3要素と「段」の梯子。**どの行も左が暗く右が明るい**（右へ1つ動くと光の量が2倍。シャッターは遅いほど、ISO は大きいほど明るい） */
function ExposureLadder() {
    const rows: { name: string; vals: string[] }[] = [
        { name: "F値", vals: ["F8", "F5.6", "F4", "F2.8", "F2"] },
        { name: "シャッター", vals: ["1/2000", "1/1000", "1/500", "1/250", "1/125"] },
        { name: "ISO", vals: ["50", "100", "200", "400", "800"] },
    ];
    return (
        <Fig label="露出の梯子。F値、シャッター、ISO を1つ隣へ動かすと、光の量が2倍または半分になる（1段）">
            <p className={`${NOTE} flex flex-wrap justify-between sm:justify-center sm:gap-x-3`} data-ladder="guide">
                <span>左ほど暗い</span><span className="hidden sm:inline">→</span><span>右ほど明るく写る</span>
                <span className="w-full sm:w-auto">F値は小さいほど明るい</span>
            </p>
            {rows.map((r) => (
                <div key={r.name} className="mt-4 sm:grid sm:grid-cols-[88px_minmax(0,1fr)] sm:items-center" data-ladder={r.name}>
                    <p className="m-0 text-sm font-semibold text-accent sm:text-base">{r.name}</p>
                    <div className="mt-2 grid grid-cols-5 gap-1 tabular-nums sm:mt-0 sm:gap-2 sm:pb-5">
                        {r.vals.map((v, i) => (
                            <span key={v} className={`relative flex h-10 items-center justify-center text-sm sm:text-base ${FRAME}`}>
                                <span data-val>{v}</span>
                                {i > 0 && <span className="absolute left-[-4px] top-full mt-1 hidden -translate-x-1/2 text-xs text-text-3 sm:block">＋1段</span>}
                            </span>
                        ))}
                    </div>
                </div>
            ))}
            <p className={`${NOTE} mt-3 sm:hidden`}>となりへ1つ動かすと、1段（光の量が2倍か半分）</p>
        </Fig>
    );
}

/** ヒストグラムの形（暗い・標準・明るい・コントラストが高い） */
function HistogramShapes() {
    const shapes: { t: string; s: string; pts: string }[] = [
        { t: "暗い（アンダー）", s: "左に寄る", pts: "0,70 10,18 28,10 50,30 80,56 120,70" },
        { t: "標準", s: "山が中ほど", pts: "0,70 20,60 45,28 62,14 80,28 105,60 120,70" },
        { t: "明るい（オーバー）", s: "右に寄る", pts: "0,70 40,56 70,30 92,10 110,18 120,70" },
        { t: "コントラスト高", s: "両端に山", pts: "0,70 8,16 22,36 40,62 60,66 82,62 100,36 112,16 120,70" },
    ];
    return (
        <Fig label="ヒストグラムの4つの形。左が暗い部分、右が明るい部分。山が左に寄れば暗く、右に寄れば明るい">
            <div className="grid grid-cols-2 gap-x-3 gap-y-5 text-center sm:grid-cols-4 sm:gap-x-4">
                {shapes.map((sh) => (
                    <div key={sh.t}>
                        <div className={`px-2.5 pt-1.5 pb-2 ${FRAME}`}>
                            <Pic box="0 0 120 71"><polygon points={sh.pts} fill={BRASS} fillOpacity={0.28} stroke={BRASS} strokeWidth={1.5} /></Pic>
                        </div>
                        <p className="m-0 mt-2 text-sm font-semibold sm:whitespace-nowrap">{sh.t}</p>
                        <p className={NOTE}>{sh.s}</p>
                    </div>
                ))}
            </div>
            <p className={`${NOTE} mt-4 flex justify-between border-t border-line-strong pt-2`}><span>左端＝真っ黒</span><span>右端＝真っ白（白飛び）</span></p>
            <p className={`${NOTE} mt-1 text-center`}>横軸＝明るさ　縦軸＝その明るさの量</p>
        </Fig>
    );
}

/** 色温度の目盛り（目安）。スマホは上から下へ、広い画面は左から右へ、低い（オレンジ）→高い（青） */
function ColorTemperature() {
    const stops: { k: string; l: string }[] = [
        { k: "約2000K", l: "ろうそく" },
        { k: "約3000K", l: "電球" },
        { k: "約4000K", l: "朝夕の日の光" },
        { k: "約5500K", l: "昼の日なた" },
        { k: "約6500K", l: "くもり" },
        { k: "約8000K", l: "日陰" },
    ];
    return (
        <Fig label="光の色温度の目安。低いほどオレンジ、高いほど青っぽい">
            <p className={`${NOTE} flex justify-between`}><span>オレンジっぽい（低い）</span><span className="hidden sm:inline">青っぽい（高い）</span></p>
            <div className="mt-2 grid grid-cols-[28px_minmax(0,1fr)] gap-x-4 sm:block">
                <div className="rounded-full bg-[linear-gradient(to_bottom,var(--kelvin))] sm:h-7 sm:bg-[linear-gradient(to_right,var(--kelvin))]"
                     style={{ "--kelvin": "#FF8A2B, #FFC27A 30%, #FFF6EA 55%, #CFE0FF 80%, #8DB4FF" } as React.CSSProperties} />
                <div className="grid sm:grid-cols-6 sm:text-center">
                    {stops.map((s) => (
                        <p key={s.k} className="m-0 flex h-9 items-center gap-3 sm:block sm:h-auto sm:border-0 before:hidden sm:before:mx-auto sm:before:mb-1.5 sm:before:block sm:before:h-3.5 sm:before:w-px sm:before:bg-line-strong sm:before:content-['']">
                            <span className="w-[4.5rem] text-sm font-semibold tabular-nums sm:block sm:w-auto">{s.k}</span>
                            <span className="text-xs text-text-3 sm:block">{s.l}</span>
                        </p>
                    ))}
                </div>
            </div>
            <p className={`${NOTE} mt-2 sm:hidden`}>青っぽい（高い）</p>
            <p className="m-0 mt-3 text-xs text-accent sm:mt-5 sm:text-center">ホワイトバランスは、この色を「白」に見えるよう打ち消す設定</p>
        </Fig>
    );
}

/** 焦点距離と画角（フルサイズ換算の目安） */
function FocalAngles() {
    const lenses: { mm: number; deg: number; c: string }[] = [
        { mm: 24, deg: 84, c: "広い" },
        { mm: 50, deg: 47, c: "標準" },
        { mm: 85, deg: 29, c: "中望遠" },
        { mm: 200, deg: 12, c: "望遠" },
    ];
    const ox = 140, oy = 200, len = 190;
    return (
        <Fig label="焦点距離と画角（フルサイズ換算の目安）。24mmは約84度、50mmは約47度、85mmは約29度、200mmは約12度"
             className="grid gap-4 sm:grid-cols-[minmax(0,5fr)_minmax(0,4fr)] sm:items-center sm:gap-10">
            <div className="mx-auto w-full max-w-[17.5rem] sm:max-w-none">
                <Pic box="0 0 280 210">
                    {lenses.map((l, i) => {
                        const a = (l.deg / 2) * Math.PI / 180;
                        const dx = Math.sin(a) * len, y = (oy - Math.cos(a) * len).toFixed(1);
                        return <polygon key={l.mm} points={`${ox},${oy} ${(ox - dx).toFixed(1)},${y} ${(ox + dx).toFixed(1)},${y}`} fill={BRASS} fillOpacity={0.07 + i * 0.02} stroke={BRASS} strokeOpacity={0.5 + i * 0.15} />;
                    })}
                    <circle cx={ox} cy={oy} r={7} fill={WHITE} />
                </Pic>
                <p className={`${NOTE} mt-1 text-center`}>カメラ</p>
            </div>
            <div className="grid grid-cols-2 gap-x-3 gap-y-2 sm:grid-cols-1 sm:gap-y-3">
                {lenses.map((l, i) => (
                    <p key={l.mm} className="m-0 flex items-center gap-2 text-sm font-semibold tabular-nums sm:gap-3 sm:text-base">
                        <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-accent" style={{ opacity: 0.4 + i * 0.2 }} />
                        <span>{l.mm}mm　約{l.deg}°<span className="ml-2 font-normal text-text-2">{l.c}</span></span>
                    </p>
                ))}
            </div>
        </Fig>
    );
}

/** 光の向き（順光・サイド光・逆光）を上から見た図。カメラは下、被写体は中ほど */
function LightDirection() {
    const items = [
        { t: "順光", s: "後ろから当たる", sun: [170, 150] as const },
        { t: "サイド光", s: "横から当たる", sun: [30, 72] as const },
        { t: "逆光", s: "向こうから当たる", sun: [150, 14] as const },
    ];
    return (
        <Fig label="光の向き。順光は被写体の正面、サイド光は横、逆光は後ろから光が当たる" className="grid gap-3 sm:grid-cols-3">
            {items.map(({ t, s, sun: [x, y] }) => (
                <Panel key={t} title={t} sub={s} pic={
                    <div className={FRAME}><Pic box="0 0 196 164">
                        <line x1={x} y1={y} x2={98} y2={72} stroke={BRASS} strokeWidth={1.5} strokeDasharray="3 4" />
                        <circle cx={98} cy={72} r={16} fill={WHITE} />
                        <circle cx={x} cy={y} r={10} fill={BRASS} data-sun={t} />
                        <rect x={84} y={128} width={28} height={22} rx={4} fill="none" stroke={WHITE} strokeWidth={1.6} />
                        <rect x={92} y={122} width={12} height={6} fill="none" stroke={WHITE} strokeWidth={1.6} />
                    </Pic></div>
                } />
            ))}
        </Fig>
    );
}

/** 時間帯と光の色・影（目安） */
function TimeOfDay() {
    const slots = [
        { t: "朝", c: "#9DB7E8", s: "青っぽい→金色", sh: "影は長い" },
        { t: "午前", c: "#F6EBD5", s: "白っぽく明るい", sh: "影は短め" },
        { t: "昼", c: "#FFFFFF", s: "強く硬い光", sh: "影は真下、濃い" },
        { t: "夕方", c: "#F2B66B", s: "金色〜オレンジ", sh: "影は長い" },
        { t: "夜", c: "#3E5A99", s: "人工光と青い空", sh: "" },
    ];
    return (
        <Fig label="時間帯ごとの光の目安。朝夕は金色で影が長く、昼は強く硬い光で影が短い">
            <div className="grid gap-2 sm:grid-cols-5 sm:gap-3">
                {slots.map((s) => (
                    <div key={s.t} className="grid grid-cols-[72px_minmax(0,1fr)] items-center gap-4 sm:block sm:text-center">
                        <p className={`m-0 flex h-12 items-center justify-center rounded-lg text-base font-semibold sm:h-[72px] sm:text-xl ${s.t === "夜" ? "text-white" : "text-ink"}`} style={{ background: s.c }}>{s.t}</p>
                        <p className="m-0 text-sm font-semibold sm:mt-3">{s.s}<span className="ml-3 text-xs font-normal text-text-3 sm:ml-0 sm:mt-1 sm:block">{s.sh}</span></p>
                    </div>
                ))}
            </div>
            <p className="m-0 mt-4 text-xs text-accent sm:text-center">日の出、日の入りの前後 約1時間が「ゴールデンアワー」（季節、緯度で変わる）</p>
        </Fig>
    );
}

/** 横の棒の並び（長さは値に比例）。`unit` は値1あたりの幅で、スマホと広い画面で変える */
function Bars({ rows, unit }: { rows: { name: string; value: number; text: string }[]; unit: string }) {
    return (
        <div className={`mt-3 grid gap-3 tabular-nums sm:gap-5 ${unit}`}>
            {rows.map((r) => (
                <p key={r.name} className="m-0 flex items-center gap-2 text-sm sm:text-base">
                    <span className="w-[52px] shrink-0 font-semibold sm:w-20">{r.name}</span>
                    <span className="h-5 shrink-0 rounded-md bg-accent-deep sm:h-[22px]" style={{ width: `calc(var(--u) * ${r.value})` }} data-bar={r.value} />
                    <span>{r.text}</span>
                </p>
            ))}
        </div>
    );
}

/** 手ぶれしにくい目安（焦点距離とシャッタースピード）。棒の長さは速さ（1/秒数）に比例 */
function HandheldRule() {
    const rows = [["24mm", 1, "1/30 秒"], ["50mm", 2, "1/60 秒"], ["100mm", 4, "1/125 秒"], ["200mm", 8, "1/250 秒"]] as const;
    return (
        <Fig label="手持ちで手ぶれしにくいシャッタースピードの目安。焦点距離の分の1秒より速く（フルサイズ換算）">
            <p className={NOTE}>焦点距離（フルサイズ換算）と、手持ちの目安シャッター（これより速く）</p>
            <Bars unit="[--u:20px] sm:[--u:40px]" rows={rows.map(([name, value, text]) => ({ name, value, text }))} />
            <p className={`${NOTE} mt-3 sm:mt-5`}>手ぶれ補正があれば数段ぶん余裕がある（効き方は機種で違う）</p>
        </Fig>
    );
}

/** 同じ大きさの人物を、広角で近づく／望遠で離れて撮ったときの背景の違い */
function PerspectiveCompression() {
    const items = [
        { t: "広角（24mm）で近づく", s: "背景が小さく、遠くに見える", mount: 34, d: "人物との距離 近い" },
        { t: "望遠（135mm）で離れる", s: "背景が大きく、迫って見える", mount: 98, d: "人物との距離 遠い" },
    ];
    return (
        <Fig label="同じ大きさの人物を撮るとき、広角で近づくと背景は小さく遠く、望遠で離れると背景は大きく迫って見える" className="grid gap-5 text-center sm:grid-cols-2">
            {items.map((p) => (
                <div key={p.t}>
                    <div className={`overflow-hidden ${FRAME}`}><Pic box="0 24 290 150">
                        <polygon points={`0,174 60,${174 - p.mount} 120,174`} fill={DIM} fillOpacity={0.35} />
                        <polygon points={`80,174 170,${(174 - p.mount * 1.15).toFixed(1)} 260,174`} fill={DIM} fillOpacity={0.45} />
                        <circle cx={145} cy={96} r={12} fill={WHITE} />
                        <rect x={135} y={108} width={20} height={66} rx={4} fill={WHITE} />
                    </Pic></div>
                    <p className="m-0 mt-3 text-base font-semibold">{p.t}</p>
                    <p className={`${NOTE} mt-0.5`}>{p.s}</p>
                    <p className="m-0 mt-0.5 text-xs text-accent">{p.d}</p>
                </div>
            ))}
        </Fig>
    );
}

/** センサーの大きさ（同じ像の中心に重ねた実寸比。1mm = 12） */
function CropFactor() {
    const boxes = [
        { w: 36, h: 24, t: "フルサイズ", mm: "36×24mm", s: "換算 1倍", c: WHITE },
        { w: 23.6, h: 15.7, t: "APS-C", mm: "23.6×15.7mm", s: "換算 約1.5倍", c: BRASS },
        { w: 17.3, h: 13, t: "マイクロフォーサーズ", mm: "17.3×13mm", s: "換算 約2倍", c: "#9DB7E8" },
    ];
    return (
        <Fig label="センサーの大きさの比較。フルサイズが最も大きく、APS-Cは約1.5倍、マイクロフォーサーズは約2倍の換算になる"
             className="grid gap-4 sm:grid-cols-[minmax(0,5fr)_minmax(0,4fr)] sm:items-center sm:gap-8">
            <Pic box="-218 -146 436 292">
                {boxes.map((b) => <rect key={b.t} x={-b.w * 6} y={-b.h * 6} width={b.w * 12} height={b.h * 12} fill="none" stroke={b.c} strokeWidth={2.4} />)}
            </Pic>
            <div className="grid gap-3">
                {boxes.map((b) => (
                    <p key={b.t} className="m-0 flex gap-3 text-sm font-semibold tabular-nums">
                        <span className="mt-0.5 h-3.5 w-3.5 shrink-0 border-2" style={{ borderColor: b.c }} />
                        <span><span className="inline-block">{b.t}</span> <span className="inline-block">{b.mm}</span><span className="block text-xs font-normal text-text-3">{b.s}</span></span>
                    </p>
                ))}
            </div>
        </Fig>
    );
}

/** トーンカーブの4つの形 */
function ToneCurve() {
    const panels: { t: string; s: string; d: string }[] = [
        { t: "直線", s: "変化なし", d: "M0,100 L100,0" },
        { t: "S字", s: "メリハリが出る", d: "M0,100 C30,100 30,70 50,50 C70,30 70,0 100,0" },
        { t: "逆S字", s: "やわらかくなる", d: "M0,100 C0,70 30,65 50,50 C70,35 100,30 100,0" },
        { t: "黒を持ち上げ", s: "しっとり、淡い", d: "M0,78 L100,0" },
    ];
    return (
        <Fig label="トーンカーブの形。S字はメリハリが出て、逆S字はやわらかく、黒を持ち上げるとしっとり淡くなる">
            <div className="grid grid-cols-2 gap-x-6 gap-y-5 text-center sm:grid-cols-4">
                {panels.map((p) => (
                    <div key={p.t}>
                        <Pic box="-2 -2 104 104" className="mx-auto max-w-[8rem]">
                            <rect width={100} height={100} fill="none" stroke={LINE} />
                            <line x1={0} y1={100} x2={100} y2={0} stroke={LINE} strokeDasharray="3 4" />
                            <path d={p.d} fill="none" stroke={BRASS} strokeWidth={2.2} />
                        </Pic>
                        <p className="m-0 mt-2 text-sm font-semibold">{p.t}</p>
                        <p className={NOTE}>{p.s}</p>
                    </div>
                ))}
            </div>
            <p className={`${NOTE} mt-4 sm:text-center`}><span className="inline-block">横＝もとの明るさ（左が暗い、右が明るい）</span>　<span className="inline-block">縦＝仕上がりの明るさ</span></p>
        </Fig>
    );
}

/** 現像の順番 */
function DevelopOrder() {
    const steps = ["選ぶ", "切り抜き、傾き", "色（WB）", "明るさ、コントラスト", "部分補正", "細部（シャープ、ノイズ）", "書き出し"];
    return (
        <Fig label="現像の順番。選ぶ、切り抜きと傾き、色、明るさとコントラスト、部分補正、細部、書き出し">
            <div className="grid gap-1.5 sm:grid-cols-4 sm:gap-3">
                {steps.map((s, i) => (
                    <p key={s} className={`m-0 flex min-h-10 items-center gap-3 rounded-lg px-3.5 text-sm font-semibold ring-1 ring-inset sm:min-h-16 sm:items-start sm:gap-2 sm:py-2.5 ${i === steps.length - 1 ? "ring-accent" : "ring-line-strong"}`}>
                        <span className="text-xs leading-[18px] tabular-nums text-accent">{i + 1}</span>{s}
                    </p>
                ))}
            </div>
            <p className={`${NOTE} mt-3 sm:text-center`}>大きな直しから、細かい直しへ（目安）</p>
        </Fig>
    );
}

/** フラッシュの直当てとバウンス */
function FlashBounce() {
    const flash = <rect x={10} y={76} width={22} height={28} rx={4} fill="none" stroke={WHITE} strokeWidth={1.6} />;
    const floor = <line x1={0} y1={126} x2={270} y2={126} stroke={LINE} strokeWidth={1.4} />;
    return (
        <Fig label="フラッシュの直当てとバウンス。直当ては硬い影、天井や壁に当てるバウンスは光が広がってやわらかい" className="grid gap-6 text-center sm:grid-cols-2 sm:gap-10">
            <div>
                <p className="m-0 mb-2 text-base font-semibold">直当て</p>
                <Pic box="0 0 270 130">
                    {floor}{flash}
                    <ellipse cx={166} cy={121} rx={26} ry={5} fill={WHITE} fillOpacity={0.35} />
                    <circle cx={130} cy={96} r={14} fill={WHITE} />
                    <line x1={32} y1={88} x2={114} y2={94} stroke={BRASS} strokeWidth={2} />
                </Pic>
                <p className={`${NOTE} mt-2`}>光が正面から一方向</p>
                <p className="m-0 mt-0.5 text-xs text-accent">影が硬く、背後にくっきり出る</p>
            </div>
            <div>
                <p className="m-0 mb-2 text-base font-semibold">バウンス（天井、壁に当てる）</p>
                <Pic box="0 0 270 130">
                    <line x1={0} y1={6} x2={270} y2={6} stroke={WHITE} strokeWidth={2} />
                    {floor}{flash}
                    <circle cx={130} cy={96} r={14} fill={WHITE} />
                    <line x1={32} y1={76} x2={90} y2={8} stroke={BRASS} strokeWidth={2} />
                    <path d="M90,8 L120,82 M90,8 L150,80" stroke={BRASS} strokeWidth={2} strokeDasharray="4 3" />
                </Pic>
                <p className={`${NOTE} mt-2`}>光が広い面で反射してから当たる</p>
                <p className="m-0 mt-0.5 text-xs text-accent">影がやわらかい（天井が白いとき）</p>
            </div>
        </Fig>
    );
}

/** 青空を絞って撮ると、センサーのゴミが点で写る */
function SensorDustTest() {
    const dots = [[96, 58], [186, 90], [306, 48], [396, 108], [350, 136]];
    return (
        <Fig label="センサーのゴミの見つけ方。F11以上に絞って青空や白い壁を撮ると、ゴミが暗い点として写る" className="grid gap-4 sm:grid-cols-[minmax(0,3fr)_minmax(0,1fr)] sm:items-start sm:gap-6">
            <div>
                <Pic box="0 0 440 170">
                    <rect width={440} height={170} rx={12} fill="#8DB4FF" fillOpacity={0.5} />
                    {dots.map(([x, y]) => <circle key={x} cx={x} cy={y} r={4.5} fill="#0E0E0F" fillOpacity={0.75} />)}
                </Pic>
                <p className={`${NOTE} mt-2 sm:text-center`}>絞り F11〜F16、ピントはぼかす、無地の明るい面で撮る</p>
            </div>
            <div className="sm:pt-6">
                <p className="m-0 text-sm font-semibold">写真の中の暗い点<span className="text-xs font-normal text-text-3 sm:block">＝ゴミが写った所</span></p>
                <p className="m-0 mt-1 text-xs text-accent sm:mt-3">同じ位置に出るならセンサー側のゴミ</p>
            </div>
        </Fig>
    );
}

/** バックアップの 3-2-1 */
function Backup321() {
    const boxes = [
        { t: "元のデータ", s: "カメラ、パソコン", n: "1つ目" },
        { t: "もう1つのコピー", s: "外付けディスクなど（別の種類）", n: "2つ目" },
        { t: "別の場所のコピー", s: "クラウドや、別の家に置く", n: "3つ目" },
    ];
    return (
        <Fig label="バックアップの3-2-1。コピーを3つ、2種類の媒体に、1つは別の場所に置く">
            <div className="grid gap-2 sm:grid-cols-3 sm:gap-4">
                {boxes.map((b, i) => (
                    <div key={b.t} className={`grid grid-cols-[48px_minmax(0,1fr)] items-center gap-x-3 rounded-lg px-4 py-3 ring-1 ring-inset sm:block sm:text-center sm:px-3 sm:py-4 ${i === 2 ? "ring-accent" : "ring-line-strong"}`}>
                        <p className="m-0 text-xs text-accent">{b.n}</p>
                        <div>
                            <p className="m-0 text-base font-semibold sm:mt-2">{b.t}</p>
                            <p className={`${NOTE} mt-0.5`}>{b.s}</p>
                        </div>
                    </div>
                ))}
            </div>
            <p className="m-0 mt-4 text-sm font-semibold sm:text-center">3つのコピー、2種類の媒体、1つは別の場所</p>
            <p className={`${NOTE} mt-1 sm:text-center`}>火事、盗難、故障が、1か所で全部のコピーを失わせないための考え方</p>
        </Fig>
    );
}

/** 星が点で写るシャッター秒数の目安（500 ÷ 焦点距離）。棒の長さは秒数に比例 */
function StarTrailRule() {
    return (
        <Fig label="星を点で写すシャッター秒数の目安（500ルール）。焦点距離が長いほど短くする">
            <p className={NOTE}>フルサイズ換算の焦点距離と、星が点で写りやすい秒数の目安（500 ÷ 焦点距離）</p>
            <Bars unit="[--u:5px] sm:[--u:12px]" rows={([[14, 35], [24, 20], [35, 14], [50, 10]] as const).map(([mm, s]) => ({ name: `${mm}mm`, value: s, text: `約${s}秒` }))} />
            <p className={`${NOTE} mt-3 sm:mt-5`}>高画素のカメラでは、これより短めにすると星が点になりやすい（機種で違う）</p>
        </Fig>
    );
}

/** 料理を撮る角度。皿は真上から見ると丸く、角度が付くほどつぶれ、真横では線になる */
function ShootingAngle() {
    const items = [
        { t: "真上", s: "皿の模様、盛りつけの全体", ex: "ピザ、弁当、テーブル全体", k: 0 },
        { t: "斜め45度", s: "立体感と全体が両立する定番", ex: "パスタ、丼、デザート", k: 45 },
        { t: "真横", s: "高さ、層を見せる", ex: "ハンバーガー、パフェ、ケーキ", k: 90 },
    ];
    return (
        <Fig label="料理を撮る角度。真上は皿全体、斜め45度は立体感、真横は高さや層を見せる" className="grid gap-3 sm:grid-cols-3">
            {items.map((it) => {
                const a = (it.k * Math.PI) / 180;
                return (
                    <Panel key={it.t} title={it.t} sub={it.s} brass={it.ex} pic={
                        <div className={FRAME}><Pic box="0 0 196 110">
                            <ellipse cx={98} cy={55 + 15 * Math.sin(a)} rx={42} ry={Math.max(3, 42 * Math.cos(a)).toFixed(1)} fill={WHITE} fillOpacity={0.12} stroke={WHITE} strokeWidth={1.4} data-plate={it.k} />
                            <ellipse cx={98} cy={(55 - 3 * Math.sin(a)).toFixed(1)} rx={20} ry={(20 - 5 * Math.sin(a)).toFixed(1)} fill={BRASS} fillOpacity={0.55} />
                        </Pic></div>
                    } />
                );
            })}
        </Fig>
    );
}

/** 雪・白い壁は露出補正を＋にする */
function ExposureCompensationSnow() {
    const items = [
        { t: "補正 0", s: "雪がグレーに写る", c: "#9A9A9A" },
        { t: "＋0.7", s: "少し明るい", c: "#CFCFCF" },
        { t: "＋1.3", s: "白に近い（目安）", c: "#F3F3F3" },
    ];
    return (
        <Fig label="雪や白い壁は、露出補正が0だとグレーに写りやすい。プラスにすると白に近づく">
            <div className="grid grid-cols-3 gap-2 text-center sm:gap-4">
                {items.map((it) => (
                    <div key={it.t}>
                        <div className="h-[72px] rounded-lg sm:h-[104px]" style={{ background: it.c }} data-gray={it.c} />
                        <p className="m-0 mt-2 text-base font-semibold">{it.t}</p>
                        <p className={NOTE}>{it.s}</p>
                    </div>
                ))}
            </div>
            <p className="m-0 mt-4 text-xs text-accent sm:text-center">カメラは「画面全体が平均的な明るさ」になるよう決めるので、白一色を暗く写しがち</p>
        </Fig>
    );
}

const DIAGRAMS: Record<DiagramId, () => React.ReactElement> = {
    "aperture-sizes": ApertureSizes,
    "depth-of-field": DepthOfField,
    "shutter-motion": ShutterMotion,
    "exposure-ladder": ExposureLadder,
    "histogram-shapes": HistogramShapes,
    "color-temperature": ColorTemperature,
    "focal-angles": FocalAngles,
    "light-direction": LightDirection,
    "time-of-day": TimeOfDay,
    "handheld-rule": HandheldRule,
    "perspective-compression": PerspectiveCompression,
    "crop-factor": CropFactor,
    "tone-curve": ToneCurve,
    "develop-order": DevelopOrder,
    "flash-bounce": FlashBounce,
    "sensor-dust-test": SensorDustTest,
    "backup-3-2-1": Backup321,
    "star-trail-rule": StarTrailRule,
    "shooting-angle": ShootingAngle,
    "exposure-compensation-snow": ExposureCompensationSnow,
};

export function Diagram({ id, caption }: { id: DiagramId; caption: string }) {
    const Body = DIAGRAMS[id];
    return (
        <figure className="m-0 mt-6 rounded-2xl bg-surface p-4 ring-1 ring-inset ring-line lg:px-6 lg:py-5" data-testid="learn-diagram">
            <Body />
            <figcaption className="mt-4 border-t border-line pt-3 text-[13px] leading-5 text-text-2">{caption}</figcaption>
        </figure>
    );
}
