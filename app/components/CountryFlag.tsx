"use client";

import React from "react";
import { flagSrc } from "@/lib/utils/countryFlag";

/**
 * 国旗（4:3）。**飾り**（`alt=""`）——国の名前はいつも隣の文字が言う。黒地で見えるように細い縁を付け、角を少し丸める。
 * 大きさを先に取るので、読み込んでも表示が跳ねない。読めなければ場所ごと出さない（壊れた画像の印を見せない）。
 * `eager` は最初の画面の見出しの1枚だけ
 */
export default function CountryFlag({ code, width, eager = false, className = "" }: { code: string; width: number; eager?: boolean; className?: string }) {
    const [failed, setFailed] = React.useState(false);
    const height = (width * 3) / 4;
    if (failed) return null;
    return (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={flagSrc(code)} alt="" width={width} height={height} loading={eager ? undefined : "lazy"} decoding="async"
             onError={() => setFailed(true)}
             // 水和の前に読み損ねた分は `onError` が届かない（`SpotPhoto` の注記）
             ref={(img) => { if (img?.complete && img.naturalWidth === 0 && img.src) { const p = new Image(); p.onerror = () => setFailed(true); p.src = img.src; } }}
             className={`shrink-0 bg-surface-2 ring-1 ring-white/20 object-cover ${className}`}
             style={{ width, height, borderRadius: Math.round(width / 9) }} />
    );
}
