import { describe, it, expect, vi, beforeEach } from "vitest";

// 並び順の口（`photoOrder.ts`）。写真の行を手元に持ち、書く条件を本物と同じ判定で当てる
const mockGone = vi.hoisted(() => vi.fn());
vi.mock("../liveCaller", () => ({ assertLiveCaller: mockGone }));
const mockSend = vi.hoisted(() => vi.fn());
vi.mock("../dynamodb", () => ({ ddb: { send: mockSend }, PHOTOS_TABLE: "photos-test" }));

const { handler } = await import("../photoOrder");

type Row = Record<string, unknown>;
let rows: Record<string, Row>;
const AT = "2026-04-29T13:25:07.841Z";

async function put(body: unknown, sub: string | undefined = "mika") {
    const event = {
        requestContext: { authorizer: { jwt: { claims: { sub } } } },
        body: typeof body === "string" ? body : JSON.stringify(body),
    };
    const r = await (handler as unknown as (e: unknown) => Promise<{ statusCode: number; headers: Row; body: string }>)(event);
    return { status: r.statusCode, headers: r.headers, body: JSON.parse(r.body) };
}
const at = (id: string, value: unknown = AT) => ({ field: "profileAt", items: [{ id, value }] });

beforeEach(() => {
    mockGone.mockReset().mockResolvedValue(null);
    rows = {
        a: { src: "s", userId: "mika", updatedAt: "u" },
        old: { src: "s", uploadedBy: "mika" },
        given: { src: "s", userId: "kenji", uploadedBy: "mika" },
        kenji: { src: "s", userId: "kenji" },
        story: { src: "s", userId: "mika", story: true },
    };
    mockSend.mockReset().mockImplementation(async ({ input }: { input: Row }) => {
        expect(input.ConditionExpression).toBe("attribute_exists(src) AND attribute_not_exists(story)"
            + " AND (userId = :u OR (attribute_not_exists(userId) AND uploadedBy = :u))");
        const row = rows[(input.Key as { id: string }).id];
        const v = input.ExpressionAttributeValues as Row;
        if (!row?.src || "story" in row || (row.userId ?? row.uploadedBy) !== v[":u"]) {
            throw Object.assign(new Error("条件に外れた"), { name: "ConditionalCheckFailedException" });
        }
        const f = (input.ExpressionAttributeNames as Record<string, string>)["#f"];
        if (input.UpdateExpression === "SET #f = :v") row[f] = v[":v"];
        else if (input.UpdateExpression === "REMOVE #f" && !(":v" in v)) delete row[f];
        else throw new Error("想定外の式");
    });
});

describe("PUT /user/photos/order", () => {
    it("自分の写真に書く。updatedAt は変えない。同じ本文を送り直しても同じ", async () => {
        for (let i = 0; i < 2; i++) {
            const r = await put(at("a"));
            expect([r.status, r.body, r.headers["Cache-Control"]]).toEqual([200, { saved: 1 }, "private, no-store"]);
            expect(rows.a).toEqual({ src: "s", userId: "mika", updatedAt: "u", profileAt: AT });
        }
    });

    it("null で消す（元の順に戻す）", async () => {
        rows.a.profileAt = AT;
        expect((await put(at("a", null))).body).toEqual({ saved: 1 });
        expect(rows.a).not.toHaveProperty("profileAt");
    });

    it("人の写真、消えた写真、ストーリーは飛ばし、行を作らない", async () => {
        const before = structuredClone(rows);
        const items = ["old", "given", "kenji", "gone", "story"].map((id, value) => ({ id, value }));
        const r = await put({ field: "postOrder", items });
        expect([r.status, r.body]).toEqual([200, { saved: 1 }]);
        expect(rows).toEqual({ ...before, old: { ...before.old, postOrder: 0 } });
    });

    it("100件まで書ける", async () => {
        const items = Array.from({ length: 100 }, (_, i) => ({ id: `p${i}`, value: i }));
        for (const { id } of items) rows[id] = { src: "s", userId: "mika" };
        expect((await put({ field: "postOrder", items })).body).toEqual({ saved: 100 });
        expect(rows.p99.postOrder).toBe(99);
    });

    it.each<[string, unknown]>([
        ["JSON でない", "{"],
        ["知らない欄", { field: "userId", items: [{ id: "a", value: "x" }] }],
        ["items が無い", { field: "profileAt" }],
        ["0件", { field: "profileAt", items: [] }],
        ["101件", { field: "postOrder", items: Array.from({ length: 101 }, (_, i) => ({ id: `p${i}`, value: i })) }],
        ["件が null", { field: "profileAt", items: [null] }],
        ["写真でない行の id", at("likers#a")],
        ["id の重複", { field: "postOrder", items: [{ id: "a", value: 0 }, { id: "a", value: 1 }] }],
        ["値が無い", { field: "profileAt", items: [{ id: "a" }] }],
        ["ミリ秒の無い時刻", at("a", "2026-04-29T13:25:07Z")],
        ["無い日", at("a", "2026-02-30T00:00:00.000Z")],
        ["読めない時刻", at("a", "2026-99-99T99:99:99.999Z")],
        ["先の時刻", at("a", new Date(Date.now() + 120_000).toISOString())],
        ["負の番号", { field: "postOrder", items: [{ id: "a", value: -1 }] }],
        ["大きすぎる番号", { field: "postOrder", items: [{ id: "a", value: 1000 }] }],
        ["整数でない番号", { field: "postOrder", items: [{ id: "a", value: 1.5 }] }],
    ])("400: %s", async (_why, body) => {
        expect((await put(body)).status).toBe(400);
        expect(mockSend).not.toHaveBeenCalled();
    });

    it("ログインしていなければ 401、退会した人は 410、DynamoDB の失敗は 500", async () => {
        expect((await put(at("a"), "")).status).toBe(401);
        mockGone.mockResolvedValueOnce({ statusCode: 410, headers: {}, body: "{}" });
        expect((await put(at("a"))).status).toBe(410);
        expect(mockSend).not.toHaveBeenCalled();
        vi.spyOn(console, "error").mockImplementation(() => {});
        mockSend.mockRejectedValueOnce(new Error("落ちた"));
        expect((await put(at("a"))).status).toBe(500);
    });
});
