/**
 * **顔の周りの、本人が選んだプロフィールの色の細い輪**（人のページの見出しの顔・ユーザー検索の顔）。iOS の `ProfileColorRing` と対。
 *
 * 2026-11-29 判断（owner「推奨で」）: 選んだ色がユーザー検索の輪にしか出ていなかった。
 * 2026-10-15 に回るオーロラの輪（色のグラデーション）をやめたのは「輪は未見のストーリーの合図の形で、紛れる」ため。
 * 今回の輪は**回さない一色の 2px の線を、写真の縁に直に**描く（すき間・切れ目なし）。
 * ストーリーの輪は「線 → 黒いすき間 → 写真」なので、形で見分けられる。
 * iOS はストーリーの輪がある人にはストーリーの輪だけを出す（Web の人のページと検索の顔にはストーリーの輪が無い）。
 *
 * **黒い地で見えにくい色（黒とのコントラストが部品の線 3:1 未満・iOS の `ThemeColor.isHardToSeeOnBlack`）は出さない。**
 * 暗い線は黒いすき間に見え、「見た」のストーリーの輪（白 22% → 黒いすき間 → 写真）と同じ形になる（2026-11-29 確かめ役の指摘）
 *
 * **真鍮に近い色（`isNearBrass`）も出さない。** 72pt の顔で撮ったら、すき間の有無だけでは未見のストーリーの輪（真鍮）と
 * 見分けがつかなかった（iOS の Mac run 1946・2026-11-29）
 */

/** 輪の太さ（px・ストーリーの輪の線と同じ） */
export const PROFILE_COLOR_RING_PX = 2;
/** 黒い地で見分けられる下限（WCAG の部品の線・iOS の `TextOverlay.minContrastOnBlack`） */
export const MIN_CONTRAST_ON_BLACK = 3;

/** プロフィールの色の保存の形（サーバーの `userProfile.ts` と同じ）。合わない値は「なし」と同じに扱う */
const THEME_COLOR_RE = /^#[0-9a-f]{6}$/i;

/** プロフィールの色として読める値か（`#rrggbb`。大文字・小文字は問わない） */
export function isThemeColor(value: unknown): value is string {
    return typeof value === "string" && THEME_COLOR_RE.test(value);
}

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

/** 真鍮（未見のストーリーの輪の色・`--color-accent`） */
const BRASS = "#c9a66b";
/** 真鍮に近いとみなす見た目の差（ΔE・iOS の `ThemeColor.nearBrassDistance` と同じ） */
export const NEAR_BRASS_DISTANCE = 25;

/** sRGB → D65 の Lab */
function lab(hex: string): [number, number, number] {
    const linear = (offset: number) => {
        const v = parseInt(hex.slice(offset, offset + 2), 16) / 255;
        return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
    };
    const [r, g, b] = [linear(1), linear(3), linear(5)];
    const x = (0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.95047;
    const y = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    const z = (0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.08883;
    const f = (t: number) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
    const [fx, fy, fz] = [f(x), f(y), f(z)];
    return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)];
}

/** 2色の見た目の差（CIE76 の ΔE・iOS の `BrandPalette.colorDistance` と同じ式）。小文字の `#rrggbb` を渡す */
export function colorDistance(a: string, b: string): number {
    const [x, y] = [lab(a), lab(b)];
    return Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2]);
}

/** 真鍮に近い色か（iOS の `ThemeColor.isNearBrass` と同じ線引き） */
export function isNearBrass(hex: string): boolean {
    return colorDistance(hex, BRASS) < NEAR_BRASS_DISTANCE;
}

/**
 * 顔の周りの色の輪に出ない色か（黒い地で見えにくい色と、真鍮に近い色・iOS の `ThemeColor.isHiddenFromRing`）。
 * 「なし」・読めない値は false（輪は出ないが、一言は要らない）。編集画面の一言と輪の両方がこれを使う
 */
export function isHiddenFromRing(themeColor: unknown): boolean {
    if (typeof themeColor !== "string") return false;
    const hex = themeColor.trim().toLowerCase();
    return isThemeColor(hex) && (isHardToSeeOnBlack(hex) || isNearBrass(hex));
}

/**
 * 輪に出ない色を選んだときに、編集画面の色の欄の下に出す一言（iOS の `ThemeColor.ringHiddenNotice` と同じ文・2026-11-29）
 */
export const RING_HIDDEN_NOTICE = {
    ja: "この色は顔の周りの輪には出ません。このままでも保存できます",
    en: "This color won't show as a ring around your photo. You can still save it.",
} as const;

/**
 * 保存してある色から、輪に出す色（小文字の `#rrggbb`）を決める。
 * 「なし」（空・無い）・読めない値・黒い地で見えにくい色・真鍮に近い色は null（輪を出さない）
 */
export function profileColorRing(themeColor: unknown): string | null {
    if (typeof themeColor !== "string") return null;
    const hex = themeColor.trim().toLowerCase();
    if (!isThemeColor(hex) || isHiddenFromRing(hex)) return null;
    return hex;
}

/** 顔に重ねる線（内側の影で、写真の縁に直に描く） */
export function profileColorRingShadow(hex: string): string {
    return `inset 0 0 0 ${PROFILE_COLOR_RING_PX}px ${hex}`;
}
