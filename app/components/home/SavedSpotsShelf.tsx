"use client";

import React from "react";
import Link from "next/link";
import { ChevronRightIcon } from "@heroicons/react/24/outline";
import type { Photo } from "@/lib/data/photos";
import { ROUTES } from "@/lib/routes";
import { collectEntries, collectionPath, photosInCollection } from "@/lib/utils/collections";
import { parseSavedKey, dedupeSavedKeys, decodeSavedSlug } from "@/lib/utils/savedSpotKey";
import { loadSpotSearchIndex } from "@/lib/hooks/useSpotSearchIndex";
import type { SpotSearchRow } from "@/lib/utils/spots";
import Thumb from "../Thumb";
import SectionHead from "../SectionHead";
import SpotPhoto from "../SpotPhoto";
import { BLEED_COLUMN } from "../SpotList";
import { PhotoCredits, RailHead } from "../SpotsEntry";

/** 棚に並べる数（それより多ければ「すべて」から一覧へ） */
const SHELF_MAX = 10;

export type SavedPlaceCard = {
    key: string;
    kind: "spot" | "location";
    href: string | null;
    name: string;
    note: string;
    /** 観光スポットの地域の全部（「香川県 観音寺市」）。棚は県だけの `note` を使う */
    region: string;
    /** 撮影地の写真の枚数（集約の頁と同じ数え方）。まだ分からなければ無い */
    count?: number;
    /** 索引は読めたのに、その中に無い観光スポット（頁が無くなった） */
    missing: boolean;
    photo: Photo | null;
    src: string | null;
    credit: NonNullable<SpotSearchRow["image"]>["credit"] | null;
};

/**
 * 行きたい場所の鍵 → 棚の札（名前・行き先・絵）。
 *
 * - 撮影地（`/location/<撮影地>`）… 名前は集約の頁と同じ関数（`collectEntries`）から、絵はその撮影地の
 *   いいねの多い公開の写真（写真の頁へは行かない。押すと撮影地の頁）
 * - 並べる数は `max` まで（棚は 10、行きたい場所の頁は全部）
 * - 観光スポット（`SPOT-<スラッグ>`）… 名前と絵はスポットの検索の索引（`loadSpotSearchIndex`・代表写真と出典）から。
 *   **索引は観光スポットが1件でもあるときだけ読む**
 */
export function useSavedSpotCards(slugs: readonly string[], photos: readonly Photo[], locale: "ja" | "en" = "ja", max: number = SHELF_MAX): SavedPlaceCard[] {
    const needsIndex = slugs.some((k) => parseSavedKey(k).kind === "spot");
    const [rows, setRows] = React.useState<Map<string, SpotSearchRow> | null>(null);
    React.useEffect(() => {
        if (!needsIndex || rows) return;
        let active = true;
        void loadSpotSearchIndex().then((list) => {
            if (active && list) setRows(new Map(list.map((r) => [r.s, r])));
        });
        return () => { active = false; };
    }, [needsIndex, rows]);

    return React.useMemo(() => {
        const entries = new Map(collectEntries([...photos], "location").map((e) => [e.slug, e]));
        return dedupeSavedKeys(slugs).slice(0, max).map((key): SavedPlaceCard => {
            const parsed = parseSavedKey(key);
            if (parsed.kind === "spot") {
                const row = rows?.get(parsed.slug);
                return {
                    key, kind: "spot", href: row ? `${ROUTES.SPOTS}/${parsed.slug}` : null,
                    // スラッグの無い壊れた鍵（`SPOT-`）は鍵そのもの。名前が空だと、本人が外す手段を失う
                    name: row?.n ?? (decodeSavedSlug(parsed.slug) || key), note: row?.g?.split(/\s+/)[0] ?? "",
                    region: row?.g ?? "", missing: !!rows && !row,
                    photo: null, src: row?.image?.src ?? null, credit: row?.image?.credit ?? null,
                };
            }
            const entry = entries.get(parsed.slug);
            const cover = entry
                ? [...photosInCollection([...photos], "location", parsed.slug)].sort((a, b) => (b.likes ?? 0) - (a.likes ?? 0))[0] ?? null
                : null;
            return {
                key, kind: "location", region: "", missing: false, count: entry?.count, href: collectionPath("location", parsed.slug),
                name: entry?.label ?? decodeSavedSlug(parsed.slug), note: entry ? (locale === "en" ? `${entry.count} ${entry.count === 1 ? "photo" : "photos"}` : `${entry.count}枚`) : "",
                photo: cover, src: null, credit: null,
            };
        });
    }, [slugs, photos, rows, locale, max]);
}

/** 読めない写真があっても、札の並びは変えない（地の色のまま） */
const keep = () => {};

function CardImage({ card, sizes, cell }: { card: SavedPlaceCard; sizes: string; cell: number }) {
    if (card.photo) return <Thumb photo={card.photo} alt="" sizes={sizes} cellAspect={cell} />;
    if (card.src) return <SpotPhoto src={card.src} sizes={sizes} cell={cell} onFail={keep} />;
    return null;
}

/**
 * **行きたい場所の棚**（フォロー中の1枚目の写真の下・札 journey.photo-ios#796・2026-12-02 owner「ホームの案いいね！」）。
 *
 * 計画する（行きたい場所）をホームから1回で。**0件なら出さない**（何も無い段で画面を押し下げない）。
 * まだ分からない・引けなかったときも出さない（棚は脇役。読み込みの骨組みで写真の並びを動かさない）。
 * 形は案の模型（`.p-shelf`）: 節の見出し（眉・明朝 22・右に「すべて」）→ 横に流す札（幅 160・写真 3:2・角 14・名前は明朝 17・県）。PC はフィードの中に出さない（右の柱が同じ節を持つ）。
 * PC の右の柱では行（写真 56・名前・県・›）を3件（`layout="rail"`）
 */
export default function SavedSpotsShelf({ cards, locale, layout = "row" }: {
    cards: readonly SavedPlaceCard[];
    locale: "ja" | "en";
    layout?: "row" | "rail";
}) {
    if (cards.length === 0) return null;
    const en = locale === "en";
    const title = en ? "Places to go" : "行きたい場所";
    const more = en ? "See all" : "すべて見る";
    const credits = cards.flatMap((c) => (c.src && c.credit ? [{ key: c.key, name: c.name, credit: c.credit }] : []));

    if (layout === "rail") {
        const top = cards.slice(0, 3);
        return (
            <section aria-labelledby="home-wants-rail" className="pt-5 border-t border-line" data-testid="home-wants-rail">
                <RailHead id="home-wants-rail" title={title} href={ROUTES.SAVED_SPOTS} more={more} />
                <ul className="m-0 p-0 divide-y divide-line" style={{ listStyle: "none" }}>
                    {top.map((c) => (
                        <li key={c.key}>
                            <RowLink card={c} />
                        </li>
                    ))}
                </ul>
                <PhotoCredits en={en} testId="home-wants-credits-rail" credits={credits.filter((x) => top.some((c) => c.key === x.key))} />
            </section>
        );
    }

    return (
        <section aria-labelledby="home-wants" data-testid="home-wants" className="pt-2 pb-1 px-4 sm:px-0 lg:hidden border-b border-line">
            <SectionHead id="home-wants" eyebrow={en ? "Next trip" : "次の旅へ"} title={title} href={ROUTES.SAVED_SPOTS} moreLabel={more} className="mb-4" testId="home-wants-head" />
            <ul className={`flex gap-3 overflow-x-auto no-scrollbar snap-x m-0 p-0 ${BLEED_COLUMN}`} style={{ listStyle: "none" }}>
                {cards.map((c) => {
                    const inner = (
                        <>
                            <span className="relative block w-full overflow-hidden rounded-xl bg-surface-4" style={{ aspectRatio: "3 / 2" }}>
                                <CardImage card={c} sizes="160px" cell={3 / 2} />
                            </span>
                            <span className="block">
                                <span className="font-serif font-bold text-white line-clamp-2 wrap-anywhere" style={{ fontSize: "17px", lineHeight: "24px" }}>{c.name}</span>
                                {c.note && <span className="block text-text-2 truncate" style={{ fontSize: "13px", lineHeight: "18px" }}>{c.note}</span>}
                            </span>
                        </>
                    );
                    return (
                        <li key={c.key} className="shrink-0 w-[160px] min-w-0 snap-start">
                            {c.href
                                ? <Link href={c.href} prefetch={false} className="flex flex-col gap-2 no-underline focus:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent rounded-xl" style={{ touchAction: "manipulation" }}>{inner}</Link>
                                : <span className="flex flex-col gap-2">{inner}</span>}
                        </li>
                    );
                })}
            </ul>
            <PhotoCredits en={en} testId="home-wants-credits" credits={credits} />
        </section>
    );
}

function RowLink({ card }: { card: SavedPlaceCard }) {
    const body = (
        <>
            <span className="relative flex-shrink-0 overflow-hidden rounded-lg bg-surface-2" style={{ width: 56, height: 56 }}>
                <CardImage card={card} sizes="56px" cell={1} />
            </span>
            <span className="flex-1 min-w-0 flex flex-col">
                <span className="font-serif font-bold text-white truncate" style={{ fontSize: "17px", lineHeight: "24px" }}>{card.name}</span>
                {card.note && <span className="text-text-3 truncate" style={{ fontSize: "12px", lineHeight: "16px" }}>{card.note}</span>}
            </span>
            {card.href && <ChevronRightIcon aria-hidden="true" className="flex-shrink-0 text-text-3" style={{ width: 16, height: 16 }} />}
        </>
    );
    const cls = "flex items-center gap-3 rounded-lg py-2 no-underline";
    return card.href
        ? <Link href={card.href} prefetch={false} className={`${cls} hover:bg-white/5 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent`} style={{ minHeight: 72, touchAction: "manipulation" }}>{body}</Link>
        : <span className={cls} style={{ minHeight: 72 }}>{body}</span>;
}
