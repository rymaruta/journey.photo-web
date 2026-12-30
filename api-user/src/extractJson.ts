/** AI の文から最初の JSON の塊を読む（`tripAi.ts`・`photoPlaceAi.ts`） */
export function extractJson(text: string): unknown {
    const m = /\{[\s\S]*\}/.exec(text);
    if (!m) return null;
    try { return JSON.parse(m[0]); } catch { return null; }
}
