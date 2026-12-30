import { UpdateCommand } from "@aws-sdk/lib-dynamodb";
import { ddb, PHOTOS_TABLE } from "./dynamodb";
import { errName } from "./writeResult";
import { jstDate } from "./tripAiKeys";
import { cutChars } from "./textClean";
import type { ReportKind } from "./reportNotice";

/**
 * **通報の日ごとの索引**（管理画面の「通報」・2026-12-18。`adminInbox.ts` が読む）。
 *
 * 通報の本体の行（`report#…`）は、写真・人・返信・DM などで形が違い、通報した人の識別子（`reporterId`）や
 * 会話の写し（`messages`）を持つ。しかも日付の索引が無いので、運営が新しい順に読むには表の Scan しかなかった。
 * そこで、通報を**初めて受けた**ときに、意見箱の `feedbackday#` と同じ形の「その日の1行」へ、**運営が読むのに要る最小の写し**を足す。
 *
 *     reportday#<JST の日付>   その日に受けた通報の列（新しい表・GSI・欄の型は作らない。写真テーブルに行の種類を1つ足すだけ）
 *         day                  日付
 *         items                [{ kind, reason, targetId, createdAt, note? }]（受けた順。読むときは新しい順にひっくり返す）
 *         ttl                  消える時刻（epoch 秒。受けた日の 90 日後。下の 2026-12-18 判断）
 *
 * 🔴 **持たないもの**: 通報した人の識別子・メール、会話の写し、プロフィールの写し。`kind` は `ReportKind`、`reason` は決まった語、
 * `targetId` は通報された物（写真の id、人・返信・答え・DM・会話は書いた人の id、通を選ばないグループの通報はグループの id）。
 * 補足（`note`）は利用者が書いた文で、**データとして短く切って写す**（字の単位で切る。切ったかどうかの印は持たない。読む側はそのまま返す）。
 *
 * ## 2026-12-18 判断
 * - **索引は作るが、本体の行は変えない。** 本体の行（`report#…`）に TTL は付けない（誤報や再審査の証拠として今までどおり残る）。
 *   索引の行だけが 90 日で消える形にした
 * - **`ttl` の欄は書くが、photos 表の TTL は有効になっていない**（`spotWants.ts` の 2026-11-11 の注記。`describe-time-to-live` で DISABLED）。
 *   有効にするのは DB の変更で owner の承認が要る。**有効になるまで、行は消えない**。読む側（`adminInbox.ts`）は 90 日より前を引かないので、
 *   画面から見える範囲は 90 日のままになる。物理的に消す日の掃除の関数は、費用が増えるので作らない
 * - **1日の上限 `REPORT_DAY_MAX`**。1行の大きさ（DynamoDB は 1 項目 400KB まで）と、荒らしで1行が膨らむのを防ぐ。
 *   上限を越えた通報は索引に載らない（本体の行とメールは今までどおり。ログに `report_day_full` を1行出す）
 * - **書けなくても通報は失敗にしない**（`recordReportDay` は投げない）。メールの知らせとは別に試す
 */

/** 1日に索引へ載せる通報の件数の上限。1件は最大で約 0.8KB（補足 200 字）なので、満杯でも約 160KB */
export const REPORT_DAY_MAX = 200;
/** 索引の行が消えるまでの日数 */
export const REPORT_DAY_KEEP_DAYS = 90;
/** 索引に写す補足の字数の上限（書く側が切る。読む側はそのまま返す） */
export const REPORT_DAY_NOTE_MAX = 200;

export const reportDayKey = (day: string) => `reportday#${day}`;

export type ReportDayItem = {
    kind: ReportKind;
    reason: string;
    targetId: string;
    createdAt: string;
    note?: string;
};

/** 通報を日の索引へ足す。**投げない**（書けなくても通報そのものは成功にする）。足せたら true */
export async function recordReportDay(entry: { kind: ReportKind; reason: string; targetId: string; note?: unknown }, now = Date.now()): Promise<boolean> {
    const note = typeof entry.note === "string" && entry.note ? cutChars(entry.note, REPORT_DAY_NOTE_MAX).text : undefined;
    const item: ReportDayItem = {
        kind: entry.kind,
        reason: entry.reason,
        targetId: entry.targetId,
        createdAt: new Date(now).toISOString(),
        ...(note ? { note } : {}),
    };
    try {
        await ddb.send(new UpdateCommand({
            TableName: PHOTOS_TABLE,
            Key: { id: reportDayKey(jstDate(now)) },
            UpdateExpression: "SET #d = :day, #ttl = :ttl, #i = list_append(if_not_exists(#i, :empty), :one)",
            ConditionExpression: "attribute_not_exists(#i) OR size(#i) < :max",
            ExpressionAttributeNames: { "#d": "day", "#ttl": "ttl", "#i": "items" },
            ExpressionAttributeValues: {
                ":day": jstDate(now),
                ":ttl": Math.floor(now / 1000) + REPORT_DAY_KEEP_DAYS * 86_400,
                ":empty": [],
                ":one": [item],
                ":max": REPORT_DAY_MAX,
            },
        }));
        return true;
    } catch (e) {
        const name = errName(e) ?? "";
        // 満杯は想定の内。それ以外も、通報は失敗にせず名前だけ残す（エラーの文には ARN が入ることがある）
        if (name === "ConditionalCheckFailedException") console.warn(JSON.stringify({ metric: "report_day_full" }));
        else console.warn("report day index failed:", name);
        return false;
    }
}
