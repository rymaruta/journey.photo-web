import React from "react";
import Link from "next/link";
import { ROUTES } from "@/lib/routes";
import type { HomePlaceCard } from "@/lib/data/homePlaceTiles";
import SectionHead from "../SectionHead";
import { PhotoCredits } from "../SpotsEntry";

/**
 * **場所から探す**（ホームの県の札・2026-12-26 の板 Home）。6 つの県。スマホは 3 列 × 2 段（正方形）、PC は横 1 段の 6 列（3:2）。
 * 押すとその県の観光スポットの一覧。札に無い県は見出しの右の「すべての県」から。県の名前と数は写真の下に出し、写真に幕を掛けない。
 *
 * 写真は台帳（`lib/data/homePlaceTiles.ts`）の観光スポットの写真で、利用者の写真は使わない。作者とライセンスは札の下の「写真の出典」に畳む。
 */
export default function PlaceTiles({ cards, locale, layout = "page" }: {
    cards: readonly HomePlaceCard[];
    locale: "ja" | "en";
    /** `column`（ログイン後の 640 の列）は PC でも 3 列のまま */
    layout?: "page" | "column";
}) {
    if (cards.length === 0) return null;
    const en = locale === "en";
    const page = layout === "page";
    return (
        <section aria-labelledby="home-places" data-testid="home-places">
            <SectionHead id="home-places" eyebrow={en ? "Tourist spots" : "観光スポット"} title={en ? "Find by place" : "場所から探す"}
                         href={ROUTES.SPOTS} moreLabel={en ? "All prefectures" : "すべての県"} className="mb-4" testId="home-places-head" />
            <ul className={`m-0 p-0 grid grid-cols-3 gap-x-2 gap-y-4 ${page ? "lg:grid-cols-6 lg:gap-4" : ""}`} style={{ listStyle: "none" }}>
                {cards.map((c) => (
                    <li key={c.pref} className="m-0 p-0 min-w-0">
                        <Link href={ROUTES.SPOT_AREA(c.pref)} prefetch={false} data-testid="home-place-tile"
                              aria-label={en ? `${c.labelEn}, ${c.count} spots` : `${c.prefName} 観光スポット ${c.count}か所`}
                              className={`flex flex-col gap-2 ${page ? "lg:gap-2.5" : ""} rounded-xl text-white no-underline focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent`}
                              style={{ touchAction: "manipulation" }}>
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img src={c.src} alt="" loading="lazy" decoding="async" width={480} height={360}
                                 className={`w-full h-auto object-cover rounded-xl bg-surface-4 aspect-square ${page ? "lg:aspect-[3/2]" : ""}`} />
                            <span className="block">
                                <span className="block font-serif font-bold wrap-anywhere" style={{ fontSize: "17px", lineHeight: "24px" }}>{en ? c.labelEn : c.label}</span>
                                <span className="block text-text-2 tabular-nums" style={{ fontSize: "13px", lineHeight: "18px" }}>{en ? `${c.count} spots` : `${c.count}か所`}</span>
                            </span>
                        </Link>
                    </li>
                ))}
            </ul>
            <PhotoCredits en={en} testId="home-places-credits"
                          credits={cards.map((c) => ({ key: c.pref, name: en ? `${c.labelEn} (${c.spot})` : `${c.prefName}（${c.spot}）`, credit: c.credit }))} />
        </section>
    );
}
