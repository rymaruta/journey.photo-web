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
import { PhotoCredits, RailHead } from "../SpotsEntry";

/** 棚に並べる数（それより多ければ「すべて」から一覧へ） */
const SHELF_MAX = 10;

type ShelfCard = {
    key: string;
    href: string | null;
    name: string;
    note: string;
    photo: Photo | null;
    src: string | null;
    credit: NonNullable<SpotSearchRow["image"]>["credit"] | null;
};

/**
 * 行きたい場所の鍵 → 棚の札（名前・行き先・絵）。
 *
 * - 撮影地（`/location/<撮影地>`）… 名前は集約の頁と同じ関数（`collectEntries`）から、絵はその撮影地の
 *   いいねの多い公開の写真（写真の頁へは行かない。押すと撮影地の頁）
 * - 観光スポット（`SPOT-<スラッグ>`）… 名前と絵はスポットの検索の索引（`loadSpotSearchIndex`・代表写真と出典）から。
 *   **索引は観光スポットが1件でもあるときだけ読む**（`SavedSpotsClient` の埋め込みと同じ）
 */
export function useSavedSpotCards(slugs: readonly string[], photos: readonly Photo[], locale: "ja" | "en" = "ja"): ShelfCard[] {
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
        return dedupeSavedKeys(slugs).slice(0, SHELF_MAX).map((key): ShelfCard => {
            const parsed = parseSavedKey(key);
            if (parsed.kind === "spot") {
                const row = rows?.get(parsed.slug);
                return {
                    key, href: row ? `${ROUTES.SPOTS}/${parsed.slug}` : null,
                    name: row?.n ?? decodeSavedSlug(parsed.slug), note: row?.g?.split(/\s+/)[0] ?? "",
                    photo: null, src: row?.image?.src ?? null, credit: row?.image?.credit ?? null,
                };
            }
            const entry = entries.get(parsed.slug);
            const cover = entry
                ? [...photosInCollection([...photos], "location", parsed.slug)].sort((a, b) => (b.likes ?? 0) - (a.likes ?? 0))[0] ?? null
                : null;
            return {
                key, href: collectionPath("location", parsed.slug),
                name: entry?.label ?? decodeSavedSlug(parsed.slug), note: entry ? (locale === "en" ? `${entry.count} ${entry.count === 1 ? "photo" : "photos"}` : `${entry.count}枚`) : "",
                photo: cover, src: null, credit: null,
            };
        });
    }, [slugs, photos, rows, locale]);
}

function CardImage({ card, sizes }: { card: ShelfCard; sizes: string }) {
    if (card.photo) return <Thumb photo={card.photo} alt="" sizes={sizes} />;
    // eslint-disable-next-line @next/next/no-img-element
    if (card.src) return <img src={card.src} alt="" loading="lazy" decoding="async" className="absolute inset-0 w-full h-full object-cover" />;
    return null;
}

/**
 * **行きたい場所の棚**（フォロー中の1枚目の写真の下・札 journey.photo-ios#796・2026-12-02 owner「ホームの案いいね！」）。
 *
 * 計画する（行きたい場所）をホームから1回で。**0件なら出さない**（何も無い段で画面を押し下げない）。
 * まだ分からない・引けなかったときも出さない（棚は脇役。読み込みの骨組みで写真の並びを動かさない）。
 * 形は案の模型（`.p-shelf`）: 節の見出し（眉・明朝 22・右に「すべて」）→ 横に流す札（写真 4:3・角 14・名前と県）。PC はフィードの中に出さない（右の柱が同じ節を持つ）。
 * PC の右の柱では行（小さい写真 44・名前・県・›）を3件（`layout="rail"`）
 */
export default function SavedSpotsShelf({ cards, locale, layout = "row" }: {
    cards: readonly ShelfCard[];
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
            <section aria-labelledby="home-wants-rail" data-testid="home-wants-rail">
                <RailHead id="home-wants-rail" title={title} href={ROUTES.SAVED_SPOTS} more={more} />
                <ul className="m-0 p-0 flex flex-col" style={{ listStyle: "none" }}>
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
        <section aria-labelledby="home-wants" data-testid="home-wants" className="py-4 px-4 sm:px-0 lg:hidden border-b border-line">
            <SectionHead id="home-wants" eyebrow={en ? "Next trip" : "次の旅へ"} title={title} href={ROUTES.SAVED_SPOTS} moreLabel={more} testId="home-wants-head" />
            <ul className="flex gap-3 overflow-x-auto no-scrollbar m-0 p-0 -mx-4 px-4 sm:mx-0 sm:px-0" style={{ listStyle: "none", scrollSnapType: "x proximity", scrollPaddingLeft: 16 }}>
                {cards.map((c) => {
                    const inner = (
                        <>
                            <span className="relative block w-full overflow-hidden rounded-xl bg-surface-2" style={{ aspectRatio: "4 / 3" }}>
                                <CardImage card={c} sizes="128px" />
                            </span>
                            <span className="font-semibold text-white line-clamp-2 wrap-anywhere" style={{ fontSize: "14px", lineHeight: "20px" }}>{c.name}</span>
                            {c.note && <span className="text-text-3 truncate" style={{ fontSize: "12px", lineHeight: "16px" }}>{c.note}</span>}
                        </>
                    );
                    return (
                        <li key={c.key} className="shrink-0 w-[128px] min-w-0" style={{ scrollSnapAlign: "start" }}>
                            {c.href
                                ? <Link href={c.href} prefetch={false} className="flex flex-col gap-1.5 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent rounded-xl" style={{ touchAction: "manipulation" }}>{inner}</Link>
                                : <span className="flex flex-col gap-1.5">{inner}</span>}
                        </li>
                    );
                })}
            </ul>
            <PhotoCredits en={en} testId="home-wants-credits" credits={credits} />
        </section>
    );
}

function RowLink({ card }: { card: ShelfCard }) {
    const body = (
        <>
            <span className="relative flex-shrink-0 overflow-hidden rounded-lg bg-surface-2" style={{ width: 44, height: 44 }}>
                <CardImage card={card} sizes="44px" />
            </span>
            <span className="flex-1 min-w-0 flex flex-col">
                <span className="font-serif font-bold text-white truncate" style={{ fontSize: "15px", lineHeight: "20px" }}>{card.name}</span>
                {card.note && <span className="text-text-3 truncate" style={{ fontSize: "12px", lineHeight: "16px" }}>{card.note}</span>}
            </span>
            {card.href && <ChevronRightIcon aria-hidden="true" className="flex-shrink-0 text-text-3" style={{ width: 14, height: 14, strokeWidth: 2 }} />}
        </>
    );
    const cls = "flex items-center gap-3 rounded-lg py-1.5";
    return card.href
        ? <Link href={card.href} prefetch={false} className={`${cls} hover:bg-white/5 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent`} style={{ minHeight: 56, touchAction: "manipulation" }}>{body}</Link>
        : <span className={cls} style={{ minHeight: 56 }}>{body}</span>;
}
