import React from "react";
import Thumb from "./Thumb";
import { bandPhotos } from "./AuthPhotoBand";

/**
 * **ログインの頁の、PC の左の列の写真**（3段の12枚を正方形のまま並べる）。スマホの幅は登録の頁と同じ `AuthPhotoBand`。
 * どちらか片方しか見えないので、見えない側の写真を取りに行かないよう、どの絵も近づいてから読む（`Thumb` の既定）。
 * 飾りなので読み上げない。`pictures={false}` は枠だけ（ログインを確かめる前と、JavaScript が動く前の HTML）
 */
export default function AuthPhotoGrid({ pictures = true }: { pictures?: boolean }) {
    return (
        <div aria-hidden="true" data-testid="login-photo-grid" className="grid grid-cols-4 gap-1">
            {Array.from({ length: 12 }, (_, i) => {
                const photo = pictures ? bandPhotos[i] : undefined;
                return (
                    <div key={i} className="relative aspect-square min-w-0 overflow-hidden rounded-md bg-surface-4">
                        {photo && <Thumb photo={photo} alt="" sizes="(min-width: 1024px) 160px, 25vw" cellAspect={1} />}
                    </div>
                );
            })}
        </div>
    );
}
