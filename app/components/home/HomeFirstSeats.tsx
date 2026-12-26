import React from "react";
import Link from "next/link";
import type { HomeFirstSeats as Seats } from "@/lib/data/homeHero";
import { spotUploadHref } from "@/lib/utils/spotUpload";
import { track } from "@/lib/utils/analytics";
import SectionHead from "../SectionHead";
import SpotPhoto from "../SpotPhoto";
import { SectionCredits } from "../SpotPhotoParts";
import { breakable } from "../SpotList";

/** 読めない写真があっても、行の並びは変えない（地の色のまま） */
const keep = () => {};

/**
 * **最初の1枚の席**（2026-12-26 の板 Home・行の形）。利用者の写真がまだ無い、いまの季節に向く観光スポットを並べ、
 * 「最初の1枚を投稿する」で投稿の画面（その観光スポットを選んだ形・`spotUploadHref`）へつなぐ。名前は観光スポットの頁へ。
 * 写真は観光スポットの代表写真なので、利用者の写真ではないと分かるように、区画の下に出典を畳まず並べる。
 * 並びはビルドの時に決める（`homeFirstSeats`）
 */
export default function HomeFirstSeats({ seats, locale }: { seats: Seats | null; locale: "ja" | "en" }) {
    if (!seats || seats.spots.length === 0) return null;
    const en = locale === "en";
    // PC は縦に読む2列（左の列が先）
    const rows = Math.ceil(seats.spots.length / 2);
    return (
        <section aria-labelledby="home-first-seats" data-testid="home-first-seats">
            <SectionHead id="home-first-seats" eyebrow={en ? "Be the first" : "写真を募集中"} testId="home-first-seats-head" className="mb-2"
                         title={en ? "Your photo could be the first one" : "あなたの1枚が、最初の写真に"} />
            <p className="m-0 mb-1 lg:mb-2 text-text-2" style={{ fontSize: "13px", lineHeight: "18px" }}>
                {en ? `${seats.seasonEn} tourist spots that nobody has posted a photo of yet.`
                    : <>まだ誰も写真を投稿していない、<br className="sm:hidden" />{seats.seasonJa}に向く観光スポットです。</>}
            </p>
            <ul className="m-0 p-0 lg:grid lg:grid-flow-col lg:auto-cols-fr lg:grid-rows-[repeat(var(--rows),auto)] lg:gap-x-12"
                style={{ "--rows": rows, listStyle: "none" } as React.CSSProperties} data-testid="home-first-seats-list">
                {seats.spots.map((s, i) => (
                    <li key={s.slug} data-slug={s.slug}
                        className={`m-0 flex items-center gap-3 py-2 min-w-0 border-line border-b last:border-b-0 ${i === rows - 1 ? "lg:border-b-0" : ""}`}>
                        <span aria-hidden="true" className="relative flex-shrink-0 overflow-hidden rounded-lg bg-surface-4" style={{ width: 56, height: 56 }}>
                            <SpotPhoto src={s.src} sizes="56px" cell={1} onFail={keep} />
                        </span>
                        <Link href={`/spots/${s.slug}`} prefetch={false}
                              className="flex-1 min-w-0 flex flex-col justify-center text-white no-underline hover:underline rounded focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent"
                              style={{ minHeight: 44 }}>
                            <span className="font-serif font-bold wrap-anywhere" style={{ fontSize: "17px", lineHeight: "24px" }}>{breakable(s.name)}</span>
                            <span className="text-text-3" style={{ fontSize: "12px", lineHeight: "16px" }}>{s.region.split(/\s+/)[0] ?? s.region}</span>
                        </Link>
                        <Link href={spotUploadHref(s.slug)} prefetch={false} data-testid="home-first-seat-post"
                              onClick={() => track("first_photo_tap", { placement: "home" })}
                              aria-label={en ? `Post the first photo of ${s.name}` : `${s.name}の最初の1枚を投稿する`}
                              className="flex-shrink-0 inline-flex items-center text-accent hover:text-accent-strong font-semibold no-underline whitespace-nowrap rounded focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent"
                              style={{ minHeight: 44, fontSize: "13px", lineHeight: "18px", touchAction: "manipulation" }}>
                            {en ? "Post the first photo" : "最初の1枚を投稿する"}
                        </Link>
                    </li>
                ))}
            </ul>
            <SectionCredits testId="home-first-seat-credits" items={seats.spots.flatMap((s) => (s.credit ? [{ key: s.slug, name: s.name, credit: s.credit }] : []))} />
        </section>
    );
}
