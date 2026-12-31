// lib/utils/recentSearches.ts
//
// 「探す」の最近の検索（iOS の `SearchHistory`）。**この端末だけ**に、人ごとに5つまで控える。サーバーへは送らない。
// 控えるのは送った語（確定キー、「写真を見る」）だけで、打ちかけは控えない
import { storageGet, storageRemove, storageSet } from "./storage";

export const RECENT_SEARCH_MAX = 5;
const MAX_LENGTH = 60;

/** 人ごとの鍵（ログインの前は guest）。同じ端末を使う別の人に見せない */
export const recentSearchKey = (userId?: string | null) => `recent-searches:${userId || "guest"}`;

/** 同じ語とみなす形（大文字小文字、全角半角、空白の揺れ） */
const same = (q: string) => q.normalize("NFKC").toLowerCase().replace(/\s+/g, " ").trim();

export function readRecentSearches(userId?: string | null): string[] {
    const raw = storageGet<unknown>(recentSearchKey(userId));
    if (!Array.isArray(raw)) return [];
    return raw.filter((v): v is string => typeof v === "string" && v.trim() !== "").slice(0, RECENT_SEARCH_MAX);
}

function save(userId: string | null | undefined, words: string[]): string[] {
    if (words.length === 0) storageRemove(recentSearchKey(userId));
    else storageSet(recentSearchKey(userId), words);
    return words;
}

/** 先頭に足す（同じ語があれば先頭へ動かす）。空と長すぎる語は控えない */
export function addRecentSearch(query: string, userId?: string | null): string[] {
    const now = readRecentSearches(userId);
    const word = query.trim();
    if (!word || word.length > MAX_LENGTH) return now;
    return save(userId, [word, ...now.filter((w) => same(w) !== same(word))].slice(0, RECENT_SEARCH_MAX));
}

export function removeRecentSearch(word: string, userId?: string | null): string[] {
    return save(userId, readRecentSearches(userId).filter((w) => same(w) !== same(word)));
}

export function clearRecentSearches(userId?: string | null): string[] { return save(userId, []); }
