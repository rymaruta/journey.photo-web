"use client";

// app/learn/camera-basics/ExposureLab.tsx
//
// **露出のシミュレーター**（2026-11-04 に作り直し）。計算は `lib/learn/exposure.ts`（純関数・単体テストあり）。
//
// 見せること:
// - F値 → 背景のぼけ、シャッター → 動く鳥のぶれ（と手持ちのぶれ）、ISO → ざらつき、3つの合計 → 明るさ
// - A（絞り優先）モードではカメラがシャッターを選び、F値を変えても明るさが保たれる（露出計の針が真ん中）
// - M（マニュアル）では自分で3つを決め、外れると露出計の針が振れる
//
// 絵は SVG（フィルタでぼかす・ざらつきを重ねる）。**実写の再現ではない**ことを画面に書く。
// 動く前（書き出しの HTML・JavaScript なし）は、絵と「いまの設定」と読み取りの文だけを出し、動かないつまみは見せない。
// つまみの場所は同じ高さで空けておく（動き始めても下の本文が動かない）。
// 値が変わったら `aria-live` の要約で読み上げる。`prefers-reduced-motion` では動きの遷移を切る。

import React, { useId, useMemo, useState } from "react";
import { ArrowPathIcon } from "@heroicons/react/24/outline";
import {
    APERTURES, SHUTTERS, ISOS, SCENES, METER_LIMIT,
    autoShutterIndex, exposureOffset, meterPosition, offsetText, sceneEffects, type SceneId,
} from "@/lib/learn/exposure";
import { BTN_LINE } from "@/app/components/buttonStyles";
import { CHIP_HIT, CHIP_OFF, CHIP_ON, CHIP_SIZE } from "@/app/components/chipStyles";
import { useHydrated } from "@/lib/hooks/useHydrated";
import { ROUTES } from "@/lib/routes";

type Mode = "A" | "M";

const SKY: Record<SceneId, [string, string]> = {
    sunny: ["#5d8fc4", "#b9d3e6"],
    cloudy: ["#7d8691", "#b7bcc1"],
    night: ["#0b1020", "#26314a"],
};

function describe(fx: ReturnType<typeof sceneEffects>): string {
    const parts: string[] = [];
    parts.push(fx.backgroundBlur > 6 ? "背景は大きくぼける" : fx.backgroundBlur > 2 ? "背景は少しぼける" : "背景までくっきり");
    parts.push(fx.motionBlur < 2 ? "飛ぶ鳥は止まって写る" : fx.motionBlur < 24 ? "飛ぶ鳥は少し流れる" : "飛ぶ鳥は大きく流れる");
    if (fx.shake > 0) parts.push("手持ちなので全体がぶれる");
    if (fx.grain > 0.2) parts.push("ざらつきが目立つ");
    else if (fx.grain > 0.06) parts.push("少しざらつく");
    return parts.join("、");
}

/** 1つだけ選ぶチップの並び（撮影モード・場面） */
function Choices<V extends string>({ label, items, value, onPick, className }: {
    label: string; items: readonly (readonly [V, string])[]; value: V; onPick: (v: V) => void; className: string;
}) {
    return (
        <div role="radiogroup" aria-label={label} className={className}>
            <p aria-hidden="true" className="m-0 mb-2 text-xs text-text-3">{label}</p>
            <div className="flex flex-wrap gap-x-2 gap-y-2.5">
                {items.map(([v, text]) => (
                    <button key={v} type="button" role="radio" aria-checked={value === v} onClick={() => onPick(v)}
                            className={`${CHIP_HIT} rounded-full ${value === v ? CHIP_ON : CHIP_OFF}`} style={{ ...CHIP_SIZE, touchAction: "manipulation" }}>
                        {text}
                    </button>
                ))}
            </div>
        </div>
    );
}

/** つまみ1本（名前・いまの値・線） */
function Dial({ id, label, value, max, index, disabled = false, note, onChange }: {
    id: string; label: string; value: string; max: number; index: number; disabled?: boolean; note?: string; onChange: (i: number) => void;
}) {
    return (
        <div>
            <label htmlFor={id} className="flex items-baseline justify-between text-sm text-text-2">
                {label} <strong className="text-lg font-semibold tabular-nums text-white">{value}</strong>
            </label>
            <input
                id={id} type="range" min={0} max={max} step={1} value={index} disabled={disabled}
                aria-valuetext={note ? `${value}（カメラが選ぶ）` : value}
                aria-describedby={note ? `${id}-note` : undefined}
                onChange={(e) => onChange(Number(e.target.value))}
                className="range-dial disabled:opacity-50"
                style={{ "--at": index / max } as React.CSSProperties}
            />
            {note && <p id={`${id}-note`} className="m-0 text-xs text-text-3">{note}</p>}
        </div>
    );
}

export default function ExposureLab() {
    const ready = useHydrated();
    const uid = useId();
    const [mode, setMode] = useState<Mode>("A");
    const [scene, setScene] = useState<SceneId>("cloudy");
    const [apIdx, setApIdx] = useState(4); // F5.6
    const [manualShIdx, setManualShIdx] = useState(5); // 1/125
    const [isoIdx, setIsoIdx] = useState(0); // ISO 100
    const [handheld, setHandheld] = useState(true);

    const sceneEv = SCENES.find((s) => s.id === scene)!.ev;
    const aperture = APERTURES[apIdx];
    const iso = ISOS[isoIdx];
    const shIdx = mode === "A" ? autoShutterIndex(sceneEv, aperture.exact, iso.exact) : manualShIdx;
    const shutter = SHUTTERS[shIdx];
    const offset = exposureOffset(sceneEv, aperture.exact, shutter.exact, iso.exact);
    const fx = useMemo(
        () => sceneEffects({ offset, aperture: aperture.exact, shutterSeconds: shutter.exact, isoIndex: isoIdx, handheld }),
        [offset, aperture.exact, shutter.exact, isoIdx, handheld],
    );
    const sceneLabel = SCENES.find((s) => s.id === scene)!.label;
    const reading = offsetText(offset);
    const pegged = Math.abs(offset) > METER_LIMIT + 1 / 6;
    const summary = `${aperture.label}、${shutter.label}、${iso.label}（${sceneLabel}）：${reading}${pegged ? "（露出計が振り切れている）" : ""}。${describe(fx)}。`;

    const switchMode = (next: Mode) => {
        // A → M に切り替えたときは、カメラが選んでいたシャッターから始める（いきなり明るさが飛ばない）
        if (next === "M" && mode === "A") setManualShIdx(shIdx);
        setMode(next);
    };

    const ids = {
        bg: `${uid}-bg`, motion: `${uid}-motion`, shake: `${uid}-shake`, grain: `${uid}-grain`, sky: `${uid}-sky`,
        heading: `${uid}-heading`, ap: `${uid}-ap`, sh: `${uid}-sh`, iso: `${uid}-iso`, hand: `${uid}-hand`,
    };
    const night = scene === "night";

    return (
        <section aria-labelledby={ids.heading} data-testid="exposure-lab"
                 className="relative z-10 mt-10 lg:mt-16 lg:grid lg:w-[calc(100%+400px)] lg:grid-cols-[minmax(0,1fr)_minmax(0,376px)] lg:items-start lg:gap-x-10 lg:rounded-2xl lg:bg-surface lg:p-8 lg:ring-1 lg:ring-inset lg:ring-line">
            <div>
                <p aria-hidden="true" className="m-0 eyebrow eyebrow-line text-accent">試してみる</p>
                <h2 id={ids.heading} className="m-0 mt-2 font-serif text-2xl font-bold text-white [word-break:auto-phrase]">数字を動かして、写真の変わり方を見る</h2>
                <p className="m-0 mt-2 text-xs text-text-3">
                    絵で表した概念図です。実際の写真の明るさ、ぼけ、ぶれを正確に再現するものではありません。場面の明るさは一般的な目安です。
                </p>
                {/* 絵（明るさは CSS の filter、ぼけ・ぶれ・ざらつきは SVG のフィルタ） */}
                <div className="mt-4 overflow-hidden rounded-xl bg-black lg:mt-5">
                <svg
                    viewBox="0 0 640 400"
                    role="img"
                    aria-label={`概念図：${summary}`}
                    className="block w-full h-auto motion-safe:transition-[filter] motion-safe:duration-150"
                    style={{ filter: `brightness(${fx.brightness.toFixed(3)})` }}
                    data-testid="exposure-scene"
                >
                    <defs>
                        <linearGradient id={ids.sky} x1="0" y1="0" x2="0" y2="1">
                            <stop offset="0" stopColor={SKY[scene][0]} />
                            <stop offset="1" stopColor={SKY[scene][1]} />
                        </linearGradient>
                        <filter id={ids.bg} x="-10%" y="-10%" width="120%" height="120%">
                            <feGaussianBlur stdDeviation={fx.backgroundBlur.toFixed(2)} />
                        </filter>
                        <filter id={ids.motion} x="-60%" y="-20%" width="220%" height="140%">
                            <feGaussianBlur stdDeviation={`${(fx.motionBlur / 2).toFixed(2)} 0`} />
                        </filter>
                        <filter id={ids.shake} x="-5%" y="-5%" width="110%" height="110%">
                            <feGaussianBlur stdDeviation={`${fx.shake.toFixed(2)} ${(fx.shake * 0.6).toFixed(2)}`} />
                        </filter>
                        <filter id={ids.grain}>
                            <feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="2" seed="7" />
                            <feColorMatrix type="saturate" values="0" />
                        </filter>
                    </defs>

                    <g filter={fx.shake > 0 ? `url(#${ids.shake})` : undefined}>
                        <rect width="640" height="400" fill={`url(#${ids.sky})`} />

                        {/* 背景（F値でぼける） */}
                        <g filter={`url(#${ids.bg})`} data-testid="exposure-background">
                            {night && [70, 160, 300, 470, 560].map((x, i) => (
                                <circle key={x} cx={x} cy={50 + (i % 2) * 30} r="1.6" fill="#ffffff" opacity="0.8" />
                            ))}
                            <path d="M0 250 L90 170 L170 230 L260 150 L360 225 L450 165 L540 220 L640 180 L640 400 L0 400 Z" fill={night ? "#1a2233" : "#5f7d73"} />
                            <path d="M0 280 L120 230 L230 270 L340 220 L470 268 L640 236 L640 400 L0 400 Z" fill={night ? "#141a26" : "#4b685c"} />
                            {[40, 110, 180, 470, 540, 600].map((x, i) => (
                                <g key={x}>
                                    <rect x={x - 3} y={258 - (i % 3) * 8} width="6" height="40" fill={night ? "#0c1018" : "#3a2f24"} />
                                    <circle cx={x} cy={248 - (i % 3) * 8} r={20 + (i % 2) * 6} fill={night ? "#101722" : "#2f5a43"} />
                                </g>
                            ))}
                            {night && [150, 200, 430, 500].map((x) => (
                                <g key={x}>
                                    <rect x={x} y="250" width="34" height="60" fill="#1d2433" />
                                    <rect x={x + 6} y="260" width="8" height="10" fill="#f5c46a" />
                                    <rect x={x + 20} y="276" width="8" height="10" fill="#f5c46a" />
                                </g>
                            ))}
                        </g>

                        {/* 地面 */}
                        <rect y="320" width="640" height="80" fill={night ? "#0b0e15" : "#384d40"} />

                        {/* 被写体（ピントが合っている・ぼけない） */}
                        <g data-testid="exposure-subject">
                            <ellipse cx="320" cy="388" rx="58" ry="8" fill="#000" opacity="0.35" />
                            <rect x="294" y="262" width="52" height="126" rx="22" fill={night ? "#8a6a52" : "#a5765a"} />
                            <circle cx="320" cy="238" r="26" fill={night ? "#c6a189" : "#e2b99c"} />
                            <path d="M294 236 Q320 196 346 236 Q332 222 320 222 Q308 222 294 236 Z" fill="#3a2a22" />
                        </g>

                        {/* 飛ぶ鳥（シャッターで流れる） */}
                        <g filter={`url(#${ids.motion})`} data-testid="exposure-bird">
                            <path d="M470 110 q14 -16 28 0 q14 -16 28 0 q-14 -6 -28 6 q-14 -12 -28 -6 Z" fill={night ? "#d9dbe2" : "#1e1e1e"} />
                        </g>
                    </g>

                    {/* ざらつき（ISO） */}
                    {fx.grain > 0 && (
                        <rect width="640" height="400" filter={`url(#${ids.grain})`} opacity={fx.grain.toFixed(3)} style={{ mixBlendMode: "overlay" }} data-testid="exposure-grain" />
                    )}
                </svg>
                </div>
                <p className="m-0 mt-3 text-base text-white lg:mt-4 lg:leading-6" aria-live="polite" data-testid="exposure-summary">{summary}</p>
            </div>

            <div className="relative">
                {!ready && (
                    <div className="absolute inset-x-0 top-0" data-testid="exposure-waiting">
                        <dl aria-label="いまの設定" className="m-0 mt-4 grid grid-cols-3 gap-2 border-y border-line py-4 tabular-nums lg:mt-0">
                            {[["F値", aperture.label], ["シャッター", shutter.label], ["ISO 感度", iso.label]].map(([k, v]) => (
                                <div key={k}><dt className="text-xs text-text-3">{k}</dt><dd className="m-0 text-lg font-semibold text-white">{v}</dd></div>
                            ))}
                        </dl>
                        {/* 5秒たっても動かないときだけ出す（JavaScript が無くても出るように CSS で待つ） */}
                        <div className="lab-late">
                            <p className="m-0 mt-4 text-sm leading-5 text-text-2">数字を動かす道具を読み込めませんでした。本文と表は、このまま読めます。</p>
                            <a href={`${ROUTES.LEARN_CAMERA_BASICS}/`} className={`${BTN_LINE} mt-3 inline-flex items-center gap-2 hover:bg-white/5 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent`}>
                                <ArrowPathIcon aria-hidden="true" className="h-5 w-5" />もう一度読み込む
                            </a>
                        </div>
                    </div>
                )}

                {/* 順は PC の並び。スマホは動かした結果がすぐ見えるよう、露出計とつまみを先に見せる（order は見た目だけ） */}
                <div className={`mt-4 flex flex-col gap-5 lg:mt-0 ${ready ? "" : "invisible"}`}>
                    <Choices label="撮影モード" value={mode} onPick={switchMode} className="max-lg:order-5" items={[["A", "A（絞り優先）"], ["M", "M（マニュアル）"]]} />
                    <Choices label="場面" value={scene} onPick={setScene} className="max-lg:order-6" items={SCENES.map((x) => [x.id, x.label] as const)} />

                    {/* 露出計（−3〜+3 段・⅓ 段の目盛り）。針は飾りで、同じことを文字でも言う */}
                    <div className="lg:border-t lg:border-line lg:pt-5">
                        <div className="flex items-baseline justify-between gap-3">
                            <span className="text-sm text-text-2">露出計</span>
                            <span className={`text-base font-semibold tabular-nums ${Math.abs(offset) < 1 / 6 ? "text-white" : "text-accent"}`} data-testid="exposure-reading">
                                {reading}{pegged ? "（振り切れ）" : ""}
                            </span>
                        </div>
                        <div className="relative mx-1.5 mt-2 h-8" aria-hidden="true">
                            <div className="absolute inset-x-0 top-4 h-px bg-line-strong" />
                            {Array.from({ length: METER_LIMIT * 6 + 1 }, (_, i) => (
                                <div key={i} className={`absolute w-px ${i % 3 === 0 ? "top-2 h-4 bg-text-2" : "top-3 h-2 bg-text-3"}`} style={{ left: `${(i / (METER_LIMIT * 6)) * 100}%` }} />
                            ))}
                            <div
                                className="absolute top-0 h-8 w-0.5 -translate-x-1/2 bg-accent motion-safe:transition-[left] motion-safe:duration-150"
                                style={{ left: `${meterPosition(offset) * 100}%` }}
                                data-testid="exposure-needle"
                            />
                        </div>
                        {/* 数字は目盛りの真下。両端だけ内側に寄せる */}
                        <div className="relative mx-1.5 h-4 text-xs tabular-nums text-text-3" aria-hidden="true">
                            {["−3", "−2", "−1", "0", "＋1", "＋2", "＋3"].map((t, i) => (
                                <span key={t} className={`absolute top-0 ${i === 0 ? "-left-1.5" : i === 6 ? "-right-1.5" : "-translate-x-1/2"}`} style={i % 6 ? { left: `${(i / 6) * 100}%` } : undefined}>{t}</span>
                            ))}
                        </div>
                    </div>

                    <Dial id={ids.ap} label="F値" value={aperture.label} max={APERTURES.length - 1} index={apIdx} onChange={setApIdx} />
                    <Dial id={ids.sh} label="シャッター" value={shutter.label} max={SHUTTERS.length - 1} index={shIdx} disabled={mode === "A"}
                          note={mode === "A" ? "A モードでは、明るさに合わせてカメラが選びます" : undefined} onChange={setManualShIdx} />
                    <Dial id={ids.iso} label="ISO 感度" value={iso.label} max={ISOS.length - 1} index={isoIdx} onChange={setIsoIdx} />

                    <div className="flex min-h-[52px] items-center justify-between gap-3 border-t border-line max-lg:min-h-16 max-lg:border-b">
                        <span id={ids.hand} className="text-base text-white">手持ちで撮る（切ると三脚）</span>
                        <button type="button" role="switch" aria-checked={handheld} aria-labelledby={ids.hand} onClick={() => setHandheld((v) => !v)}
                                className="flex min-h-[44px] w-[51px] shrink-0 items-center rounded focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent" style={{ touchAction: "manipulation" }}>
                            <span className={`relative block h-[31px] w-[51px] rounded-full transition-colors ${handheld ? "bg-accent-deep" : "bg-white/20"}`}>
                                <span className={`absolute left-0.5 top-0.5 h-[27px] w-[27px] rounded-full bg-white shadow-[0_1px_3px_rgb(0_0_0/0.4)] transition-transform ${handheld ? "translate-x-5" : ""}`} />
                            </span>
                        </button>
                    </div>
                </div>
            </div>
        </section>
    );
}
