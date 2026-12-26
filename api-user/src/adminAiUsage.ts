import type { APIGatewayProxyHandlerV2WithJWTAuthorizer } from "aws-lambda";
import { BatchGetCommand, ScanCommand } from "@aws-sdk/lib-dynamodb";
import { ddb, PHOTOS_TABLE } from "./dynamodb";
import { getUserId, isAdmin, json, jsonError, NO_STORE } from "./http";
import { assertLiveCaller } from "./liveCaller";
import { reserveCost } from "./tripAiConfig";
import { globalMonthCap, loadAiConfig, userMonthCap } from "./aiConfig";
import { aiUseAllDayKey, aiUseAllMonthKey, datesOfMonth, jstMonth, jstPreviousMonth } from "./tripAiKeys";

/**
 * **管理画面の「AI の使用量」**（iOS 管理画面の第2段階・2026-12-18）。運営だけが読める、読むだけの口。
 * ほかの人には 404（口があることも見せない。`siteHero.ts` と同じ）。何も書かない。
 *
 *     GET /user/admin/ai-usage            今月と先月の全体の使用量（全体の行だけを読む。安い）
 *     GET /user/admin/ai-usage?people=1   上に、今月の「利用者の行」を数えた内訳を足す（表を Scan する。下の注記）
 *
 * ## 読む行（`aiQuota.ts` の先頭に書いた既存の行だけ。表・GSI・欄は増やさない）
 *
 *     `aiuse#all#<YYYY-MM>`     { costMilliYen }          … 全体の月の推定金額（取り置き込み。止めに使う値）
 *     `aiuse#all#<YYYY-MM-DD>`  { costMilliYen, calls }   … 全体の日の記録（AI を実際に呼んだ回だけ）
 *
 * 費用は `aiQuota.ts` が数えた推定金額（多めの見積もり）をそのまま 1/1000 円から円にして返す。単価と上限は `tripAiConfig.ts` の定数を使う。
 * 月の金額は「先に取った分」を含むので、日の記録の合計とは少しずれる（日の記録は呼んだあとの実際の見積もり）。
 *
 * ## 🔴 返さないもの
 * 利用者の識別子、名前、メール、AI への入力や出力の文。`people=1` の内訳も人数と回数の合計だけ（人ごとの値は返さない）。
 *
 * ## 行が無いとき
 * 行が無い月は `null`、記録の無い日は `days` に出さない（0 と「データなし」を取り違えさせない）。
 *
 * ## `people=1` の2026-12-18 判断
 * 機能ごと（旅行プラン、AI に頼む、写真から撮影地を探す）の回数と、1人の止め（月90円）に届いた人数は、全体の行には無く、利用者ごとの行（`aiuse#<利用者>#<月>`）にしか無い。
 * その行は索引に載らない（載せると一覧に紛れる）ので、読むには表の Scan しかない。表は写真やいいねも同居して増え続けるので、
 * ふだんの読み込みには入れず、運営が求めたときだけ、読む量（ページ数）と時間に上限を付けて数える。上限を越えたら数字を出さず `available: false`。
 * 毎回出したいなら、全体の月の行に機能ごとの回数と人数を足す（DB の欄の変更。owner の承認が要る）。
 */

const MILLI = 1000;
const yen = (milli: number) => Math.round(milli) / MILLI;
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : 0);
const has = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

/** いま効いている止め（円）。管理画面で変えられる（`aiConfig.ts`） */
export const limitsNow = () => ({
    globalMonthCapYen: globalMonthCap() / MILLI,
    userMonthCapYen: userMonthCap() / MILLI,
});

/** `people=1` の Scan の上限。1ページは最大 1MB を読むので、50ページで約 50MB。時間は Lambda の上限（15秒）より手前で切る */
export const PEOPLE_MAX_PAGES = 50;
export const PEOPLE_MAX_MS = 9_000;

type Row = Record<string, unknown>;

export type DayUsage = { date: string; calls: number; costYen: number };
export type MonthUsage = {
    month: string;
    /** 全体の月の推定金額（円）。月の行が無ければ null */
    costYen: number | null;
    /** 全体の月の上限（円）。いまの設定の値 */
    capYen: number;
    /** 使った割合（0〜）。止めの手前で止まるので 1 を少し越えることがある。月の行が無ければ null */
    usedRatio: number | null;
    /** 日の記録の回数の合計（AI を実際に呼んだ回）。日の記録が1つも無ければ null */
    calls: number | null;
    /** 記録のある日だけ（日付の昇順） */
    days: DayUsage[];
};
export type People = {
    available: boolean;
    /** 今月に回数を使った人数 */
    usersWithUse: number | null;
    /** 1人の月の止め（90円）に届いて、次の1回が取れない人数 */
    usersAtCostCap: number | null;
    /** 機能ごとの今月の回数（端末の AI の回も含む。サーバーで数えている回数） */
    byKind: { trip: { calls: number }; ask: { calls: number }; photo: { calls: number } } | null;
};

async function batchGet(ids: string[]): Promise<Map<string, Row>> {
    const out = new Map<string, Row>();
    let keys: { id: string }[] = ids.map((id) => ({ id }));
    for (let attempt = 0; keys.length > 0 && attempt < 3; attempt++) {
        const res = await ddb.send(new BatchGetCommand({ RequestItems: { [PHOTOS_TABLE]: { Keys: keys, ConsistentRead: true } } }));
        for (const it of (res.Responses?.[PHOTOS_TABLE] ?? []) as Row[]) out.set(String(it.id), it);
        keys = (res.UnprocessedKeys?.[PHOTOS_TABLE]?.Keys ?? []) as { id: string }[];
    }
    if (keys.length > 0) throw new Error("unprocessed");
    return out;
}

export function monthUsageOf(month: string, rows: Map<string, Row>): MonthUsage | null {
    const monthRow = rows.get(aiUseAllMonthKey(month));
    const days: DayUsage[] = [];
    for (const date of datesOfMonth(month)) {
        const r = rows.get(aiUseAllDayKey(date));
        if (r) days.push({ date, calls: num(r.calls), costYen: yen(num(r.costMilliYen)) });
    }
    if (!monthRow && days.length === 0) return null;
    const cost = monthRow ? num(monthRow.costMilliYen) : null;
    return {
        month,
        costYen: cost === null ? null : yen(cost),
        capYen: globalMonthCap() / MILLI,
        usedRatio: cost === null ? null : Math.round((cost / globalMonthCap()) * 10_000) / 10_000,
        calls: days.length > 0 ? days.reduce((s, d) => s + d.calls, 0) : null,
        days,
    };
}

/** 今月の利用者の行を数える。人ごとの値は返さず、合計と人数だけ */
export async function countPeople(month: string, startedAt = Date.now()): Promise<People> {
    const none: People = { available: false, usersWithUse: null, usersAtCostCap: null, byKind: null };
    // 次の1回が取れなくなる金額（`aiQuota.ts` の条件 `cost <= 上限 - 先取り`）
    const room = userMonthCap() - Math.min(reserveCost("trip"), reserveCost("ask"), reserveCost("photo"));
    let users = 0, atCap = 0, trip = 0, ask = 0, photo = 0;
    let start: Record<string, unknown> | undefined;
    let pages = 0;
    do {
        if (pages >= PEOPLE_MAX_PAGES || Date.now() - startedAt > PEOPLE_MAX_MS) return none;
        const res = await ddb.send(new ScanCommand({
            TableName: PHOTOS_TABLE,
            // 全体の行（`aiuse#all#…`）と、日の行は除く。利用者の ID は UUID なので `#<月>` を含むのは月の行だけ
            FilterExpression: "begins_with(id, :p) AND NOT begins_with(id, :all) AND contains(id, :m)",
            ProjectionExpression: "#t, #a, #p, #c",
            ExpressionAttributeNames: { "#t": "count", "#a": "ask", "#p": "photo", "#c": "costMilliYen" },
            ExpressionAttributeValues: { ":p": "aiuse#", ":all": "aiuse#all#", ":m": `#${month}` },
            ExclusiveStartKey: start,
        }));
        pages++;
        for (const r of (res.Items ?? []) as Row[]) {
            users++;
            trip += num(r.count);
            ask += num(r.ask);
            photo += num(r.photo);
            if (has(r.costMilliYen) && r.costMilliYen > room) atCap++;
        }
        start = res.LastEvaluatedKey as Record<string, unknown> | undefined;
    } while (start);
    return { available: true, usersWithUse: users, usersAtCostCap: atCap, byKind: { trip: { calls: trip }, ask: { calls: ask }, photo: { calls: photo } } };
}

export const handler: APIGatewayProxyHandlerV2WithJWTAuthorizer = async (event) => {
    const uid = getUserId(event);
    if (!uid) return jsonError(401, "認証が必要です");
    // 管理者でなければ、口が無いのと同じ答え（ほかの人に見せない）
    if (!isAdmin(event)) return jsonError(404, "見つかりません", "notFound");
    const gone = await assertLiveCaller(uid);
    if (gone) return gone;
    if (event.routeKey !== "GET /user/admin/ai-usage") return jsonError(404, "見つかりません", "notFound");
    const startedAt = Date.now();
    try {
        await loadAiConfig(startedAt);
        const thisMonth = jstMonth(startedAt);
        const lastMonth = jstPreviousMonth(startedAt);
        const ids = [thisMonth, lastMonth].flatMap((m) => [aiUseAllMonthKey(m), ...datesOfMonth(m).map(aiUseAllDayKey)]);
        const rows = await batchGet(ids);
        const wantPeople = event.queryStringParameters?.people === "1";
        const people = wantPeople ? await countPeople(thisMonth, startedAt) : null;
        return json(200, {
            generatedAt: new Date(startedAt).toISOString(),
            limits: limitsNow(),
            thisMonth: monthUsageOf(thisMonth, rows),
            lastMonth: monthUsageOf(lastMonth, rows),
            people,
        }, NO_STORE);
    } catch (e) {
        console.error("admin ai usage failed:", e instanceof Error ? e.name : "unknown");
        return jsonError(500, "AI の使用量を読めませんでした");
    }
};
