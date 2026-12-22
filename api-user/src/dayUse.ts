import { UpdateCommand } from "@aws-sdk/lib-dynamodb";
import { ddb, PHOTOS_TABLE } from "./dynamodb";

/**
 * **1人が1日に使える量の歯止め**（コメントの数・写真を送る口・2026-12-22 owner 承認）。
 *
 * コメントは「書いて消す」を繰り返せば相手の知らせを何度でも鳴らせ、写真は**保存せずに送るだけ**を繰り返せば
 * 置き場をいくらでも使えた（1枚あたりの大きさと、保存した枚数の上限しか無かった）。
 *
 * 行は `dayuse#<uid>` の**1人1行**。日が変わったら同じ行を 0 から数え直す。DM の `dmday#<uid>#<日付>` のように
 * 日ごとの行にすると、使う人が増えるほど行が増え続け、退会のときに古い日の行も残る。
 *
 * **数えられなかったとき（表の混雑など）は通す。** ふつうの人の投稿を止める方が害が大きい
 */

export const dayUseKey = (uid: string) => `dayuse#${uid}`;

/** JST の日付（`dm.ts` の `dayOf` と同じ。日の区切りは日本の0時） */
const today = (ms = Date.now()) => new Date(ms + 9 * 3600 * 1000).toISOString().slice(0, 10);

/** 1日に書けるコメントの数（全部の写真の合計）。ふつうに使う人は届かない */
export const COMMENTS_PER_DAY = 100;
/** 写真の持ち主が自分の写真に書くとき（お礼の返信が続く日がある） */
export const OWNER_COMMENTS_PER_DAY = 300;
/**
 * 1日に写真・動画を送る口をもらえる回数。1枚の投稿で本体と小さい版の2〜3回使う。旅の写真をまとめて載せる日に
 * 届かない数にする（500枚を載せても余る）。**費用を抑えるのは下の大きさの合計**で、こちらは口の連打を止めるだけ
 */
export const UPLOADS_PER_DAY = 2000;
/** 1日に送れる大きさの合計（5GB。5MB の写真なら 1,000 枚、50MB の動画なら 100 本） */
export const UPLOAD_BYTES_PER_DAY = 5 * 1024 * 1024 * 1024;

const FIELDS = ["comments", "uploads", "uploadBytes"] as const;
type Field = typeof FIELDS[number];
type Use = { add: number; max: number };

const isCcf = (e: unknown) => (e as { name?: string })?.name === "ConditionalCheckFailedException";

/** 今日の分を原子的に進める。どれか1つでも上限を越えるなら false（何も進まない） */
async function reserve(uid: string, uses: Partial<Record<Field, Use>>): Promise<boolean> {
    const used = FIELDS.filter((f) => uses[f] !== undefined);
    if (used.some((f) => uses[f]!.add > uses[f]!.max)) return false;
    const day = today();
    const key = { id: dayUseKey(uid) };
    const names = Object.fromEntries(used.map((f) => [`#${f}`, f]));
    const adds = Object.fromEntries(used.map((f) => [`:${f}`, uses[f]!.add]));
    /** 今日の行に足す */
    const addToday = () => ddb.send(new UpdateCommand({
        TableName: PHOTOS_TABLE, Key: key,
        UpdateExpression: `ADD ${used.map((f) => `#${f} :${f}`).join(", ")}`,
        ConditionExpression: ["#day = :day", ...used.map((f) => `#${f} <= :${f}Room`)].join(" AND "),
        ExpressionAttributeNames: { "#day": "day", ...names },
        ExpressionAttributeValues: {
            ":day": day, ...adds, ...Object.fromEntries(used.map((f) => [`:${f}Room`, uses[f]!.max - uses[f]!.add])),
        },
    }));
    /** 行が無い・前の日の行なら、今日の1回目として 0 から数え直す */
    const startToday = () => ddb.send(new UpdateCommand({
        TableName: PHOTOS_TABLE, Key: key,
        UpdateExpression: `SET #day = :day, ${FIELDS.map((f) => `#${f} = :${f}`).join(", ")}`,
        ConditionExpression: "attribute_not_exists(#day) OR #day <> :day",
        ExpressionAttributeNames: { "#day": "day", ...Object.fromEntries(FIELDS.map((f) => [`#${f}`, f])) },
        ExpressionAttributeValues: { ":day": day, ...Object.fromEntries(FIELDS.map((f) => [`:${f}`, uses[f]?.add ?? 0])) },
    }));
    // 足す → だめなら日を始める → それも先を越されていたら（同時に来たもう1本が始めた）もう一度足す
    for (const step of [addToday, startToday, addToday]) {
        try {
            await step();
            return true;
        } catch (e) {
            if (!isCcf(e)) throw e;
        }
    }
    return false;
}

async function reserveOrPass(uid: string, uses: Partial<Record<Field, Use>>): Promise<boolean> {
    try {
        return await reserve(uid, uses);
    } catch (e) {
        console.error("dayUse: 1日の量を数えられませんでした（通します）:", (e as Error)?.name ?? e);
        return true;
    }
}

/** コメント1つ分。上限なら false */
export const reserveComment = (uid: string, isOwner: boolean): Promise<boolean> =>
    reserveOrPass(uid, { comments: { add: 1, max: isOwner ? OWNER_COMMENTS_PER_DAY : COMMENTS_PER_DAY } });

/** 写真・動画1つを送る口の分。上限なら false */
export const reserveUpload = (uid: string, bytes: number): Promise<boolean> =>
    reserveOrPass(uid, {
        uploads: { add: 1, max: UPLOADS_PER_DAY },
        uploadBytes: { add: bytes, max: UPLOAD_BYTES_PER_DAY },
    });
