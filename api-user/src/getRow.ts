import { GetCommand } from "@aws-sdk/lib-dynamodb";
import { ddb, PHOTOS_TABLE } from "./dynamodb";

/** `fields` は読む欄（ProjectionExpression）、`names` はその別名、`strong` は強い読み（書いた直後の値を必ず見る） */
export type GetOptions = { fields?: string; names?: Record<string, string>; strong?: boolean };

/** 表から1行を読む。無ければ undefined。型は呼ぶ側の宣言で、中身は確かめない */
export async function getFrom<T = Record<string, unknown>>(
    table: string, key: Record<string, string>, { fields, names, strong }: GetOptions = {},
): Promise<T | undefined> {
    const res = await ddb.send(new GetCommand({
        TableName: table,
        Key: key,
        ...(fields ? { ProjectionExpression: fields } : {}),
        ...(names ? { ExpressionAttributeNames: names } : {}),
        ...(strong ? { ConsistentRead: true } : {}),
    }));
    return res.Item as T | undefined;
}

/** photos の表の1行（写真のほか、`trunk#` や `follow#` などの行も同じ表にある） */
export const getRow = <T = Record<string, unknown>>(id: string, opts?: GetOptions) => getFrom<T>(PHOTOS_TABLE, { id }, opts);
