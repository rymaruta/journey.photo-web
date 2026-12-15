import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("../liveCaller", async (orig) => ({
    ...(await orig<typeof import("../liveCaller")>()),
    assertLiveCaller: async () => null,
    readLiveCaller: async () => ({ row: undefined }),
}));

/**
 * 旅の一冊の「その日のことば」（`dayWords.ts`）。
 *
 * 固定したいこと:
 *  1. **本人だけが読める** ——行 ID は JWT の `sub` からしか作らない
 *  2. 書く、直す、空で消す。同じ文なら書かない
 *  3. 日付と長さを確かめる。長すぎる文は**切らずに断る**
 *  4. 日数の上限では**古い日を落とさずに断る**
 *  5. 書けなかったら 200 を返さない
 */
const mockDdbSend = vi.hoisted(() => vi.fn());
vi.mock("../dynamodb", () => ({
    ddb: { send: mockDdbSend },
    PHOTOS_TABLE: "photos-test",
    USER_INDEX: "userId-createdAt-index",
}));

const { handler, isDayKey, cleanDayText, DAY_WORDS_MAX_CHARS, DAY_WORDS_MAX_DAYS } = await import("../dayWords");

type AnyEvent = Parameters<typeof handler>[0];

const ev = (sub: string, routeKey: string, extra: Record<string, unknown> = {}) =>
    ({
        routeKey,
        requestContext: { authorizer: { jwt: { claims: { sub } } }, http: { method: routeKey.split(" ")[0] } },
        ...extra,
    }) as unknown as AnyEvent;

const run = async (e: AnyEvent) =>
    (await handler(e, {} as never, () => undefined)) as { statusCode: number; body: string; headers?: Record<string, string> };

const put = (sub: string, day: string, body: unknown) =>
    ev(sub, "PUT /user/day-words/{day}", { pathParameters: { day }, body: JSON.stringify(body) });

const input = (i: number) => (mockDdbSend.mock.calls[i][0] as { input: Record<string, unknown> }).input;

beforeEach(() => { mockDdbSend.mockReset(); });

describe("読む（GET /user/day-words）", () => {
    it("自分の行だけを読み、形の違う値は落とす", async () => {
        mockDdbSend.mockResolvedValueOnce({
            Item: { words: { "2026-09-12": "雨の金沢。", "bad": "x", "2026-09-13": 3, "2026-02-30": "ない日" } },
        });
        const res = await run(ev("u1", "GET /user/day-words", { queryStringParameters: { uid: "u2" }, pathParameters: { uid: "u2" } }));
        expect(res.statusCode).toBe(200);
        expect(input(0).Key).toEqual({ id: "daywords#u1" });
        expect(JSON.parse(res.body)).toEqual({ words: { "2026-09-12": "雨の金沢。" } });
        expect(res.headers?.["Cache-Control"]).toBe("private, no-store");
    });

    it("行が無ければ空", async () => {
        mockDdbSend.mockResolvedValueOnce({});
        const res = await run(ev("u1", "GET /user/day-words"));
        expect(JSON.parse(res.body)).toEqual({ words: {} });
    });

    it("読めなかったら 500（空を正しい答えのように返さない）", async () => {
        mockDdbSend.mockRejectedValueOnce(new Error("boom"));
        const res = await run(ev("u1", "GET /user/day-words"));
        expect(res.statusCode).toBe(500);
    });
});

describe("書く（PUT /user/day-words/{day}）", () => {
    it("新しい日を足す。行は本人の sub から作る", async () => {
        mockDdbSend.mockResolvedValueOnce({ Item: { words: { "2026-09-12": "一日目" }, rev: 1 } }).mockResolvedValueOnce({});
        const res = await run(put("u1", "2026-09-13", { text: "  二日目は海へ。\r\n\n\n\n夕方は寒かった。 ", uid: "u2" }));
        expect(res.statusCode).toBe(200);
        expect(input(1).Item).toMatchObject({
            id: "daywords#u1", uid: "u1", rev: 2,
            words: { "2026-09-12": "一日目", "2026-09-13": "二日目は海へ。\n\n夕方は寒かった。" },
        });
        expect(JSON.parse(res.body).words["2026-09-13"]).toBe("二日目は海へ。\n\n夕方は寒かった。");
    });

    it("同じ文なら書かない", async () => {
        mockDdbSend.mockResolvedValueOnce({ Item: { words: { "2026-09-12": "一日目" }, rev: 1 } });
        const res = await run(put("u1", "2026-09-12", { text: "一日目" }));
        expect(res.statusCode).toBe(200);
        expect(mockDdbSend).toHaveBeenCalledTimes(1);
    });

    it("空の文はその日を消す", async () => {
        mockDdbSend.mockResolvedValueOnce({ Item: { words: { "2026-09-12": "一日目", "2026-09-13": "二日目" }, rev: 4 } }).mockResolvedValueOnce({});
        const res = await run(put("u1", "2026-09-12", { text: "   " }));
        expect(res.statusCode).toBe(200);
        expect((input(1).Item as { words: unknown }).words).toEqual({ "2026-09-13": "二日目" });
        expect(JSON.parse(res.body)).toEqual({ words: { "2026-09-13": "二日目" } });
    });

    it("日付と本文の形が違えば断る（書かない）", async () => {
        for (const e of [
            put("u1", "2026-9-12", { text: "a" }),
            put("u1", "2026-02-30", { text: "a" }),
            put("u1", "daywords#u2", { text: "a" }),
            put("u1", "2026-09-12", { text: 3 }),
            put("u1", "2026-09-12", null),
            ev("u1", "PUT /user/day-words/{day}", { pathParameters: { day: "2026-09-12" }, body: "{" }),
        ]) {
            expect((await run(e)).statusCode).toBe(400);
        }
        expect(mockDdbSend).not.toHaveBeenCalled();
    });

    it("長すぎる文は切らずに断る（絵文字も1字に数える）", async () => {
        const ok = "🍁".repeat(DAY_WORDS_MAX_CHARS);
        expect(cleanDayText(ok)).toBe(ok);
        const res = await run(put("u1", "2026-09-12", { text: ok + "あ" }));
        expect(res.statusCode).toBe(400);
        expect(JSON.parse(res.body).code).toBe("too_long");
        expect(mockDdbSend).not.toHaveBeenCalled();
    });

    it("日数の上限では古い日を落とさずに断る。今ある日は直せる", async () => {
        const words: Record<string, string> = {};
        for (let i = 0; i < DAY_WORDS_MAX_DAYS; i++) {
            const d = new Date(Date.UTC(2020, 0, 1 + i));
            words[d.toISOString().slice(0, 10)] = "x";
        }
        mockDdbSend.mockResolvedValueOnce({ Item: { words, rev: 9 } });
        const full = await run(put("u1", "2030-01-01", { text: "新しい日" }));
        expect(full.statusCode).toBe(409);
        expect(mockDdbSend).toHaveBeenCalledTimes(1);

        mockDdbSend.mockReset();
        mockDdbSend.mockResolvedValueOnce({ Item: { words, rev: 9 } }).mockResolvedValueOnce({});
        const edit = await run(put("u1", "2020-01-01", { text: "直した" }));
        expect(edit.statusCode).toBe(200);
    });

    it("書けなかったら 200 を返さない", async () => {
        mockDdbSend.mockResolvedValueOnce({ Item: { words: {}, rev: 1 } }).mockRejectedValueOnce(new Error("boom"));
        const res = await run(put("u1", "2026-09-12", { text: "a" }));
        expect(res.statusCode).toBe(500);
    });

    it("向きの上書きなどの書式の制御文字は落とす", () => {
        expect(cleanDayText("a‮b\u0007c")).toBe("abc");
    });
});

describe("日付の形", () => {
    it("暦にある日だけ", () => {
        expect(isDayKey("2024-02-29")).toBe(true);
        expect(isDayKey("2025-02-29")).toBe(false);
        expect(isDayKey("2026-13-01")).toBe(false);
        expect(isDayKey("2026-09-12x")).toBe(false);
    });
});

it("知らない道は 404", async () => {
    expect((await run(ev("u1", "DELETE /user/day-words/{day}"))).statusCode).toBe(404);
});
