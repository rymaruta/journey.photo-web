import { isBlocked } from "./blockCheck";
import { isFollowing } from "./followCheck";
import { deletedAmong, lookupDisplayName, withUnreadAsDeleted } from "./notify";
import { canViewPhoto } from "./restrictedFeed";
import { isUserId } from "./userId";

/**
 * コメントで呼んだ人（@名前・2026-12-14 ひゃんさん採用・journey.photo-ios#901）。
 * 名前は呼んだ時点の表示名の写し（読むときに退会した人は伏せる・`comments.ts`）
 */
export type CommentMention = { uid: string; name: string };

/** 1つのコメントで呼べる人数 */
export const COMMENT_MENTIONS_MAX = 5;

/**
 * 受け取った `mentions`（相手の id の配列）を形だけ見る。無い・空は「呼ばない」。
 * 形の違う値（配列でない、id の形でない、人数が多すぎる）は `null` を返し、呼ぶ側が 400 にする
 * （黙って落とすと、画面では呼んだつもりなのに届かない）
 */
export function parseMentionIds(v: unknown): string[] | null {
    if (v === undefined || v === null) return [];
    if (!Array.isArray(v)) return null;
    if (!v.every((x) => typeof x === "string" && isUserId(x))) return null;
    const ids = [...new Set(v as string[])];
    if (ids.length > COMMENT_MENTIONS_MAX) return null;
    return ids;
}

/**
 * 呼んでよい人だけを残し、名前をサーバーが引く（申告を信用しない）。
 *
 * 残すのは次の全部を満たす人だけ。外れた人は**黙って落とす**（本文は残す。知らせも出さない）:
 *
 *   - 書いた本人ではない
 *   - どちら向きにもブロックが無い
 *   - 退会していない（読めなかった人も落とす）
 *   - **この写真を見られる**（`canViewPhoto`。範囲を絞った写真で、見られない人に知らせと絵を届けない。
 *     見られない人の名前が写真の上に出ると、その人がこの写真を見られないことまで分かる）
 *   - 写真の持ち主とも、どちら向きにもブロックが無い（持ち主がブロックした人を、持ち主の写真へ
 *     第三者が知らせで連れて来ない。ブロックされた人はこの写真にコメントを書けない・`comments.ts`）
 *   - 書いた人がフォローしている人か、この写真にもうコメントした人か、写真の持ち主
 *     （候補に出す人と同じ。知らない人を呼んで知らせを撃てない）
 *   - **本文に `@今の名前` がある**（アプリを通さずに投げて、本文に名前の無いコメントで知らせだけ届けない。
 *     開いても誰に呼ばれたか分からない知らせになる）
 *
 * 判定を読めなかった人は落とす（知らせは本体ではない）
 */
export async function resolveCommentMentions(
    callerId: string,
    ids: readonly string[],
    photo: { userId?: unknown; uploadedBy?: unknown; audience?: unknown },
    commenters: ReadonlySet<string>,
    text: string,
): Promise<CommentMention[]> {
    const owner = String(photo.userId ?? photo.uploadedBy ?? "");
    const candidates = ids.filter((id) => id !== callerId);
    if (candidates.length === 0) return [];
    const allowed = new Set<string>();
    await Promise.all(candidates.map(async (id) => {
        try {
            const checkOwner = owner !== "" && owner !== id && owner !== callerId;
            const [a, b, c, d, canView, follows] = await Promise.all([
                isBlocked(id, callerId),
                isBlocked(callerId, id),
                checkOwner ? isBlocked(owner, id) : Promise.resolve(false),
                checkOwner ? isBlocked(id, owner) : Promise.resolve(false),
                canViewPhoto(photo, id),
                id === owner || commenters.has(id) ? Promise.resolve(true) : isFollowing(id, callerId),
            ]);
            if (a || b || c || d || !canView || !follows) return;
            allowed.add(id);
        } catch (e) {
            console.error(`resolveCommentMentions: 確かめられませんでした（${id}）:`, e);
        }
    }));
    if (allowed.size === 0) return [];
    const gone = withUnreadAsDeleted(await deletedAmong(allowed));
    const ok = candidates.filter((id) => allowed.has(id) && !gone.has(id));
    const named = await Promise.all(ok.map(async (uid) => ({ uid, name: await lookupDisplayName(uid) })));
    return named.filter((m) => m.name !== "" && text.includes(`@${m.name}`));
}
