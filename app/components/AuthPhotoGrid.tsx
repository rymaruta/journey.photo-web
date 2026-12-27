import React from "react";
import Thumb from "./Thumb";
import { bandPhotos } from "./AuthPhotoBand";

/**
 * **ログインの頁の写真**（板 Auth_login_sp / _pc・2026-12-26）。正方形のまま傾けずに並べ、字は写真の下に置く。
 *
 *     スマホ  端から端まで4列。2段の8枚。`rows={1}`（案内の帯、パスワードの決め直し）と背の低い画面は1段の4枚
 *     PC      左の列に3段の12枚
 *
 * 飾りなので読み上げない。`pictures={false}` は枠だけ（ログインを確かめる前と、JavaScript が動く前の HTML）
 */
export default function AuthPhotoGrid({ rows = 2, pictures = true }: { rows?: 1 | 2; pictures?: boolean }) {
    const second = rows === 1
        ? "hidden lg:block"
        : "sm:max-lg:hidden max-lg:[@media(max-height:720px)]:hidden";
    return (
        <div aria-hidden="true" data-testid="login-photo-collage" className="grid grid-cols-4 gap-1">
            {Array.from({ length: 12 }, (_, i) => {
                const photo = pictures ? bandPhotos[i] : undefined;
                return (
                    // 画面の端に付く角は丸めない
                    <div key={i} className={`relative aspect-square min-w-0 overflow-hidden rounded-md bg-surface-4 ${i % 4 === 0 ? "max-lg:rounded-l-none" : ""} ${i % 4 === 3 ? "max-lg:rounded-r-none" : ""} ${i >= 8 ? "hidden lg:block" : i >= 4 ? second : ""}`}>
                        {photo && (
                            <Thumb photo={photo} alt="" sizes="(min-width: 1024px) 160px, 25vw" cellAspect={1}
                                   priority={i < 4} highPriority={i === 0} />
                        )}
                    </div>
                );
            })}
        </div>
    );
}
