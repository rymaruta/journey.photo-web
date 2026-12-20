import { describe, it, expect, vi, beforeEach } from "vitest";

// 「この写真にいいねした人」の一覧（`likers.ts`・2026-12-19 アプリの板「最高の案」の案5）

const mockDdbSend = vi.hoisted(() => vi.fn());
vi.mock("../dynamodb", () => ({
    ddb: { send: mockDdbSend },
    PHOTOS_TABLE: "photos-test",
    USER_INDEX: "userId-createdAt-index",
}));

const mockReadUserList = vi.hoisted(() => vi.fn<(...a: unknown[]) => Promise<string[]>>(async () => []));
const mockUpdateUserList = vi.hoisted(() => vi.fn<(...a: unknown[]) => Promise<void>>(async () => {}));
vi.mock("../userList", () => ({
    updateUserList: (...a: unknown[]) => mockUpdateUserList(...(a as [])),
    readUserList: (...a: unknown[]) => mockReadUserList(...(a as [])),
}));

const mockHidden = vi.hoisted(() => vi.fn<(uid: string) => Promise<Set<string>>>(async () => new Set()));
vi.mock("../blockCheck", () => ({ hiddenUserIds: (uid: string) => mockHidden(uid) }));

const mockDeleted = vi.hoisted(() => vi.fn(async () => ({ deleted: new Set<string>(), unread: new Set<string>() })));
vi.mock("../notify", () => ({
    lookupListIdentity: async (id: string) => ({ name: `name-${id}`, username: `user_${id}` }),
    deletedAmong: (...a: unknown[]) => mockDeleted(...(a as [])),
}));

const { getPhotoLikers, noteLiker, readOffset, LIKERS_PAGE } = await import("../likers");

type Result = { statusCode: number; body: string; headers?: Record<string, string> };
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const invoke = (e: unknown): Promise<Result> => (getPhotoLikers as any)(e);

function ev(sub: string | undefined, id: string | undefined, offset?: string) {
    return {
        requestContext: { authorizer: { jwt: { claims: { sub } } } },
        pathParameters: id ? { id } : undefined,
        queryStringParameters: offset === undefined ? undefined : { offset },
    };
}

const photo = (over: Record<string, unknown> = {}) => ({ Item: { userId: "owner", src: "https://cdn/x.jpg", likes: 3, ...over } });

beforeEach(() => {
    mockDdbSend.mockReset();
    mockReadUserList.mockReset().mockResolvedValue([]);
    mockUpdateUserList.mockReset();
    mockHidden.mockReset().mockResolvedValue(new Set());
    mockDeleted.mockReset().mockResolvedValue({ deleted: new Set(), unread: new Set() });
});

describe("getPhotoLikers", () => {
    it("持ち主には新しい順の一覧と、数を返す", async () => {
        mockDdbSend.mockResolvedValueOnce(photo());
        mockReadUserList.mockResolvedValueOnce(["a", "b"]);
        const res = await invoke(ev("owner", "p1"));
        expect(res.statusCode).toBe(200);
        expect(JSON.parse(res.body)).toEqual({
            users: [{ id: "a", name: "name-a", username: "user_a" }, { id: "b", name: "name-b", username: "user_b" }],
            total: 3, listed: 2,
        });
        expect(mockReadUserList.mock.calls[0][0]).toBe("likers#p1");
        // 利用者ごとの答えなので共有キャッシュに載せない
        expect(res.headers?.["Cache-Control"]).toBe("private, no-store");
    });

    it("🔴 持ち主でなければ 404（他人の写真のいいねした人は見せない・一覧も読まない）", async () => {
        mockDdbSend.mockResolvedValueOnce(photo());
        const res = await invoke(ev("stranger", "p1"));
        expect(res.statusCode).toBe(404);
        expect(mockReadUserList).not.toHaveBeenCalled();
    });

    it("古い行の持ち主（uploadedBy）も持ち主として通す", async () => {
        mockDdbSend.mockResolvedValueOnce(photo({ userId: undefined, uploadedBy: "owner" }));
        expect((await invoke(ev("owner", "p1"))).statusCode).toBe(200);
    });

    it("写真でない行・ストーリー・無い写真は 404", async () => {
        for (const item of [{ Item: undefined }, photo({ src: undefined }), photo({ story: true })]) {
            mockDdbSend.mockResolvedValueOnce(item);
            expect((await invoke(ev("owner", "p1"))).statusCode).toBe(404);
        }
    });

    it("ログインしていない・道の id が無い・形の悪い id は 400", async () => {
        expect((await invoke(ev(undefined, "p1"))).statusCode).toBe(400);
        expect((await invoke(ev("owner", undefined))).statusCode).toBe(400);
        expect((await invoke(ev("owner", "likes#x"))).statusCode).toBe(400);
    });

    it("ブロックの関係の人と自分は出さず、数からも引く", async () => {
        mockDdbSend.mockResolvedValueOnce(photo({ likes: 5 }));
        mockReadUserList.mockResolvedValueOnce(["a", "blocked", "owner", "b"]);
        mockHidden.mockResolvedValueOnce(new Set(["blocked"]));
        const body = JSON.parse((await invoke(ev("owner", "p1"))).body);
        expect(body.users.map((u: { id: string }) => u.id)).toEqual(["a", "b"]);
        // 5 − 落とした2人 = 3（一覧に居ない前のいいねが1人）
        expect(body.total).toBe(3);
        expect(body.listed).toBe(2);
    });

    it("この仕組みの前のいいね（一覧に無い分）は total と listed の差で分かる", async () => {
        mockDdbSend.mockResolvedValueOnce(photo({ likes: 40 }));
        mockReadUserList.mockResolvedValueOnce(["a"]);
        const body = JSON.parse((await invoke(ev("owner", "p1"))).body);
        expect(body.total - body.listed).toBe(39);
    });

    it("数より一覧が多い（数の書き込みが遅れた）ときは一覧の長さに合わせる", async () => {
        mockDdbSend.mockResolvedValueOnce(photo({ likes: 0 }));
        mockReadUserList.mockResolvedValueOnce(["a", "b"]);
        expect(JSON.parse((await invoke(ev("owner", "p1"))).body).total).toBe(2);
    });

    it("退会した人は名前ではなく印", async () => {
        mockDdbSend.mockResolvedValueOnce(photo());
        mockReadUserList.mockResolvedValueOnce(["a", "gone"]);
        mockDeleted.mockResolvedValueOnce({ deleted: new Set(["gone"]), unread: new Set() });
        const body = JSON.parse((await invoke(ev("owner", "p1"))).body);
        expect(body.users[1]).toEqual({ id: "gone", deleted: true });
    });

    it("50人ずつ。offset で続きを返す", async () => {
        const ids = Array.from({ length: 120 }, (_, i) => `u${i}`);
        mockDdbSend.mockResolvedValue(photo({ likes: 120 }));
        mockReadUserList.mockResolvedValue(ids);
        const first = JSON.parse((await invoke(ev("owner", "p1"))).body);
        expect(first.users).toHaveLength(LIKERS_PAGE);
        expect(first.users[0].id).toBe("u0");
        const third = JSON.parse((await invoke(ev("owner", "p1", "100"))).body);
        expect(third.users.map((u: { id: string }) => u.id)).toEqual(ids.slice(100));
    });

    it("ブロック一覧が読めなくても一覧は返す（持ち主にしか見えない）", async () => {
        mockDdbSend.mockResolvedValueOnce(photo());
        mockReadUserList.mockResolvedValueOnce(["a"]);
        mockHidden.mockRejectedValueOnce(new Error("boom"));
        expect((await invoke(ev("owner", "p1"))).statusCode).toBe(200);
    });

    it("読み込みが落ちたら 500", async () => {
        mockDdbSend.mockRejectedValueOnce(new Error("boom"));
        expect((await invoke(ev("owner", "p1"))).statusCode).toBe(500);
    });
});

describe("readOffset", () => {
    it("数でない・負・大きすぎる値は 0", () => {
        expect(readOffset(undefined)).toBe(0);
        expect(readOffset("abc")).toBe(0);
        expect(readOffset("-5")).toBe(0);
        expect(readOffset("99999")).toBe(0);
        expect(readOffset("50")).toBe(50);
    });
});

describe("noteLiker", () => {
    it("書き込みが落ちても投げない（いいねそのものは失敗させない）", async () => {
        mockUpdateUserList.mockRejectedValueOnce(new Error("boom"));
        await expect(noteLiker("p1", "u1", true)).resolves.toBeUndefined();
    });

    it("行は likers#<写真ID>。足すときは先頭へ、外すときは抜く", async () => {
        await noteLiker("p1", "u1", true);
        await noteLiker("p1", "u1", false);
        const [[row, , , add], [, , , remove]] = mockUpdateUserList.mock.calls as unknown as
            [string, string, number, (l: string[]) => string[] | null][];
        expect(row).toBe("likers#p1");
        expect(add(["x"])).toEqual(["u1", "x"]);
        expect(remove(["x", "u1"])).toEqual(["x"]);
        expect(remove(["x"])).toBeNull();
    });
});
