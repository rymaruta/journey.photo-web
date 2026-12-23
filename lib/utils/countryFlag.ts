// lib/utils/countryFlag.ts
//
// 国の2文字 → 国旗の絵の場所（`public/flags/`・作り方は `scripts/country-flags.mjs`）。クライアントからも読むので台帳は読まない

/** SVG が重いので WebP で置いた国旗（2文字を空白で区切る） */
export const RASTER_FLAGS: ReadonlySet<string> = new Set("ar bn bo br bt eg es fj hr ir kh lk me mt mx pt rs va zw".split(" "));

export const flagSrc = (code: string): string => `/flags/${code}.${RASTER_FLAGS.has(code) ? "webp" : "svg"}`;
