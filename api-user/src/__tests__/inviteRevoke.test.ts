import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * 共同アルバムの招待の取り消し（2026-12-30）。
 *
 * 取り消しの書き込みが落ちても「取り消した」と返し、アルバムの印だけ外していた。リンクは期限まで開け、
 * 持ち主からは辿れないので押し直すこともできなかった。ここは手元の表で、**口を順に呼んだあとの姿**を見る
 */
type Row = Record<string, unknown>;
const store = vi.hoisted(() => new Map<string, Row>());
/** この鍵への更新を落とす（1回だけなら消費する） */
const failing = vi.hoisted(() => new Map<string, string>());
/** 結果整合の読み取りが返す古い姿（強整合なら今の姿） */
const stale = vi.hoisted(() => new Map<string, Row>());

vi.mock("../liveCaller", async (orig) => ({
    ...(await orig<typeof import("../liveCaller")>()),
    assertLiveCaller: async () => null,
}));
vi.mock("../dynamodb", () => ({
    PHOTOS_TABLE: "photos-test",
    USER_INDEX: "userId-createdAt-index",
    ddb: {
        send: async (cmd: { constructor: { name: string }; input: Row }) => {
            const i = cmd.input as {
                Key?: { id: string }; Item?: Row & { id: string }; ConsistentRead?: boolean;
                UpdateExpression?: string; ExpressionAttributeValues?: Row;
            };
            const named = (n: string) => Object.assign(new Error(n), { name: n });
            if (cmd.constructor.name === "GetCommand") {
                const id = i.Key!.id;
                return { Item: structuredClone(!i.ConsistentRead && stale.has(id) ? stale.get(id) : store.get(id)) };
            }
            if (cmd.constructor.name === "PutCommand") { store.set(i.Item!.id, structuredClone(i.Item!)); return {}; }
            if (cmd.constructor.name === "UpdateCommand") {
                const id = i.Key!.id;
                if (failing.has(id)) { const n = failing.get(id)!; failing.delete(id); throw named(n); }
                const row = store.get(id);
                if (!row) throw named("ConditionalCheckFailedException");
                const v = i.ExpressionAttributeValues ?? {};
                const e = i.UpdateExpression ?? "";
                if (e === "SET revoked = :t") row.revoked = v[":t"];
                else if (e === "SET inviteToken = :t, inviteExpiresAt = :e") { row.inviteToken = v[":t"]; row.inviteExpiresAt = v[":e"]; }
                else if (e === "REMOVE inviteToken, inviteExpiresAt") { delete row.inviteToken; delete row.inviteExpiresAt; }
                else if (e.startsWith("SET memberIds = list_append")) row.memberIds = [...(row.memberIds as string[]), ...(v[":one"] as string[])];
                else throw new Error(`知らない書き換え ${e}`);
                return {};
            }
            throw new Error(`知らない命令 ${cmd.constructor.name}`);
        },
    },
}));

const { createInvite, revokeInvite, getInvite, joinAlbum } = await import("../albums");

type Res = { statusCode: number; body: string };
const run = (fn: unknown, sub: string | null, path: Record<string, string>) =>
    (fn as (e: unknown) => Promise<Res>)({
        requestContext: { authorizer: { jwt: { claims: sub ? { sub } : {} } } }, pathParameters: path,
    });
const issue = async () => JSON.parse((await run(createInvite, "owner", { id: "a1" })).body).token as string;
const open = (token: string) => run(getInvite, null, { token });
const join = (token: string, sub = "guest") => run(joinAlbum, sub, { token });

beforeEach(() => {
    store.clear(); failing.clear(); stale.clear();
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    store.set("album#a1", { id: "album#a1", ownerId: "owner", title: "旅", memberIds: ["owner"] });
});

describe("招待の取り消し", () => {
    it("取り消しを書けなかったら 500 を返し、押し直せば取り消せる", async () => {
        const token = await issue();
        failing.set(`invite#${token}`, "ProvisionedThroughputExceededException");
        const first = await run(revokeInvite, "owner", { id: "a1" });
        expect(first.statusCode, "取り消せていないのに成功と言っている").toBe(500);
        expect(store.get("album#a1")!.inviteToken, "押し直す手がかりが消えた").toBe(token);
        expect((await open(token)).statusCode).toBe(200);

        expect((await run(revokeInvite, "owner", { id: "a1" })).statusCode).toBe(200);
        const after = await open(token);
        expect(after.statusCode).toBe(410);
        expect(JSON.parse(after.body).error).toBe("この招待リンクは取り消されています");
    });

    it("発行した直後に古い姿が読めても、取り消したと言うなら本当に取り消す", async () => {
        stale.set("album#a1", structuredClone(store.get("album#a1")!));
        const token = await issue();
        expect((await run(revokeInvite, "owner", { id: "a1" })).statusCode).toBe(200);
        expect((await open(token)).statusCode).toBe(410);
    });

    it("招待の行がもう無いときは、アルバムの印を外して成功で返す（ずっと 500 にしない）", async () => {
        const token = await issue();
        store.delete(`invite#${token}`);
        expect((await run(revokeInvite, "owner", { id: "a1" })).statusCode).toBe(200);
        expect(store.get("album#a1")!.inviteToken).toBeUndefined();
    });

    it("前のリンクに印を付けられなくても、新しいリンクを作ったあとは開けず、入れない", async () => {
        const old = await issue();
        failing.set(`invite#${old}`, "ProvisionedThroughputExceededException");
        const next = await issue();
        expect(store.get(`invite#${old}`)!.revoked, "この試験の前提（印が無い）").toBeUndefined();
        expect((await open(old)).statusCode).toBe(410);
        expect((await join(old)).statusCode).toBe(410);
        expect(store.get("album#a1")!.memberIds).toEqual(["owner"]);
        expect((await open(next)).statusCode).toBe(200);
        expect((await join(next)).statusCode).toBe(200);
        expect(store.get("album#a1")!.memberIds).toEqual(["owner", "guest"]);
    });

    it("発行した直後に古い姿が読めても、配ったばかりのリンクを断らない", async () => {
        await issue();
        stale.set("album#a1", structuredClone(store.get("album#a1")!));
        const next = await issue();
        expect((await open(next)).statusCode).toBe(200);
        expect((await join(next)).statusCode).toBe(200);
    });
});
