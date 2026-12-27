"use client";

// app/components/SpotPhotoTiles.tsx
//
// **`/spots` の写真の札**（県、国、今の季節・2026-12-26 の板 Spots_entry）。
// 県の頁や国の頁の札と同じ考え: 写真の上には何も置かず、名前と数は写真の下、「出典」は右下（頁の下の、その写真の行へ）。
// 写真が無い・読めない札は、写真の場所の枠に名前を1回だけ出し、「出典」は出さない。

import React from "react";
import Link from "next/link";
import { PhotoIcon } from "@heroicons/react/24/outline";
import type { PhotoTile, SpotIndexPhotos } from "@/lib/data/spotIndexPhotos";
import { useLocale } from "@/app/i18n/context";
import SectionHead from "./SectionHead";
import { HeadCount } from "./SpotList";
import { CreditLink } from "./SpotPhotoParts";
import SpotPhoto, { usePhotoFailed } from "./SpotPhoto";

/** 県・国の札の並び（電話 3 列、タブレット 4 列）。PC の列は置き場で決める（県は9列のうちの県の数、国は6列） */
export const PHOTO_TILE_GRID = "grid grid-cols-3 sm:grid-cols-4 gap-3 lg:gap-4 m-0 p-0";

/** 札の枠。角は 14（板 `DesignSystem.dc.html` 02b の「写真の札」）。値を直に書かない（`typeScale.test.ts`） */
const TILE = "group block rounded-xl focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent";
const FRAME = "relative flex items-center justify-center overflow-hidden rounded-xl";
const NO_PHOTO = "bg-surface-3 ring-1 ring-inset ring-line-strong";
const NAME = "font-serif text-lg font-bold text-white wrap-anywhere [word-break:auto-phrase]";
/** 名前の下の行（数か場所）。右下の「出典」（当たり 44）と同じ高さで、出典の無い札も同じ */
const META = "flex items-center min-h-[44px] pr-12 text-sm text-text-2 tabular-nums whitespace-nowrap";

/**
 * 小さい札の幅。**電話の3列（約111px）だけ、わざと 80px と少なめに申告する**——短い辺 240px の版で画面の約2倍の細かさがあり、
 * 48枚ぶんを 480px の版にすると、開いた直後に約1MB 増えるため（2026-12-26 実測）。80 は、3倍の細かさの画面（iPhone）でも
 * 240 の版が選ばれるいちばん大きい値（以前の 26vw＝101px では、3倍の画面で全部 480 の版になっていた・実測）
 */
const small = (pc: string) => `(min-width: 64rem) ${pc}, (min-width: 40rem) 25vw, 80px`;

const spots = (n: number, en: boolean) => en ? `${n.toLocaleString("en-US")} spot${n === 1 ? "" : "s"}` : `${n.toLocaleString("en-US")}か所`;

type TileProps = { href: string; label: string; count: number; cover: PhotoTile | null | undefined; testId: string };

/** 県・国の札（正方形の写真 → 名前 → 数と「出典」）。`pc` は PC で描かれる幅 */
export function PhotoTileLink({ href, label, count, cover, testId, pc }: TileProps & { pc: "110px" | "175px" }) {
    const en = useLocale().locale === "en";
    const [failed, fail] = usePhotoFailed(cover?.src);
    const photo = !!cover && !failed;
    return (
        <div className="relative">
            <Link href={href} prefetch={false} data-testid={testId} data-photo={photo ? "1" : "0"} className={TILE}>
                <span className={`${FRAME} aspect-square ${photo ? "bg-surface-4" : `${NO_PHOTO} p-2 text-center`}`}>
                    {photo ? <SpotPhoto src={cover.src} cell={1} sizes={small(pc)} onFail={fail} /> : <span className={NAME}>{label}</span>}
                </span>
                {photo && <span className={`block mt-2 ${NAME} group-hover:underline underline-offset-4`}>{label}</span>}
                <span className={META}>{spots(count, en)}</span>
            </Link>
            {photo && cover.creditKey && (
                <CreditLink creditKey={cover.creditKey} name={cover.creditName ?? label} place={cover.creditName ? label : undefined} className="absolute right-0 bottom-0" />
            )}
        </div>
    );
}

/**
 * **1県だけの地方（北海道、沖縄）**。地方の見出しはここで描く。
 * 電話は、左に見出しと数、右に 3:2 の写真（2列ぶん）で、全体が1つのリンク。PC はほかの県と同じ札。
 * 電話では見出しと札の名前が並んで2回に見えるので、札の名前は読み上げにだけ残す（リンクの名前になる）
 */
export function SoloAreaTile({ href, label, count, cover, testId, id, heading }: TileProps & { id: string; heading: string }) {
    const en = useLocale().locale === "en";
    const [failed, fail] = usePhotoFailed(cover?.src);
    const photo = !!cover && !failed;
    return (
        <div className="relative max-lg:max-w-[560px]">
            <h2 id={id} className="m-0 font-serif text-2xl leading-[1.3] font-bold text-white max-lg:absolute max-lg:pointer-events-none lg:mb-3">{heading}</h2>
            <Link href={href} prefetch={false} data-testid={testId} data-photo={photo ? "1" : "0"} data-solo="1"
                  className={`${TILE} max-lg:grid max-lg:grid-cols-3 max-lg:gap-3`}>
                <span className={`${FRAME} max-lg:col-span-2 aspect-[3/2] lg:aspect-square ${photo ? "bg-surface-4" : `${NO_PHOTO} p-2 text-center`}`}>
                    {photo
                        ? <SpotPhoto src={cover.src} cell={3 / 2} sizes="(min-width: 64rem) 110px, (min-width: 40rem) 366px, 61vw" onFail={fail} />
                        : <>
                            <PhotoIcon aria-hidden="true" className="w-5 h-5 text-text-3 lg:hidden" />
                            <span aria-hidden="true" className={`${NAME} max-lg:hidden`}>{label}</span>
                        </>}
                </span>
                <span className="max-lg:order-first max-lg:pt-8">
                    <span className={photo ? `max-lg:sr-only lg:block lg:mt-2 ${NAME} group-hover:underline underline-offset-4` : "sr-only"}>{label}</span>
                    <span className="block text-sm text-text-2 tabular-nums lg:flex lg:items-center lg:min-h-[44px]">{spots(count, en)}</span>
                </span>
            </Link>
            {photo && cover.creditKey && (
                <CreditLink creditKey={cover.creditKey} name={cover.creditName ?? label} place={cover.creditName ? label : undefined}
                            className="absolute left-0 top-[50px] !justify-start lg:left-auto lg:right-0 lg:top-auto lg:bottom-0 lg:!justify-end" />
            )}
        </div>
    );
}

const SEASON = {
    spring: { ja: "春", en: "Spring" },
    summer: { ja: "夏", en: "Summer" },
    autumn: { ja: "秋", en: "Autumn" },
    winter: { ja: "冬", en: "Winter" },
} as const;

/** 今の季節の棚の1枚（幅 200・写真 3:2 → 名前 → 場所と「出典」。ホームの棚と同じ形） */
function ShelfCard({ s }: { s: NonNullable<SpotIndexPhotos["seasonal"]>["spots"][number] }) {
    const [failed, fail] = usePhotoFailed(s.cover.src);
    return (
        <div className="relative">
            <Link href={`/spots/${s.slug}`} prefetch={false} data-testid="season-shelf-card" data-photo={failed ? "0" : "1"} className={TILE}>
                <span className={`${FRAME} aspect-[3/2] ${failed ? `${NO_PHOTO} p-3 text-center` : "bg-surface-4"}`}>
                    {failed ? <span className={NAME}>{s.name}</span> : <SpotPhoto src={s.cover.src} sizes="200px" cell={3 / 2} onFail={fail} />}
                </span>
                {!failed && <span className={`block mt-2 truncate ${NAME} group-hover:underline underline-offset-4`}>{s.name}</span>}
                <span className={META}><span className="min-w-0 truncate">{s.region}</span></span>
            </Link>
            {!failed && s.cover.creditKey && <CreditLink creditKey={s.cover.creditKey} name={s.name} className="absolute right-0 bottom-0" />}
        </div>
    );
}

/** **今の季節の棚**（ホームと同じ選び方＝`homeSeasonalSpots`）。横に流す。PC は頭の右の柱（幅 560）の中 */
export function SeasonShelf({ seasonal }: { seasonal: SpotIndexPhotos["seasonal"] }) {
    const { locale } = useLocale();
    const en = locale === "en";
    if (!seasonal || seasonal.spots.length === 0) return null;
    const name = SEASON[seasonal.season];
    return (
        <section aria-labelledby="spots-season-shelf" data-testid="spots-season-shelf">
            <SectionHead id="spots-season-shelf" className="mb-4"
                eyebrow={en ? "THIS SEASON" : "今の季節"}
                title={<>{en ? `${name.en} photo spots` : `${name.ja}の観光スポット`}<HeadCount>{spots(seasonal.total, en)}</HeadCount></>}
                href={seasonal.href} moreLabel={en ? "See all" : "すべて見る"} />
            {/* PC でも横に流すので、`BLEED`（PC は切らない）は使わない。上下と PC の左右の 4 は、キーボードの枠が端で切れないぶん */}
            <ul className="flex gap-3 overflow-x-auto no-scrollbar m-0 -my-1 py-1 -mx-4 px-4 scroll-px-4 sm:-mx-6 sm:px-6 sm:scroll-px-6 lg:-mx-1 lg:px-1 lg:scroll-px-1" data-testid="season-shelf-row"
                style={{ listStyle: "none", scrollSnapType: "x proximity" }}>
                {seasonal.spots.map((s) => (
                    <li key={s.slug} className="shrink-0 w-[200px]" style={{ scrollSnapAlign: "start" }}>
                        <ShelfCard s={s} />
                    </li>
                ))}
            </ul>
        </section>
    );
}
