import { createHash } from "node:crypto";
import { UpdateCommand } from "@aws-sdk/lib-dynamodb";
import { ddb, PHOTOS_TABLE } from "./dynamodb";

/**
 * 夜の知らせを朝にまとめる（2026-12-12）。こちらは「止めるかどうか」と「朝に知らせる人の控え」。
 * 朝にまとめて送るのは `nightSummary.ts`。
 *
 * 夜（その人の時間で 23 時から 7 時まで）は、いいねとフォローの知らせを端末へすぐには送らず、
 * 朝に1通にまとめる。夜に何度も鳴らさないため。止めるのは、まとめの文言を持つアプリの端末
 * （`devices.ts` の段 3）だけ。ベルの一覧（`notifs#<uid>`）には今までどおりすぐ積む。
 *
 * **notify.ts から読む側なので、notify.ts を import しない**（読み合いの輪を作らない）。
 */

/** 止める種類。ほかの種類（コメント、返信、DM など）は夜でもすぐ送る */
export const NIGHT_HELD_TYPES: ReadonlySet<string> = new Set(["like", "follow"]);

/** 夜の始まりと終わり（その人の時間の「時」）。23:00 から 6:59 までが夜 */
export const QUIET_START_HOUR = 23;
export const QUIET_END_HOUR = 7;

/** 端末が時間帯を知らせていない人は、日本の時間で見る */
export const DEFAULT_TIME_ZONE = "Asia/Tokyo";

/** 時間帯ごとの書式（作るのが重いので控える。時間帯の種類は多くない） */
const hourFormats = new Map<string, Intl.DateTimeFormat>();

/** その時間帯での「時」（0 から 23）。時間帯が使えなければ日本の時間で見る */
export function localHour(at: Date, timeZone: string | undefined): number {
    const tz = timeZone || DEFAULT_TIME_ZONE;
    let f = hourFormats.get(tz);
    if (!f) {
        try {
            f = new Intl.DateTimeFormat("en-US", { timeZone: tz, hour: "numeric", hourCycle: "h23" });
        } catch {
            return tz === DEFAULT_TIME_ZONE ? at.getUTCHours() : localHour(at, DEFAULT_TIME_ZONE);
        }
        hourFormats.set(tz, f);
    }
    const hour = Number(f.formatToParts(at).find((p) => p.type === "hour")?.value);
    // 「24」で返す実装があっても 0 時として扱う
    return Number.isFinite(hour) ? hour % 24 : at.getUTCHours();
}

/** その人の時間で夜か（23:00 から 6:59 まで） */
export function isQuietHour(at: Date, timeZone: string | undefined): boolean {
    const h = localHour(at, timeZone);
    return h >= QUIET_START_HOUR || h < QUIET_END_HOUR;
}

/** 控えの行の数。uid から決まる1文字（16進）で分ける */
export const NIGHT_QUEUE_SHARDS = 16;

/** その人の控えが入る行の番号（16進の1文字）。同じ uid はいつも同じ行 */
export function nightQueueShard(uid: string): string {
    return createHash("sha256").update(uid).digest("hex")[0];
}

/** 0 から 15 の番号の、16進の1文字（朝の仕事が全部の行を回るのに使う） */
export const nightQueueShards = (): string[] =>
    Array.from({ length: NIGHT_QUEUE_SHARDS }, (_, i) => i.toString(16));

/**
 * 🔴 **写真の表に足した新しい種類の行**（2026-12-12）。`nightQueue#<0 から f>` の 16 行。
 *
 * 朝の仕事は「夜に知らせを止めた人」を知りたい。表を Scan して探すと、行が増えるほど重くなる。
 * 新しい表と索引は作らない（承認が要る）ので、決まった 16 行に「uid → 最初に止めた時刻」を
 * 属性として置き、朝の仕事はその 16 行を GetItem で読むだけにした。
 *
 * - 1行に集めると、同時に来た書き込みが1つの行にぶつかるので、uid から 16 に分ける
 * - 1人ぶんは uid（36 字）と時刻（24 字）で 60 バイトほど。1行の上限 400KB には、1行あたり
 *   数千人が同じ夜に止まるまで届かない
 * - 時刻は `if_not_exists` で**最初の1回だけ**書く（朝のまとめは、その時刻より後の知らせを数える）
 * - 朝の仕事が送ったあとに消す（`nightSummary.ts`）。TTL は付けない（行は消えない 16 行のまま）
 */
export const nightQueueId = (shard: string) => `nightQueue#${shard}`;

/** 朝のまとめを待つ人として控える。落ちたら投げる（呼ぶ側がすぐ送る方へ倒す） */
export async function enqueueNightSummary(uid: string, heldAt: string): Promise<void> {
    await ddb.send(new UpdateCommand({
        TableName: PHOTOS_TABLE,
        Key: { id: nightQueueId(nightQueueShard(uid)) },
        UpdateExpression: "SET #u = if_not_exists(#u, :t)",
        ExpressionAttributeNames: { "#u": uid },
        ExpressionAttributeValues: { ":t": heldAt },
    }));
}
