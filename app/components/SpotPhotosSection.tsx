"use client";

import React from "react";
import Link from "next/link";
import type { Locale, Photo } from "@/lib/data/photos";
import type { PhotoCreator } from "@/lib/utils/photoCreators";
import { ROUTES } from "@/lib/routes";
import GalleryGrid from "./GalleryGrid";
import SpotPostJoin from "./SpotPostJoin";

/**
 * **観光スポットの頁の「みんなの写真」**（`SpotGuideClient` から分けた・2026-12-02）。
 *
 * **ここだけが利用者の投稿に触れる節。** 0枚でも頁のほかの所は完成している。
 *
 * 2026-12-02 判断（owner「Web の観光スポットの頁は推奨で」・案の模型の「4 Web の観光スポットの頁」）:
 * **説明（summary）のすぐ下に置く。** 写真の数によらず同じ場所（以前は、写真がある場所は本文の前、0枚の場所は
 * 「魅力」の節のあと、と2か所に割れていた）。見出しは眉の形の「みんなの写真」で、写真があれば数を添える。
 * 0枚のときは「まだ写真がありません」と「最初の1枚を載せる」の1行（以前は大きな誘いの札）。
 *
 * - みんなの写真は**開くだけ**（`GalleryGrid`。保存・ダウンロードの道は作らない・CLAUDE.md「他人の写真は、その人のもの」）
 * - 未ログインの人には Apple・Google ですぐ登録する形（2026-11-29 判断・`SpotPostJoin`）。0枚の1行は、押したときに段を開く
 *   （読み込みのあとに行を差し替えない・2026-12-02）
 * - 投稿から戻ってきた（`?posted=1`）ときは、この一覧が建てたときの写真だと断る（並んだとは言わない）
 */
export default function SpotPhotosSection({ photos, creators, autoNote, uploadHref, justPosted, locale }: {
    photos: Photo[];
    creators: PhotoCreator[];
    /** 自動で結んだ写真を含むか（2026-10-31 journey.photo-ios#425） */
    autoNote: boolean;
    uploadHref: string;
    justPosted: boolean;
    locale: Locale;
}) {
    const isJa = locale !== "en";
    return (
        <section className="pt-6" aria-labelledby="spot-photos" data-testid="spot-photos">
            {/* 眉の形の見出し（模型の「みんなの写真」・真鍮の字と右へ消える線）。数は灰の小さい字で添える */}
            <h2 id="spot-photos" className="m-0 mb-3 eyebrow eyebrow-line text-accent">
                {isJa ? "みんなの写真" : "Photos from the community"}
                {photos.length > 0 && (
                    <span className="font-sans font-normal normal-case text-text-2" style={{ fontSize: "13px", letterSpacing: 0 }}
                          data-testid="spot-photos-count">
                        {isJa ? `${photos.length}枚` : `${photos.length}`}
                    </span>
                )}
            </h2>
            {justPosted && (
                <p role="status" className="m-0 mb-3 rounded-xl bg-surface ring-1 ring-line px-4 py-3 text-white/80"
                   style={{ fontSize: "13px", lineHeight: "20px" }} data-testid="spot-posted-note">
                    {isJa
                        ? "投稿しました。この一覧に並ぶのは、サイトの更新が終わってからです。"
                        : "Posted. It will appear here after the site is updated."}
                </p>
            )}
            {photos.length > 0 ? (
                <>
                    {autoNote && (
                        <p className="m-0 mb-3 text-white/60" style={{ fontSize: "13px", lineHeight: "20px" }} data-testid="spot-auto-note">
                            {isJa
                                ? "撮影地の名前と位置から自動で結んだ写真を含みます。"
                                : "Includes photos linked automatically by place name and location."}
                        </p>
                    )}
                    <GalleryGrid photos={photos} locale={locale} sizes="(min-width:1024px) 300px, 50vw"
                                 columnsClassName="grid-cols-2 sm:grid-cols-3" />
                    {/* 写真を載せた人（2026-11-11 判断 journey.photo-ios#525）。黒地の上のリンクなので真鍮＋下線。当たり 44px */}
                    {creators.length > 0 && (
                        <div className="mt-2 flex flex-wrap items-center gap-x-3 text-white/60" style={{ fontSize: "13px", lineHeight: "20px" }}
                             data-testid="spot-photo-creators">
                            <span>{isJa ? "写真を載せた人" : "Photos by"}</span>
                            {creators.map((c) => (
                                <Link key={c.id} href={ROUTES.USER_PROFILE(c.id)} prefetch={false}
                                      className="inline-flex items-center min-h-11 text-accent underline underline-offset-2 focus:outline-none focus-visible:ring-2 focus-visible:ring-accent rounded">
                                    {c.name}
                                </Link>
                            ))}
                        </div>
                    )}
                    {/* 写真がある場所にも載せる入口を置く（0枚のときだけだと、2枚目以降が結ばれない） */}
                    <div className="mt-3 text-center">
                        <SpotPostJoin uploadHref={uploadHref} isJa={isJa}>
                            <Link href={uploadHref} prefetch={false}
                                  className="inline-flex items-center rounded-full ring-1 ring-line text-white hover:bg-surface-2 focus:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                                  style={{ fontSize: "14px", padding: "10px 18px", minHeight: "44px" }}>
                                {isJa ? "ここで撮った写真を載せる" : "Share a photo"}
                            </Link>
                        </SpotPostJoin>
                    </div>
                </>
            ) : (
                <div data-testid="spot-photos-invite">
                    {/* いつも1行の形（未ログインの人の Apple・Google の段は、押したときに行の下へ開く・`SpotPostJoin` の `lead`）。
                        ボタンは見た目 36・当たり 44（板の「行の中の小ボタン」）。白 10% の地 */}
                    <SpotPostJoin uploadHref={uploadHref} isJa={isJa}
                                  lead={<p className="m-0 text-text-2" style={{ fontSize: "13px", lineHeight: "20px" }}>{isJa ? "まだ写真がありません" : "No photos yet"}</p>}>
                        <Link href={uploadHref} prefetch={false} data-testid="spot-photos-first"
                              className="relative inline-flex items-center h-9 px-4 rounded-full bg-white/10 text-white font-semibold hover:bg-white/15 before:absolute before:inset-x-0 before:-inset-y-1 before:content-[''] focus:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                              style={{ fontSize: "13px", lineHeight: "18px", touchAction: "manipulation" }}>
                            {isJa ? "最初の1枚を載せる" : "Share the first photo"}
                        </Link>
                    </SpotPostJoin>
                </div>
            )}
        </section>
    );
}
