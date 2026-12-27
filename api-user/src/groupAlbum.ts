import { randomUUID } from "node:crypto";
import { BatchGetCommand, DeleteCommand, GetCommand, PutCommand, UpdateCommand, type BatchGetCommandOutput } from "@aws-sdk/lib-dynamodb";
import { ddb, PHOTOS_TABLE } from "./dynamodb";
import { albumKey, albumMemberKey, ALBUM_TITLE_MAX, PHOTOS_PER_ALBUM, photoOwnerOf, stringList } from "./invite";
import { removePhotosFromAlbum } from "./albumCleanup";
import { hiddenUserIds } from "./blockCheck";
import { canViewPhoto } from "./restrictedFeed";
import { isRestrictedRow } from "./sanitize";

/**
 * グループの写真（共同アルバム）（2026-12-11・札 journey.photo-ios#875 の 6。owner 承認 2026-12-11）。
 *
 * グループの会話の上の「会話 | 写真」の写真の側。**今の共同アルバムの行をそのまま使い、グループと1対1で結ぶ。**
 *
 *     group#<groupId>   に `albumId` を1つ足す（`groups.ts` の `Summary`）
 *     album#<albumId>   に `groupId` を1つ足す（この行の `memberIds` はグループのメンバーを写す）
 *
 * 新しい表・GSI・行の種類は作らない。参加の印（`albummember#<albumId>#<uid>`）は今の共同アルバムと同じ行で、
 * 投稿の口（`upload.ts` の `isAlbumMember`）がそのまま通す。
 *
 * ## 決まり
 *
 *   - **作るのは、メンバーが初めて「写真」を開いたとき**（`ensureGroupAlbum`）。前からあるグループを一度に書き換えない
 *   - **グループのアルバムは招待リンクを持たない。** 名前を変える・消す・招待リンクを作る・リンクから入る、の口は
 *     `album.groupId` があれば断る（`albums.ts`）。入れるのはグループのメンバーだけ（相互フォローの門は `groups.ts`）
 *   - 持ち主の一覧（`albums#<uid>`）には入れない。グループのもので、作った人の「アルバムは 50 個まで」に数えない。
 *     `ownerId` は開いた人（今の行の形に合わせるため）。持ち主にしかできない口は上の通り全部断るので、権限には使わない
 *   - **メンバーの出入りを `memberIds` と参加の印に写す**（`syncGroupAlbumMembers`。`groups.ts` の `refreshSummary` から）。
 *     🔴 写す一覧は呼んだ側の手元の値を使わず、**書く直前にメンバーの行を強整合で読み直す**（確かめ役の指摘・2026-12-11）。
 *     出入りが同時に起きたとき、古い一覧で上書きして抜けた人の参加の印を戻さない（戻ると投稿の口を通ってしまう）
 *   - 読む口は頁に分ける（`GROUP_ALBUM_PAGE` 件ずつ・続きは写真の id で指す・公開範囲の確かめはまとめて同時に）
 *   - 🔴 **投稿してよいか（`albums.ts` の `isAlbumMember`）は、グループのアルバムではアルバムの行の `memberIds` で決める。**
 *     参加の印（`albummember#`）は、今の共同アルバムの形に合わせて書くが、判定には使わない（同時の同期で印の書き消しが
 *     入れ違っても、投稿の口を通さない・2026-12-11 確かめ役）
 *   - 🔴 **抜けた人・外された人の写真は、アルバムから外す（写真そのものは消さない）。** 今の共同アルバムには
 *     「抜ける」口が無く、決まりが無かった（2026-12-11 判断）。写真は持ち主のもの（CLAUDE.md「他人の写真は、
 *     その人のもの」）——抜けた人の写真を、その人が居ないまとまりに残して見せ続けない。写真は本人のページに残り、
 *     戻ってきたらまた足せる。外し損ねても、読む口（`groupAlbumPhotos`）が**今のメンバーの写真だけ**を返す
 *   - 読むのはメンバーだけ（`groups.ts` が確かめる）。写真ごとに、見る人に今見せてよいかを決め直す
 *     （下書き・ストーリー・公開範囲・ブロック。`photoVisibility.ts` の `readVisiblePhoto` と同じ規則）
 *   - 画像のファイルを渡す道は作らない（返すのは表示に要る欄だけ。保存の道は今の写真の詳細の決まりのまま）
 */

/** グループのアルバムの行（読むのに要る欄だけ） */
export type GroupAlbumRow = {
    albumId: string;
    groupId?: string;
    memberIds: string[];
    photoIds: string[];
};

/** 返す写真の形（招待の口 `albums.ts` の `getInvite` と同じ欄に、題と撮影地を足す） */
export type GroupAlbumPhoto = {
    id: string;
    src: string;
    thumbSrc?: string;
    width?: number;
    height?: number;
    blurDataURL?: string;
    userId: string;
    title?: string;
    createdAt?: string;
};

const errName = (e: unknown) => (e as { name?: string })?.name ?? "Error";
const isCcf = (e: unknown) => errName(e) === "ConditionalCheckFailedException";

/** アルバムの ID の形（`randomUUID`）。任意の文字列を行の鍵にさせない */
export const isAlbumId = (v: unknown): v is string =>
    typeof v === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);

/** `memberIds` の書き換えのやり直し（`albumCleanup.ts` と同じ考え: 全員が同じ1行を書く） */
const SYNC_RETRIES = 4;
/** 1回の BatchGet の上限 */
const BATCH = 100;
/** 読む口の1頁で見る写真の数（新しい順）。見せられない写真は落とすので、返る枚数はこれ以下 */
export const GROUP_ALBUM_PAGE = 60;
/** 1回の読む口で見る写真の上限（見せられない写真が続いても、ここで止めて `next` を返す） */
export const GROUP_ALBUM_SCAN = 240;

export async function readGroupAlbum(albumId: string): Promise<GroupAlbumRow | null> {
    if (!isAlbumId(albumId)) return null;
    const res = await ddb.send(new GetCommand({ TableName: PHOTOS_TABLE, Key: { id: albumKey(albumId) }, ConsistentRead: true }));
    const item = res.Item as Record<string, unknown> | undefined;
    if (!item) return null;
    return {
        albumId,
        ...(typeof item.groupId === "string" ? { groupId: item.groupId } : {}),
        memberIds: stringList(item.memberIds),
        photoIds: stringList(item.photoIds),
    };
}

/**
 * グループのアルバムを作る（行と、メンバー全員の参加の印）。作った ID を返す。
 * 結び付け（`group#` の `albumId`）は呼ぶ側が書く——同時に2人が開いて2つ作ったら、負けた方を `deleteGroupAlbum` で消す
 */
export async function createGroupAlbum(groupId: string, creator: string, title: string, memberIds: readonly string[]): Promise<string> {
    const albumId = randomUUID();
    const now = new Date().toISOString();
    await ddb.send(new PutCommand({
        TableName: PHOTOS_TABLE,
        // 🔴 `userId` の欄を持たせない（`userId-createdAt-index` に載る・`invite.ts` の `albumKey` の注記）
        Item: {
            id: albumKey(albumId), ownerId: creator, title: title.slice(0, ALBUM_TITLE_MAX), createdAt: now,
            memberIds: [...memberIds], groupId,
        },
        ConditionExpression: "attribute_not_exists(id)",
    }));
    for (const uid of memberIds) {
        await ddb.send(new PutCommand({
            TableName: PHOTOS_TABLE,
            Item: { id: albumMemberKey(albumId, uid), albumId, userId: uid, joinedAt: now },
        }));
    }
    return albumId;
}

/** グループのアルバムを消す（結び付けに負けた・グループが無くなった）。**写真は消さない**（束ね方だけ） */
export async function deleteGroupAlbum(albumId: string, groupId: string): Promise<void> {
    const album = await readGroupAlbum(albumId);
    // 別のグループのアルバム・ふつうの共同アルバムは消さない
    if (!album || album.groupId !== groupId) return;
    for (const uid of album.memberIds) {
        await ddb.send(new DeleteCommand({ TableName: PHOTOS_TABLE, Key: { id: albumMemberKey(albumId, uid) } }))
            .catch((e) => console.error(`groupAlbum: 参加の印を消せませんでした（${albumId}）:`, errName(e)));
    }
    await ddb.send(new DeleteCommand({ TableName: PHOTOS_TABLE, Key: { id: albumKey(albumId) } }));
}

/** 写真の行を、持ち主と表示に要る欄だけまとめて読む（100 件ずつ）。見つからない行は入らない */
async function readPhotoRows(ids: readonly string[], fields: string): Promise<Map<string, Record<string, unknown>>> {
    const out = new Map<string, Record<string, unknown>>();
    for (let i = 0; i < ids.length; i += BATCH) {
        const keys = ids.slice(i, i + BATCH).map((id) => ({ id }));
        let pending: Record<string, unknown> | undefined = {
            [PHOTOS_TABLE]: { Keys: keys, ProjectionExpression: fields, ExpressionAttributeNames: { "#id": "id" } },
        };
        // 読み残し（`UnprocessedKeys`）は3回まで読み直す
        for (let round = 0; pending && round < 3; round++) {
            const res: BatchGetCommandOutput = await ddb.send(new BatchGetCommand({ RequestItems: pending as never }));
            for (const row of (res.Responses?.[PHOTOS_TABLE] ?? []) as Array<Record<string, unknown>>) {
                if (typeof row.id === "string") out.set(row.id, row);
            }
            const rest: { Keys?: unknown[] } | undefined = res.UnprocessedKeys?.[PHOTOS_TABLE];
            pending = rest && (rest.Keys?.length ?? 0) > 0 ? { [PHOTOS_TABLE]: rest } : undefined;
        }
    }
    return out;
}

/**
 * グループのメンバーを、アルバムの `memberIds` と参加の印に写す。抜けた人の写真はアルバムから外す。
 * アルバムが無い・別のグループのものなら何もしない。抜けた人の id を返す。
 *
 * `currentMembers` は**今のメンバーを強整合で読む関数**（`groups.ts` の `readMembers`）。やり直すたびに読み直し、
 * 読んだ一覧を正として書く（アルバムの行 → メンバーの順に読む。逆にすると、読んだ後に入れ替わった一覧で書きうる）。
 * 書いたあと、触った人の参加の印をアルバムの今の `memberIds` に合わせ直す（同時の同期と印の書き消しが入れ違っても残さない）
 */
export async function syncGroupAlbumMembers(
    albumId: string, groupId: string, currentMembers: () => Promise<string[] | null>,
): Promise<string[]> {
    for (let attempt = 0; attempt <= SYNC_RETRIES; attempt++) {
        const album = await readGroupAlbum(albumId);
        if (!album || album.groupId !== groupId) return [];
        const read = await currentMembers();
        if (!read) return [];
        const want = [...new Set(read)];
        const added = want.filter((m) => !album.memberIds.includes(m));
        const gone = album.memberIds.filter((m) => !want.includes(m));
        if (added.length === 0 && gone.length === 0) return [];
        try {
            await ddb.send(new UpdateCommand({
                TableName: PHOTOS_TABLE,
                Key: { id: albumKey(albumId) },
                UpdateExpression: "SET memberIds = :next",
                // 読んだ時点の姿を条件にする（同時の同期が先に書いたら、読み直して今のメンバーで書き直す）
                ConditionExpression: album.memberIds.length > 0
                    ? "attribute_exists(id) AND groupId = :g AND memberIds = :prev"
                    : "attribute_exists(id) AND groupId = :g AND (attribute_not_exists(memberIds) OR size(memberIds) = :zero)",
                ExpressionAttributeValues: {
                    ":next": want, ":g": groupId,
                    ...(album.memberIds.length > 0 ? { ":prev": album.memberIds } : { ":zero": 0 }),
                },
            }));
        } catch (e) {
            if (!isCcf(e)) throw e;
            continue;
        }
        await settleMarks(albumId, [...added, ...gone]);
        if (gone.length > 0 && album.photoIds.length > 0) {
            // 抜けた人の写真をアルバムから外す（写真そのものは消さない・冒頭の決まり）
            const rows = await readPhotoRows(album.photoIds, "#id, userId, uploadedBy");
            const theirs = [...rows.values()].filter((p) => gone.includes(photoOwnerOf(p) ?? "")).map((p) => String(p.id));
            if (theirs.length > 0) await removePhotosFromAlbum(albumId, theirs);
        }
        return gone;
    }
    throw new Error(`syncGroupAlbumMembers: ${albumId} の書き換えが競合し続けました`);
}

/** 参加の印を、アルバムの今の `memberIds` に合わせる（居る人は置く・居ない人は消す） */
async function settleMarks(albumId: string, uids: readonly string[]): Promise<void> {
    if (uids.length === 0) return;
    const now = await readGroupAlbum(albumId);
    const inside = new Set(now?.memberIds ?? []);
    const at = new Date().toISOString();
    for (const uid of new Set(uids)) {
        if (inside.has(uid)) {
            await ddb.send(new PutCommand({
                TableName: PHOTOS_TABLE,
                Item: { id: albumMemberKey(albumId, uid), albumId, userId: uid, joinedAt: at },
                // 前からある印は書き直さない（入った日時を動かさない）
                ConditionExpression: "attribute_not_exists(id)",
            })).catch((e) => { if (!isCcf(e)) throw e; });
        } else {
            await ddb.send(new DeleteCommand({ TableName: PHOTOS_TABLE, Key: { id: albumMemberKey(albumId, uid) } }));
        }
    }
}

/**
 * 見る人に今見せてよい、アルバムの写真（新しい順・1頁）。`before` は前の頁の `next`（**写真の id**・この写真より古いものから）。
 * 位置を数で持たないのは、読み直しや出入り（写真が外れる）で頁の境目がずれないため（2026-12-11 確かめ役）。
 *
 * **1頁を埋めるまで先へ読み進める**（見せられない写真が続いても空の頁で止まらない）。読む数には上限
 * （`GROUP_ALBUM_SCAN`・`getInvite` の `INVITE_LOOKUP_BUDGET` と同じ形）があり、上限で止めたら `next` を返す。
 * `before` の写真がもう無ければ（外れた・消えた）、最初から読む（アプリが id で重ねを除く）。
 *
 * **今のメンバーの写真だけ**（抜けた人の写真を外し損ねても出さない）。`members` が `null` なら持ち主では絞らない——
 * ふつうの共同アルバム（`albums.ts` の `getOwnAlbum`・2026-12-27）は抜ける口が無く、`memberIds` に載り損ねた参加者も
 * 居うる（`joinAlbum`）ので、一覧で絞ると本物の仲間の写真が消える。消された写真・下書き・ストーリーは出さない。
 * 公開範囲を絞った写真は `canViewPhoto`（まとめて同時に確かめる）、ブロックの間柄の人の写真は出さない
 */
export async function groupAlbumPhotos(
    album: Pick<GroupAlbumRow, "photoIds">, viewer: string, members: readonly string[] | null, before?: string,
): Promise<{ photos: GroupAlbumPhoto[]; next: string | null }> {
    const all = album.photoIds.slice(-PHOTOS_PER_ALBUM).reverse();
    const at = before ? all.indexOf(before) : -1;
    let pos = at >= 0 ? at + 1 : 0;
    const out: GroupAlbumPhoto[] = [];
    let last: string | undefined;
    let scanned = 0;
    const hidden = await hiddenUserIds(viewer);
    while (out.length < GROUP_ALBUM_PAGE && pos < all.length && scanned < GROUP_ALBUM_SCAN) {
        const ids = all.slice(pos, pos + Math.min(GROUP_ALBUM_PAGE, GROUP_ALBUM_SCAN - scanned));
        const rows = await readPhotoRows(ids, "#id, src, thumbSrc, width, height, blurDataURL, published, story, userId, uploadedBy, audience, title, createdAt");
        const checked = await Promise.all(ids.map((id) => visiblePhoto(id, rows.get(id), viewer, members, hidden)));
        for (let i = 0; i < ids.length; i++) {
            pos++;
            scanned++;
            last = ids[i];
            const p = checked[i];
            if (p) out.push(p);
            if (out.length >= GROUP_ALBUM_PAGE) break;
        }
    }
    return { photos: out, next: pos < all.length && last ? last : null };
}

/** 1枚を見る人に見せてよいか（よければ返す形にして返す） */
async function visiblePhoto(
    id: string, p: Record<string, unknown> | undefined, viewer: string, members: readonly string[] | null, hidden: Set<string>,
): Promise<GroupAlbumPhoto | null> {
    if (!p || typeof p.src !== "string" || !p.src) return null;
    if (p.published === false || p.story === true) return null;
    const owner = photoOwnerOf(p);
    if (!owner || (members && !members.includes(owner))) return null;
    if (owner !== viewer && hidden.has(owner)) return null;
    if (isRestrictedRow(p) && !await canViewPhoto({ ...p, userId: owner }, viewer)) return null;
    return {
        id,
        src: p.src,
        ...(typeof p.thumbSrc === "string" ? { thumbSrc: p.thumbSrc } : {}),
        ...(typeof p.width === "number" ? { width: p.width } : {}),
        ...(typeof p.height === "number" ? { height: p.height } : {}),
        ...(typeof p.blurDataURL === "string" ? { blurDataURL: p.blurDataURL } : {}),
        userId: owner,
        ...(typeof p.title === "string" && p.title ? { title: p.title } : {}),
        ...(typeof p.createdAt === "string" ? { createdAt: p.createdAt } : {}),
    };
}

/**
 * 「足しました」を会話に出してよい写真（アルバムに入っていて、持ち主が `me`）。
 * 本文の id を信じない——入っていない写真・他人の写真の数で「足しました」を出させない
 */
export async function ownPhotosInAlbum(album: GroupAlbumRow, me: string, photoIds: readonly string[]): Promise<string[]> {
    const asked = [...new Set(photoIds)].filter((id) => album.photoIds.includes(id));
    if (asked.length === 0) return [];
    const rows = await readPhotoRows(asked, "#id, userId, uploadedBy");
    return asked.filter((id) => {
        const p = rows.get(id);
        return !!p && photoOwnerOf(p) === me;
    });
}
