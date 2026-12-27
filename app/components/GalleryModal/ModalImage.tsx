"use client";
import React, { useState } from "react";
import type { Locale } from "@/lib/data/photos";
import { isImageReady } from "../../../lib/utils/imageReady";
import { dropCachedPhoto } from "../../../lib/utils/photoCache";
import { publicImageUrl } from "@/lib/utils/seo";
import { ErrorState } from "../StateViews";

type Props = {
    src: string;
    alt: string;
    srcAvif?: string;
    focalPoint?: { x: number; y: number };
    /** 撮影地を持つ写真か（失敗の文で、出ていない撮影地を「出ています」と言わない） */
    hasPlace?: boolean;
    locale?: Locale;
};

export default function ModalImage({ src, alt, srcAvif, focalPoint, hasPlace = true, locale = "ja" }: Props) {
    const [imageError, setImageError] = useState(false);
    const [imageLoading, setImageLoading] = useState(true);
    const en = locale === "en";

    if (imageError) {
        return (
            // 2回叩きの「いいね」が、押し直しで動かないように止める
            <div data-image-error="" className="absolute inset-0 flex items-center justify-center bg-surface overflow-y-auto" onClick={(e) => e.stopPropagation()}>
                <ErrorState locale={en ? "en" : "ja"} testId="modal-image-error" className="!py-6"
                            title={en ? "Couldn't load the photo" : "写真を読み込めませんでした"}
                            message={en ? `The title${hasPlace ? " and place are" : " is"} still shown.` : <>題{hasPlace && "と撮影地"}は、<span className="lg:hidden">下に</span>そのまま出ています。</>}
                            onRetry={() => { setImageLoading(true); setImageError(false); }} />
            </div>
        );
    }

    return (
        <>
            {/* 待つ間は写真の大きさの灰色の面（回る輪は出さない） */}
            {imageLoading && <div role="img" aria-label={en ? "Loading photo" : "写真を読み込み中"} className="absolute inset-0 bg-surface-4 z-10 motion-safe:animate-pulse" />}
            {/* AVIF があれば優先、無ければ従来 src(WebP) にフォールバック */}
            <picture>
                {srcAvif && <source type="image/avif" srcSet={publicImageUrl(srcAvif)} />}
                <img
                    src={publicImageUrl(src)}
                    alt={alt}
                    // スモークが**原寸の1枚だけ**を名指しで拾うための札。
                    // ビューアにはアバターと次の写真のサムネも居るので、
                    // `img > 0` では「原寸が出ている」ことを見たことにならない
                    // （`scripts/e2e-smoke.mjs` の「ビューア: 原寸の写真が出る」）
                    data-e2e="viewer-image"
                    draggable={false}
                    onContextMenu={(e) => e.preventDefault()}
                    decoding="async"
                    fetchPriority="high"
                    className="absolute inset-0 w-full h-full object-contain select-none"
                    style={{
                        WebkitTouchCallout: "none",
                        ...(focalPoint ? { objectPosition: `${focalPoint.x * 100}% ${focalPoint.y * 100}%` } : {}),
                    }}
                    onError={(e) => { setImageError(true); setImageLoading(false); void dropCachedPhoto(e.currentTarget.currentSrc || e.currentTarget.src); }}
                    onLoad={() => setImageLoading(false)}
                    // キャッシュ済みで load を取り逃した場合の保険（imageReady.ts 参照）
                    ref={(img) => { if (isImageReady(img)) setImageLoading(false); }}
                />
            </picture>
        </>
    );
}
