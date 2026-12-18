import type { APIGatewayProxyHandlerV2WithJWTAuthorizer } from "aws-lambda";
import { PutCommand, GetCommand } from "@aws-sdk/lib-dynamodb";
import { ddb, PHOTOS_TABLE } from "./dynamodb";
import { requireEnv } from "./env";
import { getUserId, jsonError, json, readJsonBody } from "./http";
import { sanitizeText } from "./sanitize";
import { assertLiveCaller } from "./liveCaller";
import { isUserId } from "./userId";
import { isDeletedProfile } from "./types";
import { notifyReport, type ReportKind } from "./reportNotice";
import { recordReportDay } from "./reportDay";

/**
 * **不適切な投稿の通報。**
 *
 * `block.ts` が「通報（誰かが読んで裁く仕組みが要る。利用者1人の今は
 * 空回りする）」として見送っていたもの。**前提が変わった**——確認済みの
 * 利用者は5人になり、他人の投稿が並ぶ画面ができた。
 * App Store のガイドライン 1.2（利用者が作る中身を扱うアプリ）も、
 * ブロック・問い合わせ先に加えて**通報の口**を求めている。
 *
 * **作りは最小にする。** 通報は「運営が読んで判断する」ためのもので、
 * 自動で何かを消す仕組みは作らない——誤報や嫌がらせで正当な投稿が
 * 消える方が、対応が数日遅れるより悪い。
 */

/** 通報の理由。**画面と同じ一覧**（増やすときは両方） */
export const REPORT_REASONS = [
    "copyright",   // 自分の写真を無断で使われている
    "privacy",     // 写っている人・場所の権利を害している
    "sexual",      // わいせつな内容
    "violence",    // 暴力的・残虐な内容
    "harassment",  // 特定の人への攻撃・いやがらせ
    "spam",        // 広告・勧誘・スパム
    "minor",       // 未成年へのいやな接触・誘い出し（2026-11-09・DM の通報から。画面と同じ並び）
    "other",       // その他
] as const;
export type ReportReason = (typeof REPORT_REASONS)[number];

export function isReportReason(v: unknown): v is ReportReason {
    return typeof v === "string" && (REPORT_REASONS as readonly string[]).includes(v);
}

/** 通報の行のキー。**1人1投稿につき1件**（同じ人が押し直しても増えない） */
export const reportId = (photoId: string, reporterId: string) => `report#${photoId}#${reporterId}`;

/** 補足の説明の上限。長い文章を溜めるところではない */
export const REPORT_NOTE_MAX = 500;

/**
 * 会話の通報の行が指す通の id（DM・グループ・旅行プランの会話）。通を選んだ通報はその通（`messageId`）、
 * 選ばない通報は写した通のうち最新の通。無ければ undefined
 */
export function reportedMessageId(row: Record<string, unknown>): string | undefined {
    if (typeof row.messageId === "string") return row.messageId;
    const messages = Array.isArray(row.messages) ? row.messages as { id?: unknown }[] : [];
    const last = messages.at(-1)?.id;
    return typeof last === "string" ? last : undefined;
}

/**
 * 通報の行を書き、**初めての通報なら**運営の窓口へメールで知らせる（札 journey.photo-ios#850・2026-12-10）。
 * 写真・人・ストーリーの返信・ストーリーの答え・DM・グループ・旅行プランの会話の通報が、みなここを通る。
 *
 * - 行は条件なしで上書きする（押し直しで理由を選び直せる。1人1相手に1件）。上書きの前の行があったら
 *   （`ReturnValues: ALL_OLD`）、**同じ人が同じ相手を押し直しただけなので知らせない**。新しい表・GSI は使わない
 * - 会話の通報（`byMessage: true`）は、前の行と**指す通の id（`reportedMessageId`）が変わったら、もう一度知らせる**
 *   （2026-12-10 判断: 同じ相手の後の別の通の通報を運営が見落とさないように。時間で送り直す形にはせず、通の id で決める。
 *   理由だけを選び直した押し直しは、写真や人の通報と同じく送らない）
 * - 知らせは送れなくても投げない（`notifyReport`）。通報そのものは成功にする
 * - 同じ「初めての通報」のとき、管理画面が読む日の索引にも1件足す（`recordReportDay`。2026-12-18。通報した人の識別子は写さない）。
 *   索引が書けなくても投げず、メールの知らせとは別に試す（片方が落ちてももう片方は送る）
 */
export async function saveReport(
    item: Record<string, unknown> & { id: string; reason: ReportReason },
    notice: { kind: ReportKind; targetId: string; byMessage?: boolean },
): Promise<void> {
    const res = await ddb.send(new PutCommand({ TableName: PHOTOS_TABLE, Item: item, ReturnValues: "ALL_OLD" }));
    const old = res?.Attributes as Record<string, unknown> | undefined;
    if (old && !(notice.byMessage && reportedMessageId(old) !== reportedMessageId(item))) return;
    await recordReportDay({ kind: notice.kind, reason: item.reason, targetId: notice.targetId, note: item.note });
    await notifyReport({ kind: notice.kind, reason: item.reason, targetId: notice.targetId, reportKey: item.id });
}

/**
 * POST /photos/{id}/report
 *
 * **ログインが要る。** 未認証で受けると、誰でも無限に行を作れる
 * ——このテーブルは公開一覧が全表 Scan で端から端まで読むので、
 * 増えるほど全員の表示が遅くなる（`block.ts` が同じ理由で形を見ている）。
 */
export const reportPhoto: APIGatewayProxyHandlerV2WithJWTAuthorizer = async (event) => {
    const me = getUserId(event);
    const photoId = event.pathParameters?.id;
    if (!me || !photoId) return jsonError(400, "不正なリクエスト");
    // 写真以外は触らせない（読み側・削除側・管理API と同じ）
    if (photoId.includes("#")) return jsonError(404, "写真が見つかりません");
    // 退会した本人（期限内のトークン）に書かせない（`liveCaller.ts`）
    const gone = await assertLiveCaller(me);
    if (gone) return gone;

    const parsed = readJsonBody<{ reason?: unknown; note?: unknown }>(event);
    if (!parsed.ok) return parsed.response;
    const body = parsed.body;
    if (!isReportReason(body.reason)) return jsonError(400, "理由を選んでください");

    try {
        // **実在する写真か確かめる。** 見ないと、任意の文字列を写真に
        // 見立てて行を作れる（`block.ts` が形を見ているのと同じ理由）。
        // 非公開・下書きも通す——通報したい相手が直後に隠すことがある。
        //
        // **公開範囲を絞った写真（フォロワーのみ・親しい友達）も、見る人を問わず通す**
        // （2026-10-03 判断）。コメント・いいね・保存は `canViewPhoto` で絞ったが、
        // 通報は絞らない:
        //   - 持ち主が公開範囲を狭めた・先にブロックした直後でも通報できることを優先する
        //     （嫌がらせの写真ほど、通報される前に相手から隠される）
        //   - 「404 か 200 か」で写真の存在を確かめられるのは下書きでも同じで、
        //     限定写真だけ塞いでも守れる量が小さい
        //   - 通報は運営が読むだけで、通報した人に写真の中身は何も返さない
        const photo = await ddb.send(new GetCommand({
            TableName: PHOTOS_TABLE, Key: { id: photoId },
            ProjectionExpression: "id, src, userId, uploadedBy, story",
        }));
        if (!photo.Item?.src) return jsonError(404, "写真が見つかりません");

        const ownerId = (photo.Item.userId ?? photo.Item.uploadedBy) as string | undefined;
        // **自分の投稿は通報できない。** 通す意味が無く、運営の手間だけ増える
        if (ownerId && ownerId === me) return jsonError(400, "自分の投稿は通報できません");

        // 条件は付けない。**同じ人が押し直したら上書き**でよい
        // （理由を選び直したいことがある）。1人1件に保たれ、知らせは初めの1回だけ（`saveReport`）
        await saveReport({
            id: reportId(photoId, me),
            photoId,
            reporterId: me,
            ...(ownerId ? { ownerId } : {}),
            reason: body.reason,
            ...(() => { const n = sanitizeText(body.note, REPORT_NOTE_MAX); return n ? { note: n } : {}; })(),
            ...(photo.Item.story === true ? { story: true } : {}),
            createdAt: new Date().toISOString(),
        }, { kind: "photo", targetId: photoId });

        // **受け付けたことだけ返す。** 「対応しました」とは言わない
        // ——読むのは人で、すぐには終わらない
        return json(200, { success: true });
    } catch (e) {
        console.error("reportPhoto failed:", (e as Error)?.name);
        return jsonError(500, "通報を受け付けられませんでした");
    }
};

/**
 * 人の通報の行のキー。**1人1相手につき1件**（写真の通報と同じ。押し直しは上書き）。
 *
 * 置き場は写真の通報と同じ `report#` の頭（2026-12-07 判断・札 journey.photo-ios#782）。新しい表・GSI は作らない。
 * 写真の通報 `report#<写真ID>#<通報者>`（区切り2つ）・質問の答え `report#<ID>#answer#…` と、
 * 区切りの数と2つ目の語でぶつからない（写真 ID は `#` を含まない）
 */
export const reportUserKey = (targetId: string, reporterId: string) => `report#user#${targetId}#${reporterId}`;

/** 通報の行に写すプロフィールの字の上限（自己紹介・ひとこと）。証拠として読める長さだけ */
export const REPORT_PROFILE_TEXT_MAX = 500;

const USERS_TABLE = requireEnv("USERS_TABLE");

const profileText = (v: unknown) => sanitizeText(v, REPORT_PROFILE_TEXT_MAX);

/**
 * POST /users/{id}/report — 人（プロフィール）を通報する（札 journey.photo-ios#782・2026-12-07）。
 *
 * 前はアプリがメールのアプリを開いていた（人を通報する口が無かった）。写真の通報（`reportPhoto`）と同じ決まりにそろえる:
 *   - **ログインが要る**・退会した本人は書けない（`assertLiveCaller`）
 *   - 理由は同じ許可リスト（`REPORT_REASONS`）、補足は 500 字まで
 *   - **自分は通報できない**（400）
 *   - **ブロックの関係（どちら向きでも）・非公開のアカウントでも受け付ける**。写真の通報が公開範囲を問わないのと
 *     同じ理由——嫌がらせの相手ほど先にブロックや非公開で隠れる。通報した人には相手の中身を何も返さない
 *   - **1日の回数の上限は置かない**（写真の通報にも無い）。行は「1人1相手に1件」で上書きなので、押し直しで増えない
 *   - 受け付けたことだけ返す。自動で何かを消す仕組みは作らない
 *
 * **実在する人か確かめる。** 形（`isUserId`）だけだと、でたらめな UUID ごとに行を作れる。users の行が無い人・
 * 退会した人（墓石）は 404。プロフィールは後から書き換えられるので、**通報の時点の名前・自己紹介・ひとことを
 * 行に写す**（ストーリーの答えの通報が本文を写すのと同じ理由。運営が読む前に消えると通報が成り立たない）
 */
export const reportUser: APIGatewayProxyHandlerV2WithJWTAuthorizer = async (event) => {
    const me = getUserId(event);
    const target = event.pathParameters?.id;
    if (!me || !target) return jsonError(400, "不正なリクエスト");
    // 形を見る（`#` を含む内部の行や、でたらめな文字列を相手に見立てさせない）
    if (!isUserId(target)) return jsonError(404, "ユーザーが見つかりません");
    if (target === me) return jsonError(400, "自分は通報できません");
    // 退会した本人（期限内のトークン）に書かせない（`liveCaller.ts`）
    const gone = await assertLiveCaller(me);
    if (gone) return gone;

    const parsed = readJsonBody<{ reason?: unknown; note?: unknown }>(event);
    if (!parsed.ok) return parsed.response;
    const body = parsed.body;
    if (!isReportReason(body.reason)) return jsonError(400, "理由を選んでください");

    try {
        // 🔴 射影に `deletedAt` を入れる（入れないと墓石を見分けられない・`liveCaller.ts` の注記）
        const res = await ddb.send(new GetCommand({
            TableName: USERS_TABLE,
            Key: { userId: target },
            // 予約語に当たっても壊れないよう、属性名は全部置き換えて渡す（`liveCaller.ts` と同じ）
            ProjectionExpression: "#u, #d, #n, #h, #b, #s",
            ExpressionAttributeNames: {
                "#u": "userId", "#d": "deletedAt", "#n": "displayName", "#h": "username", "#b": "bio", "#s": "statusText",
            },
        }));
        const row = res.Item as Record<string, unknown> | undefined;
        if (!row || isDeletedProfile(row)) return jsonError(404, "ユーザーが見つかりません");

        const note = sanitizeText(body.note, REPORT_NOTE_MAX);
        const name = profileText(row.displayName);
        const username = profileText(row.username);
        const bio = profileText(row.bio);
        const status = profileText(row.statusText);
        // 条件なし。押し直しは上書き（1人1相手につき1件に保たれ、知らせは初めの1回だけ）
        await saveReport({
            id: reportUserKey(target, me),
            reporterId: me,
            // **通報された人**（写真の通報の `ownerId`＝中身の持ち主と同じ意味。DM の通報の `reportedId` とも合わせる）
            ownerId: target,
            reportedId: target,
            userReport: true,
            reason: body.reason,
            ...(note ? { note } : {}),
            ...(name ? { reportedName: name } : {}),
            ...(username ? { reportedUsername: username } : {}),
            ...(bio ? { reportedBio: bio } : {}),
            ...(status ? { reportedStatus: status } : {}),
            createdAt: new Date().toISOString(),
        }, { kind: "user", targetId: target });
        return json(200, { success: true });
    } catch (e) {
        console.error("reportUser failed:", (e as Error)?.name);
        return jsonError(500, "通報を受け付けられませんでした");
    }
};
