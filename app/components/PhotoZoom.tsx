"use client";

import React, { useEffect, useLayoutEffect, useRef } from "react";
import {
    SOURCE_ATTR,
    arriveAtPhotoPage,
    holdPhotoZoomReturn,
    photoZoomTargetProps,
    rememberPressedSource,
    returnToSource,
} from "@/lib/utils/photoZoom";

/**
 * 写真を開く動きの部品（仕組みと理由は `lib/utils/photoZoom.ts`）。
 *
 * - `PhotoZoomSource` … 格子の札の写真を包む
 * - `PhotoZoomTarget` … 写真の頁の大きい写真を包む（その場で開く窓は `photoZoomTargetProps` の印だけ）
 *
 * どちらも**写真の箱を1枚の `div` で包むだけ**で、絵・リンク・押したときの動きは呼ぶ側のまま。
 * 名前（`view-transition-name`）は動きの間だけ付く。画像の保存やダウンロードの道は足さない（他人の写真はその人のもの）。
 */

function stillOnPhotoPage(photoId: string): boolean {
    let path = window.location.pathname;
    try { path = decodeURIComponent(path); } catch { /* 壊れた URL はそのまま比べる */ }
    return path.replace(/\/+$/, "").endsWith(`/photo/${photoId}`);
}

/** 押した札を覚える聞き手は document に1つだけ（札ごとに付けない） */
let listening = 0;
function usePressListener(): void {
    useEffect(() => {
        if (listening++ === 0) document.addEventListener("click", rememberPressedSource, true);
        return () => {
            if (--listening === 0) document.removeEventListener("click", rememberPressedSource, true);
        };
    }, []);
}

/**
 * 格子の札の写真の箱。親（`position: relative` で写真の形の箱）いっぱいに敷き、角の丸みは親から受け継ぐ。
 */
export function PhotoZoomSource({ photoId, children }: { photoId: string; children: React.ReactNode }) {
    const ref = useRef<HTMLDivElement>(null);
    usePressListener();
    // 写真の頁から戻るで帰ってきた（札が描き直された描画の中）。押した札なら、頁の写真の写しからここへ縮める
    useLayoutEffect(() => {
        if (ref.current) returnToSource(photoId, ref.current);
    }, [photoId]);
    return (
        <div
            ref={ref}
            {...{ [SOURCE_ATTR]: photoId }}
            className="absolute inset-0 overflow-hidden"
            style={{ borderRadius: "inherit" }}
        >
            {children}
        </div>
    );
}

/**
 * 写真の頁の大きい写真の箱。格子で押した札から、ここへ広がる。戻るで離れるときは、ここから札へ縮む。
 */
export function PhotoZoomTarget({ photoId, children }: { photoId: string; children: React.ReactNode }) {
    const ref = useRef<HTMLDivElement>(null);
    useLayoutEffect(() => {
        const el = ref.current;
        if (el) arriveAtPhotoPage(photoId, el);
        // 戻るで離れるとき、消える直前の写真の位置と絵を預ける。layout の片付けは DOM が外される前に呼ばれるので、
        // まだ位置を測れる。戻るでは道が先に替わっている。Link で頁を移るときは、描いたあとに道が替わる（Next）ので、
        // ここではまだこの写真の頁＝預けない。頁の中の戻る（全画面の窓を閉じる）も、この写真の頁のまま＝預けない
        return () => {
            if (el && !stillOnPhotoPage(photoId)) holdPhotoZoomReturn(photoId, el);
        };
    }, [photoId]);
    return (
        <div ref={ref} {...photoZoomTargetProps(photoId)}>
            {children}
        </div>
    );
}
