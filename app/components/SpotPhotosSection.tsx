"use client";

import React from "react";
import Link from "next/link";
import { CameraIcon, CheckCircleIcon } from "@heroicons/react/24/outline";
import type { Locale, Photo } from "@/lib/data/photos";
import type { PhotoCreator } from "@/lib/utils/photoCreators";
import { ROUTES } from "@/lib/routes";
import { BTN_FILL, BTN_LINE } from "./buttonStyles";
import GalleryGrid from "./GalleryGrid";
import { SPOT_ROWS } from "./gridSizes";
import { CARD_BOX, COLS, Head, QUIET_LINK, SOURCE_LINK } from "./SpotParts";
import SpotPostJoin from "./SpotPostJoin";

/**
 * **観光スポットの頁の「みんなの写真」**（`SpotGuideClient` から分けた・2026-12-02）。
 *
 * **ここだけが利用者の投稿に触れる節。** 0枚でも頁のほかの所は完成している。
 *
 * 置く所は `SpotGuideClient`（スマホは1枚でもあれば魅力の前、0枚なら本文のあと）。
 * 投稿の誘いは写真の右（PC）か下（スマホ）の札。0枚のときは真鍮の破線の枠に「まだ写真がありません」と
 * 塗りの「最初の1枚を投稿する」（iOS の `FirstPhoto` と同じ言葉）。
 *
 * - みんなの写真は**開くだけ**（`GalleryGrid`。保存・ダウンロードの道は作らない・CLAUDE.md「他人の写真は、その人のもの」）
 * - 未ログインの人には Apple・Google ですぐ登録する形（2026-11-29 判断・`SpotPostJoin`）。0枚の札は、押したときに段を開く
 *   （読み込みのあとに中身を差し替えない・2026-12-02）
 * - 投稿から戻ってきた（`?posted=1`）ときは、並ぶまで時間がかかると言う（並んだとは言わない）。0枚でも「まだ写真がありません」は出さない
 */
export default function SpotPhotosSection({ photos, creators, autoNote, uploadHref, justPosted, locale, locationPath = null, fill = "brass", className = "" }: {
    photos: Photo[];
    creators: PhotoCreator[];
    /** 自動で結んだ写真を含むか（2026-10-31 journey.photo-ios#425） */
    autoNote: boolean;
    uploadHref: string;
    justPosted: boolean;
    locale: Locale;
    /** 同じ場所を指す撮影地の頁（あれば） */
    locationPath?: string | null;
    /**
     * 0枚の札のボタンの塗り。写真のある頁は白、無い頁は真鍮。
     * 写真の無い頁の PC は、すぐ上に真鍮の主ボタンがあるので線にする（塗りを2つ並べない）
     */
    fill?: "white" | "brass";
    className?: string;
}) {
    const isJa = locale !== "en";
    const has = photos.length > 0;
    const postLink = (label: string, first = false, testId?: string) => (
        <Link href={uploadHref} prefetch={false} data-testid={testId}
              className={`inline-flex items-center justify-center gap-2 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent ${!first ? `${BTN_LINE} w-full hover:bg-white/5 sm:w-auto`
                  : `${BTN_FILL} text-ink focus-visible:ring-offset-2 focus-visible:ring-offset-bg ${fill === "white" ? "bg-primary" : "bg-accent-fill lg:bg-transparent lg:text-white lg:ring-1 lg:ring-inset lg:ring-line-strong"}`}`}
              style={{ touchAction: "manipulation" }}>
            <CameraIcon className="h-5 w-5 flex-shrink-0" aria-hidden />
            {label}
        </Link>
    );
    const posted = justPosted && (
        <p role="status" className={`${CARD_BOX} m-0 flex items-start gap-3 p-4 text-white text-base lg:p-5`} data-testid="spot-posted-note">
            <CheckCircleIcon className="mt-px h-5 w-5 flex-shrink-0 text-success" aria-hidden />
            <span>{isJa
                ? <>投稿しました。<br /><span className="inline-block">この一覧に並ぶまで</span><span className="inline-block">少し時間がかかります。</span></>
                : "Posted. It may take a little while to appear here."}</span>
        </p>
    );
    const invite = isJa
        ? <><span className="inline-block">撮った写真を投稿すると、</span><span className="inline-block">このページに並びます。</span></>
        : "Photos you post will appear on this page.";
    const areaLink = locationPath && (
        <Link href={locationPath} prefetch={false} className={QUIET_LINK}>
            {isJa ? "この地域の写真をまとめて見る" : "See photos from this area"} <span aria-hidden="true">›</span>
        </Link>
    );
    return (
        <section className={className} aria-labelledby="spot-photos" data-testid="spot-photos">
            <div className="max-w-[680px]">
                <Head id="spot-photos" eyebrow={isJa ? "訪れた人から" : "FROM VISITORS"} after={has && (
                    <span className="ml-2 font-sans text-sm font-normal text-text-3 tabular-nums" data-testid="spot-photos-count">
                        {isJa ? `${photos.length}枚` : `${photos.length}`}
                    </span>
                )}>{isJa ? "みんなの写真" : "Photos from the community"}</Head>
            </div>
            {has ? (
                <div className={`${COLS} lg:items-start`}>
                    <div className="min-w-0">
                        {posted && <div className="mb-4">{posted}</div>}
                        <GalleryGrid photos={photos} locale={locale} rows={SPOT_ROWS}
                                     // 頁の本文の後ろに在るので、いちばん上の写真と帯域を取り合わせない
                                     priorityCount={0} />
                        {/* 写真を載せた人（2026-11-11 判断 journey.photo-ios#525）。当たり 44px */}
                        {creators.length > 0 && (
                            <div className="mt-1 flex flex-wrap items-center gap-x-3 text-sm text-text-2" data-testid="spot-photo-creators">
                                <span>{isJa ? "写真を載せた人" : "Photos by"}</span>
                                {creators.map((c) => (
                                    <Link key={c.id} href={ROUTES.USER_PROFILE(c.id)} prefetch={false}
                                          className={`inline-flex min-h-11 items-center rounded focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent ${SOURCE_LINK}`}>
                                        {c.name}
                                    </Link>
                                ))}
                            </div>
                        )}
                        {autoNote && (
                            <p className="m-0 mt-1 text-xs text-text-3" data-testid="spot-auto-note">
                                {isJa
                                    ? "撮影地の名前と位置から自動で選んだ写真も並んでいます。"
                                    : "Includes photos linked automatically by place name and location."}
                            </p>
                        )}
                        {areaLink}
                    </div>
                    {/* 写真がある場所にも投稿の入口を置く（0枚のときだけだと、2枚目以降が結ばれない） */}
                    <div className={`${CARD_BOX} mt-6 flex flex-col justify-center px-4 pb-4 pt-4 lg:mt-0 lg:min-h-[224px] lg:px-6 lg:py-5`} data-testid="spot-photos-post">
                        <h3 className="m-0 text-white text-lg font-semibold">{isJa ? "ここで撮った写真を投稿する" : "Post a photo you took here"}</h3>
                        <SpotPostJoin uploadHref={uploadHref} isJa={isJa}>
                            <p className="m-0 mb-3 mt-1 text-sm text-text-2">{invite}</p>
                            {postLink(isJa ? "写真を投稿する" : "Post a photo")}
                        </SpotPostJoin>
                    </div>
                </div>
            ) : posted ? (
                <div className="max-w-[680px]" data-testid="spot-photos-invite">
                    {posted}
                    <div className="mt-3">{postLink(isJa ? "ここで撮った写真を投稿する" : "Post a photo you took here")}</div>
                    {areaLink}
                </div>
            ) : (
                <div className="max-w-[680px]">
                    <div className="rounded-2xl border-[1.5px] border-dashed border-accent/60 px-5 py-6" data-testid="spot-photos-invite">
                        <SpotPostJoin uploadHref={uploadHref} isJa={isJa} lead={
                            <div className="text-center">
                                <p className="m-0 font-serif text-lg font-bold text-white">{isJa ? "まだ写真がありません" : "No photos yet"}</p>
                                <p className="m-0 mt-1.5 text-sm text-text-2">{isJa
                                    ? <><span className="inline-block">あなたの1枚が、</span><span className="inline-block">この観光スポットの最初の写真になります</span></>
                                    : "Your photo will be the first one here"}</p>
                            </div>
                        }>
                            {postLink(isJa ? "最初の1枚を投稿する" : "Post the first photo", true, "spot-photos-first")}
                        </SpotPostJoin>
                    </div>
                    {areaLink}
                </div>
            )}
        </section>
    );
}
