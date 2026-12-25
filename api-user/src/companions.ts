import type { APIGatewayProxyHandlerV2WithJWTAuthorizer } from "aws-lambda";
import { BatchGetCommand, DeleteCommand, GetCommand, PutCommand } from "@aws-sdk/lib-dynamodb";
import { ddb, PHOTOS_TABLE } from "./dynamodb";
import { getUserId, jsonError, json, NO_STORE, parseJsonObject } from "./http";
import { assertLiveCaller } from "./liveCaller";
import { hiddenUserIds, isBlocked } from "./blockCheck";
import { isUserId } from "./userId";
import { peerInfos } from "./dm";
import { isMutualFollow } from "./groups";
import { readVisiblePhoto, isPhotoId } from "./photoVisibility";
import { deviceTokens, forgetTokens } from "./devices";
import { apnsConfigured, sendPush } from "./apns";

/**
 * 写真に「一緒に行った人」を付ける（2026-12-21・最高の案 21h・ひゃんさんの「まかせる」「進めていいよ」）。
 *
 * 決まり:
 *  - 付けられるのは写真の持ち主だけ。相手は**おたがいにフォローしている人**だけ（グループと同じ門・`isMutualFollow`）。
 *    ブロックの間柄の人、退会した人は付けられない。1枚に5人まで
 *  - 付けた直後は「確認待ち」。**相手が認めるまで、名前は持ち主と相手の2人にだけ見える**（ほかの人には出さない）
 *  - 相手は認めるか断る。認めたあとでも外れられる（断ると同じ）。持ち主はいつでも外せる
 *
 * 置き場（新しい表、索引は作らない。写真の行は変えない＝公開の一覧や Web の写真の JSON には何も増えない）:
 *  - `companions#<写真ID>`: 持ち主と、付けた人の一覧（`uid`、`status`、`at`）。版 `rev` で書き重ねを止める
 *  - `companionreq#<uid>`: その人あての確認待ち（写真 ID と持ち主・新しい順に20件まで）。知らせを切っている人も、
 *    アプリの通知の画面の上で確認できるように置く。ベルの通知（`notifs#`）には積まない
 *    （Web のベルは知らない種類を出さないので、数だけ増えて行が出ない形になる）
 *  - 写真を消すと `companions#` も消える（`photoUpdate.ts`・`account.ts`）。退会すると `companionreq#` が消え、
 *    ほかの人の写真に残った名前は読むたびに伏せる（`peerInfos` の墓石）
 *
 * 知らせ: 付けられた人へ、文面そのもので送る（新しい鍵は古いアプリで鍵の文字列のまま出るため・`groups.ts`、`tripShare.ts` と同じ）。
 * 押すとアプリの通知の画面が開き、上の「一緒に行った人の確認」から写真へ行ける
 */

export const COMPANIONS_MAX = 5;
/** 1人あての確認待ちの上限（古い方から落とす。落ちても写真の側の「確認待ち」は残り、写真から認められる） */
export const REQUESTS_MAX = 20;
const WRITE_RETRIES = 3;

export type CompanionStatus = "pending" | "accepted";
type Companion = { uid: string; status: CompanionStatus; at: string };
type CompanionsRow = { id: string; photoId: string; ownerId: string; items: Companion[]; rev: number; updatedAt: string };
type RequestItem = { photoId: string; ownerId: string; at: string };
type RequestsRow = { id: string; uid: string; items: RequestItem[]; rev: number };

export const companionsId = (photoId: string) => `companions#${photoId}`;
export const companionRequestsId = (uid: string) => `companionreq#${uid}`;

const errName = (e: unknown) => (e as { name?: string })?.name ?? "Error";
const isConditionFailed = (e: unknown) => (e as { name?: string }).name === "ConditionalCheckFailedException";
const okJson = (body: unknown) => json(200, body, NO_STORE);

function readCompanionItems(raw: unknown): Companion[] {
    if (!Array.isArray(raw)) return [];
    const out: Companion[] = [];
    for (const v of raw as Record<string, unknown>[]) {
        if (typeof v?.uid !== "string" || !isUserId(v.uid)) continue;
        if (v.status !== "pending" && v.status !== "accepted") continue;
        if (out.some((c) => c.uid === v.uid)) continue;
        out.push({ uid: v.uid, status: v.status, at: typeof v.at === "string" ? v.at : "" });
    }
    return out;
}

async function readCompanions(photoId: string, consistent = false): Promise<CompanionsRow | null> {
    const res = await ddb.send(new GetCommand({ TableName: PHOTOS_TABLE, Key: { id: companionsId(photoId) }, ConsistentRead: consistent }));
    const item = res.Item;
    if (!item || typeof item.ownerId !== "string") return null;
    return {
        id: companionsId(photoId), photoId, ownerId: item.ownerId,
        items: readCompanionItems(item.items), rev: typeof item.rev === "number" ? item.rev : 0,
        updatedAt: typeof item.updatedAt === "string" ? item.updatedAt : "",
    };
}

/** 版を見て書く。版が動いていたら false（読み直してやり直す）。一覧が空なら行ごと消す */
async function writeCompanions(row: CompanionsRow, prevRev: number | null): Promise<boolean> {
    try {
        if (row.items.length === 0) {
            await ddb.send(new DeleteCommand({
                TableName: PHOTOS_TABLE, Key: { id: row.id },
                ...(prevRev === null ? {} : { ConditionExpression: "#rev = :rev", ExpressionAttributeNames: { "#rev": "rev" }, ExpressionAttributeValues: { ":rev": prevRev } }),
            }));
            return true;
        }
        await ddb.send(new PutCommand({
            TableName: PHOTOS_TABLE,
            Item: row,
            ...(prevRev === null
                ? { ConditionExpression: "attribute_not_exists(id)" }
                : { ConditionExpression: "#rev = :rev", ExpressionAttributeNames: { "#rev": "rev" }, ExpressionAttributeValues: { ":rev": prevRev } }),
        }));
        return true;
    } catch (e) {
        if (isConditionFailed(e)) return false;
        throw e;
    }
}

/** 持ち主の写真か（下書き、公開範囲を絞った写真も、持ち主なら付けられる）。ストーリーと内部の行は除く */
async function readOwnPhoto(photoId: string, uid: string): Promise<boolean> {
    const res = await ddb.send(new GetCommand({
        TableName: PHOTOS_TABLE, Key: { id: photoId }, ProjectionExpression: "src, story, userId, uploadedBy", ConsistentRead: true,
    }));
    const item = res.Item;
    if (!item?.src || item.story === true) return false;
    const owner = item.userId ?? item.uploadedBy;
    return typeof owner === "string" && owner === uid;
}

/** 確認待ちの行を直す（足す・外す）。失敗しても本筋は止めない（写真の側の「確認待ち」が正） */
async function updateRequests(uid: string, change: (items: RequestItem[]) => RequestItem[]): Promise<void> {
    for (let attempt = 0; attempt <= WRITE_RETRIES; attempt++) {
        try {
            const res = await ddb.send(new GetCommand({ TableName: PHOTOS_TABLE, Key: { id: companionRequestsId(uid) }, ConsistentRead: true }));
            const prev = res.Item;
            const items = readRequestItems(prev?.items);
            const next = change(items).slice(0, REQUESTS_MAX);
            const prevRev = typeof prev?.rev === "number" ? prev.rev : null;
            if (next.length === 0) {
                if (!prev) return;
                await ddb.send(new DeleteCommand({
                    TableName: PHOTOS_TABLE, Key: { id: companionRequestsId(uid) },
                    ConditionExpression: prevRev === null ? "attribute_not_exists(#rev)" : "#rev = :rev",
                    ExpressionAttributeNames: { "#rev": "rev" },
                    ...(prevRev === null ? {} : { ExpressionAttributeValues: { ":rev": prevRev } }),
                }));
                return;
            }
            const row: RequestsRow = { id: companionRequestsId(uid), uid, items: next, rev: (prevRev ?? 0) + 1 };
            await ddb.send(new PutCommand({
                TableName: PHOTOS_TABLE, Item: row,
                ...(prev === undefined
                    ? { ConditionExpression: "attribute_not_exists(id)" }
                    : prevRev === null
                        ? { ConditionExpression: "attribute_not_exists(#rev)", ExpressionAttributeNames: { "#rev": "rev" } }
                        : { ConditionExpression: "#rev = :rev", ExpressionAttributeNames: { "#rev": "rev" }, ExpressionAttributeValues: { ":rev": prevRev } }),
            }));
            return;
        } catch (e) {
            if (isConditionFailed(e) && attempt < WRITE_RETRIES) continue;
            console.error("companions.updateRequests: 確認待ちを直せませんでした:", errName(e));
            return;
        }
    }
}

function readRequestItems(raw: unknown): RequestItem[] {
    if (!Array.isArray(raw)) return [];
    const out: RequestItem[] = [];
    for (const v of raw as Record<string, unknown>[]) {
        if (!isPhotoId(v?.photoId) || typeof v?.ownerId !== "string" || !isUserId(v.ownerId)) continue;
        if (out.some((r) => r.photoId === v.photoId)) continue;
        out.push({ photoId: v.photoId, ownerId: v.ownerId, at: typeof v.at === "string" ? v.at : "" });
    }
    return out;
}

/** 付けられた人へ知らせる（文面そのもの）。ブロックの間柄なら送らない。送れなくても本筋は成功のまま */
async function notifyAdded(to: readonly string[], ownerId: string, photoId: string): Promise<void> {
    if (!apnsConfigured() || to.length === 0) return;
    const ownerName = (await peerInfos([ownerId])).get(ownerId)?.name ?? "名前未設定さん";
    await Promise.allSettled(to.map(async (uid) => {
        try {
            if ((await hiddenUserIds(uid)).has(ownerId)) return;
            const tokens = await deviceTokens(uid);
            if (tokens.length === 0) return;
            const result = await sendPush(tokens, {
                title: "一緒に行った人",
                body: `${ownerName} があなたを写真の「一緒に行った人」に付けました。認めると写真に名前が出ます`,
                data: { type: "companion", photoId },
            });
            if (result.invalid.length > 0) await forgetTokens(uid, result.invalid);
        } catch (e) {
            // 相手の uid は出さない
            console.error("companions.notify: 1人に送れませんでした:", errName(e));
        }
    }));
}

/**
 * 読む人から見た一覧。持ち主には全部、付けられた本人には認めた人と自分、ほかの人には認めた人だけ。
 * 退会した人、読む人がブロックの間柄の人は `shape` で落とす
 */
export function visibleCompanions(items: readonly Companion[], viewer: string, ownerId: string): Companion[] {
    if (viewer === ownerId) return [...items];
    return items.filter((c) => c.status === "accepted" || c.uid === viewer);
}

/**
 * **投稿者とブロックの間柄になった人の集合**（どちら向きでも）。付けたあとにブロックしても行には名前が残るので、
 * 読むたびに投稿者以外の人から伏せる（行を消さないのは、解除したら戻るようにするため）。
 *
 * - 読むのは、投稿者以外の人に見せる名前があるときだけ（GetItem 2回）。投稿者には `hidden` で同じ人が落ちる
 * - **読めなければ null**。呼び手は名前を出さない側に倒す（次に開けば出る。出してしまった名前は戻せない）
 */
async function blockedWithOwner(ownerId: string): Promise<Set<string> | null> {
    try {
        return await hiddenUserIds(ownerId);
    } catch (e) {
        console.error("companions.shape: 投稿者のブロックを読めないので、名前を伏せます:", errName(e));
        return null;
    }
}

async function shape(row: CompanionsRow | null, viewer: string, ownerId: string) {
    const items = row ? visibleCompanions(row.items, viewer, ownerId) : [];
    const showsOthers = viewer !== ownerId && items.some((c) => c.uid !== viewer);
    const [hidden, cutOff] = await Promise.all([
        items.length > 0 ? hiddenUserIds(viewer).catch(() => new Set<string>()) : new Set<string>(),
        showsOthers ? blockedWithOwner(ownerId) : new Set<string>(),
    ]);
    // 自分の名前は自分に見せてよい（外れるために要る）
    const shown = items.filter((c) => !hidden.has(c.uid) && (c.uid === viewer || (cutOff !== null && !cutOff.has(c.uid))));
    const infos = await peerInfos(shown.map((c) => c.uid));
    const companions = shown
        .filter((c) => !infos.get(c.uid)?.deleted)
        .map((c) => {
            const info = infos.get(c.uid);
            return { uid: c.uid, name: info?.name ?? "名前未設定さん", ...(info?.username ? { username: info.username } : {}), status: c.status };
        });
    const mine = row?.items.find((c) => c.uid === viewer)?.status;
    return { companions, canEdit: viewer === ownerId, ...(mine ? { mine } : {}) };
}

/** 本文の uid の一覧を読む。形が違えば null */
export function readUidList(body: Record<string, unknown> | null, me: string): string[] | null {
    const raw = body?.uids;
    if (!Array.isArray(raw) || raw.length > COMPANIONS_MAX * 2) return null;
    const out: string[] = [];
    for (const v of raw) {
        if (typeof v !== "string" || !isUserId(v)) return null;
        if (v === me || out.includes(v)) continue;
        out.push(v);
    }
    return out.length > COMPANIONS_MAX ? null : out;
}

async function putCompanions(uid: string, photoId: string, wanted: string[], now: Date) {
    if (!await readOwnPhoto(photoId, uid)) return jsonError(404, "写真が見つかりません", "notFound");
    for (let attempt = 0; attempt <= WRITE_RETRIES; attempt++) {
        const prev = await readCompanions(photoId, true);
        const had = new Map((prev?.items ?? []).map((c) => [c.uid, c]));
        const fresh = wanted.filter((u) => !had.has(u));
        // 新しく付ける人だけ門に通す（おたがいにフォロー、ブロックの間柄でない、退会していない）。
        // 通らなかった人は数だけ返す（理由は言わない。ブロックと分かる答えを返さない）
        const infos = await peerInfos(fresh);
        const passed = new Set<string>();
        await Promise.all(fresh.map(async (c) => {
            if (infos.get(c)?.deleted) return;
            const [mutual, a, b] = await Promise.all([isMutualFollow(uid, c), isBlocked(uid, c), isBlocked(c, uid)]);
            if (mutual && !a && !b) passed.add(c);
        }));
        const at = now.toISOString();
        const items: Companion[] = wanted.flatMap((u): Companion[] => {
            const old = had.get(u);
            if (old) return [old];
            return passed.has(u) ? [{ uid: u, status: "pending", at }] : [];
        });
        const row: CompanionsRow = { id: companionsId(photoId), photoId, ownerId: uid, items, rev: (prev?.rev ?? 0) + 1, updatedAt: at };
        if (!await writeCompanions(row, prev ? prev.rev : null)) continue;
        const added = items.filter((c) => !had.has(c.uid)).map((c) => c.uid);
        const removed = [...had.keys()].filter((u) => !wanted.includes(u));
        await Promise.all([
            ...added.map((c) => updateRequests(c, (list) => [{ photoId, ownerId: uid, at }, ...list.filter((r) => r.photoId !== photoId)])),
            ...removed.map((c) => updateRequests(c, (list) => list.filter((r) => r.photoId !== photoId))),
        ]);
        await notifyAdded(added, uid, photoId);
        return okJson({ ...await shape(row, uid, uid), notAdded: fresh.length - added.length });
    }
    return jsonError(409, "混み合っています。もう一度お試しください", "conflict");
}

async function answer(uid: string, photoId: string, accept: boolean) {
    for (let attempt = 0; attempt <= WRITE_RETRIES; attempt++) {
        const prev = await readCompanions(photoId, true);
        const me = prev?.items.find((c) => c.uid === uid);
        if (!prev || !me) {
            await updateRequests(uid, (list) => list.filter((r) => r.photoId !== photoId));
            return jsonError(404, "見つかりません", "notFound");
        }
        // 認めるのは、写真が今も読む人に見えるときだけ（消された、絞られた、ブロックされた写真には名前を出さない）
        if (accept && !await readVisiblePhoto(photoId, uid)) return jsonError(404, "写真が見つかりません", "notFound");
        const items: Companion[] = accept
            ? prev.items.map((c) => (c.uid === uid ? { ...c, status: "accepted" as const } : c))
            : prev.items.filter((c) => c.uid !== uid);
        const row: CompanionsRow = { ...prev, items, rev: prev.rev + 1, updatedAt: new Date().toISOString() };
        if (!await writeCompanions(row, prev.rev)) continue;
        await updateRequests(uid, (list) => list.filter((r) => r.photoId !== photoId));
        return okJson({ status: accept ? "accepted" : "removed" });
    }
    return jsonError(409, "混み合っています。もう一度お試しください", "conflict");
}

async function listRequests(uid: string) {
    const res = await ddb.send(new GetCommand({ TableName: PHOTOS_TABLE, Key: { id: companionRequestsId(uid) } }));
    const items = readRequestItems(res.Item?.items);
    if (items.length === 0) return okJson({ requests: [] });
    // 今も確認待ちのものだけ（写真の側が正）
    const keys = items.map((r) => ({ id: companionsId(r.photoId) }));
    const rows = await ddb.send(new BatchGetCommand({ RequestItems: { [PHOTOS_TABLE]: { Keys: keys } } }));
    const pending = new Set<string>();
    for (const row of (rows.Responses?.[PHOTOS_TABLE] ?? []) as Record<string, unknown>[]) {
        const photoId = typeof row.photoId === "string" ? row.photoId : "";
        if (readCompanionItems(row.items).some((c) => c.uid === uid && c.status === "pending")) pending.add(photoId);
    }
    const hidden = await hiddenUserIds(uid).catch(() => new Set<string>());
    const live = items.filter((r) => pending.has(r.photoId) && !hidden.has(r.ownerId));
    const [infos, photos] = await Promise.all([
        peerInfos(live.map((r) => r.ownerId)),
        Promise.all(live.map((r) => readVisiblePhoto(r.photoId, uid).catch(() => null))),
    ]);
    const requests = live.flatMap((r, i) => {
        const photo = photos[i];
        const owner = infos.get(r.ownerId);
        if (!photo || owner?.deleted) return [];
        const thumb = typeof photo.thumbSrc === "string" ? photo.thumbSrc : typeof photo.src === "string" ? photo.src : undefined;
        return [{
            photoId: r.photoId, at: r.at,
            owner: { uid: r.ownerId, name: owner?.name ?? "名前未設定さん", ...(owner?.username ? { username: owner.username } : {}) },
            ...(typeof photo.title === "string" && photo.title ? { title: photo.title } : {}),
            ...(thumb ? { thumbSrc: thumb } : {}),
        }];
    });
    return okJson({ requests });
}

export const handler: APIGatewayProxyHandlerV2WithJWTAuthorizer = async (event) => {
    const uid = getUserId(event);
    if (!uid) return jsonError(401, "認証が必要です");
    const route = event.routeKey;
    try {
        // 書く口は、退会した本人（期限内のトークン）に書かせない（`liveCaller.ts`）
        if (!route.startsWith("GET ")) {
            const gone = await assertLiveCaller(uid);
            if (gone) return gone;
        }
        if (route === "GET /user/companions/requests") return await listRequests(uid);
        const photoId = event.pathParameters?.id;
        if (!isPhotoId(photoId)) return jsonError(400, "不正なリクエスト");
        if (route === "GET /user/photos/{id}/companions") {
            const row = await readCompanions(photoId);
            const own = await readOwnPhoto(photoId, uid);
            if (!own) {
                const photo = await readVisiblePhoto(photoId, uid);
                if (!photo) return jsonError(404, "写真が見つかりません", "notFound");
                return okJson(await shape(row, uid, row?.ownerId ?? ""));
            }
            return okJson(await shape(row, uid, uid));
        }
        if (route === "PUT /user/photos/{id}/companions") {
            const wanted = readUidList(parseJsonObject(event.body), uid);
            if (!wanted) return jsonError(400, "不正なリクエスト", "badCompanions");
            return await putCompanions(uid, photoId, wanted, new Date());
        }
        if (route === "POST /user/photos/{id}/companions/answer") {
            const body = parseJsonObject(event.body);
            if (typeof body?.accept !== "boolean") return jsonError(400, "不正なリクエスト");
            return await answer(uid, photoId, body.accept);
        }
        return jsonError(404, "見つかりません");
    } catch (e) {
        console.error("companions error:", errName(e));
        return jsonError(500, "うまくいきませんでした");
    }
};
