import { describe, it, expect, vi, beforeEach } from "vitest";

// 退会の確かめ（`liveCaller.ts`）は生きている本人として通す。ここで見たいのは口の中身で、
// 墓石の 410 は `liveCaller.test.ts`・`liveCallerGuard.test.ts` が見る
vi.mock("../liveCaller", async (orig) => ({
    ...(await orig<typeof import("../liveCaller")>()),
    assertLiveCaller: async () => null,
    readLiveCaller: async () => ({ row: undefined }),
}));

const mockDdbSend = vi.hoisted(() => vi.fn());

vi.mock("../dynamodb", () => ({
    ddb: { send: mockDdbSend },
    PHOTOS_TABLE: "photos-test",
    USER_INDEX: "userId-createdAt-index",
}));

const { registerDevice, unregisterDevice, deviceTokens, forgetTokens, devicesId, deviceOwnerId,
    isDeviceToken, normalizeDeviceToken, DEVICES_MAX, deviceTargets, tokensAtLevel, PUSH_KEYS_LATEST, isTimeZone } = await import("../devices");

type Result = { statusCode: number; headers?: Record<string, string>; body: string };
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const invoke = (h: unknown, e: unknown): Promise<Result> => (h as any)(e);

const TOKEN = "a".repeat(64);
const OTHER = "b".repeat(64);

function ev(sub: string | undefined, body: unknown) {
    return {
        requestContext: { authorizer: { jwt: { claims: { sub } } } },
        body: typeof body === "string" ? body : JSON.stringify(body),
    };
}

beforeEach(() => {
    mockDdbSend.mockReset();
});

/**
 * **鍵と種類で選ぶ。呼び出しの添字で拾わない。**
 * 添字で拾っていたら、持ち主の逆引きを1本足した時点で2件壊れた
 * （CLAUDE.md の「間に読み取りが1つ増えるだけで全部のテストが壊れる」）。
 */
type Cmd = { constructor: { name: string }; input: Record<string, unknown> & { Key?: { id?: string } } };
const cmds = () => mockDdbSend.mock.calls.map((c) => c[0] as Cmd);
const onKey = (id: string) => cmds().filter((c) => c.input.Key?.id === id);
const withExpr = (id: string, needle: string) =>
    onKey(id).find((c) => String(c.input.UpdateExpression ?? "").includes(needle));

/** 持ち主の逆引き（`ALL_OLD`）が返す世界。それ以外は `extra` で足す */
function serve(previousOwner: string | undefined, extra: (cmd: Cmd) => unknown = () => ({})) {
    mockDdbSend.mockImplementation((cmd: Cmd) => {
        if (cmd.input.Key?.id?.startsWith("devicetoken#")) {
            return Promise.resolve(previousOwner ? { Attributes: { uid: previousOwner } } : {});
        }
        return Promise.resolve(extra(cmd) ?? {});
    });
}

describe("端末トークンの形", () => {
    it("16進の長い文字列だけを受ける", () => {
        expect(isDeviceToken(TOKEN)).toBe(true);
        // **短すぎ・記号入り・空は弾く。** 何でも保存すると、送るたびに
        // APNs から 400 が返る宛先が溜まる
        expect(isDeviceToken("zzzz")).toBe(false);
        expect(isDeviceToken(`${TOKEN}../../etc`)).toBe(false);
        expect(isDeviceToken("")).toBe(false);
        expect(isDeviceToken(undefined)).toBe(false);
    });
});

describe("登録", () => {
    it("未ログインは 401", async () => {
        const res = await invoke(registerDevice, ev(undefined, { token: TOKEN }));
        expect(res.statusCode).toBe(401);
        expect(mockDdbSend).not.toHaveBeenCalled();
    });

    it("不正なトークンは 400（保存しない）", async () => {
        const res = await invoke(registerDevice, ev("u1", { token: "nope" }));
        expect(res.statusCode).toBe(400);
        expect(mockDdbSend).not.toHaveBeenCalled();
    });

    it("Set に ADD で足す（同じ端末を二度登録しても増えない形）", async () => {
        serve(undefined, (c) => (c.constructor.name === "GetCommand" ? { Item: { tokens: new Set([TOKEN]) } } : {}));
        const res = await invoke(registerDevice, ev("u1", { token: TOKEN }));

        expect(res.statusCode).toBe(200);
        const update = withExpr(devicesId("u1"), "ADD #tokens :token")!;
        expect(update, "自分の行に ADD していない").toBeTruthy();
        expect((update.input.ExpressionAttributeValues as Record<string, unknown>)[":token"]).toEqual(new Set([TOKEN]));
    });

    it("上限を超えたら外すが、いま登録した1台は必ず残す", async () => {
        const many = Array.from({ length: DEVICES_MAX + 2 }, (_, i) => `${i}`.padStart(64, "c"));
        serve(undefined, (c) => (c.constructor.name === "GetCommand"
            ? { Item: { tokens: new Set([...many, TOKEN]) } } : {}));
        await invoke(registerDevice, ev("u1", { token: TOKEN }));

        const del = withExpr(devicesId("u1"), "DELETE #tokens")!;
        expect(del, "溢れたのに外していない").toBeTruthy();
        const dropped = (del.input.ExpressionAttributeValues as Record<string, Set<string>>)[":dead"];
        expect(dropped.has(TOKEN), "いま登録した1台を外している").toBe(false);
    });

    // 数えるのは `ADD` の直後。結果整合の読みだと切り詰めが飛ぶ／削り過ぎる
    it("数える読みは強整合", async () => {
        serve(undefined, (c) => (c.constructor.name === "GetCommand" ? { Item: { tokens: new Set([TOKEN]) } } : {}));
        await invoke(registerDevice, ev("u1", { token: TOKEN }));
        const get = cmds().find((c) => c.constructor.name === "GetCommand" && c.input.Key?.id === devicesId("u1"))!;
        expect(get.input.ConsistentRead).toBe(true);
    });
});

/**
 * 🔴 **同じ端末を別の人が使ったとき、前の人宛ての通知が届かないこと。**
 *
 * 解除は端末側からしか呼べないので、強制ログアウト・クラッシュ・アプリ削除・
 * 通信断では `devices#前の人` にトークンが残る。APNs はそのトークンを有効な
 * ものとして 200 を返すので、**410 では絶対に消えない**。
 */
describe("持ち主の付け替え", () => {
    it("前の持ち主から外してから、自分に足す", async () => {
        serve("u-old");
        await invoke(registerDevice, ev("u1", { token: TOKEN }));

        // 逆引きを自分に書き換えている
        const own = withExpr(deviceOwnerId(TOKEN), "SET uid = :uid")!;
        expect(own, "持ち主の行を書いていない").toBeTruthy();
        expect((own.input.ExpressionAttributeValues as Record<string, unknown>)[":uid"]).toBe("u1");
        expect(own.input.ReturnValues, "古い持ち主を読み取っていない").toBe("ALL_OLD");

        // 前の持ち主の集合から落としている
        const del = withExpr(devicesId("u-old"), "DELETE #tokens")!;
        expect(del, "前の持ち主に残したまま").toBeTruthy();
        expect((del.input.ExpressionAttributeValues as Record<string, Set<string>>)[":dead"].has(TOKEN)).toBe(true);

        // **順番**: 外すのが先（あとにすると、外す前に相手へ飛ぶ窓が残る）
        const ids = cmds().map((c) => c.input.Key?.id);
        expect(ids.indexOf(devicesId("u-old"))).toBeLessThan(ids.lastIndexOf(devicesId("u1")));
    });

    it("同じ人が登録し直したときは、何も外さない", async () => {
        serve("u1");
        await invoke(registerDevice, ev("u1", { token: TOKEN }));
        expect(withExpr(devicesId("u1"), "DELETE #tokens"), "自分から外している").toBeUndefined();
    });

    it("初めての端末なら、外す相手が居ない", async () => {
        serve(undefined);
        await invoke(registerDevice, ev("u1", { token: TOKEN }));
        expect(cmds().some((c) => String(c.input.UpdateExpression ?? "").includes("DELETE #tokens"))).toBe(false);
    });

    // **失敗しても登録は続ける**（止めると通知が1つも届かない）
    it("付け替えが転んでも 200 で、自分への登録は済ませる", async () => {
        mockDdbSend.mockImplementation((cmd: Cmd) =>
            cmd.input.Key?.id?.startsWith("devicetoken#")
                ? Promise.reject(new Error("throttled"))
                : Promise.resolve({}));
        const res = await invoke(registerDevice, ev("u1", { token: TOKEN }));
        expect(res.statusCode).toBe(200);
        expect(withExpr(devicesId("u1"), "ADD #tokens :token"), "登録を飛ばしている").toBeTruthy();
    });

    // 16進なので大文字小文字は同じ端末。Set では別メンバーになる
    it("大文字で来ても小文字に畳んで扱う", async () => {
        expect(normalizeDeviceToken(" " + TOKEN.toUpperCase() + " ")).toBe(TOKEN);
        serve(undefined);
        await invoke(registerDevice, ev("u1", { token: TOKEN.toUpperCase() }));
        const own = cmds().find((c) => c.input.Key?.id?.startsWith("devicetoken#"))!;
        expect(own.input.Key?.id).toBe(deviceOwnerId(TOKEN));
    });
});

describe("解除", () => {
    // 本文の読みを共通の関数に寄せたとき、400 の配線を見張る（2026-12-10）
    it("本文が JSON として壊れていたら 400（ログアウトの後始末でも、読めない本文は断る）", async () => {
        const res = await invoke(unregisterDevice, ev("u1", "{not json"));
        expect({ statusCode: res.statusCode, headers: res.headers, body: JSON.parse(res.body) }).toStrictEqual({
            statusCode: 400, headers: { "Content-Type": "application/json" }, body: { error: "不正なリクエスト" },
        });
        expect(mockDdbSend).not.toHaveBeenCalled();
    });

    it("外す（DELETE で Set から抜く）", async () => {
        mockDdbSend.mockResolvedValueOnce({});
        const res = await invoke(unregisterDevice, ev("u1", { token: TOKEN }));

        expect(res.statusCode).toBe(200);
        const del = mockDdbSend.mock.calls[0][0].input;
        expect(del.ExpressionAttributeValues[":dead"]).toEqual(new Set([TOKEN]));
    });

    /// **ログアウトの後始末なので、止めない。**
    it("知らないトークンでも 200（ログアウトを止めない）", async () => {
        const res = await invoke(unregisterDevice, ev("u1", { token: "" }));
        expect(res.statusCode).toBe(200);
        expect(mockDdbSend).not.toHaveBeenCalled();
    });
});

describe("読み出し", () => {
    it("Set を配列にして返す", async () => {
        mockDdbSend.mockResolvedValueOnce({ Item: { tokens: new Set([TOKEN, OTHER]) } });
        expect((await deviceTokens("u1")).sort()).toEqual([TOKEN, OTHER].sort());
    });

    /// **引けなければ空**（通知が飛ばないだけで、本体は止めない）。
    it("引けなくても投げない", async () => {
        mockDdbSend.mockRejectedValueOnce(new Error("boom"));
        expect(await deviceTokens("u1")).toEqual([]);
    });

    it("無効なトークンだけを外す（形が違うものは送らない）", async () => {
        mockDdbSend.mockResolvedValueOnce({});
        await forgetTokens("u1", [TOKEN, "nope"]);
        const del = mockDdbSend.mock.calls[0][0].input;
        expect(del.ExpressionAttributeValues[":dead"]).toEqual(new Set([TOKEN]));
    });

    it("外すものが無ければ書きに行かない", async () => {
        await forgetTokens("u1", ["nope"]);
        expect(mockDdbSend).not.toHaveBeenCalled();
    });
});

/**
 * 文言の段（`pushKeys`・2026-11-15 札 #618）。段 2 の鍵を持つアプリの端末だけを `keys2Tokens` に置き、
 * コメントへの返信・メンションはその端末にだけ送る（`notify.ts` の `PUSH_MIN_KEYS`）。
 */
describe("文言の段", () => {
    const row = (tokens: string[], keys2: string[] = []) => (c: Cmd) =>
        (c.constructor.name === "GetCommand"
            ? { Item: { tokens: new Set(tokens), ...(keys2.length ? { keys2Tokens: new Set(keys2) } : {}) } } : {});
    const updates = () => cmds().filter((c) => c.constructor.name === "UpdateCommand");

    it("pushKeys 2 なら、同じ1回の書き込みで keys2Tokens にも足す", async () => {
        serve(undefined, row([TOKEN], [TOKEN]));
        await invoke(registerDevice, ev("u1", { token: TOKEN, pushKeys: 2 }));
        const update = withExpr(devicesId("u1"), "ADD #tokens :token, #k2 :token")!;
        expect(update, "段 2 の印を足していない").toBeTruthy();
        expect((update.input.ExpressionAttributeNames as Record<string, string>)["#k2"]).toBe("keys2Tokens");
        // 書き込みは今と同じ本数（持ち主の付け替え1・自分の行1）。掃除は印が要るときだけ
        expect(updates()).toHaveLength(2);
    });

    it("pushKeys を送らない古いアプリは、印を足さない（書き込みも増やさない）", async () => {
        serve(undefined, row([TOKEN]));
        await invoke(registerDevice, ev("u1", { token: TOKEN }));
        expect(withExpr(devicesId("u1"), "#k2"), "古いアプリに印を足した・掃除を書いた").toBeFalsy();
        expect(updates()).toHaveLength(2);
    });

    it("同じ端末に古いアプリを入れ直した（段 1 で登録し直した）ら、印から外す", async () => {
        serve(undefined, row([TOKEN], [TOKEN]));
        await invoke(registerDevice, ev("u1", { token: TOKEN }));
        const del = withExpr(devicesId("u1"), "DELETE #k2")!;
        expect(del, "古いアプリの端末に印が残る").toBeTruthy();
        expect((del.input.ExpressionAttributeValues as Record<string, Set<string>>)[":stale2"]).toEqual(new Set([TOKEN]));
    });

    it("tokens から外れた端末の印は掃除する", async () => {
        serve(undefined, row([TOKEN], [TOKEN, OTHER]));
        await invoke(registerDevice, ev("u1", { token: TOKEN, pushKeys: 2 }));
        const del = withExpr(devicesId("u1"), "DELETE #k2")!;
        expect((del.input.ExpressionAttributeValues as Record<string, Set<string>>)[":stale2"]).toEqual(new Set([OTHER]));
    });

    it("段 2 を求めたら、印のある端末だけを返す（無ければ空）", async () => {
        serve(undefined, row([TOKEN, OTHER], [OTHER]));
        expect(await deviceTokens("u1", false, 2)).toEqual([OTHER]);
        expect(await deviceTokens("u1")).toEqual([TOKEN, OTHER]);
        serve(undefined, row([TOKEN]));
        expect(await deviceTokens("u1", false, 2)).toEqual([]);
    });
});

/**
 * 段 3（2026-12-12）: 夜のいいねとフォローを朝にまとめる鍵を持つアプリ。`keys3Tokens` に置き、時間帯（`tz`）も
 * 同じ1回の書き込みで置く（`nightQueue.ts`）。
 */
describe("段 3 と時間帯", () => {
    const row = (tokens: string[], keys2: string[] = [], keys3: string[] = [], tz?: string) => (c: Cmd) =>
        (c.constructor.name === "GetCommand"
            ? { Item: {
                tokens: new Set(tokens),
                ...(keys2.length ? { keys2Tokens: new Set(keys2) } : {}),
                ...(keys3.length ? { keys3Tokens: new Set(keys3) } : {}),
                ...(tz ? { tz } : {}),
            } } : {});
    const updates = () => cmds().filter((c) => c.constructor.name === "UpdateCommand");
    const names = (c: Cmd) => c.input.ExpressionAttributeNames as Record<string, string>;
    const values = (c: Cmd) => c.input.ExpressionAttributeValues as Record<string, unknown>;

    it("pushKeys 3 なら、同じ1回の書き込みで keys2Tokens と keys3Tokens に足し、時間帯も置く", async () => {
        serve(undefined, row([TOKEN], [TOKEN], [TOKEN], "Asia/Tokyo"));
        const res = await invoke(registerDevice, ev("u1", { token: TOKEN, pushKeys: 3, timeZone: "America/Los_Angeles" }));
        expect(res.statusCode).toBe(200);
        const update = withExpr(devicesId("u1"), "ADD #tokens :token, #k2 :token, #k3 :token")!;
        expect(update, "段 3 の印を足していない").toBeTruthy();
        expect(String(update.input.UpdateExpression)).toContain("#tz = :tz");
        expect(names(update)["#k3"]).toBe("keys3Tokens");
        expect(names(update)["#tz"]).toBe("tz");
        expect(values(update)[":tz"]).toBe("America/Los_Angeles");
        // 書き込みは今と同じ本数（持ち主の付け替え1・自分の行1）
        expect(updates()).toHaveLength(2);
    });

    it("使えない時間帯は黙って捨てる（登録は成功・時間帯は書かない）", async () => {
        for (const timeZone of ["Mars/Base", "", 42, "A".repeat(65)]) {
            mockDdbSend.mockReset();
            serve(undefined, row([TOKEN]));
            const res = await invoke(registerDevice, ev("u1", { token: TOKEN, pushKeys: 3, timeZone }));
            expect(res.statusCode, String(timeZone)).toBe(200);
            const update = withExpr(devicesId("u1"), "ADD #tokens")!;
            expect(String(update.input.UpdateExpression), String(timeZone)).not.toContain("#tz");
            expect(values(update)[":tz"]).toBeUndefined();
        }
    });

    it("段 2 のアプリは keys3Tokens に足さない", async () => {
        serve(undefined, row([TOKEN], [TOKEN]));
        await invoke(registerDevice, ev("u1", { token: TOKEN, pushKeys: 2 }));
        expect(withExpr(devicesId("u1"), "#k3"), "段 2 の端末に段 3 の印を付けた").toBeFalsy();
    });

    it("段 2 で登録し直した端末は段 3 の印から外す（段 2 の印は残す）", async () => {
        serve(undefined, row([TOKEN], [TOKEN], [TOKEN]));
        await invoke(registerDevice, ev("u1", { token: TOKEN, pushKeys: 2 }));
        const del = withExpr(devicesId("u1"), "DELETE")!;
        expect(del.input.UpdateExpression).toBe("DELETE #k3 :stale3");
        expect(values(del)[":stale3"]).toEqual(new Set([TOKEN]));
    });

    it("tokens から外れた端末は、段 2 と段 3 の印を1回の書き込みで外す", async () => {
        serve(undefined, row([TOKEN], [TOKEN, OTHER], [TOKEN, OTHER]));
        await invoke(registerDevice, ev("u1", { token: TOKEN, pushKeys: 3 }));
        const dels = updates().filter((c) => String(c.input.UpdateExpression).startsWith("DELETE"));
        expect(dels).toHaveLength(1);
        expect(dels[0].input.UpdateExpression).toBe("DELETE #k2 :stale2, #k3 :stale3");
        expect(values(dels[0])[":stale2"]).toEqual(new Set([OTHER]));
        expect(values(dels[0])[":stale3"]).toEqual(new Set([OTHER]));
    });

    it("段 3 を求めたら印のある端末だけ。送る側は段と時間帯を1回で読む", async () => {
        serve(undefined, row([TOKEN, OTHER], [OTHER], [OTHER], "Europe/Paris"));
        expect(await deviceTokens("u1", false, 3)).toEqual([OTHER]);
        const r = await deviceTargets("u1");
        expect(r).toEqual({ tokens: [TOKEN, OTHER], keys2: new Set([OTHER]), keys3: new Set([OTHER]), keys4: new Set(), tz: "Europe/Paris" });
        expect(tokensAtLevel(r, 3)).toEqual([OTHER]);
        expect(tokensAtLevel(r, 1)).toEqual([TOKEN, OTHER]);
    });

    it("最新の段は 4", () => {
        expect(PUSH_KEYS_LATEST).toBe(4);
        expect(isTimeZone("Asia/Tokyo")).toBe(true);
        expect(isTimeZone("Nowhere/Land")).toBe(false);
    });
});

/**
 * 段 4（2026-12-14・journey.photo-ios#901）: コメントで呼んだ知らせの鍵を持つアプリ。`keys4Tokens` に置く。
 * 段 4 の端末は段 2・段 3 の印にも入る（低い段の種類も受け取る）
 */
describe("段 4", () => {
    const updates = () => cmds().filter((c) => c.constructor.name === "UpdateCommand");
    const names = (c: Cmd) => c.input.ExpressionAttributeNames as Record<string, string>;
    const values = (c: Cmd) => c.input.ExpressionAttributeValues as Record<string, unknown>;

    it("pushKeys 4 なら、同じ1回の書き込みで段 2〜4 の印に足す", async () => {
        serve(undefined, (c: Cmd) => (c.constructor.name === "GetCommand"
            ? { Item: { tokens: new Set([TOKEN]), keys2Tokens: new Set([TOKEN]), keys3Tokens: new Set([TOKEN]), keys4Tokens: new Set([TOKEN]) } }
            : {}));
        const res = await invoke(registerDevice, ev("u1", { token: TOKEN, pushKeys: 4 }));
        expect(res.statusCode).toBe(200);
        const update = withExpr(devicesId("u1"), "ADD #tokens :token, #k2 :token, #k3 :token, #k4 :token")!;
        expect(names(update)["#k4"]).toBe("keys4Tokens");
        expect(updates().some((c) => String(c.input.UpdateExpression).startsWith("DELETE")), "残すべき印を消した").toBe(false);
    });

    it("同じ端末を段 3 のアプリで登録し直したら、段 4 の印だけ外す", async () => {
        serve(undefined, (c: Cmd) => (c.constructor.name === "GetCommand"
            ? { Item: { tokens: new Set([TOKEN]), keys2Tokens: new Set([TOKEN]), keys3Tokens: new Set([TOKEN]), keys4Tokens: new Set([TOKEN]) } }
            : {}));
        await invoke(registerDevice, ev("u1", { token: TOKEN, pushKeys: 3 }));
        const del = withExpr(devicesId("u1"), "DELETE")!;
        expect(del.input.UpdateExpression).toBe("DELETE #k4 :stale4");
        expect(values(del)[":stale4"]).toEqual(new Set([TOKEN]));
    });

    it("段 4 の種類は段 4 の端末にだけ送る", () => {
        const r = { tokens: [TOKEN, OTHER], keys2: new Set([TOKEN, OTHER]), keys3: new Set([TOKEN, OTHER]), keys4: new Set([OTHER]) };
        expect(tokensAtLevel(r, 4)).toEqual([OTHER]);
        expect(tokensAtLevel(r, 3)).toEqual([TOKEN, OTHER]);
    });
});
