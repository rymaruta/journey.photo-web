import { isBlocked } from "./blockCheck";
import { isFollowing } from "./followCheck";
import { getRow } from "./getRow";
import { deletedAmong, DELETED_USER_NAME, withUnreadAsDeleted } from "./notify";
import { canViewStoryAudience } from "./storyAudience";

/** ストーリーの返信・票・答えの口が読む行 */
export type StoryRow = {
    story?: boolean; userId?: string; uploadedBy?: string; src?: string;
    expiresAt?: string; texts?: unknown; allowReplies?: unknown;
    /** 見せる範囲。無い＝全員（`storyAudience.ts`） */
    audience?: unknown;
    /** 届いた返信の数。一度も書けていなければ無い */
    replyCount?: unknown;
};

export const storyOwnerOf = (story: StoryRow) => story.userId ?? story.uploadedBy;

/** ストーリーの行。無い・ストーリーでないなら null */
export async function loadStory(storyId: string): Promise<StoryRow | null> {
    const item = await getRow<StoryRow>(storyId);
    return item?.story === true ? item : null;
}

/**
 * 返信・票・答えを届けてよい相手か: 持ち主にブロックされていない、持ち主をフォローしている、
 * 「親しい友達だけ」なら名簿に居る。**false のときは理由を言わず 404 にする**（相手の操作や関係を教えない）
 */
export async function canReachStory(story: StoryRow, uid: string): Promise<boolean> {
    const ownerId = storyOwnerOf(story);
    if (ownerId && await isBlocked(ownerId, uid)) return false;
    if (ownerId && ownerId !== uid && !await isFollowing(ownerId, uid)) return false;
    return canViewStoryAudience(story, uid);
}

type Cancel = { Code?: string };
/** `TransactWriteItems` が断った理由（並び順は `TransactItems` と同じ）。別の失敗なら空 */
export function cancellationReasons(e: unknown): Cancel[] {
    const err = e as { name?: string; CancellationReasons?: Cancel[] };
    return err.name === "TransactionCanceledException" && Array.isArray(err.CancellationReasons) ? err.CancellationReasons : [];
}

/** 退会した人の名前を伏せる。退会したか読めなかった人も伏せる */
export async function maskDeletedNames<T extends { uid: string; name: string; deleted?: boolean }>(items: T[]): Promise<T[]> {
    if (items.length === 0) return items;
    const gone = withUnreadAsDeleted(await deletedAmong(items.map((i) => i.uid)));
    return items.map((i) => (gone.has(i.uid) ? { ...i, name: DELETED_USER_NAME, deleted: true } : i));
}
