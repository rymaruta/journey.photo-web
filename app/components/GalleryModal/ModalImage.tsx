"use client";
import React, { useState } from "react";
import { ExclamationTriangleIcon } from "@heroicons/react/24/outline";
import { isImageReady } from "../../../lib/utils/imageReady";
import { dropCachedPhoto } from "../../../lib/utils/photoCache";
import { publicImageUrl } from "@/lib/utils/seo";
import type { Locale } from "@/lib/data/photos";
import { RetryButton, StateMark, StateMessage, StateTitle } from "../StateViews";

type Props = {
    src: string;
    alt: string;
    srcAvif?: string;
    focalPoint?: { x: number; y: number };
    /** 撮影地を持つ写真か（失敗の文で、出ていない撮影地を「出ています」と言わない） */
    hasPlace?: boolean;
    locale?: Locale;
};

/** 写真のモーダルの写真。待つ間は写真と同じ大きさの灰の面、読めないときは理由と「もう一度読み込む」 */
export default function ModalImage({ src, alt, srcAvif, focalPoint, hasPlace = true, locale = "ja" }: Props) {
    const [imageError, setImageError] = useState(false);
    const [imageLoading, setImageLoading] = useState(true);
    const en = locale === "en";

    if (imageError) {
        return (
            // `data-image-error`: 横に細長い写真でも案内が入るよう、写真の箱がこの印を見て高さの下限を持つ
            <div data-image-error="" className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-surface px-6 text-center lg:bg-surface-2"
                 onClick={(e) => e.stopPropagation()}>
                <StateMark icon={ExclamationTriangleIcon} tone="muted" />
                <StateTitle text={en ? "Couldn't load the photo" : "写真を読み込めませんでした"} />
                <StateMessage>{en ? `The title${hasPlace ? " and place are" : " is"} still shown here.` : <>題{hasPlace && "と撮影地"}は、<span className="lg:hidden">下に</span>そのまま出ています。</>}</StateMessage>
                <RetryButton locale={locale} onRetry={() => { setImageLoading(true); setImageError(false); }} />
            </div>
        );
    }

    return (
        <>
            {imageLoading && (
                <div role="img" aria-label={en ? "Loading photo" : "写真を読み込み中"} className="absolute inset-0 z-10 bg-surface-4" />
            )}
            {/* AVIF があれば優先、無ければ従来 src(WebP) にフォールバック */}
            <picture>
                {srcAvif && <source type="image/avif" srcSet={publicImageUrl(srcAvif)} />}
                <img
                    src={publicImageUrl(src)}
                    alt={alt}
                    // スモークが**原寸の1枚だけ**を名指しで拾うための札。
                    // ビューアには撮った人の顔も居るので、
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
