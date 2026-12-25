import { GetCommand, UpdateCommand } from "@aws-sdk/lib-dynamodb";
import { ddb, PHOTOS_TABLE } from "./dynamodb";
import { apnsConfigured } from "./apns";
import { hiddenUserIds } from "./blockCheck";
import { deviceTargets } from "./devices";
import { NIGHT_LOC_KEYS, notifsId, pushNightSummary } from "./notify";
import { isQuietHour, nightQueueId, nightQueueShards } from "./nightQueue";

/**
 * 夜に止めたいいねとフォローを、朝に1通にまとめて送る（2026-12-12）。毎時 0 分に動く。
 *
 * 止める側は `nightQueue.ts`（夜の判定と、朝に知らせる人の控え）と `notify.ts` の `deliverPush`。
 * ここは控えの 16 行を読み、その人の時間で朝（7 時から 22 時台）になった人に送って、控えを消す。
 */

/** 控えがこれより古ければ、送らずに消す（何かの理由で朝に送れなかった分を、昼や次の夜に送らない） */
export const NIGHT_SUMMARY_MAX_AGE_MS = 30 * 60 * 60 * 1000;

/** 1つの行の中で、同時に回す人数 */
const PARALLEL = 8;

type BellItem = { type?: unknown; byId?: unknown; byName?: unknown; t?: unknown };

/** 朝のまとめの中身。いいねとフォローの、それぞれの人数といちばん新しい人の名前 */
export type NightSummary = {
    likes: { count: number; name: string } | null;
    follows: { count: number; name: string } | null;
};

/**
 * ベルの一覧から、朝のまとめを作る。まとめるものが無ければ null（送らない）。
 *
 * - 数えるのは**未読の先頭だけ**（`visibleUnread` と同じ考え）。もうベルを開いて読んだ分は知らせない
 * - 控えた時刻より前の知らせは数えない（前の日の分を混ぜない）
 * - ブロックした人、ブロックされた人の知らせは数えない
 * - 人で数える（同じ人の2回のいいねは1人）。`byId` が無い古い行は名前で数える
 * - 一覧は新しい順なので、いちばん新しい人は最初に出てきた人
 */
export function buildNightSummary(
    storedUnread: unknown, items: unknown, heldSince: string, hidden: ReadonlySet<string>,
): NightSummary | null {
    const all = Array.isArray(items) ? (items as BellItem[]) : [];
    const stored = typeof storedUnread === "number" ? storedUnread : 0;
    const head = all.slice(0, Math.max(0, Math.min(stored, all.length)));
    const since = Date.parse(heldSince);
    const people = { like: new Map<string, string>(), follow: new Map<string, string>() };
    for (const n of head) {
        if (n?.type !== "like" && n?.type !== "follow") continue;
        const t = typeof n.t === "string" ? Date.parse(n.t) : NaN;
        if (!Number.isFinite(t) || !Number.isFinite(since) || t < since) continue;
        const byId = typeof n.byId === "string" && n.byId ? n.byId : undefined;
        if (byId && hidden.has(byId)) continue;
        const name = typeof n.byName === "string" ? n.byName : "";
        const who = byId ?? (name ? `name:${name}` : "");
        if (!who) continue;
        const seen = people[n.type];
        if (!seen.has(who)) seen.set(who, name);
    }
    const part = (m: Map<string, string>) => (m.size === 0 ? null : { count: m.size, name: m.values().next().value ?? "" });
    const summary = { likes: part(people.like), follows: part(people.follow) };
    return summary.likes || summary.follows ? summary : null;
}

/** まとめの鍵と引数（鍵は `notify.ts` の `NIGHT_LOC_KEYS`）。ほかの人数は「全体から1を引いた数」 */
export function nightLocKey(s: NightSummary): { locKey: string; locArgs: string[] } {
    const { likes, follows } = s;
    const others = (n: number) => String(n - 1);
    if (likes && follows) {
        if (likes.count === 1 && follows.count === 1) {
            return { locKey: NIGHT_LOC_KEYS.L1_F1, locArgs: [likes.name, follows.name] };
        }
        if (likes.count === 1) {
            return { locKey: NIGHT_LOC_KEYS.L1_FN, locArgs: [likes.name, follows.name, others(follows.count)] };
        }
        if (follows.count === 1) {
            return { locKey: NIGHT_LOC_KEYS.LN_F1, locArgs: [likes.name, others(likes.count), follows.name] };
        }
        return {
            locKey: NIGHT_LOC_KEYS.LN_FN,
            locArgs: [likes.name, others(likes.count), follows.name, others(follows.count)],
        };
    }
    if (likes) {
        return likes.count === 1
            ? { locKey: NIGHT_LOC_KEYS.L1, locArgs: [likes.name] }
            : { locKey: NIGHT_LOC_KEYS.LN, locArgs: [likes.name, others(likes.count)] };
    }
    const f = follows!;
    return f.count === 1
        ? { locKey: NIGHT_LOC_KEYS.F1, locArgs: [f.name] }
        : { locKey: NIGHT_LOC_KEYS.FN, locArgs: [f.name, others(f.count)] };
}

/**
 * 控えを消す。**消すのは、読んだときと同じ時刻のままのときだけ**
 * （同じ時に動いた別の回や、消したあとに入った新しい控えを消さない）
 */
async function forgetQueued(shard: string, uid: string, heldSince: string): Promise<void> {
    try {
        await ddb.send(new UpdateCommand({
            TableName: PHOTOS_TABLE,
            Key: { id: nightQueueId(shard) },
            UpdateExpression: "REMOVE #u",
            ConditionExpression: "#u = :held",
            ExpressionAttributeNames: { "#u": uid },
            ExpressionAttributeValues: { ":held": heldSince },
        }));
    } catch (e) {
        if ((e as { name?: string })?.name === "ConditionalCheckFailedException") return;
        throw e;
    }
}

/** 1人ぶん。朝でなければ何もしない（控えは残す。次の回に見る） */
async function summarizeOne(shard: string, uid: string, heldSince: string, now: Date): Promise<void> {
    const held = Date.parse(heldSince);
    if (!Number.isFinite(held) || now.getTime() - held > NIGHT_SUMMARY_MAX_AGE_MS) {
        await forgetQueued(shard, uid, heldSince);
        return;
    }
    const row = await deviceTargets(uid);
    if (isQuietHour(now, row.tz)) return;
    // ブロックが読めなければ、この回は送らない（ブロックした人の名前を出さない。控えは残して次の回に）
    const [hidden, bell] = await Promise.all([
        hiddenUserIds(uid),
        ddb.send(new GetCommand({ TableName: PHOTOS_TABLE, Key: { id: notifsId(uid) } })),
    ]);
    const summary = buildNightSummary(bell.Item?.unread, bell.Item?.items, heldSince, hidden);
    if (summary) {
        await pushNightSummary(uid, nightLocKey(summary), {
            row, hidden, bell: { unread: bell.Item?.unread, items: bell.Item?.items },
        });
    }
    await forgetQueued(shard, uid, heldSince);
}

/** 控えの1行（uid → 最初に止めた時刻）。キーの `id` は除く */
function queuedOf(item: Record<string, unknown> | undefined): [string, string][] {
    return Object.entries(item ?? {})
        .filter((e): e is [string, string] => e[0] !== "id" && typeof e[1] === "string");
}

/** 毎時 0 分の仕事（`serverless.notifications.yml` の `sendNightSummaries`） */
export const sendNightSummaries = async (): Promise<void> => {
    // 送る設定が無ければ、夜に止めることもしていない（`deliverPush` が先に戻る）
    if (!apnsConfigured()) return;
    const now = new Date();
    let failed = 0;
    for (const shard of nightQueueShards()) {
        let queued: [string, string][];
        try {
            const res = await ddb.send(new GetCommand({ TableName: PHOTOS_TABLE, Key: { id: nightQueueId(shard) } }));
            queued = queuedOf(res.Item);
        } catch (e) {
            console.error(`sendNightSummaries: 控えの行を読めませんでした（${shard}）:`, e);
            failed++;
            continue;
        }
        for (let i = 0; i < queued.length; i += PARALLEL) {
            await Promise.all(queued.slice(i, i + PARALLEL).map(([uid, heldSince]) =>
                summarizeOne(shard, uid, heldSince, now).catch((e) => {
                    console.error(`sendNightSummaries: 朝のまとめを送れませんでした（${uid}）:`, e);
                    failed++;
                })));
        }
    }
    // **全員分を回し終えてから失敗にする**（2026-12-22）。以前はログに書くだけで成功を返していたので、鍵や設定が
    // 壊れて誰にも届かなくなっても、アラーム（`api/monitoring.yml` の定時の関数）が鳴らなかった。
    // 送り終えた人は控えから消えているので、AWS のやり直しで二重に届くことはない
    if (failed > 0) throw new Error(`sendNightSummaries: ${failed} 件の朝のまとめを送れませんでした`);
};
