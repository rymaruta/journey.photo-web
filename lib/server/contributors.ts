// lib/server/contributors.ts
//
// **写真を載せた人の一覧**（2026-12-25 owner「/users/search の行き止まり解消。投稿者一覧（投稿数順）と最近の投稿者を
// デフォルト表示する」）。ビルドの時に、公開の写真（`loadAllPhotos`）だけから数える。
import type { Photo } from "@/lib/data/photos";
import PROFILES from "@/app/data/profiles.json";
import { isSearchHidden } from "@/lib/utils/searchHidden";
import { safeUsername } from "@/lib/utils/profileTitle";

export type Contributor = {
    userId: string;
    displayName?: string;
    username?: string;
    /** 公開している写真の数（プロフィールの頁の数と同じ数え方） */
    photoCount: number;
    /** 最後に載せた時刻（ISO）。分からなければ空 */
    lastPostedAt: string;
};

/** 一覧に並べる上限。静的な HTML に入るので、人が増えても重くしない */
export const CONTRIBUTORS_MAX = 50;
export const RECENT_CONTRIBUTORS_MAX = 8;

/**
 * 写真の多い順（同じ数なら最近載せた人が先）。
 *
 * - 名前もユーザー名も無い人は並べない（「ユーザー」を並べない・`photoCreators` と同じ）
 * - **「検索エンジンにプロフィールを表示しない」を選んだ人は並べない**（同上）。名前で探せば今までどおり見つかる
 */
export function contributorsOf(
    photos: readonly Photo[],
    { hidden = isSearchHidden, usernames = PROFILES as Record<string, { username?: string }> }:
        { hidden?: (userId: string) => boolean; usernames?: Record<string, { username?: string }> } = {},
): Contributor[] {
    const by = new Map<string, { photoCount: number; lastPostedAt: string; displayName?: string; namedAt: string }>();
    for (const p of photos) {
        if (!p.userId || p.published === false) continue;
        const at = p.createdAt ?? "";
        const cur = by.get(p.userId) ?? { photoCount: 0, lastPostedAt: "", namedAt: "" };
        cur.photoCount++;
        if (at > cur.lastPostedAt) cur.lastPostedAt = at;
        // 名前は写真ごとに控えてあるので、いちばん新しい写真のものを使う（名前を変えた人）
        const name = p.displayName?.trim();
        if (name && (!cur.displayName || at > cur.namedAt)) { cur.displayName = name; cur.namedAt = at; }
        by.set(p.userId, cur);
    }
    return [...by.entries()]
        .filter(([userId]) => !hidden(userId))
        .map(([userId, { photoCount, lastPostedAt, displayName }]) => {
            const username = safeUsername(usernames[userId]?.username);
            return { userId, photoCount, lastPostedAt, ...(displayName ? { displayName } : {}), ...(username ? { username } : {}) };
        })
        .filter((c) => c.displayName || c.username)
        .sort((a, b) => b.photoCount - a.photoCount || byLatest(a, b));
}

const byLatest = (a: Contributor, b: Contributor) =>
    a.lastPostedAt === b.lastPostedAt ? (a.userId < b.userId ? -1 : 1) : a.lastPostedAt < b.lastPostedAt ? 1 : -1;

/** 最近写真を載せた人（新しい順） */
export function recentContributors(all: readonly Contributor[]): Contributor[] {
    return all.filter((c) => c.lastPostedAt).sort(byLatest).slice(0, RECENT_CONTRIBUTORS_MAX);
}
