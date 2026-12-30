import { PutCommand } from "@aws-sdk/lib-dynamodb";
import { ddb } from "./dynamodb";
import { requireEnv } from "./env";
import { getFrom, type GetOptions } from "./getRow";
import { wrote } from "./writeResult";

const USERS_TABLE = requireEnv("USERS_TABLE");

/**
 * users の表の1行。
 * 🔴 退会したかを見るなら `fields` に `deletedAt` を入れる。外すと、退会した人がいつも「生きている」と読める
 */
export const getUser = <T = Record<string, unknown>>(userId: string, opts?: GetOptions) => getFrom<T>(USERS_TABLE, { userId }, opts);

/**
 * 読んだ users の行を置き直す。`rev` は読んだときの値（無ければ 0）。`item` の `rev` は呼ぶ側が1つ進める。
 * 誰かが先に書いた・行が無い・退会していたら false（読み直して重ね直す）
 */
export const replaceUser = (item: Record<string, unknown>, rev: number) => wrote(ddb.send(new PutCommand({
    TableName: USERS_TABLE,
    Item: item,
    ConditionExpression: "attribute_exists(userId) AND attribute_not_exists(deletedAt) AND "
        + (rev === 0 ? "(attribute_not_exists(rev) OR rev = :rev)" : "rev = :rev"),
    ExpressionAttributeValues: { ":rev": rev },
})));
