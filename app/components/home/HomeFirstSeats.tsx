import React from "react";
import Link from "next/link";
import type { HomeFirstSeats as Seats } from "@/lib/data/homeHero";
import { spotUploadHref } from "@/lib/utils/spotUpload";
import { track } from "@/lib/utils/analytics";
import SectionHead from "../SectionHead";
import { TopicCreditLine } from "../SpotTopicLists";

/**
 * **最初の1枚の席**（2026-12-16・デザインの板 頁27 の 27c）。
 *
 * 利用者の写真がまだ無い、いまの季節に向く観光スポットを横に並べ、「最初の1枚を載せる」で投稿の画面
 * （その観光スポットを選んだ形・`spotUploadHref`）へつなぐ。写真と名前は観光スポットの頁へ。
 * 写真は台帳の代表写真（Wikimedia Commons）なので、利用者の写真ではないと分かるように、写真の下に出典を小さく出す。
 * 並びはビルドの時に決める（`homeFirstSeats`）
 */
export default function HomeFirstSeats({ seats, locale }: { seats: Seats | null; locale: "ja" | "en" }) {
    if (!seats || seats.spots.length === 0) return null;
    const en = locale === "en";
    return (
        <section aria-labelledby="home-first-seats" data-testid="home-first-seats" className="pb-7">
            <SectionHead id="home-first-seats" eyebrow={en ? "Be the first" : "写真を募集中"} testId="home-first-seats-head" className="mb-1"
                         title={en ? "Your photo could be the first one" : "あなたの1枚が、最初の写真に"} />
            <p className="m-0 mb-3 text-text-3" style={{ fontSize: "12px", lineHeight: "18px" }}>
                {en ? `${seats.seasonEn} tourist spots that nobody has posted a photo of yet.` : `まだ誰も写真を載せていない、${seats.seasonJa}に向く観光スポットです。`}
            </p>
            <ul className="-mx-4 px-4 sm:mx-0 sm:px-0 m-0 p-0 flex overflow-x-auto no-scrollbar snap-x snap-mandatory" style={{ gap: 10, listStyle: "none" }}
                data-testid="home-first-seats-list">
                {seats.spots.map((s) => {
                    const area = s.region.split(/\s+/)[0] ?? s.region;
                    return (
                        <li key={s.slug} className="m-0 p-0 shrink-0 snap-start flex flex-col" style={{ width: 160 }} data-slug={s.slug}>
                            <Link href={`/spots/${s.slug}`} prefetch={false} tabIndex={-1} aria-hidden="true"
                                  className="block overflow-hidden rounded-xl bg-surface" style={{ height: 104 }}>
                                {/* eslint-disable-next-line @next/next/no-img-element -- 台帳の写真は静的な書き出しの画像（ほかの観光スポットの札と同じ） */}
                                <img src={s.src} alt="" loading="lazy" decoding="async" width={160} height={104}
                                     className="w-full h-full object-cover" />
                            </Link>
                            <Link href={`/spots/${s.slug}`} prefetch={false}
                                  className="mt-2 font-bold text-white no-underline truncate hover:underline focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent rounded"
                                  style={{ fontSize: "14px", lineHeight: "20px" }}>
                                {s.name}
                            </Link>
                            <span className="text-text-3 truncate" style={{ fontSize: "12px", lineHeight: "16px" }}>{area}</span>
                            {s.credit && <div className="mt-1" data-testid="home-first-seat-credit"><TopicCreditLine credit={s.credit} compact /></div>}
                            <Link href={spotUploadHref(s.slug)} prefetch={false} data-testid="home-first-seat-post"
                                  onClick={() => track("first_photo_tap", { placement: "home" })}
                                  aria-label={en ? `Post the first photo of ${s.name}` : `${s.name}の最初の1枚を載せる`}
                                  className="mt-2 inline-flex items-center justify-center rounded-full border border-accent text-accent font-semibold no-underline whitespace-nowrap hover:bg-accent/10 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent"
                                  style={{ minHeight: 44, fontSize: "13px", lineHeight: "18px", padding: "0 12px", touchAction: "manipulation" }}>
                                {en ? "Post the first photo" : "最初の1枚を載せる"}
                            </Link>
                        </li>
                    );
                })}
            </ul>
        </section>
    );
}
