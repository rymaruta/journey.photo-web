import { rejectBlockedText } from "./contentFilter";
import type { APIGatewayProxyHandlerV2WithJWTAuthorizer } from "aws-lambda";
import { ScanCommand, QueryCommand, PutCommand, UpdateCommand, DeleteCommand, TransactWriteCommand } from "@aws-sdk/lib-dynamodb";
import { randomUUID } from "crypto";
import { ddb, PHOTOS_TABLE, USER_INDEX, STORY_INDEX, STORY_FEED_KEY } from "./dynamodb";
import { isConditionFailed } from "./writeResult";
import { getRow } from "./getRow";
import { getUserId, jsonError, isAdmin, json, NO_STORE, readJsonBody } from "./http";
import { displayNameOf, DEFAULT_NAME, deletedAmong, withUnreadAsDeleted, DELETED_USER_NAME, pushNotification } from "./notify";
import { isOwnUploadUrlFromEnv as isOwnUploadUrl, keyFromUploadUrl, canonicalUploadUrl } from "./uploadPolicy";
import { s3DeleteMany } from "./s3Delete";
import { invalidateUploads } from "./cdnInvalidate";
import { truncate, sanitizeText, sanitizeCoords } from "./sanitize";
import { storyRepliesId, storyReplyCounts } from "./storyReplies";
import { storyVotesId, storyHasVote, storyVoteState, sweepStoryVotes } from "./storyVotes";
import { storyHasQuestion, storyAnswerCount } from "./storyAnswers";
import { hiddenUserIds, isBlocked } from "./blockCheck";
import { isFollowing } from "./followCheck";
import { hasStoryTextItem, sanitizeStoryTexts, storyTextsCaption } from "./storyText";
import { storyAllowsReplies } from "./storyVisibility";
import { parseStoryAudience, isCloseFriendsStory, canViewStoryAudience, closeFriendOwnersAmong } from "./storyAudience";
import { resolveStoryMentions, maskDeletedMentions } from "./storyMentions";
import { parseSharedPhotoId, checkSharedPhoto, unviewableSharedPhotos, NOT_OWN_PHOTO_MESSAGE } from "./storyPhotoShare";

import { isStoryExpired } from "./storyExpiry";
import { readLiveCaller } from "./liveCaller";
import { sharesKeptMedia, storyOwnMediaKeys } from "./storyKeptMedia";
import { hiddenOrNone } from "./hiddenOrNone";
import { readAll } from "./readAll";
import { parseSong } from "./songEntry";

// バケット名の検証と S3 の削除は `s3Delete.ts` に寄せた（未設定なら
// そちらの読み込みで止まる）。
const STORY_TTL_MS = 24 * 60 * 60 * 1000; // 24時間
const STORY_DAILY_LIMIT = 20; // 1ユーザーが24時間に投稿できるストーリー数
const STORY_DEFAULT_DURATION_SEC = 5; // 画像ストーリーの既定表示秒数（この値なら保存しない）

// ストーリーレコードから S3 オブジェクトキーを導出するのは `storyKeptMedia.ts` の
// `storyOwnMediaKeys`（写真を消すときに元のストーリーも消す `photoUpdate.ts` と共有・2026-11-11）

/**
 * ストーリーを消すときに、一緒に消す S3 のキー。原本だけでなく派生（AVIF・小さい版）も消す——
 * max-age が長いので、残すと「24時間で消える」はずの絵が公開 URL で取れ続ける。
 */
function storyMediaKeys(item: Record<string, unknown>): string[] {
    // **ギャラリーに残した1枚の実体は消さない。** `keptAs` の立ったストーリーは、実体の持ち主が写真の行に移っている
    // （`storyKeep.ts`）。消すと写真が割れる。写して切り離したとき（`keptCopy`）は共有していないので消す
    if (sharesKeptMedia(item)) return [];
    return storyOwnMediaKeys(item);
}

// 過去24時間にこのユーザーが投稿したストーリー数を数える（レート制限用）
async function countRecentStories(userId: string): Promise<number> {
    const since = new Date(Date.now() - STORY_TTL_MS).toISOString();
    let count = 0;
    let lastKey: Record<string, unknown> | undefined;
    do {
        const res = await ddb.send(new QueryCommand({
            TableName: PHOTOS_TABLE,
            IndexName: USER_INDEX,
            KeyConditionExpression: "userId = :u AND createdAt >= :since",
            FilterExpression: "story = :t",
            ExpressionAttributeValues: { ":u": userId, ":since": since, ":t": true },
            Select: "COUNT",
            ExclusiveStartKey: lastKey,
        }));
        count += res.Count ?? 0;
        lastKey = res.LastEvaluatedKey as Record<string, unknown> | undefined;
    } while (lastKey);
    return count;
}

/**
 * ストーリーを引く。索引（storyFeed-expiresAt-index）を Query する。
 * 索引がまだ無いテーブルでは Scan に落ちる（遅くても動く方に倒す）。
 */
async function queryStories(filter: "active" | "expired"): Promise<Record<string, unknown>[]> {
    const now = new Date().toISOString();
    try {
        return await readAll((ExclusiveStartKey) => ddb.send(new QueryCommand({
            TableName: PHOTOS_TABLE,
            IndexName: STORY_INDEX,
            KeyConditionExpression: filter === "active"
                ? "storyFeed = :k AND expiresAt > :now"
                : "storyFeed = :k AND expiresAt <= :now",
            ExpressionAttributeValues: { ":k": STORY_FEED_KEY, ":now": now },
            ExclusiveStartKey,
        })));
    } catch (e) {
        const name = (e as { name?: string }).name;
        if (name !== "ValidationException" && name !== "ResourceNotFoundException") throw e;
        console.warn(`queryStories: ${STORY_INDEX} が無いため Scan にフォールバックします`);
    }
    return scanStories(filter);
}

/** GSI が無い環境向けのフォールバック。テーブル全体を読むので遅い */
async function scanStories(filter: "active" | "expired"): Promise<Record<string, unknown>[]> {
    const now = new Date().toISOString();
    return readAll((ExclusiveStartKey) => ddb.send(new ScanCommand({
        TableName: PHOTOS_TABLE,
        // 期限切れからは、**棚へ移した行（`storyFeed` を外し `archivedAt` を刻んだ）だけを除く**。除かないと毎時撫で直す。
        // `storyFeed` が在る行と、`archivedAt` の無い古い行は拾う（拾わないと、その行と S3 の実体が永久に残る）
        FilterExpression: filter === "active"
            ? "story = :t AND expiresAt > :now"
            : "story = :t AND expiresAt <= :now AND (attribute_exists(storyFeed) OR attribute_not_exists(archivedAt))",
        ExpressionAttributeValues: { ":t": true, ":now": now },
        ExclusiveStartKey,
    })));
}

// GET /stories — 有効期限内のストーリー一覧（ログインユーザー限定）
// ストーリーは「消える・身内向け」の性質上、閲覧もログインユーザーに限定する。
// viewers（閲覧者情報）は本人しか見られないため、レスポンスからは常に除外する。
export const getStories: APIGatewayProxyHandlerV2WithJWTAuthorizer = async (event) => {
    const userId = getUserId(event);
    if (!userId) return jsonError(401, "認証が必要です");
    try {
        // **ブロックの間柄の人のストーリーは出さない**（両向き）。一覧の取得と同時に読む。
        // 読めなくても一覧は返す（全員のストーリーを消すのは倒しすぎ）。ただし `unread` のときは、
        // **紹介した写真のストーリーだけ**本人以外に出さない（紹介の門はブロックを見るので）
        const blocks = { unread: false };
        const [items, hidden] = await Promise.all([
            queryStories("active"),
            hiddenUserIds(userId)
                .catch((e) => {
                    console.error("getStories: ブロック一覧を読めませんでした:", e);
                    blocks.unread = true;
                    return new Set<string>();
                }),
        ]);
        for (const item of items) {
            // **「見た」印（`seen`）は、見た本人にだけ返す。** `viewStory` が `viewers` に書いた自分の足あとから引く。
            // 他人の名前も数も出さない（`viewers` は次の行で消す）。自分のストーリーには付けない
            if (item.userId !== userId) {
                const v = item.viewers;
                if (v && typeof v === "object" && !Array.isArray(v) && Object.hasOwn(v, userId)) item.seen = true;
            }
            delete item.viewers;
            // **返信の数は投稿者にだけ返す。** 見た人には「このストーリーに
            // 何件届いたか」を知らせない（誰が反応したかは `viewers` と同じく
            // 本人だけのもの）。所有者の画面はこの数でバッジを出す
            if (item.userId !== userId) {
                delete item.replyCount;
                // 「残した」印も本人だけ。画面は `isOwnStory` で守っているが、
                // 応答に出す理由が無い（`viewers` と同じ扱い）
                delete item.keptAs;
                delete item.keptCopy;
                // 「アーカイブに自動保存」の印も同じ——見る人に「この投稿は
                // 24時間後も本人の手元に残る」と知らせる理由が無い
                delete item.archive;
            }
        }
        const shown = items.filter((i) => !hidden.has(String(i.userId ?? "")));

        // 🔴 **ストーリーはフォローしている人と本人にだけ出す**（`storyVisibility.ts`）。行の列は見ない。
        //
        // 判定は一覧（`following#`）ではなく**マーカー**で見る（`followCheck.ts`）。一覧は、解除のあとに相手が残ることも、
        // 上限 2000 で古い相手が落ちることもある。読むのは投稿者ごとに1回。
        // **読めなければ出さない**（ブロックとは逆。本人が見せないと決めた相手に中身が出ると取り返せない）。
        //
        // `isFollowing` は自分自身に false を返すので、**本人を外すのはここ1か所だけ**にする。
        // 同じ門は `viewStory`・返信・票・ハイライトの口にも要る（一覧の側だけの防御を作らない）。
        const gatedOwners = [...new Set(shown
            .filter((i) => String(i.userId ?? "") !== userId)
            .map((i) => String(i.userId ?? "")))];
        const notFollowed = new Set<string>();
        await Promise.all(gatedOwners.map(async (owner) => {
            const ok = await isFollowing(owner, userId).catch((e) => {
                console.error(`getStories: フォローを確かめられませんでした（${owner}）:`, e);
                return false;
            });
            if (!ok) notFollowed.add(owner);
        }));
        // 追っていない人の行は全部落とす（本人のぶんは `gatedOwners` で外してある）
        const followed = shown.filter((i) => !notFollowed.has(String(i.userId ?? "")));

        // 🔴 **「親しい友達だけ」の行は、投稿者の名簿に居る人にだけ出す**（`storyAudience.ts`。フォローの門に重ねる）。
        // 名簿は投稿者ごとに1回だけ読む。読めなければ出さない。本人の行は通す
        const closeOnly = followed.filter((i) => String(i.userId ?? "") !== userId && isCloseFriendsStory(i));
        const closeOf = closeOnly.length === 0
            ? new Set<string>()
            : await closeFriendOwnersAmong(userId, closeOnly.map((i) => String(i.userId ?? "")));
        const audienceOk = followed.filter((i) =>
            String(i.userId ?? "") === userId || !isCloseFriendsStory(i) || closeOf.has(String(i.userId ?? "")));

        // 🔴 **紹介した写真がもう見られない行は、紹介した本人にしか出さない**（`storyPhotoShare.ts`）。
        // 絵に写真が写っているので、札を消すだけでは足りない。本人の行は `sharedPhotoId` だけ落とす。
        // ブロックの一覧が読めなかったときは、紹介の行を（本人のもの以外）全部落とす
        const lost = await unviewableSharedPhotos(audienceOk, hidden);
        const visible = !lost.any && !blocks.unread ? audienceOk : audienceOk.filter((i) => {
            const shared = i.sharedPhotoId;
            if (typeof shared !== "string" || !shared) return true;
            if (String(i.userId ?? "") === userId) {
                if (lost.has(i)) delete i.sharedPhotoId;
                return true;
            }
            return !blocks.unread && !lost.has(i);
        });

        // **自分のストーリーに届いた数は、返信の文書から数え直す**（行の `replyCount` にはブロックした相手の分も入っている）。
        // 返信一覧と同じふるいを通す——揃えないと「返信 1」を押して「まだ返信はありません」になる。
        // 自分のストーリーだけになるのは、上で他人の行から `replyCount` を落としているから
        const withCount = visible.filter((i) => typeof i.replyCount === "number" && i.replyCount > 0);
        await Promise.all(withCount.map(async (item) => {
            // 読めなければ行の数のまま、反応の数は付けない（バッジを消して唯一の入口を奪わない）
            Object.assign(item, await storyReplyCounts(String(item.id ?? ""), hidden));
        }));
        // **投票スタンプを持つ行にだけ、票の状態を付ける**（`vote`）。
        // 持たない行は読みに行かない（一覧の往復がストーリーの数だけ増える）。
        // 数（`counts`）を誰に付けるかは `storyVoteState` が決める
        // （投稿者と票を入れた人だけ）。読めなければ付けない——画面は
        // 「まだ入れていない」の形で出し、押せば書き込みが2票目を断る
        const withVote = visible.filter((i) => storyHasVote(i.texts));
        await Promise.all(withVote.map(async (item) => {
            const s = await storyVoteState(String(item.id ?? ""), userId, String(item.userId ?? "") === userId);
            if (s) item.vote = s;
        }));
        // **質問スタンプの答えの件数は、投稿者の行にだけ付ける**（`answerCount`）。
        // 答えそのものは `GET /stories/{id}/answers`（投稿者だけ）でしか返らない。
        // 持たない行・他人の行は読みに行かない。読めなければ付けない
        const withQuestion = visible.filter((i) => String(i.userId ?? "") === userId && storyHasQuestion(i.texts));
        await Promise.all(withQuestion.map(async (item) => {
            const n = await storyAnswerCount(String(item.id ?? ""), hidden);
            if (n !== null) item.answerCount = n;
        }));
        // 退会した人のメンションの名前は伏せる（投稿のときに写した名前が残るため）。
        // 読めなければ（`deletedAmong` は投げない）伏せる側
        await maskDeletedMentions(visible);
        visible.sort((a, b) => String(a.createdAt ?? "").localeCompare(String(b.createdAt ?? "")));
        // 認証済みユーザー個別のレスポンスなので共有キャッシュには載せない
        return json(200, visible, NO_STORE);
    } catch (e) {
        console.error("getStories error:", e);
        return jsonError(500, "取得に失敗しました");
    }
};

// POST /stories — ストーリー投稿（認証必要）。
// 画像/動画は既存の presigned-url フローでアップロード済みであることを前提にレコードだけ作成する。
export const createStory: APIGatewayProxyHandlerV2WithJWTAuthorizer = async (event) => {
    const userId = getUserId(event);
    if (!userId) {
        return jsonError(401, "認証が必要です");
    }

    // displayName は受け取らない（なりすまし防止のためサーバーで引く）。
    // key も受け取らない（publicUrl から導く。下のコメント参照）。
    const parsed = readJsonBody<{
        publicUrl?: string; caption?: string; mediaType?: string; song?: unknown; durationSec?: unknown;
        songOnPhoto?: unknown; locationOnPhoto?: unknown; photoText?: unknown;
        location?: unknown; coords?: unknown; texts?: unknown;
        visibility?: unknown; allowReplies?: unknown; archive?: unknown;
        audience?: unknown;
        sharedPhotoId?: unknown;
    }>(event);
    if (!parsed.ok) return parsed.response;
    const body = parsed.body;

    // ひどい言葉は保存しない（App Store 1.2・`contentFilter.ts`）。写真の上の文字・投票・質問・ひとこと・撮影地
    const rejectedText = rejectBlockedText(body.texts, body.caption, body.photoText, body.location);
    if (rejectedText) return rejectedText;

    const publicUrl = (body.publicUrl ?? "").trim();
    if (!publicUrl) {
        return jsonError(400, "画像URLが必要です");
    }
    // 自分のアップロード領域を指すURLだけを受け付ける。
    // 判定は uploadPolicy.ts の isOwnUploadUrlFromEnv に寄せる（未設定なら通さない）。
    // userId を渡して「他人の領域」を弾くのが要（下の key の話と対になる）。
    if (!isOwnUploadUrl(publicUrl, userId)) {
        return jsonError(400, "不正な画像URLです");
    }

    // 削除用のキーはクライアントから受け取らず、検証済みの publicUrl から導く。
    // 受け取っていた頃は、自分の正当な publicUrl と一緒に他人のキーを送り、
    // 直後に自分のストーリーを削除するだけで相手のファイルを消せた。
    const key = keyFromUploadUrl(publicUrl);
    // 保存する src も、検証したときに見ていた形に揃える
    const safeSrc = canonicalUploadUrl(publicUrl, process.env.CLOUDFRONT_URL ?? "");

    // **見せる範囲。** 知らない値は断る（黙って「全員」に化けさせない——
    // 親しい友達のつもりで出して全員に見える、の逆向きを作らない）。
    // 既定（無い・`"everyone"`）は**行に書かない**＝これまでの投稿と1バイトも変わらない
    const audienceIn = parseStoryAudience(body.audience);
    if (!audienceIn.ok) {
        return jsonError(400, "不正なリクエスト");
    }
    const audience = audienceIn.audience === "closeFriends" ? "closeFriends" as const : undefined;

    // **紹介する写真**（`storyPhotoShare.ts`・2026-11-11）。形の違う値は断る（黙って紹介なしに
    // 化けさせない）。紹介してよいかは、まだ何も書いていないうちに確かめる（下）
    const sharedIn = parseSharedPhotoId(body.sharedPhotoId);
    if (!sharedIn.ok) {
        return jsonError(400, "不正なリクエスト");
    }

    const mediaType = body.mediaType === "video" ? "video" : "image";
    // 写真の上に置いた文字（何枚でも・それぞれ位置と見せ方を持つ）。
    //
    // 受けるのは**一覧に在る鍵だけ**（`storyText.ts`）。任意の CSS を通さない
    // ので、読めない組み合わせも他人の画面で動く値も作れない。位置は必ず挟み、
    // 文言の空のものと上限を超えたぶんは落とす。
    const sanitizedTexts = sanitizeStoryTexts(body.texts);

    // **文字の項目が在れば、`caption` は文字たちから作る**（文言を2か所で持たない）。
    // 無ければ（投票やスタンプだけ）送られた `caption` を受ける。判定は閲覧画面と同じ `hasStoryTextItem`。
    // メンションは、見られる人・ブロックの無い人だけ残す（名前もここで引く。まだ何も書いていない）
    const { texts, recipients: mentionRecipients } = await resolveStoryMentions(userId, audience ?? "everyone", sanitizedTexts);

    const caption = texts && hasStoryTextItem(texts)
        ? truncate(storyTextsCaption(texts), 200) || undefined
        // 文字列でない caption（数・オブジェクト）は捨てる——`.trim` が落ちて 500 になっていた
        : truncate((typeof body.caption === "string" ? body.caption : "").trim(), 200) || undefined;

    // **写真に焼き込んだ文字**（アプリの作る画面・2026-12-22 owner「同じ機能だとおもうまとめて」）。
    // 絵としては写真の中に在るので、**見る画面には描かない**（描くと2度出る）——`caption` に入れないのは
    // このため（古い版のアプリも Web も `caption` を下の欄に出す）。使うのは、残したときの題
    // （`storyKeep.ts`）と読み上げだけ
    const photoText = truncate((typeof body.photoText === "string" ? body.photoText : "").trim(), 200) || undefined;

    // **撮影地。** ギャラリーに残すと、そのまま写真の撮影地になる（`storyKeep.ts`）。検証は写真と同じで、
    // 座標は約1kmに丸めたものだけを受ける。
    // **動画には付けない**（画面側だけで守ると、細工した要求で付けられる）
    const location = mediaType === "image" ? (sanitizeText(body.location, 200) || undefined) : undefined;
    const coords = mediaType === "image" ? (sanitizeCoords(body.coords) ?? undefined) : undefined;

    // 画像ストーリーの表示秒数。投稿者が選べる（既定5秒）。
    // 3秒未満は読み切れず、15秒を超えると見る側が飽きるため範囲を固定する。
    const durationSec = (() => {
        const n = typeof body.durationSec === "number" ? body.durationSec : Number(body.durationSec);
        if (!Number.isFinite(n)) return undefined;
        const clamped = Math.round(Math.min(15, Math.max(3, n)));
        return clamped === STORY_DEFAULT_DURATION_SEC ? undefined : clamped;
    })();

    // **返信を受けるか。** 既定（受ける）は保存しない（読む側の `storyAllowsReplies` が「無い＝受ける」に均す）。
    // 公開範囲は送られてきても捨てる（いつもフォロワーだけ・`storyVisibility.ts`）
    const allowReplies = storyAllowsReplies(body.allowReplies) ? undefined : false;

    // **アーカイブに自動保存。** 立っていると、期限切れの掃除が消さずに、本人だけが後から見られる形に変える
    // （`cleanupExpiredStories`）。**`true` を明示したときだけ**立てる
    const archive = body.archive === true ? true : undefined;

    // ストーリーBGM: title + https の previewUrl 必須（30秒プレビュー）
    const song = parseSong(body.song);

    // 1日の投稿上限チェック（スパム防止）。
    // **数えられなかったら止める。** 「数え上げ失敗は投稿を止めない」に
    // していた頃は、スロットリングを起こせば上限を素通りできた。
    // 写真の100枚制限（upload.ts の photoLimitError）は同じ判断を
    // 「数えられなければ 503」に倒してあり、こちらだけ逆向きだった。
    try {
        if (await countRecentStories(userId) >= STORY_DAILY_LIMIT) {
            return jsonError(429, `24時間の投稿上限（${STORY_DAILY_LIMIT}件）に達しています`);
        }
    } catch (e) {
        console.error("countRecentStories error:", e);
        return jsonError(503, "投稿数を確認できませんでした。時間をおいてもう一度お試しください");
    }

    // 表示名はサーバーで引く（申告を信じると、なりすましの名前が全員のトレイに並ぶ）。
    // **退会した本人（期限内のトークン）に書かせない**（`liveCaller.ts`）。同じ読みで墓石の印も見る。ここより上は読むだけ
    const caller = await readLiveCaller(userId, ["displayName"]);
    if ("gone" in caller) return caller.gone;
    const displayName = displayNameOf(caller.row) ?? DEFAULT_NAME;

    // 紹介してよい写真か（**自分の**公開写真だけ・2026-11-12 owner の原則）。無い・公開でない写真は 404、
    // **人の写真は 403**「この写真はストーリーで紹介できません」（1.1.82 のアプリはこの文をそのまま出す）。
    // 読めなければ下の catch ではなくここで 503——出してから消すより出さない
    let shared: Exclude<Awaited<ReturnType<typeof checkSharedPhoto>>, "notOwner">;
    if (sharedIn.photoId) {
        let checked: Awaited<ReturnType<typeof checkSharedPhoto>>;
        try {
            checked = await checkSharedPhoto(sharedIn.photoId, userId);
        } catch (e) {
            console.error("createStory: 紹介する写真を確かめられませんでした:", e);
            return jsonError(503, "写真を確かめられませんでした。時間をおいてもう一度お試しください");
        }
        if (checked === "notOwner") return jsonError(403, NOT_OWN_PHOTO_MESSAGE);
        if (!checked) return jsonError(404, "写真が見つかりません");
        shared = checked;
    }

    const now = Date.now();
    const story = {
        id: `story-${randomUUID()}`,
        story: true,
        // ストーリー一覧用 GSI のパーティションキー。定数なので story 項目だけが
        // この索引に載る（写真もマーカーもコメント文書も載らない）。
        storyFeed: STORY_FEED_KEY,
        published: false, // ギャラリー・photos.json から除外するため
        src: safeSrc,
        ...(key ? { key } : {}), // 期限切れ削除時に S3 オブジェクトを消すために保持
        mediaType,
        ...(caption ? { caption } : {}),
        ...(photoText ? { photoText } : {}),
        ...(texts ? { texts } : {}),
        ...(location ? { location } : {}),
        // **座標は地名とセットのときだけ持つ。** 地名の無い座標は画面に
        // 出しようがなく（ピンだけ置く画面がストーリーには無い）、
        // 残したときも「名前の無い点」が地図に増えるだけになる
        ...(location && coords ? { coords } : {}),
        ...(song ? { song } : {}),
        // 曲の札を写真に焼き込んだ印（アプリの作る画面）。**曲があって `true` のときだけ**
        // 書く。見る画面はこれで曲名の行を出さない（写真の上の札と2度出る・2026-09-30 owner）
        ...(song && body.songOnPhoto === true ? { songOnPhoto: true } : {}),
        // 撮影地の札を写真に焼き込んだ印（アプリの作る画面・場所ツール）。**撮影地があって
        // `true` のときだけ**書く（`songOnPhoto` と同じ形）。見る画面はこれで固定の撮影地の札を
        // 出さない（写真の上の札と2度出る）。`location` 自体は残す（残したときの撮影地になる）
        ...(location && body.locationOnPhoto === true ? { locationOnPhoto: true } : {}),
        ...(durationSec ? { durationSec } : {}),
        // 既定は書かない（すぐ上の但し書き）。**`allowReplies` は `false` を
        // 書く**ので、`...(allowReplies ? ...)` では消える——値で分岐しない
        ...(allowReplies === false ? { allowReplies } : {}),
        // **写真を紹介したストーリーは棚に残さない**（2026-11-11 判断・`storyPhotoShare.ts`）。残すと
        // ハイライトから人の写真が出続け、持ち主が非公開にしても消えない（一覧のふるいは棚を通らない）
        ...(archive && !shared ? { archive } : {}),
        // **親しい友達だけのときだけ書く**（既定は書かない。読む側は
        // `storyAudienceOf` が「無い＝全員」に均す）
        ...(audience ? { audience } : {}),
        // 紹介した写真の id（紹介のときだけ書く・既存の行は何も変わらない）
        ...(shared ? { sharedPhotoId: shared.photoId } : {}),
        userId,
        ...(displayName ? { displayName } : {}),
        createdAt: new Date(now).toISOString(),
        expiresAt: new Date(now + STORY_TTL_MS).toISOString(),
        updatedAt: new Date(now).toISOString(),
    };

    try {
        await ddb.send(new PutCommand({
            TableName: PHOTOS_TABLE,
            Item: story,
            // 新規作成専用。このテーブルには通知（notifs#…）やコメント
            // （comments#…）も同居しているので、条件が無いと同じIDの既存文書を
            // 丸ごと置き換えられる。ID は story-<UUID> なので衝突は現実には
            // 起きないが、putPhoto が同じ理由で付けている作法から外れない
            // （1か所だけ緩いと、次に書く人がそちらを手本にする）。
            ConditionExpression: "attribute_not_exists(id)",
        }));
        // **メンションの通知は、保存に成功したあとで。** 相手は見られる人だけ
        // （`resolveStoryMentions` が絞った）。通知は失敗しても投稿を失敗にしない
        // （`pushNotification` が握る）。ブロックの再確認は `pushNotification` が持つ
        for (const to of mentionRecipients) {
            await pushNotification(to, {
                type: "storymention",
                photoId: story.id,
                photoSrc: safeSrc,
                byName: displayName,
                byId: userId,
                t: story.createdAt,
            });
        }
        // 持ち主への知らせ（`storyshare`）は出さない: 紹介できるのは自分の写真だけになった
        // （2026-11-12・`storyPhotoShare.ts`）。種類は前に届いた知らせを出すために画面に残す
        return json(201, { success: true, story });
    } catch (e) {
        console.error("createStory error:", e);
        return jsonError(500, "投稿に失敗しました");
    }
};

// POST /stories/{id}/view — 閲覧記録（認証必要・投稿者本人の閲覧は記録しない）
export const viewStory: APIGatewayProxyHandlerV2WithJWTAuthorizer = async (event) => {
    const viewerId = getUserId(event);
    const storyId = event.pathParameters?.id;
    if (!viewerId || !storyId) {
        return jsonError(400, "不正なリクエスト");
    }
    try {
        const item = await getRow(storyId);
        if (!item || item.story !== true) {
            return jsonError(404, "ストーリーが見つかりません");
        }
        if (item.userId === viewerId) {
            return json(200, { success: true, self: true });
        }
        // **期限切れは「もう無い」。** 行は掃除（毎時）まで残るので、開きっぱなしのタブから来ることがある。
        // 記録すると、消えたはずのストーリーの閲覧者が増え続ける。`expiresAt` の無い古い行は有効扱い
        if (isStoryExpired(item)) {
            return jsonError(404, "ストーリーが見つかりません");
        }
        // **ブロックした相手の閲覧は記録しない。** 一覧（`getStories`）からは
        // 隠しているが、期限をまたいで開きっぱなしのタブや直接叩く経路では
        // ここに来る（この関数のコメント自身がそう書いている）。記録すると、
        // 所有者の閲覧者一覧に**相手が付けた任意の表示名**がそのまま出る
        if (await isBlocked(String(item.userId ?? ""), viewerId)) {
            return jsonError(404, "ストーリーが見つかりません");
        }
        // **フォローしていない人の閲覧は記録しない**（所有者の閲覧者一覧に、見せていない相手が並ぶ）。
        // 一覧ではなくマーカーで見る。読めなければ 500＝記録しない側に倒れる
        if (String(item.userId ?? "") !== viewerId
            && !await isFollowing(String(item.userId ?? ""), viewerId)) {
            return jsonError(404, "ストーリーが見つかりません");
        }
        // 🔴 **「親しい友達だけ」は名簿に居ない人の足あとを残さない**
        // （`storyAudience.ts`。足あと＝所有者の閲覧者一覧に名前が並ぶ。
        // **読めなければ 404**＝記録しない側に倒れる）
        if (!await canViewStoryAudience(item, viewerId)) {
            return jsonError(404, "ストーリーが見つかりません");
        }
        // 表示名はサーバーで引く。クライアント申告を保存すると、改造したクライアントから
        // 任意の名前で閲覧履歴に載れてしまう（notify.ts も同じ理由で申告を信用していない）。
        // 記録すると決まってから引く（本人の閲覧や404では無駄に叩かない）。
        // **退会した本人（期限内のトークン）の閲覧は記録しない**（`liveCaller.ts`）。墓石は
        // 同じ1回の読みで見る。ここより上は読むだけなので、入口で読まずに済む（2026-10-18 判断）
        const caller = await readLiveCaller(viewerId, ["displayName"]);
        if ("gone" in caller) return caller.gone;
        const displayName = displayNameOf(caller.row) ?? DEFAULT_NAME;

        // viewers マップを作ってから、閲覧者を足す（初回の時刻を残す）。
        // **両方に attribute_exists(id) が要る。** UpdateItem は無い行を作るので、削除と競合すると、
        // どの掃除からも辿れない行（消したストーリーを誰が見たか）が残る
        try {
            await ddb.send(new UpdateCommand({
                TableName: PHOTOS_TABLE,
                Key: { id: storyId },
                UpdateExpression: "SET viewers = if_not_exists(viewers, :empty)",
                // **棚へ移った行には書かない。** 上で期限を見てからここまでの間
                // （表示名の往復）に掃除が棚へ移すと、`viewers` を外した行に
                // 閲覧者が書き戻る——行はもう GSI に無いので掃除は二度と来ず、
                // 「他人の名前は消す」が本人が消すまで破れたまま。CCF は下で
                // 「消えた」と同じ 404 に落ちる（見えないものは記録しない）
                ConditionExpression: "attribute_exists(id) AND attribute_not_exists(archivedAt)",
                ExpressionAttributeValues: { ":empty": {} },
            }));
            await ddb.send(new UpdateCommand({
                TableName: PHOTOS_TABLE,
                Key: { id: storyId },
                UpdateExpression: "SET viewers.#uid = if_not_exists(viewers.#uid, :v)",
                ConditionExpression: "attribute_exists(id) AND attribute_not_exists(archivedAt)",
                ExpressionAttributeNames: { "#uid": viewerId },
                ExpressionAttributeValues: {
                    ":v": { ...(displayName ? { displayName } : {}), at: new Date().toISOString() },
                },
            }));
        } catch (e) {
            // 読んだあとに消された。記録するものが無いだけなので 404 で返す
            // （上の存在チェックと同じ扱い）。
            if (isConditionFailed(e)) {
                return jsonError(404, "ストーリーが見つかりません");
            }
            throw e;
        }
        return json(200, { success: true });
    } catch (e) {
        console.error("viewStory error:", e);
        return jsonError(500, "記録に失敗しました");
    }
};

// GET /stories/{id}/viewers — 閲覧者リスト（投稿者本人のみ）
export const getStoryViewers: APIGatewayProxyHandlerV2WithJWTAuthorizer = async (event) => {
    const callerId = getUserId(event);
    const storyId = event.pathParameters?.id;
    if (!callerId || !storyId) {
        return jsonError(400, "不正なリクエスト");
    }

    try {
        const item = await getRow(storyId);
        if (!item || item.story !== true) {
            return jsonError(404, "ストーリーが見つかりません");
        }
        if (item.userId !== callerId) {
            return jsonError(403, "権限がありません");
        }
        // **期限が切れたら、誰が見たかも消える。** 行の `viewers` を掃除が
        // 外すのは最長およそ1時間後（アーカイブへ移すとき）なので、その間も
        // ここで出さない。閲覧者の名前は本人のものではなく、期限とともに
        // 消える側（返信と同じ）。アーカイブの画面から開いても 0 人
        if (isStoryExpired(item)) {
            return json(200, { viewers: [], count: 0 });
        }

        // **退会した人の名前と、ブロックの間柄の人は出さない。** 閲覧の記録は `viewStory` の時点の写しなので、
        // そのあとの退会やブロックは読むときに見る。`count` はこの一覧から数える
        const viewersMap = (item.viewers ?? {}) as Record<string, { displayName?: string; at?: string; deleted?: boolean }>;
        const entries = Object.entries(viewersMap);
        // 引くのは閲覧者が居るときだけ（`getComments` と同じ）
        const [gone, hidden] = entries.length === 0
            ? [new Set<string>(), new Set<string>()]
            : await Promise.all([
                deletedAmong(entries.map(([userId]) => userId)).then(withUnreadAsDeleted),
                // 読めなければ一覧は返す（`getStories` と同じ判断）
                hiddenOrNone(callerId, "getStoryViewers"),
            ]);
        const viewers = entries
            .filter(([userId]) => !hidden.has(userId))
            // **写しに刻んだ印（`deleted: true`）も見る**（2026-10-18・札 #295）。
            // `scripts/scrub-deleted-names.js` が墓石の在るうちに写しへ印を刻むので、
            // 墓石が TTL で消えたあとも伏せが続く（コメント・通知・返信は写しを
            // そのまま返すので印が素通しで届く。ここだけ形を組み直していた）
            .map(([userId, v]) => (gone.has(userId) || v?.deleted === true
                ? { userId, displayName: DELETED_USER_NAME, deleted: true, at: v?.at }
                : { userId, displayName: v?.displayName, at: v?.at }))
            .sort((a, b) => String(b.at ?? "").localeCompare(String(a.at ?? "")));
        return json(200, { viewers, count: viewers.length });
    } catch (e) {
        console.error("getStoryViewers error:", e);
        return jsonError(500, "取得に失敗しました");
    }
};

// DELETE /stories/{id} — 自分のストーリーを削除（投稿者本人 or 管理者）
// DynamoDB レコードと S3 オブジェクトの両方を消す。
export const deleteStory: APIGatewayProxyHandlerV2WithJWTAuthorizer = async (event) => {
    const callerId = getUserId(event);
    const storyId = event.pathParameters?.id;
    if (!callerId || !storyId) return jsonError(400, "不正なリクエスト");

    try {
        const item = await getRow(storyId);
        if (!item || item.story !== true) return jsonError(404, "ストーリーが見つかりません");
        // 見出しどおり「本人 or 管理者」。管理者の分岐が抜けていたため、
        // 全員のトレイに出る不適切なストーリーを消す手段が無かった
        // （AWS コンソールを開くか24時間待つしかなかった）。
        if (item.userId !== callerId && !isAdmin(event)) return jsonError(403, "権限がありません");

        // **S3 を消せなければ行も消さない。** 行は S3 キーの唯一の手がかりで、先に消すと実体（位置情報の入った動画もある）を
        // どの経路からも辿れなくなる。押し直せば続きから消える。棚へ移った行には掃除が来ないので、押し直しだけが道。
        //
        // **管理者が消すときは、残された写真の方から消してもらう。** `keptAs` があると実体は写真のもの。
        // **ここで写真の行を消してはいけない**——派生画像・コメント・ピン留め・静的な頁が残る。全部を片付けるのは
        // 管理 API の写真の削除（`api/src/photosMutate.ts`）で、元のストーリーと返信まで消す。
        // 写して切り離した（`keptCopy`）なら共有していないので、管理者もそのまま消せる
        const keptPhotoId = sharesKeptMedia(item) ? String(item.keptAs) : "";
        if (keptPhotoId && item.userId !== callerId) {
            // 印が死んだIDを指している場合まで断ると、管理者が**何もできなく
            // なる**。実在を確かめてから断る（この枝は管理者の削除だけ）。
            const kept = await getRow(keptPhotoId);
            if (kept) {
                // **どの写真かを言う。** 言わないと管理画面（下書きも並ぶ）から
                // 人手で探すことになり、その間ずっとストーリーは全員のトレイに
                // 残る（最大24時間）
                return jsonError(409, `このストーリーは写真として残されています。写真（${keptPhotoId}）の方を削除してください（元のストーリーも一緒に消えます）`);
            }
            // 写真がもう無い＝実体の持ち主が居ない。普通の削除に落とす
            delete item.keptAs;
        }
        const s3Failures = await s3DeleteMany(storyMediaKeys(item), "deleteStory");
        if (s3Failures > 0) {
            return jsonError(500, "画像の削除を完了できませんでした。時間をおいてもう一度お試しください");
        }
        // **返信と票の文書を先に消す。消せなければ行を残す。** 行が先に消えると、これらの文書は
        // どの経路からも辿れず、24時間で消えるはずの他人の文章が永久に残る
        try {
            await ddb.send(new DeleteCommand({ TableName: PHOTOS_TABLE, Key: { id: storyRepliesId(storyId) } }));
            await ddb.send(new DeleteCommand({ TableName: PHOTOS_TABLE, Key: { id: storyVotesId(storyId) } }));
        } catch (e) {
            console.error(`deleteStory: 返信・票を消せませんでした（${storyId}）:`, e);
            return jsonError(500, "削除を完了できませんでした。時間をおいてもう一度お試しください");
        }
        await ddb.send(new DeleteCommand({ TableName: PHOTOS_TABLE, Key: { id: storyId } }));
        // 行が消えたあとにもう一度（文書 → 行 の間に通った票の文書。`storyVotes.ts`）
        await sweepStoryVotes(storyId);
        return json(200, { success: true });
    } catch (e) {
        console.error("deleteStory error:", e);
        return jsonError(500, "削除に失敗しました");
    }
};

/**
 * 期限切れの行を「アーカイブの棚」へ移す（`archive: true` の行だけ）。
 *
 * 残すのは**本人のもの**（実体・文字・場所・曲）だけ。**他人の言葉と名前は消す**: 返信の文書・`viewers`・`replyCount`。
 * `archivedAt` を刻み、`storyFeed` を外す（一覧の索引から落ち、掃除も二度と拾わない）。
 *
 * **行の更新と文書の削除は1つのトランザクションで。** 分けると、間に届いた返信が文書を作り直し、
 * 他人の返信が棚の行の隣に残る。
 *
 * S3 の実体は残る（URL を控えた人は取れ続ける）。本人が「アーカイブに自動保存」を入にした行だけなので、
 * 既定の「24時間で消える」は変わらない。
 *
 * 返り値: `"archived"`＝移した／`"skipped"`＝条件が外れた（やることは無い）／`"failed"`＝書けなかった（次回また来る）
 */
async function shelveExpiredStory(id: string, item: Record<string, unknown>): Promise<"archived" | "skipped" | "failed"> {
    // **最後の砦。** `archivedAt` に `expiresAt` を写すので、無いと更新が
    // ValidationException になる。ここに来る行は GSI のソートキー／Scan の
    // 絞り込みで必ず持つ（今の経路では来ない）。直す手が無い行なので
    // error では鳴らさない
    if (typeof item.expiresAt !== "string" || !item.expiresAt) {
        console.warn(`cleanup: archive skipped for ${id}: no expiresAt`);
        return "skipped";
    }
    try {
        await ddb.send(new TransactWriteCommand({
            TransactItems: [
                { Update: {
                    TableName: PHOTOS_TABLE,
                    Key: { id },
                    // **`archivedAt` は期限の時刻**（掃除の時刻ではない）。一覧（`getStoryArchive`）は掃除の前の行にも期限の時刻を
                    // 埋めて返すので、掃除の前後で日付が変わらないようにする。`if_not_exists` は、もう刻まれた行を上書きしないため
                    UpdateExpression: "SET archivedAt = if_not_exists(archivedAt, expiresAt) REMOVE storyFeed, viewers, replyCount",
                    // **条件は Scan の絞り込みと同じ物差しにする**（ずれると、絞り込みだけが拾う行が毎時ここで外れ続ける）。
                    // 行が無ければ `#a = :t` が外れるので、`attribute_exists(id)` は要らない。
                    // **`archive` は予約語。** 素で書くと式ごと ValidationException になる（モックの試験では捕まらない）
                    ConditionExpression: "#a = :t AND (attribute_exists(storyFeed) OR attribute_not_exists(archivedAt))",
                    ExpressionAttributeNames: { "#a": "archive" },
                    ExpressionAttributeValues: { ":t": true },
                } },
                { Delete: { TableName: PHOTOS_TABLE, Key: { id: storyRepliesId(id) } } },
                // 票の文書も**他人の uid** なので棚には残さない（棚の行に届く票は `storyVotes.ts` の条件が断る）。
                // 結果（数）も写さない——読みと消しの間に届いた票が数に入らない
                { Delete: { TableName: PHOTOS_TABLE, Key: { id: storyVotesId(id) } } },
            ],
        }));
        return "archived";
    } catch (e) {
        if ((e as { name?: string }).name !== "TransactionCanceledException") {
            // 書けなければ次回に回す（行は GSI に残っているので、また来る）
            console.error(`cleanup: archive failed for ${id}:`, e);
            return "failed";
        }
        // 取り消された。**どれかを言う**——条件が外れた（読んだあとに消された
        // ＝`deleteStory` との普通の競合／もう棚に在る／印が外れた）のか、
        // 混み合って通らなかっただけなのかで、追う必要があるかが変わる。
        // 稀な経路なので1回読み直す。**読み直せなかった回を「消された」と
        // 言わない**——それでは見分けるために読み直した意味が無い
        let fresh: Record<string, unknown> | undefined;
        try {
            fresh = await getRow(id);
        } catch (e2) {
            console.warn(`cleanup: archive skipped for ${id}: re-read failed: ${(e2 as { name?: string }).name ?? "unknown"}`);
            return "skipped";
        }
        // 条件はまだ通る形で残っている＝取り消しの理由は条件ではない
        // （混み合っていた）。次回また来るので、失敗として数える
        if (fresh && fresh.archive === true && ("storyFeed" in fresh || typeof fresh.archivedAt !== "string")) {
            console.error(`cleanup: archive transaction canceled for ${id} (row still in feed; will retry next run)`);
            return "failed";
        }
        console.warn(`cleanup: archive skipped for ${id}: ${fresh
            ? `archive=${String(fresh.archive)} storyFeed=${"storyFeed" in fresh} archivedAt=${String(fresh.archivedAt ?? "")}`
            : "row gone (deleted meanwhile)"}`);
        return "skipped";
    }
}

// 期限切れストーリーの物理削除（毎時スケジュール実行・`serverless.yml` の cron）。
// DynamoDB のレコードと S3 の画像/動画本体の両方を削除する。
// 「アーカイブに自動保存」の印がある行だけは消さずに棚へ移す（`shelveExpiredStory`）。
export const cleanupExpiredStories = async (): Promise<{ deleted: number; archived: number }> => {
    const expired = await queryStories("expired");
    let deleted = 0;
    let archived = 0;
    // **エッジの掃除は最後に1回**（退会と同じ理由）。1行ごとに無効化を作ると
    // 期限切れの件数ぶんできて、CloudFront の「同時に進行できる本数」の上限
    // （既定15）に当たる。断られても `invalidateUploads` は警告だけ出すので、
    // **消えたように見えたまま GPS 入りの動画がエッジに残る**（LEFT-4 の再発）。
    // 1時間ごとに走るので、溜まった回ほど本数が増える＝当たりやすい。
    const edgeKeys: string[] = [];

    for (const item of expired) {
        const id = String(item.id ?? "");
        if (!id) continue;

        // **アーカイブに自動保存の印がある行は、消さずに「期限切れの棚」へ移す**
        // （中身は `shelveExpiredStory`）。移せなかった行は GSI に残るので次回また来る
        if (item.archive === true) {
            if (await shelveExpiredStory(id, item) === "archived") archived++;
            continue;
        }

        // **消せなければ行を残す**（`deleteStory` と同じ理由）。次の実行がまた消しに行く。
        // **1行1リクエストにまとめる。** 直列だと、消せない行（期限の古い順に毎回先頭に来る）で時間を使い切り、
        // 後ろの行に届かなくなる
        const s3Failures = await s3DeleteMany(storyMediaKeys(item), `cleanup(${id})`, edgeKeys);
        if (s3Failures > 0) {
            console.error(`cleanup: keeping ${id} (S3 delete failed; will retry next run)`);
            continue;
        }

        try {
            // 返信の文書も消す（行より先に。`deleteStory` と同じ理由）。
            // **消せなければ行を残して次回に回す**——行が消えると
            // `storyreplies#<id>` はどこからも辿れなくなり、24時間で消える
            // はずの本文が永久に残る（S3 の失敗を `continue` で見送るのと
            // 同じ判断。期限切れの行が残っても利用者には見えない）
            await ddb.send(new DeleteCommand({ TableName: PHOTOS_TABLE, Key: { id: storyRepliesId(id) } }));
            await ddb.send(new DeleteCommand({ TableName: PHOTOS_TABLE, Key: { id: storyVotesId(id) } }));
            await ddb.send(new DeleteCommand({ TableName: PHOTOS_TABLE, Key: { id } }));
            // 行が消えたあとにもう一度（`deleteStory` と同じ理由）
            await sweepStoryVotes(id);
            deleted++;
        } catch (e) {
            console.error(`cleanup: DDB delete failed for ${id}:`, e);
        }
    }

    // 消せたぶんをまとめてエッジからも消す（失敗しても掃除の成否は変えない）
    await invalidateUploads(edgeKeys, "cleanupExpiredStories");

    // `archived` は「索引から外した数」（半端に直された行を撫でた回も含む）
    console.log(`cleanupExpiredStories: deleted ${deleted}, archived ${archived} of ${expired.length} expired stories`);
    return { deleted, archived };
};
