/**
 * **顔の周りの、本人が選んだプロフィールの色の細い輪**（人のページの見出しの顔）。iOS の `ProfileColorRing` と対。
 *
 * 2026-11-29 判断（owner「推奨で」）: 選んだ色がユーザー検索の輪にしか出ていなかった。
 * 2026-10-15 に回るオーロラの輪（色のグラデーション）をやめたのは「輪は未見のストーリーの合図の形で、紛れる」ため。
 * 今回の輪は**回さない一色の 2px の線を、写真の縁に直に**描く（すき間・切れ目なし）。
 * ストーリーの輪は「線 → 黒いすき間 → 写真」なので、形で見分けられる。
 * iOS はストーリーの輪がある人にはストーリーの輪だけを出す（Web の人のページの顔にはストーリーの輪が無い）。
 *
 * 黒い地で見えにくい色（黒とのコントラストが部品の線 3:1 未満・iOS の `ThemeColor.isHardToSeeOnBlack`）は、
 * 色を変えずに外へ白 35% の 1px の線を添える（色を明るく寄せると、選んだ色と違って見える）
 */

/** 輪の太さ（px） */
export const PROFILE_COLOR_RING_PX = 2;
/** 見えにくい色に添える線の太さ（px）と濃さ */
export const PROFILE_COLOR_RING_OUTLINE_PX = 1;
export const PROFILE_COLOR_RING_OUTLINE_OPACITY = 0.35;
/** 黒い地で見分けられる下限（WCAG の部品の線・iOS の `TextOverlay.minContrastOnBlack`） */
export const MIN_CONTRAST_ON_BLACK = 3;

export type ProfileColorRing = {
    /** 小文字の `#rrggbb` */
    hex: string;
    /** 黒い地で見えにくい色か（外に白い線を添える） */
    outlined: boolean;
};

const HEX = /^#[0-9a-f]{6}$/;

/** WCAG の相対輝度（iOS の `BrandPalette.luminance` と同じ式） */
function luminance(hex: string): number {
    const channel = (offset: number) => {
        const v = parseInt(hex.slice(offset, offset + 2), 16) / 255;
        return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
    };
    return 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5);
}

/** 黒い地の上で見分けにくい色か（iOS の `ThemeColor.isHardToSeeOnBlack` と同じ線引き） */
export function isHardToSeeOnBlack(hex: string): boolean {
    return (luminance(hex) + 0.05) / 0.05 < MIN_CONTRAST_ON_BLACK;
}

/** 保存してある色から、出す輪の形を決める。「なし」（空・無い）と読めない値は null（輪を出さない） */
export function profileColorRing(themeColor: unknown): ProfileColorRing | null {
    if (typeof themeColor !== "string") return null;
    const hex = themeColor.trim().toLowerCase();
    if (!HEX.test(hex)) return null;
    return { hex, outlined: isHardToSeeOnBlack(hex) };
}

/** 顔に重ねる線（内側の影で、写真の縁に直に描く）。上に書いたものが手前に来る */
export function profileColorRingShadow(ring: ProfileColorRing): string {
    if (!ring.outlined) return `inset 0 0 0 ${PROFILE_COLOR_RING_PX}px ${ring.hex}`;
    const outline = `inset 0 0 0 ${PROFILE_COLOR_RING_OUTLINE_PX}px rgba(255,255,255,${PROFILE_COLOR_RING_OUTLINE_OPACITY})`;
    return `${outline}, inset 0 0 0 ${PROFILE_COLOR_RING_OUTLINE_PX + PROFILE_COLOR_RING_PX}px ${ring.hex}`;
}
