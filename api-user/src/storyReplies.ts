import { rejectBlockedText } from "./contentFilter";
import type { APIGatewayProxyHandlerV2WithJWTAuthorizer } from "aws-lambda";
import { GetCommand, UpdateCommand, DeleteCommand } from "@aws-sdk/lib-dynamodb";
import { v4 as uuidv4 } from "uuid";
import { ddb, PHOTOS_TABLE } from "./dynamodb";
import { getUserId, jsonError, json, NO_STORE, readJsonBody } from "./http";
import { pushNotification, displayNameOf, DEFAULT_NAME, deletedAmong, withUnreadAsDeleted, DELETED_USER_NAME } from "./notify";
import { truncate, sanitizeText } from "./sanitize";
import { isBlocked, hiddenUserIds } from "./blockCheck";
import { isFollowing } from "./followCheck";
import { storyAllowsReplies } from "./storyVisibility";
import { canViewStoryAudience } from "./storyAudience";
import { isStoryExpired } from "./storyExpiry";
import { readLiveCaller, assertLiveCaller } from "./liveCaller";
import { isMessageId, mirrorStoryReplyToDm, type StoryMirror } from "./dm";
import { isReportReason, REPORT_NOTE_MAX, saveReport } from "./report";

/**
 * ストーリーへの返信とリアクション。
 *
 * **ストーリーを見た人が反応する手段が1つも無かった。** 見て、消える。
 * それだけなので、投稿する側には「誰かに届いた」手応えが閲覧者数の
 * 数字しか無い。返信はストーリーの中心にある動きで、ここが無いと
 * 「置いておくだけの掲示板」になる。
 *
 * **保存の形はコメント（`comments.ts`）に揃える。** 単一PKのテーブルで
 * 前方一致の列挙ができないので、ストーリーごとに1つの文書
 * （`storyreplies#<storyId>`）に list_append で追記する。新しい機構は作らない
 * ——上限・バイト予算・競合のやり直しまで、あちらで一度作って直した形をそのまま使う。
 *
 * **コメントと違うところ**（意図的な差。写経しないこと）:
 *   - **読めるのは投稿者だけ。** ストーリーは24時間で消える身内向けのもので、
 *     返信は公開の議論ではない。`getStoryReplies` は所有者以外に 403 を返す
 *   - **自分のストーリーには返信できない。** 返信は相手に届けるためのもので、
 *     自分宛ての通知を作る意味が無い（`viewStory` が本人の閲覧を記録しないのと同じ）
 *   - **期限切れには返信できない。** 行が残っているのは掃除が1時間ごとだから
 *     で、一覧はとっくに返していない（`viewStory` と同じ判断）
 *   - **絵文字1つだけの返信を許す。** Instagram のクイックリアクションにあたる。
 *     本文を打たずに反応できる道が無いと、ほとんどの人は何も返さない
 */

export type StoryReply = {
    id: string;
    uid: string;
    name: string;
    /** クイックリアクション。`REACTIONS` のどれか */
    emoji?: string;
    /** 一言の返信。絵文字だけの回は持たない */
    text?: string;
    t: string;
    /**
     * 鍵（`id`）つきで送られた要求の印。書けたのに応答だけ落ちた回と、別の要求の送り直しを見分けるためだけに持つ。
     * **応答には出さない**（`publicReply`）
     */
    rq?: string;
    /** 返信した人が退会している（読むときにサーバーが立てる） */
    deleted?: boolean;
};

/**
 * クイックリアクションとして受け付ける絵文字。
 *
 * **自由入力にしない。** ここは「絵文字1つ」の欄で、任意の文字列を通すと
 * 本文の上限（`TEXT_MAX`）も改行の扱いもすり抜ける2本目の入口になる。
 * 一覧に無いものが来たら本文として扱う（＝上限と切り詰めが効く）。
 */
export const REACTIONS = ["❤️", "😍", "😂", "😮", "😢", "👏"] as const;
const REACTION_SET: ReadonlySet<string> = new Set(REACTIONS);

export const REPLIES_MAX = 200;

/** 応答に出す形（要求の印 `rq` を外す） */
function publicReply({ rq, ...rest }: StoryReply): StoryReply {
    void rq;
    return rest;
}

/**
 * 返信の数（`replyCount`）を書けなかったときのやり直し。
 *
 * **本文はもう入っている**ので、ここで諦めると「返信はあるのに数が無い」
 * が残る。最初の1件でそうなると**バッジが出ず、所有者はその返信に
 * 辿り着けない**（入口は返信バッジだけ）。数字は `follow.ts` に揃えた。
 */
const COUNT_WRITE_RETRIES = 3;
const COUNT_RETRY_BASE_MS = 25;
/**
 * 1人が1つのストーリーに送れる数。
 *
 * 上限200の輪（古いものから落ちる）なので、1人が200件送れば
 * **他の人の返信を全部押し出せる**。コメントが同じ理由で1人10件に
 * 絞っているので揃える。
 */
const REPLIES_MAX_PER_USER = 10;
const REPLY_APPEND_RETRIES = 3;
/** 返信の本文。コメント（500）より短い——ストーリーは会話ではなく一言 */
const TEXT_MAX = 200;
/**
 * `storyreplies#<storyId>` に許すバイト数。**件数だけでは 400KB を守れない**
 * （`comments.ts` の同名の定数と同じ理由。あちらの docstring が詳しい）。
 */
const ITEM_BUDGET_BYTES = 350 * 1024;

export const storyRepliesId = (storyId: string) => `storyreplies#${storyId}`;

/** DM への写しを待つ時間の上限（テストで縮められるよう、書き換えられる入れ物にしてある） */
export const storyReplyTimeouts = { mirrorMs: 3000 };

/** `p` が `ms` 以内に終わらなければ `fallback`。**`p` は止めない**（裏で続く）。タイマーは必ず片付ける */
async function withTimeout<T, F>(p: Promise<T>, ms: number, fallback: F): Promise<T | F> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
        return await Promise.race([p, new Promise<F>((resolve) => { timer = setTimeout(() => resolve(fallback), ms); })]);
    } finally {
        if (timer) clearTimeout(timer);
    }
}

/** `next` を足しても収まるように、**古い方から**落とす件数を返す */
export function overBudgetCount(existing: readonly StoryReply[], next: StoryReply): number {
    const size = (arr: readonly StoryReply[]) => Buffer.byteLength(JSON.stringify(arr), "utf8");
    let drop = 0;
    while (drop < existing.length && size([...existing.slice(drop), next]) > ITEM_BUDGET_BYTES) drop++;
    return drop;
}

async function readReplies(storyId: string, consistent = false): Promise<StoryReply[]> {
    // やり直しのときだけ強整合で読む（結果整合だと競合直後の読み直しが
    // 競合前の姿を返し、同じ長さでまた条件が外れる。`comments.ts` と同じ）
    const res = await ddb.send(new GetCommand({
        TableName: PHOTOS_TABLE,
        Key: { id: storyRepliesId(storyId) },
        ...(consistent ? { ConsistentRead: true } : {}),
    }));
    const items = res.Item?.items;
    return Array.isArray(items) ? (items as StoryReply[]) : [];
}

/**
 * 絵文字だけの反応か。iOS（`StoryReply.isReaction`）・Web（`lib/stories.ts` の `splitStoryReplies`）と同じ分け方
 */
const isReaction = (r: StoryReply) => typeof r.emoji === "string" && r.emoji !== "";

/** 自分のストーリーに届いた数。どれもブロックした相手を除いたあと */
export type StoryReplyCounts = {
    /** 反応と文字の返信の合計（件数） */
    replyCount: number;
    /** 反応した**人**の数。♡ を何度押しても1人1つ（iOS の「リアクション N」と同じ数え方） */
    reactionCount: number;
    /** 文字の返信の件数 */
    textReplyCount: number;
};

/**
 * 自分のストーリーに届いた数を、返信の文書から数える（`getStories` が使う・journey.photo-ios#780）。
 *
 * 行が持つ `replyCount` は `postStoryReply` が書いた「全部の数」なので、反応だけの数は分からず、
 * ブロックした相手の分も入っている。一覧（`getStoryReplies`）はブロックの分を落とすので、
 * 揃えないと「返信 1」を押して「まだ返信はありません」になる（人がブロックを押すのは返信一覧の中
 * ＝返信が1件だけでその1人、がいちばん起きる形）。
 *
 * **読めなければ null を返す**（呼び出し側は行の数をそのまま使い、反応の数は付けない）。
 * ここで 0 に倒すと、一時的な失敗でバッジが消えて**所有者が届いた返信を
 * 読む唯一の入口を失う**。
 */
export async function storyReplyCounts(storyId: string, hidden: ReadonlySet<string>): Promise<StoryReplyCounts | null> {
    try {
        const visible = (await readReplies(storyId)).filter((r) => !hidden.has(r.uid));
        const reactions = visible.filter(isReaction);
        return {
            replyCount: visible.length,
            reactionCount: new Set(reactions.map((r) => r.uid)).size,
            textReplyCount: visible.length - reactions.length,
        };
    } catch (e) {
        console.error(`storyReplyCounts: 返信を読めませんでした（${storyId}）:`, e);
        return null;
    }
}

type StoryItem = {
    story?: boolean; userId?: string; uploadedBy?: string;
    src?: string; expiresAt?: string;
    /** 返信を受けるか。無い＝受ける（同上） */
    allowReplies?: unknown;
    /** 見せる範囲。無い＝全員（`storyAudience.ts`） */
    audience?: unknown;
    /** 届いた返信の数。一度も書けていなければ無い */
    replyCount?: unknown;
};

/** ストーリーを引いて、返信を受け付けてよいかまで見る */
async function loadStory(storyId: string): Promise<StoryItem | null> {
    const res = await ddb.send(new GetCommand({ TableName: PHOTOS_TABLE, Key: { id: storyId } }));
    const item = res.Item as StoryItem | undefined;
    if (!item || item.story !== true) return null;
    return item;
}

/**
 * POST /stories/{id}/replies — 返信またはリアクションを送る（認証必要）。本文 `{ text?, emoji?, id? }`。
 *
 * `id` は送り直しで二重にしない鍵（2026-12-30・形は DM の `id` と同じ）。**同じ人の同じ id の返信がもう在れば、
 * 足しも知らせもせず、初めと同じ形の 200 を返す**（DM の写しも2通にしない。欠けていたときだけ補う・`sameReplyAgain`）。ほかの人の返信とぶつかったら新しい id を振る。
 * 形が違う id は無いものとして扱う。無い回は今までどおり
 */
export const postStoryReply: APIGatewayProxyHandlerV2WithJWTAuthorizer = async (event) => {
    const uid = getUserId(event);
    const storyId = event.pathParameters?.id;
    if (!uid || !storyId) return jsonError(400, "不正なリクエスト");

    const parsed = readJsonBody<{ text?: unknown; emoji?: unknown; id?: unknown }>(event);
    if (!parsed.ok) return parsed.response;
    const body = parsed.body;
    // 一覧に無い絵文字は本文として扱う（上限と切り詰めを必ず通す）
    const emoji = typeof body.emoji === "string" && REACTION_SET.has(body.emoji) ? body.emoji : undefined;
    // 一覧に無い絵文字は本文として扱う（上限と切り詰めを必ず通す）。
    // **文字列のときだけ。** `String(...)` に通していたので、
    // `{"emoji":{"a":1}}` が本文 `"[object Object]"` として保存されていた
    // ——「一覧に無いものは本文」の意図は、文字列で来たときの話
    const rawText = typeof body.text === "string"
        ? body.text
        : (!emoji && typeof body.emoji === "string" ? body.emoji : "");
    const text = truncate(rawText.trim(), TEXT_MAX);
    if (!emoji && !text) return jsonError(400, "返信を入力してください");
    // ひどい言葉は保存しない（App Store 1.2・`contentFilter.ts`）
    const rejected = rejectBlockedText(text);
    if (rejected) return rejected;

    try {
        const story = await loadStory(storyId);
        if (!story) return jsonError(404, "ストーリーが見つかりません");
        const ownerId = story.userId ?? story.uploadedBy;
        // **自分のストーリーには返信できない。** 自分宛ての通知を作る意味が
        // 無い（`viewStory` が本人の閲覧を記録しないのと同じ判断）
        if (ownerId === uid) return jsonError(400, "自分のストーリーには返信できません");
        // **期限切れは「もう無い」。** 行が残っているのは掃除が1時間ごとだから
        if (isStoryExpired(story)) {
            return jsonError(404, "ストーリーが見つかりません");
        }
        // **ブロックされていたら送れない。** ここは返信を足したことで
        // 生まれた「誰でも誰の通知にも文字を送れる」口の出口
        // （1ストーリー10件 × 1日20本）。**404 で返す**——「ブロック
        // されています」と言うと、相手の操作を教えることになる
        // （持ち主でない相手に 404 を返しているのと同じ判断）
        if (ownerId && await isBlocked(ownerId, uid)) return jsonError(404, "ストーリーが見つかりません");
        // **フォローしている人しか返せない。** ストーリーはフォロワーだけが
        // 見るもの（`storyVisibility.ts` の節）。見えないはずのものに反応が
        // 届く＝通知に相手の名前が出るので、ブロックと同じく **404**。
        // 一覧ではなくマーカー1件で確かめる（`isBlocked` と同じ形）
        if (ownerId && ownerId !== uid
            && !await isFollowing(ownerId, uid)) {
            return jsonError(404, "ストーリーが見つかりません");
        }
        // 🔴 **「親しい友達だけ」は名簿に居ない人には 404**（フォローの門と同じ向き。
        // 見えないはずのものに反応が届くと、通知に相手の名前が出る）。読めなければ 404
        if (!await canViewStoryAudience(story, uid)) {
            return jsonError(404, "ストーリーが見つかりません");
        }
        // **「返信を許可」を切っていたら受けない。**
        //
        // こちらは **403 ＋ 理由**。隠す意味が無いため——投稿者が切っていれば
        // 画面には返信の帯自体が出ない（`StoryViewer`）ので、ここに来るのは
        // 切られる前に開いていたタブか直接叩いた場合で、「今は受け付けて
        // いない」と分かる方が親切。公開範囲（上）と違って、**これは相手に
        // 対する態度ではなく投稿ごとの設定**なので伏せる理由が無い。
        if (!storyAllowsReplies(story.allowReplies)) {
            return jsonError(403, "この投稿は返信を受け付けていません");
        }

        // **退会した本人（期限内のトークン）に書かせない**（`liveCaller.ts`）。表示名を引く読みに
        // 墓石の印を相乗りさせる（users を読むのは1回）。ここより上は読むだけ——まだ何も書いていない。
        // 入口で読まないので、形の違い・404・ブロックで断る回は users を読まない（2026-10-18 判断）
        const caller = await readLiveCaller(uid, ["displayName"]);
        if ("gone" in caller) return caller.gone;

        const clientId = isMessageId(body.id) ? body.id : undefined;
        const reply: StoryReply = {
            id: clientId ?? uuidv4(),
            uid,
            name: displayNameOf(caller.row) ?? DEFAULT_NAME,
            ...(emoji ? { emoji } : {}),
            ...(text ? { text } : {}),
            t: new Date().toISOString(),
            ...(clientId ? { rq: uuidv4().slice(0, 8) } : {}),
        };

        // 追記。**読みと書きを条件でつなぐ**——「読んで数える → 無条件に
        // list_append」だと、同時に投げれば全部が「既存0件」を読んで全部通り、
        // 1人あたりの上限が並行実行で消える（`comments.ts` が踏んだ形）。
        //
        // 鍵つきの回は、長さに加えて**最後の1件の id** も条件にする。上限（200件・容量）で古い方を落とす書き込みは
        // 長さが変わらないので、同時に届いた同じ鍵の2回が両方通り、知らせと写しが2つになる
        type TailGuard = { cond: string; names: Record<string, string>; values: Record<string, string> };
        const tailGuard = (existing: readonly StoryReply[]): TailGuard => {
            const last = existing[existing.length - 1];
            if (!clientId || typeof last?.id !== "string") return { cond: "", names: {}, values: {} };
            return {
                cond: ` AND #items[${existing.length - 1}].#rid = :last`,
                names: { "#rid": "id" }, values: { ":last": last.id },
            };
        };
        const appendArgs = (guard: { len: number; tail: TailGuard }) => ({
            TableName: PHOTOS_TABLE,
            Key: { id: storyRepliesId(storyId) },
            UpdateExpression:
                "SET #items = list_append(if_not_exists(#items, :empty), :new), storyId = :sid, updatedAt = :now",
            ConditionExpression: guard.len === 0
                ? "attribute_not_exists(#items) OR size(#items) = :len"
                : `size(#items) = :len${guard.tail.cond}`,
            ExpressionAttributeNames: { "#items": "items", ...guard.tail.names },
            ExpressionAttributeValues: {
                ":new": [reply], ":empty": [], ":sid": storyId, ":now": reply.t, ":len": guard.len, ...guard.tail.values,
            },
            ReturnValues: "UPDATED_NEW" as const,
        });

        let stored: StoryReply[] | undefined;
        for (let attempt = 0; attempt < REPLY_APPEND_RETRIES; attempt++) {
            // 鍵つきの回は1回目から強整合で読む（直前に入った1件を見落とさない。読む回数は同じ）
            const existing = await readReplies(storyId, attempt > 0 || clientId !== undefined);
            // **前回の追記が通っていたら、もう足さない。**
            // 追記がサーバー側では成功したのに応答が失われると、SDK が自前で
            // 再送し（既定 maxAttempts=3）、再送は `size(#items) = :len` に
            // 外れて `ConditionalCheckFailedException` としてここに返る。
            // 気づかずにやり直すと**同じ id の返信が2件入る**。
            // `reply` はループの外で1回だけ作っている（id は `uuidv4()`）ので
            // 見分けられる。`comments.ts` が同じ形で先に踏んで直した側。
            //
            // **上限より先に見る。** 逆にすると、前回の追記でちょうど上限に
            // 達した回に 429 を返すことになる——**保存は成功しているのに
            // 「10件までです」**と言う形で、押した人には何が起きたか分からない。
            const known = existing.find((r) => r.id === reply.id && r.uid === uid);
            if (known) {
                // **前の要求が入れた返信**（送り直し・同時の押し直し）。この要求が今書いて応答だけ落ちた回とは
                // 要求の印（`rq`）で分ける——そちらは知らせがまだなので、下へ進む
                if (clientId && known.rq !== reply.rq) return await sameReplyAgain(story, storyId, ownerId, known, existing.length);
                stored = existing;
                break;
            }
            // ほかの人の返信と id がぶつかった。別の返信として新しい id で足す
            if (existing.some((r) => r.id === reply.id)) reply.id = uuidv4();
            if (existing.filter((r) => r.uid === uid).length >= REPLIES_MAX_PER_USER) {
                return jsonError(429, `このストーリーへの返信は${REPLIES_MAX_PER_USER}件までです`);
            }
            // **入れる前にバイト数で見る。** 追記のあとに切り詰める形だと、
            // 超えた瞬間の書き込みが `ValidationException` で落ち、
            // 「古いものから落ちる」が「新しいものが入らない」に化ける
            const drop = overBudgetCount(existing, reply);
            const kept = [...existing.slice(drop), reply].slice(-REPLIES_MAX);
            const tail = tailGuard(existing);
            try {
                if (drop > 0 || existing.length + 1 > REPLIES_MAX) {
                    // 落とすのと足すのを1回の書き込みで（別々にすると、
                    // 落としただけで足せなかった回に返信が消える）
                    await ddb.send(new UpdateCommand({
                        TableName: PHOTOS_TABLE,
                        Key: { id: storyRepliesId(storyId) },
                        UpdateExpression: "SET #items = :kept, storyId = :sid, updatedAt = :now",
                        ConditionExpression: existing.length === 0
                            ? "attribute_not_exists(#items) OR size(#items) = :len"
                            : `size(#items) = :len${tail.cond}`,
                        ExpressionAttributeNames: { "#items": "items", ...tail.names },
                        ExpressionAttributeValues: {
                            ":kept": kept, ":sid": storyId, ":now": reply.t, ":len": existing.length, ...tail.values,
                        },
                    }));
                } else {
                    await ddb.send(new UpdateCommand(appendArgs({ len: existing.length, tail })));
                }
                stored = kept;
                break;
            } catch (e) {
                if ((e as { name?: string }).name !== "ConditionalCheckFailedException") throw e;
                // 誰かが先に書いた。読み直してやり直す
            }
        }
        if (!stored) return jsonError(409, "混み合っています。もう一度お試しください");

        // 投稿者が数だけ見られるように、ストーリーの行にも数える。
        // **`replyCount` は所有者にしか返さない**（`getStories` が落とす）
        //
        // **この書き込みは、行がまだ在るかの見張りも兼ねている。**
        // 「返信する」と「ストーリーを消す」が同時に走ると、削除が
        // `storyreplies#<id>` → 行 の順に消したあとで、上の追記が
        // **`storyreplies#<id>` を作り直す**（DynamoDB の UpdateItem は
        // キーが無ければ作る）。行が無い文書は `storyFeed` も `story` も
        // `src` も持たないので、GSI にも Scan にも一覧にも出ない
        // ——**どの削除経路からも二度と辿れない**。このテーブルに TTL は無い。
        //
        // `attribute_exists(id)` が落ちたということは、まさにその状態。
        // 追加の読み取りを増やさずに分かるので、ここで掃除する。
        // （きれいに直すなら `TransactWriteItems`（行の ConditionCheck ＋
        //   文書の Update）だが、`comments.ts` から写した構造ごと変わる。
        //   `viewStory` が同じ事故を長いコメント付きで塞いでいる）
        // **通知は件数より先に出す。** この関数の上限は 15 秒（serverless.yml）だが、
        // 件数のやり直しで枠を使い切ると `pushNotification` に届かない
        // ——所有者は「返信が来たこと」すら知れなくなる（ベルの1行が
        // 唯一の手がかり）。通知は件数と独立で、`notify.ts` 側が自前で
        // 握るので投げない。
        //
        // **文字の返信は、DM の会話の最初の1通として残す**（2026-11-09・札 #505）。絵文字だけの
        // リアクションは写さず、今までどおり消える。**best-effort**——写せなくても返信は成功
        // （`mirrorStoryReplyToDm` は投げない）。返信の通知が別に出るので、この写しではプッシュしない。
        //
        // **通知より先に写す**（2026-11-10 判断）。通知に「DM の受信箱に入ったか」（`dmConvId`）を
        // 書くため、写した結果が要る（アプリが受信箱とベルの二重を出さないための印・`notify.ts` の `Notif`）。
        // 写しは読み書き十数回で、件数のやり直し（下）と違い待ち時間を足さない
        // **待つのは `storyReplyTimeouts.mirrorMs` まで**（2026-11-10 判断）。過ぎたら `dmConvId` を付けずに通知を積む
        // （ベルと受信箱の二重は出うるが、知らせが遅れる・消えるよりよい）。打ち切っても写しは裏で続き、
        // 終わったときに二重にはならない——返信の id を冪等の鍵にしている（`sendDm` が同じ id の通を足さない）
        const mirror = await mirrorReply(storyId, ownerId, reply);
        if (ownerId) {
            await pushNotification(ownerId, {
                type: "storyreply",
                photoId: storyId,
                photoSrc: String(story.src ?? ""),
                byName: reply.name,
                byId: uid,
                t: reply.t,
                // 文字の返信か、絵文字だけの反応か（文字と絵文字の両方なら文字）
                replyKind: reply.text ? "text" : "reaction",
                // **受け取った人のふつうの受信箱に入ったときだけ**。リクエストの棚に入った回は付けない
                // ——リクエストはバッジにも出ないので、ベルの行が唯一の知らせになる
                ...(mirror?.mirrored && mirror.delivered === "inbox" ? { dmConvId: mirror.convId } : {}),
            });
        }

        //
        // **一時的な失敗ではやり直す。** 握って先へ進むと、返信は保存された
        // のに数だけ据え置きになる。**最初の1件でそれが起きると `replyCount` が
        // 付かず、`StoryViewer` はその数が 0 ならボタンを出さない**
        // ——返信一覧を開く入口は他に無いので、**所有者はその返信を読む手段を
        // 失う**（ストーリーが消えるまで気づけない）。
        // やり直しの形は `follow.ts` の `updateFollowing` に揃える。
        // **CCF はやり直さない**——あれは「行が消えた」で、待っても戻らない。
        //
        // **やり直すときは数を読み直す。** `stored.length` は**追記した瞬間**の
        // 長さで固定されているので、待っている間に別の人の返信が入って
        // `replyCount` が先に進んでいると、古い数で**上書きして巻き戻す**
        // （その人の返信がバッジから消える）。`follow.ts` の `updateFollowing` が
        // やり直しのたびに読み直しているのと同じ理由——形だけ写して
        // **読み直しを置いてきていた**。読むのは失敗した回だけ。
        //
        // **条件式で単調にするのは駄目**（`replyCount < :n` を足す等）。
        // 下の CCF は「**行が消えた**」と読んで `storyreplies#` を丸ごと
        // 消すので、「行は在るが数が大きい」でも CCF になった瞬間に
        // **生きている返信が全部消える**。条件は `attribute_exists(id)` だけに保つ。
        let count = stored.length;
        for (let attempt = 0; attempt <= COUNT_WRITE_RETRIES; attempt++) {
            if (attempt > 0) {
                // 読めなければ手元の数のまま（撃たないより撃つ方がまし）
                const fresh = await readReplies(storyId, true).catch((e) => {
                    console.error(`postStoryReply: 数の読み直しに失敗（${storyId}）:`, e);
                    return null;
                });
                if (fresh) count = fresh.length;
            }
            try {
                await ddb.send(new UpdateCommand({
                    TableName: PHOTOS_TABLE,
                    Key: { id: storyId },
                    UpdateExpression: "SET replyCount = :n",
                    // **棚へ移った行にも書かない。** 期限を見てから追記するまでの
                    // 間に掃除がアーカイブへ移すと、消したはずの返信の文書を上の
                    // 追記が作り直し、ここが数を戻す。条件が外れれば下の CCF の
                    // 枝が文書を片付ける（「行が消えた」と同じ扱いでよい——
                    // どちらも、もう誰にも見せない行）
                    ConditionExpression: "attribute_exists(id) AND attribute_not_exists(archivedAt)",
                    ExpressionAttributeValues: { ":n": count },
                }));
                break;
            } catch (e) {
                if ((e as { name?: string }).name === "ConditionalCheckFailedException") {
                    // 行が消えたか、棚へ移った（`archivedAt` が刻まれた）。後者は
                    // 期限直前の返信と毎時の掃除が重なる**正常な経路**なので、
                    // error では鳴らさない（本物の失敗が埋もれる）
                    console.warn(`postStoryReply: 行が消えたか棚へ移っていました（${storyId}）`);
                    // 行が消えている＝いま作り直した文書は誰も辿れない。片付ける
                    await ddb.send(new DeleteCommand({ TableName: PHOTOS_TABLE, Key: { id: storyRepliesId(storyId) } }))
                        .catch((e2) => console.error(`postStoryReply: 孤児の掃除に失敗（${storyId}）:`, e2));
                    break;
                }
                console.error(`postStoryReply: 件数を書けませんでした（${storyId}・${attempt + 1}回目）:`, e);
                if (attempt < COUNT_WRITE_RETRIES) {
                    await new Promise((r) => setTimeout(r, COUNT_RETRY_BASE_MS * 2 ** attempt * (0.5 + Math.random())));
                }
            }
        }

        return replyDone(reply, mirror);
    } catch (e) {
        console.error("postStoryReply error:", e);
        return jsonError(500, "送信に失敗しました");
    }
};

/** 文字の返信を DM の会話へ写す（絵文字だけなら写さず null）。待つのは `mirrorMs` まで。返信の id が鍵なので何度呼んでも1通 */
async function mirrorReply(storyId: string, ownerId: string | undefined, reply: StoryReply): Promise<StoryMirror | null> {
    if (!ownerId || !reply.text) return null;
    return withTimeout(
        mirrorStoryReplyToDm({ from: reply.uid, to: ownerId, text: reply.text, replyId: reply.id, name: reply.name, storyId }),
        storyReplyTimeouts.mirrorMs,
        { mirrored: false, code: "timeout" } as const,
    );
}

/**
 * 送れたときの返事。**DM に写ったか**（2026-11-10・iOS の「送りました ›メッセージを見る」）は、写ったら会話 ID だけ、
 * 写らなかったら `dm: null` と理由（`dmSkipped`）。**相手の受信箱かリクエストの棚かは出さない**
 * （相手が自分をフォローしているかが読み取れる・`SendOk.delivered`）
 */
function replyDone(reply: StoryReply, mirror: StoryMirror | null) {
    const dmFields = mirror?.mirrored
        ? { dm: { conversationId: mirror.convId } }
        : { dm: null, dmSkipped: mirror ? mirror.code : (reply.text ? "error" : "reaction") };
    return json(200, { success: true, reply: publicReply(reply), ...dmFields });
}

/**
 * 同じ鍵の送り直しへの返事。返信は足さず、知らせも出さない。
 *
 * **初めの回が途中で落ちて欠けた物だけ補う**（鍵が無かった頃は、送り直しが別の1件になって届いていた。
 * 何もしないと「送れた」と答えたまま、写しや数が永久に欠ける）:
 *   - DM の写し: もう一度写す。`sendDm` が同じ id の通を足さず、未読も二重に数えず、受信箱の行だけ欠けていれば直す。
 *     取り消した通は返信の行も消えているので、ここには来ない（`unsendMessage`）
 *   - 返信の数: 一度も書けていないとき（投稿者が返信の一覧を開けない）だけ書く
 */
async function sameReplyAgain(
    story: StoryItem, storyId: string, ownerId: string | undefined, reply: StoryReply, count: number,
) {
    const mirror = await mirrorReply(storyId, ownerId, reply);
    if (typeof story.replyCount !== "number") {
        await ddb.send(new UpdateCommand({
            TableName: PHOTOS_TABLE,
            Key: { id: storyId },
            UpdateExpression: "SET replyCount = :n",
            // 同時に走っている初めの回が書いた、より新しい数を戻さない
            ConditionExpression: "attribute_exists(id) AND attribute_not_exists(archivedAt) AND attribute_not_exists(replyCount)",
            ExpressionAttributeValues: { ":n": count },
        })).catch((e) => {
            if ((e as { name?: string }).name !== "ConditionalCheckFailedException") {
                console.error(`postStoryReply: 送り直しで件数を補えませんでした（${storyId}）:`, e);
            }
        });
    }
    return replyDone(reply, mirror);
}

/** GET /stories/{id}/replies — 届いた返信（投稿者だけ） */
export const getStoryReplies: APIGatewayProxyHandlerV2WithJWTAuthorizer = async (event) => {
    const callerId = getUserId(event);
    const storyId = event.pathParameters?.id;
    if (!callerId || !storyId) return jsonError(400, "不正なリクエスト");

    try {
        const story = await loadStory(storyId);
        if (!story) return jsonError(404, "ストーリーが見つかりません");
        // **返信は公開の議論ではない。** 所有者以外には返さない
        // （`getStoryViewers` と同じ）
        if ((story.userId ?? story.uploadedBy) !== callerId) return jsonError(403, "権限がありません");
        // **期限が切れたら、届いた返信も読めない。** 文書を消すのは掃除
        // （最長およそ1時間後。アーカイブへ移す行はそのときに消す）なので、
        // その間もここで出さない。返信は相手が「24時間で消える」つもりで
        // 送った文章——期限を過ぎて本人が読める窓を作らない
        if (isStoryExpired(story)) {
            return json(200, { items: [], count: 0 }, NO_STORE);
        }

        const all = await readReplies(storyId);

        // **ブロックした相手の返信は出さない（両向き）。**
        //
        // `postStoryReply` が断るのは**これから来るぶん**だけ。返信は
        // `{uid, name}` を書き込みの時点で焼き込むので、ブロックしても
        // **それまでに届いたぶんは名前つきで残る**（ストーリーの残り寿命＝
        // 最大24時間）。通知・閲覧者と同じ型。
        //
        // **窓を切る前に落とす。** ただし**今この順序で結果が変わることは無い**
        // ——`postStoryReply` が保存の時点で必ず `slice(-REPLIES_MAX)` を通す
        // ので（190行）、`all` が200件を超える状態はどの書き込み経路からも
        // 作れない。順序をこちらにしておくのは、書き込み側の上限が外れても
        // 読み側が壊れないようにするため（**現に効いている修正ではない**）。
        //
        // **バッジ（`replyCount`）も同じふるいを通す。** 通していなかった頃は
        // 「返信 1件」を押すと「まだ返信はありません」になった
        // ——ブロックの導線は**返信一覧の中にしか無い**ので、
        // 「返信1件 → 読む → ブロック」といういちばん起きる筋で必ずそうなる。
        // 揃えるのは `getStories` 側（`storyReplyCounts`）。
        const hidden = all.length === 0
            ? new Set<string>()
            // 読めなければ一覧は返す（`getStories` と同じ判断）
            : await hiddenUserIds(callerId).catch((e) => {
                console.error("getStoryReplies: ブロック一覧を読めませんでした:", e);
                return new Set<string>();
            });
        const visible = hidden.size === 0 ? all : all.filter((r) => !hidden.has(r.uid));
        const items = visible.slice(-REPLIES_MAX).reverse().map(publicReply);   // 末尾追記なので後ろが新しい
        // 退会した人の名前は出さない（`getComments` と同じ）。0件なら引きに行かない
        const gone = items.length === 0 ? new Set<string>() : withUnreadAsDeleted(await deletedAmong(items.map((r) => r.uid)));
        const safeItems = gone.size === 0
            ? items
            : items.map((r) => (gone.has(r.uid) ? { ...r, name: DELETED_USER_NAME, deleted: true } : r));
        // 本人向けの内容。共有キャッシュに載せない
        // `count` も落としたあとの数（この応答の中で食い違わせない）
        return json(200, { items: safeItems, count: visible.length }, NO_STORE);
    } catch (e) {
        console.error("getStoryReplies error:", e);
        return jsonError(500, "取得に失敗しました");
    }
};

/**
 * 返信の通報の行のキー。**1人1つの返信につき1件**（押し直しは上書き）。
 *
 * 置き場は写真の通報と同じ `report#` の頭（2026-12-07 判断・札 journey.photo-ios#782）。新しい表・GSI は作らない。
 * 質問スタンプの答えの通報（`report#<ID>#answer#…`・`storyAnswers.ts`）と同じ形で、語だけ `reply` にする
 */
export const reportReplyKey = (storyId: string, replyId: string, reporterId: string) =>
    `report#${storyId}#reply#${replyId}#${reporterId}`;

/**
 * POST /stories/{id}/replies/{replyId}/report — 届いた返信1件を通報する（**投稿者だけ**・札 journey.photo-ios#782）。
 *
 * 前はアプリがメールのアプリを開いていた（返信を通報する口が無かった）。質問スタンプの答えの通報
 * （`reportStoryAnswer`）と同じ形にそろえる:
 *   - 返信を読めるのは投稿者だけ（`getStoryReplies`）なので、通報できるのも投稿者だけ。ほかの人には 404（在るかを教えない）
 *   - 理由は写真の通報と同じ許可リスト、補足は 500 字まで。退会した本人は書けない
 *   - **自分の返信は通報できない**（自分のストーリーには返信できないので、ふつうは来ない。来たら 400）
 *   - **ブロックした相手の返信も受け付ける**（ブロックした直後に通報するのがふつう。写真の通報と同じ）
 *   - **1日の回数の上限は置かない**（写真の通報にも無い）。行は「1人1返信に1件」で、返信は1本 200 件まで
 *   - ストーリーも返信も24時間で消えるので、**返信の本文・絵文字・返した人の uid と名前を行に写す**
 *     （消えたあとに運営が読めないと通報が成り立たない）。受け付けたことだけ返す
 */
export const reportStoryReply: APIGatewayProxyHandlerV2WithJWTAuthorizer = async (event) => {
    const me = getUserId(event);
    const storyId = event.pathParameters?.id;
    const replyId = event.pathParameters?.replyId;
    if (!me || !storyId || !replyId) return jsonError(400, "不正なリクエスト");
    // 行 ID の区切りを混ぜない（`report.ts`・`reportStoryAnswer` と同じ線）
    if (storyId.includes("#") || replyId.includes("#")) return jsonError(404, "返信が見つかりません");

    const parsed = readJsonBody<{ reason?: unknown; note?: unknown }>(event);
    if (!parsed.ok) return parsed.response;
    const body = parsed.body;
    if (!isReportReason(body.reason)) return jsonError(400, "理由を選んでください");
    // 退会した本人（期限内のトークン）に書かせない（`report.ts` と同じ）
    const gone = await assertLiveCaller(me);
    if (gone) return gone;

    try {
        const story = await loadStory(storyId);
        // 投稿者以外には「無い」（返信の実在を探らせない）
        if (!story || (story.userId ?? story.uploadedBy) !== me) return jsonError(404, "返信が見つかりません");
        const reply = (await readReplies(storyId, true)).find((r) => r.id === replyId);
        if (!reply) return jsonError(404, "返信が見つかりません");
        if (reply.uid === me) return jsonError(400, "自分の返信は通報できません");

        const note = sanitizeText(body.note, REPORT_NOTE_MAX);
        // 条件なし。押し直しは上書き（1人1つの返信につき1件に保たれ、知らせは初めの1回だけ・`saveReport`）
        await saveReport({
            id: reportReplyKey(storyId, replyId, me),
            photoId: storyId,
            replyId,
            reporterId: me,
            // **通報された中身の持ち主は返した人**（`report.ts` の `ownerId` と同じ意味）
            ownerId: reply.uid,
            reason: body.reason,
            ...(note ? { note } : {}),
            story: true,
            storyReply: true,
            ...(reply.text ? { replyText: reply.text } : {}),
            ...(reply.emoji ? { replyEmoji: reply.emoji } : {}),
            ...(reply.name ? { replyName: reply.name } : {}),
            createdAt: new Date().toISOString(),
        }, { kind: "storyReply", targetId: reply.uid });
        return json(200, { success: true });
    } catch (e) {
        console.error("reportStoryReply failed:", (e as Error)?.name);
        return jsonError(500, "通報を受け付けられませんでした");
    }
};
