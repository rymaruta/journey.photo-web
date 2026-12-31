import { describe, it, expect, vi, beforeEach } from "vitest";

/** 日常の写真（2026-12-31・`api-user/src/dailyKind.ts`）が、認証の無い口と管理の編集で旅に混ざらないこと */
type Row = Record<string, unknown>;
const rows = vi.hoisted(() => ({ list: [] as Row[] }));
const writes = vi.hoisted(() => [] as { ExpressionAttributeValues: Row; UpdateExpression: string }[]);
const rebuild = vi.hoisted(() => vi.fn(async () => true));
vi.mock("../dynamodb", () => ({
    ddb: {
        send: async (cmd: { constructor: { name: string }; input: Row }) => {
            const i = cmd.input as { Key?: Row; ExpressionAttributeValues: Row; UpdateExpression: string };
            if (cmd.constructor.name === "GetCommand") return { Item: rows.list.find((r) => r.id === i.Key!.id) };
            if (cmd.constructor.name === "UpdateCommand") {
                writes.push(i);
                return { Attributes: { ...rows.list.find((r) => r.id === i.Key!.id), updatedAt: i.ExpressionAttributeValues[":updatedAt"] } };
            }
            return { Items: rows.list };
        },
    },
}));
vi.mock("../rebuild", () => ({ requestSiteRebuild: rebuild }));
vi.mock("../trunkLabelPlaceDrop", () => ({ dropTrunkPlaceOkQuietly: async () => undefined }));

const { getPhotos, getPhoto, getPhotosForAdmin, resetPhotosCache } = await import("../photos");
const { updatePhoto } = await import("../photosMutate");

const daily = { id: "d", src: "https://c/uploads/me/d.jpg", userId: "me", kind: "daily", publicFeed: "daily", published: true, createdAt: "2026-12-02", title: "題", location: "渋谷", coords: { lat: 35, lng: 139 }, tags: ["猫"], spotId: "sp_0123456789ab", description: "ひとこと" };
const trip = { id: "t", src: "https://c/uploads/me/t.jpg", userId: "me", published: true, createdAt: "2026-12-01", location: "京都" };
const call = async (fn: unknown, e: unknown) => {
    const r = await (fn as (e: unknown) => Promise<{ statusCode: number; body: string }>)(e);
    return { status: r.statusCode, body: JSON.parse(r.body) };
};
const put = (id: string, body: Row, claims: Row = { sub: "me" }) =>
    call(updatePhoto, { pathParameters: { id }, body: JSON.stringify(body), requestContext: { authorizer: { jwt: { claims } } } });
const admin = { sub: "boss", "cognito:groups": ["admin"] };

beforeEach(() => {
    rows.list = [daily, trip];
    writes.length = 0;
    rebuild.mockClear();
    resetPhotosCache();
});

describe("認証の無い口", () => {
    it("一覧には旅だけ。人の日常は kind=daily で頼んだ時だけで、場所と題は返さない", async () => {
        const ids = async (q: Row) => (await call(getPhotos, { queryStringParameters: q })).body.map((p: Row) => p.id);
        expect(await ids({})).toEqual(["t"]);
        expect(await ids({ userId: "me" })).toEqual(["t"]);
        expect(await ids({ userId: "me", kind: "daily" })).toEqual(["d"]);
        const got = (await call(getPhotos, { queryStringParameters: { userId: "me", kind: "daily" } })).body[0];
        expect(got).toEqual({ id: "d", src: daily.src, userId: "me", kind: "daily", published: true, createdAt: "2026-12-02", description: "ひとこと" });
    });

    it("1枚は開けるが、場所と題は返さない", async () => {
        const { status, body } = await call(getPhoto, { pathParameters: { id: "d" } });
        expect(status).toBe(200);
        expect(JSON.stringify(body)).not.toMatch(/渋谷|139|猫|sp_|題/);
    });

    it("管理の一覧には kind 付きで出て、場所は返さない", async () => {
        const { body } = await call(getPhotosForAdmin, { requestContext: { authorizer: { jwt: { claims: admin } } } });
        const d = body.find((p: Row) => p.id === "d");
        expect(d.kind).toBe("daily");
        expect(d).not.toHaveProperty("location");
    });
});

describe("管理の口の編集", () => {
    const mark = () => writes[0].ExpressionAttributeValues[":publicFeed"];

    it("公開の保存で旅の印に戻らない（絞った日常も）", async () => {
        const { body } = await put("d", { published: true, description: "x" });
        expect(mark()).toBe("daily");
        expect(body.photo).not.toHaveProperty("coords");
        expect(rebuild).not.toHaveBeenCalled();
        writes.length = 0;
        rows.list = [{ ...daily, audience: "followers" }];
        await put("d", { published: true });
        expect(mark()).toBe("restricted-daily");
    });

    it("運営の非公開と公開", async () => {
        const hidden = await put("d", { published: false }, admin);
        expect(hidden.body.staticStale).toBeUndefined();
        expect(writes[0].UpdateExpression).toMatch(/REMOVE .*#publicFeed/);
        writes.length = 0;
        rows.list = [{ ...daily, published: false, hiddenByAdmin: true }];
        await put("d", { published: true }, admin);
        expect(mark()).toBe("daily");
        expect(rebuild).not.toHaveBeenCalled();
    });

    it("場所と題は受け取らない。旅は今までどおり", async () => {
        await put("d", { location: "新宿", title: "x", tags: ["a"], description: "y" });
        expect(JSON.stringify(writes[0])).not.toMatch(/新宿|location|tags|title/);
        writes.length = 0;
        await put("t", { location: "新宿", published: true });
        expect(writes[0].ExpressionAttributeValues).toMatchObject({ ":location": "新宿", ":publicFeed": "1" });
    });
});
