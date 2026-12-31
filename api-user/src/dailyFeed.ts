import type { APIGatewayProxyHandlerV2WithJWTAuthorizer } from "aws-lambda";
import { QueryCommand } from "@aws-sdk/lib-dynamodb";
import { ddb, PHOTOS_TABLE } from "./dynamodb";
import { PUBLIC_INDEX } from "./publicFeed";
import { DAILY_FEED_KEY, RESTRICTED_DAILY_FEED_KEY, hideTripFields, isDaily } from "./dailyKind";
import { getUserId, json, jsonError, NO_STORE } from "./http";
import { readUserList } from "./userList";
import { isUserId } from "./closeFriends";
import { followingId } from "./followCheck";
import { hiddenUserIds, isBlocked } from "./blockCheck";
import { canViewPhoto } from "./restrictedFeed";
import { isRestrictedRow } from "./sanitize";
import { isLivePhoto, ownerIdOf } from "./photoRow";
import { isPhotoId, readVisiblePhoto } from "./photoVisibility";
import { getPhotoById, listMyPhotos } from "./ddb-photos";
import { parseLimit, withCurrentDisplayNames } from "./feed";
import { stripPrivate } from "./privateFields";
import { signPhotoImages } from "./signedUrl";
import type { Photo } from "./types";

/**
 * 日常の写真を読む口（2026-12-31 owner）。口の決まりは `docs/api-reference.md` の「日常の写真」。
 *
 *   GET /feed/daily            自分とフォロー中の人の日常（投稿の新しい順）
 *   GET /user/daily/{userId}   その人の日常（プロフィールの順）
 *   GET /user/photos/{id}      1枚（旅も。いいねや保存の一覧、知らせから開くとき）
 *
 * 索引は足していない。`publicFeed-createdAt-index` の日常の仕切り2つと、人ごとの索引を読む
 */

type Row = Record<string, unknown>;
/** 仕切りの中の読んだ所。`null` は読み終わり、`undefined` は始めから */
type Pos = [createdAt: string, id: string] | null | undefined;

const SIDES = [DAILY_FEED_KEY, RESTRICTED_DAILY_FEED_KEY] as const;
/** 1回の Query で読む行と、1回の答えのために見る行の上限（全員ぶんの日常を読んで、見てよい物だけ残す） */
const PAGE = 100;
export const MAX_SCANNED = 2000;

const encode = (v: unknown) => Buffer.from(JSON.stringify(v), "utf8").toString("base64url");
/** `[日時, id]` の組か。`#` は写真でない行の id にしか使わない */
const isPos = (v: unknown): v is [string, string] =>
    Array.isArray(v) && v.length === 2 && typeof v[0] === "string" && /^\d{4}-\d{2}-\d{2}T[0-9:.+Z-]{1,40}$/.test(v[0]) && isPhotoId(v[1]);

/** 送られた続きの印を読む。形が違えば null（中身は日時と id だけなので署名はしない・`feed.ts` と同じ） */
function decode(raw: string): unknown {
    if (raw.length > 1024 || !/^[A-Za-z0-9_-]+$/.test(raw)) return null;
    try {
        return JSON.parse(Buffer.from(raw, "base64url").toString("utf8"));
    } catch {
        return null;
    }
}

const outRow = (row: Row): Row => signPhotoImages(stripPrivate(hideTripFields(row)));
const page = async (rows: Row[], next: unknown) =>
    json(200, { items: await withCurrentDisplayNames(rows.map(outRow)), nextCursor: next ? encode(next) : null }, NO_STORE);

/** 2つの仕切りを1本の新しい順に束ねて読む。`keep` が真の行だけ `limit` 枚まで集める */
async function readMerged(limit: number, start: Pos[], keep: (row: Row) => Promise<boolean>): Promise<{ rows: Row[]; at: Pos[] }> {
    const sides = SIDES.map((key, i) => ({ key, at: start[i], buf: [] as Row[], more: start[i] !== null }));
    const rows: Row[] = [];
    for (let seen = 0; seen < MAX_SCANNED && rows.length < limit; seen++) {
        await Promise.all(sides.filter((s) => s.buf.length === 0 && s.more).map(async (s) => {
            // 絞り込みが無いので、続きがあるのに 0 件の頁は来ない
            const res = await ddb.send(new QueryCommand({
                TableName: PHOTOS_TABLE,
                IndexName: PUBLIC_INDEX,
                KeyConditionExpression: "publicFeed = :k",
                ExpressionAttributeValues: { ":k": s.key },
                ScanIndexForward: false,
                Limit: PAGE,
                ExclusiveStartKey: s.at ? { publicFeed: s.key, createdAt: s.at[0], id: s.at[1] } : undefined,
            }));
            s.buf = (res.Items ?? []) as Row[];
            s.more = !!res.LastEvaluatedKey;
        }));
        const next = sides.filter((s) => s.buf.length > 0)
            .sort((a, b) => String(b.buf[0].createdAt).localeCompare(String(a.buf[0].createdAt)))[0];
        if (!next) break;
        const row = next.buf.shift()!;
        next.at = [String(row.createdAt), String(row.id)];
        if (await keep(row)) rows.push(row);
    }
    return { rows, at: sides.map((s) => (s.buf.length === 0 && !s.more ? null : s.at)) };
}

/** 自分とフォロー中の人の日常。ブロックかフォローを読めなければ投げる（見せてはいけない物を混ぜない） */
async function homeDaily(me: string, limit: number, start: Pos[]) {
    const [following, hidden] = await Promise.all([
        readUserList(followingId(me), isUserId, "フォロー一覧"),
        hiddenUserIds(me),
    ]);
    const people = new Set([me, ...following.filter((id) => !hidden.has(id))]);
    // 公開範囲の確かめは、人と範囲の組ごとに1回
    const seen = new Map<string, Promise<boolean>>();
    const { rows, at } = await readMerged(limit, start, async (row) => {
        const owner = String(row.userId ?? "");
        if (!people.has(owner) || !isDaily(row) || !isLivePhoto(row)) return false;
        if (owner === me || !isRestrictedRow(row)) return true;
        const key = `${owner} ${String(row.audience)}`;
        if (!seen.has(key)) seen.set(key, canViewPhoto(row, me));
        return seen.get(key)!;
    });
    // 送らない所は `undefined` のまま JSON にすると null（読み終わり）に化けるので、0 で書く
    return page(rows, at.some((p) => p !== null) ? { v: 1, at: at.map((p) => (p === undefined ? 0 : p)) } : null);
}

/** 並べた順の鍵（Web とアプリの `arrangedForProfile` と同じ: `profileAt`、無ければ `createdAt` の新しい順、同じなら id の順） */
const placeOf = (p: Photo): [string, string] => [String(p.profileAt ?? p.createdAt ?? ""), p.id];
const inOrder = (a: [string, string], b: [string, string]) =>
    (a[0] === b[0] ? (a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : 0) : a[0] < b[0] ? 1 : -1);

/** その人の日常。並べ替え（`profileAt`）があるので、その人の行を全部読んでから切る（1人の写真は多くて 1,000 枚） */
async function personDaily(me: string, owner: string, limit: number, after: [string, string] | undefined) {
    if (owner !== me && (await Promise.all([isBlocked(owner, me), isBlocked(me, owner)])).some(Boolean)) return page([], null);
    const live = (await listMyPhotos(owner, "daily")).filter(isLivePhoto);
    const seen = new Map<string, Promise<boolean>>();
    const ok = await Promise.all(live.map((p) => {
        const key = String(p.audience ?? "");
        if (!seen.has(key)) seen.set(key, canViewPhoto(p, me));
        return seen.get(key)!;
    }));
    const rows = live.filter((_, i) => ok[i]).sort((a, b) => inOrder(placeOf(a), placeOf(b)))
        .filter((p) => !after || inOrder(after, placeOf(p)) < 0);
    const items = rows.slice(0, limit);
    return page(items as unknown as Row[], rows.length > limit ? { v: 1, after: placeOf(items[items.length - 1]) } : null);
}

/** 1枚。自分の写真は下書きも。見せてよいかは保存と DM と同じ門（`readVisiblePhoto`） */
async function onePhoto(me: string, id: string) {
    let row = isPhotoId(id) ? await readVisiblePhoto(id, me, true) as Row | null : null;
    if (!row) {
        const own = await getPhotoById(id);
        if (own?.src && own.story !== true && ownerIdOf(own) === me) row = own as unknown as Row;
    }
    if (!row) return jsonError(404, "写真が見つかりません");
    return json(200, (await withCurrentDisplayNames([outRow(row)]))[0], NO_STORE);
}

export const handler: APIGatewayProxyHandlerV2WithJWTAuthorizer = async (event) => {
    const me = getUserId(event);
    if (!me) return jsonError(401, "認証が必要です");
    try {
        if (event.routeKey === "GET /user/photos/{id}") return await onePhoto(me, event.pathParameters?.id ?? "");
        const q = event.queryStringParameters ?? {};
        const limit = parseLimit(q.limit);
        if (limit === null) return jsonError(400, "limit が不正です");
        const cursor = (q.cursor === undefined ? { v: 1 } : decode(q.cursor)) as { v?: unknown; at?: unknown; after?: unknown } | null;
        if (cursor?.v !== 1) return jsonError(400, "cursor が不正です");
        if (event.routeKey === "GET /feed/daily") {
            const at = q.cursor === undefined ? [0, 0] : cursor.at;
            if (!Array.isArray(at) || at.length !== SIDES.length || !at.every((p) => p === 0 || p === null || isPos(p))) {
                return jsonError(400, "cursor が不正です");
            }
            return await homeDaily(me, limit, at.map((p) => (p === 0 ? undefined : p)));
        }
        const owner = event.pathParameters?.userId ?? "";
        if (!isUserId(owner)) return jsonError(400, "不正なリクエスト");
        if (q.cursor !== undefined && !isPos(cursor.after)) return jsonError(400, "cursor が不正です");
        return await personDaily(me, owner, limit, cursor.after as [string, string] | undefined);
    } catch (e) {
        console.error("dailyFeed error:", e);
        return jsonError(500, "取得に失敗しました");
    }
};
