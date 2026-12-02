import React from "react";
import Link from "next/link";
import { ROUTES } from "@/lib/routes";
import type { HomePlaceCard } from "@/lib/data/homePlaceTiles";
import SectionHead from "../SectionHead";
import { PhotoCredits, RailHead } from "../SpotsEntry";

/**
 * **場所から探す**（ホームの場所の札・札 journey.photo-ios#796・2026-12-02 owner「ホームの案いいね！」）。
 *
 * 6つの県の札を 3 列 × 2 段（PC の右の柱も同じ 3 列）。押すとその県の観光スポットの一覧（1回）。
 * 札に無い県は見出しの右の「すべての県」から（`/spots`。地方を9つに分ける直しは別の担当がアプリの探すと一緒にする）。
 *
 * 形は案の模型（`.p-tiles`）: 写真 1:1（角 14）、下を暗くして明朝の太字 17 の県名と 12 の件数。写真の上なので字は白だけ。
 * 写真は台帳（`lib/data/homePlaceTiles.ts`）の作例で、利用者の写真は使わない。作者とライセンスは札の下の「写真の出典」に畳む。
 *
 * 札は前の写真の並びより下にあるので、写真は後から読む（`loading="lazy"`）。高さは比で先に取る（読み込みのあとに飛ばない）
 */
export default function PlaceTiles({ cards, locale, layout = "grid" }: {
    cards: readonly HomePlaceCard[];
    locale: "ja" | "en";
    layout?: "grid" | "rail";
}) {
    if (cards.length === 0) return null;
    const en = locale === "en";
    const headingId = `home-places-${layout}`;
    const more = en ? "All prefectures" : "すべての県";
    return (
        <section aria-labelledby={headingId} data-testid={layout === "rail" ? "home-places-rail" : "home-places"}>
            {layout === "rail"
                ? <RailHead id={headingId} title={en ? "Find by place" : "場所から探す"} href={ROUTES.SPOTS} more={more} />
                : <SectionHead id={headingId} eyebrow={en ? "Places" : "場所"} title={en ? "Find by place" : "場所から探す"}
                               href={ROUTES.SPOTS} moreLabel={more} testId="home-places-head" />}
            <ul className={`m-0 p-0 grid grid-cols-3 ${layout === "rail" ? "gap-1.5" : "gap-2"}`} style={{ listStyle: "none" }}>
                {cards.map((c) => (
                    <li key={c.pref} className="m-0 p-0 min-w-0">
                        <Link href={ROUTES.SPOT_AREA(c.pref)} prefetch={false} data-testid="home-place-tile"
                              aria-label={en ? `${c.labelEn}, ${c.count} spots` : `${c.prefName} 観光スポット ${c.count}件`}
                              className="relative block overflow-hidden rounded-xl bg-surface-2 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent"
                              style={{ aspectRatio: "1 / 1", touchAction: "manipulation" }}>
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img src={c.src} alt="" loading="lazy" decoding="async" width={480} height={360}
                                 className="absolute inset-0 w-full h-full object-cover" />
                            <span aria-hidden="true" className="absolute inset-x-0 bottom-0 flex flex-col px-2.5 pb-2 pt-6"
                                  style={{ background: "linear-gradient(to bottom, rgba(0,0,0,0), rgba(0,0,0,0.78))" }}>
                                <span className="font-serif font-bold text-white truncate" style={{ fontSize: layout === "rail" ? "15px" : "17px", lineHeight: 1.25, textShadow: "0 1px 8px rgba(0,0,0,0.6)" }}>{en ? c.labelEn : c.label}</span>
                                <span className="text-white/72 tabular-nums" style={{ fontSize: "12px", lineHeight: "16px" }}>{en ? `${c.count}` : `${c.count}件`}</span>
                            </span>
                        </Link>
                    </li>
                ))}
            </ul>
            <PhotoCredits en={en} testId={`home-places-credits-${layout}`}
                          credits={cards.map((c) => ({ key: c.pref, name: en ? `${c.labelEn} (${c.spot})` : `${c.prefName}（${c.spot}）`, credit: c.credit }))} />
        </section>
    );
}
