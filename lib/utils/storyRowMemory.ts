/**
 * 前に読めたとき、ホームの列にストーリーがあったか（iOS の `StoryRowMemory` と同じ）。
 * 読み込み中に輪の高さを先に取るか、低い1行のままにするかを決める——毎回どちらかに決め打つと、読み終えた所で下の写真が動く
 */
const key = (userId: string) => `stories.row.hadRings:${userId}`;

export function hadStoryRings(userId: string | null | undefined): boolean {
    if (!userId) return false;
    try { return localStorage.getItem(key(userId)) === "1"; } catch { return false; }
}

export function rememberStoryRings(userId: string | null | undefined, had: boolean): void {
    if (!userId) return;
    try { if (had) localStorage.setItem(key(userId), "1"); else localStorage.removeItem(key(userId)); } catch { /* 覚えられなくても出せる */ }
}
