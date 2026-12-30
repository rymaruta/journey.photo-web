import { findBlockedText, CONTENT_REJECTED_CODE, CONTENT_REJECTED_MESSAGE } from "./contentFilter";
import type { APIGatewayProxyHandlerV2WithJWTAuthorizer } from "aws-lambda";
import { GetCommand, PutCommand, UpdateCommand, DeleteCommand, BatchGetCommand } from "@aws-sdk/lib-dynamodb";
import { v4 as uuidv4 } from "uuid";
import { ddb, PHOTOS_TABLE } from "./dynamodb";
import { requireEnv } from "./env";
import { getUserId, jsonError, json, NO_STORE, parseJsonObject } from "./http";
import { displayNameOf, DEFAULT_NAME, DELETED_USER_NAME, deletedAmong, pushDmMessage } from "./notify";
import { truncate, sanitizeText } from "./sanitize";
import { cleanMultilineText, INVISIBLE } from "./textClean";
import { isBlocked, hiddenUserIds } from "./blockCheck";
import { isFollowing } from "./followCheck";
import { readUserList } from "./userList";
import { closeFriendsId, isUserId as isCloseFriendId } from "./closeFriends";
import { isUserId } from "./userId";
import { readLiveCaller } from "./liveCaller";
import { isReportReason, REPORT_NOTE_MAX, saveReport } from "./report";
import { isDeletedProfile } from "./types";
import { storyQuotesFor, type StoryQuote } from "./dmStoryQuote";
import { photoQuotesFor, type PhotoQuote } from "./dmPhotoQuote";
import { tripPlanQuotesFor, type TripPlanQuote } from "./dmTripQuote";
import { readSharedTrip, isTripMember, isPlanId, type SharedTrip } from "./tripPlans";
import { readVisiblePhoto, isPhotoId } from "./photoVisibility";
import {
    DM_CONVS_MAX, DM_REQUESTS_MAX, DM_INBOX_HARD_MAX, DM_DECLINED_MAX, slotCounts,
    DM_EXCERPT_MAX, dmInboxId, declinedAttr, readDmInbox, unreadConvCount,
    type DmEntryState,
} from "./dmInbox";

/**
 * **DM 第1段（2026-11-09・札 #505）。文字だけ・1対1・ストーリーへの返信から始まる会話。**
 *
 * 設計は eng-lead の評価（札 #505）と owner 承認（2026-11-09）による。**GSI・テーブル・TTL は作らない**
 * ——単一テーブルに行の種類を足す（`dmInbox.ts` の冒頭に4種類の一覧）。**保存の形は
 * `storyReplies.ts`（メッセージの輪・条件つき追記）と `follow.ts`（受信箱の原子的な加算）に揃える。**
 *
 * ## 規則（読む前に）
 *
 *   - **会話を始められるのは、相手をフォローしている人だけ**（ストーリーの返信と同じ門）。門に落ちたら 404
 *   - **承認前の規則は全員に同じ**（owner 判断 2026-11-09）: 受け取った人が返信か承認をするまで、送り主は
 *     **3通まで・URL 不可・写真は受け取る相手自身のものだけ**（札 #883）。送り主に返す応答・上限・エラーは相手との関係で変えない。相手が送り主を
 *     フォロー・親しい友達にしているなら受信箱へ直行（プッシュあり）、そうでなければリクエストの棚（プッシュなし）
 *     ——**違うのは受け取る側の置き場所と通知だけ**。受け取った人が返信した時点で承認
 *   - **ブロック**: 送信前に `isBlocked`。一覧・会話は `hiddenUserIds` でふるう。**隠すだけで消さない**
 *     （解除で戻る）。ブロックされた側には**ブロックと分かる応答を返さない**（404）
 *   - **歯止め**: 1日の新規会話 `DM_DAILY_NEW_CONVS` 人・送信 `DM_DAILY_SENT` 通（`dmday#<uid>#<日付>` の原子的な加算）。
 *     会話は1人 `DM_CONVS_MAX` まで——**溢れたら新しい会話を断る**（古い会話を黙って押し出さない）
 *   - **消す**のは自分の側だけ。**両方の受信箱から消えたら本体を物理削除**する
 *   - **本文はサーバーのログに出さない**（失敗は `e.name` だけを書く）。プッシュにも載せない
 *   - E2E 暗号化ではない（運営は通報を受けたときだけ直近20通の写しを読む。プライバシー頁に明記）
 *
 * ## 退会（`purgeDmFor`）
 *
 * 自分の受信箱と、会話ごとの自分の側を外す。**相手の画面には会話が残り、名前は「退会したユーザー」**
 * （相手が受け取った文面は相手の記録でもある。コメントの名前を伏せる扱いと同じ）。
 */

export const DM_TEXT_MAX = 500;
export const DM_MESSAGES_MAX = 200;
/** 会話1つの本体に許すバイト数（件数だけでは守れない。`storyReplies.ts` の `ITEM_BUDGET_BYTES` と同じ理由） */
export const DM_ITEM_BUDGET_BYTES = 40 * 1024;
/** リクエストの段階（承認か返信まで）で送れる文字の数 */
export const DM_REQUEST_MAX = 3;
export const DM_DAILY_NEW_CONVS = 20;
export const DM_DAILY_SENT = 300;
/** 通報に写す直近の通数 */
export const DM_REPORT_LAST = 20;

const WRITE_RETRIES = 3;
const USERS_TABLE = requireEnv("USERS_TABLE");

/**
 * 1通。`via: "story"` はストーリーへの返信から写した通で、`storyId` はそのストーリー
 * （2026-11-10 から書く。**それより前に写した通は持たない**）。
 *
 * `photoId` は送った写真（2026-11-11 から・札 #541）。**写真だけの通は `text` が空**——API に出すときは
 * 古いアプリのために `text` を「写真を送りました」で埋め、`photoOnly: true` を添える（`shapeMessage`）。
 * 新しい GSI・表は作らない（会話の本体の1通に欄を1つ足すだけ）。
 *
 * `tripPlanId` は送った旅行プラン（2026-12-25 から・札 #877）。**プランだけの通は `text` が空でもよい**——API に出すときは
 * 古いアプリのために `text` を「旅行プランを送りました」で埋める。**写真・ストーリーの引用とは同時に持たない**。
 * 新しい表・GSI は作らず、1通に欄を1つ足すだけ。
 */
export type DmMessage = {
    id: string; from: string; text: string; t: string; via?: "story"; storyId?: string; photoId?: string;
    /** 送った旅行プラン（札 #877）。写真・ストーリーの引用とは同時に持たない */
    tripPlanId?: string;
    /**
     * 受け取った人がこの通にハートを付けた（2026-12-19・アプリの板「最高の案」の案7）。1対1の会話なので、
     * 付けられるのは送り主ではない方の1人だけ＝印は1つで足りる。会話の本体の1通に欄を1つ足すだけ（新しい表・GSI なし）
     */
    heart?: true;
};

/** 写真だけの通の、抜粋と古いアプリ向けの本文（文字の無い吹き出しを出させない） */
export const DM_PHOTO_TEXT = "写真を送りました";
/** プランだけの通の、抜粋と古いアプリ向けの本文 */
export const DM_TRIP_PLAN_TEXT = "旅行プランを送りました";

type ConvState = "inbox" | "request";

type DmConv = {
    id: string;
    lo: string;
    hi: string;
    items: DmMessage[];
    state: ConvState;
    /** 会話を始めた人 */
    initiator: string;
    /** 受け取った人が返信か承認をするまでの間に、始めた人が送った通数（**全員に同じ規則**） */
    reqCount: number;
    /** 受け取った人の受信箱へ直行した会話（フォロー返し・親しい友達）か。**置き場所と通知だけの違い**で、送り主の規則には効かない */
    direct?: boolean;
    /** この時刻より前のメッセージは、その人には見せない（自分の側を消した時刻） */
    loClearedAt?: string;
    hiClearedAt?: string;
    /**
     * 最後に送信を取り消した時刻（2026-11-12・送信取り消し）。`?since=` の読み直しがこれより前からなら、
     * 差分ではなく全部を `full: true` で返す（差分だけでは「消えた1通」を相手の画面が知れない）
     */
    unsentAt?: string;
    /**
     * 受け取った人（始めた人ではない方）が一度でも話したか（2026-11-12・確かめ役の指摘）。**通の有無で決めない**
     * ——受け取った人が返信を取り消すと、始めた人の画面が「承認前の3通を使い切った」に戻っていた。
     * この欄より前の会話は通から見る（`peerHasSpoken`）
     */
    replied?: boolean;
    /** 最後に取り消した通と、その通が送り主の通の中で後ろから何番目だったか（押し直しで未読を直すため） */
    lastUnsent?: { id: string; fromEnd: number };
    /**
     * 最後にハートを付けた・外した時刻（2026-12-19・案7）。`?since=` の読み直しがこれより前からなら、
     * 差分ではなく全部を `full: true` で返す（差分は新しい通だけなので、前の通のハートが相手の画面に届かない）
     */
    reactedAt?: string;
    updatedAt: string;
};

export const dmConvKey = (lo: string, hi: string) => `dm#${lo}#${hi}`;
export const dmDayKey = (uid: string, day: string) => `dmday#${uid}#${day}`;
export const dmReportKey = (convId: string, reporter: string) => `dmreport#${convId}#${reporter}`;

/** 会話の ID（API に出す形）。**小さい uid_大きい uid**——2人から一意に決まる */
export function convIdOf(a: string, b: string): string {
    const [lo, hi] = a.toLowerCase() < b.toLowerCase() ? [a, b] : [b, a];
    return `${lo.toLowerCase()}_${hi.toLowerCase()}`;
}

/** 会話 ID を2人に割る。形が違う・順序が違うものは null（任意の文字列を行のキーにさせない） */
export function parseConvId(id: string | undefined): { lo: string; hi: string } | null {
    if (!id) return null;
    const parts = id.split("_");
    if (parts.length !== 2) return null;
    const [lo, hi] = parts;
    if (!isUserId(lo) || !isUserId(hi) || lo !== lo.toLowerCase() || hi !== hi.toLowerCase() || !(lo < hi)) return null;
    return { lo, hi };
}

const sideOf = (c: { lo: string }, uid: string) => (uid === c.lo ? "lo" : "hi") as "lo" | "hi";
const clearedAtOf = (c: DmConv, uid: string): string => (sideOf(c, uid) === "lo" ? c.loClearedAt : c.hiClearedAt) ?? "";

/** JST の日付（日の区切りは日本の0時） */
const dayOf = (ms = Date.now()) => new Date(ms + 9 * 3600 * 1000).toISOString().slice(0, 10);

const isCcf = (e: unknown) => (e as { name?: string })?.name === "ConditionalCheckFailedException";
/** ログに出すのは名前だけ（本文・利用者の値が入りうるメッセージは出さない） */
const errName = (e: unknown) => (e as { name?: string })?.name ?? "Error";

/**
 * 本文の整え。**改行は残す**・見えない字を落とす・上限で切る。中身は `textClean.ts`
 * （2026-11-11、意見箱と共有するため切り出した。振る舞いは同じ）。
 */
export function cleanDmText(v: unknown): string {
    return cleanMultilineText(v, DM_TEXT_MAX);
}

const TLDS = "com|net|org|jp|io|co|me|ly|gl|link|app|dev|xyz|info|biz|cc|tv|to|us|uk|ru|cn|site|online|shop|top|club"
    + "|gg|be|ee|asia|ink|page|live|store|tech";
/** 前後に空白を挟んでも拾う末尾（普通の文の「…です. To be」を拾わないよう、誤爆しにくいものだけ） */
const SPACED_TLDS = "com|net|org|jp|io|co|ly|gl|link|xyz|info|biz|cc|tv|gg|asia|shop|site|online";

/**
 * URL（に見える文字列）を含むか。**リクエストの段階だけ**で使う（承認後はリンクを送ってよい）。
 * 全角・半角の揺れを NFKC でそろえ、見えない文字を落とし、「example。com」「example . com」
 * 「example[.]com」「example(dot)com」の言い換えも点に直してから見る。スキーム・`www.`・よくあるドメインの末尾
 * （`discord.gg`・`youtu.be`・`lin.ee`・`amzn.asia`・`bit.ly`・`t.co` など）を拾う。
 * **完全には防げない。本体の歯止めは「承認前は3通まで」で、これは安い一次の網。**
 */
export function containsUrl(text: string): boolean {
    const t = text.normalize("NFKC").replace(INVISIBLE, "")
        .replace(/[。｡]/g, ".")
        .replace(/\s*[\[(<{【（]\s*(?:\.|dot|ドット)\s*[\])>}】）]\s*/gi, ".")
        .replace(/\s+dot\s+/gi, ".");
    return /(?:https?|ftp):\/\/|www\./i.test(t)
        || new RegExp(`\\b[a-z0-9-]+(?:\\.[a-z0-9-]+)*\\.(?:${TLDS})\\b`, "i").test(t)
        || new RegExp(`\\b[a-z0-9-]+(?:\\s*\\.\\s*[a-z0-9-]+)*\\s*\\.\\s*(?:${SPACED_TLDS})\\b`, "i").test(t);
}

// ---------------------------------------------------------------------------
// 会話の本体
// ---------------------------------------------------------------------------

function parseConv(item: Record<string, unknown> | undefined): DmConv | null {
    if (!item || typeof item.lo !== "string" || typeof item.hi !== "string") return null;
    const items = Array.isArray(item.items)
        ? (item.items as unknown[]).filter((m): m is DmMessage => {
            const x = m as Partial<DmMessage> | null;
            return !!x && typeof x.id === "string" && typeof x.from === "string" && typeof x.text === "string" && typeof x.t === "string";
        })
        : [];
    return {
        id: String(item.id ?? ""),
        lo: item.lo,
        hi: item.hi,
        items,
        state: item.state === "request" ? "request" : "inbox",
        initiator: typeof item.initiator === "string" ? item.initiator : item.lo,
        reqCount: typeof item.reqCount === "number" ? item.reqCount : 0,
        ...(item.direct === true ? { direct: true } : {}),
        ...(typeof item.loClearedAt === "string" ? { loClearedAt: item.loClearedAt } : {}),
        ...(typeof item.hiClearedAt === "string" ? { hiClearedAt: item.hiClearedAt } : {}),
        ...(typeof item.unsentAt === "string" ? { unsentAt: item.unsentAt } : {}),
        ...(item.replied === true ? { replied: true } : {}),
        ...(isLastUnsent(item.lastUnsent) ? { lastUnsent: item.lastUnsent } : {}),
        ...(typeof item.reactedAt === "string" ? { reactedAt: item.reactedAt } : {}),
        updatedAt: typeof item.updatedAt === "string" ? item.updatedAt : "",
    };
}

const isLastUnsent = (v: unknown): v is { id: string; fromEnd: number } =>
    !!v && typeof (v as { id?: unknown }).id === "string" && typeof (v as { fromEnd?: unknown }).fromEnd === "number";

/**
 * 受け取った人（始めた人ではない方）が話したことがあるか。**本体の印（`replied`）が正**——通は取り消しで消えるので、
 * 通の有無だけで決めると、返信を取り消した会話が承認前に戻って見える（2026-11-12・確かめ役の指摘）。
 * 印より前の会話は通から見る
 */
export function peerHasSpoken(c: Pick<DmConv, "initiator" | "items" | "replied">): boolean {
    return c.replied === true || c.items.some((m) => m.from !== c.initiator);
}

async function readConv(lo: string, hi: string, consistent = true): Promise<DmConv | null> {
    const res = await ddb.send(new GetCommand({
        TableName: PHOTOS_TABLE,
        Key: { id: dmConvKey(lo, hi) },
        ...(consistent ? { ConsistentRead: true } : {}),
    }));
    return parseConv(res.Item as Record<string, unknown> | undefined);
}

/** `next` を足しても収まるように、**古い方から**落とす件数 */
export function overBudgetCount(existing: readonly DmMessage[], next: DmMessage): number {
    const size = (arr: readonly DmMessage[]) => Buffer.byteLength(JSON.stringify(arr), "utf8");
    let drop = 0;
    while (drop < existing.length && size([...existing.slice(drop), next]) > DM_ITEM_BUDGET_BYTES) drop++;
    return drop;
}

/** その人に見せるメッセージ（自分の側を消した時刻より後） */
function visibleTo(c: DmConv, uid: string): DmMessage[] {
    const cut = clearedAtOf(c, uid);
    return cut ? c.items.filter((m) => m.t > cut) : c.items;
}

// ---------------------------------------------------------------------------
// 受信箱の書き込み
// ---------------------------------------------------------------------------

export class InboxFullError extends Error {
    constructor(readonly uid: string) {
        super("dm inbox full");
        this.name = "InboxFullError";
    }
}

/**
 * 受信箱の1行を書く。**既にある行は原子的に更新する**（未読は `if_not_exists + :one`——読んでから
 * 書く形だと、同時に2通届いたとき1通ぶんが消える）。無ければ作る（`convs` の map が無い人は先に作る）。
 * 作るときだけ `size(convs) < DM_INBOX_HARD_MAX` を条件にして、**溢れたら `InboxFullError`**
 * （枠ごとの数え方は呼ぶ前に済ませてある。これは競り合いで枠を越えたときの最後の歯止め）。
 *
 * **同じメッセージで二度更新しない**: 行に `lastId` を持たせ、更新の条件を
 * 「行の `t` がこの通以前、かつ `lastId` がこの通の id ではない」にする。応答が落ちて同じ id が再送されても
 * 未読は二重に加算されず、古い通の再送で抜粋・時刻が巻き戻ることも無い。
 * **行が無いとき**（相手が消した・まだ作っていない）は `canCreate` のときだけ作る——重複の再送で、
 * 消された会話の行を復活させない。
 */
async function upsertEntry(
    uid: string,
    convId: string,
    e: { peer: string; t: string; excerpt: string; state: DmEntryState; from: string },
    bump: boolean,
    msgId: string,
    canCreate = true,
): Promise<void> {
    const key = { id: dmInboxId(uid) };
    for (let i = 0; i < WRITE_RETRIES; i++) {
        try {
            await ddb.send(new UpdateCommand({
                TableName: PHOTOS_TABLE,
                Key: key,
                UpdateExpression:
                    "SET convs.#c.#peer = :peer, convs.#c.#t = :t, convs.#c.#x = :x, convs.#c.#s = :s, convs.#c.#lid = :id, convs.#c.#f = :from, "
                    + `convs.#c.#u = ${bump ? "if_not_exists(convs.#c.#u, :z) + :one" : ":z"}, updatedAt = :t`,
                ConditionExpression:
                    "attribute_exists(convs.#c) AND convs.#c.#t <= :t AND (attribute_not_exists(convs.#c.#lid) OR convs.#c.#lid <> :id)",
                ExpressionAttributeNames: { "#c": convId, "#peer": "peer", "#t": "t", "#x": "excerpt", "#s": "state", "#u": "unread", "#lid": "lastId", "#f": "from" },
                ExpressionAttributeValues: {
                    ":peer": e.peer, ":t": e.t, ":x": e.excerpt, ":s": e.state, ":z": 0, ":id": msgId, ":from": e.from, ...(bump ? { ":one": 1 } : {}),
                },
            }));
            return;
        } catch (err) {
            if (!isCcf(err)) throw err;
        }
        // 条件が外れた。行が在る＝この通は反映済み・もっと新しい通が入っている（何もしない）。無ければ作る
        const present = await readDmInbox(uid, true);
        if (present.convs[convId]) return;
        if (!canCreate) return;
        await ddb.send(new UpdateCommand({
            TableName: PHOTOS_TABLE,
            Key: key,
            UpdateExpression: "SET convs = if_not_exists(convs, :empty), uid = :uid, updatedAt = :t",
            ExpressionAttributeValues: { ":empty": {}, ":uid": uid, ":t": e.t },
        }));
        const entry = { peer: e.peer, t: e.t, excerpt: e.excerpt, unread: bump ? 1 : 0, state: e.state, lastId: msgId, from: e.from };
        try {
            await ddb.send(new UpdateCommand({
                TableName: PHOTOS_TABLE,
                Key: key,
                UpdateExpression: "SET convs.#c = :entry",
                ConditionExpression: "attribute_not_exists(convs.#c) AND size(convs) < :cap",
                ExpressionAttributeNames: { "#c": convId },
                ExpressionAttributeValues: { ":entry": entry, ":cap": DM_INBOX_HARD_MAX },
            }));
            return;
        } catch (err) {
            if (!isCcf(err)) throw err;
            // 同時に誰かが作ったのか、上限なのか。行が在れば更新へ戻る
            const box = await readDmInbox(uid, true);
            if (!box.convs[convId]) throw new InboxFullError(uid);
        }
    }
    throw new Error("dm inbox upsert conflict");
}

// ---------------------------------------------------------------------------
// 送信
// ---------------------------------------------------------------------------

export type SendInput = {
    me: string;
    to: string;
    text: unknown;
    /** 冪等の鍵（再送で二重に入れない）。ストーリー返信の写しは返信の id を渡す */
    id?: string;
    via?: "story";
    /** `via: "story"` のときの元のストーリー（通に残し、会話の引用札に使う） */
    storyId?: string;
    /** 送る写真（2026-11-11・札 #541）。送る人に見せてよい写真だけ（`photoVisibility.ts`）。文字は無くてよい */
    photoId?: unknown;
    /** 送る旅行プラン（2026-12-25・札 #877）。送る人がそのプランの仲間のときだけ。写真・ストーリーの引用とは同時に送れない */
    tripPlanId?: unknown;
    /** 端末への知らせを送るか。ストーリー返信の写しは送らない（返信の通知が別に出る） */
    push: boolean;
    myName: string;
};
/** `matched` は言葉の判定で当たった言葉（`content_rejected` のときだけ） */
export type SendFail = { ok: false; status: number; message: string; code?: string; matched?: string };
export type SendOk = {
    ok: true; convId: string; message: DmMessage; state: DmEntryState;
    /**
     * 受け取った側の置き場所（`inbox` か `request`）。**サーバーの中だけで使う**——送り主への応答に
     * 出すと、相手が自分をフォローしているかが読み取れる（`sendResult` は出さない）
     */
    delivered: DmEntryState;
};

/** **理由コードも文面も、相手との関係で変えない**（1種類）。UI の文言は iOS 側で決める */
const URL_REFUSED = "承認されるまではリンクを送れません";
const REQUEST_LIMITED = `承認されるまでは${DM_REQUEST_MAX}通までです`;
/**
 * 承認前に送れる写真は、**受け取る相手自身の写真だけ**（2026-12-12 判断・札 #883・`isRecipientsVisiblePhoto`）。
 * それ以外の写真は断る（2026-11-11 判断・札 #541 から。知らない人から相手の物でない絵が届く口を作らない）。
 * 承認前の歯止めは「3通まで・URL 不可」。理由コードと文面は相手との関係で変えない。文は iOS の `DMText.refusal` と同じ
 */
const PHOTO_REFUSED = "承認されるまでは、相手の写真のほかは送れません";
/** 承認前に送れる旅行プランは、**受け取る相手も仲間のプランだけ**（札 #877。知らない人へプランの存在を知らせる口を作らない） */
const TRIP_PLAN_REFUSED = "承認されるまでは、旅行プランは送れません";

/**
 * 承認前（リクエストの段階）でも添付してよい写真か（2026-12-12 判断・札 #883）。
 * **受け取る相手自身の写真で、送る人に今見せてよいもの**だけ通す——相手の写真を見て話しかける自然な流れで、
 * 写真は持ち主へ連れて行くだけの引用になる（「他人の写真は持ち主だけ」に合う）。それ以外は今までどおり断る。
 * 見せてよいかは `readVisiblePhoto`（下の写真の門と同じ）。URL 不可と3通までの上限は変えない
 */
async function isRecipientsVisiblePhoto(photoId: string, me: string, to: string): Promise<boolean> {
    const row = await readVisiblePhoto(photoId, me);
    const owner = row?.userId ?? row?.uploadedBy;
    return typeof owner === "string" && owner.toLowerCase() === to;
}

const fail = (status: number, message: string, code?: string): SendFail => ({ ok: false, status, message, code });

/**
 * メッセージを1通送る（会話の開始も兼ねる）。**判定は全部ここ1か所**——ストーリー返信の写し
 * （`mirrorStoryReplyToDm`）も同じ門を通る。書く前に読むだけの判定を先にやり、
 * 書くのは「歯止めの加算 → 本体 → 受信箱（相手・自分）→ プッシュ」の順。
 */
export async function sendDm(inp: SendInput): Promise<SendOk | SendFail> {
    const me = inp.me.toLowerCase();
    const to = typeof inp.to === "string" ? inp.to.toLowerCase() : "";
    if (!isUserId(me) || !isUserId(to) || to === me) return fail(400, "不正なリクエスト", "badRequest");
    const text = cleanDmText(inp.text);
    // 写真は ID の形だけ先に見る（見せてよいかは下で読む）。**欄があって形が違えば断る**（黙って文字だけにしない）
    const photoId = inp.photoId === undefined || inp.photoId === null ? undefined : isPhotoId(inp.photoId) ? inp.photoId : null;
    if (photoId === null) return fail(400, "不正なリクエスト", "badRequest");
    // 旅行プラン（札 #877）も同じく、**欄があって形が違えば断る**。写真・ストーリーの引用とは同時に持てない
    const tripPlanId = inp.tripPlanId === undefined || inp.tripPlanId === null ? undefined : isPlanId(inp.tripPlanId) ? inp.tripPlanId : null;
    if (tripPlanId === null) return fail(400, "不正なリクエスト", "badRequest");
    if (tripPlanId && (photoId || inp.via || inp.storyId)) return fail(400, "不正なリクエスト", "badRequest");
    if (!text && !photoId && !tripPlanId) return fail(400, "メッセージを入力してください", "empty");
    // ひどい言葉は送らない（App Store 1.2・`contentFilter.ts`）。ストーリー返信の写しも同じ門を通る
    const matched = text ? findBlockedText(text) : null;
    if (matched !== null) return { ...fail(400, CONTENT_REJECTED_MESSAGE, CONTENT_REJECTED_CODE), matched };
    const msgId = isMessageId(inp.id) ? inp.id : uuidv4();

    // **ブロックされていたら 404**（ブロックと分かる応答は返さない）。自分がブロックした相手には、
    // 自分の操作なので理由を言う
    if (await isBlocked(to, me)) return fail(404, "相手が見つかりません", "notFound");
    if (await isBlocked(me, to)) return fail(403, "ブロック中の相手には送れません", "blockedByMe");
    // 退会した人には送れない（読めなかったときは通さない）
    const gone = await deletedAmong([to]);
    if (gone.unread.size > 0) return fail(500, "送信に失敗しました");
    if (gone.deleted.has(to)) return fail(404, "相手が見つかりません", "notFound");

    const lo = me < to ? me : to;
    const hi = me < to ? to : me;
    const convId = `${lo}_${hi}`;

    const [myBox, theirBox] = await Promise.all([readDmInbox(me, true), readDmInbox(to, true)]);
    // 上限は新しい会話（その人の受信箱に行が無い）だけ断る
    // **自分の枠はふつうの会話の数**（リクエストを受けた数は別枠）。相手の枠は、振り分けが決まってから見る
    if (!myBox.convs[convId] && slotCounts(myBox.convs).normal >= DM_CONVS_MAX) {
        return fail(409, `会話が${DM_CONVS_MAX}件に達しています。不要な会話を削除してください`, "selfFull");
    }

    let message: DmMessage = {
        id: msgId, from: me, text, t: "",
        ...(inp.via ? { via: inp.via } : {}),
        ...(inp.via === "story" && typeof inp.storyId === "string" && inp.storyId ? { storyId: inp.storyId } : {}),
        ...(photoId ? { photoId } : {}),
        ...(tripPlanId ? { tripPlanId } : {}),
    };

    let followsRecipient: boolean | null = null;   // 自分が相手をフォローしているか（門）
    let autoInbox: boolean | null = null;          // 相手が自分をフォロー or 親しい友達か
    let reserved = false;
    let after: { state: ConvState; initiator: string; direct: boolean } | null = null;
    let duplicate = false;
    let peerSpoke = false;   // 相手がこの会話で話したことがあるか（送り主に見せる状態を決める）
    let photoChecked = false;   // 写真を見せてよいかは1回だけ読む（やり直しの度に読まない）
    // 承認前の添付の判定（相手自身の写真か）も1回だけ読む。**印は下の写真の門（`photoChecked`）と分ける**——
    // 1回目が承認済みの会話で門だけ通り、やり直しで会話が消えていたとき、相手の物か確かめていない写真を
    // 承認前の1通目に乗せない（2026-12-12・確かめ役の指摘）。こちらが通れば、下の門も済んでいる
    let recipientPhotoChecked = false;
    const requestPhotoOk = async (): Promise<boolean> => {
        if (!photoId || recipientPhotoChecked) return true;
        if (!await isRecipientsVisiblePhoto(photoId, me, to)) return false;
        recipientPhotoChecked = true;
        photoChecked = true;
        return true;
    };

    // 旅行プランの仲間かは1回だけ読む（やり直しの度に読まない）。承認前の判定（相手も仲間か）もこの1行で見る
    let tripRow: SharedTrip | null | undefined;
    const readTrip = async () => (tripRow ??= await readSharedTrip(tripPlanId!, true));
    // 承認前の判定。**送る人が仲間でなければ、プランの状態によらず同じ 404**（先に見る）。そのうえで受け取る相手も仲間か
    let tripPlanFailure: SendFail = fail(400, TRIP_PLAN_REFUSED, "requestTripPlan");
    const requestTripPlanOk = async (): Promise<boolean> => {
        if (!tripPlanId) return true;
        const row = await readTrip();
        if (!isTripMember(row, me)) { tripPlanFailure = fail(404, "プランが見つかりません", "tripPlanNotFound"); return false; }
        if (!isTripMember(row, to)) { tripPlanFailure = fail(400, TRIP_PLAN_REFUSED, "requestTripPlan"); return false; }
        return true;
    };

    for (let attempt = 0; attempt <= WRITE_RETRIES; attempt++) {
        if (attempt === WRITE_RETRIES) return fail(409, "混み合っています。もう一度お試しください", "busy");
        const conv = await readConv(lo, hi);
        // **時刻は試行ごとに取り直す**（やり直しで古い時刻のまま書くと、`since` で読む側が取りこぼす）
        const now = new Date().toISOString();
        message = { ...message, t: now };
        // 相手（`to`）が話したか。始めた人が自分のときだけ効く（`myState`）ので、受け取った人が話したかの印で見る
        peerSpoke = !!conv && conv.initiator === me && peerHasSpoken(conv);

        // **前回の追記が通っていたら、もう足さない**（応答が失われて再送されたとき。`storyReplies.ts` と同じ）
        const stored = conv?.items.find((m) => m.id === msgId);
        if (conv && stored) {
            message = stored;
            duplicate = true;
            after = { state: conv.state, initiator: conv.initiator, direct: conv.direct === true };
            break;
        }

        // --- 規則 ---
        let nextState: ConvState;
        let bumpReq = false;
        let setInbox = false;
        let initialReq = 0;
        let direct = conv?.direct === true;
        if (!conv) {
            // 会話の始まり。**相手をフォローしている人だけ**
            followsRecipient ??= await isFollowing(to, me);
            if (!followsRecipient) return fail(404, "相手が見つかりません", "notFound");
            autoInbox ??= (await isFollowing(me, to)) || await isCloseFriendOf(to, me);
            // **全員に同じ規則**: 受け取った人が返信か承認をするまで、3通まで・URL 不可・写真は相手自身のものだけ。相手との関係
            // （フォロー返し・親しい友達の直行）で、送り主に返す応答・上限・エラーを変えない。
            // 違うのは受け取る側の置き場所（受信箱かリクエストの棚か）と、端末への知らせの有無だけ
            nextState = "request";
            direct = autoInbox;
            if (containsUrl(text)) return fail(400, URL_REFUSED, "requestUrl");
            if (!await requestPhotoOk()) return fail(400, PHOTO_REFUSED, "requestPhoto");
            if (!await requestTripPlanOk()) return fail(tripPlanFailure.status, tripPlanFailure.message, tripPlanFailure.code);
            // 断られたあとの再送でも、送った通数は戻らない（`dec_<送り主>`・直行の相手が消した場合も同じ）
            const prior = theirBox.declined[me] ?? 0;
            if (prior >= DM_REQUEST_MAX) return fail(429, REQUEST_LIMITED, "requestLimit");
            initialReq = prior + 1;
        } else if (conv.state === "request") {
            direct = conv.direct === true;
            if (conv.initiator === me) {
                if (containsUrl(text)) return fail(400, URL_REFUSED, "requestUrl");
                if (!await requestPhotoOk()) return fail(400, PHOTO_REFUSED, "requestPhoto");
                if (!await requestTripPlanOk()) return fail(tripPlanFailure.status, tripPlanFailure.message, tripPlanFailure.code);
                if (conv.reqCount >= DM_REQUEST_MAX) return fail(429, REQUEST_LIMITED, "requestLimit");
                nextState = "request";
                bumpReq = true;
            } else {
                // **受け取った人の返信が承認**
                nextState = "inbox";
                setInbox = true;
            }
        } else {
            nextState = "inbox";
        }

        // 写真は**送る人に今見せてよい写真だけ**（下書き・非公開・範囲の外・持ち主にブロックされた人は送れない）。
        // **同じ id の再送の判定（上の `stored`）と承認前の断りの後に読む**——入った1通の再送を、その後に写真が
        // 非公開になったことで 404 にしない（2026-11-11・確かめ役の指摘）。受け取る人に見せるかは、読むたびに
        // `dmPhotoQuote.ts` が受け取る人の目で決め直す
        if (photoId && !photoChecked) {
            if (!await readVisiblePhoto(photoId, me)) return fail(404, "写真が見つかりません", "photoNotFound");
            photoChecked = true;
        }
        // 旅行プランは**送る人がそのプランの仲間のときだけ**（札 #877）。仲間でない・無いプランは、同じ 404
        // （プランが在るかを教えない）。再送の判定（上の `stored`）の後に読む理由は写真と同じ。
        // 受け取る人に見せるかは、読むたびに `dmTripQuote.ts` が受け取る人の目で決め直す
        if (tripPlanId && !isTripMember(await readTrip(), me)) return fail(404, "プランが見つかりません", "tripPlanNotFound");

        // 相手の枠（リクエストは別枠）。**書く前に断る**（本体が入ってから 409 にしない）
        const theirStateNow: DmEntryState = nextState === "request" && !direct ? "request" : "inbox";
        if (!theirBox.convs[convId]) {
            const used = slotCounts(theirBox.convs);
            if ((theirStateNow === "request" ? used.requests >= DM_REQUESTS_MAX : used.normal >= DM_CONVS_MAX)) {
                return fail(409, "いま送れません", "unavailable");
            }
        }

        // --- 歯止め（最初の1回だけ加算する） ---
        if (!reserved) {
            if (!await reserveDaily(me, !conv)) {
                return fail(429, "今日はこれ以上送れません。明日またお試しください", "dailyLimit");
            }
            reserved = true;
        }

        // --- 本体 ---
        try {
            if (!conv) {
                await ddb.send(new PutCommand({
                    TableName: PHOTOS_TABLE,
                    Item: {
                        id: dmConvKey(lo, hi), lo, hi, items: [message], state: nextState, initiator: me, direct,
                        reqCount: initialReq, createdAt: now, updatedAt: now,
                    },
                    ConditionExpression: "attribute_not_exists(id)",
                }));
            } else {
                const drop = overBudgetCount(conv.items, message);
                const trimmed = drop > 0 || conv.items.length + 1 > DM_MESSAGES_MAX;
                const kept = [...conv.items.slice(drop), message].slice(-DM_MESSAGES_MAX);
                await ddb.send(new UpdateCommand({
                    TableName: PHOTOS_TABLE,
                    Key: { id: dmConvKey(lo, hi) },
                    UpdateExpression:
                        `SET #items = ${trimmed ? ":kept" : "list_append(#items, :new)"}, updatedAt = :now`
                        + (setInbox ? ", #state = :inbox" : "")
                        // 受け取った人が話した印（取り消しで通が消えても残す）
                        + (conv.initiator !== me ? ", replied = :true" : "")
                        + (bumpReq ? ", reqCount = if_not_exists(reqCount, :z) + :one" : ""),
                    // 長さだけでは、200通/40KB で古い方を落とす書き込みどうしが同じ長さのまま通り、
                    // 先の1通が消える。**最後に書かれた時刻（`updatedAt`）も条件にする**
                    ConditionExpression: "size(#items) = :len AND updatedAt = :prev",
                    ExpressionAttributeNames: { "#items": "items", ...(setInbox ? { "#state": "state" } : {}) },
                    ExpressionAttributeValues: {
                        ":now": now, ":len": conv.items.length, ":prev": conv.updatedAt,
                        ...(trimmed ? { ":kept": kept } : { ":new": [message] }),
                        ...(setInbox ? { ":inbox": "inbox" } : {}),
                        ...(bumpReq ? { ":z": 0, ":one": 1 } : {}),
                        ...(conv.initiator !== me ? { ":true": true } : {}),
                    },
                }));
            }
        } catch (e) {
            if (isCcf(e)) continue;   // 誰かが先に書いた。読み直してやり直す
            throw e;
        }
        after = { state: nextState, initiator: conv?.initiator ?? me, direct };
        break;
    }
    if (!after) return fail(409, "混み合っています。もう一度お試しください", "busy");

    // --- 受信箱（相手 → 自分）。**本体は入っているので、落ちたら 500 を返し、同じ id の再送で続きをやり直す** ---
    const excerpt = excerptOf(message);
    const requestOpen = after.state === "request";
    // 受け取る側の置き場所だけが違う（直行ならリクエストの棚に置かず、プッシュも出す）
    const theirState: DmEntryState = requestOpen && !after.direct ? "request" : "inbox";
    // **送り主に見せる状態は、リクエストでも受信箱直行でも同じ形**（`pending`＝相手が話すか承認するまで）。
    // 相手が自分をフォローしているか・親しい友達にしているかを、状態の違いから読み取らせない
    const myState: DmEntryState = requestOpen || (after.initiator === me && !peerSpoke) ? "pending" : "inbox";
    // 重複の再送では、相手・自分の側が会話を消したあとに行を作り直さない（消した時刻が、この通より後なら作らない）
    let canCreateTheirs = true;
    let canCreateMine = true;
    if (duplicate) {
        const cur = await readConv(lo, hi);
        canCreateTheirs = !cur || clearedAtOf(cur, to) < message.t;
        canCreateMine = !cur || clearedAtOf(cur, me) < message.t;
    }
    try {
        await upsertEntry(to, convId, { peer: me, t: message.t, excerpt, state: theirState, from: me }, true, message.id, canCreateTheirs);
        await upsertEntry(me, convId, { peer: to, t: message.t, excerpt, state: myState, from: me }, false, message.id, canCreateMine);
    } catch (e) {
        if (e instanceof InboxFullError) {
            return fail(409, e.uid === me ? `会話が${DM_CONVS_MAX}件に達しています。不要な会話を削除してください` : "いま送れません",
                e.uid === me ? "selfFull" : "unavailable");
        }
        throw e;
    }

    // --- 端末への知らせ。**リクエストには送らない**・本文は載せない・落ちても送信は成功 ---
    if (inp.push && !duplicate && theirState === "inbox") {
        await pushDmMessage(to, { byName: inp.myName, byId: me, convId })
            .catch((e) => console.error("sendDm: プッシュに失敗:", errName(e)));
    }
    return { ok: true, convId, message, state: myState, delivered: theirState };
}

/** 相手（`owner`）の親しい友達に `who` が居るか。**読めなければ居ない扱い**（リクエストに倒す＝厳しい側） */
async function isCloseFriendOf(owner: string, who: string): Promise<boolean> {
    try {
        const list = await readUserList(closeFriendsId(owner), isCloseFriendId, `closefriends#${owner}`);
        return list.includes(who);
    } catch (e) {
        console.error("sendDm: 親しい友達を確かめられませんでした:", errName(e));
        return false;
    }
}

/** 受信箱の行に出す抜粋（写真だけの通は「写真を送りました」・改行は空白） */
const excerptOf = (m: DmMessage) => truncate((m.text || (m.tripPlanId ? DM_TRIP_PLAN_TEXT : DM_PHOTO_TEXT)).replace(/\s+/g, " "), DM_EXCERPT_MAX);

/** 1日の歯止めを原子的に1つ進める。上限なら false（何も進まない） */
async function reserveDaily(uid: string, isNewConv: boolean): Promise<boolean> {
    try {
        await ddb.send(new UpdateCommand({
            TableName: PHOTOS_TABLE,
            Key: { id: dmDayKey(uid, dayOf()) },
            UpdateExpression: `SET uid = :uid, #d = :day ADD sent :one${isNewConv ? ", newConv :one" : ""}`,
            ConditionExpression: "(attribute_not_exists(sent) OR sent < :maxSent)"
                + (isNewConv ? " AND (attribute_not_exists(newConv) OR newConv < :maxNew)" : ""),
            ExpressionAttributeNames: { "#d": "day" },
            ExpressionAttributeValues: {
                ":uid": uid, ":day": dayOf(), ":one": 1, ":maxSent": DM_DAILY_SENT,
                ...(isNewConv ? { ":maxNew": DM_DAILY_NEW_CONVS } : {}),
            },
        }));
        return true;
    } catch (e) {
        if (isCcf(e)) return false;
        throw e;
    }
}

/**
 * 旅行プランの会話（`tripShare.ts`）の1日の歯止め（2026-11-12 確かめ役の指摘6・**DM の仕組みを使い回す**）。
 * 行は DM と同じ `dmday#<uid>#<日付>`（退会で消える・`purgeDmFor`）で、数える欄は別の `tripSent`
 * （2026-11-12 判断: プランの会話で話した日に DM が送れなくなる、を作らない）。上限なら false（何も進まない）
 */
export const TRIP_CHAT_DAILY_SENT = 300;

export async function reserveTripChatDaily(uid: string): Promise<boolean> {
    try {
        await ddb.send(new UpdateCommand({
            TableName: PHOTOS_TABLE,
            Key: { id: dmDayKey(uid, dayOf()) },
            UpdateExpression: "SET uid = :uid, #d = :day ADD tripSent :one",
            ConditionExpression: "attribute_not_exists(tripSent) OR tripSent < :maxTrip",
            ExpressionAttributeNames: { "#d": "day" },
            ExpressionAttributeValues: { ":uid": uid, ":day": dayOf(), ":one": 1, ":maxTrip": TRIP_CHAT_DAILY_SENT },
        }));
        return true;
    } catch (e) {
        if (isCcf(e)) return false;
        throw e;
    }
}

/**
 * 進めた1つを戻す（同じ鍵の送り直しで、会話には足さなかった回）。
 * **戻せなくても本体は止めない**（数が多めに残るのは厳しい側・`groups.ts` の `releaseGroupDaily` と同じ）
 */
export async function releaseTripChatDaily(uid: string): Promise<void> {
    await ddb.send(new UpdateCommand({
        TableName: PHOTOS_TABLE,
        Key: { id: dmDayKey(uid, dayOf()) },
        UpdateExpression: "ADD tripSent :minus",
        ConditionExpression: "tripSent > :zero",
        ExpressionAttributeValues: { ":minus": -1, ":zero": 0 },
    })).catch((e) => console.error("releaseTripChatDaily: 1日の数を戻せませんでした:", errName(e)));
}

/**
 * 写した結果。`mirrored` は会話 ID と、受け取った側の置き場所（**サーバーの中だけ**——返信した人への
 * 応答には会話 ID だけを出す。`SendOk.delivered` の注記）。写らなかったときは理由のコード
 * （`sendDm` の `code`。コードの無い失敗は `"error"`）。
 */
export type StoryMirror =
    | { mirrored: true; convId: string; delivered: DmEntryState }
    | { mirrored: false; code: string };

/**
 * ストーリーへの文字の返信を、会話の最初の1通として写す（`postStoryReply` の成功後・**best-effort**）。
 * 絵文字だけのリアクションは呼ばない（今まで通り消える）。**失敗しても返信は成功のまま**——
 * 落ちた理由はコードだけをログに残す。返信の通知が別に出るので、この写しではプッシュしない。
 * 返信の id を冪等の鍵にする（二重に写さない）。**投げない**（結果で返す）。
 */
export async function mirrorStoryReplyToDm(
    p: { from: string; to: string; text: string; replyId: string; name: string; storyId: string },
): Promise<StoryMirror> {
    try {
        const r = await sendDm({
            me: p.from, to: p.to, text: p.text, id: p.replyId, via: "story", storyId: p.storyId, push: false, myName: p.name,
        });
        if (r.ok) return { mirrored: true, convId: r.convId, delivered: r.delivered };
        console.warn(`mirrorStoryReplyToDm: 写しませんでした（${r.code ?? r.status}）`);
        return { mirrored: false, code: r.code ?? "error" };
    } catch (e) {
        console.error("mirrorStoryReplyToDm: 写せませんでした:", errName(e));
        return { mirrored: false, code: "error" };
    }
}

/**
 * 返信（`replyId`）の写しが会話に入っていれば、その会話 ID。**読むだけ・1回**——同じ id で送り直された返信に
 * 初めと同じ形の返事（`dm`）を返すために使う。写し直しはしない。投げない（読めなければ null）
 */
export async function storyReplyMirrorConv(
    p: { from: string; to: string; replyId: string; storyId: string },
): Promise<string | null> {
    const me = p.from.toLowerCase();
    const to = p.to.toLowerCase();
    if (!isUserId(me) || !isUserId(to) || me === to) return null;
    const [lo, hi] = me < to ? [me, to] : [to, me];
    try {
        const conv = await readConv(lo, hi);
        const found = !!conv && visibleTo(conv, me).some((m) => m.id === p.replyId && m.from === me && m.storyId === p.storyId);
        return found ? `${lo}_${hi}` : null;
    } catch (e) {
        console.error("storyReplyMirrorConv: 会話を読めませんでした:", errName(e));
        return null;
    }
}

// ---------------------------------------------------------------------------
// 名前の解決（受信箱には名前を持たない。表示のたびに引く）
// ---------------------------------------------------------------------------

export type PeerInfo = { name: string; username?: string; deleted?: true };

/** 名前の解決。旅行プランの仲間（`tripShare.ts`）も同じ規則で引く（2026-11-12） */
export async function peerInfos(ids: readonly string[]): Promise<Map<string, PeerInfo>> {
    const out = new Map<string, PeerInfo>();
    const uniq = [...new Set(ids)];
    for (let i = 0; i < uniq.length; i += 100) {
        const chunk = uniq.slice(i, i + 100);
        try {
            const res = await ddb.send(new BatchGetCommand({
                RequestItems: {
                    [USERS_TABLE]: {
                        Keys: chunk.map((userId) => ({ userId })),
                        ProjectionExpression: "#u, #n, #un, #d",
                        ExpressionAttributeNames: { "#u": "userId", "#n": "displayName", "#un": "username", "#d": "deletedAt" },
                    },
                },
            }));
            for (const row of (res.Responses?.[USERS_TABLE] ?? []) as Record<string, unknown>[]) {
                const uid = row.userId;
                if (typeof uid !== "string") continue;
                // **墓石からは名前を返さない**（旧ハンドルが残るので `username` も出さない）
                if (isDeletedProfile(row)) { out.set(uid, { name: DELETED_USER_NAME, deleted: true }); continue; }
                const username = typeof row.username === "string" && row.username.trim() ? row.username.trim() : undefined;
                out.set(uid, { name: displayNameOf(row) ?? DEFAULT_NAME, ...(username ? { username } : {}) });
            }
        } catch (e) {
            // 名前が引けなくても一覧は返す（名前は保存していないので、既定名が出るだけ）
            console.error("peerInfos: 名前を引けませんでした:", errName(e));
        }
    }
    return out;
}

const fallbackPeer = (): PeerInfo => ({ name: DEFAULT_NAME });

// 本人向けの内容。共有キャッシュに載せない
const okJson = (body: unknown) => json(200, body, NO_STORE);

/**
 * API に出す1通。`storyId` を持つ通には、読む人から見た引用札（`story`・`dmStoryQuote.ts`）を
 * `quotes` から付ける（送信の応答は札を引かないので `storyId` だけ）
 */
const shapeMessage = (
    m: DmMessage, me: string, quotes?: ReadonlyMap<string, StoryQuote>, photos?: ReadonlyMap<string, PhotoQuote>,
    trips?: ReadonlyMap<string, TripPlanQuote>,
) => ({
    id: m.id, from: m.from, mine: m.from === me,
    // 写真だけの通は、古いアプリに空の吹き出しを出させないよう本文を埋め、新しいアプリには `photoOnly` で知らせる
    text: m.text || (m.photoId ? DM_PHOTO_TEXT : m.tripPlanId ? DM_TRIP_PLAN_TEXT : m.text),
    t: m.t, ...(m.via ? { via: m.via } : {}),
    ...(m.storyId ? { storyId: m.storyId } : {}),
    ...(m.storyId && quotes?.get(m.storyId) ? { story: quotes.get(m.storyId) } : {}),
    ...(m.photoId ? { photoId: m.photoId } : {}),
    ...(m.photoId && !m.text ? { photoOnly: true } : {}),
    ...(m.photoId && photos?.get(m.photoId) ? { photo: photos.get(m.photoId) } : {}),
    ...(m.tripPlanId ? { tripPlanId: m.tripPlanId } : {}),
    ...(m.tripPlanId && trips?.get(m.tripPlanId) ? { tripPlan: trips.get(m.tripPlanId) } : {}),
    // 受け取った人のハート（案7）。付いていないときは欄ごと出さない（古いアプリは読まない）
    ...(m.heart ? { heart: true } : {}),
});

// ---------------------------------------------------------------------------
// 受信箱・会話の読み
// ---------------------------------------------------------------------------

/**
 * ブロックの集合。**読めなければ返さない（投げる）**——DM は「隠すべき会話を出してしまう」方が
 * 「一時的に開けない」より悪い（通知の一覧は出す側に倒すが、会話は逆）。
 */
async function hiddenFor(uid: string): Promise<Set<string>> {
    return hiddenUserIds(uid);
}

async function listInbox(uid: string) {
    const [box, hidden] = await Promise.all([readDmInbox(uid), hiddenFor(uid)]);
    const entries = Object.entries(box.convs).filter(([, e]) => !hidden.has(e.peer));
    entries.sort((a, b) => b[1].t.localeCompare(a[1].t));
    const peers = await peerInfos(entries.map(([, e]) => e.peer));
    const visible = Object.fromEntries(entries);
    return okJson({
        items: entries.map(([id, e]) => {
            const p = peers.get(e.peer) ?? fallbackPeer();
            return {
                id, peerId: e.peer, name: p.name, ...(p.username ? { username: p.username } : {}),
                ...(p.deleted ? { deleted: true } : {}),
                t: e.t, excerpt: e.excerpt, unread: e.unread, state: e.state,
                // 最後の1通が自分のものか（抜粋の頭の「あなた: 」）。**この欄より前の行は分からないので出さない**
                ...(e.from ? { lastMine: e.from === uid } : {}),
            };
        }),
        // バッジと同じ数（リクエストは含めない）
        unread: unreadConvCount(visible, hidden),
        requestCount: entries.filter(([, e]) => e.state === "request").length,
    });
}

async function getConversation(uid: string, convId: string | undefined, sinceRaw: string | undefined) {
    const pair = parseConvId(convId);
    if (!pair || (uid !== pair.lo && uid !== pair.hi)) return jsonError(404, "会話が見つかりません", "notFound");
    const peer = uid === pair.lo ? pair.hi : pair.lo;
    const hidden = await hiddenFor(uid);
    // **隠すだけで消さない**（解除で戻る）。ブロックされた側にも同じ 404
    if (hidden.has(peer)) return jsonError(404, "会話が見つかりません", "notFound");
    // 強い読み（送った直後の読み直しで、自分の送ったものが見えないことが無いように）
    const [box, conv] = await Promise.all([readDmInbox(uid, true), readConv(pair.lo, pair.hi)]);
    const entry = box.convs[convId!];
    // 受信箱に無い＝自分の側を消した（本体が相手のために残っていても見せない）
    if (!conv || !entry) return jsonError(404, "会話が見つかりません", "notFound");

    const since = sinceRaw && !Number.isNaN(Date.parse(sinceRaw)) ? sinceRaw : "";
    // **変化なしは軽い空応答**（定期の読み直しで本文を送り直さない）
    if (since && conv.updatedAt <= since) return okJson({ id: convId, unchanged: true, items: [] });

    const visible = visibleTo(conv, uid);
    // **前に読んだ後に送信が取り消されていたら、差分ではなく全部を返す**（`full`・画面は置き換える）。
    // 差分（since より後の通）だけでは、消えた1通を相手の画面が知れない（2026-11-12・送信取り消し）
    // ハートを付けた・外したときも同じ（前の通の印が変わる・`reactMessage`）
    const full = !!since && ((!!conv.unsentAt && conv.unsentAt > since) || (!!conv.reactedAt && conv.reactedAt > since));
    const items = since && !full ? visible.filter((m) => m.t > since) : visible;
    const [peers, quotes, photos, trips] = await Promise.all([
        peerInfos([peer]),
        // 返す通のうち、ストーリーへの返信から写した通だけ（無ければ読みに行かない）
        // 紹介した写真の門は、上で読んだ見る人のブロック一覧をそのまま使う（読み直さない）
        storyQuotesFor(uid, [pair.lo, pair.hi], items.flatMap((m) => (m.storyId ? [m.storyId] : [])), hidden),
        // 送った写真の札（読む人の目で見せてよいか決め直す・無ければ読みに行かない）
        photoQuotesFor(uid, items.flatMap((m) => (m.photoId ? [m.photoId] : []))),
        // 送った旅行プランの札（読む人が今も仲間かで決め直す・札 #877）
        tripPlanQuotesFor(uid, items.flatMap((m) => (m.tripPlanId ? [m.tripPlanId] : []))),
    ]);
    const p = peers.get(peer) ?? fallbackPeer();
    const initiatorIsMe = conv.initiator === uid;
    // **始めた人には、相手が話すまで残り数を見せる**（リクエストでも直行でも同じ。承認だけでは見せ方を変えない）
    const peerSpoke = peerHasSpoken(conv);
    const remaining = initiatorIsMe && !peerSpoke ? Math.max(0, DM_REQUEST_MAX - conv.reqCount) : undefined;
    return okJson({
        id: convId, peerId: peer, name: p.name, ...(p.username ? { username: p.username } : {}),
        ...(p.deleted ? { deleted: true } : {}),
        state: entry.state,
        // 送れるか（退会した相手・承認待ちの3通を使い切った後は送れない）
        canSend: !p.deleted && remaining !== 0,
        ...(remaining !== undefined ? { requestRemaining: remaining } : {}),
        t: conv.updatedAt,
        ...(full ? { full: true } : {}),
        items: items.map((m) => shapeMessage(m, uid, quotes, photos, trips)),
    });
}

// ---------------------------------------------------------------------------
// 既読・承認・削除・通報
// ---------------------------------------------------------------------------

async function markRead(uid: string, convId: string | undefined) {
    const pair = parseConvId(convId);
    if (!pair || (uid !== pair.lo && uid !== pair.hi)) return jsonError(404, "会話が見つかりません", "notFound");
    try {
        await ddb.send(new UpdateCommand({
            TableName: PHOTOS_TABLE,
            Key: { id: dmInboxId(uid) },
            UpdateExpression: "SET convs.#c.#u = :z",
            ConditionExpression: "attribute_exists(convs.#c)",
            ExpressionAttributeNames: { "#c": convId!, "#u": "unread" },
            ExpressionAttributeValues: { ":z": 0 },
        }));
    } catch (e) {
        if (!isCcf(e)) throw e;   // 行が無い（消した・まだ無い）なら何もしない
    }
    return okJson({ ok: true });
}

/** 受け取ったリクエストを承認する（返信しなくても承認できる） */
async function acceptRequest(uid: string, convId: string | undefined) {
    const pair = parseConvId(convId);
    if (!pair || (uid !== pair.lo && uid !== pair.hi)) return jsonError(404, "会話が見つかりません", "notFound");
    const peer = uid === pair.lo ? pair.hi : pair.lo;
    if ((await hiddenFor(uid)).has(peer)) return jsonError(404, "会話が見つかりません", "notFound");
    const [box, conv] = await Promise.all([readDmInbox(uid, true), readConv(pair.lo, pair.hi)]);
    const entry = box.convs[convId!];
    if (!conv || !entry) return jsonError(404, "会話が見つかりません", "notFound");
    if (conv.state !== "request") return okJson({ ok: true });   // 承認済み（押し直し）
    if (conv.initiator === uid) return jsonError(400, "不正なリクエスト", "badRequest");
    const now = new Date().toISOString();
    // 本体が正。条件が外れた（既に承認された）なら続きへ進んでよい
    try {
        await ddb.send(new UpdateCommand({
            TableName: PHOTOS_TABLE,
            Key: { id: dmConvKey(pair.lo, pair.hi) },
            UpdateExpression: "SET #state = :inbox, updatedAt = :now",
            ConditionExpression: "#state = :request",
            ExpressionAttributeNames: { "#state": "state" },
            ExpressionAttributeValues: { ":inbox": "inbox", ":request": "request", ":now": now },
        }));
    } catch (e) {
        if (!isCcf(e)) throw e;
    }
    // 自分の行を `inbox` へ。**以前この人からのリクエストを断った印があれば外す**（承認した相手に通数の足かせを残さない）
    await ddb.send(new UpdateCommand({
        TableName: PHOTOS_TABLE,
        Key: { id: dmInboxId(uid) },
        UpdateExpression: "SET convs.#c.#s = :inbox REMOVE #dec",
        ConditionExpression: "attribute_exists(convs.#c)",
        ExpressionAttributeNames: { "#c": convId!, "#s": "state", "#dec": declinedAttr(peer) },
        ExpressionAttributeValues: { ":inbox": "inbox" },
    })).catch((e) => { if (!isCcf(e)) throw e; });
    // **相手（始めた人）の行には触れない**: 承認ボタンだけでは、送り主に見える状態を変えない
    // （直行の相手と区別がつかなくなる。送り主の行が変わるのは、受け取った人が返信したときだけ）
    return okJson({ ok: true });
}

type RemoveMode = {
    /** 退会の掃除（受信箱の行は呼び出し側が丸ごと消す・断りの印は付けない） */
    account?: boolean;
    /** リクエストの削除として呼ばれた（リクエストでなければ 400） */
    requestOnly?: boolean;
};

/**
 * 断った印 `dec_<送り主>` を足すときに外す、ほかの人の印（`DM_DECLINED_MAX` 人まで。越えるなら、通数の小さい
 * ＝上限に届いていないものから外す）。会話を消すとき（`removeConversation`）と、送信の取り消しで
 * 受け取った側の行を外すとき（`fixEntryAfterUnsend`）で同じ形にする
 */
function declineMarks(declined: Readonly<Record<string, number>>, sender: string): { evict: string[] } {
    const evict: string[] = [];
    if (declined[sender] === undefined) {
        const others = Object.entries(declined).sort((x, y) => x[1] - y[1]);
        for (let i = 0; i < others.length - (DM_DECLINED_MAX - 1); i++) evict.push(others[i][0]);
    }
    return { evict };
}

/**
 * 自分の側だけ消す。**両方の受信箱から消えたら本体を物理削除**する。
 *
 *   1. 自分の受信箱の行を外す。**受け取ったリクエストを消すときは、送り主の通数を `dec_<送り主>` に残す**
 *      （消して再送されても、承認されないまま送れるのは通算3通まで。設計の点は `docs/api-reference.md`）
 *   2. 本体に「自分の側を消した時刻」を書く（以後その時刻より前のメッセージは自分に見せない）
 *   3. 相手の受信箱にも行が無ければ、本体を物理削除する（`updatedAt` が変わっていないときだけ——
 *      その間に相手が送っていたら消さない）
 */
export async function removeConversation(uid: string, convId: string | undefined, mode: RemoveMode = {}): Promise<{ status: number; error?: string }> {
    const pair = parseConvId(convId);
    if (!pair || (uid !== pair.lo && uid !== pair.hi)) return { status: 404, error: "会話が見つかりません" };
    const peer = uid === pair.lo ? pair.hi : pair.lo;
    const [box, conv] = await Promise.all([readDmInbox(uid, true), readConv(pair.lo, pair.hi)]);
    const entry = box.convs[convId!];
    if (mode.requestOnly && entry?.state !== "request") return { status: 400, error: "リクエストではありません" };

    if (!mode.account) {
        // **承認前の会話を受け取った人が消したら、直行の相手でも断った印を残す**（全員に同じ規則）
        const declining = conv !== null && conv.state === "request" && conv.initiator !== uid;
        // 断った印は DM_DECLINED_MAX 人まで。越えるなら、通数の小さい（上限に届いていない）ものから外す（`declineMarks`）
        const evict: string[] = declining ? declineMarks(box.declined, peer).evict : [];
        try {
            await ddb.send(new UpdateCommand({
                TableName: PHOTOS_TABLE,
                Key: { id: dmInboxId(uid) },
                UpdateExpression: "REMOVE convs.#c" + evict.map((_, i) => `, #ev${i}`).join("") + (declining ? " SET #dec = :n" : ""),
                ExpressionAttributeNames: {
                    "#c": convId!, ...(declining ? { "#dec": declinedAttr(peer) } : {}),
                    ...Object.fromEntries(evict.map((u, i) => [`#ev${i}`, declinedAttr(u)])),
                },
                ...(declining ? { ExpressionAttributeValues: { ":n": Math.max(conv!.reqCount, box.declined[peer] ?? 0) } } : {}),
            }));
        } catch (e) {
            // 受信箱の行（map）がまだ無い人。外すものが無い
            // 式の誤りまで隠さないよう、「経路（map）が無い」という種類の失敗だけを通す
            const isMissingPath = (e as { name?: string })?.name === "ValidationException"
                && /document path/i.test((e as { message?: string })?.message ?? "");
            if (!isMissingPath) throw e;
        }
    }

    if (!conv) return { status: 200 };
    const now = new Date().toISOString();
    let updatedAt = conv.updatedAt;
    try {
        const res = await ddb.send(new UpdateCommand({
            TableName: PHOTOS_TABLE,
            Key: { id: dmConvKey(pair.lo, pair.hi) },
            UpdateExpression: `SET ${sideOf(pair, uid)}ClearedAt = :now`,
            ConditionExpression: "attribute_exists(id)",
            ExpressionAttributeValues: { ":now": now },
            ReturnValues: "ALL_NEW",
        }));
        const fresh = parseConv(res.Attributes as Record<string, unknown> | undefined);
        if (fresh) updatedAt = fresh.updatedAt;
    } catch (e) {
        if (isCcf(e)) return { status: 200 };   // 本体はもう無い
        throw e;
    }
    // 相手の側にも残っていなければ、本体を消す
    const peerBox = await readDmInbox(peer, true);
    if (!peerBox.convs[convId!]) {
        await ddb.send(new DeleteCommand({
            TableName: PHOTOS_TABLE,
            Key: { id: dmConvKey(pair.lo, pair.hi) },
            ConditionExpression: "updatedAt = :u",
            ExpressionAttributeValues: { ":u": updatedAt },
        })).catch((e) => { if (!isCcf(e)) throw e; });
    }
    return { status: 200 };
}

/** 受け取ったリクエストを全部削除する（断る）。1件ずつ `removeConversation` と同じ扱い（断った印も残る） */
async function removeAllRequests(uid: string) {
    const box = await readDmInbox(uid, true);
    const ids = Object.entries(box.convs).filter(([, e]) => e.state === "request").map(([id]) => id);
    let removed = 0;
    for (let i = 0; i < ids.length; i += 5) {
        const rs = await Promise.all(ids.slice(i, i + 5).map((id) =>
            removeConversation(uid, id, { requestOnly: true }).catch((e) => {
                console.error("removeAllRequests: 外せませんでした:", errName(e));
                return { status: 500 };
            })));
        removed += rs.filter((r) => r.status === 200).length;
    }
    return okJson({ ok: true, removed });
}

type ReportCopy = { id: string; from?: string; text?: string; t: string; photoId?: string; tripPlanId?: string };
/** 押し直しで写しを重ねたときの上限（1行 400KB を守る。500字×100通でも 150KB） */
export const DM_REPORT_KEEP_MAX = 100;

async function reportConversation(uid: string, convId: string | undefined, body: { reason?: unknown; note?: unknown }) {
    const pair = parseConvId(convId);
    if (!pair || (uid !== pair.lo && uid !== pair.hi)) return jsonError(404, "会話が見つかりません", "notFound");
    if (!isReportReason(body.reason)) return jsonError(400, "理由を選んでください");
    const peer = uid === pair.lo ? pair.hi : pair.lo;
    const [box, conv] = await Promise.all([readDmInbox(uid), readConv(pair.lo, pair.hi)]);
    // 自分の受信箱に在る会話だけ。**ブロック中でも通報できる**（ブロックした直後に通報するのがふつう）
    if (!conv || !box.convs[convId!]) return jsonError(404, "会話が見つかりません", "notFound");
    // **通報時点の直近20通を写して残す**（あとで相手が消しても、運営が見られる）。
    // 自分に見えているぶんだけ（自分の側を消す前のものは写さない）
    const last = visibleTo(conv, uid).slice(-DM_REPORT_LAST);
    const note = sanitizeText(body.note, REPORT_NOTE_MAX);
    // **押し直しでも、前の写しの通は残す**（2026-11-12・確かめ役の指摘: 通報 → 相手が取り消し → 押し直しで、
    // 写しから取り消された通が消えていた）。前の写しと今の直近を id で合わせ、時刻の順に。多すぎれば古い方から
    const prev = await ddb.send(new GetCommand({ TableName: PHOTOS_TABLE, Key: { id: dmReportKey(convId!, uid) }, ConsistentRead: true }));
    const kept = Array.isArray(prev.Item?.messages) ? (prev.Item!.messages as { id?: unknown; t?: unknown }[])
        .filter((m): m is ReportCopy => typeof m?.id === "string" && typeof m?.t === "string") : [];
    const fresh: ReportCopy[] = last.map((m) => ({ id: m.id, from: m.from, text: m.text, t: m.t, ...(m.photoId ? { photoId: m.photoId } : {}), ...(m.tripPlanId ? { tripPlanId: m.tripPlanId } : {}) }));
    const byId = new Map<string, ReportCopy>(kept.map((m) => [m.id, m]));
    for (const m of fresh) byId.set(m.id, m);
    const messages = [...byId.values()].sort((a, b) => a.t.localeCompare(b.t)).slice(-DM_REPORT_KEEP_MAX);
    // 条件は付けない。同じ人が押し直したら理由・補足は上書き、写しは前の通を残して直近を足す（上の `messages`）。
    // 運営への知らせは初めの1回と、指す通が変わったときだけ（`saveReport`・札 journey.photo-ios#850）
    await saveReport({
        id: dmReportKey(convId!, uid),
        convId, reporterId: uid, reportedId: peer,
        reason: body.reason,
        ...(note ? { note } : {}),
        messages,
        createdAt: new Date().toISOString(),
    }, { kind: "dm", targetId: peer, byMessage: true });
    // 受け付けたことだけ返す
    return okJson({ success: true });
}

// ---------------------------------------------------------------------------
// 送信の取り消し（2026-11-12・owner「DM 送信取り消し必要だわ」「取り消しました。みたいなメッセージはいらない」）
// ---------------------------------------------------------------------------

/** 取り消す通の id の形（送るときの冪等の鍵・`uuidv4` の両方が通る形。任意の文字列を式に入れない） */
export const isMessageId = (v: unknown): v is string => typeof v === "string" && /^[A-Za-z0-9_-]{8,64}$/.test(v);

export type UnsendResult = { status: number; error?: string; code?: string };

/**
 * 取り消せる通ではない（他人の通・自分に見えていない通・もう無い通）。**どれも同じ答え**にする
 * （2026-11-12・確かめ役の指摘: 在るかどうかで 200 と 404 が分かれていた）。会話そのものが見られない
 * （参加者でない・自分の側を消した・ブロックの関係）は `notFound` で、こちらとは分ける——アプリは
 * `messageNotFound` を「もう消えている」、`notFound` を「取り消せなかった」と読む
 */
const MESSAGE_GONE: UnsendResult = { status: 404, error: "メッセージが見つかりません", code: "messageNotFound" };
const CONV_GONE: UnsendResult = { status: 404, error: "会話が見つかりません", code: "notFound" };

/**
 * **自分が送った1通を取り消す。期限は無い。** 会話の本体（直近200通・40KB の形）から、その1通を
 * **跡を残さず消す**（「取り消しました」の行も印も残さない）。相手の画面は次の読み直しで消える
 * （本体の `unsentAt` が `?since=` より後なら、`getConversation` が全部を `full: true` で返す）。
 *
 *   - **取り消せるのは送った本人だけ**。他人の通・見えない通・もう無い通は同じ 404 `messageNotFound`
 *     （在るかどうかを言い分けない）。会話が見られない（参加者でない・自分の側を消した・ブロックの関係）は 404 `notFound`
 *   - 本体の書き込みは「その位置の通の id がこの id」「`updatedAt` が読んだときのまま」を条件にする
 *     （同時の送信・取り消しで別の1通を消さない）。外れたら読み直してやり直す
 *   - **ストーリーへの返信から写した通は、ストーリーの返信の行（`storyreplies#`）からも消す**
 *     （2026-11-12・確かめ役の指摘。プライバシー頁の「サーバーからも削除」と合わせる）。会話より先に消す——
 *     落ちたら何も消えていない状態で 500 になり、押し直しでやり直せる
 *   - 受信箱: 抜粋・時刻が消えた通を指していたら、残った最後の通に戻す。**相手の未読はその通が未読のうちなら1つ減らす**
 *     （押し直しでも1回だけ・`lastUnsent` と行の `unsentId`）。**相手に見える通が無くなったら、相手の受信箱から会話ごと外す**。
 *     **承認前の会話なら、同じ書き込みで断った印 `dec_<送り主>` を残す**（2026-11-12・確かめ役の指摘: 外すだけだと、
 *     取り消し → 自分の側を削除 で本体ごと通数が消え、承認前の「通算3通まで」を何度でも送り直せた。`removeConversation` と同じ形）。
 *     自分の行は残す（自分の画面で開いている会話を消さない）
 *   - **通報の写し（`dmreport#`）は消さない**。押し直しの通報でも、前の写しの通は残す（`reportConversation`）
 *   - 新しい関数・経路は足さない（部品の数が上限 500 に近い）。口は `POST /dm/{id}/messages` の本文 `{ unsend: <id> }`
 *     ——**古いサーバーに届いても本文が空として 400 で断られる**（DELETE にすると、古いサーバーは会話ごと消してしまう）
 */
export async function unsendMessage(uid: string, convId: string | undefined, rawId: unknown): Promise<UnsendResult> {
    const pair = parseConvId(convId);
    if (!pair || (uid !== pair.lo && uid !== pair.hi)) return CONV_GONE;
    if (!isMessageId(rawId)) return { status: 400, error: "不正なリクエスト", code: "badRequest" };
    const peer = uid === pair.lo ? pair.hi : pair.lo;
    if ((await hiddenFor(uid)).has(peer)) return CONV_GONE;

    /** 相手の未読を直す手がかり（取り消した通が送り主の通の中で後ろから何番目か）。-1 は分からない */
    let fromEnd = -1;
    let storyDone = false;
    for (let attempt = 0; ; attempt++) {
        if (attempt === WRITE_RETRIES) return { status: 409, error: "混み合っています。もう一度お試しください", code: "busy" };
        const [box, conv] = await Promise.all([readDmInbox(uid, true), readConv(pair.lo, pair.hi)]);
        if (!conv || !box.convs[convId!]) return CONV_GONE;
        const index = conv.items.findIndex((m) => m.id === rawId);
        if (index < 0) {
            // もう無い。**自分が取り消した通の押し直しなら**、受信箱の直しだけやり直す（応答が落ちた回の続き）。
            // それ以外（他人の通・無い通）は何もしない。答えはどちらも同じ
            if (conv.lastUnsent?.id === rawId) {
                fromEnd = conv.lastUnsent.fromEnd;
                break;
            }
            return MESSAGE_GONE;
        }
        const target = conv.items[index];
        // **他人の通・自分に見えていない通は取り消せない**（在ることも言わない）
        if (target.from !== uid || target.t <= clearedAtOf(conv, uid)) return MESSAGE_GONE;
        if (target.storyId && !storyDone) {
            await removeStoryReplyFor(target.storyId, target.id, uid);
            storyDone = true;
        }
        const mine = conv.items.filter((m) => m.from === uid);
        const pos = mine.length - 1 - mine.findIndex((m) => m.id === rawId);
        const now = new Date().toISOString();
        try {
            await ddb.send(new UpdateCommand({
                TableName: PHOTOS_TABLE,
                Key: { id: dmConvKey(pair.lo, pair.hi) },
                // index は数（読んだ位置）。利用者の値は式に入れない
                UpdateExpression: `REMOVE #items[${index}] SET updatedAt = :now, unsentAt = :now, lastUnsent = :lu`,
                ConditionExpression: `#items[${index}].#mid = :mid AND updatedAt = :prev`,
                ExpressionAttributeNames: { "#items": "items", "#mid": "id" },
                ExpressionAttributeValues: { ":now": now, ":mid": rawId, ":prev": conv.updatedAt, ":lu": { id: rawId, fromEnd: pos } },
            }));
        } catch (e) {
            if (isCcf(e)) continue;   // 誰かが先に書いた。読み直してやり直す
            throw e;
        }
        fromEnd = pos;
        break;
    }

    // 受信箱（相手 → 自分）。本体は消えているので、落ちたら 500 を返し、押し直しで直しをやり直す
    await fixEntryAfterUnsend(peer, uid, pair, convId!, rawId, fromEnd, true);
    await fixEntryAfterUnsend(uid, peer, pair, convId!, rawId, -1, false);
    return { status: 200 };
}

/**
 * **相手の1通にハートを付ける・外す**（2026-12-19・アプリの板「最高の案」の案7）。
 *
 *   - 付けられるのは**受け取った人だけ**（自分の通には付けない・400 `ownMessage`）。他人の会話・見えない通・もう無い通は
 *     取り消しと同じ答え（会話が見られない `notFound`、通が無い `messageNotFound`）
 *   - 既に同じ姿なら書かない（何度押しても同じ）
 *   - 本体の書き込みは「その位置の通の id がこの id」「`updatedAt` が読んだときのまま」を条件にする（送信・取り消しと同じ）。
 *     `updatedAt` と `reactedAt` を進めるので、相手の読み直しは全部を受け取る（`getConversation` の `full`）
 *   - **受信箱の抜粋・未読・通知は変えない。** 相手には、次に会話を開いたとき（開いている間は読み直しで）その通の下に小さなハートが出る
 *   - 新しい関数・経路は足さない。口は `POST /dm/{id}/messages` の本文 `{ react: <id>, heart: true|false }`
 *     ——**古いサーバーに届いても本文が空として 400 で断られる**（取り消しと同じ考え）
 */
export async function reactMessage(uid: string, convId: string | undefined, rawId: unknown, rawHeart: unknown): Promise<UnsendResult> {
    const pair = parseConvId(convId);
    if (!pair || (uid !== pair.lo && uid !== pair.hi)) return CONV_GONE;
    if (!isMessageId(rawId) || typeof rawHeart !== "boolean") return { status: 400, error: "不正なリクエスト", code: "badRequest" };
    const peer = uid === pair.lo ? pair.hi : pair.lo;
    if ((await hiddenFor(uid)).has(peer)) return CONV_GONE;
    for (let attempt = 0; ; attempt++) {
        if (attempt === WRITE_RETRIES) return { status: 409, error: "混み合っています。もう一度お試しください", code: "busy" };
        const [box, conv] = await Promise.all([readDmInbox(uid, true), readConv(pair.lo, pair.hi)]);
        if (!conv || !box.convs[convId!]) return CONV_GONE;
        const index = conv.items.findIndex((m) => m.id === rawId);
        if (index < 0) return MESSAGE_GONE;
        const target = conv.items[index];
        if (target.t <= clearedAtOf(conv, uid)) return MESSAGE_GONE;
        if (target.from === uid) return { status: 400, error: "自分のメッセージにはハートを付けられません", code: "ownMessage" };
        if ((target.heart === true) === rawHeart) return { status: 200 };
        const now = new Date().toISOString();
        try {
            await ddb.send(new UpdateCommand({
                TableName: PHOTOS_TABLE,
                Key: { id: dmConvKey(pair.lo, pair.hi) },
                // index は数（読んだ位置）。利用者の値は式に入れない
                UpdateExpression: rawHeart
                    ? `SET #items[${index}].#heart = :yes, updatedAt = :now, reactedAt = :now`
                    : `REMOVE #items[${index}].#heart SET updatedAt = :now, reactedAt = :now`,
                ConditionExpression: `#items[${index}].#mid = :mid AND updatedAt = :prev`,
                ExpressionAttributeNames: { "#items": "items", "#mid": "id", "#heart": "heart" },
                ExpressionAttributeValues: {
                    ":now": now, ":mid": rawId, ":prev": conv.updatedAt, ...(rawHeart ? { ":yes": true } : {}),
                },
            }));
            return { status: 200 };
        } catch (e) {
            if (isCcf(e)) continue;   // 誰かが先に書いた。読み直してやり直す
            throw e;
        }
    }
}

/**
 * ストーリーへの返信の行（`storyreplies#<storyId>`）から、その人の返信を1件消す（2026-11-12）。
 * 写しの通の id は返信の id と同じ（`mirrorStoryReplyToDm`）。**無ければ何もしない**（消えた・期限で片付いた・押し直し）。
 * バッジの数（ストーリーの行の `replyCount`）も合わせる。棚へ移った・消えた行には書かない（`postStoryReply` と同じ条件）
 */
/** `storyReplies.ts` の `storyRepliesId` と同じ形（あちらが `dm.ts` を読むので、循環を作らないよう写す・試験で縛る） */
export const STORY_REPLIES_KEY = (storyId: string) => `storyreplies#${storyId}`;

async function removeStoryReplyFor(storyId: string, replyId: string, uid: string): Promise<void> {
    for (let attempt = 0; attempt < WRITE_RETRIES; attempt++) {
        const res = await ddb.send(new GetCommand({ TableName: PHOTOS_TABLE, Key: { id: STORY_REPLIES_KEY(storyId) }, ConsistentRead: true }));
        const items = Array.isArray(res.Item?.items) ? (res.Item!.items as { id?: unknown; uid?: unknown }[]) : [];
        const index = items.findIndex((r) => r?.id === replyId && r?.uid === uid);
        if (index < 0) return;
        try {
            await ddb.send(new UpdateCommand({
                TableName: PHOTOS_TABLE,
                Key: { id: STORY_REPLIES_KEY(storyId) },
                UpdateExpression: `REMOVE #items[${index}]`,
                ConditionExpression: `#items[${index}].#rid = :rid`,
                ExpressionAttributeNames: { "#items": "items", "#rid": "id" },
                ExpressionAttributeValues: { ":rid": replyId },
            }));
        } catch (e) {
            if (isCcf(e)) continue;
            throw e;
        }
        await ddb.send(new UpdateCommand({
            TableName: PHOTOS_TABLE,
            Key: { id: storyId },
            UpdateExpression: "SET replyCount = :n",
            ConditionExpression: "attribute_exists(id) AND attribute_not_exists(archivedAt)",
            ExpressionAttributeValues: { ":n": items.length - 1 },
        })).catch((e) => { if (!isCcf(e)) throw e; });
        return;
    }
    throw new Error("story reply remove conflict");
}

/**
 * 取り消しのあとの受信箱の1行（`owner` の行。`other` は会話の相手）。**行を読んでから本体を読む**
 * （行に入っている通は必ず本体に先に入っている——`sendDm` の順。逆に読むと、その間に入った通を知らない本体で
 * 行を古い通に巻き戻す。2026-11-12・確かめ役の指摘）。
 *
 * 行が消えた通を指していたら（行の時刻が、見える最後の通より新しい）、見える最後の通に戻す。
 * `fromEnd` が未読の数より小さければ（相手がまだ読んでいない通）、未読を1つ減らす——**行に `unsentId` を書き、
 * 同じ通の押し直しでは減らさない**。見える通が無くなったら:
 *   - `dropWhenEmpty`（相手の側）: 行を外す。**承認前の会話を受け取った側なら、断った印 `dec_<送り主>` を残す**
 *   - 自分の側: 行は残し、抜粋を空に・`from` を外す（「あなた: 」だけを出させない）
 * 書き込みは「行の時刻と未読が読んだときのまま」を条件にする（同時の送信・既読で数を狂わせない）。
 */
async function fixEntryAfterUnsend(
    owner: string, other: string, pair: { lo: string; hi: string }, convId: string, msgId: string,
    fromEnd: number, dropWhenEmpty: boolean,
): Promise<void> {
    for (let i = 0; i < WRITE_RETRIES; i++) {
        const box = await readDmInbox(owner, true);
        const e = box.convs[convId];
        if (!e) return;
        const conv = await readConv(pair.lo, pair.hi);
        if (!conv) return;
        const visible = visibleTo(conv, owner);
        const last = visible[visible.length - 1];
        const already = e.unsentId === msgId;
        const unread = !already && fromEnd >= 0 && fromEnd < e.unread ? e.unread - 1 : e.unread;
        const names = { "#c": convId, "#t": "t", "#u": "unread" };
        const cond = "convs.#c.#t = :t0 AND convs.#c.#u = :u0";
        const condValues = { ":t0": e.t, ":u0": e.unread };
        try {
            if (!last && dropWhenEmpty) {
                // 相手に見える通が無い: 中身の無い会話を残さない（跡を残さない）。承認前なら断った印を残す
                const declining = conv.state === "request" && conv.initiator !== owner;
                const d = declining ? declineMarks(box.declined, other) : { evict: [] as string[] };
                await ddb.send(new UpdateCommand({
                    TableName: PHOTOS_TABLE,
                    Key: { id: dmInboxId(owner) },
                    UpdateExpression: "REMOVE convs.#c" + d.evict.map((_, k) => `, #ev${k}`).join("") + (declining ? " SET #dec = :n" : ""),
                    ConditionExpression: cond,
                    ExpressionAttributeNames: {
                        ...names, ...(declining ? { "#dec": declinedAttr(other) } : {}),
                        ...Object.fromEntries(d.evict.map((u, k) => [`#ev${k}`, declinedAttr(u)])),
                    },
                    ExpressionAttributeValues: {
                        ...condValues,
                        ...(declining ? { ":n": Math.max(conv.reqCount, box.declined[other] ?? 0) } : {}),
                    },
                }));
                return;
            }
            if (!last) {
                if (e.excerpt === "" && e.from === undefined && unread === e.unread && already) return;
                await ddb.send(new UpdateCommand({
                    TableName: PHOTOS_TABLE,
                    Key: { id: dmInboxId(owner) },
                    UpdateExpression: "SET convs.#c.#x = :x, convs.#c.#u = :u, convs.#c.#uid = :mid REMOVE convs.#c.#f",
                    ConditionExpression: cond,
                    ExpressionAttributeNames: { ...names, "#x": "excerpt", "#f": "from", "#uid": "unsentId" },
                    ExpressionAttributeValues: { ":x": "", ":u": unread, ":mid": msgId, ...condValues },
                }));
                return;
            }
            const stale = e.t > last.t;
            if (!stale && unread === e.unread) return;
            await ddb.send(new UpdateCommand({
                TableName: PHOTOS_TABLE,
                Key: { id: dmInboxId(owner) },
                UpdateExpression: (stale
                    ? "SET convs.#c.#t = :t, convs.#c.#x = :x, convs.#c.#lid = :lid, convs.#c.#f = :from, convs.#c.#u = :u"
                    : "SET convs.#c.#u = :u") + ", convs.#c.#uid = :mid",
                ConditionExpression: cond,
                ExpressionAttributeNames: { ...names, "#uid": "unsentId", ...(stale ? { "#x": "excerpt", "#lid": "lastId", "#f": "from" } : {}) },
                ExpressionAttributeValues: {
                    ":u": unread, ":mid": msgId, ...condValues,
                    ...(stale ? { ":t": last.t, ":x": excerptOf(last), ":lid": last.id, ":from": last.from } : {}),
                },
            }));
            return;
        } catch (err) {
            if (!isCcf(err)) throw err;
            // 同時に送られた・読まれた。読み直してやり直す
        }
    }
    throw new Error("dm inbox fix conflict");
}

// ---------------------------------------------------------------------------
// 退会
// ---------------------------------------------------------------------------

/**
 * 退会の掃除。会話ごとに自分の側を外し（相手の受信箱にも無ければ本体を消す）、自分の受信箱を消す。
 * **相手の画面には会話が残る**（名前は「退会したユーザー」）。通報の写し（`dmreport#`）は消さない
 * ——運営が読むための記録で、通報された側が退会で消せると成り立たない（写真の通報と同じ）。
 * 1日の歯止めの行は今日と昨日だけ消す（日付ごとの行を列挙する索引が無い。中身は数だけ）。
 * **失敗しても退会は止めない**（呼ぶ側が握る）。
 */
export async function purgeDmFor(uid: string, budgetMs = 8000): Promise<void> {
    const deadline = Date.now() + budgetMs;
    const box = await readDmInbox(uid, true);
    const ids = Object.keys(box.convs);
    for (let i = 0; i < ids.length; i += 10) {
        // **時間の予算**: 残りが無ければ打ち切る。受信箱の行を残すので、再実行すれば続きから拾える
        if (Date.now() > deadline) {
            console.error(`purgeDmFor: 時間切れで打ち切りました（残り ${ids.length - i} 件）`);
            return;
        }
        await Promise.all(ids.slice(i, i + 10).map((id) =>
            removeConversation(uid, id, { account: true })
                .catch((e) => console.error("purgeDmFor: 会話を外せませんでした:", errName(e)))));
    }
    await ddb.send(new DeleteCommand({ TableName: PHOTOS_TABLE, Key: { id: dmInboxId(uid) } }));
    for (const day of [dayOf(), dayOf(Date.now() - 24 * 3600 * 1000)]) {
        await ddb.send(new DeleteCommand({ TableName: PHOTOS_TABLE, Key: { id: dmDayKey(uid, day) } }))
            .catch((e) => console.error("purgeDmFor: 歯止めの行を消せませんでした:", errName(e)));
    }
}

// ---------------------------------------------------------------------------
// ハンドラ（1関数・道筋は `event.routeKey` で分ける）
// ---------------------------------------------------------------------------

/**
 * 送った直後の応答。プランの通だけ、送った人の目の札（`tripPlan`）を1件付ける（札 #877・読む口と同じ形と同じ門・投げない）。
 * 写真の応答は今までどおり札なし
 */
const sendResult = async (r: SendOk | SendFail) => {
    if (!r.ok) return jsonError(r.status, r.message, r.code, r.matched === undefined ? undefined : { matched: r.matched });
    const planId = r.message.tripPlanId;
    const trips = planId ? await tripPlanQuotesFor(r.message.from, [planId]) : undefined;
    return okJson({ success: true, conversationId: r.convId, state: r.state, message: shapeMessage(r.message, r.message.from, undefined, undefined, trips) });
};

/**
 * DM の全部の口。**関数を増やさない**（部品の数が上限 500 に近い——`trunk.handler` と同じ理由）。
 *
 *     POST   /dm                    会話の開始（相手 `to` と本文）。続きの送信にも使える
 *     POST   /dm/{id}/messages      会話の続きを送る。本文が `{ unsend: <id> }` なら自分の1通を取り消す（2026-11-12）
 *                                   本文が `{ react: <id>, heart: true|false }` なら相手の1通にハートを付ける・外す（2026-12-19）
 *     GET    /dm                    受信箱（リクエストも同じ一覧。`state` で分ける）
 *     GET    /dm/{id}?since=        会話を読む（変化なしは `{unchanged:true}`）
 *     PUT    /dm/{id}/read          既読
 *     DELETE /dm/{id}               自分の側だけ消す
 *     POST   /dm/{id}/accept        リクエストを承認
 *     DELETE /dm/{id}/request       リクエストを削除（断る）
 *     DELETE /dm/requests           リクエストを全部削除（断る）
 *     POST   /dm/{id}/report        通報（直近20通の写しを残す）
 *
 * 書く口は退会した本人に 410（`liveCaller.ts`）。**DELETE は削除の系統として通す**
 * （`liveCallerGuard.test.ts` の除外）。
 */
export const handler: APIGatewayProxyHandlerV2WithJWTAuthorizer = async (event) => {
    const uid = getUserId(event);
    if (!uid) return jsonError(401, "認証が必要です");
    const route = event.routeKey;
    const id = event.pathParameters?.id;
    try {
        // 退会した本人（期限内のトークン）に書かせない。読む口と削除の口は通す
        let myName = DEFAULT_NAME;
        if (route.startsWith("POST ") || route.startsWith("PUT ")) {
            const caller = await readLiveCaller(uid, ["displayName"]);
            if ("gone" in caller) return caller.gone;
            myName = displayNameOf(caller.row) ?? DEFAULT_NAME;
        }

        if (route === "GET /dm") return await listInbox(uid);
        if (route === "GET /dm/{id}") return await getConversation(uid, id, event.queryStringParameters?.since);
        if (route === "PUT /dm/{id}/read") return await markRead(uid, id);
        if (route === "POST /dm/{id}/accept") return await acceptRequest(uid, id);
        if (route === "DELETE /dm/requests") return await removeAllRequests(uid);
        if (route === "DELETE /dm/{id}" || route === "DELETE /dm/{id}/request") {
            const r = await removeConversation(uid, id, { requestOnly: route.endsWith("/request") });
            return r.status === 200 ? okJson({ ok: true }) : jsonError(r.status, r.error ?? "失敗しました");
        }

        const body = parseJsonObject(event.body);
        if (!body) return jsonError(400, "不正なリクエスト");

        if (route === "POST /dm/{id}/report") return await reportConversation(uid, id, body);
        if (route === "POST /dm") {
            return await sendResult(await sendDm({
                me: uid, to: String(body.to ?? ""), text: body.text, id: typeof body.id === "string" ? body.id : undefined,
                photoId: body.photoId, tripPlanId: body.tripPlanId, push: true, myName,
            }));
        }
        if (route === "POST /dm/{id}/messages" && body.unsend !== undefined) {
            // 送信の取り消し（2026-11-12）。経路を足さず、この口の本文で分ける（`unsendMessage` の注記）
            const r = await unsendMessage(uid, id, body.unsend);
            return r.status === 200 ? okJson({ ok: true }) : jsonError(r.status, r.error ?? "失敗しました", r.code);
        }
        if (route === "POST /dm/{id}/messages" && body.react !== undefined) {
            // 1通にハート（2026-12-19・案7）。経路を足さず、この口の本文で分ける（`reactMessage` の注記）
            const r = await reactMessage(uid, id, body.react, body.heart);
            return r.status === 200 ? okJson({ ok: true }) : jsonError(r.status, r.error ?? "失敗しました", r.code);
        }
        if (route === "POST /dm/{id}/messages") {
            const pair = parseConvId(id);
            if (!pair || (uid !== pair.lo && uid !== pair.hi)) return jsonError(404, "会話が見つかりません", "notFound");
            return await sendResult(await sendDm({
                me: uid, to: uid === pair.lo ? pair.hi : pair.lo, text: body.text, id: typeof body.id === "string" ? body.id : undefined,
                photoId: body.photoId, tripPlanId: body.tripPlanId, push: true, myName,
            }));
        }
        return jsonError(404, "見つかりません");
    } catch (e) {
        // 本文を含みうる値は出さない。名前だけ
        console.error("dm handler error:", route, errName(e));
        return jsonError(500, "処理に失敗しました");
    }
};
