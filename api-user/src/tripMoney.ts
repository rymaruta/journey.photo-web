import type { APIGatewayProxyHandlerV2WithJWTAuthorizer } from "aws-lambda";
import { randomBytes } from "node:crypto";
import { GetCommand } from "@aws-sdk/lib-dynamodb";
import { ddb, PHOTOS_TABLE } from "./dynamodb";
import { getUserId, jsonError, json, NO_STORE, parseJsonObject } from "./http";
import { assertLiveCaller } from "./liveCaller";
import { rejectBlockedText } from "./contentFilter";
import { sanitizeText } from "./sanitize";
import { isUserId } from "./userId";
import { UserListError, updateUserRow, readUserRows } from "./userList";
import { peerInfos } from "./dm";
import {
    isPlanId, isStoredTripPlan, isTripMember, memberIdsOf, readSharedTrip, tripMoneyKey, tripsId,
} from "./tripPlans";

/**
 * 旅行プランのお金のメモ（何に、いくら、誰が払ったか）。
 *
 * 合計、1人あたり、精算の案（「ken.photo からあなたへ 14,667円」）は画面が計算する。サーバーは書いた項目と、
 * 今の仲間の名前だけを返す。🔴 **お金は動かさない。** 支払いの仕組みとはつながない（メモだけ）。
 *
 * ## 置き場は、プランとは別の1行（`tripmoney#<planId>`）
 *
 * プランの行には入れない。理由は2つ:
 *   - 共有していないプランは `trips#<uid>` の1行に、その人のプランが全部まとめて入っている。そこに足すと、
 *     メモを1件足すたびに全部のプランを書き直すことになり、行の予算（`TRIPS_BUDGET_BYTES`）も食う
 *   - 共有したプラン（`trip#<planId>`）は、日程を直す画面が `rev` を送って丸ごと書く。メモの書き込みも同じ行の
 *     `rev` を進めるので、メモを足しただけで、日程を直している仲間に「ほかの仲間が変えました」の 409 が出てしまう
 *
 * 鍵は planId なので、共有していないプランを後から共有しても、同じメモがそのまま仲間に見える（移す処理は要らない）。
 * 書き込みは `updateUserRow`（`rev` の CAS。ぶつかったら読み直してやり直す）で、同時に足しても項目は消えない。
 * 🔴 `userId` の欄は持たせない（`userId-createdAt-index` に載る。`tripChat.ts` と同じ）。
 *
 * ## 誰が使えるか
 *
 * プランを読める人と同じ（`planAccess`）。共有したプランは仲間（`memberIds`）、共有していないプランは持ち主だけ。
 * 仲間なら、だれの項目でも足す、直す、消すができる（旅の仲間で一緒に付けるメモなので）。
 * 仲間でない人には、プランが在るかどうかも教えない（404）。
 *
 * ブロックの間柄の扱いは、プランの日程と同じ（仲間の一覧も項目もそのまま返す）。日程の画面も仲間全員を出しているので、
 * メモだけ隠すと合計と精算が合わなくなる。
 *
 * ## 抜けた人、退会した人
 *
 * 項目は消さない（払ったことは残る）。`paidBy` が今の仲間に居ない項目もそのまま返し、画面が「抜けた人」と出す。
 * プランが消えるとき（持ち主が消す、最後の1人が抜ける、退会）は、この行も一緒に消す（`tripPlans.ts` の
 * `deleteSharedTripRows`、`deleteTrip`、`purgeOwnTripMoney`）。
 *
 * ## 知らせは送らない
 *
 * メモを直しても、仲間にプッシュも会話の通も出さない（決めたこと）。
 */

/** 1つのプランに書ける項目の数。**超えたら断る**（古い方を黙って落とさない。利用者が書いた中身なので） */
export const TRIP_EXPENSES_MAX = 100;
/** 項目名の長さ（前後の空白を落としたあとの、JavaScript の文字数＝UTF-16 の数） */
export const TRIP_EXPENSE_TITLE_MAX = 40;
/** 1項目の金額の上限（円）。旅の費用として十分に大きく、打ち間違いの桁あふれは止める */
export const TRIP_EXPENSE_AMOUNT_MAX = 10_000_000;
/** いまは円だけ。行に持たせておき、ほかの通貨を足すときに広げる */
export const TRIP_MONEY_CURRENCY = "JPY";

export type TripExpense = {
    id: string;
    title: string;
    amount: number;
    paidBy: string;
    createdBy: string;
    createdAt: string;
};

/** 項目の ID の形（サーバーが作る8文字） */
export const isExpenseId = (v: unknown): v is string => typeof v === "string" && /^[A-Za-z0-9_-]{8}$/.test(v);
const newExpenseId = () => randomBytes(6).toString("base64url");

function isStoredExpense(x: unknown): x is TripExpense {
    const e = x as Partial<TripExpense> | null;
    return !!e && isExpenseId(e.id) && typeof e.title === "string" && typeof e.amount === "number"
        && typeof e.paidBy === "string" && typeof e.createdBy === "string" && typeof e.createdAt === "string";
}

export const expensesOf = (row: Record<string, unknown> | undefined): TripExpense[] =>
    Array.isArray(row?.items) ? (row!.items as unknown[]).filter(isStoredExpense) : [];

/**
 * そのプランを読めるか。読めるなら今の仲間の ID を返す（読めなければ null）。
 *
 * 決め方はプランの読む口と同じ: 共有の行（`trip#<planId>`）が在れば `memberIds` だけで決め、
 * 無ければ本人のプランの一覧（`trips#<uid>`）に在るか（`updateTrip` と同じ順）。
 * 共有の行が在るのに仲間でない人は、本人の一覧を見に行かない（メモの行は共有の仲間のもの）
 */
export async function planAccess(uid: string, planId: string): Promise<string[] | null> {
    if (!isPlanId(planId)) return null;
    const shared = await readSharedTrip(planId, true);
    if (shared) return isTripMember(shared, uid) ? memberIdsOf(shared) : null;
    const own = await readUserRows(tripsId(uid), isStoredTripPlan, `trips#${uid}`, true);
    return own.some((p) => p.planId === planId) ? [uid] : null;
}

// 本人向けの答え。共有キャッシュに載せない
const notFound = () => jsonError(404, "プランが見つかりません", "notFound");
const errName = (e: unknown) => (e as { name?: string })?.name ?? "Error";

/** 書いた項目、今の仲間とその名前。一覧の口と、書いたあとの答えで同じ形 */
async function moneyBody(items: TripExpense[], memberIds: string[]) {
    const names = await peerInfos(memberIds);
    return {
        currency: TRIP_MONEY_CURRENCY,
        items,
        members: memberIds.map((userId) => ({ userId, name: names.get(userId)?.name ?? "名前未設定さん" })),
    };
}

async function readExpenses(planId: string): Promise<TripExpense[]> {
    const res = await ddb.send(new GetCommand({ TableName: PHOTOS_TABLE, Key: { id: tripMoneyKey(planId) }, ConsistentRead: true }));
    return expensesOf(res.Item as Record<string, unknown> | undefined);
}

/** 入力の誤り（400）。`code` は画面が言い分けに使う */
class BadInput extends Error {
    constructor(readonly code: string, message: string) { super(message); }
}

function parseTitle(v: unknown): string {
    // 上限で切らずに断る（切ると、利用者が打った名前が黙って変わる）
    const t = sanitizeText(v, Number.MAX_SAFE_INTEGER);
    if (!t) throw new BadInput("badTitle", "項目の名前を入力してください");
    if (t.length > TRIP_EXPENSE_TITLE_MAX) throw new BadInput("badTitle", `項目の名前は${TRIP_EXPENSE_TITLE_MAX}文字までです`);
    return t;
}

function parseAmount(v: unknown): number {
    if (typeof v !== "number" || !Number.isInteger(v) || v < 1 || v > TRIP_EXPENSE_AMOUNT_MAX) {
        throw new BadInput("badAmount", `金額は1円から${TRIP_EXPENSE_AMOUNT_MAX.toLocaleString("ja-JP")}円までの整数で入力してください`);
    }
    return v;
}

function parsePaidBy(v: unknown, members: readonly string[]): string {
    if (typeof v !== "string" || !isUserId(v) || !members.includes(v)) {
        throw new BadInput("badPaidBy", "払った人はプランの仲間から選んでください");
    }
    return v;
}

/** 書き込みの結果 */
type MoneyWrite = { kind: "ok"; items: TripExpense[] } | { kind: "missing" } | { kind: "limit" };

/** メモの行を書き換える（`rev` の CAS。ぶつかったら読み直して `mutate` をやり直す） */
async function writeExpenses(
    planId: string,
    mutate: (items: TripExpense[]) => TripExpense[] | "missing" | "limit" | null,
): Promise<MoneyWrite> {
    let out: MoneyWrite = { kind: "ok", items: [] };
    await updateUserRow(tripMoneyKey(planId), planId, (row) => {
        const items = expensesOf(row);
        const next = mutate(items);
        // やり直しのたびに置き直す（前の試行の結果を残さない）
        if (next === "missing" || next === "limit") { out = { kind: next }; return null; }
        out = { kind: "ok", items: next ?? items };
        return next === null ? null : { planId, currency: TRIP_MONEY_CURRENCY, items: next };
    });
    return out;
}

/** GET /user/trips/{planId}/expenses */
async function list(me: string, planId: string) {
    const members = await planAccess(me, planId);
    if (!members) return notFound();
    return json(200, await moneyBody(await readExpenses(planId), members), NO_STORE);
}

/** POST /user/trips/{planId}/expenses — 本文 `{ title, amount, paidBy? }`。`paidBy` を省くと自分 */
async function add(me: string, planId: string, body: Record<string, unknown>) {
    const members = await planAccess(me, planId);
    if (!members) return notFound();
    const rejected = rejectBlockedText(body.title);
    if (rejected) return rejected;
    const item: TripExpense = {
        id: newExpenseId(),
        title: parseTitle(body.title),
        amount: parseAmount(body.amount),
        paidBy: body.paidBy === undefined || body.paidBy === null ? me : parsePaidBy(body.paidBy, members),
        createdBy: me,
        createdAt: new Date().toISOString(),
    };
    const r = await writeExpenses(planId, (items) => (items.length >= TRIP_EXPENSES_MAX ? "limit" : [...items, item]));
    return written(r, members);
}

/** PUT /user/trips/{planId}/expenses/{expenseId} — 送った欄だけ直す（`title`・`amount`・`paidBy`） */
async function edit(me: string, planId: string, expenseId: string | undefined, body: Record<string, unknown>) {
    const members = await planAccess(me, planId);
    if (!members) return notFound();
    if (!isExpenseId(expenseId)) return jsonError(404, "項目が見つかりません", "expenseNotFound");
    const rejected = rejectBlockedText(body.title);
    if (rejected) return rejected;
    const patch: Partial<TripExpense> = {
        ...("title" in body ? { title: parseTitle(body.title) } : {}),
        ...("amount" in body ? { amount: parseAmount(body.amount) } : {}),
        // 直すときに選べるのは今の仲間だけ。送らなければ、抜けた人の項目でもそのまま残す
        ...("paidBy" in body ? { paidBy: parsePaidBy(body.paidBy, members) } : {}),
    };
    if (Object.keys(patch).length === 0) throw new BadInput("noChange", "直す項目がありません");
    const r = await writeExpenses(planId, (items) => {
        const i = items.findIndex((x) => x.id === expenseId);
        if (i < 0) return "missing";
        const next = [...items];
        next[i] = { ...items[i], ...patch };
        return next;
    });
    return written(r, members);
}

/** DELETE /user/trips/{planId}/expenses/{expenseId} — 消す（もう無くても 200。押し直しで困らない） */
async function remove(me: string, planId: string, expenseId: string | undefined) {
    const members = await planAccess(me, planId);
    if (!members) return notFound();
    const r = await writeExpenses(planId, (items) => {
        const next = items.filter((x) => x.id !== expenseId);
        return next.length === items.length ? null : next;
    });
    return written(r, members);
}

async function written(r: MoneyWrite, members: string[]) {
    if (r.kind === "missing") return jsonError(404, "項目が見つかりません", "expenseNotFound");
    if (r.kind === "limit") return jsonError(403, `お金のメモは1つのプランに${TRIP_EXPENSES_MAX}件までです`, "limit");
    return json(200, await moneyBody(r.items, members), NO_STORE);
}

/**
 * 口は4つ、関数は1つ（道は `event.routeKey` で分ける。`tripShare.ts` と同じ形で、スタックの部品を増やさない）。
 * 書く道は入口で退会を確かめる（`assertLiveCaller`）
 */
export const handler: APIGatewayProxyHandlerV2WithJWTAuthorizer = async (event) => {
    const me = getUserId(event);
    if (!me) return jsonError(401, "認証が必要です");
    const route = event.routeKey;
    const planId = event.pathParameters?.planId ?? "";
    const expenseId = event.pathParameters?.expenseId;
    try {
        if (!isPlanId(planId)) return notFound();
        if (route === "GET /user/trips/{planId}/expenses") return await list(me, planId);
        const gone = await assertLiveCaller(me);
        if (gone) return gone;
        const body = parseJsonObject(event.body);
        if (!body) return jsonError(400, "不正なリクエスト");
        if (route === "POST /user/trips/{planId}/expenses") return await add(me, planId, body);
        if (route === "PUT /user/trips/{planId}/expenses/{expenseId}") return await edit(me, planId, expenseId, body);
        if (route === "DELETE /user/trips/{planId}/expenses/{expenseId}") return await remove(me, planId, expenseId);
        return jsonError(404, "見つかりません");
    } catch (e) {
        if (e instanceof BadInput) return jsonError(400, e.message, e.code);
        if (e instanceof UserListError) return jsonError(503, "混み合っています。もう一度お試しください");
        console.error(`tripMoney ${route} error:`, errName(e));
        return jsonError(500, "うまくいきませんでした。もう一度お試しください");
    }
};
