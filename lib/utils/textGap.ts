/**
 * 画面の文の区切り（2026-12-02 判断・owner「言葉を揃えるをしよう」）。
 *
 * **「・」「·」で区切らない**（owner の好み 2026-11-12）。名前と数・日付・種類を並べるときは、余白で区切る。
 * 余白は iOS と同じ en space（U+2002・`PhotoMetaLine.separator` と `L("…\u{2002}…")`）。
 * 文の中で物を並べるときは「、」、2つで1つのもの（「九州と沖縄」「国と地域」）は「と」でつなぐ。
 */
export const GAP = " ";

/** 空の項目を落として、余白で並べる（「2日間 2枚」） */
export function spaced(parts: ReadonlyArray<string | null | undefined | false>): string {
    return parts.filter((p): p is string => typeof p === "string" && p.length > 0).join(GAP);
}

/** 文の中で並べる（日本語は「、」・英語は「, 」） */
export function listed(parts: ReadonlyArray<string>, isJa = true): string {
    return parts.join(isJa ? "、" : ", ");
}
