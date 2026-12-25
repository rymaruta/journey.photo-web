import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

/**
 * 夜に止めたいいねとフォローを、朝に1通にまとめる（2026-12-12・`nightSummary.ts`）。
 * 純粋な部分（夜の判定、行の番号、まとめの中身、鍵の選び方）と、毎時の仕事の流れ（送る、控えを消す）を見る。
 */
const mockDdbSend = vi.hoisted(() => vi.fn());
vi.mock("../dynamodb", () => ({ ddb: { send: mockDdbSend }, PHOTOS_TABLE: "photos-test" }));
const mockHidden = vi.hoisted(() => vi.fn<(uid: string) => Promise<Set<string>>>(async () => new Set()));
vi.mock("../blockCheck", async (importActual) => ({
    ...(await importActual<typeof import("../blockCheck")>()),
    isBlocked: async () => false,
    hiddenUserIds: (uid: string) => mockHidden(uid),
}));
const mockSend = vi.hoisted(() => vi.fn<(...a: unknown[]) => Promise<{ sent: number; invalid: string[] }>>(async () => ({ sent: 1, invalid: [] })));
vi.mock("../apns", () => ({ apnsConfigured: () => true, sendPush: (...a: unknown[]) => mockSend(...a) }));
vi.stubEnv("USERS_TABLE", "users-test");

const { isQuietHour, localHour, nightQueueShard, nightQueueShards, nightQueueId, DEFAULT_TIME_ZONE } = await import("../nightQueue");
const { buildNightSummary, nightLocKey, sendNightSummaries } = await import("../nightSummary");

const LA = "America/Los_Angeles";

describe("夜の判定", () => {
    const tokyo = (hhmm: string) => new Date(`2026-12-12T${hhmm}:00+09:00`);

    it("23:00 から 6:59 までが夜（日本の時間）", () => {
        expect(isQuietHour(tokyo("22:59"), "Asia/Tokyo")).toBe(false);
        expect(isQuietHour(tokyo("23:00"), "Asia/Tokyo")).toBe(true);
        expect(isQuietHour(tokyo("00:00"), "Asia/Tokyo")).toBe(true);
        expect(isQuietHour(tokyo("06:59"), "Asia/Tokyo")).toBe(true);
        expect(isQuietHour(tokyo("07:00"), "Asia/Tokyo")).toBe(false);
    });

    it("時間帯が無ければ日本の時間で見る", () => {
        expect(DEFAULT_TIME_ZONE).toBe("Asia/Tokyo");
        expect(isQuietHour(tokyo("23:00"), undefined)).toBe(true);
        expect(localHour(tokyo("00:30"), undefined)).toBe(0);
    });

    it("ほかの時間帯でも、その土地の時間で見る", () => {
        const laAt = (hhmm: string) => new Date(`2026-12-12T${hhmm}:00-08:00`);
        expect(isQuietHour(laAt("22:59"), LA)).toBe(false);
        expect(isQuietHour(laAt("23:00"), LA)).toBe(true);
        expect(isQuietHour(laAt("06:59"), LA)).toBe(true);
        expect(isQuietHour(laAt("07:00"), LA)).toBe(false);
        // 日本では夜でも、ロサンゼルスは昼
        expect(isQuietHour(tokyo("05:00"), LA)).toBe(false);
    });

    it("使えない時間帯の名前でも投げない（日本の時間で見る）", () => {
        expect(isQuietHour(tokyo("23:30"), "Not/AZone")).toBe(true);
    });
});

describe("控えの行の番号", () => {
    it("同じ人はいつも同じ行、16 行のどれか", () => {
        const uid = "aaaaaaaa-0000-4000-8000-000000000001";
        expect(nightQueueShard(uid)).toBe(nightQueueShard(uid));
        expect(nightQueueShards()).toHaveLength(16);
        const seen = new Set(Array.from({ length: 200 }, (_, i) => nightQueueShard(`user-${i}`)));
        for (const s of seen) expect(nightQueueShards()).toContain(s);
        expect(seen.size, "散っていない").toBeGreaterThan(8);
        expect(nightQueueId("a")).toBe("nightQueue#a");
    });
});

const HELD = "2026-12-12T14:00:00.000Z";
const row = (type: string, byId: string | undefined, byName: string, t = "2026-12-12T15:00:00.000Z") =>
    ({ type, ...(byId ? { byId } : {}), byName, t });

describe("まとめの中身", () => {
    it("人で数え、いちばん新しい人の名前を出す（一覧は新しい順）", () => {
        const items = [
            row("like", "u3", "さん"), row("follow", "u9", "きゅう"), row("like", "u2", "にい"),
            row("like", "u3", "さん"), row("like", "u1", "いち"), row("follow", "u8", "はち"),
        ];
        expect(buildNightSummary(6, items, HELD, new Set())).toEqual({
            likes: { count: 3, name: "さん" },
            follows: { count: 2, name: "きゅう" },
        });
    });

    it("byId の無い古い行は名前で数える", () => {
        const items = [row("like", undefined, "なまえ"), row("like", undefined, "なまえ"), row("like", undefined, "べつ")];
        expect(buildNightSummary(3, items, HELD, new Set())?.likes).toEqual({ count: 2, name: "なまえ" });
    });

    it("ブロックした人の分は数えない（名前にも出さない）", () => {
        const items = [row("like", "bad", "ブロック"), row("like", "ok", "ふつう")];
        expect(buildNightSummary(2, items, HELD, new Set(["bad"]))).toEqual({ likes: { count: 1, name: "ふつう" }, follows: null });
    });

    it("もう読んだ分（未読の先頭より後ろ）と、控えより前の分は数えない", () => {
        const items = [
            row("like", "u1", "いち"),
            row("like", "u2", "にい"),                                  // 未読は1件なので、ここから後ろは読んだ分
            row("follow", "u3", "さん"),
        ];
        expect(buildNightSummary(1, items, HELD, new Set())).toEqual({ likes: { count: 1, name: "いち" }, follows: null });
        const before = [row("like", "u1", "いち", "2026-12-12T13:59:59.000Z")];
        expect(buildNightSummary(1, before, HELD, new Set())).toBeNull();
    });

    it("いいねとフォロー以外は数えない。何も残らなければ null（送らない）", () => {
        expect(buildNightSummary(2, [row("comment", "u1", "いち"), row("badge", undefined, "メダル")], HELD, new Set())).toBeNull();
        expect(buildNightSummary(0, [row("like", "u1", "いち")], HELD, new Set()), "ベルを開いた後").toBeNull();
        expect(buildNightSummary(undefined, undefined, HELD, new Set())).toBeNull();
    });
});

describe("鍵の選び方（8通り）", () => {
    const like = (count: number) => ({ count, name: "あ" });
    const follow = (count: number) => ({ count, name: "か" });
    const cases: [string, Parameters<typeof nightLocKey>[0], string, string[]][] = [
        ["いいね1人", { likes: like(1), follows: null }, "NOTIF_NIGHT_L1", ["あ"]],
        ["いいね3人", { likes: like(3), follows: null }, "NOTIF_NIGHT_LN", ["あ", "2"]],
        ["フォロー1人", { likes: null, follows: follow(1) }, "NOTIF_NIGHT_F1", ["か"]],
        ["フォロー4人", { likes: null, follows: follow(4) }, "NOTIF_NIGHT_FN", ["か", "3"]],
        ["両方1人", { likes: like(1), follows: follow(1) }, "NOTIF_NIGHT_L1_F1", ["あ", "か"]],
        ["いいね1人とフォロー2人", { likes: like(1), follows: follow(2) }, "NOTIF_NIGHT_L1_FN", ["あ", "か", "1"]],
        ["いいね5人とフォロー1人", { likes: like(5), follows: follow(1) }, "NOTIF_NIGHT_LN_F1", ["あ", "4", "か"]],
        ["いいね2人とフォロー3人", { likes: like(2), follows: follow(3) }, "NOTIF_NIGHT_LN_FN", ["あ", "1", "か", "2"]],
    ];
    for (const [title, s, key, args] of cases) {
        it(title, () => {
            expect(nightLocKey(s)).toEqual({ locKey: key, locArgs: args });
        });
    }
});

describe("毎時の仕事", () => {
    const ME = "aaaaaaaa-0000-4000-8000-000000000001";
    const SHARD = nightQueueShard(ME);
    const NEW_APP = "c".repeat(64);
    const OLD_APP = "a".repeat(64);
    type Cmd = { constructor: { name: string }; input: Record<string, unknown> & { Key?: { id?: string } } };
    const world = {
        queued: { [ME]: HELD } as Record<string, string>,
        bell: { unread: 2, items: [row("like", "u1", "いち"), row("follow", "u2", "にい")] } as Record<string, unknown>,
        tz: undefined as string | undefined,
        removeFails: undefined as string | undefined,
    };

    beforeEach(() => {
        world.queued = { [ME]: HELD };
        world.bell = { unread: 2, items: [row("like", "u1", "いち"), row("follow", "u2", "にい")] };
        world.tz = undefined;
        world.removeFails = undefined;
        mockSend.mockClear();
        mockHidden.mockReset().mockResolvedValue(new Set());
        mockDdbSend.mockReset().mockImplementation(async (cmd: Cmd) => {
            const id = cmd.input.Key?.id ?? "";
            if (id.startsWith("nightQueue#")) {
                if (cmd.constructor.name === "GetCommand") {
                    return id === nightQueueId(SHARD) ? { Item: { id, ...world.queued } } : {};
                }
                if (world.removeFails) throw Object.assign(new Error("x"), { name: world.removeFails });
                return {};
            }
            if (id === `devices#${ME}`) {
                return { Item: {
                    tokens: new Set([OLD_APP, NEW_APP]), keys2Tokens: new Set([NEW_APP]), keys3Tokens: new Set([NEW_APP]),
                    ...(world.tz ? { tz: world.tz } : {}),
                } };
            }
            if (id === `notifs#${ME}`) return { Item: world.bell };
            return {};
        });
    });
    afterEach(() => { vi.useRealTimers(); });

    const at = (iso: string) => { vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(new Date(iso)); };
    const removes = () => mockDdbSend.mock.calls.map((c) => c[0] as Cmd)
        .filter((c) => c.constructor.name === "UpdateCommand" && c.input.Key?.id?.startsWith("nightQueue#"));

    it("朝になったら、段 3 の端末に1通送り、控えを「同じ時刻のままなら」消す", async () => {
        at("2026-12-12T22:00:00Z");   // 日本 7:00
        await sendNightSummaries();
        expect(mockSend).toHaveBeenCalledTimes(1);
        const [tokens, payload] = mockSend.mock.calls[0] as [string[], { locKey: string; locArgs: string[]; badge: number; data: Record<string, string> }];
        expect(tokens, "古いアプリにまとめを送った").toEqual([NEW_APP]);
        expect(payload.locKey).toBe("NOTIF_NIGHT_L1_F1");
        expect(payload.locArgs).toEqual(["いち", "にい"]);
        expect(payload.data).toEqual({ type: "nightsummary" });
        expect(payload.badge).toBe(2);
        const [rm] = removes();
        expect(rm.input.Key).toEqual({ id: nightQueueId(SHARD) });
        expect(rm.input.UpdateExpression).toBe("REMOVE #u");
        expect(rm.input.ConditionExpression).toBe("#u = :held");
        expect(rm.input.ExpressionAttributeNames).toEqual({ "#u": ME });
        expect(rm.input.ExpressionAttributeValues).toEqual({ ":held": HELD });
    });

    it("その人の時間でまだ夜なら、送らず控えも残す", async () => {
        at("2026-12-12T21:00:00Z");   // 日本 6:00
        await sendNightSummaries();
        expect(mockSend).not.toHaveBeenCalled();
        expect(removes()).toHaveLength(0);
    });

    it("時間帯はその人の端末の行から読む（ロサンゼルスはまだ夜）", async () => {
        world.tz = LA;
        at("2026-12-12T22:00:00Z");   // 日本 7:00、ロサンゼルス 14:00
        await sendNightSummaries();
        expect(mockSend).toHaveBeenCalledTimes(1);
        mockSend.mockClear();
        mockDdbSend.mockClear();
        at("2026-12-13T12:00:00Z");   // ロサンゼルス 4:00
        world.queued = { [ME]: "2026-12-13T08:00:00.000Z" };
        await sendNightSummaries();
        expect(mockSend).not.toHaveBeenCalled();
        expect(removes()).toHaveLength(0);
    });

    it("まとめるものが残っていなければ（ベルを開いた後）、送らずに控えを消す", async () => {
        world.bell = { unread: 0, items: world.bell.items };
        at("2026-12-12T22:00:00Z");
        await sendNightSummaries();
        expect(mockSend).not.toHaveBeenCalled();
        expect(removes()).toHaveLength(1);
    });

    it("30 時間より古い控えは、送らずに消す", async () => {
        world.queued = { [ME]: "2026-12-11T10:00:00.000Z" };
        at("2026-12-12T22:00:00Z");
        await sendNightSummaries();
        expect(mockSend).not.toHaveBeenCalled();
        expect(removes()).toHaveLength(1);
    });

    it("ブロックを読めなければ、この回は送らず控えを残す（ブロックした人の名前を出さない）", async () => {
        mockHidden.mockRejectedValue(new Error("throttled"));
        at("2026-12-12T22:00:00Z");
        // 失敗は外へ伝える（握りつぶすとアラームが鳴らない・2026-12-22）
        await expect(sendNightSummaries()).rejects.toThrow("1 件");
        expect(mockSend).not.toHaveBeenCalled();
        expect(removes()).toHaveLength(0);
    });

    it("消す条件が外れても（別の回が先に消した）、ほかの人の処理は止めない", async () => {
        world.removeFails = "ConditionalCheckFailedException";
        at("2026-12-12T22:00:00Z");
        await expect(sendNightSummaries()).resolves.toBeUndefined();
        expect(mockSend).toHaveBeenCalledTimes(1);
    });

    it("1人で落ちても、ほかの人には送る", async () => {
        const OTHER = "bbbbbbbb-0000-4000-8000-000000000009";
        const OTHER_SHARD = nightQueueShard(OTHER);
        const base = mockDdbSend.getMockImplementation()!;
        mockDdbSend.mockImplementation(async (cmd: Cmd) => {
            const id = cmd.input.Key?.id ?? "";
            if (id === nightQueueId(OTHER_SHARD) && cmd.constructor.name === "GetCommand") {
                return { Item: { id, ...(OTHER_SHARD === SHARD ? world.queued : {}), [OTHER]: HELD } };
            }
            if (id === `notifs#${OTHER}`) throw new Error("boom");
            return base(cmd);
        });
        at("2026-12-12T22:00:00Z");
        // ほかの人へ送り終えてから、失敗を伝える
        await expect(sendNightSummaries()).rejects.toThrow("1 件");
        expect(mockSend).toHaveBeenCalledTimes(1);
        expect(mockSend.mock.calls[0][0]).toEqual([NEW_APP]);
    });
});
