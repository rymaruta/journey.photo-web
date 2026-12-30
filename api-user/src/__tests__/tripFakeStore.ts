/**
 * 旅行プランの試験で使う、手元の表（`store`）と利用者の表（`users`）で DynamoDB を真似る送り口。
 * 条件つきの書き込み（`attribute_not_exists(id)`・`rev = :rev`）も真似る。
 * `tripShare.test.ts` と `tripMoney.test.ts` が同じものを使う（写しを作らない）
 */
type Row = Record<string, unknown>;
const condFail = () => Object.assign(new Error("cond"), { name: "ConditionalCheckFailedException" });

/** 人ごとの索引の1ページの件数（本物は 1MB で切る） */
export const QUERY_PAGE = 50;

/** 索引を引いた相手（引いた回数ごとに1つ・試験が数を見る） */
export const queries: string[] = [];

export function makeFakeSend(store: Map<string, Row>, users: Map<string, Row>) {
    function fakeSend(cmd: { constructor: { name: string }; input: Record<string, unknown> }) {
        const name = cmd.constructor.name;
        const i = cmd.input as {
            TableName?: string; Key?: { id?: string; userId?: string }; Item?: Row; ConditionExpression?: string; ReturnValues?: string;
            ExpressionAttributeValues?: Record<string, unknown>; RequestItems?: Record<string, { Keys: Array<{ id?: string; userId?: string }> }>;
        };
        const clone = <T,>(v: T): T => (v === undefined ? v : JSON.parse(JSON.stringify(v)));
        if (name === "GetCommand") {
            if (i.TableName === "photos-test") return { Item: clone(store.get(i.Key!.id!)) };
            return { Item: clone(users.get(i.Key!.userId!)) };
        }
        if (name === "PutCommand") {
            const id = i.Item!.id as string;
            const cur = store.get(id);
            const c = i.ConditionExpression;
            if (c === "attribute_not_exists(id)" && cur) throw condFail();
            if (c === "rev = :rev" && (!cur || cur.rev !== i.ExpressionAttributeValues![":rev"])) throw condFail();
            if (c?.startsWith("attribute_not_exists(id) OR attribute_not_exists(rev)") && cur && cur.rev !== undefined
                && cur.rev !== i.ExpressionAttributeValues![":rev"]) throw condFail();
            store.set(id, clone(i.Item!));
            // DynamoDB と同じく、`ReturnValues: ALL_OLD` なら上書きの前の行を返す（通報の知らせの1回だけ・`saveReport`）
            return i.ReturnValues === "ALL_OLD" && cur ? { Attributes: clone(cur) } : {};
        }
        if (name === "DeleteCommand") { store.delete(i.Key!.id!); return {}; }
        if (name === "BatchGetCommand") {
            const out: Record<string, Row[]> = {};
            for (const [table, req] of Object.entries(i.RequestItems!)) {
                out[table] = req.Keys.map((k) => (table === "photos-test" ? store.get(k.id!) : users.get(k.userId!)))
                    .filter((x): x is Row => !!x).map(clone);
            }
            return { Responses: out };
        }
        if (name === "UpdateCommand") {
            // 1日の歯止め（`dmday#<uid>#<日付>`・`dm.ts` の `reserveDaily` の形）だけ真似る。ほかは何もしない
            const id = i.Key?.id ?? "";
            if (id.startsWith("dmday#")) {
                const cur = store.get(id) ?? { id };
                const vals = i.ExpressionAttributeValues ?? {};
                const expr = String((cmd.input as { UpdateExpression?: string }).UpdateExpression ?? "");
                if (/ADD tripSent :minus/.test(expr)) {   // 進めた1つを戻す（`releaseTripChatDaily`）
                    if (!((cur.tripSent as number | undefined ?? 0) > 0)) throw condFail();
                    store.set(id, { ...cur, tripSent: (cur.tripSent as number) - 1 });
                    return {};
                }
                const field = /ADD (\w+) :one/.exec(expr)?.[1] ?? "sent";
                const max = (vals[":maxTrip"] ?? vals[":maxSent"]) as number;
                if (typeof cur[field] === "number" && (cur[field] as number) >= max) throw condFail();
                store.set(id, { ...cur, [field]: ((cur[field] as number | undefined) ?? 0) + 1 });
            }
            return {};
        }
        if (name === "QueryCommand") {
            // 人ごとの索引（`userId-createdAt-index`）だけ真似る。`userId = :uid`（と `createdAt >= :from`）で引き、
            // 投稿の古い順に `QUERY_PAGE` 件ずつ返す（ページの続きを試すため）
            const q = cmd.input as { IndexName?: string; KeyConditionExpression?: string; ExclusiveStartKey?: { id?: string } };
            if (q.IndexName !== "userId-createdAt-index") throw new Error(`知らない索引 ${q.IndexName}`);
            const vals = i.ExpressionAttributeValues ?? {};
            const from = /createdAt >= :from/.test(q.KeyConditionExpression ?? "") ? String(vals[":from"]) : "";
            const rows = [...store.values()]
                .filter((r) => r.userId === vals[":uid"] && typeof r.createdAt === "string" && (r.createdAt as string) >= from)
                .sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)) || String(a.id).localeCompare(String(b.id)));
            const start = q.ExclusiveStartKey ? rows.findIndex((r) => r.id === q.ExclusiveStartKey!.id) + 1 : 0;
            const page = rows.slice(start, start + QUERY_PAGE);
            queries.push(String(vals[":uid"]));
            const last = page[page.length - 1];
            return {
                Items: page.map(clone),
                ...(start + QUERY_PAGE < rows.length && last ? { LastEvaluatedKey: { id: last.id, userId: last.userId, createdAt: last.createdAt } } : {}),
            };
        }
        throw new Error(`知らない命令 ${name}`);
    }
    return fakeSend;
}
