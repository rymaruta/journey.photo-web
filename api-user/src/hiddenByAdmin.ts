import { jsonError } from "./http";

/**
 * **運営が非公開にした写真の印**（写真の行の `hiddenByAdmin: true`・2026-12-30 owner 承認）。
 *
 * 管理者がほかの人の写真を非公開にしたら付き、管理者が公開に戻したら消える。付いている間、投稿した人は
 * 公開にも、公開範囲を広げることもできない（題の直し・非公開のままの保存・削除は今までどおり）。
 * 外へ出してよいのは、本人の「自分の写真」と管理の一覧だけ（ほかは `PRIVATE_FIELDS` が落とす）。
 * `api` と `api-user` の両方が使う（どちらの口も持ち主が叩ける）
 */
export const hiddenByAdminError = () => jsonError(403, "運営が非公開にしました。お問い合わせください", "HIDDEN_BY_ADMIN");

/** 書くときの条件。読んだあとに運営が非公開にしても、公開で上書きしない */
export const NOT_HIDDEN_BY_ADMIN = "attribute_not_exists(hiddenByAdmin)";

/** 公開範囲の広さ（小さいほど広い）。知らない値は全体に公開と同じ＝`sanitizeAudience` */
const narrowness = (audience: unknown) => ["followers", "closeFriends"].indexOf(audience as string) + 1;

/** 写真を人に見せる・見せる相手を広げる更新か */
export function opensPhoto(body: { published?: unknown; audience?: unknown }, now: { audience?: unknown }): boolean {
    return body.published === true || ("audience" in body && narrowness(body.audience) < narrowness(now.audience));
}
