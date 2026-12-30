import type { APIGatewayProxyHandlerV2, APIGatewayProxyHandlerV2WithJWTAuthorizer } from "aws-lambda";
import { hasAnyUserItem } from "./ddb-photos";
import { UpdateCommand, TransactWriteCommand } from "@aws-sdk/lib-dynamodb";
import { ddb, PHOTOS_TABLE } from "./dynamodb";
import { isConditionFailed } from "./writeResult";
import { getRow } from "./getRow";
import { getUser } from "./getUser";
import { updateUserList } from "./userList";
import { getUserId, jsonError, json, NO_STORE } from "./http";
import { pushNotification, lookupDisplayName, lookupListIdentity, deletedAmong } from "./notify";
import { isUserId } from "./userId";
import { isBlocked } from "./blockCheck";
import { followMarkerId, followingId, followersId } from "./followCheck";
import { isDeletedProfile } from "./types";
import { assertLiveCaller } from "./liveCaller";
import { hiddenOrNone } from "./hiddenOrNone";

// `isUserId` は `userId.ts` へ移した（`block.ts` も同じ判定が要るため。
// **複製した規則は静かにずれる**——このリポジトリが何度も踏んでいる形）。

/**
 * その人が実在するか（プロフィールの行の有無で見る）。
 * **読めなかったら "unknown"**（呼ぶ側は 503 で断る）。通すと、でたらめな ID でマーカーや通知の行が積める。
 */
async function userExists(userId: string): Promise<boolean | "unknown"> {
    try {
        const row = await getUser(userId, { fields: "userId, deletedAt" });
        // 退会の墓石は「実在する」に数えない。数えると、消えた ID を
        // フォローできてしまう。判定は types.ts に1か所だけ置く
        // （上の ProjectionExpression から deletedAt を外すと、この行は
        //  常に false になって黙って死ぬ——そこもテストで固定してある）。
        if (isDeletedProfile(row)) return false;
        if (row) return true;
        // 行が無い＝存在しない、ではない。PostConfirmation トリガーが
        // 失敗した人・トリガー導入前に登録した人には最初から行が無く、
        // **誰からもフォローできなかった**（プロフィールページは 200 で
        // 開き、ボタンも出るので押して初めて 404 になり、相手にも本人にも
        // 直す手段が無い）。写真を上げているなら明らかに実在する。
        return await hasAnyUserItem(userId);
    } catch (e) {
        console.error("userExists error:", e);
        return "unknown";
    }
}

// フォロー。すべて PHOTOS_TABLE・単一キー id で完結し GSI は汚さない。
//   - "follow#<targetUid>#<followerUid>" … 冪等マーカー（follower は uid 属性）
//   - "followstats#<uid>"                … { followers, following } 集計（原子加算）
//   - "following#<uid>"                  … 自分がフォロー中の userId リスト（feed/ボタン用）
// カウンタは users テーブルではなくここに置くため users-table の IAM 追加は不要。

const FOLLOWING_MAX = 2000;

/**
 * 鍵の組み立ては `followCheck.ts` に置く（読むだけの側と1つの定義を分け合う）。
 *
 * `followersId` は「自分をフォローしている人の一覧」。マーカーは前方一致で列挙できないので、`following#` と同じ形の行で持つ。
 * 前からある関係は `scripts/backfill-followers.js` が埋める。
 */
const markerId = followMarkerId;
const statsId = (uid: string) => `followstats#${uid}`;

async function readStats(uid: string): Promise<{ followers: number; following: number }> {
    const row = await getRow(statsId(uid));
    const f = row?.followers;
    const g = row?.following;
    return {
        followers: typeof f === "number" && f > 0 ? f : 0,
        following: typeof g === "number" && g > 0 ? g : 0,
    };
}

/**
 * 一覧の ID のうち、**画面に出してよい形のものだけ**返す（形を見る前に作られた、でたらめな ID が本番にある）。
 * 行は書き直さない。落とした ID は記録に出さない。
 */
function usableUserIds(list: unknown, label: string): string[] {
    if (!Array.isArray(list)) return [];
    const out = list.filter((x): x is string => typeof x === "string" && isUserId(x));
    if (out.length !== list.length) {
        console.warn(`${label}: 形の違う ID を ${list.length - out.length} 件落としました`);
    }
    return out;
}

async function readFollowing(uid: string): Promise<string[]> {
    const row = await getRow(followingId(uid));
    return usableUserIds(row?.list, `following#${uid}`);
}

/** 一覧の書き換えは `userList.ts` の `updateUserList`（失敗は `UserListError`） */

/** 自分がフォローしている人の一覧 */
const updateFollowing = (uid: string, mutate: (list: string[]) => string[] | null) =>
    updateUserList(followingId(uid), uid, FOLLOWING_MAX, mutate);

/**
 * 相手の「フォロワー一覧」に自分を足す／外す。
 * **失敗しても投げない**（マーカーと数は正しく、欠けるのは表示用の1行だけ）。
 * 欠けると、本人には「フォロー中」に見えるので押し直しでは直らず、解除してもう一度フォローが要る。
 * まとめて直すなら `scripts/backfill-followers.js`。
 */
export async function updateFollowersQuietly(target: string, follower: string, add: boolean): Promise<boolean> {
    try {
        await updateUserList(followersId(target), target, FOLLOWING_MAX, (list) => {
            if (add) {
                if (list.includes(follower)) return null;
                list.unshift(follower);
                return list;
            }
            const next = list.filter((x) => x !== follower);
            return next.length === list.length ? null : next;
        });
        return true;
    } catch (e) {
        console.error(`updateFollowersQuietly: ${target} の一覧を更新できませんでした（${follower}, add=${add}）:`, e);
        return false;
    }
}

/**
 * 同じ相手へのフォロー通知の最短間隔。フォローと解除を繰り返すだけで、
 * 50件の輪の通知欄を自分の知らせで埋め尽くせないようにする。
 */
const FOLLOW_NOTIFY_COOLDOWN_MS = 7 * 24 * 60 * 60 * 1000;
const notifyMarkerId = (target: string, by: string) => `follownotify#${target}#${by}`;

/** 直近に通知していなければ印を付けて true（＝通知してよい） */
async function shouldNotifyFollow(target: string, by: string): Promise<boolean> {
    const now = Date.now();
    try {
        await ddb.send(new UpdateCommand({
            TableName: PHOTOS_TABLE,
            Key: { id: notifyMarkerId(target, by) },
            UpdateExpression: "SET lastAt = :now",
            ConditionExpression: "attribute_not_exists(lastAt) OR lastAt < :cutoff",
            ExpressionAttributeValues: { ":now": now, ":cutoff": now - FOLLOW_NOTIFY_COOLDOWN_MS },
        }));
        return true;
    } catch (e) {
        if (isConditionFailed(e)) return false;
        // 判定できないときは通知する（本来の通知を落とさない方を優先）
        console.error("shouldNotifyFollow error:", e);
        return true;
    }
}

/**
 * フォロー / 解除を**1つの書き込み**にする（分けると、マーカーと数がずれたまま直せなくなる）。
 * `account.ts` の `unfollowAtomically` と同じ形で、**片方を直したらもう片方も見ること。**
 *
 * **失敗しうる条件はマーカーの1つに絞る**ので、CancellationReasons[0] だけを見ればよい。
 */
type CancelReason = { Code?: string };
const CCF = "ConditionalCheckFailed";

/** トランザクションのキャンセル理由。別の失敗なら null */
function cancelReasons(e: unknown): CancelReason[] | null {
    if ((e as { name?: string }).name !== "TransactionCanceledException") return null;
    const r = (e as { CancellationReasons?: CancelReason[] }).CancellationReasons;
    return Array.isArray(r) ? r : null;
}

/**
 * TransactionCanceledException は SDK が自動でやり直さない。人気の人の followstats# は競合が日常なので、
 * 少し待って撃ち直す
 */
const TX_ATTEMPTS = 3;
const TX_RETRY_BASE_MS = 100;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * カウンタの増減。
 * **減算には必ず床（`> :z`）を付ける。** 無いと、実際より少なく残っている数が負になり、次の本物のフォロー1人分が吸収される。
 * `attribute_exists(id)` も要る（退会で消えた followstats# を作り直さない）
 */
function statBump(uid: string, field: "followers" | "following", delta: 1 | -1) {
    if (delta === 1) {
        return {
            Update: {
                TableName: PHOTOS_TABLE,
                Key: { id: statsId(uid) },
                UpdateExpression: `SET ${field} = if_not_exists(${field}, :z) + :one, uid = :uid`,
                ExpressionAttributeValues: { ":z": 0, ":one": 1, ":uid": uid },
            },
        };
    }
    return {
        Update: {
            TableName: PHOTOS_TABLE,
            Key: { id: statsId(uid) },
            UpdateExpression: `SET ${field} = ${field} - :one`,
            ConditionExpression: `attribute_exists(id) AND ${field} > :z`,
            ExpressionAttributeValues: { ":z": 0, ":one": 1 },
        },
    };
}

type TxItem = ReturnType<typeof statBump> | Record<string, unknown>;

/**
 * マーカーとカウンタを1つの書き込みで動かす。"already" は「マーカーの条件が外れた」（冪等に扱ってよい）。
 * 減らせないカウンタ（0・行が無い）は、その項目だけ落として組み直す。
 * **落としてよいのは「借りが無い」と確かめられたときだけ**。
 */
async function runMarkerTx(marker: TxItem, bumps: TxItem[]): Promise<"done" | "already"> {
    let items: TxItem[] = [marker, ...bumps];
    // 落とし直しは**試行回数を食わない**。for の増分に混ぜていた頃は、
    // 数回スロットルされたあとに本当の条件外れが見えると、組み直した
    // 書き込みを一度も送らないままループが尽きて 500 になっていた
    // （本当の DynamoDB のエラーも一緒に捨てていた）。
    // 落とせるのは高々2件（マーカーは必ず残す）なので、これで回り続けない。
    let attempt = 0;
    for (;;) {
        try {
            await ddb.send(new TransactWriteCommand({ TransactItems: items }));
            return "done";
        } catch (e) {
            const reasons = cancelReasons(e);
            if (!reasons) throw e;                       // 別の失敗。何も書かれていない
            if (reasons[0]?.Code === CCF) return "already";

            // 減らせないカウンタを落として組み直す（理由は現在の items と同じ並び）
            const dropped = items.filter((_, i) => i === 0 || reasons[i]?.Code !== CCF);
            if (dropped.length < items.length) {
                items = dropped;
                continue;
            }
            // 競合・スロットリング。待って撃ち直す
            if (++attempt >= TX_ATTEMPTS) throw e;
            await sleep(TX_RETRY_BASE_MS * 2 ** (attempt - 1));
        }
    }
}

/**
 * 打ち消しが落ちても、**マーカーだけを単発で戻してはいけない**。マーカーは「次の1回の増減を許す券」なので、
 * 戻すと押し直しでカウンタが二重に動く（床は 0 の近くしか守らない）。
 * 代わりに、冪等の道でも一覧を突き合わせる（下の2つの handler）。押し直せば一覧の方が直る。
 */
async function undoFollow(target: string, me: string): Promise<void> {
    await unfollowAtomically(target, me).catch((e) => {
        // 押し直しで一覧が直るので、ここで無理はしない
        console.error("undoFollow failed:", e);
    });
}

/** 解除の打ち消し。同じ理由でマーカー単体の復活はしない */
async function undoUnfollow(target: string, me: string): Promise<void> {
    await followAtomically(target, me).catch((e) => {
        console.error("undoUnfollow failed:", e);
    });
}

const followMarker = (target: string, me: string) => ({
    Put: {
        TableName: PHOTOS_TABLE,
        Item: { id: markerId(target, me), follow: true, target, uid: me, createdAt: new Date().toISOString() },
        ConditionExpression: "attribute_not_exists(id)",
    },
});

/** フォロー（マーカー作成 + 双方のカウンタ +1） */
function followAtomically(target: string, me: string): Promise<"done" | "already"> {
    return runMarkerTx(followMarker(target, me), [
        statBump(target, "followers", 1),
        statBump(me, "following", 1),
    ]);
}

/** 解除（マーカー削除 + 双方のカウンタ -1） */
function unfollowAtomically(target: string, me: string): Promise<"done" | "already"> {
    return runMarkerTx({
        Delete: {
            TableName: PHOTOS_TABLE,
            Key: { id: markerId(target, me) },
            ConditionExpression: "attribute_exists(id)",
        },
    }, [
        statBump(target, "followers", -1),
        statBump(me, "following", -1),
    ]);
}

// POST /users/{uid}/follow — フォロー（認証必要・冪等）
export const followUser: APIGatewayProxyHandlerV2WithJWTAuthorizer = async (event) => {
    const me = getUserId(event);
    const target = event.pathParameters?.uid;
    if (!me || !target) return jsonError(400, "不正なリクエスト");
    if (me === target) return jsonError(400, "自分はフォローできません");
    // 実在しない相手をフォローさせない（でたらめな ID でマーカー・数・通知の行が積める。退会でも消えない）
    if (!isUserId(target)) return jsonError(400, "不正なリクエスト");
    // 退会した本人（期限内のトークン）に書かせない（`liveCaller.ts`）
    const gone = await assertLiveCaller(me);
    if (gone) return gone;

    // **ブロックの間柄では、フォローの関係を作らせない。** `blockUser` が切った関係が、相手のワンタップで戻る。
    // 向きが違うので2回見る（同時に投げる）。
    //   - 相手が自分をブロック → **404**（ブロックの事実を教えない）
    //   - 自分が相手をブロック → **400 で理由を言う**（404 だと「消えた人」に見えて行き止まりになる）
    const [blockedByTarget, blockedByMe] = await Promise.all([
        isBlocked(target, me).catch((e) => { console.error("followUser isBlocked(target,me):", e); return null; }),
        isBlocked(me, target).catch((e) => { console.error("followUser isBlocked(me,target):", e); return null; }),
    ]);
    // 「分からない」を素通ししない。`userExists` の unknown と同じ倒し方
    // （押し直せば通る）。fail-open にすると、ブロックしたのに繋がる
    if (blockedByTarget === null || blockedByMe === null) {
        return jsonError(503, "確認できませんでした。時間をおいてもう一度お試しください");
    }
    if (blockedByTarget) return jsonError(404, "ユーザーが見つかりません");
    // **どこで解除するかを言う**（その画面には解除の口が無い）。行き先は「設定」の「プライバシー」。
    // `StoryViewer` と `UserProfileClient` の注意書きと合わせること
    if (blockedByMe) return jsonError(400, "ブロック中の相手です。解除は設定の「ブロックした人」からできます");

    const exists = await userExists(target);
    // 「居ない」と「確認できなかった」を混ぜない。unknown で 404 を返すと
    // 「見つかりません」という嘘になり、fail-open に戻すとゴミが積める。
    if (exists === "unknown") return jsonError(503, "確認できませんでした。時間をおいてもう一度お試しください");
    if (!exists) return jsonError(404, "ユーザーが見つかりません");

    try {
        // マーカー作成とカウンタ加算を1つの書き込みで（既にあれば冪等）
        const outcome = await followAtomically(target, me);

        // 自分の following の一覧に足す（新しい順の先頭へ）。
        // **既にフォロー済み（"already"）でもここを通す。** 「マーカーはあるが一覧に無い」を押し直しで直せるようにする。
        // もう居れば書き込みは増えない
        try {
            await updateFollowing(me, (list) => {
                if (list.includes(target)) return null;
                list.unshift(target);
                return list;
            });
        } catch (e) {
            if ((e as { name?: string }).name !== "UserListError") throw e;
            // 打ち消すのは**この呼び出しで書いたぶんだけ**。"already" のときは
            // 何も書いていないので、打ち消すと他人の（前回成立した）
            // フォローを勝手に解除することになる。
            if (outcome === "done") await undoFollow(target, me);
            return jsonError(500, "フォローに失敗しました。もう一度お試しください");
        }

        // 相手に通知。同じ相手への続けざまの通知は間引く（`FOLLOW_NOTIFY_COOLDOWN_MS`）
        if (outcome === "done" && await shouldNotifyFollow(target, me)) {
            await pushNotification(target, {
                type: "follow",
                photoId: "",
                photoSrc: "",
                byName: await lookupDisplayName(me),
                byId: me,
                targetUserId: me,
                t: new Date().toISOString(),
            });
        }

        // **相手のフォロワー一覧にも足す。** ここも `outcome` を見ない（押し直しで直せるように）。失敗しても投げない
        const payload = { following: true, followers: (await readStats(target)).followers };
        await updateFollowersQuietly(target, me, true);
        return json(200, payload);
    } catch (e) {
        console.error("followUser error:", e);
        return jsonError(500, "フォローに失敗しました");
    }
};

// DELETE /users/{uid}/follow — フォロー解除（認証必要・冪等）
/**
 * 片向きのフォローを解く（ブロックから呼ぶ）。
 *
 * **失敗しても投げない**（ブロックそのものはもう効いている）。
 * **`unfollowUser` と違って打ち消さない**——戻すと、ブロックがいま切ったフォローを作り直すことになる。
 */
export async function unfollowQuietly(target: string, me: string): Promise<void> {
    if (!target || !me || target === me) return;
    // **「解除が成立したか」を持ち回る。** 解除そのものが失敗した回に相手の一覧から自分を消すと、
    // マーカーと数は残って一覧だけ欠ける（誰も直せない）
    let severed = false;
    try {
        await unfollowAtomically(target, me);
        severed = true;
        await updateFollowing(me, (list) => {
            const next = list.filter((x) => x !== target);
            return next.length === list.length ? null : next;
        });
    } catch (e) {
        console.error(`unfollowQuietly: 解除できませんでした（${me} -> ${target}）:`, e);
    }
    // **`updateFollowing` が投げた回もここに来る。** 一覧は `withoutHidden` が隠すが、行そのものも直しておく
    // （上限を切れた関係が食う・数とずれる・ブロックを解除すると古い関係が生き返る）
    if (severed) await updateFollowersQuietly(target, me, false);
}

export const unfollowUser: APIGatewayProxyHandlerV2WithJWTAuthorizer = async (event) => {
    const me = getUserId(event);
    const target = event.pathParameters?.uid;
    if (!me || !target) return jsonError(400, "不正なリクエスト");
    // 自分自身は followUser 側で弾いているのでマーカーは存在しないが、
    // ここを通すと1つのトランザクションが同じ項目（followstats#<自分>）を
    // 2回触ることになり、DynamoDB が ValidationException で丸ごと拒否する
    // ——条件の評価より前なので 500 になる。以前は 200 だった。
    if (me === target) return jsonError(400, "自分はフォロー解除できません");

    try {
        const outcome = await unfollowAtomically(target, me);

        // 解除も同じ。**マーカーが既に無くても一覧は突き合わせる。**
        // 一覧に居なければ mutate が null を返すので書き込みは増えない。
        try {
            await updateFollowing(me, (list) => {
                const next = list.filter((x) => x !== target);
                return next.length === list.length ? null : next;
            });
        } catch (e) {
            if ((e as { name?: string }).name !== "UserListError") throw e;
            if (outcome === "done") await undoUnfollow(target, me);
            return jsonError(500, "フォロー解除に失敗しました。もう一度お試しください");
        }

        const payload = { following: false, followers: (await readStats(target)).followers };
        await updateFollowersQuietly(target, me, false);
        return json(200, payload);
    } catch (e) {
        console.error("unfollowUser error:", e);
        return jsonError(500, "フォロー解除に失敗しました");
    }
};

// GET /users/{uid}/follow — フォロワー/フォロー中の数（公開）
export const getFollowStats: APIGatewayProxyHandlerV2 = async (event) => {
    const uid = event.pathParameters?.uid;
    if (!uid) return jsonError(400, "IDが必要です");
    try {
        return json(200, await readStats(uid), { "Cache-Control": "public, s-maxage=30" });
    } catch (e) {
        console.error("getFollowStats error:", e);
        return jsonError(500, "取得に失敗しました");
    }
};

/** 名前まで引く人数の上限（1回の呼び出しの6秒に収める）。超えたぶんは返さず、`total` で件数だけ伝える。 */
const FOLLOWING_PAGE = 50;

/**
 * 一覧からブロックの間柄の人を落とす（自分をブロックした人が名前つきで並ばないように）。
 *
 * **窓を切る前に落とす**（あとで落とすと、生きている行が 50 の枠から押し出される）。
 * **数（`total`）は下げない。** `followstats#` は「関係が実在するか」を数え、ここは「この人に見せるか」。
 * `total` の代わりに一覧の長さを使うときも、**ふるいの前**の `list.length` を使う
 * ——ふるいの後だと、数が 0 になって画面が「まだ誰もフォローしていません」と言う。
 *
 * 全員がブロックの間柄だと「一覧はまだ用意できていません」が消えないが、
 * 理由を言うとブロックの関係を教えるので、言わない。
 *
 * 読めなければ一覧をそのまま返す。一覧が空なら読みに行かない。
 */
async function withoutHidden(list: string[], me: string | undefined, where: string): Promise<string[]> {
    if (!me || list.length === 0) return list;
    const hidden = await hiddenOrNone(me, where);
    return hidden.size === 0 ? list : list.filter((id) => !hidden.has(id));
}

/**
 * GET /users/{uid}/following — その人がフォローしている人の一覧。
 *
 * **認証を要る側にした**（人の繋がりそのもので、1回に最大50件読む）。
 * **ブロックされていたら 404**（存在を教えない）。
 * **退会した人は `deleted` の印で伝える**（名前が引けないだけだと「旅人」というふつうの行に見える。
 * 退会は他人の `following#` を消さないので、残り続ける）。
 */
export const getUserFollowing: APIGatewayProxyHandlerV2WithJWTAuthorizer = async (event) => {
    const uid = event.pathParameters?.uid;
    const me = getUserId(event);
    if (!uid || !isUserId(uid)) return jsonError(400, "不正なリクエスト");
    try {
        if (me && await isBlocked(uid, me)) return jsonError(404, "ユーザーが見つかりません");
        const [list, stats] = await Promise.all([
            readFollowing(uid),
            // **数が取れなくても一覧は返す。** 取れなかったら一覧の長さに
            // 落とす（今より悪くならない）。`followers#` 側も同じ
            readStats(uid).catch((e) => { console.error("getUserFollowing readStats:", e); return null; }),
        ]);
        const visible = await withoutHidden(list, me, "getUserFollowing");
        const page = visible.slice(0, FOLLOWING_PAGE);
        // 引くのは一覧が空でないときだけ（`getComments` と同じ）
        // 読めなかった人は生きている扱い（名前は `lookupListIdentity` が引き直し、墓石からは返らない）
        const gone = page.length > 0 ? (await deletedAmong(page)).deleted : new Set<string>();
        const users = await Promise.all(page.map(async (id) => {
            if (gone.has(id)) return { id, deleted: true };
            // 名前と @ユーザー名（アプリの板 34 の2行目）を1回の読みで
            return { id, ...(await lookupListIdentity(id)) };
        }));
        // **`total` は数（`followstats#`）、`listed` は落としたあとの一覧の長さ。** ボタンの数も `followstats#` なので揃う。
        // `total - listed` には3つの原因が混ざる（50人で切った・一覧が追いついていない・ブロックで落とした）
        return json(200, { users, total: stats?.following ?? list.length, listed: visible.length }, NO_STORE);
    } catch (e) {
        console.error("getUserFollowing error:", e);
        return jsonError(500, "取得に失敗しました");
    }
};

/**
 * GET /users/{uid}/followers — その人をフォローしている人の一覧（`getUserFollowing` と対。断り方も同じ）。
 *
 * **数は `followstats#` が正。** 一覧は追いついていないことがある（埋め戻しの前・上限で溢れた・1件欠けた）。
 * だから数（`total`）と一覧の長さ（`listed`）の両方を返す。
 * 画面（`FollowingSheet`）は `total` と描いた行数で見分ける。
 */
export const getUserFollowers: APIGatewayProxyHandlerV2WithJWTAuthorizer = async (event) => {
    const uid = event.pathParameters?.uid;
    const me = getUserId(event);
    if (!uid || !isUserId(uid)) return jsonError(400, "不正なリクエスト");
    try {
        if (me && await isBlocked(uid, me)) return jsonError(404, "ユーザーが見つかりません");
        const [row, stats] = await Promise.all([
            getRow(followersId(uid)),
            // **数の Get が落ちただけで一覧を丸ごと失わせない。**
            // `Promise.all` に素で入れると、スロットル1回で 500 になる
            readStats(uid).catch((e) => { console.error("getUserFollowers readStats:", e); return null; }),
        ]);
        const list = usableUserIds(row?.list, `followers#${uid}`);
        const visible = await withoutHidden(list, me, "getUserFollowers");
        const page = visible.slice(0, FOLLOWING_PAGE);
        // 読めなかった人は生きている扱い（名前は `lookupListIdentity` が引き直し、墓石からは返らない）
        const gone = page.length > 0 ? (await deletedAmong(page)).deleted : new Set<string>();
        const users = await Promise.all(page.map(async (id) => {
            if (gone.has(id)) return { id, deleted: true };
            // 名前と @ユーザー名（アプリの板 34 の2行目）を1回の読みで
            return { id, ...(await lookupListIdentity(id)) };
        }));
        // `total` は**数（`followstats#`）**。`listed` は落としたあとの
        // 一覧の長さ（`getUserFollowing` と揃える）
        return json(200, { users, total: stats?.followers ?? list.length, listed: visible.length }, NO_STORE);
    } catch (e) {
        console.error("getUserFollowers error:", e);
        return jsonError(500, "取得に失敗しました");
    }
};

/**
 * GET /user/following — 自分がフォロー中の userId 一覧（認証必要・feed とボタン用）。
 *
 * **ここには `withoutHidden` を当てない。** この一覧はフォローボタンの状態の出どころ（`lib/hooks/useFollow.ts`）なので、
 * 隠すと本人が解除できなくなり、残骸が永久に残る。
 */
export const getMyFollowing: APIGatewayProxyHandlerV2WithJWTAuthorizer = async (event) => {
    const me = getUserId(event);
    if (!me) return jsonError(400, "不正なリクエスト");
    try {
        return json(200, { userIds: await readFollowing(me) });
    } catch (e) {
        console.error("getMyFollowing error:", e);
        return jsonError(500, "取得に失敗しました");
    }
};
