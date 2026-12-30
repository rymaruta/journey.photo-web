/**
 * AI の回数と費用の止め（札 journey.photo-ios#652・owner 承認 2026-11-20「たのむ」）。
 * 旅行プランの AI（#621）、AI に頼む、写真から撮影地を探す（`photoPlace.ts`・2026-12-26）を、ここ1か所で数える。
 *
 * ## 行（photos 表。表と GSI は増やさない・owner 承認）
 *
 *     `aiuse#<利用者>#<YYYY-MM>`
 *         count          … 旅行プランの今月の回数（#621 からの名前のまま）
 *         tripDay<DD>    … 旅行プランのその日の回数（DD は日本時間の日。月の行なので月が替われば消える）
 *         ask            … AI に頼むの今月の回数
 *         askDay<DD>     … AI に頼むのその日の回数
 *         photo / photoDay<DD> … 写真から撮影地を探す今月・その日の枚数（同じ行に欄が増えるだけ。表と GSI は増やさない）
 *         costMilliYen   … その人のサーバーの AI の今月の推定金額（1/1000 円）
 *         tripHeld<DD> / askHeld<DD> … その日に `reserve`（via: server）で先に取って、まだ AI を呼んでいない回の数。
 *                        日をまたいだら使えない（期限切れは数を戻さずに捨てる。1日の上限を2日分使う道を閉じる・2026-11-20 確かめ役の指摘）
 *         updatedAt
 *     `aiuse#all#<YYYY-MM>`     { costMilliYen, photoMilliYen, restMilliYen, updatedAt } … 全体の今月の推定金額（止めに使う）
 *         costMilliYen   … 全部の合計（写真も含む。前からの欄）
 *         photoMilliYen  … そのうち写真から撮影地を探す分。無ければ 0
 *         restMilliYen   … そのうち旅行プランと「AI に頼む」の分。無ければ costMilliYen と同じ（写真が始まる前の行）
 *         🔴 3つは必ず1つの書き込みで一緒に動かす（`globalSets`）。DynamoDB の条件は引き算ができないので、
 *            「合計 − 写真」を条件の中で作れない。そのために rest を持つ
 *     `aiuse#all#<YYYY-MM-DD>`  { costMilliYen, calls, updatedAt }   … 全体のその日の記録
 *
 * 🔴 `userId`・`createdAt`・`storyFeed`・`publicFeed`・`expiresAt` を持たせない（索引に載ると一覧に紛れる。`profileQr.ts` と同じ）。
 *
 * ## 取り方
 *
 * - 1回取るときは、月と日の数を**1つの条件つきの書き込み**で足す（同時に呼ばれても上限を越えない）
 * - サーバーの AI の回は、呼ぶ前に推定金額を多めに先に取り（`reserveCost`）、呼んだあとで実際のトークン数に直す（`settle`）。
 *   1人の止め（既定 月90円。管理画面で変えられる・`aiConfig.ts`）はその人の行の条件で、全体の止め（月400円）は全体の行の条件で守る
 * - 全体の止めは、どの使い道も「今月の合計 ≦ 400円」。そのうえで（2026-12-26）:
 *     旅行プランと「AI に頼む」… 「写真を除いた合計 ≦ 400円 × 今日の日 ÷ その月の日数」。使い残しは翌日へ回る（月の初めに先着で使い切られない）
 *     写真から撮影地を探す … 「写真の合計 ≦ 200円」（`PHOTO_PLACE_COST_SHARE`）。日割りは無い（1人が1日20枚使うだけで止まるため）
 *   写真が 0円のあいだは、旅行プランと「AI に頼む」の判定は前と同じ（`aiQuotaGlobal.test.ts`）
 */

import { GetCommand, UpdateCommand } from "@aws-sdk/lib-dynamodb";
import { ddb, PHOTOS_TABLE } from "./dynamodb";
import { json, NO_STORE_ANYWHERE } from "./http";
import { PHOTO_PLACE_COST_SHARE, reserveCost, type AiKind, type TripAiTier } from "./tripAiConfig";
import { globalMonthCap, limitOf, serverAiOn, userMonthCap } from "./aiConfig";
import { aiUseAllDayKey, aiUseAllMonthKey, aiUseKey, jstDate, jstDayOfMonth, jstMonth, resetsOn } from "./tripAiKeys";

export type Via = "device" | "server";
export type LimitReason = "day" | "month" | "userCost" | "global";

export type QuotaView = {
    tier: TripAiTier;
    kind: AiKind;
    day: { used: number; limit: number; remaining: number };
    month: { used: number; limit: number; remaining: number; resetsOn: string };
    /** いまサーバーの AI で1回読めるか（使える人で、1人と全体の止めに余りがある） */
    serverAllowed: boolean;
};

/** 前からの返事の形（旅行プラン。iOS 1.1.9x の `TripAIService.Usage`） */
export type Usage = { tier: TripAiTier; used: number; limit: number; remaining: number; resetsOn: string; countsDevice: boolean };

type Row = Record<string, unknown>;

const dd = (now: number) => String(jstDayOfMonth(now).day).padStart(2, "0");
const monthField = (kind: AiKind) => (kind === "trip" ? "count" : kind);
const dayField = (kind: AiKind, now: number) => `${kind}Day${dd(now)}`;
const heldField = (kind: AiKind, now: number) => `${kind}Held${dd(now)}`;
const COST = "costMilliYen";
const PHOTO = "photoMilliYen";
const REST = "restMilliYen";

const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : 0);
const isCcf = (e: unknown) => (e as { name?: string } | null)?.name === "ConditionalCheckFailedException";

/** サーバーの AI を使えるのは Pro と管理者だけ（owner 承認 2026-11-20） */
export const serverTier = (tier: TripAiTier) => tier !== "free";

/** その使い道でサーバーの AI を使えるか。写真から撮影地を探すのは無料の人も使える（owner 承認 2026-12-26） */
const serverAllowedFor = (kind: AiKind, tier: TripAiTier) => kind === "photo" || serverTier(tier);

/** 旅行プランと「AI に頼む」が、全体で今日までに使ってよい累計（1/1000 円）。全体の月の止め（既定 400円）× 日 ÷ 月の日数 */
export function globalAllowance(now: number): number {
    const { day, days } = jstDayOfMonth(now);
    return Math.floor((globalMonthCap() * day) / days);
}

/** 写真から撮影地を探す分の、全体の月の止め（1/1000 円）。日割りは無い */
export const globalPhotoCap = (): number => Math.floor(globalMonthCap() * PHOTO_PLACE_COST_SHARE);

/** 全体の今月の推定金額の内訳（1/1000 円） */
export type GlobalUse = { all: number; photo: number; rest: number };
/** まだ読んでいないとき（上限に来た答えの `quota` は、1人の行だけから作る） */
export const NO_GLOBAL_USE: GlobalUse = { all: 0, photo: 0, rest: 0 };
export function globalUseOf(row: Row): GlobalUse {
    const all = num(row[COST]);
    return { all, photo: num(row[PHOTO]), rest: row[REST] === undefined ? all : num(row[REST]) };
}

/** 全体の止めの内か（あと `cost` を足せるか）。書き込みの条件（`reserveGlobal`）と同じ決まり */
export function fitsGlobal(kind: AiKind, use: GlobalUse, cost: number, now: number): boolean {
    if (use.all + cost > globalMonthCap()) return false;
    return kind === "photo" ? use.photo + cost <= globalPhotoCap() : use.rest + cost <= globalAllowance(now);
}

async function readRow(id: string): Promise<Row> {
    const res = await ddb.send(new GetCommand({ TableName: PHOTOS_TABLE, Key: { id }, ConsistentRead: true }));
    return (res.Item as Row | undefined) ?? {};
}

export function viewOf(tier: TripAiTier, kind: AiKind, row: Row, use: GlobalUse, now: number): QuotaView {
    const lim = limitOf(kind, tier);
    const m = num(row[monthField(kind)]);
    const d = num(row[dayField(kind, now)]);
    const est = reserveCost(kind);
    return {
        tier,
        kind,
        day: { used: d, limit: lim.day, remaining: Math.max(0, lim.day - d) },
        month: { used: m, limit: lim.month, remaining: Math.max(0, lim.month - m), resetsOn: resetsOn(now) },
        serverAllowed: serverAllowedFor(kind, tier)
            && serverAiOn()
            && num(row[COST]) + est <= userMonthCap()
            && fitsGlobal(kind, use, est, now),
    };
}

/**
 * 旅行プランの前からの形（`usage`）。`countsDevice` は前の版のアプリのために、無料の人だけ true のまま
 * （前の版は Pro で true だと端末の回のあとに `count` を呼び、圏外で落ちると組んだ結果を捨てる。TripAIRunner.swift。
 * 新しいアプリは `reserve` で数える。2026-11-20 確かめ役の指摘）
 */
export function usageOf(tier: TripAiTier, used: number, now: number): Usage {
    const limit = limitOf("trip", tier).month;
    return { tier, used, limit, remaining: Math.max(0, limit - used), resetsOn: resetsOn(now), countsDevice: tier === "free" };
}

/** 今の回数（全部の種類）と、全体の今月の推定金額 */
export async function readQuota(uid: string, tier: TripAiTier, now: number): Promise<{ row: Row; globalCost: number; trip: QuotaView; ask: QuotaView; photo: QuotaView }> {
    const [row, all] = await Promise.all([readRow(aiUseKey(uid, jstMonth(now))), readRow(aiUseAllMonthKey(jstMonth(now)))]);
    const use = globalUseOf(all);
    const view = (kind: AiKind) => viewOf(tier, kind, row, use, now);
    return { row, globalCost: use.all, trip: view("trip"), ask: view("ask"), photo: view("photo") };
}

/** 取れなかった理由（行を読み直して決める。月 → 日 → 1人の費用の順） */
function reasonOf(tier: TripAiTier, kind: AiKind, row: Row, via: Via, now: number): LimitReason {
    const lim = limitOf(kind, tier);
    if (num(row[monthField(kind)]) >= lim.month) return "month";
    if (num(row[dayField(kind, now)]) >= lim.day) return "day";
    if (via === "server") return "userCost";
    return "month";
}

const LIMIT_TEXT: Record<LimitReason, string> = {
    day: "今日の AI の回数を使い切りました",
    month: "今月の AI の回数を使い切りました",
    userCost: "今月はこれ以上サーバーの AI を使えません",
    global: "いまはサーバーの AI を休んでいます",
};
/** 上限に来た答え（429。AI の口で共通）。`reason` で何の上限かを返す。旅行プランの前からの形（`usage`）も添える */
export const limitReached = (reason: LimitReason, quota: QuotaView, usage?: Usage) =>
    json(429, { error: LIMIT_TEXT[reason], code: "limit", reason, quota, ...(usage ? { usage } : {}) }, NO_STORE_ANYWHERE);

/** 全体の月の行の3つの欄を一緒に足す式（`:d` が足す額。戻すときは負の数） */
function globalSets(kind: AiKind): { sets: string[]; names: Record<string, string> } {
    const rest = "if_not_exists(#r, if_not_exists(#c, :zero))";
    return {
        sets: [
            "#c = if_not_exists(#c, :zero) + :d",
            // 写真が先に来た行でも、その前までの合計を rest に写しておく（後からでは分けられない）
            kind === "photo" ? `#r = ${rest}` : `#r = ${rest} + :d`,
            ...(kind === "photo" ? ["#p = if_not_exists(#p, :zero) + :d"] : []),
            "#u = :now",
        ],
        names: { "#c": COST, "#r": REST, "#u": "updatedAt", ...(kind === "photo" ? { "#p": PHOTO } : {}) },
    };
}

/** 全体の月の行に、止めの内なら足す。止めを越えるなら ConditionalCheckFailedException */
async function reserveGlobal(kind: AiKind, cost: number, now: number): Promise<void> {
    const { sets, names } = globalSets(kind);
    const photo = kind === "photo";
    const values: Record<string, unknown> = {
        ":zero": 0, ":d": cost, ":now": new Date(now).toISOString(),
        ":all": globalMonthCap() - cost, ":own": (photo ? globalPhotoCap() : globalAllowance(now)) - cost,
    };
    const conds = ["(attribute_not_exists(#c) OR #c <= :all)"];
    if (photo) {
        conds.push("(attribute_not_exists(#p) OR #p <= :own)");
    } else {
        // rest の無い行（写真が始まる前の行）は、合計がそのまま旅行プランと「AI に頼む」の分
        conds.push("(attribute_not_exists(#r) OR #r <= :own)", "(attribute_exists(#r) OR attribute_not_exists(#c) OR #c <= :own)");
    }
    // 行がまだ無いときは条件の欄が無くて通るので、1回分だけで止めを越えるときは先に断る
    if ((values[":all"] as number) < 0 || (values[":own"] as number) < 0) {
        throw Object.assign(new Error("over the cap"), { name: "ConditionalCheckFailedException" });
    }
    await ddb.send(new UpdateCommand({
        TableName: PHOTOS_TABLE, Key: { id: aiUseAllMonthKey(jstMonth(now)) },
        UpdateExpression: `SET ${sets.join(", ")}`,
        ConditionExpression: conds.join(" AND "),
        ExpressionAttributeNames: names, ExpressionAttributeValues: values,
    }));
}

export type Reserved = { ok: true; row: Row; cost: number } | { ok: false; reason: LimitReason; row: Row };

/**
 * 1回取る。月と日の数を足し、サーバーの AI の回は推定金額も先に取る（1人と全体）。
 * `hold` は「先に取っておき、あとで ask・plan が使う」印（`reserve` の口から via: server のとき）
 */
export async function reserveUse(uid: string, tier: TripAiTier, kind: AiKind, via: Via, now: number, hold = false): Promise<Reserved> {
    const lim = limitOf(kind, tier);
    const server = via === "server";
    // 管理画面で休ませている間は、サーバーの AI の回を取らない（全体の止めと同じ答え。アプリは端末の AI で答える）
    if (server && !serverAiOn()) return { ok: false, reason: "global", row: await readRow(aiUseKey(uid, jstMonth(now))) };
    const cost = server ? reserveCost(kind) : 0;
    const names: Record<string, string> = { "#m": monthField(kind), "#d": dayField(kind, now), "#u": "updatedAt" };
    const values: Record<string, unknown> = { ":zero": 0, ":one": 1, ":mlim": lim.month, ":dlim": lim.day, ":now": new Date(now).toISOString() };
    const sets = ["#m = if_not_exists(#m, :zero) + :one", "#d = if_not_exists(#d, :zero) + :one", "#u = :now"];
    const conds = ["(attribute_not_exists(#m) OR #m < :mlim)", "(attribute_not_exists(#d) OR #d < :dlim)"];
    if (server) {
        names["#c"] = COST;
        values[":cost"] = cost;
        values[":croom"] = userMonthCap() - cost;
        sets.push("#c = if_not_exists(#c, :zero) + :cost");
        conds.push("(attribute_not_exists(#c) OR #c <= :croom)");
        if (hold) {
            names["#h"] = heldField(kind, now);
            sets.push("#h = if_not_exists(#h, :zero) + :one");
        }
    }
    const key = { id: aiUseKey(uid, jstMonth(now)) };
    let row: Row;
    try {
        const res = await ddb.send(new UpdateCommand({
            TableName: PHOTOS_TABLE, Key: key,
            UpdateExpression: `SET ${sets.join(", ")}`,
            ConditionExpression: conds.join(" AND "),
            ExpressionAttributeNames: names, ExpressionAttributeValues: values,
            ReturnValues: "ALL_NEW",
        }));
        row = (res.Attributes as Row | undefined) ?? {};
    } catch (e) {
        if (!isCcf(e)) throw e;
        const now2 = await readRow(key.id);
        return { ok: false, reason: reasonOf(tier, kind, now2, via, now), row: now2 };
    }
    if (!server) return { ok: true, row, cost: 0 };

    // 全体の止め。取れなければ、いま足した1人の分を戻す
    let globalOk = true;
    try {
        await reserveGlobal(kind, cost, now);
    } catch (e) {
        if (!isCcf(e)) {
            await releaseUser(uid, kind, now, cost, hold);
            throw e;
        }
        globalOk = false;
    }
    if (!globalOk) {
        await releaseUser(uid, kind, now, cost, hold);
        return { ok: false, reason: "global", row };
    }
    return { ok: true, row, cost };
}

/**
 * `reserve`（via: server）で先に取っておいた1回を使う。あれば true（回数と推定金額はもう取ってある）。
 * 無ければ false で、呼ぶ側が `reserveUse` で自分で取る
 */
export async function takeHeld(uid: string, kind: AiKind, now: number): Promise<boolean> {
    try {
        await ddb.send(new UpdateCommand({
            TableName: PHOTOS_TABLE, Key: { id: aiUseKey(uid, jstMonth(now)) },
            UpdateExpression: "SET #h = #h - :one",
            ConditionExpression: "#h > :zero",
            ExpressionAttributeNames: { "#h": heldField(kind, now) },
            ExpressionAttributeValues: { ":zero": 0, ":one": 1 },
        }));
        return true;
    } catch (e) {
        if (isCcf(e)) return false;
        throw e;
    }
}

/** 1人の行の取った1回を戻す（回数と、先に取った推定金額） */
async function releaseUser(uid: string, kind: AiKind, now: number, cost: number, held: boolean): Promise<void> {
    const names: Record<string, string> = { "#m": monthField(kind), "#d": dayField(kind, now) };
    const values: Record<string, unknown> = { ":zero": 0, ":one": 1 };
    const sets = ["#m = #m - :one", "#d = #d - :one"];
    if (cost > 0) {
        names["#c"] = COST;
        values[":cost"] = cost;
        sets.push("#c = #c - :cost");
    }
    if (held) {
        names["#h"] = heldField(kind, now);
        sets.push("#h = #h - :one");
    }
    try {
        await ddb.send(new UpdateCommand({
            TableName: PHOTOS_TABLE, Key: { id: aiUseKey(uid, jstMonth(now)) },
            UpdateExpression: `SET ${sets.join(", ")}`,
            ConditionExpression: "#m > :zero AND #d > :zero",
            ExpressionAttributeNames: names, ExpressionAttributeValues: values,
        }));
    } catch (e) {
        console.error("aiQuota: 回数を戻せませんでした", (e as Error)?.name);
    }
}

/**
 * 取った1回を戻す。**AI を呼ぶ前に断った回と、AI が答えなかった回（502）だけ**。
 * AI を呼んだ回は、断っても読み取れなくても戻さない（戻すと断られる頼みの繰り返しで日と月の上限が効かず、
 * 全体の1日分を1人で使い切れる。2026-11-20 確かめ役の指摘）。戻せなくても答えは変えない
 */
export async function releaseUse(uid: string, kind: AiKind, now: number, reservedCost: number): Promise<void> {
    await releaseUser(uid, kind, now, reservedCost, false);
    if (reservedCost > 0) await adjustGlobal(kind, -reservedCost, 0, now, false);
}

/**
 * 呼んだあと、先に取った推定金額を実際の額に直す（1人と全体）。全体の日の記録も足す。
 * 実際の額が先取りを越えたときは、まず止めの条件つきで足す。条件に合わなければ（止めを越える）、それでも実際の額は残す
 * ——数を小さく見せると止めが遅れるので。越えた行は次の回の `reserveUse` の条件で止まる
 */
export async function settleUse(uid: string, kind: AiKind, now: number, reservedCost: number, actual: number): Promise<void> {
    const delta = actual - reservedCost;
    if (delta !== 0) {
        await addCost({ id: aiUseKey(uid, jstMonth(now)) }, delta, delta > 0 ? userMonthCap() : null, now, "1人");
    }
    await adjustGlobal(kind, delta, actual, now, true);
}

/**
 * 金額を足す。`cap` があれば「足したあとも合計が cap 以下」の条件で足し、越えるなら条件なしで足して記録に残す。cap の中で足せたら true。
 * `global` を渡すと全体の月の行として、使い道の内訳（`globalSets`）も一緒に動かす
 */
async function addCost(key: { id: string }, delta: number, cap: number | null, now: number, label: string, global?: AiKind): Promise<boolean> {
    const { sets, names } = global ? globalSets(global) : { sets: ["#c = if_not_exists(#c, :zero) + :d", "#u = :now"], names: { "#c": COST, "#u": "updatedAt" } };
    const base = {
        TableName: PHOTOS_TABLE, Key: key,
        UpdateExpression: `SET ${sets.join(", ")}`,
        ExpressionAttributeNames: names,
    };
    const values = { ":zero": 0, ":d": delta, ":now": new Date(now).toISOString() };
    try {
        if (cap !== null) {
            try {
                await ddb.send(new UpdateCommand({
                    ...base, ConditionExpression: "attribute_not_exists(#c) OR #c <= :room",
                    ExpressionAttributeValues: { ...values, ":room": cap - delta },
                }));
                return true;
            } catch (e) {
                if (!isCcf(e)) throw e;
                console.warn(`aiQuota: ${label}の止めを越えました（次の回から止まります）`);
            }
        }
        await ddb.send(new UpdateCommand({ ...base, ExpressionAttributeValues: values }));
        return cap === null;
    } catch (e) {
        console.error(`aiQuota: ${label}の金額を直せませんでした`, (e as Error)?.name);
        return false;
    }
}

async function adjustGlobal(kind: AiKind, delta: number, actual: number, now: number, called: boolean): Promise<void> {
    if (delta !== 0) {
        await addCost({ id: aiUseAllMonthKey(jstMonth(now)) }, delta, delta > 0 ? globalMonthCap() : null, now, "全体", kind);
    }
    if (!called) return;
    try {
        await ddb.send(new UpdateCommand({
            TableName: PHOTOS_TABLE, Key: { id: aiUseAllDayKey(jstDate(now)) },
            UpdateExpression: "SET #c = if_not_exists(#c, :zero) + :a, #n = if_not_exists(#n, :zero) + :one, #u = :now",
            ExpressionAttributeNames: { "#c": COST, "#n": "calls", "#u": "updatedAt" },
            ExpressionAttributeValues: { ":zero": 0, ":a": actual, ":one": 1, ":now": new Date(now).toISOString() },
        }));
    } catch (e) {
        console.error("aiQuota: 全体の日の記録を足せませんでした", (e as Error)?.name);
    }
}
