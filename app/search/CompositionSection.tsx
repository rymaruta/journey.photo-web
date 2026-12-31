// サーバー部品。線の台帳（`composition/guides.tsx`・約 14KB）をブラウザへ送らないよう、`page.tsx` で描いて渡す
import React from "react";
import Link from "next/link";
import { ROUTES } from "@/lib/routes";
import SectionHead from "../components/SectionHead";
import { Lang } from "../components/SpotList";
import { GUIDES, GuideLines, type GuideId } from "../composition/guides";

/** 札に出す構図（iOS の `SearchCompositionSection.featured`） */
const FEATURED: readonly GuideId[] = ["thirds", "diagonals", "hinomaru", "symmetry"];

/** `SpotList` の `BLEED` と同じ形（あちらはブラウザ側の部品なので、値を読めない） */
const STRIP = "-mx-4 px-4 scroll-px-4 sm:-mx-6 sm:px-6 sm:scroll-px-6 lg:mx-0 lg:px-0 lg:scroll-px-0";

/** 「構図のガイド」。線だけの見本（写真には重ねない）を横に送る。札は構図の頁でその構図を開く（`#<構図>`） */
export default function CompositionSection() {
    return (
        <section aria-labelledby="discover-composition" data-testid="discover-composition" className="min-w-0">
            <SectionHead id="discover-composition" testId="discover-section-head" className="mb-4"
                         eyebrow={<Lang ja="構図" en="Composition" />} title={<Lang ja="構図のガイド" en="Composition guides" />}
                         href={ROUTES.COMPOSITION} moreLabel={<Lang ja="すべて見る" en="See all" />} />
            <ul className={`flex items-start gap-2 lg:gap-4 overflow-x-auto no-scrollbar m-0 py-0.5 ${STRIP}`} style={{ listStyle: "none" }}>
                {FEATURED.map((id) => {
                    const g = GUIDES.find((x) => x.id === id)!;
                    return (
                        <li key={id} className="flex-none w-[120px]">
                            <Link href={`${ROUTES.COMPOSITION}#${id}`} prefetch={false} style={{ touchAction: "manipulation" }}
                                  className="block rounded-lg text-white no-underline focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent">
                                <span aria-hidden="true" className="relative block h-[160px] overflow-hidden rounded-lg bg-surface-4 ring-1 ring-inset ring-line">
                                    <GuideLines id={id} variant={0} ratio={3 / 4} rotation={0} flipped={false} opacity={0.7} label="" />
                                </span>
                                <span className="block mt-2 font-semibold" style={{ fontSize: "15px", lineHeight: "22px" }}><Lang ja={g.ja} en={g.en} /></span>
                                <span className="block text-text-2 [word-break:auto-phrase]" style={{ fontSize: "13px", lineHeight: "18px" }}><Lang ja={g.sceneJa} en={g.sceneEn} /></span>
                            </Link>
                        </li>
                    );
                })}
            </ul>
        </section>
    );
}
