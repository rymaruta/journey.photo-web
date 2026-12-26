"use client";

// app/components/SpotPhotoTiles.tsx
//
// **`/spots` の写真の札**（2026-11-10・札 rymaruta/journey.photo-ios#516 の案A・owner 承認）。
// 県・国の札は正方形の代表写真に白の名前と件数（下だけ黒のぼかし）。先頭に「いまの季節」の棚。
//
// 色の決まり（板 `DesignSystem.dc.html`）: 写真の上は白だけ（副文は白 72%）。真鍮は黒地の上の眉ラベルだけ。
// 写真が無い・読めない札は「名前だけの札」（`surface-3`・縁 白14%・名前は白・件数は `text-2`）。

import React from "react";
import Link from "next/link";
import type { PhotoTile, SpotIndexPhotos } from "@/lib/data/spotIndexPhotos";
import { useLocale } from "@/app/i18n/context";
import SectionHead from "./SectionHead";
import { CreditMark } from "./SpotPhotoParts";
import SpotPhoto, { usePhotoFailed } from "./SpotPhoto";

/** 県・国の札の並び: 電話 3 列・タブレット 4 列・PC 6 列 */
export const PHOTO_TILE_GRID = "grid grid-cols-3 sm:grid-cols-4 lg:grid-cols-6 gap-2 m-0 p-0";

/**
 * 写真の札の角は 14（板 `DesignSystem.dc.html` 02b の JPRadius.m「写真の札」・アプリの `PlaceTile.corner`）。
 * 段の名前 `rounded-xl`（`globals.css` の `--radius-xl: 14px`）で書く。角の値を直に書かない（`typeScale.test.ts`）
 */
export const PHOTO_TILE_RADIUS = "rounded-xl";
const TILE = `relative block w-full overflow-hidden ${PHOTO_TILE_RADIUS} focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent`;
/**
 * 横長の札（1県だけの地方・アプリの `PlaceTile.Shape.wide`）: 縦横 2.6:1、名前は明朝 22（板の Title 2 cardTitle「カードの題」）。
 * 幅は呼ぶ側の格子で決める（電話は1段まるごと、sm 以上は2列ぶん）
 */
const WIDE = "aspect-[2.6/1]";
/**
 * 小さい札の幅。**電話の3列（約114px）だけ、わざと少なめに申告する**——短い辺 240px の版で画面の約2倍の細かさがあり、
 * 48枚ぶんを 480px の版にすると、開いた直後に約1MB 増えるため（2026-12-26 実測）
 */
const TILE_SIZES = "(min-width: 64rem) 175px, (min-width: 40rem) 25vw, 26vw";
const SCRIM = "linear-gradient(to top, rgba(0,0,0,.72) 0%, rgba(0,0,0,.35) 55%, rgba(0,0,0,0) 100%)";

/**
 * 写真の札（県・国）。名前と件数は写真の下端に白で。写真が無いか読めなければ名前だけの札。
 * `testId` は札のリンクに付ける。リンクの読み上げは名前と件数だけ（写真は飾り・`SpotPhoto` の注記）。
 * `wide` は横長の札（北海道、沖縄のような1県だけの地方・アプリの `PrefectureAreas.Area.isSolo` の横長の札）
 */
export function PhotoTileLink({ href, label, count, cover, testId, wide = false }: {
    href: string; label: string; count: number; cover: PhotoTile | null | undefined; testId: string; wide?: boolean;
}) {
    const [failed, fail] = usePhotoFailed(cover?.src);
    const photo = !!cover && !failed;
    return (
        <div className="relative">
            <Link href={href} prefetch={false} data-testid={testId} data-photo={photo ? "1" : "0"}
                  data-wide={wide ? "1" : undefined}
                  className={`${TILE} ${wide ? WIDE : "aspect-square"} ${photo ? "bg-surface-2" : "bg-surface-3 ring-1 ring-inset ring-line-strong hover:bg-white/10 transition-colors"}`}>
                {photo && cover && (
                    <>
                        <SpotPhoto src={cover.src} cell={wide ? 2.6 : 1} onFail={fail}
                                   sizes={wide ? "(min-width: 64rem) 357px, (min-width: 40rem) 50vw, 100vw" : TILE_SIZES} />
                        <span aria-hidden="true" className="absolute inset-x-0 bottom-0 h-3/5" style={{ background: SCRIM }} />
                    </>
                )}
                <span className={`absolute inset-x-0 bottom-0 flex items-end justify-between gap-1 px-2 pb-1.5 ${photo ? "text-white" : ""}`}>
                    {wide
                        ? <span className="min-w-0 truncate font-serif font-semibold text-white" style={{ fontSize: "22px", lineHeight: "28px" }}>{label}</span>
                        : <span className="min-w-0 truncate font-semibold text-white" style={{ fontSize: "15px", lineHeight: "20px" }}>{label}</span>}
                    <span className={`shrink-0 tabular-nums ${photo ? "text-white/72" : "text-text-2"}`} style={{ fontSize: "12px", lineHeight: "18px" }}>{count}</span>
                </span>
            </Link>
            {/* © の読み上げは写っているスポット＋札の名前（「写真の出典: 阿寒湖（北海道）」・2026-11-10） */}
            {photo && cover?.creditKey && <CreditMark creditKey={cover.creditKey} name={cover.creditName ?? label} place={cover.creditName ? label : undefined} />}
        </div>
    );
}

const SEASON = {
    spring: { ja: "春", en: "Spring" },
    summer: { ja: "夏", en: "Summer" },
    autumn: { ja: "秋", en: "Autumn" },
    winter: { ja: "冬", en: "Winter" },
} as const;

/** いまの季節の棚の1枚（縦長 4:5 の写真＋名前・場所）。写真が読めなければ名前だけの札 */
function ShelfCard({ s }: { s: NonNullable<SpotIndexPhotos["seasonal"]>["spots"][number] }) {
    const [failed, fail] = usePhotoFailed(s.cover.src);
    return (
        <div className="relative">
            <Link href={`/spots/${s.slug}`} prefetch={false} data-testid="season-shelf-card" data-photo={failed ? "0" : "1"}
                  className={`group block ${PHOTO_TILE_RADIUS} focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent`}>
                <span className={`relative block w-full overflow-hidden ${PHOTO_TILE_RADIUS} ${failed ? "bg-surface-3 ring-1 ring-inset ring-line-strong" : "bg-surface-2"}`}
                      style={{ aspectRatio: "4 / 5" }}>
                    {failed ? (
                        <span className="absolute inset-0 flex items-center justify-center px-3 text-center font-serif font-bold text-white/80"
                              style={{ fontSize: "17px", lineHeight: "1.3" }}>{s.name}</span>
                    ) : <SpotPhoto src={s.cover.src} sizes="(min-width: 64rem) 150px, 132px" cell={4 / 5} onFail={fail} />}
                </span>
                <span className="block mt-1.5 truncate font-semibold text-white" style={{ fontSize: "15px", lineHeight: "20px" }}>{s.name}</span>
                {s.region && <span className="block truncate text-text-3" style={{ fontSize: "12px", lineHeight: "16px" }}>{s.region}</span>}
            </Link>
            {!failed && s.cover.creditKey && <CreditMark creditKey={s.cover.creditKey} name={s.name} />}
        </div>
    );
}

/** **いまの季節の棚**（`/spots` の先頭・ホームと同じ選び方＝`homeSeasonalSpots`）。横に流す */
export function SeasonShelf({ seasonal }: { seasonal: SpotIndexPhotos["seasonal"] }) {
    const { locale } = useLocale();
    const en = locale === "en";
    if (!seasonal || seasonal.spots.length === 0) return null;
    const name = SEASON[seasonal.season];
    return (
        <section className="mb-7" aria-labelledby="spots-season-shelf" data-testid="spots-season-shelf">
            <SectionHead id="spots-season-shelf"
                eyebrow={en ? `THIS SEASON: ${name.en.toUpperCase()}` : `いまの季節は${name.ja}`}
                title={en ? `${name.en} photo spots` : `${name.ja}の観光スポット`}
                href={seasonal.href} moreLabel={en ? `All ${seasonal.total}` : `すべて ${seasonal.total}`} />
            <ul className="flex gap-3 overflow-x-auto no-scrollbar m-0 p-0 -mx-4 px-4 scroll-px-4 sm:-mx-6 sm:px-6 sm:scroll-px-6 md:-mx-8 md:px-8 md:scroll-px-8 lg:mx-0 lg:px-0 lg:scroll-px-0"
                style={{ listStyle: "none", scrollSnapType: "x proximity" }}>
                {seasonal.spots.map((s) => (
                    <li key={s.slug} className="shrink-0 w-[132px] lg:w-[150px]" style={{ scrollSnapAlign: "start" }}>
                        <ShelfCard s={s} />
                    </li>
                ))}
            </ul>
        </section>
    );
}
