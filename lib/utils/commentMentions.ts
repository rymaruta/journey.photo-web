/**
 * コメントの本文を、呼んだ人（`@名前`）とそれ以外に分ける（2026-12-14・journey.photo-ios#901）。
 *
 * 本文の `@名前` は書いた人のアプリが入れ、誰を呼んだかはサーバーが `mentions` に持つ
 * （`api-user/src/comments.ts`）。名前が本文の `@名前` と一致する所だけをリンクにする。
 * 退会した人（`deleted`）と、サーバーが落とした人（`mentions` に無い）は、ふつうの文のまま。
 * 長い名前から先に当てる（「そら」と「そらまめ」が両方いるとき、「@そらまめ」を「@そら」+「まめ」に割らない）
 */
export type CommentMentionRef = { uid: string; name: string; deleted?: boolean };
export type MentionSegment = { text: string; uid?: string };

export function splitMentions(text: string, mentions: readonly CommentMentionRef[] | undefined): MentionSegment[] {
    const live = (mentions ?? [])
        .filter((m) => !m.deleted && typeof m.name === "string" && m.name !== "" && typeof m.uid === "string")
        .sort((a, b) => b.name.length - a.name.length);
    if (live.length === 0 || !text.includes("@")) return [{ text }];
    const out: MentionSegment[] = [];
    let plain = "";
    let i = 0;
    while (i < text.length) {
        const hit = text[i] === "@" ? live.find((m) => text.startsWith(m.name, i + 1)) : undefined;
        if (hit) {
            if (plain) out.push({ text: plain });
            plain = "";
            out.push({ text: `@${hit.name}`, uid: hit.uid });
            i += hit.name.length + 1;
        } else {
            plain += text[i];
            i += 1;
        }
    }
    if (plain) out.push({ text: plain });
    return out;
}
