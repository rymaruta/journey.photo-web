import React from "react";
import { profileColorRing, profileColorRingShadow } from "../../lib/utils/profileColorRing";

/**
 * 顔の写真に重ねる、プロフィールの色の細い輪（2026-11-29 判断・`profileColorRing`・iOS の `ProfileColorRing` と同じ形）。
 * 親は `relative rounded-full` で顔を包む。出さない色（なし・読めない値・黒い地で見えにくい色）なら何も描かない。
 * 飾りなので読み上げない（色は名前や操作を伝えない）
 */
export default function ProfileColorRing({ themeColor }: { themeColor: unknown }) {
    const hex = profileColorRing(themeColor);
    if (!hex) return null;
    return (
        <span
            aria-hidden="true"
            data-profile-color-ring={hex}
            className="pointer-events-none absolute inset-0 rounded-full"
            style={{ boxShadow: profileColorRingShadow(hex) }}
        />
    );
}
