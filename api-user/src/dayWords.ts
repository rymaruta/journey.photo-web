import type { APIGatewayProxyHandlerV2WithJWTAuthorizer } from "aws-lambda";
import { ddb, PHOTOS_TABLE } from "./dynamodb";
import { GetCommand } from "@aws-sdk/lib-dynamodb";
import { getUserId, jsonError, json, NO_STORE, parseJsonObject, BAD_REQUEST_MESSAGE } from "./http";
import { updateUserRow, UserListError } from "./userList";
import { assertLiveCaller } from "./liveCaller";

/**
 * 旅の一冊の「その日のことば」（デザインの頁24 案4・2026-12-16 owner「全部！」でデータの形の変更も承認）。
 *
 * 旅の一冊の日の段（DAY 1 09.12）の下に、本人が残す2〜3行の文。下書きは端末の AI（費用0）が書き、
 * 本人が直して残す。**サーバーは AI を呼ばない。** ここは残した文を持つだけ。
 *
 * ## 行は `daywords#<uid>` の1行
 *
 * 欄 `words` に「日付（YYYY-MM-DD、その旅の時間帯の暦の日）→ 文」を持つ。旅の一冊は写真から組み立てるので
 * 旅そのものの行は無く、同じ日の写真はどの旅でも同じ日なので、**日付だけで決まる**。
 * 新しい表、GSI、TTL は作らない（写真の表の1行。`spots#<uid>` と同じ置き方）。
 *
 * ## 本人だけが読める
 *
 * 行 ID は **JWT の `sub` からしか作らない**。パスにもクエリにも本文にも「誰の文か」を受け取る口を持たない。
 * 一冊をほかの人に見せても、ことばは出さない（下書きを含む日記に近いものなので、公開は別に決める）。
 *
 * ## 大きさ
 *
 * 1日 `DAY_WORDS_MAX_CHARS` 字まで、`DAY_WORDS_MAX_DAYS` 日まで（最大でおよそ 240KB。1行の上限 400KB の内）。
 * 日数が上限に達したら、**古い日を黙って落とさずに断る**（本人の書いた文を消さない）。
 */

export const dayWordsId = (uid: string) => `daywords#${uid}`;

/** 1日の文の上限（字。絵文字も1字に数える） */
export const DAY_WORDS_MAX_CHARS = 200;
/** 残せる日数の上限 */
export const DAY_WORDS_MAX_DAYS = 400;

/** 日付の形（YYYY-MM-DD）で、暦にある日か */
export function isDayKey(x: string): boolean {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(x);
    if (!m) return false;
    const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
    if (y < 1900 || y > 2200) return false;
    const date = new Date(Date.UTC(y, mo - 1, d));
    return date.getUTCFullYear() === y && date.getUTCMonth() === mo - 1 && date.getUTCDate() === d;
}

/**
 * 受け取った文を整える。改行は2つまで続けてよい、ほかの制御文字は落とし、前後の空白を取る。
 * 長すぎるときは `null`（切らずに断る。切ると本人の文が黙って欠ける）
 */
export function cleanDayText(raw: string): string | null {
    const text = raw
        .replace(/\r\n?/g, "\n")
        // 改行とタブ以外の制御文字、書式の制御（向きの上書きなど）を落とす
        .replace(/[\u0000-\u0008\u000B-\u001F\u007F‎‏‪-‮⁦-⁩]/g, "")
        .replace(/\t/g, " ")
        .replace(/\n{3,}/g, "\n\n")
        .trim();
    if (Array.from(text).length > DAY_WORDS_MAX_CHARS) return null;
    return text;
}

/** 行から読んでよい形だけを取り出す（形の違う値は落とす） */
export function readWords(item: Record<string, unknown> | undefined): Record<string, string> {
    const raw = item?.words;
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
    const out: Record<string, string> = {};
    for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
        if (isDayKey(k) && typeof v === "string" && v.length > 0) out[k] = v;
    }
    return out;
}

/** 書き込みで断る理由（`updateUserRow` の mutate から投げて、口で応答に直す） */
class DayWordsFull extends Error {}

/**
 * 1日分を書く（空なら消す）。書いたあとの全部の文を返す。
 * 上限の日数に達していて、まだ無い日を足すときは `DayWordsFull` を投げる
 */
export async function writeDayWords(uid: string, day: string, text: string): Promise<Record<string, string>> {
    let after: Record<string, string> = {};
    await updateUserRow(dayWordsId(uid), uid, (item) => {
        const words = readWords(item);
        if (text.length === 0) {
            if (!(day in words)) { after = words; return null; }
            delete words[day];
        } else {
            if (words[day] === text) { after = words; return null; }
            if (!(day in words) && Object.keys(words).length >= DAY_WORDS_MAX_DAYS) throw new DayWordsFull();
            words[day] = text;
        }
        after = words;
        return { words };
    });
    return after;
}

/**
 * 口は2つ、関数は1つ（道は `event.routeKey` で分ける。`tripMoney.ts` と同じ形で、スタックの部品を増やさない）。
 *
 * - `GET /user/day-words` — 自分のことばを全部（`{ words: { "2026-09-12": "…" } }`）
 * - `PUT /user/day-words/{day}` — 1日分を書く。本文は `{ "text": "…" }`。空なら消す。
 *   応答は書いたあとの全部（`{ words }`）。画面はこれをそのまま映す
 */
export const handler: APIGatewayProxyHandlerV2WithJWTAuthorizer = async (event) => {
    const uid = getUserId(event);
    if (!uid) return jsonError(401, "認証が必要です");

    if (event.routeKey === "GET /user/day-words") {
        try {
            const res = await ddb.send(new GetCommand({ TableName: PHOTOS_TABLE, Key: { id: dayWordsId(uid) } }));
            // 本人だけの答え。共有キャッシュには載せない
            return json(200, { words: readWords(res.Item as Record<string, unknown> | undefined) }, NO_STORE);
        } catch (e) {
            console.error("getDayWords error:", e);
            return jsonError(500, "取得に失敗しました");
        }
    }

    if (event.routeKey === "PUT /user/day-words/{day}") {
        const day = event.pathParameters?.day ?? "";
        if (!isDayKey(day)) return jsonError(400, "日付の指定が不正です");
        // 退会した本人（期限内のトークン）に書かせない
        const gone = await assertLiveCaller(uid);
        if (gone) return gone;
        const body = parseJsonObject(event.body);
        if (!body) return jsonError(400, BAD_REQUEST_MESSAGE);
        if (typeof body.text !== "string") return jsonError(400, "文の指定が不正です");
        const text = cleanDayText(body.text);
        if (text === null) return jsonError(400, `${DAY_WORDS_MAX_CHARS}字までで書いてください`, "too_long");
        try {
            const words = await writeDayWords(uid, day, text);
            return json(200, { words }, NO_STORE);
        } catch (e) {
            if (e instanceof DayWordsFull) {
                return jsonError(409, `残せるのは${DAY_WORDS_MAX_DAYS}日分までです`, "full");
            }
            if (e instanceof UserListError) {
                console.warn(`daywords#${uid} が競合し続けました:`, e);
                return jsonError(503, "混み合っています。もう一度お試しください");
            }
            console.error("putDayWords error:", e);
            return jsonError(500, "保存に失敗しました");
        }
    }

    return jsonError(404, "見つかりません");
};
