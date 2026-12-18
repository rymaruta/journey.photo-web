/**
 * count-admins.js — 運営（admin グループ）に何人入っているかを、読むだけで出す。（2026-12-18）
 *
 *   node scripts/count-admins.js      # 読むだけ（書かない）
 *
 * 出すもの: 人数、1人ずつの登録日（日本時間の日付だけ）と状態、「1人だけか」の一文。
 * **名前・@ユーザー名・userId・sub・メール・電話番号・プールの ID・アカウント番号は出さない**
 * （公開リポジトリの Actions のログはだれでも読める。`scripts/lib/personal.js`、`scripts/lib/maskAccount.js`）。
 * 失敗したときも、エラーの種類の名前だけを出す（文面に識別子が入ることがあるため）。
 *
 * 必要な環境変数: COGNITO_USER_POOL_ID（`scripts/lib/env.js`）。
 */

const { say, sayError } = require("./lib/maskAccount");

const REGION = "ap-northeast-1";
const ADMIN_GROUP = "admin";

/** 日本時間の YYYY-MM-DD（無ければ "-"） */
function jstDate(v) {
    const t = v instanceof Date ? v.getTime() : Date.parse(String(v ?? ""));
    if (!Number.isFinite(t)) return "-";
    return new Date(t + 9 * 3600 * 1000).toISOString().slice(0, 10);
}

/** 1人分の行（純関数）。n は通し番号。出すのは登録日と状態だけ */
function formatAdminRow(u, n) {
    return [`${n}.`, `登録 ${jstDate(u.createdAt)}`, u.status ?? "?", u.enabled === false ? "無効" : "有効"].join(" | ");
}

/** 人数についての一文（純関数） */
function summarize(count) {
    if (count === 0) return "admin グループに入っている人は、いません。";
    if (count === 1) return "admin グループに入っているのは 1 人だけです。";
    return `admin グループには ${count} 人が入っています。1 人だけではありません。`;
}

async function main() {
    const { requireEnv } = require("./lib/env");
    const { CognitoIdentityProviderClient, ListUsersInGroupCommand } = require("@aws-sdk/client-cognito-identity-provider");
    const poolId = requireEnv("COGNITO_USER_POOL_ID");
    const idp = new CognitoIdentityProviderClient({ region: REGION });

    const users = [];
    let token;
    do {
        const res = await idp.send(new ListUsersInGroupCommand({ UserPoolId: poolId, GroupName: ADMIN_GROUP, Limit: 60, NextToken: token }));
        for (const u of res.Users ?? []) {
            users.push({ createdAt: u.UserCreateDate, status: u.UserStatus, enabled: u.Enabled });
        }
        token = res.NextToken;
    } while (token);
    users.sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt));

    say(`admin グループの人数: ${users.length} 人（名前やメールは出しません）`);
    for (const [i, u] of users.entries()) say("  " + formatAdminRow(u, i + 1));
    say(summarize(users.length));
}

module.exports = { formatAdminRow, summarize, jstDate };

if (require.main === module) {
    main().catch((e) => {
        // 文面は出さない（識別子が入ることがある）。種類の名前だけ
        sayError(`失敗: ${e?.name ?? "Error"}`);
        process.exit(1);
    });
}
