import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import type { Notif } from "../notify";

/**
 * 夜のいいねとフォローを、まとめの文言を持つ端末（段 3）にだけ止める（2026-12-12・`nightQueue.ts`）。
 *
 * 本物の `pushNotification` と本物の端末の行の読み（`devices.ts`）を通す。DynamoDB と APNs だけを境界にする。
 * 端末は「段 1 の古いアプリ」と「段 3 の新しいアプリ」を1台ずつ持つ。
 */
const OLD_APP = "a".repeat(64);
const NEW_APP = "c".repeat(64);
const ME = "aaaaaaaa-0000-4000-8000-000000000001";

const mockDdbSend = vi.hoisted(() => vi.fn());
vi.mock("../dynamodb", () => ({ ddb: { send: mockDdbSend }, PHOTOS_TABLE: "photos-test" }));
vi.mock("../blockCheck", async (importActual) => ({
    ...(await importActual<typeof import("../blockCheck")>()),
    isBlocked: async () => false,
    hiddenUserIds: async () => new Set<string>(),
}));
const mockSend = vi.hoisted(() => vi.fn<(...a: unknown[]) => Promise<{ sent: number; invalid: string[] }>>(async () => ({ sent: 1, invalid: [] })));
vi.mock("../apns", () => ({ apnsConfigured: () => true, sendPush: (...a: unknown[]) => mockSend(...a) }));
vi.stubEnv("USERS_TABLE", "users-test");

const { pushNotification } = await import("../notify");
const { nightQueueId, nightQueueShard } = await import("../nightQueue");

type Cmd = { constructor: { name: string }; input: Record<string, unknown> & { Key?: { id?: string } } };
const world = { tokens: [OLD_APP, NEW_APP], keys3: [NEW_APP] as string[], tz: undefined as string | undefined, queueFails: false };

beforeEach(() => {
    world.tokens = [OLD_APP, NEW_APP];
    world.keys3 = [NEW_APP];
    world.tz = undefined;
    world.queueFails = false;
    mockSend.mockClear();
    mockDdbSend.mockReset().mockImplementation(async (cmd: Cmd) => {
        const id = cmd.input.Key?.id ?? "";
        if (id.startsWith("nightQueue#")) {
            if (world.queueFails) throw new Error("throttled");
            return {};
        }
        if (id.startsWith("devices#")) {
            return { Item: {
                tokens: new Set(world.tokens),
                keys2Tokens: new Set(world.keys3),
                ...(world.keys3.length ? { keys3Tokens: new Set(world.keys3) } : {}),
                ...(world.tz ? { tz: world.tz } : {}),
            } };
        }
        return cmd.constructor.name === "UpdateCommand" ? { Attributes: { unread: 1, items: [] } } : {};
    });
});
afterEach(() => { vi.useRealTimers(); });

const at = (iso: string) => { vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(new Date(iso)); };
const notif = (type: Notif["type"], t: string): Notif =>
    ({ type, byId: "bbbbbbbb-0000-4000-8000-000000000002", byName: "だれか", photoId: type === "follow" ? "" : "p1", photoSrc: "", t });
const sentTo = () => mockSend.mock.calls.map((c) => c[0] as string[]);
const queueWrites = () => mockDdbSend.mock.calls.map((c) => c[0] as Cmd).filter((c) => c.input.Key?.id?.startsWith("nightQueue#"));
const stacked = () => mockDdbSend.mock.calls.some((c) => (c[0] as Cmd).input.Key?.id === `notifs#${ME}`);

describe("夜の境目（時間帯が無い人は日本の時間）", () => {
    it("22:59 はすぐ送る（止めない）", async () => {
        at("2026-12-12T13:59:00Z");
        await pushNotification(ME, notif("like", "2026-12-12T13:59:00.000Z"));
        expect(sentTo()).toEqual([[OLD_APP, NEW_APP]]);
        expect(queueWrites()).toHaveLength(0);
    });

    it("23:00 は段 3 の端末を止め、朝のまとめに控える（古いアプリにはすぐ送る）", async () => {
        at("2026-12-12T14:00:00Z");
        const t = "2026-12-12T14:00:00.000Z";
        await pushNotification(ME, notif("like", t));
        expect(stacked(), "ベルの一覧に積んでいない").toBe(true);
        expect(sentTo()).toEqual([[OLD_APP]]);
        const [q] = queueWrites();
        expect(q.input.Key).toEqual({ id: nightQueueId(nightQueueShard(ME)) });
        expect(q.input.UpdateExpression).toBe("SET #u = if_not_exists(#u, :t)");
        expect(q.input.ExpressionAttributeNames).toEqual({ "#u": ME });
        expect(q.input.ExpressionAttributeValues).toEqual({ ":t": t });
    });

    it("6:59 は止める、7:00 はすぐ送る", async () => {
        at("2026-12-12T21:59:00Z");
        await pushNotification(ME, notif("follow", "2026-12-12T21:59:00.000Z"));
        expect(sentTo()).toEqual([[OLD_APP]]);
        expect(queueWrites()).toHaveLength(1);

        mockSend.mockClear();
        mockDdbSend.mockClear();
        at("2026-12-12T22:00:00Z");
        await pushNotification(ME, notif("follow", "2026-12-12T22:00:00.000Z"));
        expect(sentTo()).toEqual([[OLD_APP, NEW_APP]]);
        expect(queueWrites()).toHaveLength(0);
    });

    it("端末が知らせた時間帯で見る（ロサンゼルスの昼は、日本の夜でも送る）", async () => {
        world.tz = "America/Los_Angeles";
        at("2026-12-12T20:00:00Z");   // 日本 5:00、ロサンゼルス 12:00
        await pushNotification(ME, notif("like", "2026-12-12T20:00:00.000Z"));
        expect(sentTo()).toEqual([[OLD_APP, NEW_APP]]);
        expect(queueWrites()).toHaveLength(0);

        mockSend.mockClear();
        at("2026-12-13T07:30:00Z");   // 日本 16:30、ロサンゼルス 23:30
        await pushNotification(ME, notif("like", "2026-12-13T07:30:00.000Z"));
        expect(sentTo()).toEqual([[OLD_APP]]);
        expect(queueWrites()).toHaveLength(1);
    });
});

describe("止めるのは段 3 の端末の、いいねとフォローだけ", () => {
    beforeEach(() => at("2026-12-12T15:00:00Z"));   // 日本 0:00

    it("段 3 の端末しか無ければ、夜は1通も送らない（控えだけ）", async () => {
        world.tokens = [NEW_APP];
        await pushNotification(ME, notif("like", "2026-12-12T15:00:00.000Z"));
        expect(mockSend).not.toHaveBeenCalled();
        expect(queueWrites()).toHaveLength(1);
    });

    it("段 3 の端末が無い人は、夜でも今までどおり全部にすぐ送る（控えない）", async () => {
        world.keys3 = [];
        await pushNotification(ME, notif("like", "2026-12-12T15:00:00.000Z"));
        expect(sentTo()).toEqual([[OLD_APP, NEW_APP]]);
        expect(queueWrites()).toHaveLength(0);
    });

    for (const type of ["comment", "storyreply", "badge", "inspired", "commentreply", "storymention"] as const) {
        it(`${type} は夜でもすぐ送る（止めない）`, async () => {
            await pushNotification(ME, notif(type, "2026-12-12T15:00:00.000Z"));
            expect(mockSend).toHaveBeenCalledTimes(1);
            expect(sentTo()[0]).toContain(NEW_APP);
            expect(queueWrites()).toHaveLength(0);
        });
    }

    it("控えに書けなければ、止めずに全部へすぐ送る", async () => {
        world.queueFails = true;
        await pushNotification(ME, notif("follow", "2026-12-12T15:00:00.000Z"));
        expect(sentTo()).toEqual([[OLD_APP, NEW_APP]]);
    });

    it("端末の行は1回だけ読む（段と時間帯もいっしょに）", async () => {
        await pushNotification(ME, notif("like", "2026-12-12T15:00:00.000Z"));
        const reads = mockDdbSend.mock.calls.map((c) => c[0] as Cmd).filter((c) => c.input.Key?.id === `devices#${ME}`);
        expect(reads).toHaveLength(1);
        expect(reads[0].input.ProjectionExpression).toContain("#k3");
        expect(reads[0].input.ProjectionExpression).toContain("#tz");
    });
});
