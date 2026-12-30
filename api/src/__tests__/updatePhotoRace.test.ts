import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

/**
 * 管理の側の保存が、持ち主の保存と重なる（2026-12-30・対は `api-user/src/__tests__/photoUpdateRace.test.ts`）。
 * 一覧の印は読んだ行の公開範囲から決めるので、読んだあとに範囲が変わると、絞った写真に「全体に公開」の印が付いた
 */
type Row = Record<string, unknown>;
const store = vi.hoisted(() => new Map<string, Row>());
const beforeWrite = vi.hoisted(() => [] as Array<() => void>);
vi.mock("../dynamodb", () => ({
    PHOTOS_TABLE: "photos-test",
    ddb: {
        send: async (cmd: { constructor: { name: string }; input: Row }) => {
            const i = cmd.input as {
                Key: { id: string }; UpdateExpression: string; ConditionExpression: string;
                ExpressionAttributeNames: Record<string, string>; ExpressionAttributeValues?: Row;
            };
            if (cmd.constructor.name === "GetCommand") return { Item: structuredClone(store.get(i.Key.id)) };
            if (cmd.constructor.name !== "UpdateCommand") throw new Error(`知らない命令 ${cmd.constructor.name}`);
            beforeWrite.shift()?.();
            const row = store.get(i.Key.id);
            const v = i.ExpressionAttributeValues ?? {};
            const ok = i.ConditionExpression.split(" AND ").every((c) => {
                if (c === "attribute_exists(id)") return !!row;
                if (c === "attribute_not_exists(updatedAt)") return row?.updatedAt === undefined;
                if (c === "updatedAt = :readAt") return row?.updatedAt === v[":readAt"];
                throw new Error(`知らない条件 ${c}`);
            });
            if (!ok) throw Object.assign(new Error("cond"), { name: "ConditionalCheckFailedException" });
            const next: Row = { ...row };
            const [set, remove] = i.UpdateExpression.replace(/^SET /, "").split(/ ?REMOVE /);
            for (const part of set ? set.split(", ") : []) { const [l, r] = part.split(" = "); next[i.ExpressionAttributeNames[l]] = v[r]; }
            for (const n of remove ? remove.split(", ") : []) delete next[i.ExpressionAttributeNames[n]];
            store.set(i.Key.id, next);
            return { Attributes: structuredClone(next) };
        },
    },
}));
vi.mock("../rebuild", () => ({ requestSiteRebuild: async () => true }));
vi.mock("../trunkLabelPlaceDrop", () => ({ dropTrunkPlaceOkQuietly: async () => undefined }));
vi.stubEnv("PHOTOS_TABLE", "photos-test");
vi.stubEnv("UPLOAD_BUCKET", "bucket-test");
const { updatePhoto } = await import("../photosMutate");

const save = async (body: Row) => {
    const res = await (updatePhoto as unknown as (e: unknown) => Promise<{ statusCode: number; body: string }>)({
        pathParameters: { id: "p1" }, body: JSON.stringify(body),
        requestContext: { authorizer: { jwt: { claims: { sub: "admin-1", "cognito:groups": "admin" } } } },
    });
    return { status: res.statusCode, body: JSON.parse(res.body) as Row };
};
const touch = (change: Row, at: string) => () => { store.set("p1", { ...store.get("p1")!, ...change, updatedAt: at }); };

beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-30T00:00:00.000Z") });
    beforeWrite.length = 0;
    store.clear();
    store.set("p1", { id: "p1", userId: "owner", src: "https://cdn/uploads/p1.jpg", published: true, publicFeed: "1", updatedAt: "2026-12-01T00:00:00.000Z" });
});
afterEach(() => { vi.useRealTimers(); });

describe("updatePhoto: 持ち主の保存と重なる", () => {
    it("読んだあとに「フォロワーのみ」へ変わったら、絞った写真の印のままにする", async () => {
        beforeWrite.push(touch({ audience: "followers", publicFeed: "restricted" }, "2026-12-29T00:00:00.000Z"));
        const r = await save({ published: true, featured: true });
        expect(r.status).toBe(200);
        expect(store.get("p1")).toMatchObject({ audience: "followers", publicFeed: "restricted", featured: true });
        expect((r.body.photo as Row).featured).toBe(true);
    });

    it("重なり続けたら 409 を返し、何も書かない", async () => {
        for (let n = 0; n < 5; n++) beforeWrite.push(touch({}, `2026-12-29T00:00:0${n}.000Z`));
        expect((await save({ featured: true })).status).toBe(409);
        expect(beforeWrite.length).toBe(2);
        expect(store.get("p1")!.featured).toBeUndefined();
    });

    it("`updatedAt` を持たない古い行も直せる", async () => {
        delete store.get("p1")!.updatedAt;
        expect((await save({ published: false })).status).toBe(200);
        expect(store.get("p1")).toMatchObject({ published: false });
        expect(store.get("p1")!.publicFeed).toBeUndefined();
    });
});
