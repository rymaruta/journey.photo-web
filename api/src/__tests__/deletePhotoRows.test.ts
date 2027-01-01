import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * 管理者が写真を消したあとに、その写真の行が1つも残らない（2026-12-30）。
 * 同行者（`companions#`）とストーリーの票（`storyvotes#`）が、管理者の削除でだけ残っていた。
 * 手元の表に全部の種類を置いて、消したあとの表を見る（ほかの写真・人の行は残ること）
 */
type Row = Record<string, unknown> & { id: string };
const store = vi.hoisted(() => new Map<string, Record<string, unknown>>());
/** この鍵を消した直後に1回だけ走らせる（消している最中に届いた票など） */
const afterDelete = vi.hoisted(() => new Map<string, () => void>());
vi.mock("../dynamodb", () => ({
    PHOTOS_TABLE: "photos-test",
    ddb: {
        send: async (cmd: { constructor: { name: string }; input: { Key: { id: string } } }) => {
            const id = cmd.input.Key.id;
            if (cmd.constructor.name === "GetCommand") return { Item: structuredClone(store.get(id)) };
            if (cmd.constructor.name === "DeleteCommand") {
                store.delete(id);
                const f = afterDelete.get(id); afterDelete.delete(id); f?.();
                return {};
            }
            throw new Error(`知らない命令 ${cmd.constructor.name}`);
        },
    },
}));
vi.mock("@aws-sdk/client-s3", () => ({ S3Client: class { send = async () => ({}); }, DeleteObjectCommand: class {} }));
vi.mock("../cdnInvalidate", () => ({ invalidateUploads: async () => true }));
vi.mock("../rebuild", () => ({ requestSiteRebuild: async () => true }));
vi.stubEnv("PHOTOS_TABLE", "photos-test");
vi.stubEnv("UPLOAD_BUCKET", "bucket-test");
const { deletePhoto } = await import("../photosMutate");

const put = (...rows: Row[]) => rows.forEach((r) => store.set(r.id, r));
const sideRows = (id: string): Row[] =>
    ["comments", "likers", "companions", "views", "storyreplies", "storyvotes"].map((k) => ({ id: `${k}#${id}`, uid: "someone" }));
const remove = async (id: string) => (await (deletePhoto as unknown as (e: unknown) => Promise<{ statusCode: number }>)({
    pathParameters: { id }, requestContext: { authorizer: { jwt: { claims: { sub: "admin-1", "cognito:groups": "admin" } } } },
})).statusCode;
const src = "https://cdn.test/uploads/owner/p1.jpg";

beforeEach(() => { store.clear(); afterDelete.clear(); });

describe("管理者の削除のあとに残る行", () => {
    it("写真: ぶら下がる行が1つも残らず、ほかの写真の行には触らない", async () => {
        put({ id: "p1", userId: "owner", src }, ...sideRows("p1"), { id: "p10", userId: "owner", src }, ...sideRows("p10"));
        expect(await remove("p1")).toBe(200);
        expect([...store.keys()]).toEqual(["p10", ...sideRows("p10").map((r) => r.id)]);
    });

    it("ストーリーから残した写真: 元のストーリーの返信も票も残らない", async () => {
        put({ id: "p1", userId: "owner", src, keptFrom: "s1" }, ...sideRows("p1"), { id: "s1", userId: "owner", src, story: true, keptAs: "p1" }, ...sideRows("s1"));
        expect(await remove("p1")).toBe(200);
        expect([...store.keys()]).toEqual([]);
    });

    it("ストーリーを直に消す: 消している最中に届いた票も残らない", async () => {
        put({ id: "s1", userId: "owner", src, story: true, published: false }, ...sideRows("s1"));
        // 票の文書を消してからストーリーの行を消すまでの間に、もう1票入った
        afterDelete.set("storyvotes#s1", () => put({ id: "storyvotes#s1", total: 1 }));
        expect(await remove("s1")).toBe(200);
        expect([...store.keys()]).toEqual([]);
    });
});
