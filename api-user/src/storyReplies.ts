import { rejectBlockedText } from "./contentFilter";
import type { APIGatewayProxyHandlerV2WithJWTAuthorizer } from "aws-lambda";
import { UpdateCommand, DeleteCommand } from "@aws-sdk/lib-dynamodb";
import { v4 as uuidv4 } from "uuid";
import { ddb, PHOTOS_TABLE } from "./dynamodb";
import { isConditionFailed } from "./writeResult";
import { getRow } from "./getRow";
import { withTimeout } from "./withTimeout";
import { getUserId, jsonError, json, NO_STORE, readJsonBody } from "./http";
import { pushNotification, displayNameOf, DEFAULT_NAME } from "./notify";
import { truncate, sanitizeText } from "./sanitize";
import { storyAllowsReplies } from "./storyVisibility";
import { isStoryExpired } from "./storyExpiry";
import { readLiveCaller, assertLiveCaller } from "./liveCaller";
import { isMessageId, mirrorStoryReplyToDm, type StoryMirror } from "./dm";
import { isReportReason, REPORT_NOTE_MAX, saveReport } from "./report";
import { hiddenOrNone } from "./hiddenOrNone";
import { canReachStory, loadStory, maskDeletedNames, storyOwnerOf, type StoryRow } from "./storyGate";

/**
 * ストーリーへの返信とリアクション。
 *
 * 保存の形はコメント（`comments.ts`）と同じ: ストーリーごとに1つの文書（`storyreplies#<storyId>`）に追記する。
 *
 * **コメントと違うところ**（意図的な差）:
 *   - **読めるのは投稿者だけ**（`getStoryReplies` はほかの人に 403）
 *   - **自分のストーリーには返信できない**
 *   - **期限切れには返信できない**（行は掃除まで残る）
 *   - **絵文字1つだけの返信を許す**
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
 * **自由入力にしない**（本文の上限をすり抜ける2本目の入口になる）。一覧に無いものは本文として扱う。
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
 * 本文はもう入っているので、諦めると**バッジが出ず、所有者がその返信に辿り着けない**。
 */
const COUNT_WRITE_RETRIES = 3;
const COUNT_RETRY_BASE_MS = 25;
/** 1人が1つのストーリーに送れる数。絞らないと、1人が輪（200件）を埋めて他の人の返信を押し出せる。 */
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
    const items = (await getRow(storyRepliesId(storyId), { strong: consistent }))?.items;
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
 * 自分のストーリーに届いた数を、返信の文書から数える（`getStories` が使う）。
 * 行の `replyCount` にはブロックした相手の分も入っているので、一覧（`getStoryReplies`）と同じふるいを通す
 * （揃えないと「返信 1」を押して「まだ返信はありません」になる）。
 *
 * **読めなければ null**（呼ぶ側は行の数をそのまま使う）。0 に倒すと、返信を読む唯一の入口が消える。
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

/**
 * POST /stories/{id}/replies — 返信またはリアクションを送る（認証必要）。本文 `{ text?, emoji?, id? }`。
 *
 * `id` は送り直しで二重にしない鍵（形は DM の `id` と同じ）。**同じ人の同じ id の返信がもう在れば、
 * 足しも知らせもせず、初めと同じ形の 200 を返す**（`sameReplyAgain`）。
 * ほかの人の返信とぶつかったら新しい id を振る。形が違う id は無いものとして扱う
 */
export const postStoryReply: APIGatewayProxyHandlerV2WithJWTAuthorizer = async (event) => {
    const uid = getUserId(event);
    const storyId = event.pathParameters?.id;
    if (!uid || !storyId) return jsonError(400, "不正なリクエスト");

    const parsed = readJsonBody<{ text?: unknown; emoji?: unknown; id?: unknown }>(event);
    if (!parsed.ok) return parsed.response;
    const body = parsed.body;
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
        const ownerId = storyOwnerOf(story);
        // **自分のストーリーには返信できない。** 自分宛ての通知を作る意味が
        // 無い（`viewStory` が本人の閲覧を記録しないのと同じ判断）
        if (ownerId === uid) return jsonError(400, "自分のストーリーには返信できません");
        // **期限切れは「もう無い」。** 行が残っているのは掃除が1時間ごとだから
        if (isStoryExpired(story)) {
            return jsonError(404, "ストーリーが見つかりません");
        }
        // 見えないはずのものに反応が届くと、通知に相手の名前が出る。理由を言わずに 404
        if (!await canReachStory(story, uid)) return jsonError(404, "ストーリーが見つかりません");
        // **「返信を許可」を切っていたら受けない。** 相手への態度ではなく投稿の設定なので、
        // 公開範囲（上）と違って **403 ＋ 理由**で伝える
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

        // 追記。**読みと書きを条件でつなぐ**（無いと、同時に投げた全部が上限を通る）。
        // 鍵つきの回は、長さに加えて**最後の1件の id** も条件にする——上限で古い方を落とす書き込みは長さが変わらず、
        // 同時に届いた同じ鍵の2回が両方通る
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
            // **前回の追記が通っていたら、もう足さない**（応答が失われて SDK が再送すると、条件に外れてここに来る）。
            // **上限より先に見る。** 逆だと、保存できているのに 429 を返す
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
                if (!isConditionFailed(e)) throw e;
                // 誰かが先に書いた。読み直してやり直す
            }
        }
        if (!stored) return jsonError(409, "混み合っています。もう一度お試しください");

        // 投稿者が数だけ見られるように、ストーリーの行にも数える（所有者にしか返さない）。
        //
        // **この書き込みは、行がまだ在るかの見張りも兼ねる。** 「ストーリーを消す」と同時に走ると、上の追記が
        // 消えた文書を作り直す。`attribute_exists(id)` が落ちたらその状態なので、ここで掃除する
        // （放っておくと、どの経路からも辿れない）。
        //
        // **順番は、DM の写し → 通知 → 件数。** 件数のやり直しで枠（15秒）を使い切っても、知らせは出るように。
        //
        // 文字の返信は、DM の会話の1通として写す（絵文字だけのリアクションは写さない）。**best-effort** で、
        // 写せなくても返信は成功。通知に「DM の受信箱に入ったか」（`dmConvId`）を書くので、通知より先に写す。
        // 待つのは `storyReplyTimeouts.mirrorMs` まで。過ぎても写しは裏で続き、返信の id が鍵なので二重にならない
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

        // **一時的な失敗ではやり直す**（最初の1件で数が付かないと、所有者が返信を読めない）。
        // **CCF はやり直さない**（「行が消えた」なので、待っても戻らない）。
        //
        // **やり直すときは数を読み直す**（待つ間に別の返信が入ると、古い数で巻き戻す）。
        // **`replyCount < :n` のような条件を足してはいけない**——CCF を「行が消えた」と読んで
        // `storyreplies#` を丸ごと消すので、生きている返信が全部消える。条件は `attribute_exists(id)` だけに保つ。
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
                if (isConditionFailed(e)) {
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
    story: StoryRow, storyId: string, ownerId: string | undefined, reply: StoryReply, count: number,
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
            if (!isConditionFailed(e)) {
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
        if (storyOwnerOf(story) !== callerId) return jsonError(403, "権限がありません");
        // **期限が切れたら、届いた返信も読めない。** 文書を消すのは掃除
        // （最長およそ1時間後。アーカイブへ移す行はそのときに消す）なので、
        // その間もここで出さない。返信は相手が「24時間で消える」つもりで
        // 送った文章——期限を過ぎて本人が読める窓を作らない
        if (isStoryExpired(story)) {
            return json(200, { items: [], count: 0 }, NO_STORE);
        }

        const all = await readReplies(storyId);

        // **ブロックした相手の返信は出さない（両向き）。** 返信は送った時点の `{uid, name}` を持つので、
        // ブロックの前に届いたぶんは読むときに落とす。窓を切る前に落とす。
        // バッジ（`replyCount`）も同じふるいを通す（`storyReplyCounts`）
        const hidden = all.length === 0
            ? new Set<string>()
            // 読めなければ一覧は返す（`getStories` と同じ判断）
            : await hiddenOrNone(callerId, "getStoryReplies");
        const visible = hidden.size === 0 ? all : all.filter((r) => !hidden.has(r.uid));
        const items = visible.slice(-REPLIES_MAX).reverse().map(publicReply);   // 末尾追記なので後ろが新しい
        // 本人向けの内容。共有キャッシュに載せない
        // `count` も落としたあとの数（この応答の中で食い違わせない）
        return json(200, { items: await maskDeletedNames(items), count: visible.length }, NO_STORE);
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
        if (!story || storyOwnerOf(story) !== me) return jsonError(404, "返信が見つかりません");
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
