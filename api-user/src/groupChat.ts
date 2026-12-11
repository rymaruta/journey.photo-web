import { GetCommand } from "@aws-sdk/lib-dynamodb";
import { randomUUID } from "node:crypto";
import { ddb, PHOTOS_TABLE } from "./dynamodb";
import { updateUserRow } from "./userList";

/**
 * グループの会話の行（2026-11-20・札 journey.photo-ios#582・案「グループチャットを簡単に」の推奨 C）。
 *
 * 行は `groupchat#<groupId>` の1つ。**形は旅行プランの会話（`tripChat.ts`）の写し**: 直近 `GROUP_CHAT_MAX` 通の輪・
 * 1行 `GROUP_CHAT_BUDGET_BYTES` まで（溢れたら古い方から落とす）・`rev` の CAS で追記（`updateUserRow`）。
 *
 * - 1通ずつに**通し番号 `n`** を持たせる（`tripChat.ts` との違い）。入った人に「入る前の話」を見せない・
 *   外された人に「外されるまでの話」だけを見せる窓を、番号で切るため（時刻では同じミリ秒で取り違える）
 * - 未読は通し番号の差（`seq` − その人が読んだ番号）。読んだ番号は `groupsjoined#<uid>` の `reads` に置く
 * - 作った・足した・参加した・抜けた・外した・名前を変えた、は `event` の通（画面は会話の真ん中に短い1行）
 * - 🔴 **`userId` の欄を持たせない**（`userId-createdAt-index` に載る）。本文はログに出さない
 */

export const groupChatKey = (groupId: string) => `groupchat#${groupId}`;

export const GROUP_CHAT_MAX = 200;
export const GROUP_CHAT_BUDGET_BYTES = 40 * 1024;
export const GROUP_TEXT_MAX = 500;
export const GROUP_EXCERPT_MAX = 40;
/** 写真だけの通の抜粋（DM の `DM_PHOTO_TEXT` と同じ言葉） */
export const GROUP_PHOTO_TEXT = "写真を送りました";

/** `photos` は「グループの写真に N 枚足しました」（2026-12-11・札 journey.photo-ios#875 の 6・`groups.ts` の `openAlbum`） */
export type GroupEventType = "created" | "added" | "joined" | "left" | "removed" | "renamed" | "photos";
export type GroupEvent = {
    type: GroupEventType; targets?: string[]; name?: string;
    /** `photos` の枚数 */
    count?: number;
    /** `photos` で知らせた写真（同じ写真を二度知らせない控え・画面には返さない） */
    photoIds?: string[];
};

export type GroupMessage = {
    id: string;
    /** 通し番号（1から） */
    n: number;
    from: string;
    t: string;
    text?: string;
    /** 送った写真（DM と同じ。見せてよいかは読む人ごとに `dmPhotoQuote.ts` が決め直す） */
    photoId?: string;
    event?: GroupEvent;
};

/** 受信箱の1行に出す最後の通 */
export type GroupLast = { from: string; t: string; excerpt: string; event?: GroupEventType };

const EVENT_TYPES: ReadonlySet<string> = new Set(["created", "added", "joined", "left", "removed", "renamed", "photos"]);

function isMessage(x: unknown): x is GroupMessage {
    const m = x as Partial<GroupMessage> | null;
    if (!m || typeof m.id !== "string" || typeof m.from !== "string" || typeof m.t !== "string" || typeof m.n !== "number") return false;
    const ev = m.event as Partial<GroupEvent> | undefined;
    return typeof m.text === "string" || typeof m.photoId === "string" || (!!ev && typeof ev.type === "string" && EVENT_TYPES.has(ev.type));
}

export function groupChatItemsOf(item: Record<string, unknown> | undefined): GroupMessage[] {
    return Array.isArray(item?.items) ? (item!.items as unknown[]).filter(isMessage) : [];
}

const seqOf = (item: Record<string, unknown> | undefined) =>
    typeof item?.seq === "number" && item.seq > 0 ? item.seq : 0;

/** 輪に収める（通数と行の大きさ）。**古い方から落とす** */
export function trimGroupChat(items: GroupMessage[]): GroupMessage[] {
    let out = items.slice(-GROUP_CHAT_MAX);
    while (out.length > 1 && Buffer.byteLength(JSON.stringify(out), "utf8") > GROUP_CHAT_BUDGET_BYTES) out = out.slice(1);
    return out;
}

export function lastOfGroupMessage(m: GroupMessage): GroupLast {
    if (m.event) return { from: m.from, t: m.t, excerpt: "", event: m.event.type };
    const body = m.text && m.text.trim() ? m.text : GROUP_PHOTO_TEXT;
    return { from: m.from, t: m.t, excerpt: body.replace(/\s+/g, " ").slice(0, GROUP_EXCERPT_MAX) };
}

/** 足す前の通（番号は追記のときに付ける） */
export type DraftMessage = Omit<GroupMessage, "n">;

export const draftText = (from: string, text: string | undefined, photoId: string | undefined, id?: string, now = new Date()): DraftMessage =>
    ({ id: id ?? randomUUID(), from, t: now.toISOString(), ...(text ? { text } : {}), ...(photoId ? { photoId } : {}) });

export const draftEvent = (from: string, event: GroupEvent, now = new Date()): DraftMessage =>
    ({ id: randomUUID(), from, t: now.toISOString(), event });

/**
 * 通を足す。書いたあとの通し番号と、番号を付けた通と、書いたあとの会話（知らせの宛先を決めるのに使う）を返す。
 * **同じ id の通がもう在れば足さない**（応答が落ちて同じ id で送り直されたとき・`duplicate`）
 */
export async function appendGroupChat(groupId: string, drafts: DraftMessage[]):
    Promise<{ seq: number; messages: GroupMessage[]; duplicate: boolean; items: GroupMessage[] }> {
    let seq = 0;
    let written: GroupMessage[] = [];
    let duplicate = false;
    let all: GroupMessage[] = [];
    if (drafts.length === 0) return { seq, messages: written, duplicate, items: all };
    // 同じ id を**別の人**が使っていたら、その通とは別の通として新しい id で足す（他人の通を「自分の送り直し」と取り違えない）
    let mine = drafts;
    await updateUserRow(groupChatKey(groupId), groupId, (item) => {
        const items = groupChatItemsOf(item);
        const base = seqOf(item);
        mine = drafts.map((d) => (items.some((m) => m.id === d.id && m.from !== d.from) ? { ...d, id: randomUUID() } : d));
        const known = mine.map((d) => items.find((m) => m.id === d.id && m.from === d.from)).filter((m): m is GroupMessage => !!m);
        if (known.length > 0) {
            duplicate = true;
            written = known;
            seq = base;
            all = items;
            return null;
        }
        duplicate = false;
        written = mine.map((d, i) => ({ ...d, n: base + i + 1 }));
        seq = base + mine.length;
        all = trimGroupChat([...items, ...written]);
        return { groupId, items: all, seq, last: lastOfGroupMessage(written[written.length - 1]) };
    });
    return { seq, messages: written, duplicate, items: all };
}

/**
 * 「写真を N 枚足しました」の1行を足す（2026-12-11・札 journey.photo-ios#875 の 6）。**同じ人がもう知らせた写真は数えない**。
 * 確かめと追記を同じ CAS の中で行うので、同じ写真で同時に2回送っても1行だけ（読んでから書く形だと2行出た・確かめ役）。
 * 知らせる写真が無ければ書かずに `message: null`
 */
export async function appendPhotosEvent(groupId: string, from: string, photoIds: readonly string[]):
    Promise<{ seq: number; message: GroupMessage | null }> {
    let seq = 0;
    let message: GroupMessage | null = null;
    await updateUserRow(groupChatKey(groupId), groupId, (item) => {
        const items = groupChatItemsOf(item);
        const base = seqOf(item);
        seq = base;
        message = null;
        const told = new Set(items.filter((m) => m.from === from && m.event?.type === "photos").flatMap((m) => m.event?.photoIds ?? []));
        const fresh = [...new Set(photoIds)].filter((id) => !told.has(id));
        if (fresh.length === 0) return null;
        const written: GroupMessage = { ...draftEvent(from, { type: "photos", count: fresh.length, photoIds: fresh }), n: base + 1 };
        message = written;
        seq = base + 1;
        return { groupId, items: trimGroupChat([...items, written]), seq, last: lastOfGroupMessage(written) };
    });
    return { seq, message };
}

export async function readGroupChat(groupId: string): Promise<{ items: GroupMessage[]; seq: number }> {
    const res = await ddb.send(new GetCommand({ TableName: PHOTOS_TABLE, Key: { id: groupChatKey(groupId) }, ConsistentRead: true }));
    const item = res.Item as Record<string, unknown> | undefined;
    return { items: groupChatItemsOf(item), seq: seqOf(item) };
}

/**
 * 退会: その人の通を会話から外す（本人が書いた文を残さない）。真ん中の1行の `targets` からも外し、
 * 外して誰も残らない「足した・外した」の1行は消す。**残った会話の最後の1通を返す**（受信箱の行を作り直すため。
 * 会話が無ければ null・通が1つも残らなければ `last` 無し）
 */
export async function stripGroupChatFrom(groupId: string, uid: string): Promise<{ last?: GroupLast } | null> {
    let out: { last?: GroupLast } | null = null;
    await updateUserRow(groupChatKey(groupId), groupId, (item) => {
        out = null;
        if (!item) return null;
        const items = groupChatItemsOf(item);
        const kept = items
            .filter((m) => m.from !== uid)
            .map((m) => (m.event?.targets?.includes(uid) ? { ...m, event: { ...m.event, targets: m.event.targets.filter((x) => x !== uid) } } : m))
            .filter((m) => !(m.event?.targets && m.event.targets.length === 0));
        const last = kept.length > 0 ? lastOfGroupMessage(kept[kept.length - 1]) : undefined;
        out = last ? { last } : {};
        if (JSON.stringify(kept) === JSON.stringify(items)) return null;
        return { groupId, items: kept, seq: seqOf(item), ...(last ? { last } : {}) };
    });
    return out;
}
