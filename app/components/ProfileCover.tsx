"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { publicImageUrl } from "@/lib/utils/seo";

const CLOUDFRONT_URL = process.env.NEXT_PUBLIC_CLOUDFRONT_URL ?? "";

/**
 * 帯の形。スマホは端から端の高さ 200（iOS と同じ。下の縁に顔が 44 重なる）、PC は右の列の幅で 3:1・角 14。
 * 字とボタンは重ねない
 */
export const COVER_BAND = "h-[200px] lg:h-auto lg:aspect-[3/1] lg:rounded-xl";
/** カバーが無いときの額縁（顔を重ねないので低い） */
const FRAME_BAND = "h-[112px] lg:h-auto lg:aspect-[3/1]";

/**
 * カバー写真の置き場（`profiles/<uid>/cover`・`api-user/src/profile.ts`）。**固定キーで中身が
 * 差し替わる**のでサーバーもアップロードも `no-store`（`public/sw.js` も控えない）。
 * サイトのドメインで組み立てる（`publicImageUrl`・アイコンの `UserAvatar` と同じ）
 */
export function profileCoverUrl(userId: string, cacheBust?: string | number): string {
    if (!CLOUDFRONT_URL || !userId) return "";
    return publicImageUrl(`${CLOUDFRONT_URL}/profiles/${encodeURIComponent(userId)}/cover${cacheBust !== undefined ? `?v=${cacheBust}` : ""}`);
}

/**
 * プロフィールの上に敷くカバー写真（板 05c・31・iOS の `ProfileCover`・2026-10-11 owner）。
 *
 * **設定していない人には帯を出さない**（板 05d・MyPageNoCover）。`profiles/<uid>/cover` は
 * 無ければ読み込みに失敗するので、**出せたときだけ**帯を広げる。灰色の空き地や壊れた写真の記号は
 * 写真が主役の画面で場所を取るだけになる。読み込み中も高さ 0（無い人で見出しが跳ねない）。
 *
 * 出せたかどうかは `onLoaded` で返す（本人の頁で、無いときだけ額縁を出すため）。
 *
 * ⚠️ **カバーが無い人のページは、開くたびに `profiles/<uid>/cover` へ1本要求して 4xx を受ける。**
 * 有無はプロフィールの応答に載っていないので、聞いてみるしかない（iOS も同じ）。直すには
 * サーバーが「カバーあり」の印を返す必要がある＝今回はやらない（2026-10-11 判断）。
 *
 * **React より先に失敗が終わっていた画像は `onError` が拾えない**（`UserAvatar` の注記と同じ）。
 * 静的HTMLに焼かれるページでは、付いた時点の `complete` も見る。
 */
export default function ProfileCover({ userId, onLoaded, className = "" }: {
    userId: string;
    onLoaded?: (loaded: boolean) => void;
    className?: string;
}) {
    const [state, setState] = useState<"loading" | "loaded" | "none">("loading");
    const url = profileCoverUrl(userId);

    // 親が毎回新しい関数を渡しても、画像の ref を張り直さない（張り直すたびに知らせが飛ぶ）
    const onLoadedRef = useRef(onLoaded);
    useEffect(() => { onLoadedRef.current = onLoaded; }, [onLoaded]);
    const settle = useCallback((ok: boolean) => {
        setState(ok ? "loaded" : "none");
        onLoadedRef.current?.(ok);
    }, []);

    const attach = useCallback((img: HTMLImageElement | null) => {
        if (!img || !img.complete) return;
        settle(img.naturalWidth > 0);
    }, [settle]);

    if (!url || state === "none") return null;
    return (
        <div
            aria-hidden="true"
            data-testid="profile-cover"
            data-state={state}
            className={`relative overflow-hidden ${state === "loaded" ? COVER_BAND : "h-0"} ${className}`}
        >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
                ref={attach}
                src={url}
                alt=""
                className="absolute inset-0 w-full h-full object-cover"
                onLoad={() => settle(true)}
                onError={() => settle(false)}
            />
        </div>
    );
}

/**
 * カバーが**無いと確かめられた**か（#304・2026-10-18 見直し）。絵を読めなかっただけでは決めない——HEAD が
 * 404（無い。S3 の OAC が返す 403 は CDN が 404 のページに振り替える）を返したときだけ true。
 * 403 などそれ以外・圏外は「分からない」で false（額縁を出さない）。403 は配り方の変化かもしれないので警告に残す
 * （iOS の `ProfileImageFromPhoto.existence` と同じ読み方）
 */
export async function coverIsMissing(url: string): Promise<boolean> {
    if (!url) return false;
    try {
        const res = await fetch(url, { method: "HEAD", cache: "no-store" });
        if (res.status === 404) return true;
        if (res.status >= 300) console.warn(`coverIsMissing: HEAD ${res.status}`);
        return false;
    } catch {
        return false;
    }
}

/**
 * カバーが無いときの**自分のページだけ**の額縁（#304・板 52 MyPageCoverFrame・2026-10-18）。
 *
 * カバーの帯と同じ場所に真鍮の細い縁（黒地の上なので真鍮）と「ここにあなたの1枚」。灰色の塗りは置かない・責める言い方をしない。
 * 押すとプロフィールの編集のカバーの候補へ。**ほかの人のページには出さない**（黒のまま・板 31）——
 * 出すかどうかは呼び出し側（本人で、カバーが無いと分かったとき）が決める
 */
export function CoverFrame({ href, locale }: { href: string; locale: string }) {
    const en = locale === "en";
    return (
        <Link
            href={href}
            prefetch={false}
            data-testid="cover-frame"
            aria-label={en ? "Choose a cover. Your photo goes here" : "カバーを選ぶ。ここにあなたの1枚"}
            className={`flex flex-col items-center justify-center gap-1 lg:gap-2 rounded-xl border border-accent/80 text-accent no-underline focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent ${FRAME_BAND}`}
        >
            <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <rect x="3" y="5" width="18" height="14" rx="2" /><circle cx="9" cy="10" r="1.6" /><path d="m21 16-5-5-8 8" />
            </svg>
            <span className="font-serif text-[17px] font-bold">{en ? "Your photo goes here" : "ここにあなたの1枚"}</span>
            <span className="text-xs text-white/60">{en ? "Tap to choose from your photos" : "押すと、あなたの写真から選べます"}</span>
        </Link>
    );
}
