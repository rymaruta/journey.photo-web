import { describe, it, expect, vi, beforeEach } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

/**
 * 管理の写真の一覧（`GET /admin/photos`・2026-12-30）。
 * 手元の表は、本物と同じく `ProjectionExpression` で指した項目だけを返す
 */
const pages = vi.hoisted(() => [] as Array<Array<Record<string, unknown>>>);
vi.mock("../dynamodb", () => ({
    PHOTOS_TABLE: "photos-test",
    ddb: {
        send: async (cmd: { constructor: { name: string }; input: Record<string, unknown> }) => {
            if (cmd.constructor.name !== "ScanCommand") throw new Error(`知らない命令 ${cmd.constructor.name}`);
            const { ExclusiveStartKey, ProjectionExpression, ExpressionAttributeNames, FilterExpression } = cmd.input as {
                ExclusiveStartKey?: { page: number }; ProjectionExpression?: string; ExpressionAttributeNames?: Record<string, string>; FilterExpression: string;
            };
            expect(FilterExpression).toBe("attribute_exists(src) AND attribute_not_exists(story)");
            const page = ExclusiveStartKey?.page ?? 0;
            const keep = ProjectionExpression?.split(", ").map((n) => {
                const real = ExpressionAttributeNames?.[n];
                if (!real) throw new Error(`別名の無い項目 ${n}`);
                return real;
            });
            const items = pages[page].filter((r) => r.src && !("story" in r))
                .map((r) => (keep ? Object.fromEntries(Object.entries(r).filter(([k]) => keep.includes(k))) : r));
            return { Items: items, ...(page + 1 < pages.length ? { LastEvaluatedKey: { page: page + 1 } } : {}) };
        },
    },
}));
vi.stubEnv("PHOTOS_TABLE", "photos-test");
const { getPhotosForAdmin } = await import("../photos");

const list = async () => {
    const res = await (getPhotosForAdmin as unknown as (e: unknown) => Promise<{ statusCode: number; body: string }>)({
        requestContext: { authorizer: { jwt: { claims: { sub: "admin-1", "cognito:groups": "admin" } } } },
    });
    expect(res.statusCode).toBe(200);
    return JSON.parse(res.body) as Array<Record<string, unknown>>;
};

/** アプリの `Photo`（iOS）が読む項目を全部持つ1枚 */
const FULL = {
    id: "p1", src: "s", thumbSrc: "t", src256: "s2", thumbAvif: "ta", thumbSm: "tsm", thumbSmAvif: "tsa", srcAvif: "sa",
    blurDataURL: "data:", dominantColor: "#112233", width: 1600, height: 1067,
    title: { ja: "題" }, description: { ja: ["文"] }, category: "風景", tags: ["海"], location: "山中湖", date: "2026-12-01",
    exif: { camera: "c" }, song: { title: "曲", previewUrl: "https://x" },
    published: false, hiddenByAdmin: true, audience: "followers", featured: true, featuredAt: "2026-12-20T00:00:00.000Z", likes: 3, groupId: "g1",
    userId: "u1", uploadedBy: "u1", displayName: "あお", createdAt: "2026-12-01T00:00:00.000Z", updatedAt: "2026-12-02T00:00:00.000Z",
    coords: { lat: 35.4, lng: 138.8 }, geoApprox: true, spotId: "yamanakako", spotAuto: "off", inspiredBy: "p0",
    keptFrom: "s1", fromStory: "s2", focalPoint: { x: 0.5, y: 0.2 },
    profileAt: "2026-12-03T00:00:00.000Z", postOrder: 1,
};
const INTERNAL = {
    srcOriginal: "https://cdn/uploads/u1/p1_orig.jpg", key: "uploads/u1/p1.jpg", publicFeed: "1", staticStale: true,
    firstPublishedAt: "x", inspiredNotified: true, extraImages: [{ src: "2" }],
};

beforeEach(() => { pages.length = 0; });

describe("管理の写真の一覧", () => {
    it("アプリが読む項目は全部そのまま届き、使わない項目（原本の URL など）は載らない", async () => {
        pages.push([{ ...FULL, ...INTERNAL }]);
        expect(await list()).toEqual([FULL]);
    });

    it("下書きを含めて最後の頁まで読み、新しい順に返す", async () => {
        pages.push(
            [{ id: "old", src: "s", createdAt: "2026-01-01" }, { id: "notifs#u1", items: [] }],
            [{ id: "story-1", src: "s", story: true, createdAt: "2026-12-30" }],
            [{ id: "draft", src: "s", published: false, createdAt: "2026-12-29" }],
        );
        expect((await list()).map((p) => p.id)).toEqual(["draft", "old"]);
    });

    it("制限時間は、既定の6秒ではなく HTTP API が待つ30秒の手前", () => {
        const yml = readFileSync(join(__dirname, "../../serverless.yml"), "utf8").replace(/^\s*#.*\n/gm, "");
        const block = /\n {2}getPhotosForAdmin:\n((?: {4}.*\n)+)/.exec(yml)![1];
        expect(Number(/^ {4}timeout: (\d+)$/m.exec(block)?.[1])).toBe(29);
    });
});
