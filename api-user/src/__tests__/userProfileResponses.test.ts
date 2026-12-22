import { describe, it, expect, vi, beforeEach } from "vitest";
import { marshall } from "@aws-sdk/util-dynamodb";
import { shaped, PROFILE_RULES, PUBLIC_PROFILE_RULES, JSON_ONLY } from "./fixtures/responseShape";

// プロフィールの口（`userProfile.ts`）の応答そのものを照らす（共通の関数に寄せたときの
// 付け忘れの見張り、2026-12-10）。ほかの試験ファイルが通らない道だけをここで通す。
// ほかの試験は `shaped(…, PROFILE_RULES)` で、通る道すべての形を毎回照らしている

const mockSend = vi.hoisted(() => vi.fn());
vi.mock("@aws-sdk/client-dynamodb", () => {
    const make = (type: string) => class {
        type = type;
        input: Record<string, unknown>;
        constructor(input: Record<string, unknown>) { this.input = input; }
    };
    return {
        DynamoDBClient: class { send = mockSend; },
        GetItemCommand: make("Get"),
        PutItemCommand: make("Put"),
        DeleteItemCommand: make("Delete"),
    };
});

const { getMyProfile, updateMyProfile, getPublicProfile } = await import("../userProfile");

type Result = { statusCode: number; headers?: Record<string, string>; body: string };
type Cmd = { type: string; input: { Key?: Record<string, { S?: string }>; Item?: Record<string, { S?: string }> } };
/* eslint-disable @typescript-eslint/no-explicit-any */
const getMine = (): Promise<Result> => (shaped(getMyProfile, PROFILE_RULES) as any)({ requestContext: { authorizer: { jwt: { claims: { sub: "u1" } } } } });
const update = (body: string): Promise<Result> => (shaped(updateMyProfile, PROFILE_RULES) as any)({ requestContext: { authorizer: { jwt: { claims: { sub: "u1" } } } }, body });
const getPublic = (pathParameters?: Record<string, string>): Promise<Result> => (shaped(getPublicProfile, PUBLIC_PROFILE_RULES) as any)({ pathParameters });
/* eslint-enable @typescript-eslint/no-explicit-any */
const err = (statusCode: number, error: string) => ({ statusCode, headers: JSON_ONLY, body: JSON.stringify({ error }) });
const keyOf = (c: Cmd) => String(c.input.Key?.userId?.S ?? c.input.Item?.userId?.S ?? "");
const withQuietLog = async <T>(fn: () => Promise<T>): Promise<T> => {
    const quiet = vi.spyOn(console, "error").mockImplementation(() => undefined);
    try { return await fn(); } finally { quiet.mockRestore(); }
};

beforeEach(() => {
    mockSend.mockReset().mockImplementation(async (c: Cmd) =>
        c.type === "Get" && keyOf(c) === "u1" ? { Item: marshall({ userId: "u1", displayName: "旅人" }) } : {});
});

describe("プロフィールの口の応答の形", () => {
    it("getMyProfile: 読めなければ 500", async () => {
        mockSend.mockReset().mockRejectedValue(new Error("boom"));
        expect(await withQuietLog(getMine)).toStrictEqual(err(500, "取得に失敗しました"));
    });

    it("updateMyProfile: 壊れた本文は 400 で、何も読み書きしない", async () => {
        expect(await update("{")).toStrictEqual(err(400, "不正なリクエスト"));
        expect(mockSend).not.toHaveBeenCalled();
    });

    it("updateMyProfile: ほかの人が使っているユーザー名は 409", async () => {
        mockSend.mockImplementation(async (c: Cmd) => {
            const key = keyOf(c);
            if (key === "username#taken_name") {
                if (c.type === "Put") throw Object.assign(new Error("cond"), { name: "ConditionalCheckFailedException" });
                return { Item: marshall({ userId: key, ownerId: "someone-else" }) };
            }
            return c.type === "Get" && key === "u1" ? { Item: marshall({ userId: "u1", displayName: "旅人" }) } : {};
        });
        expect(await update(JSON.stringify({ username: "taken_name" }))).toStrictEqual(err(409, "そのユーザー名は既に使われています"));
    });

    it("getPublicProfile: userId なしは 400、読めなければ 500", async () => {
        expect(await getPublic()).toStrictEqual(err(400, "userIdが必要です"));
        mockSend.mockReset().mockRejectedValue(new Error("boom"));
        expect(await withQuietLog(() => getPublic({ userId: "u1" }))).toStrictEqual(err(500, "取得に失敗しました"));
    });

    it("getPublicProfile: 公開の形を Content-Type だけで返す", async () => {
        const res = await getPublic({ userId: "u1" });
        expect(res.statusCode).toBe(200);
        expect(res.headers).toStrictEqual(JSON_ONLY);
        expect(JSON.parse(res.body)).toMatchObject({ userId: "u1", displayName: "旅人" });
    });
});
