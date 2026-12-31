/** コメント欄が空のときに出す「ひとことの候補」（iOS の `CommentSuggestions`）。文と並びは iOS と同じ */
const PHRASES = {
    ja: ["行ってみたいです", "どこから撮りましたか？", "何時ごろですか？", "すてきな色です"],
    en: ["I'd love to go there", "Where did you take this from?", "What time was it?", "Lovely colors"],
} as const;

export function commentSuggestions(locale: "ja" | "en"): readonly string[] {
    return PHRASES[locale];
}

/** 出すのは人の写真で、欄が空で、返信中でないときだけ */
export function showsCommentSuggestions(p: { text: string; isMine: boolean; replying: boolean }): boolean {
    return !p.isMine && !p.replying && !p.text.trim();
}
