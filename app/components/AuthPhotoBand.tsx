"use client";

import React from "react";
import PHOTOS_JSON from "../data/photos.json";
import type { Photo } from "../../lib/data/photos";
import { publicImageUrl } from "../../lib/utils/seo";

/**
 * **登録の頁の上の写真の帯とワードマーク**（iOS `SignInView.tileHeader`・`brand`・板 SignIn・2026-11-04）。
 * ログインの頁は 2026-12-26 に、字を写真に重ねない `AuthPhotoGrid` へ移した（登録の頁の見た目は owner の判断待ち）。
 *
 *     帯         高さ 235・4列×3段の公開写真を -4° 傾け、左右に 20 はみ出し上へ 30。溶けは iOS `SignInLayout.fadeStops`
 *                （上 10% → 50% で 22% → 82% で 62% → 下端で黒。写真が下まで見える）
 *     本文の頭   帯の上から 142（背の低い画面は最小 96 まで詰める・`AUTH_TOP_PAD_CLASS`）。ロゴと一文が帯の下端の 16 上で終わり、欄は帯のすぐ下から
 *
 * 2026-11-25 owner「Web のログインのロゴがアプリと比べて小さい」: iOS の 390×844（Apple と Google のボタンあり）と
 * 同じ見え方にそろえた。iOS は写真の段が「見せられる高さ − 欄の段」で、ロゴはその下端から 16 上（`headBottom`）。
 * 390×844 では写真の段が安全域の上から約 299、ロゴの上端が約 205。Web は上にサイトの見出し（64）があるので、
 * 帯を 299 − 64 = 235、ロゴの上端を 205 − 64 ≈ 142 にして、画面の上からの位置を iOS と同じにした
 *     ワードマーク 下の `AUTH_BRAND`（印 0.94em・間 0.3em・New York の太字 40・字間 -0.025em → 10 → 一文（明朝 18・白 90%））
 */

// 公開写真のみを使い、レンダーのたびに全件走査しない。
// **型は Photo[] と名指しする**（2026-11-24・journey.photo-ios#717）: staging は写真が0件のことがあり、`photos.json` が `[]` だと
// 読み込んだ型が `never[]` になって `photo.published` で next build が落ちた（他の所の `PHOTOS_JSON as Photo[]` と同じ）
const publishedPhotos = PHOTOS_JSON as Photo[];
/** 帯とログインの頁の写真（`AuthPhotoGrid`）が同じ並びを使う */
export const bandPhotos = publishedPhotos.filter((photo) => photo.published && photo.src && (!("sensitive" in photo) || photo.sensitive !== true)).slice(0, 12);

export function AuthPhotoBand() {
    // 飾りなので読み上げない
    return (
            <div aria-hidden="true" data-testid="login-photo-collage"
                 className="pointer-events-none absolute inset-x-0 top-0 z-0 h-[235px] overflow-hidden">
                <div className="absolute -inset-x-5 -top-[30px] grid grid-cols-4 gap-[3px]"
                     style={{ transform: "rotate(-4deg)" }}>
                    {bandPhotos.map((photo, index) => (
                        <div key={photo.id} className="aspect-square min-w-0 overflow-hidden bg-surface">
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img src={publicImageUrl(photo.thumbSrc || photo.src)} alt="" loading={index < 4 ? "eager" : "lazy"}
                                 fetchPriority={index === 0 ? "high" : "low"} decoding="async"
                                 className="h-full w-full object-cover" />
                        </div>
                    ))}
                </div>
                {/* iOS `SignInLayout.fadeStops`（2026-11-24 owner「写真の下の方がフェードアウトしていて少し悲しい」） */}
                <div className="absolute inset-0" style={{ background: "linear-gradient(to bottom, rgb(0 0 0 / 0.10) 0%, rgb(0 0 0 / 0.22) 50%, rgb(0 0 0 / 0.62) 82%, #000 100%)" }} />
            </div>

    );
}

/**
 * ログインと登録の頁のロゴの寸法。**ここ1か所で決める**（iOS の担当が寸法を決めたら、ここの数だけを替える）。
 *
 * 2026-11-25 owner「Web版細かいとこも修正して。今はバランス悪く見える。各アイコンとかロゴとかも」（写真: 本番 390 幅）。
 * - 印は**余白を切った絵**（`/logo-aperture-mark.png`・128px・見える絵が枠の 96%）。前は 64px の絵で周りに約 17% の透明な
 *   余白があり、枠を 0.9em にしても見える印は 0.59em で、字より小さく見え、字との間も約 18px に開いていた
 * - 印の見える大きさは字の 0.9 倍（枠 0.94em）。iOS のロゴ（2026-11-25 に枠を字の 0.94 倍・見える印を約 0.9 倍にそろえた）と同じ。
 *   絵の余白はどちらも 2% なので、枠の比もアプリと同じ 0.94
 * - 印と字の間は 0.3em（iOS の大きいロゴ 12pt／40pt）。字と一緒に縮む
 * - 縦は**印の中心を大文字の高さの真ん中に**（iOS `AppLogo` と同じ）。行の箱の中心でそろえると、J や y の下がりの分だけ
 *   印が下にずれて見えた。字の基準線に印の下端を置き、(印 − 大文字の高さ)／2 だけ下げる
 * - 字の大きさは iOS の大きいロゴと同じ 40（前は 44）。390 幅で字が右の端（余白 24 の線）の 15px 手前まで来ていた
 */
export const AUTH_BRAND = {
    /** 字の大きさの上限（px・iOS `AppLogo(.hero)` の 40） */
    wordmarkMax: 40,
    /** 印の枠の直径 ÷ 字の大きさ（見える印は枠の 96%＝字の約 0.9 倍・iOS と同じ） */
    markRatio: 0.94,
    /** 印と字の間 ÷ 字の大きさ（iOS 12／40） */
    markGapEm: 0.3,
    /** New York の太字の大文字の高さ ÷ 字の大きさ（iOS `AppLogo.capHeightRatio`） */
    capHeightRatio: 0.7,
    /**
     * ロゴ1行の幅 ÷ 字の大きさ。字は New York の太字で約 6.7em、無い所の代わり（Georgia）で約 7.0em。
     * 広い方に、印 0.94 と間 0.3 を足して 8.24
     */
    widthEm: 8.24,
    /** ロゴと一文の間（px・iOS `brand` の 10） */
    taglineGap: 10,
    /** 一文（副題）の大きさ（px・iOS と同じ明朝 18） */
    tagline: 18,
    /** 詰めた形（「行きたい」から来た登録）: 字の大きさと一文 */
    compactWordmark: 22,
    compactTagline: 13,
} as const;
/** 互換の名前（試験と模型が読む） */
export const AUTH_MARK_RATIO = AUTH_BRAND.markRatio;
export const AUTH_WORDMARK_SIZE = AUTH_BRAND.wordmarkMax;
/** 余白を切った印の絵（`scripts/icon-source/aperture.png` から作る。周りの余白は 2%） */
export const AUTH_MARK_SRC = "/logo-aperture-mark.png";

/**
 * 字の大きさ: 上限か、本文の幅（画面 − 左右 24、最大 384）に1行が収まる大きさの小さい方
 */
export function wordmarkFontSize(max: number = AUTH_BRAND.wordmarkMax): string {
    return `min(${max}px, calc(min(100vw - 48px, 384px) / ${AUTH_BRAND.widthEm}))`;
}

/** 印を下げる量（em）。印の下端を字の基準線に置いたあと、印の中心を大文字の高さの真ん中へ */
export const AUTH_MARK_DROP_EM = Number(((AUTH_BRAND.markRatio - AUTH_BRAND.capHeightRatio) / 2).toFixed(3));

/** ログインと登録の頁のロゴと一文。`compact` は「行きたい」から来た登録（写真の帯が無く、主ボタンを最初の画面に出す形） */
export function AuthBrand({ compact = false }: { compact?: boolean }) {
    // iOS `AppLogo(.hero)`・`Labels.Brand.tagline`・`SignInView.brand`（ロゴと一文の間 10・一文は明朝）
    const size = compact ? AUTH_BRAND.compactWordmark : AUTH_BRAND.wordmarkMax;
    return (
                // 詰めた形は下の札との間も詰める（#432）。ふつうの形はロゴの段と次の行の間を 16 に（行の間 12 ＋ 4・iOS `headBottom`）
                // 背の低い画面（720 以下）はロゴと一文の間を 6、下の余白を 0 に（`AUTH_STACK_CLASS`）
                <div className={`flex flex-col ${compact ? "-mb-1.5 gap-1" : "pb-1 gap-2.5 [@media(max-height:720px)]:gap-1.5 [@media(max-height:720px)]:pb-0"}`} data-testid="login-wordmark"
                    style={{ filter: "drop-shadow(0 1px 6px rgb(0 0 0 / 0.55))" }}>
                    <div className="flex items-baseline" data-testid="login-wordmark-row" style={{ fontSize: wordmarkFontSize(size), gap: `${AUTH_BRAND.markGapEm}em` }}>
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={AUTH_MARK_SRC} alt="" width={128} height={128} className="flex-none object-contain"
                            style={{ width: `${AUTH_BRAND.markRatio}em`, height: `${AUTH_BRAND.markRatio}em`, transform: `translateY(${AUTH_MARK_DROP_EM}em)` }}
                            data-testid="login-wordmark-mark" />
                        <p className="m-0 font-wordmark font-bold text-white whitespace-nowrap" style={{ fontSize: "1em", lineHeight: 1.15, letterSpacing: "-0.025em" }}>Journey Photo</p>
                    </div>
                    {/* 副題はどの幅でも出す（2026-11-25 owner「サブタイトルも消えるの嫌だ」） */}
                    <p className="m-0 font-serif text-white/90" data-testid="login-tagline"
                        style={{ fontSize: `${compact ? AUTH_BRAND.compactTagline : AUTH_BRAND.tagline}px`, lineHeight: compact ? 1.35 : 1.4 }}>写真から、次の旅が始まる。</p>
                </div>

    );
}

/**
 * ログインと登録の説明の一文を、**言葉の途中で割らずに**折り返す（2026-11-25 owner の写真: 「…投稿ができま／す。」と1字だけ次の行へ落ちていた）。
 *
 * - 「、」「。」の後ろにだけ折り返してよい所（`<wbr>`）を置き、ほかの所では割らない（`word-break: keep-all`）。
 *   `keep-all` は Safari・Chrome・Firefox のどれでも日本語に効く。Chrome だけの `word-break: auto-phrase` には頼らない
 * - 2行になるときは行の長さをそろえる（`text-wrap: balance`。Safari 17.5 以降。効かない Safari でも、上の2つで言葉の途中では割れない）
 * - 1つの区切りが幅に入りきらない狭い画面だけ、その中で割る（`overflow-wrap: anywhere`。横にはみ出させない）
 * 文は変えない（読み上げも同じ文）
 */
export const AUTH_PHRASE_CLASS = "[word-break:keep-all] [overflow-wrap:anywhere] [text-wrap:balance]";

export function phraseBreaks(text: string): React.ReactNode[] {
    // 「、」「。」までを1つの区切りにする（後ろ読みの正規表現は古い Safari で使えないので、自分で切る）
    const parts: string[] = [];
    let cur = "";
    for (const ch of text) {
        cur += ch;
        if (ch === "、" || ch === "。") { parts.push(cur); cur = ""; }
    }
    if (cur) parts.push(cur);
    return parts.flatMap((part, i) => (i < parts.length - 1 ? [part, <wbr key={i} />] : [part]));
}
