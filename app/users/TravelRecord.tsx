"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import { ChevronDownIcon } from "@heroicons/react/24/outline";
import { arcControls, countriesText, countryParts, routeShape, TRAVEL_WORDS, type LatLng } from "../../lib/utils/travelRoute";
import { STAT_FIGURE_LARGE_PX } from "../components/statCellStyle";
import { MoreLink } from "../components/SectionHead";

/**
 * 人の頁とマイページの、タブ「旅」のいちばん上に置く「旅の記録」（案 H1「星図」・iOS の `TravelRecordView.swift` と同じ形）。
 *
 * - 真鍮の眉ラベル「旅の記録」と、右へ消えていく真鍮の細線。右端に一番古い写真の年
 * - **数字が主**: 距離は SF の等幅数字（数の段と同じ semibold）に小さな灰の km、国と地域は右
 * - **言葉はアプリと同じ**（2026-12-02 札 journey.photo-ios#806・`TRAVEL_WORDS`）: 「旅した距離」の下に「撮影地を直線で結んだ合計」、
 *   国は「国と地域」。「実際に歩いた、乗った距離ではありません」は読み上げと、触れたときの説明（`title`）で言う
 * - **写真をつないだ線**（`lib/utils/travelRoute.ts`）: 距離と同じ写真・同じ順に撮影地を結んだ形を、
 *   ごく薄い経度・緯度の格子の上に。古い区間ほど薄い真鍮、一番新しい点だけ明るい真鍮
 * - 画面に出たとき**一度だけ**古い順に線を引く。`prefers-reduced-motion` の人には動かさない
 *   （静的な HTML では最初から引き終えた形で出る＝JS が無くても線は見える）
 *
 * 真鍮は黒い地の上だけ（このページの本文は黒地）。数字は白（真鍮は合図と飾りの色）。
 *
 * **頭の下からタブ「旅」の中へ移した**（2026-12-27 owner。頭に残すのは1行だけ・`TripsSummaryLine`）。
 * 人のページにも出すこと（2026-10-21・iOS の `TravelRecordSection(isMine: false)`）は変わらない。数はその人の
 * 公開写真だけから作る（呼ぶ側の `profileTripPhotos`）。**押して撮影地マップへ行けるのは本人だけ**
 * ——地図は全員の写真なので、人のページで押せると「この人の旅の続き」に見えて別のものへ連れて行く。
 * マイページは数を2つ横に並べ、下の行に「移動の線を見る」と「撮影地マップで見る」を置く（板 Mypage_own・2026-12-26。
 * 以前は数字の塊がリンクで、押せるように見えなかった）
 */

/** 線の高さ（iOS と同じ 100。上下 26 は弧のふくらみの分） */
export const ROUTE_HEIGHT = 100;
const INSET = 6;
const BAND = 26;
/** 幅が測れるまでの仮の幅（板の 358） */
const DEFAULT_WIDTH = 358;
/** 線を引き終えるまで（iOS の 1.6 秒） */
const DRAW_MS = 1600;

/** 線の伸び方（ゆっくり出て、ゆっくり止まる） */
function ease(t: number): number {
    return t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2;
}

function reducedMotion(): boolean {
    try {
        return typeof window !== "undefined" && !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    } catch {
        return false;
    }
}

/** 一度だけ線を引く（Web Animations。使えない環境では何もしない＝引き終えた形のまま） */
function play(svg: SVGSVGElement) {
    const segments = Array.from(svg.querySelectorAll<SVGPathElement>("[data-seg]"));
    const n = segments.length;
    if (n === 0 || typeof segments[0].animate !== "function") return;
    segments.forEach((seg, i) => {
        const start = DRAW_MS * ease(i / n);
        const end = DRAW_MS * ease((i + 1) / n);
        seg.animate([{ strokeDashoffset: 1 }, { strokeDashoffset: 0 }],
            { delay: start, duration: Math.max(1, end - start), easing: "linear", fill: "backwards" });
    });
    // 点は線が届いたときに出す
    svg.querySelectorAll<SVGCircleElement>("[data-dot]").forEach((dot) => {
        const k = Number(dot.dataset.dot);
        dot.animate([{ opacity: 0 }, { opacity: Number(dot.getAttribute("opacity") ?? 1) }],
            { delay: DRAW_MS * ease(k / n), duration: 160, fill: "backwards" });
    });
    svg.querySelector<SVGCircleElement>("[data-latest]")?.animate([{ opacity: 0 }, { opacity: 1 }],
        { delay: DRAW_MS, duration: 200, fill: "backwards" });
    // 最後の点の光が一度だけ広がる
    svg.querySelector<SVGCircleElement>("[data-halo]")?.animate([
        { transform: "scale(0.33)", opacity: 0, offset: 0 },
        { transform: "scale(0.33)", opacity: 0.55, offset: 0.01 },
        { transform: "scale(1.6)", opacity: 0, offset: 0.7 },
        { transform: "scale(1)", opacity: 0.35, offset: 1 },
    ], { delay: DRAW_MS - 100, duration: 1800, easing: "ease-out", fill: "backwards" });
}

function TravelRoute({ coordinates }: { coordinates: LatLng[] }) {
    const shape = useMemo(() => routeShape(coordinates), [coordinates]);
    const boxRef = useRef<HTMLSpanElement | null>(null);
    const svgRef = useRef<SVGSVGElement | null>(null);
    const [width, setWidth] = useState(DEFAULT_WIDTH);

    // 幅に合わせて描き直す（伸縮させると点が楕円になり、線の太さも割れる）
    useEffect(() => {
        const box = boxRef.current;
        if (!box || typeof ResizeObserver === "undefined") return;
        const ro = new ResizeObserver((entries) => {
            const w = Math.round(entries[0]?.contentRect.width ?? 0);
            if (w > 0) setWidth(w);
        });
        ro.observe(box);
        return () => ro.disconnect();
    }, []);

    // 画面に出たとき一度だけ
    useEffect(() => {
        const svg = svgRef.current;
        if (!svg || reducedMotion() || typeof IntersectionObserver === "undefined") return;
        let done = false;
        const io = new IntersectionObserver((entries) => {
            if (done || !entries.some((e) => e.isIntersecting)) return;
            done = true;
            io.disconnect();
            play(svg);
        }, { threshold: 0.4 });
        io.observe(svg);
        return () => io.disconnect();
    }, []);

    if (!shape) return null;
    const rect = { x: INSET, y: BAND, w: Math.max(1, width - INSET * 2), h: Math.max(1, ROUTE_HEIGHT - BAND * 2) };
    const px = (p: { x: number; y: number }) => ({ x: rect.x + p.x * rect.w, y: rect.y + p.y * rect.h });
    const points = shape.points.map(px);
    const controls = arcControls(shape.points, { width: rect.w, height: rect.h }, BAND).map(px);
    const segCount = points.length - 1;
    const r = (v: number) => Math.round(v * 10) / 10;
    const newest = points[points.length - 1];

    return (
        <span ref={boxRef} className="block w-full">
            <svg
                ref={svgRef}
                data-testid="travel-route"
                aria-hidden="true"
                width={width}
                height={ROUTE_HEIGHT}
                viewBox={`0 0 ${width} ${ROUTE_HEIGHT}`}
                style={{ display: "block", overflow: "visible", maxWidth: "100%" }}
            >
                {/* 経度・緯度の格子（白 7%・0.5）。線の通る範囲だけ */}
                <g style={{ stroke: "rgb(255 255 255 / 0.07)" }} strokeWidth={0.5}>
                    {shape.meridians.map((m, i) => {
                        const x = r(rect.x + m * rect.w);
                        return <line key={`m${i}`} x1={x} x2={x} y1={0} y2={ROUTE_HEIGHT} />;
                    })}
                    {shape.parallels.map((p, i) => {
                        const y = r(rect.y + p * rect.h);
                        return <line key={`p${i}`} x1={0} x2={width} y1={y} y2={y} />;
                    })}
                </g>
                {/* 線。区間ごとの弧（行きは上・帰りは下）。古い区間ほど薄い真鍮 */}
                <g fill="none" strokeWidth={1.2} strokeLinecap="round" strokeLinejoin="round" style={{ stroke: "var(--color-accent)" }}>
                    {points.slice(1).map((b, i) => {
                        const a = points[i];
                        const c = controls[i];
                        return (
                            <path
                                key={`s${i}`}
                                data-seg={i}
                                d={`M${r(a.x)} ${r(a.y)}Q${r(c.x)} ${r(c.y)} ${r(b.x)} ${r(b.y)}`}
                                pathLength={1}
                                strokeDasharray="1 1"
                                strokeDashoffset={0}
                                opacity={r(0.35 + 0.65 * ((i + 1) / segCount))}
                            />
                        );
                    })}
                </g>
                {/* 点。古いほど薄い */}
                <g style={{ fill: "var(--color-accent)" }}>
                    {points.slice(0, -1).map((p, k) => (
                        <circle key={`d${k}`} data-dot={k} cx={r(p.x)} cy={r(p.y)} r={1.3}
                                opacity={r(0.45 + 0.45 * (segCount > 1 ? k / (segCount - 1) : 1))} />
                    ))}
                </g>
                {/* 一番新しい写真。明るい真鍮の点と、一度だけ広がる光 */}
                <circle data-halo="" cx={r(newest.x)} cy={r(newest.y)} r={6} fill="none" strokeWidth={0.8} opacity={0.35}
                        style={{ stroke: "var(--color-accent-strong)", transformBox: "fill-box", transformOrigin: "center" }} />
                <circle data-latest="" cx={r(newest.x)} cy={r(newest.y)} r={2} style={{ fill: "var(--color-accent-strong)" }} />
            </svg>
        </span>
    );
}

export default function TravelRecord({ distanceKm, countries, coordinates, firstYear, href, isMine = true, locale }: {
    /** 旅した距離（km・撮影地を直線で結んだ合計）。null なら距離と線を出さない */
    distanceKm: number | null;
    /** 訪れた国・地域（初めて訪れた順）。空なら国を出さない */
    countries: string[];
    /** 撮影地（距離と同じ写真・同じ順） */
    coordinates: LatLng[];
    firstYear: number | null;
    /** 撮影地マップの行き先（本人のページだけ）。あれば自分の頁の形で描く */
    href?: string;
    /** 本人の記録か。人の記録は「公開写真の」と読み上げる */
    isMine?: boolean;
    locale: string;
}) {
    const isJa = locale !== "en";
    const km = distanceKm !== null ? Math.round(distanceKm).toLocaleString("ja-JP") : null;
    const w = (key: keyof typeof TRAVEL_WORDS) => (isJa ? TRAVEL_WORDS[key].ja : TRAVEL_WORDS[key].en);
    /** 数え方（直線で結んだ合計で、実際に移動した距離ではない） */
    const distanceNote = isJa
        ? `${w("distanceCaption")}で、${w("distanceNotTravelled")}`
        : `${w("distanceCaption")}. ${w("distanceNotTravelled")}`;
    const label = [
        isJa ? (isMine ? "旅の記録" : "旅の記録（公開写真から）") : (isMine ? "Travel log" : "Travel log (from public photos)"),
        km !== null ? (isJa ? `${w("distance")} ${km} キロメートル、${distanceNote}` : `${w("distance")}, ${km} kilometers. ${distanceNote}`) : null,
        countries.length > 0
            ? (isJa ? `訪れた国と地域 ${countries.length}、${countries.join("、")}` : `Countries and regions visited, ${countries.length}: ${countries.join(", ")}`)
            : null,
    ].filter(Boolean).join(isJa ? "。" : ". ");

    // 束 1 U5（iOS の `TravelRecordSection.routeStartsFolded`）: **線の絵は畳んで始める**。眉の右の「線を見る ⌄」で開く。
    // 以前は開いたまま（高さ約 120）で、写真の格子が 2 画面目まで下がっていた
    const [routeOpen, setRouteOpen] = useState(false);
    const hasRoute = km !== null && coordinates.length >= 2;

    // 開け閉め（13・text-2・当たり 44）。真鍮にしない（合図ではなく操作）
    const toggle = hasRoute && (
        <button
            type="button"
            onClick={() => setRouteOpen((v) => !v)}
            aria-expanded={routeOpen}
            aria-controls="travel-route-box"
            data-testid="travel-route-toggle"
            className="flex-shrink-0 inline-flex items-center gap-1 min-h-[44px] min-w-[44px] text-sm text-text-2 hover:text-white transition-colors focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent rounded-sm"
            style={{ touchAction: "manipulation" }}
        >
            {routeOpen ? (isJa ? "畳む" : "Hide") : href ? (isJa ? "移動の線を見る" : "Show route") : (isJa ? "線を見る" : "Show route")}
            <ChevronDownIcon aria-hidden="true" className={`h-4 w-4 ${routeOpen ? "rotate-180" : ""}`} />
        </button>
    );
    const heading = (
        <div className="flex items-center gap-3">
            <h2 className="m-0 flex-1 eyebrow eyebrow-line text-accent">{isJa ? "旅の記録" : "Travel log"}</h2>
            {firstYear !== null && (
                <span className="flex-shrink-0 text-xs text-text-3 tabular-nums">{isJa ? `${firstYear}年から` : `Since ${firstYear}`}</span>
            )}
            {!href && toggle}
        </div>
    );
    const route = hasRoute && (
        <div id="travel-route-box" className="mt-3" hidden={!routeOpen}>
            {routeOpen && <TravelRoute coordinates={coordinates} />}
        </div>
    );

    if (href) {
        const figure = "m-0 text-xl font-semibold tabular-nums text-white";
        const unit = "ml-1 text-xs font-normal text-text-3";
        return (
            <section data-testid="travel-record">
                {heading}
                <div className="mt-2 flex items-start gap-4">
                    {km !== null && (
                        <div className="flex-shrink-0" data-testid="travel-distance" title={distanceNote}>
                            <p className={figure}>{km}<span className={unit}>km</span></p>
                            <p className="m-0 text-xs text-text-3">{isJa ? "旅した距離（直線の合計）" : "Distance (straight lines)"}</p>
                            {/* 触れて読む説明（`title`）は画面を読み上げる人に届かないので、同じ文をここにも置く */}
                            <span className="sr-only">{w("distanceNotTravelled")}</span>
                        </div>
                    )}
                    {countries.length > 0 && (
                        <div className="min-w-0 flex-1" data-testid="travel-countries">
                            <p className={figure}>{countries.length}<span className={unit}>{isJa ? "の国と地域" : countries.length === 1 ? "country or region" : "countries and regions"}</span></p>
                            {/* 狭い画面でも、国の名前と「ほか…」の途中では折らない（「オーストリ／ア」になっていた） */}
                            <p className="m-0 text-xs text-text-3">
                                {(countriesText(countries, isJa).match(isJa ? / |[^、 ]+、?/g : / |\S+/g) ?? []).map((part, i) => (
                                    // 空白は塊の外に置く（中に入れると、そこで折れずに横へはみ出す）
                                    part === " " ? part : <span key={i} className="whitespace-nowrap">{part}</span>
                                ))}
                            </p>
                        </div>
                    )}
                </div>
                {route}
                <div className="flex items-center justify-between gap-3">
                    {toggle || <span />}
                    <MoreLink href={href} label={isJa ? "撮影地マップで見る" : "Open the photo map"} />
                </div>
            </section>
        );
    }

    const figures = (
        <span className="mt-1 flex items-start justify-between gap-3 lg:justify-start lg:gap-16">
            {km !== null ? (
                <span className="min-w-0" data-testid="travel-distance" title={distanceNote}>
                    <span className="block leading-none whitespace-nowrap">
                        <span className="tabular-nums" style={{ fontSize: `${STAT_FIGURE_LARGE_PX}px`, fontWeight: 600, letterSpacing: "-0.02em" }}>{km}</span>
                        <span className="text-text-2" style={{ fontSize: "13px", marginLeft: "3px" }}>km</span>
                    </span>
                    <span className="block mt-1.5 text-text-3" style={{ fontSize: "12px" }}>{w("distance")}</span>
                    <span className="block text-text-3 [word-break:auto-phrase]" style={{ fontSize: "12px" }} data-testid="travel-distance-caption">{w("distanceCaption")}</span>
                </span>
            ) : null}
            {countries.length > 0 && (
                <span className={`min-w-0 ${km !== null ? "text-right lg:text-left" : ""}`} data-testid="travel-countries">
                    <span className="block leading-none tabular-nums" style={{ fontSize: "20px", fontWeight: 600, paddingTop: "8px" }}>{countries.length}</span>
                    <span className="block mt-1.5 text-text-3" style={{ fontSize: "12px" }}>
                        {w("countries")}
                    </span>
                    {/* 名前の途中では折らない。入らなければ次の行へ（省かない） */}
                    <span className={`flex flex-wrap gap-x-2 text-xs text-text-3 ${km !== null ? "justify-end lg:justify-start" : ""}`} style={{ maxWidth: "12rem" }}>
                        {countryParts(countries, isJa).map((name) => <span key={name} className="whitespace-nowrap">{name}</span>)}
                    </span>
                </span>
            )}
        </span>
    );

    return (
        <section data-testid="travel-record">
            {heading}
            {/* **読み上げは1回だけ**——まとめた1文を読ませ、見た目の字は読ませない（2026-10-21 判断） */}
            <span className="sr-only">{label}</span>
            <span aria-hidden="true" className="block">{figures}</span>
            {route}
        </section>
    );
}
