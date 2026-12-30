/**
 * 共同アルバム（案C）。作成・一覧・持ち主が中を見る・招待リンクの発行と取り消し・招待の閲覧。
 *
 * 判定は `invite.ts`（DynamoDB も HTTP も触らない層）に置いてある。
 * ここは「その判定を、実際の行に当てる」だけ。
 *
 * ## データの形（既存の `<種類>#…` の慣習に沿う）
 *
 *   album#<albumId>                  { ownerId, title, createdAt, memberCount, inviteToken?, inviteExpiresAt?, groupId? }
 *   albums#<userId>                  { albumIds: [...] }        … その人が作った一覧
 *   albummember#<albumId>#<userId>   { albumId, userId, joinedAt }
 *   invite#<token>                   { albumId, createdBy, expiresAt, revoked? }
 *
 * ## 招待リンクは「アルバムに1本」
 *
 * 発行し直すと**前のリンクは取り消される**。理由は2つ:
 *   - 配ったリンクを数える必要が無くなる（行が無限に増えない）
 *   - 「前に配ったリンクがまだ生きている」を利用者が把握できる形にする
 * 取り消しは行を消さずに `revoked` を立てる——消すと、切れたリンクを開いた人に
 * 「取り消された」と「そもそも無い」の区別を返せない。
 *
 * ## グループの写真（`groupId` を持つ行・2026-12-11・札 journey.photo-ios#875 の 6）
 *
 * グループと結んだアルバムは `groupAlbum.ts` が作り、メンバーはグループの出入りを写す。🔴 **ここの口では触らせない**:
 * 招待リンクを作る・リンクで入る・名前を変える・消す、は `groupId` があれば「見つかりません」で断る
 * （リンクで入れると、グループの相互フォローの門を通らずに写真を見られる・足せる。グループに無い人が居残る）。
 */

import { rejectBlockedText } from "./contentFilter";
import type { APIGatewayProxyHandlerV2WithJWTAuthorizer, APIGatewayProxyHandlerV2 } from "aws-lambda";
import { randomUUID } from "node:crypto";
import { GetCommand, PutCommand, UpdateCommand, DeleteCommand } from "@aws-sdk/lib-dynamodb";
import { ddb, PHOTOS_TABLE } from "./dynamodb";
// **公開範囲を絞った写真を、招待リンクの下見に出さない**（下の `getInvite`）
import { isRestrictedRow } from "./sanitize";
import { getUserId, jsonError, json, readJsonBody, NO_STORE, NO_STORE_ANYWHERE } from "./http";
import { sanitizeText } from "./sanitize";
import {
    newInviteToken, isValidInviteToken, inviteState, inviteRejection,
    inviteKey, albumKey, albumsOfUserKey, inviteExpiryFrom,
    ALBUMS_PER_USER, ALBUM_TITLE_MAX, MEMBERS_PER_ALBUM, PHOTOS_PER_ALBUM, INVITE_PREVIEW_PHOTOS, INVITE_LOOKUP_BUDGET,
    albumMemberKey, photoOwnerOf, stringList, type InviteItem,
} from "./invite";
import { assertLiveCaller } from "./liveCaller";
import { groupAlbumPhotos, isAlbumId } from "./groupAlbum";
import { isPhotoId } from "./photoVisibility";

type AlbumItem = {
    id: string;
    photoIds?: unknown;
    /**
     * 参加者。**人数はここから数える**（別のカウンタを持たない）。
     *
     * このテーブルはソートキーが無いので `albummember#<albumId>#…` を
     * 前方一致で列挙できない——**アルバムを消すときに参加の印を掃除
     * できるようにする**ために、行にも持つ。上限は `MEMBERS_PER_ALBUM`。
     *
     * 以前は `memberCount` を原子加算していたが、印の書き込みと二重管理に
     * なり、加算だけ失敗するとずれた（しかも減る口が無い）。一本にした。
     */
    memberIds?: unknown;
    ownerId?: string;
    title?: string;
    createdAt?: string;
    memberCount?: number;
    inviteToken?: string;
    inviteExpiresAt?: string;
    /** グループと結んだアルバム（`groupAlbum.ts`）。在ればこのファイルの口では触らせない */
    groupId?: string;
};

/** グループと結んだアルバムか（このファイルの口では「無い」と同じに扱う） */
const isGroupAlbum = (album: AlbumItem | null) => typeof album?.groupId === "string" && album.groupId.length > 0;

/**
 * アルバム1件。`consistent` を渡すと強整合で読む。
 *
 * **既定は結果整合**（費用と速さのため）。ただし「無い」を根拠に
 * **消しにいく**ときだけは強整合で確かめること——作った直後の行は
 * レプリカに載っておらず、既定の読み取りが `null` を返しうる。
 * `comments.ts:75` が同じ理由で切り替えを持っている。
 */
async function getAlbum(albumId: string, consistent = false): Promise<AlbumItem | null> {
    const res = await ddb.send(new GetCommand({
        TableName: PHOTOS_TABLE,
        Key: { id: albumKey(albumId) },
        ...(consistent ? { ConsistentRead: true } : {}),
    }));
    return (res.Item as AlbumItem | undefined) ?? null;
}

/**
 * 一覧に残っているが本体を引けない ID を外す。
 *
 * 削除は「本体を消す → 一覧から外す」の順で、後半が落ちると**ID だけが
 * 一覧に残る**。`listAlbums` はその ID を画面に出さないので、**持ち主は
 * 押す対象すら持てないまま** `createAlbum` の上限（生の配列長）を食われる
 * ＝「画面には0個なのに『50個までです』」。一覧を開くたびに掃除する
 * （どのみち1件ずつ引いているので、追加の読み取りは**消えて見えた分だけ**）。
 *
 * **消す前に強整合で確かめる。** 作った直後の行は結果整合の読み取りで
 * `null` に見えることがあり、それを根拠に外すと**生きているアルバムを
 * 迷子にする**（本体・参加の印・招待リンクは残るのに一覧からだけ消える）。
 */
async function pruneMissingAlbumIds(userId: string, ids: string[], missing: string[]): Promise<void> {
    const gone: string[] = [];
    for (const id of missing) {
        if (!await getAlbum(id, true)) gone.push(id);
    }
    if (gone.length === 0) return;
    const next = ids.filter((v) => !gone.includes(v));
    await ddb.send(new UpdateCommand({
        TableName: PHOTOS_TABLE,
        Key: { id: albumsOfUserKey(userId) },
        UpdateExpression: "SET albumIds = :next",
        // 読んだ時点の姿を条件にする（待っている間に増えた分を消さない）
        ConditionExpression: "albumIds = :prev",
        ExpressionAttributeValues: { ":next": next, ":prev": ids },
    })).catch((e) => console.error(`listAlbums: 一覧の掃除に失敗（${userId}）:`, e));
}

/** 参加者の一覧（読めない形なら空とみなす） */
function memberIdsOf(album: AlbumItem | null): string[] {
    return stringList(album?.memberIds);
}

/** 画面に返す人数。**一覧から数える**（古い行は memberCount に落とす） */
function memberCountOf(album: AlbumItem | null): number {
    const ids = memberIdsOf(album);
    if (ids.length > 0) return ids.length;
    return typeof album?.memberCount === "number" && album.memberCount > 0 ? album.memberCount : 1;
}

/**
 * 招待の行が生きていても、**アルバムの今のリンクでなければ取り消し済み**とみなす（2026-12-30）。
 *
 * 取り消しの印（`revoked`）を書けなかった・一度に2本発行された、のどちらでも、アルバムの行が指していない
 * リンクは持ち主から辿れない（＝二度と取り消せない）。印だけで決めると、それが期限まで最長30日開けた。
 * 旅行プランの招待（`tripShare.ts`）は前からこの形。
 *
 * **食い違って見えたら強整合で読み直してから決める**——発行した直後の結果整合の読み取りは、
 * 前のリンクを持った古い行を返しうる（配ったばかりのリンクを「取り消されています」と断らない）
 */
async function currentInviteAlbum(albumId: string, token: string):
    Promise<{ album: AlbumItem } | { rejected: "notfound" | "revoked" }> {
    let album = await getAlbum(albumId);
    if (album && album.inviteToken !== token) album = await getAlbum(albumId, true);
    // 招待は生きているのにアルバムが無い＝掃除の取りこぼし。グループの写真は招待で見せない・入れない（冒頭）。
    // 利用者には同じ「見つかりません」を返す
    if (!album || isGroupAlbum(album)) return { rejected: "notfound" };
    return album.inviteToken === token ? { album } : { rejected: "revoked" };
}

async function listOwnAlbumIds(userId: string, consistent = false): Promise<string[]> {
    const res = await ddb.send(new GetCommand({
        TableName: PHOTOS_TABLE,
        Key: { id: albumsOfUserKey(userId) },
        ...(consistent ? { ConsistentRead: true } : {}),
    }));
    return stringList(res.Item?.albumIds);
}

/** POST /albums — アルバムを作る */
export const createAlbum: APIGatewayProxyHandlerV2WithJWTAuthorizer = async (event) => {
    const userId = getUserId(event);
    if (!userId) return jsonError(401, "認証が必要です");
    // 退会した本人（期限内のトークン）に書かせない（`liveCaller.ts`）
    const gone = await assertLiveCaller(userId);
    if (gone) return gone;

    const parsed = readJsonBody<{ title?: unknown }>(event);
    if (!parsed.ok) return parsed.response;
    const body = parsed.body;
    const title = sanitizeText(body.title, ALBUM_TITLE_MAX);
    if (!title) return jsonError(400, "アルバムの名前を入れてください");
    // ひどい言葉は保存しない（App Store 1.2・`contentFilter.ts`）
    const rejectedTitle = rejectBlockedText(title);
    if (rejectedTitle) return rejectedTitle;

    const existing = await listOwnAlbumIds(userId);
    // **上限は「作る前」に見る。** 作ってから一覧に入れられないと、
    // どこからも辿れないアルバムが残る
    if (existing.length >= ALBUMS_PER_USER) {
        // 消す口ができたので、案内してよい（`deleteAlbum`）
        return jsonError(403, `アルバムは${ALBUMS_PER_USER}個までです。使わないものを消してください`);
    }

    const albumId = randomUUID();
    const now = new Date().toISOString();
    const album: AlbumItem = { id: albumKey(albumId), ownerId: userId, title, createdAt: now, memberIds: [userId] };
    await ddb.send(new PutCommand({
        TableName: PHOTOS_TABLE,
        Item: album,
        // 新規作成専用。同じキーの行を丸ごと置き換えない（putPhoto と同じ理由）
        ConditionExpression: "attribute_not_exists(id)",
    }));

    // 作った人はそのまま参加者。**アルバムを作ってから一覧に足す**
    // ——逆にすると、作成に失敗したときに存在しない ID が一覧に残る。
    //
    // **途中で失敗したら、作ったアルバムを片付けて 500 を返す。**
    // 参加の印を書けないまま残すと「自分のアルバムなのに自分がメンバーで
    // ない」＝そこに写真を入れられない行ができる（一覧にも出ない）。
    try {
        await ddb.send(new PutCommand({
            TableName: PHOTOS_TABLE,
            Item: { id: albumMemberKey(albumId, userId), albumId, userId, joinedAt: now },
        }));
        await ddb.send(new UpdateCommand({
            TableName: PHOTOS_TABLE,
            Key: { id: albumsOfUserKey(userId) },
            UpdateExpression: "SET albumIds = list_append(if_not_exists(albumIds, :empty), :one)",
            ExpressionAttributeValues: { ":empty": [], ":one": [albumId] },
        }));
    } catch (e) {
        console.error(`createAlbum: 後片付け（${albumId}）:`, e);
        await ddb.send(new DeleteCommand({ TableName: PHOTOS_TABLE, Key: { id: albumKey(albumId) } }))
            .catch(() => undefined);
        return jsonError(500, "アルバムを作れませんでした。もう一度お試しください");
    }

    return json(200, { album: { id: albumId, title, createdAt: now, memberCount: 1 } });
};

/** GET /albums — 自分が作ったアルバム */
export const listAlbums: APIGatewayProxyHandlerV2WithJWTAuthorizer = async (event) => {
    const userId = getUserId(event);
    if (!userId) return jsonError(401, "認証が必要です");

    const ids = await listOwnAlbumIds(userId);
    // **1件ずつ引く。** 数は ALBUMS_PER_USER で抑えてある。
    // 引けなかった行は落とす（消えたアルバムの ID が一覧に残っていても、
    // 画面に「開けない何か」を出さない）
    const albums = [];
    const missing: string[] = [];
    for (const id of ids) {
        const a = await getAlbum(id);
        // **引けなかった ID はここで覚えて、あとで外す。**
        // 画面に出さないだけだと、枠だけ食われて誰も外せない
        // （持ち主の一覧に出ない＝削除を押す対象が無い）。
        // 持ち主が違う行は外さない（消えたのではなく、読み違えの可能性）
        if (!a) { missing.push(id); continue; }
        if (a.ownerId !== userId) continue;
        albums.push({
            id,
            title: a.title ?? "",
            createdAt: a.createdAt ?? "",
            memberCount: memberCountOf(a),
            inviteToken: a.inviteToken,
            inviteExpiresAt: a.inviteExpiresAt,
        });
    }
    // **掃除は「ついで」。落ちても一覧は返す。**
    // 返す中身はもう決まっているので、掃除の読み書きで 500 にすると
    // 「幽霊 ID を持っている人だけ、一覧が丸ごと出せない」を作る
    // （Lambda の同時実行はアカウント全体で10なので、スロットルは起きうる）。
    if (missing.length > 0) {
        await pruneMissingAlbumIds(userId, ids, missing)
            .catch((e) => console.error(`listAlbums: 一覧の掃除に失敗（${userId}）:`, e));
    }
    return json(200, { albums });
};

/**
 * GET /albums/{id}?before= — 自分が作ったアルバムの中（**持ち主だけ**・新しい順の1頁・`next`（写真の id）があれば続き）。
 *
 * 2026-12-27（札 journey.photo-ios#1099）: 中を見る口が招待リンク（`getInvite`）しか無く、リンクを作っていない・
 * 期限が切れた持ち主は、自分のアルバムを開けなかった。
 *
 * 写真は `groupAlbumPhotos` が、見る人（持ち主）に今見せてよいものだけを、表示に要る欄だけで返す
 * （下書き・ストーリー・公開範囲・ブロック。アルバムの持ち主でも、仲間の「親しい友達」の写真は見せない）。
 * **招待のトークンは返さない**（一覧が返す。ここでは要らない）。書き込みもしない
 */
export const getOwnAlbum: APIGatewayProxyHandlerV2WithJWTAuthorizer = async (event) => {
    const userId = getUserId(event);
    if (!userId) return jsonError(401, "認証が必要です");
    const albumId = event.pathParameters?.id;
    // 強整合で読む（作った直後・写真を足した直後に開くため）。
    // 持ち主でない・無い・グループの写真は同じ 404（実在を教えない）
    const album = isAlbumId(albumId) ? await getAlbum(albumId, true) : null;
    if (!album || album.ownerId !== userId || isGroupAlbum(album)) return jsonError(404, "アルバムが見つかりません");

    const before = event.queryStringParameters?.before;
    const page = await groupAlbumPhotos({ photoIds: stringList(album.photoIds) }, userId, null, isPhotoId(before) ? before : undefined);
    return json(200, {
        album: { id: albumId, title: album.title ?? "", createdAt: album.createdAt ?? "", memberCount: memberCountOf(album) },
        photos: page.photos,
        next: page.next,
    }, NO_STORE);
};

/** POST /albums/{id}/invite — 招待リンクを発行する（前のリンクは取り消す） */
export const createInvite: APIGatewayProxyHandlerV2WithJWTAuthorizer = async (event) => {
    const userId = getUserId(event);
    if (!userId) return jsonError(401, "認証が必要です");
    // 退会した本人（期限内のトークン）に書かせない（`liveCaller.ts`）
    const gone = await assertLiveCaller(userId);
    if (gone) return gone;
    const albumId = event.pathParameters?.id;
    if (!albumId) return jsonError(400, "アルバムが指定されていません");

    const album = await getAlbum(albumId);
    // **持ち主でなければ「無い」と返す。** 403 だと、その ID のアルバムが
    // 実在することを教えてしまう。グループの写真には招待リンクを作らない（冒頭）
    if (!album || album.ownerId !== userId || isGroupAlbum(album)) return jsonError(404, "アルバムが見つかりません");

    const token = newInviteToken();
    const now = Date.now();
    const expiresAt = inviteExpiryFrom(now);
    await ddb.send(new PutCommand({
        TableName: PHOTOS_TABLE,
        Item: { id: inviteKey(token), albumId, createdBy: userId, createdAt: new Date(now).toISOString(), expiresAt },
        ConditionExpression: "attribute_not_exists(id)",
    }));

    // **前のリンクを取り消す。** 新しいのを配ったのに古いのが生きていると、
    // 「取り消したつもり」が効かない。行は消さずに印を立てる
    // （消すと「取り消された」と「そもそも無い」を返し分けられない）
    if (album.inviteToken && isValidInviteToken(album.inviteToken)) {
        await ddb.send(new UpdateCommand({
            TableName: PHOTOS_TABLE,
            Key: { id: inviteKey(album.inviteToken) },
            UpdateExpression: "SET revoked = :t",
            ConditionExpression: "attribute_exists(id)",
            ExpressionAttributeValues: { ":t": true },
        })).catch(() => undefined);
    }

    // **書き戻しに失敗したら、いま作ったトークンを取り消す。**
    // 取り消しは `album.inviteToken` からしか辿れないので、書き戻せないまま
    // 残すと**取り消せない生きたリンクが30日残る**（画面はエラーを出すので
    // 配られはしないが、回収する手段が無い）。
    try {
        await ddb.send(new UpdateCommand({
            TableName: PHOTOS_TABLE,
            Key: { id: albumKey(albumId) },
            UpdateExpression: "SET inviteToken = :t, inviteExpiresAt = :e",
            ConditionExpression: "attribute_exists(id) AND ownerId = :me",
            ExpressionAttributeValues: { ":t": token, ":e": expiresAt, ":me": userId },
        }));
    } catch (e) {
        console.error(`createInvite: 書き戻しに失敗したので取り消します（${albumId}）:`, e);
        await ddb.send(new UpdateCommand({
            TableName: PHOTOS_TABLE,
            Key: { id: inviteKey(token) },
            UpdateExpression: "SET revoked = :t",
            ConditionExpression: "attribute_exists(id)",
            ExpressionAttributeValues: { ":t": true },
        })).catch(() => undefined);
        return jsonError(500, "招待リンクを作れませんでした。もう一度お試しください");
    }

    return json(200, { token, expiresAt });
};

/** DELETE /albums/{id}/invite — 招待リンクを取り消す */
export const revokeInvite: APIGatewayProxyHandlerV2WithJWTAuthorizer = async (event) => {
    const userId = getUserId(event);
    if (!userId) return jsonError(401, "認証が必要です");
    const albumId = event.pathParameters?.id;
    if (!albumId) return jsonError(400, "アルバムが指定されていません");

    // 強整合で読む: 発行した直後の古い行には印がまだ無く、下で「もう無い」と読んで、開けたままのリンクを取り消したと返す
    const album = await getAlbum(albumId, true);
    if (!album || album.ownerId !== userId) return jsonError(404, "アルバムが見つかりません");
    // 既に無い場合も成功で返す（押し直しても同じ結果になる）
    if (!album.inviteToken) return json(200, { ok: true });

    // **書けなかったら成功と言わない。** 失敗を握ってアルバムの印だけ外すと、画面は「取り消した」と出るのに
    // リンクは開けたままで、アルバムから辿れないので押し直すこともできなかった。印を残して 500 を返す
    // （押し直せば続きから）。招待の行がもう無い回（条件が外れた）は、取り消す物が無いので先へ進む
    if (isValidInviteToken(album.inviteToken)) {
        try {
            await ddb.send(new UpdateCommand({
                TableName: PHOTOS_TABLE,
                Key: { id: inviteKey(album.inviteToken) },
                UpdateExpression: "SET revoked = :t",
                ConditionExpression: "attribute_exists(id)",
                ExpressionAttributeValues: { ":t": true },
            }));
        } catch (e) {
            if ((e as { name?: string }).name !== "ConditionalCheckFailedException") {
                console.error(`revokeInvite: 招待リンクを取り消せませんでした（${albumId}）:`, e);
                return jsonError(500, "招待リンクを取り消せませんでした。もう一度お試しください");
            }
        }
    }
    await ddb.send(new UpdateCommand({
        TableName: PHOTOS_TABLE,
        Key: { id: albumKey(albumId) },
        UpdateExpression: "REMOVE inviteToken, inviteExpiresAt",
        ConditionExpression: "attribute_exists(id) AND ownerId = :me",
        ExpressionAttributeValues: { ":me": userId },
    }));
    return json(200, { ok: true });
};

/**
 * GET /invites/{token} — 招待の中身（**未認証で読める**）。
 *
 * 開いた瞬間にログインを求めると拡散の輪がそこで切れるので、閲覧は誰でも。
 * 参加と投稿はログインが要る（S3）。
 *
 * **この口は `PublicReadRole`（`GetItem` だけ）で動く。** 招待の行と
 * アルバムの行を1回ずつ引くだけで済むよう、キーの形をそう決めてある。
 */
export const getInvite: APIGatewayProxyHandlerV2 = async (event) => {
    const token = event.pathParameters?.token;
    // **形を先に見る。** DynamoDB に投げる前に落とせば、未認証の口で
    // 無駄な読み取りを好きなだけ起こされない
    if (!isValidInviteToken(token)) {
        const r = inviteRejection("notfound");
        return jsonError(r.statusCode, r.error);
    }

    const res = await ddb.send(new GetCommand({ TableName: PHOTOS_TABLE, Key: { id: inviteKey(token) } }));
    const invite = (res.Item as InviteItem | undefined) ?? null;
    const state = inviteState(invite, Date.now());
    if (state !== "ok") {
        const r = inviteRejection(state);
        return jsonError(r.statusCode, r.error);
    }

    const current = await currentInviteAlbum(invite!.albumId!, token);
    if ("rejected" in current) {
        const r = inviteRejection(current.rejected);
        return jsonError(r.statusCode, r.error);
    }
    const { album } = current;

    // **写真は新しい順に、決まった数だけ返す。**
    // この口は `PublicReadRole`（写真テーブルは GetItem のみ）で動くので
    // Query が使えない——アルバムの行が持つ ID を1件ずつ引く。
    // 全部引くと写真500枚で GetItem 500回になるので、**上限で切る**。
    const ids = stringList(album.photoIds);
    // **死んだ ID・非公開で窓を埋めない。** 直近24件だけを見ていた頃は、
    // 消された写真がその窓に並ぶと**生きている写真があるのに空に見えた**
    // （`continue` するだけで埋め直していなかった）。新しい方から遡って、
    // 24枚 見つかるか、読み取りの上限に当たるまで進む。
    // 上限があるのは**未認証で叩ける口**だから（好きなだけ読ませない）。
    const candidates = ids.slice().reverse();
    const photos = [];
    let looked = 0;
    for (const pid of candidates) {
        if (photos.length >= INVITE_PREVIEW_PHOTOS) break;
        if (looked >= INVITE_LOOKUP_BUDGET) break;
        looked++;
        const got = await ddb.send(new GetCommand({ TableName: PHOTOS_TABLE, Key: { id: pid } }));
        const p = got.Item as Record<string, unknown> | undefined;
        if (!p || typeof p.src !== "string") continue;
        // **非公開・下書きは出さない。** ここが最後の砦。
        //
        // 入る筋が2つある: (1) `/user/upload?album=X` は「下書き保存」でも
        // `albumId` を送る、(2) あとから非公開にしても `photoIds` からは
        // 消えない（`photoUpdate.ts` が外すのは**削除のとき**だけで、
        // 非公開にしただけでは外さない——外すと再公開のたびに入れ直しになる）。
        // **この口は未認証で叩ける**ので、ここを抜けると
        // 「下書きに入れたつもりの写真が、リンクを持つ誰にでも読める」。
        // 判定は `published !== false`（未指定は公開）——リポジトリ全体の慣習。
        if (p.published === false) continue;
        // 🔴 **公開範囲を絞った写真も出さない。**
        //
        // **この口は未認証で叩ける**（`APIGatewayProxyHandlerV2`——JWT の
        // 認可を付けていない）。招待リンクを持っているだけの人に、
        // 「フォロワーのみ」「親しい友達」の写真の URL を渡していた。
        // `published !== false` だけでは通ってしまう——絞った写真は
        // **公開されている**（`published: true`）ので、下書きではない。
        //
        // ⚠️ **ここは署名で解く問題ではない。** 署名付き URL を返すと、
        // 招待リンクを持つ**誰にでも有効な鍵を配る**ことになり、かえって
        // 悪くなる。誰に見せてよいかを判定できない口では**出さない**。
        //
        // 判定は `api/src/photos.ts` の `isRestricted` と同じ規則
        // （**持っていれば一律**。知らない綴りも隠す側に倒す）。
        if (isRestrictedRow(p)) continue;
        // **返すのは表示に要るものだけ。** 原本（GPS 入り）・S3 のキー・
        // 内部の印は外に出さない（`api/src/photos.ts` の PRIVATE_FIELDS と同じ考え）
        photos.push({
            id: String(p.id ?? ""),
            src: p.src,
            thumbSrc: typeof p.thumbSrc === "string" ? p.thumbSrc : undefined,
            width: typeof p.width === "number" ? p.width : undefined,
            height: typeof p.height === "number" ? p.height : undefined,
            blurDataURL: typeof p.blurDataURL === "string" ? p.blurDataURL : undefined,
            // **持ち主の uid**（2026-10-07 判断）。アプリが、見ている人のブロックした相手の
            // 写真を落とすのに要る（iOS `InviteView` の `dropped.visible`・既知 H-1）。
            // uid は公開の photos.json にも載っていて秘密ではない（`comments.ts` の注記と同じ）。
            // 古い行は `uploadedBy` にしか持たないので、そちらも見る
            userId: photoOwnerOf(p),
        });
    }

    // **キャッシュさせない。** 取り消しが効かなくなる
    return json(200, {
        album: {
            id: invite!.albumId,
            title: album.title ?? "",
            memberCount: memberCountOf(album),
            // **枚数は返さない。** `photoIds` は消された写真の ID を
            // 持ち続けるので、数えると嘘になる（「写真5枚」なのに2枚しか
            // 出ない）。出すなら全件引くことになり、未認証の口では引けない。
        },
        photos,
    }, NO_STORE_ANYWHERE);
};


/**
 * POST /invites/{token}/join — 招待を受けて参加する（**ログインが要る**）。
 *
 * 閲覧は誰でも、参加はログイン。ここが「拡散の輪」の要で、参加した人は
 * 自分のプロフィールを持ち、次の招待者になれる。
 *
 * **何度押しても同じ結果になる**（既に参加していれば成功で返す）。
 * 招待リンクは共有されるものなので、同じ人が二度開くのは普通に起きる。
 */
export const joinAlbum: APIGatewayProxyHandlerV2WithJWTAuthorizer = async (event) => {
    const userId = getUserId(event);
    if (!userId) return jsonError(401, "認証が必要です");
    // 退会した本人（期限内のトークン）に書かせない（`liveCaller.ts`）
    const gone = await assertLiveCaller(userId);
    if (gone) return gone;

    const token = event.pathParameters?.token;
    if (!isValidInviteToken(token)) {
        const r = inviteRejection("notfound");
        return jsonError(r.statusCode, r.error);
    }

    const res = await ddb.send(new GetCommand({ TableName: PHOTOS_TABLE, Key: { id: inviteKey(token) } }));
    const invite = (res.Item as InviteItem | undefined) ?? null;
    const state = inviteState(invite, Date.now());
    if (state !== "ok") {
        const r = inviteRejection(state);
        return jsonError(r.statusCode, r.error);
    }
    const albumId = invite!.albumId!;

    const current = await currentInviteAlbum(albumId, token);
    if ("rejected" in current) {
        const r = inviteRejection(current.rejected);
        return jsonError(r.statusCode, r.error);
    }
    const { album } = current;

    // **既に参加していれば、何も書かずに成功で返す。**
    // 書き直すと参加日時が動き、人数も二重に増える
    const already = await ddb.send(new GetCommand({
        TableName: PHOTOS_TABLE, Key: { id: albumMemberKey(albumId, userId) },
    }));
    if (already.Item) {
        return json(200, { albumId, joined: true, already: true });
    }

    // **人数の上限は「入れる前」に見る。** 超えたら断る（黙って切り捨てない
    // ——`following` の2000人切り捨てと同じ形を作らない）
    if (memberCountOf(album) >= MEMBERS_PER_ALBUM) {
        return jsonError(403, `このアルバムは${MEMBERS_PER_ALBUM}人までです`);
    }

    await ddb.send(new PutCommand({
        TableName: PHOTOS_TABLE,
        Item: { id: albumMemberKey(albumId, userId), albumId, userId, joinedAt: new Date().toISOString() },
        // **二重に入れない。** 同時に2回押されても印は1つ
        ConditionExpression: "attribute_not_exists(id)",
    }));
    // 印を書いてから一覧に足す（逆にすると、印の書き込みが失敗したときに
    // 人数だけ増える）。**上限と重複はここでも条件で見る**——同時に2人が
    // 参加しても、条件付き更新なので上限を超えない
    await ddb.send(new UpdateCommand({
        TableName: PHOTOS_TABLE,
        Key: { id: albumKey(albumId) },
        UpdateExpression: "SET memberIds = list_append(if_not_exists(memberIds, :empty), :one)",
        ConditionExpression:
            "attribute_exists(id) "
            + "AND (attribute_not_exists(memberIds) OR size(memberIds) < :max) "
            + "AND (attribute_not_exists(memberIds) OR NOT contains(memberIds, :uid))",
        ExpressionAttributeValues: { ":empty": [], ":one": [userId], ":uid": userId, ":max": MEMBERS_PER_ALBUM },
    })).catch((e) => {
        // 印は書けているので参加は成立している。一覧に載らないと人数が
        // 1人少なく見えるだけ（黙って握らずログは残す）
        console.error(`joinAlbum: 参加者の一覧に足せませんでした（${albumId}/${userId}）:`, e);
    });

    return json(200, { albumId, joined: true });
};

/**
 * その人がそのアルバムのメンバーか。**GetItem 1回**で分かる形にしてある。
 *
 * `savePhoto` から呼ぶ。ここを通さずに `albumId` を保存できると、
 * **誰でも他人のアルバムに写真を差し込める**。
 */
export async function isAlbumMember(albumId: string, userId: string): Promise<boolean> {
    if (!albumId || !userId) return false;
    // 🔴 グループの写真は、アルバムの行の `memberIds` で決める（グループの出入りを写した一覧が正。
    // 参加の印は同時の同期で書き消しが入れ違いうるので使わない・`groupAlbum.ts`・2026-12-11 確かめ役）
    const album = await ddb.send(new GetCommand({
        TableName: PHOTOS_TABLE, Key: { id: albumKey(albumId) }, ConsistentRead: true,
        ProjectionExpression: "groupId, memberIds",
    }));
    if (isGroupAlbum((album.Item as AlbumItem | undefined) ?? null)) {
        return memberIdsOf((album.Item as AlbumItem | undefined) ?? null).includes(userId);
    }
    const res = await ddb.send(new GetCommand({
        TableName: PHOTOS_TABLE, Key: { id: albumMemberKey(albumId, userId) },
    }));
    return Boolean(res.Item);
}

/**
 * アルバムに写真の ID を足す。
 *
 * **索引を足さずに「このアルバムの写真」を引けるようにするための形**
 * ——招待の閲覧は `PublicReadRole`（写真テーブルは GetItem のみ）で動くので、
 * Query が使えない。上限を超えたら**足さない**（黙って古いものを押し出さない）。
 */
export async function addPhotoToAlbum(albumId: string, photoId: string): Promise<void> {
    await ddb.send(new UpdateCommand({
        TableName: PHOTOS_TABLE,
        Key: { id: albumKey(albumId) },
        UpdateExpression: "SET photoIds = list_append(if_not_exists(photoIds, :empty), :one)",
        // **同じ写真を二度入れない。** 保存の再送（`overwriteOwnPhoto` の経路）で
        // ここを呼ぶようにしたので、押し直すたびに増える形を塞ぐ。
        // 既に入っていれば条件で落ちる（呼び出し側はそれを成功として扱う）。
        ConditionExpression:
            "attribute_exists(id) "
            + "AND (attribute_not_exists(photoIds) OR size(photoIds) < :max) "
            + "AND (attribute_not_exists(photoIds) OR NOT contains(photoIds, :id))",
        ExpressionAttributeValues: { ":empty": [], ":one": [photoId], ":id": photoId, ":max": PHOTOS_PER_ALBUM },
    }));
}

// **実装は `albumCleanup.ts` に移した。** 削除の経路が3つあるのに
// 呼んでいたのは1つだけで、退会と管理者削除が素通りしていた
// ——管理API（`api`）からも呼ぶ必要があり、あちらは import できないので
// 写しを持てる小さなファイルに切り出した（`cdnInvalidate` と同じ手）。
// ここから再輸出するのは、既存の呼び出し元をそのままにするため
export { removePhotoFromAlbum } from "./albumCleanup";

/** PATCH /albums/{id} — アルバムの名前を変える（持ち主だけ） */
export const renameAlbum: APIGatewayProxyHandlerV2WithJWTAuthorizer = async (event) => {
    const userId = getUserId(event);
    if (!userId) return jsonError(401, "認証が必要です");
    // 退会した本人（期限内のトークン）に書かせない（`liveCaller.ts`）
    const gone = await assertLiveCaller(userId);
    if (gone) return gone;
    const albumId = event.pathParameters?.id;
    if (!albumId) return jsonError(400, "アルバムが指定されていません");

    const parsed = readJsonBody<{ title?: unknown }>(event);
    if (!parsed.ok) return parsed.response;
    const body = parsed.body;
    const title = sanitizeText(body.title, ALBUM_TITLE_MAX);
    if (!title) return jsonError(400, "アルバムの名前を入れてください");
    // ひどい言葉は保存しない（App Store 1.2・`contentFilter.ts`）
    const rejectedTitle = rejectBlockedText(title);
    if (rejectedTitle) return rejectedTitle;

    try {
        await ddb.send(new UpdateCommand({
            TableName: PHOTOS_TABLE,
            Key: { id: albumKey(albumId) },
            UpdateExpression: "SET title = :t",
            // **持ち主だけ。** Get で確かめてから Update すると、その間に
            // 持ち主が変わる筋が残る（`createInvite` と同じ形）。グループの写真は変えさせない（冒頭）
            ConditionExpression: "attribute_exists(id) AND ownerId = :me AND attribute_not_exists(groupId)",
            ExpressionAttributeValues: { ":t": title, ":me": userId },
        }));
    } catch (e) {
        if ((e as { name?: string }).name === "ConditionalCheckFailedException") {
            // **持ち主でなければ「無い」と返す**（実在を教えない）
            return jsonError(404, "アルバムが見つかりません");
        }
        throw e;
    }
    return json(200, { ok: true, title });
};

/**
 * DELETE /albums/{id} — アルバムを消す（持ち主だけ）。
 *
 * **写真は消さない。** アルバムは束ねているだけで、写真そのものは
 * 投稿した人のもの。消すのは束ね方（アルバム・参加の印・招待リンク）。
 *
 * 消す順番: **招待を先に取り消す**——アルバムの行を先に消すと、
 * `album.inviteToken` から辿れなくなって**取り消せないリンクが残る**。
 */
export const deleteAlbum: APIGatewayProxyHandlerV2WithJWTAuthorizer = async (event) => {
    const userId = getUserId(event);
    if (!userId) return jsonError(401, "認証が必要です");
    const albumId = event.pathParameters?.id;
    if (!albumId) return jsonError(400, "アルバムが指定されていません");

    let album = await getAlbum(albumId);
    // **「無い」を根拠に一覧を書き換える前に、強整合で確かめる。**
    // 既定の読み取りは結果整合なので、作った直後のアルバムは `null` に
    // 見えることがある。そのまま下の掃除に入ると、**生きているアルバムを
    // 持ち主の一覧からだけ外す**（本体・参加の印・招待リンクは残るので、
    // 招待を配ってあれば他人は入れるのに、持ち主は二度と開けない）。
    if (!album) album = await getAlbum(albumId, true);

    // **本体がもう無くても、一覧に残っていたら外す。**
    //
    // 削除は「本体を消す → 一覧から外す」の順で、後半が落ちると
    // **ID だけが一覧に残る**。`createAlbum` の上限判定は生の配列長を数える
    // ので、**画面にはアルバムが0個なのに「50個までです」で作れない**
    // ——しかも押し直すと本体がもう無いので 404 になり、**永久に詰む**
    // （`removePinnedPhoto` が「枠を1つ永久に食い潰す」として塞いだのと同じ形）。
    // 押し直しで直せるように、ここで一覧の掃除だけ済ませる。
    if (!album) {
        const ids = await listOwnAlbumIds(userId);
        if (!ids.includes(albumId)) return jsonError(404, "アルバムが見つかりません");
        // **掃除できなかったら成功と言わない。** ここで押されたということは
        // 前回が途中で落ちているので、200 を返すと画面は「消しました」と出して
        // 一覧を読み直す——幽霊 ID は一覧に出ないので、**押す対象が消えたまま
        // 枠だけ食われた状態**になる。落ちたことを伝えて、もう一度押させる。
        try {
            await ddb.send(new UpdateCommand({
                TableName: PHOTOS_TABLE,
                Key: { id: albumsOfUserKey(userId) },
                UpdateExpression: "SET albumIds = :next",
                ConditionExpression: "albumIds = :prev",
                ExpressionAttributeValues: { ":next": ids.filter((v) => v !== albumId), ":prev": ids },
            }));
        } catch (e) {
            // **条件不成立は「失敗」ではない。** `listOwnAlbumIds` は結果整合
            // なので、二重タップや `listAlbums` の掃除と競ると、既に外れた
            // あとの古い姿を条件にして落ちる。そのまま 500 にすると
            // 「消せませんでした」→ 押し直すと「見つかりません」と、
            // **消えているのに2回続けて失敗を見せる**。強整合で読み直して、
            // もう一覧に無ければ目的は達している
            if ((e as { name?: string }).name === "ConditionalCheckFailedException"
                && !(await listOwnAlbumIds(userId, true)).includes(albumId)) {
                return json(200, { ok: true });
            }
            console.error(`deleteAlbum: 一覧の掃除に失敗（${albumId}）:`, e);
            return jsonError(500, "アルバムを消せませんでした。もう一度お試しください");
        }
        return json(200, { ok: true });
    }
    // グループの写真は消させない（グループが無くなったときに `groupAlbum.ts` が消す・冒頭）
    if (album.ownerId !== userId || isGroupAlbum(album)) return jsonError(404, "アルバムが見つかりません");

    // 1. 招待リンクを取り消す（**アルバムを消す前に**。あとからでは辿れない）
    if (album.inviteToken && isValidInviteToken(album.inviteToken)) {
        await ddb.send(new UpdateCommand({
            TableName: PHOTOS_TABLE,
            Key: { id: inviteKey(album.inviteToken) },
            UpdateExpression: "SET revoked = :t",
            ConditionExpression: "attribute_exists(id)",
            ExpressionAttributeValues: { ":t": true },
        })).catch(() => undefined);
    }

    // 2. 参加の印。**一覧からしか辿れない**（このテーブルはソートキーが無いので
    //    `albummember#<albumId>#…` を前方一致で列挙できない）
    for (const memberId of memberIdsOf(album)) {
        await ddb.send(new DeleteCommand({
            TableName: PHOTOS_TABLE, Key: { id: albumMemberKey(albumId, memberId) },
        })).catch(() => undefined);
    }

    // 3. アルバム本体
    await ddb.send(new DeleteCommand({ TableName: PHOTOS_TABLE, Key: { id: albumKey(albumId) } }));

    // 4. 持ち主の一覧から外す。**本体を消してから**——先に外すと、途中で
    //    失敗したときにどこからも辿れないアルバムが残る
    const ids = await listOwnAlbumIds(userId);
    if (ids.includes(albumId)) {
        await ddb.send(new UpdateCommand({
            TableName: PHOTOS_TABLE,
            Key: { id: albumsOfUserKey(userId) },
            UpdateExpression: "SET albumIds = :next",
            // その間に別のアルバムが増えていたら何もしない（取りこぼさない）
            ConditionExpression: "albumIds = :prev",
            ExpressionAttributeValues: { ":next": ids.filter((v) => v !== albumId), ":prev": ids },
        })).catch((e) => {
            // ここは握ってよい（**本体はもう消えている**ので、失敗を返すと
            // 「消えていない」という別の嘘になる）。残った ID は
            // `pruneMissingAlbumIds` が一覧を開いたときに外す
            console.error(`deleteAlbum: 一覧から外せませんでした（${albumId}）:`, e);
        });
    }

    return json(200, { ok: true });
};
