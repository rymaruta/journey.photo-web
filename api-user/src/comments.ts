import { rejectBlockedText } from "./contentFilter";
import type { APIGatewayProxyHandlerV2, APIGatewayProxyHandlerV2WithJWTAuthorizer } from "aws-lambda";
import { GetCommand, UpdateCommand } from "@aws-sdk/lib-dynamodb";
import { v4 as uuidv4 } from "uuid";
import { ddb, PHOTOS_TABLE } from "./dynamodb";
import { getUserId, jsonError, json, readJsonBody } from "./http";
import { reserveComment } from "./dayUse";
import { pushNotification, displayNameOf, DEFAULT_NAME, deletedAmong, withUnreadAsDeleted, DELETED_USER_NAME, scrubCommentNotifText } from "./notify";
import { commentExcerpt } from "./commentExcerpt";
import { truncate } from "./sanitize";
import { isBlocked } from "./blockCheck";
import { canViewPhoto } from "./restrictedFeed";
import { readLiveCaller } from "./liveCaller";
import { parseMentionIds, resolveCommentMentions, type CommentMention } from "./commentMentions";

// 写真コメント。
// ストレージ: "comments#<photoId>" の list ドキュメント（notifs と同型）に
// list_append で追記。写真 item の commentCount を原子加算。
// 単一PKテーブルなので prefix Query は使えず、写真ごとの1ドキュメントに集約する。

export type Comment = {
    id: string;
    uid: string;
    name: string;
    text: string;
    t: string;
    /**
     * **返信の相手**（2026-11-11 owner 承認・journey.photo-ios#541 の ②）。返信したときだけ持つ
     * （既存のコメント・返信でないコメントは持たない＝古いアプリ・Web は読まずにふつうのコメントとして出す）。
     * `name` は返信した時点の相手の表示名の写し（読むときに退会した人は伏せる）。
     * 並びは今までどおり時刻順で、画面が「返信」として1段下げて出す
     */
    replyTo?: CommentReplyTo;
    /**
     * **このコメントにいいねした人の id**（2026-12-12・コメントにいいね）。いいねがあるときだけ持つ。
     * 既にある行の種類（`comments#<写真ID>` の要素）に足した新しい欄で、表も索引も足していない。
     * 書くのは `commentLikes.ts` だけ。🔴 **画面へはこの一覧を返さない**（誰が押したかは見せない）。
     * 読む口は `toClientComment` で数と「自分が押したか」「投稿した人が押したか」に置き換える
     */
    likedBy?: string[];
    /**
     * **このコメントで呼んだ人**（@名前・2026-12-14・journey.photo-ios#901）。呼んだときだけ持つ。
     * 既にある行の種類に足した欄で、表も索引も足していない。名前は呼んだ時点の写し（読むときに退会した人は伏せる）。
     * 本文には画面が `@名前` を入れる。古いアプリと Web は欄を読まず、本文をそのまま出す
     */
    mentions?: CommentMention[];
};

export type CommentReplyTo = { id: string; uid: string; name: string };

/** 受け取った返信先の id の形（`uuidv4`）。形の違う値は断る。コメントへのいいね（`commentLikes.ts`）も使う */
export const COMMENT_ID_RE = /^[A-Za-z0-9_-]{1,64}$/;

/**
 * 返信の相手を決める。**相手のコメントがもう無い（消された・輪から落ちた）なら返信にしない**
 * （本文はふつうのコメントとして残す。書いたものを捨てない・2026-11-11 判断）
 */
export function resolveReplyTo(existing: readonly Comment[], replyToId: string | undefined): CommentReplyTo | undefined {
    if (!replyToId) return undefined;
    const target = existing.find((c) => c.id === replyToId);
    if (!target || typeof target.uid !== "string" || !target.uid) return undefined;
    return { id: target.id, uid: target.uid, name: typeof target.name === "string" ? target.name : "" };
}

const COMMENTS_MAX = 200;   // 保持する上限（書き込み時に切り詰め・読み取りもこの数）
/**
 * 1人がひとつの写真に付けられる数の上限。
 *
 * 上限200の輪（古いものから落ちる）なので、1人が200件書けば
 * **その写真の議論を全部消せる**。履歴もどこにも残らない。
 * 200回のリクエストで他人のコメント欄を無に帰せるのは、
 * 会話の場としてもたない。1人あたりを絞れば、この経路は塞がる。
 */
const COMMENTS_MAX_PER_USER = 10;
/** 追記が競合したときのやり直し回数（同時投稿はすぐ収まる） */
const COMMENT_APPEND_RETRIES = 3;
const DELETE_RETRIES = 3;   // 削除の添字がずれたときの読み直し回数
const TEXT_MAX = 500;
/**
 * `comments#<photoId>` の item に許すバイト数。
 *
 * **件数だけでは DynamoDB の 400KB を守れない。** 上限は
 * `COMMENTS_MAX`(200) × `TEXT_MAX`(500) × 表示名(100) で、日本語は
 * 1文字3バイトなので 200 × (1500 + 300 + id/uid/日時 ≈ 150) ≈ 390KB
 * ——**余裕が数%しかない**。しかも切り詰めは追記の**あと**に走るので、
 * 超えた瞬間の `UpdateCommand` が `ValidationException` で落ち、
 * **その写真には以後1件もコメントできなくなる**（誰かが消すまで、
 * 毎回500が返る）。件数の上限は「古いものから落ちる」と言っているのに、
 * 実際には「新しいものが入らない」に化ける。
 *
 * そこで**追記の前に**バイト数で見て、入らなければ古い方から落とす。
 * 350KB は 400KB に対して 50KB の余白（id・photoId・updatedAt と、
 * DynamoDB が属性名ぶんに使う分）。
 */
export const ITEM_BUDGET_BYTES = 350 * 1024;

/**
 * `next` を足しても収まるように、**古い方から**落とす件数を返す。
 * 落とす必要が無ければ 0。
 */
export function overBudgetCount(existing: readonly Comment[], next: Comment): number {
    const size = (arr: readonly Comment[]) => Buffer.byteLength(JSON.stringify(arr), "utf8");
    let drop = 0;
    while (drop < existing.length && size([...existing.slice(drop), next]) > ITEM_BUDGET_BYTES) drop++;
    return drop;
}

export const commentsId = (photoId: string) => `comments#${photoId}`;

export async function readComments(photoId: string, consistent = false): Promise<Comment[]> {
    // やり直しのときだけ強整合で読む。既定の結果整合だと、競合した直後の
    // 読み直しが**競合前の状態**を返し、同じ長さでまた条件が外れる
    // （待ち時間ゼロで即読み直すので当たりやすい）。上限の健全性は条件式が
    // 守るので壊れないが、正規の利用者に 409 が出やすくなる。
    const res = await ddb.send(new GetCommand({
        TableName: PHOTOS_TABLE,
        Key: { id: commentsId(photoId) },
        ...(consistent ? { ConsistentRead: true } : {}),
    }));
    const items = res.Item?.items;
    return Array.isArray(items) ? (items as Comment[]) : [];
}

/** 要素が持つ呼んだ人（壊れた値は数えない） */
function mentionsOf(c: Pick<Comment, "mentions">): CommentMention[] {
    return Array.isArray(c.mentions)
        ? c.mentions.filter((m): m is CommentMention => !!m && typeof m.uid === "string" && typeof m.name === "string")
        : [];
}

/** 要素が持ついいねした人の id（壊れた値は数えない）。`commentLikes.ts` も使う */
export function likersOf(c: Pick<Comment, "likedBy">): string[] {
    return Array.isArray(c.likedBy) ? c.likedBy.filter((x): x is string => typeof x === "string") : [];
}

/** 画面へ返すコメントの形。いいねの一覧の代わりに、数と2つの印を持つ */
export type ClientComment = Omit<Comment, "likedBy"> & {
    /** いいねの数（無ければ 0） */
    likeCount: number;
    /** 読んでいる本人がいいねしたか。未認証の口では必ず false */
    likedByMe: boolean;
    /** 写真を投稿した人がいいねしたか（画面の「投稿した人がいいね」の印） */
    likedByOwner: boolean;
};

/**
 * 保存している形を、画面へ返す形にする。**`likedBy`（いいねした人の id の一覧）は返さない**。
 *
 * `viewerId` が無い（未認証の口）と `likedByMe` は必ず false。未認証の口は共有キャッシュ
 * （`s-maxage`）に載るので、人ごとに違う値を入れると他人の状態が配られる。
 * `likedByOwner` は誰が読んでも同じ値なので、どちらの口でも返す
 */
export function toClientComment<T extends Comment>(c: T, viewerId: string | undefined, ownerId: string | undefined): Omit<T, "likedBy"> & ClientComment {
    const likers = likersOf(c);
    const rest: Omit<T, "likedBy"> & { likedBy?: unknown } = { ...c };
    delete rest.likedBy;
    return {
        ...rest,
        likeCount: likers.length,
        likedByMe: viewerId !== undefined && likers.includes(viewerId),
        likedByOwner: ownerId !== undefined && ownerId !== "" && likers.includes(ownerId),
    };
}

/**
 * コメント一覧を組み立てる（新しい順で最大200件）。読む口2つの中身。
 *
 * `viewerId` が無い（未認証の口）と、公開範囲を絞った写真は読めない。
 * 有る（認証つきの口）と、一覧（`/feed/restricted`）と同じ判定で読める。
 */
async function commentsResponse(photoId: string, viewerId: string | undefined, label: string) {
    try {
        // 写真の状態を先に見る。ここが素通しだったので、
        //   - 非公開に戻した写真のコメントが誰でも読めたまま
        //   - 削除された写真・退会した人の写真のコメントも読めたまま
        // だった。投稿側（postComment）は同じ条件で弾いているのに、
        // 読み取り側だけ何も見ていなかった。
        // 「不適切なコメントが付いたので非公開にする」が効かない状態。
        const photoRes = await ddb.send(new GetCommand({ TableName: PHOTOS_TABLE, Key: { id: photoId } }));
        const photo = photoRes.Item as {
            src?: string; published?: boolean; story?: boolean; userId?: string; uploadedBy?: string; audience?: unknown;
        } | undefined;
        if (!photo?.src || photo.published === false || photo.story === true) {
            return jsonError(404, "写真が見つかりません");
        }
        // **公開範囲を絞った写真（フォロワーのみ・親しい友達）は、見せてよい相手だけ。**
        // 未認証の口では閲覧者が分からない＝判定できないので一律で読ませない。
        // 以前は `published` と `story` しか見ていなかったので、写真の ID を
        // 知った人（元フォロワーなど）が限定写真のコメントを誰でも読めた（S-1）。
        // 「無い」と同じ 404 にする（絞った写真が在ること自体を教えない）
        if (!await canViewPhoto(photo, viewerId)) {
            return jsonError(404, "写真が見つかりません");
        }

        const all = await readComments(photoId);
        const items = all.slice(-COMMENTS_MAX).reverse(); // 末尾追記なので後ろが新しい

        // **退会した人の名前は出さない。**
        // このAPIは未認証で読めるのに、投稿者の生死を見ていなかったので、
        // 退会したあとも本文と**表示名**が誰でも読めるまま残っていた。
        // 退会でプロフィールは墓石になるのに、コメントだけ取り残される形。
        // account.ts が「各写真に散在する自分のコメント」をスコープ外と
        // 明記している（per-user インデックスが無く全 Scan が要る）ので、
        // 掃除役は別枠。読むときに伏せるのが当座の手。
        //
        // uid は伏せない——`/users/<sub>` は公開ルートで photos.json にも
        // 載るので、sub は秘密ではない（userProfile.ts のコメント参照）。
        // 画面側は `deleted` を見てプロフィールへの導線を出さない。
        // コメントが無ければ引きに行かない
        // 返信の相手の名前（写し）も同じく伏せる（`replyTo.uid` も一緒に引く）
        // 呼んだ人の名前（写し）も同じく伏せる
        const gone = items.length === 0 ? new Set<string>() : withUnreadAsDeleted(await deletedAmong([
            ...items.map((c) => c.uid),
            ...items.map((c) => c.replyTo?.uid).filter((u): u is string => typeof u === "string"),
            ...items.flatMap((c) => mentionsOf(c).map((m) => m.uid)),
        ]));
        // いいねは数と印だけにして返す（`toClientComment`。いいねした人の id の一覧は返さない）。
        // 持ち主は `userId ?? uploadedBy`（postComment・deleteComment と同じ）
        const ownerRaw = photo.userId ?? photo.uploadedBy;
        const ownerId = ownerRaw ? String(ownerRaw) : undefined;
        const safeItems = items.map((c) => {
            const replyTo = c.replyTo && gone.has(c.replyTo.uid)
                ? { ...c.replyTo, name: DELETED_USER_NAME, deleted: true }
                : c.replyTo;
            const mentions = mentionsOf(c).some((m) => gone.has(m.uid))
                ? mentionsOf(c).map((m) => (gone.has(m.uid) ? { ...m, name: DELETED_USER_NAME, deleted: true } : m))
                : c.mentions;
            const base = replyTo === c.replyTo && mentions === c.mentions ? c : { ...c, replyTo, mentions };
            const masked = gone.has(c.uid) ? { ...base, name: DELETED_USER_NAME, deleted: true } : base;
            return toClientComment(masked, viewerId, ownerId);
        });
        // 未認証の口は誰に対しても同じ答えなので共有キャッシュに載せてよい。
        // 認証つきの口は**利用者ごとの答え**（絞った写真を読めるかが人で違う）
        return json(200, { items: safeItems, count: all.length }, {
            "Cache-Control": viewerId === undefined ? "public, s-maxage=15" : "private, no-store",
        });
    } catch (e) {
        console.error(`${label} error:`, e);
        return jsonError(500, "取得に失敗しました");
    }
}

// GET /photos/{id}/comments — コメント一覧（公開）。新しい順で最大200件。
// **公開範囲を絞った写真は 404**（閲覧者が分からないため）。そちらは下の口で読む
export const getComments: APIGatewayProxyHandlerV2 = async (event) => {
    const photoId = event.pathParameters?.id;
    if (!photoId) return jsonError(400, "IDが必要です");
    return commentsResponse(photoId, undefined, "getComments");
};

/**
 * GET /user/comments/{id} — コメント一覧（**認証必要**）。中身は上と同じ。
 *
 * 公開範囲を絞った写真のコメントを、**見せてよい相手（本人・フォロワー・
 * 親しい友達）だけ**が読むための口。HTTP API は同じ道・同じメソッドに
 * 「認証があってもなくても」を付けられないので、`/user/likes/{id}`・
 * `/user/saves/{id}` と同じく `/user/` の下に別の道として置く。
 */
export const getCommentsAuthed: APIGatewayProxyHandlerV2WithJWTAuthorizer = async (event) => {
    const uid = getUserId(event);
    const photoId = event.pathParameters?.id;
    if (!uid || !photoId) return jsonError(400, "不正なリクエスト");
    return commentsResponse(photoId, uid, "getCommentsAuthed");
};

// POST /photos/{id}/comments — コメント投稿（認証必要）
export const postComment: APIGatewayProxyHandlerV2WithJWTAuthorizer = async (event) => {
    const uid = getUserId(event);
    const photoId = event.pathParameters?.id;
    if (!uid || !photoId) return jsonError(400, "不正なリクエスト");

    const parsed = readJsonBody<{ text?: unknown; replyTo?: unknown; mentions?: unknown }>(event);
    if (!parsed.ok) return parsed.response;
    const body = parsed.body;
    const text = typeof body.text === "string" ? truncate(body.text.trim(), TEXT_MAX) : "";
    if (!text) return jsonError(400, "コメントを入力してください");
    // ひどい言葉は保存しない（App Store 1.2・`contentFilter.ts`）
    const rejected = rejectBlockedText(text);
    if (rejected) return rejected;
    // 返信先（コメントの id）。無い・null は返信ではない。形の違う値は断る（黙ってふつうのコメントに化けさせない）
    const replyToId = body.replyTo === undefined || body.replyTo === null || body.replyTo === ""
        ? undefined
        : (typeof body.replyTo === "string" && COMMENT_ID_RE.test(body.replyTo) ? body.replyTo : null);
    if (replyToId === null) return jsonError(400, "不正なリクエスト");
    // 呼ぶ人（相手の id）。形の違う値・人数が多すぎるときは断る（`commentMentions.ts`）
    const mentionIds = parseMentionIds(body.mentions);
    if (mentionIds === null) return jsonError(400, "不正なリクエスト");

    try {
        // 写真の存在確認（通知先とサムネ取得も兼ねる）
        const photoRes = await ddb.send(new GetCommand({ TableName: PHOTOS_TABLE, Key: { id: photoId } }));
        const photo = photoRes.Item as {
            src?: string; thumbSrc?: string; userId?: string; uploadedBy?: string; location?: string;
            published?: boolean; story?: boolean; audience?: unknown;
        } | undefined;
        if (!photo || !photo.src) return jsonError(404, "写真が見つかりません");
        // 下書きとストーリーにはコメントさせない。以前は存在チェックだけだったので、
        // IDさえ分かれば非公開の写真にコメントを付けてオーナーに通知を飛ばせた
        // （しかも一覧APIは公開なので、そのコメントは誰でも読めた）。
        if (photo.published === false || photo.story === true) {
            return jsonError(404, "写真が見つかりません");
        }
        // **公開範囲を絞った写真は、見せてよい相手だけが書ける**（S-1）。
        // 判定は一覧（`/feed/restricted`）と同じ `canViewPhoto`。見ていなかったので、
        // ID を知った人（元フォロワーなど）が限定写真にコメントでき、持ち主に通知も飛んだ
        if (!await canViewPhoto(photo, uid)) {
            return jsonError(404, "写真が見つかりません");
        }

        // 自分がこの写真に何件書いているか（上限の輪を1人で埋めさせない）。
        // 写真のオーナーは対象外——自分の写真の会話に返信し続けられなくなる
        // （30人にお礼を書くと11人目で止まり、以後は自分のコメントを消すまで
        // 参加できなかった）。オーナーには「議論を流す」動機が無いし、
        // 消したければ写真ごと消せる。
        // 所有者は `userId ?? uploadedBy` で見る。**ここだけフォールバックが
        // 無かった。** photoUpdate.ts の2か所と deleteComment は持っていて、
        // 「userId が無い写真は uploadedBy で判定する」専用テストまである。
        // 無いと、`uploadedBy` しか持たない古い写真の**本人が11件目で 429**に
        // なる——免除を入れた理由（30人にお礼を書くと途中で止まる）そのもの。
        const photoOwner = photo.userId ?? photo.uploadedBy;
        // **ブロックされていたら書けない。** 通知は `pushNotification` が
        // 止めるが、コメントの**本文は公開**で誰でも読める（500字）。
        // 通知だけ止めても、相手の写真に自分の言葉が残り続ける。
        // **404 で返す**——「ブロックされています」と言うと相手の操作を教える
        if (photoOwner && photoOwner !== uid && await isBlocked(String(photoOwner), uid)) {
            return jsonError(404, "写真が見つかりません");
        }
        const isOwner = photoOwner === uid;

        // **退会した本人（期限内のトークン）に書かせない**（`liveCaller.ts`）。表示名を引く読みに
        // 墓石の印を相乗りさせる（users を読むのは1回）。ここより上は読むだけ——まだ何も書いていない。
        // 入口で読まないので、形の違い・404・ブロックで断る回は users を読まない（2026-10-18 判断）
        const caller = await readLiveCaller(uid, ["displayName"]);
        if ("gone" in caller) return caller.gone;

        // **1日の上限**（`dayUse.ts`）。写真ごとの上限は「いま残っている数」なので、書いて消すを繰り返せば
        // 相手の知らせを何度でも鳴らせた。消しても、この数は戻らない
        if (!await reserveComment(uid, isOwner)) {
            return jsonError(429, "今日書けるコメントの上限に達しました。明日もう一度お試しください", "dailyLimit");
        }

        const comment: Comment = {
            id: uuidv4(),
            uid,
            name: displayNameOf(caller.row) ?? DEFAULT_NAME,
            text,
            t: new Date().toISOString(),
        };
        const mentionedBefore = new Set<string>();

        // コメントドキュメントへ原子追記。
        // 追記だけだと際限なく伸び、DynamoDB のアイテム上限（400KB）に達した時点で
        // 以後そのフォトには誰もコメントできなくなる（縮む経路が無い）。
        // notify.ts と同じく、溢れたときだけ読み直して切り詰める。
        // **1人あたりの上限は、読みと書きを条件でつなぐ。**
        //
        // 以前は「読んで数える → 無条件に list_append」だったので、
        // 同時に投げれば全部が「既存0件」を読んで全部通った。
        // COMMENTS_MAX(200) のリングは自分のコメントだけで埋まる
        // ——**他人の写真のコメント欄を1回のバーストで全消しできる**。
        // COMMENTS_MAX_PER_USER を入れた理由（「200回のリクエストで他人の
        // コメント欄を無に帰せるのはもたない」）が、並行実行で戻っていた。
        //
        // 仕掛けは下の切り詰めと同じ「読んだときと同じ長さのままなら書く」。
        // 新しい機構は作らない。外れたら読み直してやり直す。
        const appendArgs = (guard?: { len: number }) => ({
            TableName: PHOTOS_TABLE,
            Key: { id: commentsId(photoId) },
            UpdateExpression:
                "SET #items = list_append(if_not_exists(#items, :empty), :new), photoId = :pid, updatedAt = :now",
            // 条件は**オーナーにも付ける**。一度は「上限の対象外だから要らない」と
            // して外していたが、この条件は上限のためだけのものではない——
            // 下の「前回の追記が通っていたら、もう足さない」を成立させるのが
            // この条件で、外すとオーナーの分岐だけ再送で2件入った
            // （同じファイルが説明している壊れ方が、そこだけ生きていた）。
            // 同時投稿でやり直しが増えるのは事実だが、それは回数の話で、
            // 上限を免除する話とは別。
            ...(guard
                ? {
                    // 文書がまだ無い回もあるので、その形も通す
                    // （userProfile.ts の rev ガードと同じ組み立て方）。
                    ConditionExpression: guard.len === 0
                        ? "attribute_not_exists(#items) OR size(#items) = :len"
                        : "size(#items) = :len",
                }
                : {}),
            ExpressionAttributeNames: { "#items": "items" },
            ExpressionAttributeValues: {
                ":new": [comment], ":empty": [], ":pid": photoId, ":now": comment.t,
                ...(guard ? { ":len": guard.len } : {}),
            },
            ReturnValues: "UPDATED_NEW" as const,
        });

        // 追記後の姿。応答を取り逃した回は、読み直した一覧がそれにあたる。
        let storedItems: unknown;
        // バイト超過で落としたときの**実数**。落とした分は「+1」では
        // 表せない（下の commentCount を見よ）
        let exactCount: number | undefined;
        {
            for (let attempt = 0; ; attempt++) {
                const existing = await readComments(photoId, attempt > 0);
                // **前回の追記が通っていたら、もう足さない。**
                // 追記がサーバー側では成功したのに応答が失われると、SDK が自前で
                // 再送し（既定 maxAttempts=3）、再送は条件に外れて
                // ConditionalCheckFailedException としてこちらに返る。気づかずに
                // やり直すと**同じ id のコメントが2件入る**（deleteComment は
                // findIndex で先頭1件しか消さないので、消すのに2回要る）。
                // comment を ループの外で1回だけ作っているので、id で見分けられる。
                if (existing.some((c) => c.id === comment.id)) {
                    storedItems = existing;
                    break;
                }
                // 返信の相手は**最初に読んだ一覧で1回だけ**決める（やり直しのたびに変えない）
                // 呼ぶ人も同じく最初の1回だけ決める（この写真にもうコメントした人は、フォローが無くても呼べる）
                if (attempt === 0) {
                    const replyTo = resolveReplyTo(existing, replyToId);
                    if (replyTo) comment.replyTo = replyTo;
                    if (mentionIds.length > 0) {
                        const mentions = await resolveCommentMentions(uid, mentionIds, photo, new Set(existing.map((c) => c.uid)), text);
                        if (mentions.length > 0) comment.mentions = mentions;
                        // この写真で、同じ人がもう呼んで知らせた相手（知らせは写真ごと、呼んだ人ごとに1回だけ。
                        // 自分の写真には上限なく書けるので、何度も書いて知らせを撃ち続けられないように）
                        for (const c of existing) {
                            if (c.uid === uid) for (const m of mentionsOf(c)) mentionedBefore.add(m.uid);
                        }
                    }
                }
                // **免除するのは上限だけ。** オーナーは自分の写真に何件でも
                // 返信できてよいが、それと「再送で2件入らないこと」は別の話
                if (!isOwner && existing.filter((c) => c.uid === uid).length >= COMMENTS_MAX_PER_USER) {
                    return jsonError(429, `同じ写真へのコメントは${COMMENTS_MAX_PER_USER}件までです`);
                }
                // **入るかどうかを、足す前に見る。** 超えた状態で
                // `list_append` を投げると `ValidationException` になり、
                // その写真は以後コメントを1件も受け付けなくなる（下の
                // 切り詰めは追記のあとにしか走らない）。落とすのは古い方
                // ——件数の上限と同じ向き。
                //
                // **落とすのと足すのは1回の書き込みでやる。** 別々にすると、
                // 切り詰めだけ成功して追記が競合し続けたときに
                // 「他人のコメントを数件消して、自分のは入らないまま 409」
                // になる（この下の件数の切り詰めが「書けたときだけ印を立てる」
                // 形になっているのと同じ理由）。
                const drop = overBudgetCount(existing, comment);
                if (drop > 0) {
                    const kept = [...existing.slice(drop), comment];
                    try {
                        await ddb.send(new UpdateCommand({
                            TableName: PHOTOS_TABLE,
                            Key: { id: commentsId(photoId) },
                            UpdateExpression: "SET #items = :kept, photoId = :pid, updatedAt = :now",
                            ConditionExpression: "size(#items) = :len",
                            ExpressionAttributeNames: { "#items": "items" },
                            ExpressionAttributeValues: {
                                ":kept": kept, ":len": existing.length, ":pid": photoId, ":now": comment.t,
                            },
                        }));
                        storedItems = kept;
                        // 捨てたぶんを件数に反映する。**「+1」で済ませると、
                        // バイト超過で落とした分がカウントに残り続ける**
                        // ——しかも落とした結果 `COMMENTS_MAX` に届かなく
                        // なるので、下の「実数に合わせる」経路も走らない。
                        // 同じ写真に2つの数字が出る、この関数が一度潰した
                        // 壊れ方に戻る。
                        exactCount = kept.length;
                        break;
                    } catch (e) {
                        if ((e as { name?: string }).name !== "ConditionalCheckFailedException") throw e;
                        if (attempt >= COMMENT_APPEND_RETRIES) {
                            return jsonError(409, "他の投稿と重なりました。もう一度お試しください");
                        }
                        await new Promise((r) => setTimeout(r, 10 * 2 ** attempt + Math.random() * 10));
                        continue;
                    }
                }
                try {
                    const appended = await ddb.send(new UpdateCommand(appendArgs({ len: existing.length })));
                    storedItems = appended.Attributes?.items;
                    break;
                } catch (e) {
                    if ((e as { name?: string }).name !== "ConditionalCheckFailedException") throw e;
                    if (attempt >= COMMENT_APPEND_RETRIES) {
                        // 諦めたことを黙って飲まない（200 を返すと画面には出るのに消える）
                        return jsonError(409, "他の投稿と重なりました。もう一度お試しください");
                    }
                    // **少し待つ。ばらつきを入れる。**
                    // 待ちが無いと、混んだ瞬間に負けた全員が同じミリ秒で
                    // 撃ち直して衝突が持続する。オーナーもこの経路を通るように
                    // なった（以前は無条件で必ず成功していた）ので、その分
                    // ここが効く場面が増えている。待つのは 10〜20 / 20〜30 /
                    // 40〜50ms で、最悪でも合計 100ms（postComment の6秒枠の 1.7%）。
                    await new Promise((r) => setTimeout(r, 10 * 2 ** attempt + Math.random() * 10));
                }
            }
        }

        // 上限を超えたら古い方を捨てて COMMENTS_MAX 件だけ残す（末尾が新しい）。
        //
        // 読んでから書き戻すまでの間に別の投稿が入ると、その投稿ごと
        // 消えていた（自分には200が返り画面にも出ているのに、あとで消える）。
        // 「読んだときと同じ長さのままなら書く」条件を付けて、外れたら諦める
        // ——次の投稿がまた切り詰めるので、放っておいて問題ない。
        const stored = storedItems;
        let trimmed = false;
        if (Array.isArray(stored) && stored.length > COMMENTS_MAX) {
            // 印を立てるのは**書けたときだけ**。先に立てていた頃は、
            // 条件が外れて切り詰めが起きなかったのに commentCount を
            // 上限値に書き換えていたので、実際の件数とずれたまま残った
            // （下の「実数に合わせる」が実数でなくなる）。
            await ddb.send(new UpdateCommand({
                TableName: PHOTOS_TABLE,
                Key: { id: commentsId(photoId) },
                UpdateExpression: "SET #items = :trimmed",
                ConditionExpression: "size(#items) = :len",
                ExpressionAttributeNames: { "#items": "items" },
                ExpressionAttributeValues: {
                    ":trimmed": stored.slice(-COMMENTS_MAX),
                    ":len": stored.length,
                },
            })).then(() => { trimmed = true; }).catch((e: { name?: string }) => {
                if (e?.name !== "ConditionalCheckFailedException") throw e;
                // 競合。次の投稿が切り詰める
            });
        }

        // 写真の commentCount を更新する。
        //
        // 切り詰めが起きたときは「+1」ではなく実数（＝上限）に合わせる。
        // 足すだけだったので、上限を超えて捨てた分もカウントに残り、
        // モーダルは「コメント 250件」、個別ページは「200」と**同じ写真に
        // 2つの数字**が出ていた。全部消すと 50件のまま残りもした。
        await ddb.send(new UpdateCommand({
            TableName: PHOTOS_TABLE,
            Key: { id: photoId },
            ...(trimmed
                ? {
                    UpdateExpression: "SET commentCount = :max",
                    ExpressionAttributeValues: { ":max": COMMENTS_MAX },
                }
                : exactCount !== undefined
                ? {
                    // バイト超過で落とした回。落とした分を残すと、
                    // モーダルと写真ページで**同じ写真に2つの数字**が出る
                    UpdateExpression: "SET commentCount = :n",
                    ExpressionAttributeValues: { ":n": exactCount },
                }
                : {
                    UpdateExpression: "SET commentCount = if_not_exists(commentCount, :z) + :one",
                    ExpressionAttributeValues: { ":z": 0, ":one": 1 },
                }),
            ConditionExpression: "attribute_exists(id)",
        })).catch(() => { /* 写真が消えていても本文は保存済み */ });

        // 写真オーナーへ通知（自分の写真は除く）。
        // **`userId ?? uploadedBy`**——:169 が同じ見落としを直しているのに、
        // ここだけ `userId` 単独で残っていた（古い写真にコメントしても
        // 投稿者のベルに何も来ない。本文は普通に出るので誰も気づけない）
        const ownerRaw = photo.userId ?? photo.uploadedBy;
        const owner = ownerRaw ? String(ownerRaw) : undefined;
        // **返信の相手に知らせる**（2026-11-11・#541 の ②）。自分自身・ブロックのある相手（両向き）・
        // 退会した人には送らない。相手が写真の持ち主なら、持ち主への「コメント」の知らせの代わりに
        // こちら1つだけ（同じ1件で2つ届けない）
        const replyTarget = await replyNotifyTarget(comment.replyTo, uid, photo);
        if (replyTarget) {
            await pushNotification(replyTarget, {
                type: "commentreply",
                photoId,
                photoSrc: String(photo.thumbSrc ?? photo.src),
                byName: comment.name,
                byId: uid,
                commentId: comment.id,
                ...(photo.location ? { atLocation: photo.location } : {}),
                t: comment.t,
            });
        }
        if (owner && owner !== uid && owner !== replyTarget) {
            // どのコメントか（`commentId`）と本文の抜粋（`text`）を足す（2026-11-18・案 B4、owner 採用）。
            // ベルの行に本文の1行を出し、押すとそのコメントの位置で返信の欄を開く。
            // 古いアプリは知らない欄を読み飛ばす（今までどおり写真の頭で開く）
            await pushNotification(owner, {
                type: "comment",
                photoId,
                photoSrc: String(photo.thumbSrc ?? photo.src),
                byName: comment.name,
                byId: uid,
                commentId: comment.id,
                text: commentExcerpt(comment.text),
                ...(photo.location ? { atLocation: photo.location } : {}),
                t: comment.t,
            });
        }

        // **呼んだ人に知らせる**（2026-12-14・#901）。写真の持ち主と返信の相手には、上の知らせが届いているので送らない
        // （同じコメントで2つ届けない）。相手はもう `resolveCommentMentions` が絞った（見られる人だけ）。
        // 本文の抜粋は載せない（消したときに掃除する相手を増やさない）
        // 同じ写真で同じ人がもう呼んだ相手にも送らない（`mentionedBefore`）。待つのは全員まとめて1回
        await Promise.all((comment.mentions ?? [])
            .filter((m) => m.uid !== owner && m.uid !== replyTarget && !mentionedBefore.has(m.uid))
            .map((m) => pushNotification(m.uid, {
                type: "commentmention",
                photoId,
                photoSrc: String(photo.thumbSrc ?? photo.src),
                byName: comment.name,
                byId: uid,
                commentId: comment.id,
                ...(photo.location ? { atLocation: photo.location } : {}),
                t: comment.t,
            })));

        // 読む口と同じ形で返す（いいねは 0・印は false。書いたばかりなので誰も押していない）
        return json(200, { comment: toClientComment(comment, uid, owner) });
    } catch (e) {
        console.error("postComment error:", e);
        return jsonError(500, "投稿に失敗しました");
    }
};

/**
 * 返信の知らせを送る相手。送らないなら undefined。
 *
 * ブロックは**両向き**で見る——`pushNotification` は「受け取る人が送った人をブロックしている」
 * だけを止めるので、返信した本人が相手をブロックしている向きはここで止める。
 * **相手がいまこの写真を見られないなら送らない**（範囲を絞った写真で、フォローを外した・親しい友達から
 * 外れた人に、知らせと写真の絵を届けない・`canViewPhoto`）。
 * 読めなかったら送らない側（知らせは本体ではない）
 */
async function replyNotifyTarget(
    replyTo: CommentReplyTo | undefined, callerId: string, photo: { userId?: unknown; audience?: unknown },
): Promise<string | undefined> {
    const target = replyTo?.uid;
    if (!target || target === callerId) return undefined;
    try {
        const [a, b, gone, canView] = await Promise.all([
            isBlocked(target, callerId),
            isBlocked(callerId, target),
            deletedAmong([target]).then(withUnreadAsDeleted),
            canViewPhoto(photo, target),
        ]);
        if (a || b || gone.has(target) || !canView) return undefined;
        return target;
    } catch (e) {
        console.error("replyNotifyTarget: 相手を確かめられませんでした:", e);
        return undefined;
    }
}

// DELETE /photos/{id}/comments/{commentId} — 削除（投稿者本人 or 写真オーナー）
export const deleteComment: APIGatewayProxyHandlerV2WithJWTAuthorizer = async (event) => {
    const uid = getUserId(event);
    const photoId = event.pathParameters?.id;
    const commentId = event.pathParameters?.commentId;
    if (!uid || !photoId || !commentId) return jsonError(400, "不正なリクエスト");

    try {
        // 写真オーナー判定
        const photoRes = await ddb.send(new GetCommand({ TableName: PHOTOS_TABLE, Key: { id: photoId } }));
        const ownerId = photoRes.Item ? String(photoRes.Item.userId ?? photoRes.Item.uploadedBy ?? "") : "";

        // 該当の1要素だけを添字で消す。
        //
        // 以前は「全部読む → 除いて無条件で Put」だった。読んでから書くまでの間に
        // 入った新しいコメントは、書き戻す配列に入っていないので消えていた
        // （投稿者には200が返り、画面にも出ているのに）。
        // 添字指定の REMOVE なら末尾への追記と衝突しない。念のため
        // 「その添字が今も目的のコメントであること」を条件に付け、
        // ずれていたら読み直す。
        let removed = false;
        let gone = false; // 再試行中に他の経路で消えた（結果は同じなので成功扱い）
        let removedBy: string | undefined; // 消したコメントを書いた人
        for (let attempt = 0; attempt <= DELETE_RETRIES && !removed && !gone; attempt++) {
            const all = await readComments(photoId);
            const index = all.findIndex((c) => c.id === commentId);
            if (index < 0) {
                if (attempt === 0) return jsonError(404, "コメントが見つかりません");
                gone = true;
                break;
            }
            // 投稿者本人 or 写真オーナーのみ
            if (all[index].uid !== uid && ownerId !== uid) return jsonError(403, "権限がありません");
            removedBy = all[index].uid;

            try {
                await ddb.send(new UpdateCommand({
                    TableName: PHOTOS_TABLE,
                    Key: { id: commentsId(photoId) },
                    UpdateExpression: `REMOVE #items[${index}] SET updatedAt = :now`,
                    ConditionExpression: `#items[${index}].id = :cid`,
                    ExpressionAttributeNames: { "#items": "items" },
                    ExpressionAttributeValues: { ":cid": commentId, ":now": new Date().toISOString() },
                }));
                removed = true;
            } catch (e) {
                if ((e as { name?: string }).name !== "ConditionalCheckFailedException") throw e;
                // 添字がずれた（同時に別のコメントが消えた）。読み直してやり直す
            }
        }
        if (!removed && !gone) return jsonError(409, "混み合っています。もう一度お試しください");
        // 他で消えていた場合は数を動かさない（二重に減らさないため）
        if (gone) return json(200, { ok: true });

        // commentCount −1（0未満ガード）
        await ddb.send(new UpdateCommand({
            TableName: PHOTOS_TABLE,
            Key: { id: photoId },
            UpdateExpression: "SET commentCount = commentCount - :one",
            ConditionExpression: "attribute_exists(id) AND commentCount > :z",
            ExpressionAttributeValues: { ":z": 0, ":one": 1 },
        })).catch(() => { /* 0 or 写真消滅は無視 */ });

        // 持ち主のベルの行に残った本文の抜粋を消す（2026-11-18・案 B4）。知らせは書いた人≠持ち主のときだけ
        // 積まれる。best-effort（中で握りつぶす）
        if (ownerId && ownerId !== removedBy) await scrubCommentNotifText(ownerId, commentId);

        return json(200, { ok: true });
    } catch (e) {
        console.error("deleteComment error:", e);
        return jsonError(500, "削除に失敗しました");
    }
};
