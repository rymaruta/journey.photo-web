import { GetCommand } from "@aws-sdk/lib-dynamodb";
import { ddb, PHOTOS_TABLE } from "./dynamodb";
import { AI_LIMITS, GLOBAL_MONTH_COST_CAP, USER_MONTH_COST_CAP, type AiKind, type AiLimit, type TripAiTier } from "./tripAiConfig";

/**
 * **管理画面の「AI の回数と金額」**（2026-12-21 ひゃんさん「管理画面で設定できること増やしたいな！」「まかせる」「進めていいよ」）。
 * コードに書いてあった回数の上限と費用の止めを、管理者がアプリから変えられるようにする。行が無いときは `tripAiConfig.ts` の値のまま。
 *
 * ## 持ち方（ひゃんさん承認。表と GSI は作らない）
 *
 * photos 表の1行 `config#ai`（`sitehero#web` と同じ形）。`userId` も `src` も持たないので、写真の索引にも一覧にもビルドにも出ない。
 *
 *     limits      { ask: { free: {day, month}, pro: {day, month} }, trip: { 同じ }, photo: { 同じ } }   管理者は Pro と同じ値
 *     userCapYen  1人の月の止め（円）
 *     globalCapYen 全体の月の止め（円）
 *     serverAi    false でサーバーの AI を休ませる（みんな端末の AI で答える。費用 0）
 *     updatedAt / updatedBy
 *
 * ## 🔴 どの口に効くか（2026-12-26 に権限を読んで分かった）
 *
 * いま効くのは**写真から撮影地を探す口だけ**。旅行プランと「AI に頼む」の口（`tripAi.ts`）は `loadAiConfig` を呼ぶが、
 * その役（`serverless.trip-ai.yml` の `TripAiRole`）にこの行を読む権限が無く、いつも既定の値で動いている（前からの不具合）。
 * 直すと保存済みの値がその場で効き始めるので、値を見てから別に直す
 *
 * ## 🔴 決められる範囲（CLAUDE.md「AI の機能には必ず回数の上限を付ける」）
 *
 * - 1人の月の止めは 100円まで、全体の月の止めは 500円まで（AWS の予算の知らせと同じ）。0 にはできない（休ませるのは serverAi）
 * - 回数は 1 以上の整数で、「上限なし」は無い。1日は月より大きくできない
 * - 範囲の外の値は口で断る（400）。保存された行が壊れていたら、その項目だけ既定に戻して読む（止めが外れる側には倒さない）
 */

export const AI_CONFIG_ID = "config#ai";

/** 1人の月の止めの天井（円）。CLAUDE.md の「1人あたり 月に最大100円」 */
export const USER_CAP_MAX_YEN = 100;
/** 全体の月の止めの天井（円）。CLAUDE.md の「アプリ全体 月500円まで」 */
export const GLOBAL_CAP_MAX_YEN = 500;
/** 回数の天井。上限なしの代わりに大きな数を入れる道を閉じる（Pro のサーバーの AI は金額の止めでも止まる） */
export const DAY_MAX = 500;
export const MONTH_MAX = 10_000;

export type SetTier = "free" | "pro";
export type AiConfig = {
    limits: Record<AiKind, Record<SetTier, AiLimit>>;
    userCapYen: number;
    globalCapYen: number;
    serverAi: boolean;
};

const MILLI = 1000;

export const DEFAULT_AI_CONFIG: AiConfig = {
    limits: {
        ask: { free: { ...AI_LIMITS.ask.free }, pro: { ...AI_LIMITS.ask.pro } },
        trip: { free: { ...AI_LIMITS.trip.free }, pro: { ...AI_LIMITS.trip.pro } },
        photo: { free: { ...AI_LIMITS.photo.free }, pro: { ...AI_LIMITS.photo.pro } },
    },
    userCapYen: USER_MONTH_COST_CAP / MILLI,
    globalCapYen: GLOBAL_MONTH_COST_CAP / MILLI,
    serverAi: true,
};

const KINDS: AiKind[] = ["ask", "trip", "photo"];
const TIERS: SetTier[] = ["free", "pro"];

const isInt = (v: unknown, min: number, max: number): v is number =>
    typeof v === "number" && Number.isInteger(v) && v >= min && v <= max;

/** 1つの回数の組が正しいか（1以上の整数、天井以下、1日 ≦ 月） */
export function limitOk(v: unknown): v is AiLimit {
    if (!v || typeof v !== "object") return false;
    const { day, month } = v as Record<string, unknown>;
    return isInt(day, 1, DAY_MAX) && isInt(month, 1, MONTH_MAX) && day <= month;
}

export const userCapOk = (v: unknown): v is number => isInt(v, 1, USER_CAP_MAX_YEN);
export const globalCapOk = (v: unknown): v is number => isInt(v, 1, GLOBAL_CAP_MAX_YEN);

/**
 * 送られた本文を設定に読む。どれか1つでも範囲の外なら、何を直せばよいかの文を返す（全部か何もしないか）。
 * 写真の上限（`limits.photo`・2026-12-26 に足した）だけは、無ければ `keep`（いまの設定）のまま残す
 * ——前の版のアプリの管理画面は送ってこないので、保存できなくなったり、変えた値が消えたりしないように
 */
export function parseAiConfig(raw: Record<string, unknown>, keep: AiConfig = DEFAULT_AI_CONFIG): { ok: true; config: AiConfig } | { ok: false; error: string } {
    const limits = raw.limits as Record<string, unknown> | undefined;
    if (!limits || typeof limits !== "object") return { ok: false, error: "回数の上限がありません" };
    const out = { ask: {}, trip: {}, photo: {} } as AiConfig["limits"];
    for (const kind of KINDS) {
        if (kind === "photo" && limits.photo === undefined) {
            out.photo = { free: { ...keep.limits.photo.free }, pro: { ...keep.limits.photo.pro } };
            continue;
        }
        const byTier = limits[kind] as Record<string, unknown> | undefined;
        for (const tier of TIERS) {
            const v = byTier?.[tier];
            if (!limitOk(v)) return { ok: false, error: `回数は1から、1日は${DAY_MAX}回まで、月は${MONTH_MAX}回までで、1日は月より多くできません` };
            out[kind][tier] = { day: v.day, month: v.month };
        }
    }
    if (!userCapOk(raw.userCapYen)) return { ok: false, error: `1人の月の金額は1円から${USER_CAP_MAX_YEN}円までです` };
    if (!globalCapOk(raw.globalCapYen)) return { ok: false, error: `全体の月の金額は1円から${GLOBAL_CAP_MAX_YEN}円までです` };
    if (typeof raw.serverAi !== "boolean") return { ok: false, error: "サーバーの AI を使うかどうかがありません" };
    return { ok: true, config: { limits: out, userCapYen: raw.userCapYen, globalCapYen: raw.globalCapYen, serverAi: raw.serverAi } };
}

/** 保存された行を読む。壊れた項目はその項目だけ既定に戻す（範囲の外の値で止めを外さない） */
export function readStoredConfig(row: Record<string, unknown> | null | undefined): AiConfig {
    if (!row) return DEFAULT_AI_CONFIG;
    const stored = (row.limits ?? {}) as Record<string, Record<string, unknown> | undefined>;
    const limits = { ask: {}, trip: {}, photo: {} } as AiConfig["limits"];
    for (const kind of KINDS) {
        for (const tier of TIERS) {
            const v = stored[kind]?.[tier];
            limits[kind][tier] = limitOk(v) ? { day: v.day, month: v.month } : { ...DEFAULT_AI_CONFIG.limits[kind][tier] };
        }
    }
    return {
        limits,
        userCapYen: userCapOk(row.userCapYen) ? row.userCapYen : DEFAULT_AI_CONFIG.userCapYen,
        globalCapYen: globalCapOk(row.globalCapYen) ? row.globalCapYen : DEFAULT_AI_CONFIG.globalCapYen,
        // 読めない値は「使う」に倒す（既定と同じ）。休ませるのは false と書いたときだけ
        serverAi: row.serverAi !== false,
    };
}

// ── いま効いている設定（Lambda の中で1分だけ覚える）──────────────────────────────

/** 覚えておく時間。管理者が変えてから、ほかの Lambda に効くまで最大でこの時間 */
export const CACHE_MS = 60_000;

let current: AiConfig = DEFAULT_AI_CONFIG;
let loadedAt = 0;

/**
 * 行を読み直す（1分以内に読んだならそのまま）。読めなかったら前の値のまま続ける（AI の口を止めない）。
 * `force`（管理画面の口）のときだけは投げる——既定の値を「今の設定」として見せたり、保存で上書きしたりしないように
 */
export async function loadAiConfig(now: number = Date.now(), force = false): Promise<AiConfig> {
    if (!force && loadedAt > 0 && now - loadedAt < CACHE_MS) return current;
    try {
        const res = await ddb.send(new GetCommand({ TableName: PHOTOS_TABLE, Key: { id: AI_CONFIG_ID } }));
        current = readStoredConfig(res?.Item as Record<string, unknown> | undefined);
        loadedAt = now;
    } catch (e) {
        if (force) throw e;
        console.error("aiConfig: 設定を読めませんでした（前の値で続けます）", (e as Error)?.name);
    }
    return current;
}

/** 管理者が保存したあと、同じ Lambda ではすぐ効かせる */
export function setCurrentAiConfig(config: AiConfig, now: number = Date.now()): void {
    current = config;
    loadedAt = now;
}

/** 試験用: 既定に戻す */
export function resetAiConfigForTest(): void {
    current = DEFAULT_AI_CONFIG;
    loadedAt = 0;
}

/** いまの回数の上限（管理者は Pro と同じ） */
export const limitOf = (kind: AiKind, tier: TripAiTier): AiLimit => current.limits[kind][tier === "free" ? "free" : "pro"];
/** いまの1人の月の止め（1/1000 円） */
export const userMonthCap = (): number => current.userCapYen * MILLI;
/** いまの全体の月の止め（1/1000 円） */
export const globalMonthCap = (): number => current.globalCapYen * MILLI;
/** いまサーバーの AI を使ってよいか */
export const serverAiOn = (): boolean => current.serverAi;
