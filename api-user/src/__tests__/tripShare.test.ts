import { describe, it, expect, vi, beforeEach } from "vitest";
import { makeFakeSend, queries } from "./tripFakeStore";

/**
 * 旅行プランを仲間と使う（2026-11-12・`tripShare.ts`・`tripPlans.ts` の「共有したプラン」・`tripChat.ts`）。
 *
 * ここで縛ること:
 *  1. **仲間でない人は読めない・書けない**（プランの有無も教えない＝404）。日程・会話・招待・抜ける、どの口も
 *  2. 共有すると本人だけの一覧から `trip#<planId>` へ移り、一覧の口（`GET /user/trips`）に**1回だけ**出る
 *  3. 直接の共有は **DM の会話が承認済みの相手だけ**。**ブロックの間柄なら招待できない**（直接・リンクの両方）
 *  4. 日程は仲間が足せる。**`rev` が古ければ 409 で書かない**。足した人（`by`）はサーバーが付ける
 *  5. 会話の未読は通し番号。読むと 0
 *  6. **退会で行が消える**（本人の通・足した人の印・一覧の行。最後の1人ならプランと会話も）
 *
 * DynamoDB は手元の表（`store`）で真似る。条件つきの書き込み（`attribute_not_exists(id)`・`rev = :rev`）も真似る
 */

type Row = Record<string, unknown>;
const store = vi.hoisted(() => new Map<string, Row>());
const users = vi.hoisted(() => new Map<string, Row>());

const mockSend = vi.hoisted(() => vi.fn());
vi.mock("../dynamodb", () => ({ ddb: { send: mockSend }, PHOTOS_TABLE: "photos-test", USER_INDEX: "userId-createdAt-index" }));
vi.mock("../liveCaller", async (orig) => ({
    ...(await orig<typeof import("../liveCaller")>()),
    assertLiveCaller: async () => null,
    readLiveCaller: async () => ({ row: undefined }),
}));
const mockPush = vi.hoisted(() => vi.fn<typeof import("../apns").sendPush>(async () => ({ sent: 1, invalid: [] as string[] })));
vi.mock("../apns", async (orig) => ({
    ...(await orig<typeof import("../apns")>()),
    apnsConfigured: () => true,
    sendPush: mockPush,
}));
vi.mock("../devices", async (orig) => ({
    ...(await orig<typeof import("../devices")>()),
    deviceTokens: async (uid: string) => [`tok-${uid}`],
    forgetTokens: async () => undefined,
}));

const fakeSend = makeFakeSend(store, users);

const { handler, getTripInvite, purgeTripSharesFor } = await import("../tripShare");
const { getMyTrips, updateTrip, deleteTrip } = await import("../tripPlans");
const { getInvite: getAlbumInvite } = await import("../albums");

const A = "aaaaaaaa-0000-4000-8000-000000000001";
const B = "bbbbbbbb-0000-4000-8000-000000000002";
const C = "cccccccc-0000-4000-8000-000000000003";
const P = "11111111-2222-4333-8444-555555555555";
const SPOT1 = "sp_0123456789ab";
const SPOT2 = "sp_0123456789ac";

type Res = { statusCode: number; headers?: Record<string, string>; body: string };
const ev = (sub: string | null, routeKey: string, path: Record<string, string> = {}, body?: unknown) =>
    ({
        routeKey,
        requestContext: { authorizer: sub ? { jwt: { claims: { sub } } } : undefined, http: { method: routeKey.split(" ")[0] } },
        pathParameters: path,
        ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    }) as never;
const call = async (h: unknown, e: unknown) => (await (h as (e: unknown, c: unknown, cb: unknown) => Promise<Res>)(e, {}, () => undefined));
const json = (r: Res) => JSON.parse(r.body);

const api = (sub: string, routeKey: string, path: Record<string, string> = {}, body?: unknown) =>
    call(handler, ev(sub, routeKey, { planId: P, ...path }, body ?? (routeKey.startsWith("GET") ? undefined : {})));
const myTrips = async (sub: string) => json(await call(getMyTrips, ev(sub, "GET /user/trips"))).plans as Array<Record<string, unknown>>;
const putTrip = (sub: string, body: unknown) => call(updateTrip, ev(sub, "PUT /user/trips/{planId}", { planId: P }, body));

/** A が本人だけのプランを1つ持っている */
function seedOwnPlan() {
    store.set(`trips#${A}`, {
        id: `trips#${A}`, uid: A, rev: 1,
        list: [{ planId: P, ownerId: A, title: "秋の金沢", startDate: "2026-11-23", endDate: "2026-11-24",
            days: [{ items: [{ kind: "spot", spotId: SPOT1 }] }], visibility: "private",
            createdAt: "2026-11-01T00:00:00.000Z", updatedAt: "2026-11-01T00:00:00.000Z" }],
    });
}
/** A と B の DM の会話（承認済み） */
function seedDm(state = "inbox", initiator = A) {
    const [lo, hi] = [A, B].sort();
    store.set(`dm#${lo}#${hi}`, { id: `dm#${lo}#${hi}`, state, initiator, items: [] });
}
/** ブロック（`block.ts` が書く3つ: 印・自分の一覧・相手の被ブロックの一覧） */
function block(blocker: string, blocked: string) {
    store.set(`block#${blocker}#${blocked}`, { id: `block#${blocker}#${blocked}` });
    store.set(`blocks#${blocker}`, { id: `blocks#${blocker}`, blockedIds: [blocked] });
    store.set(`blockedby#${blocked}`, { id: `blockedby#${blocked}`, blockerIds: [blocker] });
}

beforeEach(() => {
    store.clear();
    users.clear();
    for (const [id, name] of [[A, "あお"], [B, "べに"], [C, "しろ"]]) users.set(id, { userId: id, displayName: name });
    mockSend.mockReset();
    mockSend.mockImplementation(async (cmd) => fakeSend(cmd));
    mockPush.mockClear();
});

describe("共有する（POST /trip-share/{planId}）", () => {
    it("本人だけの一覧から trip# へ移り、一覧の口に1回だけ出る", async () => {
        seedOwnPlan();
        const r = await api(A, "POST /trip-share/{planId}");
        expect(r.statusCode).toBe(200);
        expect(store.get(`trip#${P}`)).toMatchObject({ ownerId: A, memberIds: [A], visibility: "shared", title: "秋の金沢" });
        expect((store.get(`trips#${A}`)!.list as unknown[])).toHaveLength(0);
        const plans = await myTrips(A);
        expect(plans.map((p) => p.planId)).toEqual([P]);
        expect(plans[0]).toMatchObject({ shared: true, memberIds: [A] });
        expect(typeof plans[0].rev).toBe("number");
        // 🔴 行に `userId` を持たせない（`userId-createdAt-index` に載る）
        expect(store.get(`trip#${P}`)).not.toHaveProperty("userId");
    });

    it("持ち主でない人は共有できない（プランの有無も教えない）", async () => {
        seedOwnPlan();
        expect((await api(B, "POST /trip-share/{planId}")).statusCode).toBe(404);
        expect(store.has(`trip#${P}`)).toBe(false);
    });

    it("🔴 直接の共有は DM の会話が承認済みの相手だけ", async () => {
        seedOwnPlan();
        seedDm("request");
        const r = await api(A, "POST /trip-share/{planId}", {}, { withUserId: B });
        expect(r.statusCode).toBe(404);
        expect(json(r).code).toBe("cannotShare");
        expect(store.has(`trip#${P}`)).toBe(false);
    });

    it("相手から始めた会話なら、承認前でも共有できる（自分が始めたリクエストからはできない・上の試験）", async () => {
        seedOwnPlan();
        seedDm("request", B);
        expect((await api(A, "POST /trip-share/{planId}", {}, { withUserId: B })).statusCode).toBe(200);
        expect(memberIds()).toEqual([A, B]);
    });

    it("承認済みの DM の相手は仲間に入り、その人の一覧に出て、知らせが届く", async () => {
        seedOwnPlan();
        seedDm();
        const r = await api(A, "POST /trip-share/{planId}", {}, { withUserId: B });
        expect(r.statusCode).toBe(200);
        expect(json(r).members.map((m: { id: string }) => m.id)).toEqual([A, B]);
        expect((await myTrips(B)).map((p) => p.planId)).toEqual([P]);
        expect(mockPush).toHaveBeenCalledTimes(1);
        expect((mockPush.mock.calls[0] as unknown[])[0]).toEqual([`tok-${B}`]);
        // 本文は載せない（名前と題だけ）
        expect(JSON.stringify(mockPush.mock.calls[0])).toContain("あお が旅行プランを共有しました");
    });

    it("🔴 ブロックの間柄なら直接共有できない（どちら向きでも）", async () => {
        for (const [x, y] of [[A, B], [B, A]]) {
            store.clear();
            seedOwnPlan();
            seedDm();
            block(x, y);
            const r = await api(A, "POST /trip-share/{planId}", {}, { withUserId: B });
            expect(r.statusCode).toBe(404);
            expect(memberIds()).not.toContain(B);
        }
    });
});

const memberIds = () => ((store.get(`trip#${P}`)?.memberIds as string[] | undefined) ?? []);

/** A が共有し、B が仲間 */
async function sharedWithB() {
    seedOwnPlan();
    seedDm();
    await api(A, "POST /trip-share/{planId}", {}, { withUserId: B });
}

describe("🔴 仲間でない人は読めない・書けない", () => {
    it("詳細・会話・送る・招待・抜ける・日程を直す・消す、どれも 404 で行は変わらない", async () => {
        await sharedWithB();
        const before = JSON.stringify([...store.entries()]);
        for (const [route, path, body] of [
            ["GET /trip-share/{planId}", {}, undefined],
            ["GET /trip-share/{planId}/chat", {}, undefined],
            ["POST /trip-share/{planId}/chat", {}, { text: "こんにちは" }],
            ["POST /trip-share/{planId}/invite", {}, {}],
            ["DELETE /trip-share/{planId}/invite", {}, {}],
            ["DELETE /trip-share/{planId}/members/{uid}", { uid: B }, {}],
            ["POST /trip-share/{planId}", {}, {}],
        ] as Array<[string, Record<string, string>, unknown]>) {
            const r = await api(C, route, path, body);
            expect(r.statusCode, route).toBe(404);
        }
        expect((await putTrip(C, { title: "乗っ取り", days: [] })).statusCode).toBe(404);
        await call(deleteTrip, ev(C, "DELETE /user/trips/{planId}", { planId: P }));
        // C 自身の空の一覧の行（読んだだけで作られる行は無い）以外、何も変わっていない
        expect(JSON.stringify([...store.entries()].filter(([k]) => !k.endsWith(C)))).toBe(before);
        expect(await myTrips(C)).toEqual([]);
    });

    it("仲間から外れた人は読めなくなる", async () => {
        await sharedWithB();
        expect((await api(B, "DELETE /trip-share/{planId}/members/{uid}", { uid: B })).statusCode).toBe(200);
        expect((await api(B, "GET /trip-share/{planId}")).statusCode).toBe(404);
        expect(await myTrips(B)).toEqual([]);
        expect(memberIds()).toEqual([A]);
    });

    it("仲間でない人を外すのは持ち主だけ", async () => {
        await sharedWithB();
        expect((await api(B, "DELETE /trip-share/{planId}/members/{uid}", { uid: A })).statusCode).toBe(403);
        expect(memberIds()).toEqual([A, B]);
    });
});

describe("日程を仲間で直す（PUT /user/trips/{planId}）", () => {
    it("仲間が足すと `by` が付き、会話に「日程に足しました」の通が置かれる", async () => {
        await sharedWithB();
        const rev = store.get(`trip#${P}`)!.rev as number;
        const r = await putTrip(B, {
            rev,
            days: [{ items: [{ kind: "spot", spotId: SPOT1 }, { kind: "spot", spotId: SPOT2, by: A }] }],
        });
        expect(r.statusCode).toBe(200);
        const items = (store.get(`trip#${P}`)!.days as Array<{ items: Array<Record<string, unknown>> }>)[0].items;
        // 前から在った項目は `by` 無しのまま。新しい項目は書いた人（本文の `by` は効かない）
        expect(items[0].by).toBeUndefined();
        expect(items[1].by).toBe(B);
        const chat = store.get(`tripchat#${P}`)!.items as Array<Record<string, unknown>>;
        expect(chat).toHaveLength(1);
        expect(chat[0]).toMatchObject({ from: B, event: { type: "added", item: { kind: "spot", spotId: SPOT2 }, day: 0 } });
        // 応答は一覧（GET と同じ形）
        expect(json(r).plans[0]).toMatchObject({ planId: P, shared: true });
    });

    it("🔴 `rev` が古ければ 409 で書かず、今の姿を添える", async () => {
        await sharedWithB();
        const rev = store.get(`trip#${P}`)!.rev as number;
        expect((await putTrip(A, { rev, title: "金沢と能登" })).statusCode).toBe(200);
        const r = await putTrip(B, { rev, days: [] });
        expect(r.statusCode).toBe(409);
        expect(r.headers, "付け忘れの見張り（2026-12-10）").toStrictEqual({ "Content-Type": "application/json", "Cache-Control": "private, no-store" });
        expect(json(r).code).toBe("conflict");
        expect(Object.keys(json(r)), "本文の欄の順（2026-12-10）").toEqual(["error", "code", "plan"]);
        expect(json(r).plan.title).toBe("金沢と能登");
        expect((store.get(`trip#${P}`)!.days as unknown[])).toHaveLength(1);
    });

    it("持ち主・仲間・公開範囲は本文から動かない", async () => {
        await sharedWithB();
        await putTrip(B, { ownerId: B, memberIds: [B, C], visibility: "public", title: "x" });
        expect(store.get(`trip#${P}`)).toMatchObject({ ownerId: A, memberIds: [A, B], visibility: "shared" });
    });
});

describe("招待リンク", () => {
    // 付け忘れの見張り（2026-12-10）。下見は取り消しが効くよう**どこにもキャッシュさせない**。
    // 仲間の口（`ok`）は本人向けの答え
    it("下見の応答は no-store、仲間の口の応答は private, no-store", async () => {
        await sharedWithB();
        const inv = await api(B, "POST /trip-share/{planId}/invite");
        expect(inv.statusCode).toBe(200);
        expect(inv.headers).toStrictEqual({ "Content-Type": "application/json", "Cache-Control": "private, no-store" });
        const preview = await call(getTripInvite, ev(null, "GET /trip-invites/{token}", { token: json(inv).token }));
        expect(preview.statusCode).toBe(200);
        expect(preview.headers).toStrictEqual({ "Content-Type": "application/json", "Cache-Control": "no-store" });
    });

    it("作る → 未認証の下見は題・日付・人数・場所の数だけ → 参加すると仲間 → 2回目は already", async () => {
        await sharedWithB();
        const inv = json(await api(B, "POST /trip-share/{planId}/invite"));
        expect(inv.token).toMatch(/^[A-Za-z0-9_-]{32}$/);
        // 仲間の誰が押しても同じリンク（プランに1本）
        expect(json(await api(A, "POST /trip-share/{planId}/invite")).token).toBe(inv.token);
        const preview = await call(getTripInvite, ev(null, "GET /trip-invites/{token}", { token: inv.token }));
        expect(preview.statusCode).toBe(200);
        expect(json(preview)).toEqual({ trip: { title: "秋の金沢", startDate: "2026-11-23", endDate: "2026-11-24", memberCount: 2, spotCount: 1 } });
        expect(preview.body).not.toContain(A);
        const j = await api(C, "POST /trip-invites/{token}/join", { token: inv.token });
        expect(j.statusCode).toBe(200);
        expect(memberIds()).toEqual([A, B, C]);
        expect(json(await api(C, "POST /trip-invites/{token}/join", { token: inv.token })).already).toBe(true);
        expect(memberIds()).toEqual([A, B, C]);
    });

    it("🔴 仲間の誰かとブロックの間柄なら参加できない", async () => {
        await sharedWithB();
        const { token } = json(await api(A, "POST /trip-share/{planId}/invite"));
        block(B, C);
        const r = await api(C, "POST /trip-invites/{token}/join", { token });
        expect(r.statusCode).toBe(404);
        expect(memberIds()).not.toContain(C);
    });

    it("取り消したリンクでは参加できない（取り消せるのは持ち主だけ）", async () => {
        await sharedWithB();
        const { token } = json(await api(A, "POST /trip-share/{planId}/invite"));
        expect((await api(B, "DELETE /trip-share/{planId}/invite")).statusCode).toBe(403);
        expect((await api(A, "DELETE /trip-share/{planId}/invite")).statusCode).toBe(200);
        expect((await api(C, "POST /trip-invites/{token}/join", { token })).statusCode).toBe(410);
        expect((await call(getTripInvite, ev(null, "GET /trip-invites/{token}", { token }))).statusCode).toBe(410);
    });

    it("旅行プランの招待はアルバムの口では開けない", async () => {
        await sharedWithB();
        const { token } = json(await api(A, "POST /trip-share/{planId}/invite"));
        expect((await call(getAlbumInvite, ev(null, "GET /invites/{token}", { token }))).statusCode).toBe(404);
    });
});

describe("会話と受信箱", () => {
    it("送ると相手の受信箱に未読1、読むと0。自分の通では未読にならない", async () => {
        await sharedWithB();
        expect((await api(A, "POST /trip-share/{planId}/chat", {}, { text: "朝の兼六園、雪吊りが見頃らしい" })).statusCode).toBe(200);
        const inboxB = json(await call(handler, ev(B, "GET /trip-share/inbox"))).trips;
        expect(inboxB[0]).toMatchObject({ planId: P, unread: 1, last: { excerpt: "朝の兼六園、雪吊りが見頃らしい", fromName: "あお" } });
        expect(json(await call(handler, ev(A, "GET /trip-share/inbox"))).trips[0].unread).toBe(0);
        const chat = json(await api(B, "GET /trip-share/{planId}/chat"));
        expect(chat.messages.map((m: { text: string }) => m.text)).toEqual(["朝の兼六園、雪吊りが見頃らしい"]);
        expect(json(await call(handler, ev(B, "GET /trip-share/inbox"))).trips[0].unread).toBe(0);
        // 知らせは相手にだけ・本文は載せない
        expect(mockPush.mock.calls.at(-1)![0]).toEqual([`tok-${B}`]);
        expect(JSON.stringify(mockPush.mock.calls.at(-1))).not.toContain("雪吊り");
    });

    it("ブロックの間柄の人の通は、見る人の会話から外れる（消さない）", async () => {
        await sharedWithB();
        await api(B, "POST /trip-share/{planId}/chat", {}, { text: "いいね" });
        block(A, B);
        expect(json(await api(A, "GET /trip-share/{planId}/chat")).messages).toEqual([]);
        expect((store.get(`tripchat#${P}`)!.items as unknown[])).toHaveLength(1);
    });
});

describe("消す・抜ける・退会", () => {
    it("持ち主が消すと全員のプランと会話が消える。仲間が消すと抜けるだけ", async () => {
        await sharedWithB();
        await api(A, "POST /trip-share/{planId}/chat", {}, { text: "x" });
        await call(deleteTrip, ev(B, "DELETE /user/trips/{planId}", { planId: P }));
        expect(memberIds()).toEqual([A]);
        await call(deleteTrip, ev(A, "DELETE /user/trips/{planId}", { planId: P }));
        expect(store.has(`trip#${P}`)).toBe(false);
        expect(store.has(`tripchat#${P}`)).toBe(false);
        expect(await myTrips(A)).toEqual([]);
    });

    it("🔴 退会: 持ち主は残った人へ渡り、本人の通と足した人の印が消える", async () => {
        await sharedWithB();
        const rev = store.get(`trip#${P}`)!.rev as number;
        await putTrip(B, { rev, days: [{ items: [{ kind: "spot", spotId: SPOT1 }, { kind: "spot", spotId: SPOT2 }] }] });
        await api(B, "POST /trip-share/{planId}/chat", {}, { text: "Bの文" });
        await api(A, "POST /trip-share/{planId}/chat", {}, { text: "Aの文" });
        await purgeTripSharesFor(A);
        await purgeTripSharesFor(B);
        // 最後の1人が抜けたのでプランと会話が消える
        expect(store.has(`trip#${P}`)).toBe(false);
        expect(store.has(`tripchat#${P}`)).toBe(false);
    });

    it("退会したのが持ち主だけなら、プランは残った仲間のもの・本人の通は消える", async () => {
        await sharedWithB();
        await api(A, "POST /trip-share/{planId}/chat", {}, { text: "Aの文" });
        await api(B, "POST /trip-share/{planId}/chat", {}, { text: "Bの文" });
        await purgeTripSharesFor(A);
        expect(store.get(`trip#${P}`)).toMatchObject({ ownerId: B, memberIds: [B] });
        expect((store.get(`tripchat#${P}`)!.items as Array<{ text: string }>).map((m) => m.text)).toEqual(["Bの文"]);
        expect(memberIds()).not.toContain(A);
    });

    it("仲間が退会すると、その人が足した場所の印が外れる", async () => {
        await sharedWithB();
        const rev = store.get(`trip#${P}`)!.rev as number;
        await putTrip(B, { rev, days: [{ items: [{ kind: "spot", spotId: SPOT1 }, { kind: "spot", spotId: SPOT2 }] }] });
        await purgeTripSharesFor(B);
        const items = (store.get(`trip#${P}`)!.days as Array<{ items: Array<Record<string, unknown>> }>)[0].items;
        expect(items.map((it) => it.by)).toEqual([undefined, undefined]);
        expect(memberIds()).toEqual([A]);
    });
});

// ---------------------------------------------------------------------------
// 確かめ役の指摘（2026-11-12・札 journey.photo-ios#562）
// ---------------------------------------------------------------------------

/** A と C の DM の会話（承認済み）。持ち主が C を直接仲間に戻す試験で使う */
function seedDmAC() {
    const [lo, hi] = [A, C].sort();
    store.set(`dm#${lo}#${hi}`, { id: `dm#${lo}#${hi}`, state: "inbox", initiator: A, items: [] });
}

describe("🔴 外した仲間は同じ招待リンクで戻れない（指摘1）", () => {
    it("持ち主が外すと、前のリンクは使えず、新しいリンクでも外した人は入れない", async () => {
        await sharedWithB();
        const { token } = json(await api(A, "POST /trip-share/{planId}/invite"));
        expect((await api(C, "POST /trip-invites/{token}/join", { token })).statusCode).toBe(200);
        expect((await api(A, "DELETE /trip-share/{planId}/members/{uid}", { uid: C })).statusCode).toBe(200);
        expect(memberIds()).toEqual([A, B]);
        // 前のリンク
        const again = await api(C, "POST /trip-invites/{token}/join", { token });
        expect(again.statusCode).not.toBe(200);
        expect(memberIds()).toEqual([A, B]);
        // 仲間の手元には作り直したリンクが出る（前と違う）
        const detail = json(await api(B, "GET /trip-share/{planId}"));
        expect(detail.invite?.token).toBeDefined();
        expect(detail.invite.token).not.toBe(token);
        // 作り直したリンクでも、外した人は入れない（理由は言わない＝404）
        const viaNew = await api(C, "POST /trip-invites/{token}/join", { token: detail.invite.token });
        expect(viaNew.statusCode).toBe(404);
        expect(memberIds()).toEqual([A, B]);
        // ほかの人は作り直したリンクで入れる
        const D = "dddddddd-0000-4000-8000-000000000004";
        users.set(D, { userId: D, displayName: "みどり" });
        expect((await api(D, "POST /trip-invites/{token}/join", { token: detail.invite.token })).statusCode).toBe(200);
        expect(memberIds()).toEqual([A, B, D]);
    });

    it("リンクが無いときに外しても、新しいリンクは作らない（作り直すのは前のリンクが生きていたときだけ）", async () => {
        await sharedWithB();
        expect((await api(A, "DELETE /trip-share/{planId}/members/{uid}", { uid: B })).statusCode).toBe(200);
        expect(json(await api(A, "GET /trip-share/{planId}")).invite).toBeUndefined();
        expect([...store.keys()].filter((k) => k.startsWith("invite#"))).toEqual([]);
    });

    it("自分で抜けた人は、リンクでまた入れる（外されたのではない）", async () => {
        await sharedWithB();
        const { token } = json(await api(A, "POST /trip-share/{planId}/invite"));
        expect((await api(B, "DELETE /trip-share/{planId}/members/{uid}", { uid: B })).statusCode).toBe(200);
        expect((await api(B, "POST /trip-invites/{token}/join", { token })).statusCode).toBe(200);
        expect(memberIds()).toEqual([A, B]);
    });

    it("持ち主が改めて直接共有すると、外した人も戻れる（外した印が消える）", async () => {
        await sharedWithB();
        seedDmAC();
        expect((await api(A, "POST /trip-share/{planId}", {}, { withUserId: C })).statusCode).toBe(200);
        expect((await api(A, "DELETE /trip-share/{planId}/members/{uid}", { uid: C })).statusCode).toBe(200);
        expect(store.get(`trip#${P}`)!.removedIds).toEqual([C]);
        expect((await api(A, "POST /trip-share/{planId}", {}, { withUserId: C })).statusCode).toBe(200);
        expect(memberIds()).toEqual([A, B, C]);
        expect(store.get(`trip#${P}`)!.removedIds ?? []).toEqual([]);
    });
});

describe("一覧の口は、仲間でない行を落とす（指摘3）", () => {
    it("一覧の行にプラン ID が残っていても、仲間から外れていれば返さない", async () => {
        await sharedWithB();
        // 外したときに一覧の行から消せなかった（落ちた）形を作る
        store.set(`tripsjoined#${C}`, { id: `tripsjoined#${C}`, uid: C, rev: 1, list: [P], reads: {} });
        expect(await myTrips(C)).toEqual([]);
        // 仲間には出る
        expect((await myTrips(B)).map((p) => p.planId)).toEqual([P]);
    });
});

describe("🔴 共有プランの日程は rev が無ければ書かない（指摘4）", () => {
    it("rev を送らない日程の書き込みは 409 で、今の姿を添える（丸ごと上書きしない）", async () => {
        await sharedWithB();
        const r = await putTrip(B, { days: [] });
        expect(r.statusCode).toBe(409);
        expect(json(r).code).toBe("revRequired");
        expect(json(r).plan.days).toHaveLength(1);
        expect((store.get(`trip#${P}`)!.days as unknown[])).toHaveLength(1);
    });

    it("題だけなら rev が無くても書ける（日程を消さない）", async () => {
        await sharedWithB();
        expect((await putTrip(B, { title: "金沢" })).statusCode).toBe(200);
        expect(store.get(`trip#${P}`)).toMatchObject({ title: "金沢" });
        expect((store.get(`trip#${P}`)!.days as unknown[])).toHaveLength(1);
    });

    it("本人だけのプランは今までどおり rev 無しで書ける", async () => {
        seedOwnPlan();
        expect((await putTrip(A, { days: [] })).statusCode).toBe(200);
    });
});

describe("🔴 退会で前に抜けた・外されたプランの自分の分も消える（指摘5）", () => {
    it("抜けたあとに退会しても、そのプランの自分の通と足した人の印が消える", async () => {
        await sharedWithB();
        const rev = store.get(`trip#${P}`)!.rev as number;
        await putTrip(B, { rev, days: [{ items: [{ kind: "spot", spotId: SPOT1 }, { kind: "spot", spotId: SPOT2 }] }] });
        await api(B, "POST /trip-share/{planId}/chat", {}, { text: "Bの文" });
        await api(A, "POST /trip-share/{planId}/chat", {}, { text: "Aの文" });
        expect((await api(B, "DELETE /trip-share/{planId}/members/{uid}", { uid: B })).statusCode).toBe(200);
        expect(store.get(`tripsjoined#${B}`)!.left).toEqual([P]);
        const errors = vi.spyOn(console, "error");
        await purgeTripSharesFor(B);
        // 掃除の途中で投げていない（投げても止めずにログだけ出すので、ログで見る）
        expect(errors.mock.calls.filter((c) => String(c[0]).startsWith("purgeTripSharesFor"))).toEqual([]);
        errors.mockRestore();
        expect(store.get(`tripsjoined#${B}`)!.left).toEqual([]);
        const items = (store.get(`trip#${P}`)!.days as Array<{ items: Array<Record<string, unknown>> }>)[0].items;
        expect(items.map((it) => it.by)).toEqual([undefined, undefined]);
        const chat = store.get(`tripchat#${P}`)!.items as Array<{ from: string }>;
        expect(chat.filter((m) => m.from === B)).toEqual([]);
        expect(chat.filter((m) => m.from === A)).toHaveLength(1);
    });

    it("外されたあとに退会しても同じ（外した印からも消える）", async () => {
        await sharedWithB();
        await api(B, "POST /trip-share/{planId}/chat", {}, { text: "Bの文" });
        expect((await api(A, "DELETE /trip-share/{planId}/members/{uid}", { uid: B })).statusCode).toBe(200);
        await purgeTripSharesFor(B);
        const chat = (store.get(`tripchat#${P}`)?.items ?? []) as Array<{ from: string }>;
        expect(chat.filter((m) => m.from === B)).toEqual([]);
        expect(store.get(`trip#${P}`)!.removedIds ?? []).not.toContain(B);
    });

    it("取り消した招待の行も、プランを消すと消える", async () => {
        await sharedWithB();
        const first = json(await api(A, "POST /trip-share/{planId}/invite")).token as string;
        expect((await api(A, "DELETE /trip-share/{planId}/invite")).statusCode).toBe(200);
        const second = json(await api(A, "POST /trip-share/{planId}/invite")).token as string;
        expect(second).not.toBe(first);
        expect(store.has(`invite#${first}`)).toBe(true);
        await call(deleteTrip, ev(A, "DELETE /user/trips/{planId}", { planId: P }));
        expect(store.has(`trip#${P}`)).toBe(false);
        expect([...store.keys()].filter((k) => k.startsWith("invite#"))).toEqual([]);
    });
});

describe("会話の歯止め（指摘6・10）", () => {
    it("1日に送れる数を越えると 429 で、会話に置かない（DM の数とは別に数える）", async () => {
        await sharedWithB();
        const { TRIP_CHAT_DAILY_SENT } = await import("../dm");
        expect((await api(A, "POST /trip-share/{planId}/chat", {}, { text: "1通目" })).statusCode).toBe(200);
        const key = [...store.keys()].find((k) => k.startsWith(`dmday#${A}#`))!;
        expect(key).toBeDefined();
        expect(store.get(key)!.tripSent).toBe(1);
        store.set(key, { ...store.get(key)!, tripSent: TRIP_CHAT_DAILY_SENT });
        const r = await api(A, "POST /trip-share/{planId}/chat", {}, { text: "越えた" });
        expect(r.statusCode).toBe(429);
        expect((store.get(`tripchat#${P}`)!.items as unknown[])).toHaveLength(1);
        expect(store.get(key)!.sent).toBeUndefined();
    });

    it("本文は TRIP_CHAT_TEXT_MAX 字で切る", async () => {
        await sharedWithB();
        const { TRIP_CHAT_TEXT_MAX } = await import("../tripChat");
        await api(A, "POST /trip-share/{planId}/chat", {}, { text: "あ".repeat(TRIP_CHAT_TEXT_MAX + 50) });
        const items = store.get(`tripchat#${P}`)!.items as Array<{ text: string }>;
        expect([...items[0].text].length).toBe(TRIP_CHAT_TEXT_MAX);
    });
});

describe("知らせは並べて送る（指摘7）", () => {
    it("1人目の送信が終わる前に、2人目にも送り始める", async () => {
        await sharedWithB();
        const { token } = json(await api(A, "POST /trip-share/{planId}/invite"));
        await api(C, "POST /trip-invites/{token}/join", { token });
        let started = 0;
        let release!: () => void;
        const gate = new Promise<void>((r) => { release = r; });
        mockPush.mockImplementation(async () => {
            started += 1;
            if (started >= 2) release();
            // 順に送ると、ここで止まったまま2人目に進まない（1秒で諦める）
            await Promise.race([gate, new Promise((r) => setTimeout(r, 1000))]);
            return { sent: 1, invalid: [] as string[] };
        });
        const t0 = Date.now();
        expect((await api(A, "POST /trip-share/{planId}/chat", {}, { text: "集合は8時" })).statusCode).toBe(200);
        expect(started).toBe(2);
        expect(Date.now() - t0).toBeLessThan(900);
        mockPush.mockImplementation(async () => ({ sent: 1, invalid: [] as string[] }));
    });
});

// ---------------------------------------------------------------------------
// 確かめ役の見直し（2026-11-12・2回目）
// ---------------------------------------------------------------------------

describe("rev を送らない古いアプリへの断り（見直し1）", () => {
    it("rev が無いことで断った回は code が revRequired で、アプリを新しくする文を返す（今の姿も添える）", async () => {
        await sharedWithB();
        const r = await putTrip(B, { days: [] });
        expect(r.statusCode).toBe(409);
        expect(r.headers, "付け忘れの見張り（2026-12-10）").toStrictEqual({ "Content-Type": "application/json", "Cache-Control": "private, no-store" });
        expect(json(r).code).toBe("revRequired");
        expect(Object.keys(json(r)), "本文の欄の順（2026-12-10）").toEqual(["error", "code", "plan"]);
        expect(json(r).error).toContain("アプリを新しく");
        expect(json(r).plan.planId).toBe(P);
    });

    it("rev が古い回は今までどおり conflict（読み直せば直る）", async () => {
        await sharedWithB();
        const rev = store.get(`trip#${P}`)!.rev as number;
        await putTrip(A, { rev, title: "x" });
        const r = await putTrip(B, { rev, days: [] });
        expect(json(r).code).toBe("conflict");
        expect(json(r).error).not.toContain("アプリを新しく");
    });
});

/** 共有する途中で落ちた形: 共有の行（trip#）があるのに、本人だけの一覧（trips#）にも古い写しが残っている */
async function halfShared() {
    await sharedWithB();
    seedOwnPlan();
}

describe("🔴 共有する途中で両方に行がある間（見直し3）", () => {
    it("PUT は共有の行を直す（本人だけの古い写しを直さない）", async () => {
        await halfShared();
        const rev = store.get(`trip#${P}`)!.rev as number;
        expect((await putTrip(A, { rev, title: "金沢と能登" })).statusCode).toBe(200);
        expect(store.get(`trip#${P}`)!.title).toBe("金沢と能登");
        // 一覧の口にも直した題が出る（共有の方が採られる）
        expect((await myTrips(A)).find((p) => p.planId === P)!.title).toBe("金沢と能登");
    });

    it("持ち主が直したら、本人だけの古い写しを片付ける（共有を終わらせる）", async () => {
        await halfShared();
        const rev = store.get(`trip#${P}`)!.rev as number;
        await putTrip(A, { rev, title: "金沢と能登" });
        expect(((store.get(`trips#${A}`)!.list as Array<{ planId: string }>) ?? []).map((p) => p.planId)).not.toContain(P);
    });

    it("持ち主が消すと、共有の行も消える（本人だけの写しだけ消して共有が残る、をしない）", async () => {
        await halfShared();
        await call(deleteTrip, ev(A, "DELETE /user/trips/{planId}", { planId: P }));
        expect(store.has(`trip#${P}`)).toBe(false);
        expect((await myTrips(A)).map((p) => p.planId)).not.toContain(P);
        expect((await myTrips(B)).map((p) => p.planId)).not.toContain(P);
    });
});

/**
 * 会話の1通の通報（2026-11-14・札 journey.photo-ios#597・審査ガイドライン 1.2）。
 * 仲間だけ・ほかの人の文の通だけ・直近の写しを `tripreport#<plan>#<通>#<通報者>` に残す。相手には知らせない
 */
describe("会話の通報（POST /trip-share/{planId}/report）", () => {
    const report = (sub: string, body: unknown) => api(sub, "POST /trip-share/{planId}/report", {}, body);
    const messagesOf = () => store.get(`tripchat#${P}`)!.items as Array<{ id: string; from: string; text?: string }>;
    const reportRows = () => [...store.entries()].filter(([k]) => k.startsWith("tripreport#"));

    it("ほかの仲間の通を通報すると、直近の写しが残る（1人1通に1件・押し直しは上書き）", async () => {
        await sharedWithB();
        await api(A, "POST /trip-share/{planId}/chat", {}, { text: "朝いちで行こう" });
        await api(B, "POST /trip-share/{planId}/chat", {}, { text: "いやな文" });
        const target = messagesOf().find((m) => m.text === "いやな文")!;
        mockPush.mockClear();
        const r = await report(A, { messageId: target.id, reason: "harassment", note: "  何度も  " });
        expect(r.statusCode).toBe(200);
        expect(json(r)).toEqual({ success: true });
        const rows = reportRows();
        expect(rows.map(([k]) => k)).toEqual([`tripreport#${P}#${target.id}#${A}`]);
        const row = rows[0][1];
        expect(row).toMatchObject({ planId: P, messageId: target.id, reporterId: A, reportedId: B, reason: "harassment", note: "何度も" });
        expect((row.messages as Array<{ text: string }>).map((m) => m.text)).toEqual(["朝いちで行こう", "いやな文"]);
        // 🔴 `userId` の欄を持たせない（`userId-createdAt-index` に載る）
        expect(row).not.toHaveProperty("userId");
        // 相手には知らせない
        expect(mockPush).not.toHaveBeenCalled();
        await report(A, { messageId: target.id, reason: "spam" });
        expect(reportRows()).toHaveLength(1);
        expect(reportRows()[0][1]).toMatchObject({ reason: "spam" });
        expect(reportRows()[0][1]).not.toHaveProperty("note");
    });

    it("🔴 運営の窓口へ1回だけ知らせる。本文に通の中身を入れず、送れなくても成功（札 journey.photo-ios#850）", async () => {
        await sharedWithB();
        await api(B, "POST /trip-share/{planId}/chat", {}, { text: "会話の秘密の文" });
        const target = messagesOf().find((m) => m.text === "会話の秘密の文")!;
        const { expectReportNotice } = await import("./fixtures/reportNoticeCheck");
        await expectReportNotice({
            call: () => report(A, { messageId: target.id, reason: "harassment", note: "補足の秘密" }),
            kind: "旅行プランの会話", target: B, key: `tripreport#${P}#${target.id}#${A}`,
            secrets: ["会話の秘密の文", "補足の秘密"],
            reset: () => { store.delete(`tripreport#${P}#${target.id}#${A}`); },
        });
    });

    it("ブロックした後でも通報できる（写しはブロックした相手の通も入れる）", async () => {
        await sharedWithB();
        await api(B, "POST /trip-share/{planId}/chat", {}, { text: "いやな文" });
        const target = messagesOf()[0];
        block(A, B);
        expect((await report(A, { messageId: target.id, reason: "harassment" })).statusCode).toBe(200);
        expect((reportRows()[0][1].messages as Array<{ id: string }>).map((m) => m.id)).toEqual([target.id]);
    });

    it("直近 20 通を写す。古い通を通報したら、その通も頭に入れる", async () => {
        await sharedWithB();
        const { TRIP_REPORT_LAST } = await import("../tripChat");
        await api(B, "POST /trip-share/{planId}/chat", {}, { text: "古い文" });
        for (let n = 0; n < TRIP_REPORT_LAST + 2; n++) await api(A, "POST /trip-share/{planId}/chat", {}, { text: `文${n}` });
        const old = messagesOf()[0];
        expect((await report(A, { messageId: old.id, reason: "other" })).statusCode).toBe(200);
        const copied = reportRows()[0][1].messages as Array<{ id: string; text: string }>;
        expect(copied).toHaveLength(TRIP_REPORT_LAST + 1);
        expect(copied[0]).toMatchObject({ id: old.id, text: "古い文" });
        expect(copied.at(-1)!.text).toBe(`文${TRIP_REPORT_LAST + 1}`);
    });

    it("仲間でない人は 404（プランの有無も教えない）・行を書かない", async () => {
        await sharedWithB();
        await api(B, "POST /trip-share/{planId}/chat", {}, { text: "こんにちは" });
        const r = await report(C, { messageId: messagesOf()[0].id, reason: "spam" });
        expect(r.statusCode).toBe(404);
        expect(json(r).code).toBe("notFound");
        expect(reportRows()).toEqual([]);
    });

    it("自分の通・「日程に足しました」の通・無い通・形の違う id・理由の無いものは断る", async () => {
        await sharedWithB();
        await api(A, "POST /trip-share/{planId}/chat", {}, { text: "自分の文" });
        const mine = messagesOf()[0];
        const rev = store.get(`trip#${P}`)!.rev as number;
        expect((await putTrip(B, { rev, days: [{ items: [{ kind: "spot", spotId: SPOT1 }, { kind: "spot", spotId: SPOT2 }] }] })).statusCode).toBe(200);
        const event = messagesOf().find((m) => m.from === B && m.text === undefined)!;
        expect(event).toBeDefined();
        expect((await report(A, { messageId: mine.id, reason: "spam" })).statusCode).toBe(400);
        expect((await report(A, { messageId: event.id, reason: "spam" })).statusCode).toBe(400);
        const gone = await report(A, { messageId: "00000000-0000-4000-8000-000000000000", reason: "spam" });
        expect(gone.statusCode).toBe(404);
        expect(json(gone).code).toBe("messageNotFound");
        expect((await report(A, { messageId: "tripreport#x", reason: "spam" })).statusCode).toBe(400);
        expect((await report(A, { messageId: mine.id, reason: "nope" })).statusCode).toBe(400);
        expect(reportRows()).toEqual([]);
    });
});

/** 確かめ役の指摘（2026-11-14）: 押し直しで前の写しを消さない・ブロックの間柄の仲間の通を写さない */
describe("会話の通報の写し（押し直し・ブロックの間柄）", () => {
    const report = (sub: string, body: unknown) => api(sub, "POST /trip-share/{planId}/report", {}, body);
    const messagesOf = () => store.get(`tripchat#${P}`)!.items as Array<{ id: string; from: string; text?: string }>;
    const copied = () => [...store.entries()].filter(([k]) => k.startsWith("tripreport#"))
        .flatMap(([, v]) => v.messages as Array<{ id: string; from: string; text: string }>);

    it("押し直しても、前の写しにあって会話から消えた通は残る（DM の通報と同じ）", async () => {
        await sharedWithB();
        await api(B, "POST /trip-share/{planId}/chat", {}, { text: "前の文" });
        await api(B, "POST /trip-share/{planId}/chat", {}, { text: "いやな文" });
        const target = messagesOf().find((m) => m.text === "いやな文")!;
        expect((await report(A, { messageId: target.id, reason: "harassment" })).statusCode).toBe(200);
        // 「前の文」が会話から消えた（流れた・取り消された）あとに押し直す
        const row = store.get(`tripchat#${P}`)!;
        store.set(`tripchat#${P}`, { ...row, items: messagesOf().filter((m) => m.text !== "前の文") });
        await api(B, "POST /trip-share/{planId}/chat", {}, { text: "後の文" });
        expect((await report(A, { messageId: target.id, reason: "spam" })).statusCode).toBe(200);
        expect(copied().map((m) => m.text)).toEqual(["前の文", "いやな文", "後の文"]);
        expect([...store.keys()].filter((k) => k.startsWith("tripreport#"))).toHaveLength(1);
    });

    async function withC() {
        await sharedWithB();
        const { token } = json(await api(A, "POST /trip-share/{planId}/invite"));
        expect((await api(C, "POST /trip-invites/{token}/join", { token })).statusCode).toBe(200);
        await api(C, "POST /trip-share/{planId}/chat", {}, { text: "しろの文" });
        await api(B, "POST /trip-share/{planId}/chat", {}, { text: "いやな文" });
        return messagesOf().find((m) => m.text === "いやな文")!;
    }

    it("通報した人をブロックしている仲間（C）の通は写さない", async () => {
        const target = await withC();
        block(C, A);
        expect((await report(A, { messageId: target.id, reason: "harassment" })).statusCode).toBe(200);
        expect(copied().map((m) => m.from)).not.toContain(C);
        expect(copied().map((m) => m.text)).toEqual(["いやな文"]);
    });

    it("通報した人がブロックしている仲間（C）の通は写さない", async () => {
        const target = await withC();
        block(A, C);
        expect((await report(A, { messageId: target.id, reason: "harassment" })).statusCode).toBe(200);
        expect(copied().map((m) => m.from)).not.toContain(C);
        expect(copied().map((m) => m.text)).toEqual(["いやな文"]);
    });
});

// ---------------------------------------------------------------------------
// みんなの一冊（2026-12-14・GET / PUT /trip-share/{planId}/book）
// ---------------------------------------------------------------------------

const D = "dddddddd-0000-4000-8000-000000000004";

/** 写真の行（人ごとの索引に載る `userId` と `createdAt` を持つ）。既定は公開・撮影日 2026-11-23 */
function photo(uid: string, id: string, extra: Row = {}) {
    store.set(id, {
        id, userId: uid, src: `https://img.example/${id}.jpg`, title: id, published: true, publicFeed: "1",
        date: "2026-11-23", createdAt: "2026-11-25T03:00:00.000Z", srcOriginal: `https://img.example/o/${id}.jpg`, key: `k/${id}`,
        ...extra,
    });
}
const book = async (sub: string) => {
    const r = await api(sub, "GET /trip-share/{planId}/book");
    return { status: r.statusCode, body: r.statusCode === 200 ? json(r) : undefined, headers: r.headers };
};
const setIn = (sub: string, on: unknown) => api(sub, "PUT /trip-share/{planId}/book", {}, { in: on });
const bookIn = () => store.get(`trip#${P}`)?.bookIn;
const photoIds = (b: { photos: Array<{ id: string }> }) => b.photos.map((p) => p.id);

/** A が共有し、B と C が仲間 */
async function sharedWithBC() {
    await sharedWithB();
    seedDmAC();
    await api(A, "POST /trip-share/{planId}", {}, { withUserId: C });
    expect(memberIds()).toEqual([A, B, C]);
}

describe("みんなの一冊（/trip-share/{planId}/book）", () => {
    beforeEach(() => { queries.length = 0; });

    it("🔴 仲間でない人は読めない・入れられない（プランの有無も教えない 404・行は変わらない）", async () => {
        await sharedWithB();
        photo(A, "a1");
        await setIn(A, true);
        queries.length = 0;
        const before = JSON.stringify(store.get(`trip#${P}`));
        expect((await book(C)).status).toBe(404);
        expect((await setIn(C, true)).statusCode).toBe(404);
        expect(JSON.stringify(store.get(`trip#${P}`))).toBe(before);
        // 無いプランも同じ 404
        const other = "99999999-2222-4333-8444-555555555555";
        expect((await api(A, "GET /trip-share/{planId}/book", { planId: other })).statusCode).toBe(404);
        expect((await api(A, "PUT /trip-share/{planId}/book", { planId: other }, { in: true })).statusCode).toBe(404);
        expect(queries).toEqual([]);
    });

    it("本文が {in: 真偽} でなければ 400（行は変わらない）", async () => {
        await sharedWithB();
        const before = JSON.stringify(store.get(`trip#${P}`));
        for (const body of [{}, { in: "true" }, { in: 1 }, { in: null }]) {
            expect((await api(A, "PUT /trip-share/{planId}/book", {}, body)).statusCode, JSON.stringify(body)).toBe(400);
        }
        expect(JSON.stringify(store.get(`trip#${P}`))).toBe(before);
    });

    it("入れる・やめるは本人のぶんだけ。ほかの仲間の印はそのまま", async () => {
        await sharedWithBC();
        expect((await setIn(B, true)).statusCode).toBe(200);
        expect(bookIn()).toEqual([B]);
        const r = await setIn(A, true);
        expect(r.statusCode).toBe(200);
        expect(bookIn()).toEqual([A, B]);
        // 答えは読む口と同じ形
        expect(json(r).members).toEqual([
            { id: A, name: "あお", owner: true, in: true },
            { id: B, name: "べに", in: true },
            { id: C, name: "しろ", in: false },
        ]);
        expect(r.headers?.["Cache-Control"]).toMatch(/no-store/);
        await setIn(A, false);
        expect(bookIn()).toEqual([B]);
        // 同じ値をもう一度送っても行の版は進まない
        const rev = store.get(`trip#${P}`)!.rev;
        await setIn(A, false);
        expect(store.get(`trip#${P}`)!.rev).toBe(rev);
        await setIn(B, false);
        expect(store.get(`trip#${P}`)).not.toHaveProperty("bookIn");
    });

    it("同時に押しても、ほかの仲間の印を上書きしない（読んで書く間に版が進んだら読み直す）", async () => {
        await sharedWithBC();
        let raced = false;
        mockSend.mockImplementation(async (cmd: { constructor: { name: string }; input: Record<string, unknown> }) => {
            // A の書き込みの直前に、C の印を先に書かせる
            if (!raced && cmd.constructor.name === "PutCommand" && (cmd.input.Item as Row | undefined)?.id === `trip#${P}`
                && ((cmd.input.Item as Row).bookIn as string[] | undefined)?.includes(A)) {
                raced = true;
                const cur = store.get(`trip#${P}`)!;
                store.set(`trip#${P}`, { ...cur, bookIn: [C], rev: (cur.rev as number) + 1 });
            }
            return fakeSend(cmd as never);
        });
        expect((await setIn(A, true)).statusCode).toBe(200);
        expect(raced).toBe(true);
        expect(bookIn()).toEqual([A, C]);
    });

    it("入れた仲間の、旅の日付に撮った公開写真だけを古い順に返す（形は公開の一覧と同じ）", async () => {
        await sharedWithBC();
        users.set(A, { userId: A, displayName: "あお" });
        // A（入れる）: 日付の内・外、下書き・公開範囲を絞った・ストーリー・画像の無い行
        photo(A, "a-in-2", { date: "2026-11-24", createdAt: "2026-11-26T00:00:00.000Z", displayName: "古い名前" });
        photo(A, "a-in-1", { date: "2026-11-23", displayName: "古い名前" });
        photo(A, "a-before", { date: "2026-11-22" });
        photo(A, "a-after", { date: "2026-11-25" });
        photo(A, "a-draft", { published: false });
        photo(A, "a-followers", { audience: "followers", publicFeed: "restricted" });
        photo(A, "a-story", { story: true });
        photo(A, "a-nosrc", { src: undefined });
        // EXIF の撮影日時を先に見る（写真の日付より先）
        photo(A, "a-exif", { date: "2026-12-01", exif: { dateTimeOriginal: "2026:11:24 08:00:00" } });
        // 撮影日の無い写真は投稿した日（日本時間）で見る: 11/23 16:00Z = 11/24 1:00 JST は内、11/24 16:00Z = 11/25 は外
        photo(A, "a-upload-in", { date: undefined, createdAt: "2026-11-23T16:00:00.000Z" });
        photo(A, "a-upload-out", { date: undefined, createdAt: "2026-11-24T16:00:00.000Z" });
        // 旅より前に投稿した写真は、撮影日が中でも引かない（撮る前には上げられない）
        photo(A, "a-old", { createdAt: "2026-11-01T00:00:00.000Z" });
        // C（入れる）・B（入れない）
        photo(C, "c-in", { date: "2026-11-23", createdAt: "2026-11-24T00:00:00.000Z" });
        photo(B, "b-in", { date: "2026-11-23" });
        await setIn(A, true);
        await setIn(C, true);
        queries.length = 0;

        const r = await book(B);
        expect(r.status).toBe(200);
        expect(r.headers?.["Cache-Control"]).toMatch(/no-store/);
        expect(r.body.startDate).toBe("2026-11-23");
        expect(r.body.endDate).toBe("2026-11-24");
        expect(r.body.members.map((m: { id: string; in: boolean }) => [m.id, m.in])).toEqual([[A, true], [B, false], [C, true]]);
        // 撮った日の古い順・同じ日は投稿の古い順
        expect(photoIds(r.body)).toEqual(["c-in", "a-in-1", "a-upload-in", "a-exif", "a-in-2"]);
        // 入れた人1人につき1回だけ索引を引く（B は引かない）
        expect(queries.sort()).toEqual([A, C].sort());
        const first = r.body.photos.find((p: { id: string }) => p.id === "a-in-1");
        // 外に出さない欄を落とす（`stripForPublicList`）・表示名はいまの名前
        expect(first).not.toHaveProperty("srcOriginal");
        expect(first).not.toHaveProperty("key");
        expect(first).not.toHaveProperty("publicFeed");
        expect(first).toMatchObject({ id: "a-in-1", userId: A, src: "https://img.example/a-in-1.jpg", displayName: "あお" });
    });

    it("🔴 ブロックの間柄の仲間の写真は、見る人に返さない（どちら向きでも）", async () => {
        await sharedWithBC();
        photo(A, "a1");
        photo(B, "b1");
        photo(C, "c1");
        await setIn(A, true);
        await setIn(B, true);
        await setIn(C, true);
        block(A, B);
        expect(photoIds((await book(A)).body).sort()).toEqual(["a1", "c1"]);
        expect(photoIds((await book(B)).body).sort()).toEqual(["b1", "c1"]);
        expect(photoIds((await book(C)).body).sort()).toEqual(["a1", "b1", "c1"]);
    });

    it("日付の無いプランは写真を返さない（索引も引かない）", async () => {
        await sharedWithB();
        const row = store.get(`trip#${P}`)!;
        delete row.startDate;
        delete row.endDate;
        photo(A, "a1");
        await setIn(A, true);
        queries.length = 0;
        const r = await book(A);
        expect(r.status).toBe(200);
        expect(r.body).toMatchObject({ photos: [], startDate: null, endDate: null });
        expect(queries).toEqual([]);
    });

    it("1人 200 枚・一冊 600 枚で止める（読むページも止める）", async () => {
        await sharedWithBC();
        // D を仲間に足す（直接の共有の門はほかの試験で見ている）
        users.set(D, { userId: D, displayName: "くろ" });
        const row = store.get(`trip#${P}`)!;
        store.set(`trip#${P}`, { ...row, memberIds: [A, B, C, D] });
        for (const [i, uid] of [A, B, C, D].entries()) {
            for (let n = 0; n < 210; n++) {
                const t = new Date(Date.UTC(2026, 10, 25, i, 0, n)).toISOString();
                photo(uid, `${uid.slice(0, 1)}-${String(n).padStart(3, "0")}`, { date: n % 2 ? "2026-11-24" : "2026-11-23", createdAt: t });
            }
            await setIn(uid, true);
        }
        queries.length = 0;
        const r = await book(A);
        expect(r.body.photos).toHaveLength(600);
        // 1人 4 ページ（50 件ずつ）で 200 枚に届いて止まる
        expect(queries.filter((q) => q === A)).toHaveLength(4);
        const per = new Map<string, number>();
        for (const p of r.body.photos as Array<{ userId: string }>) per.set(p.userId, (per.get(p.userId) ?? 0) + 1);
        for (const n of per.values()) expect(n).toBeLessThanOrEqual(200);
        // 古い順: 11/23 の写真が先に全部並ぶ（4人 × 100 枚）
        const days = (r.body.photos as Array<{ date: string }>).map((p) => p.date);
        expect(days.slice(0, 400).every((d) => d === "2026-11-23")).toBe(true);
        expect(days.slice(400).every((d) => d === "2026-11-24")).toBe(true);
    });

    it("抜けた・外された・退会した仲間は入れていないことになり、印も行から消える", async () => {
        await sharedWithBC();
        photo(B, "b1");
        photo(C, "c1");
        await setIn(B, true);
        await setIn(C, true);
        await setIn(A, true);
        // B が抜ける
        await api(B, "DELETE /trip-share/{planId}/members/{uid}", { uid: B });
        expect(bookIn()).toEqual([A, C]);
        // C は退会
        await purgeTripSharesFor(C);
        expect(bookIn()).toEqual([A]);
        const r = await book(A);
        expect(r.body.members.map((m: { id: string }) => m.id)).toEqual([A]);
        expect(photoIds(r.body)).toEqual([]);
    });

    it("行に古い印が残っていても、今の仲間でなければ入れていないことにする（読むときに外す）", async () => {
        await sharedWithB();
        photo(C, "c1");
        const row = store.get(`trip#${P}`)!;
        store.set(`trip#${P}`, { ...row, bookIn: [C, B] });
        photo(B, "b1");
        const r = await book(A);
        expect(r.body.members).toEqual([
            { id: A, name: "あお", owner: true, in: false },
            { id: B, name: "べに", in: true },
        ]);
        expect(photoIds(r.body)).toEqual(["b1"]);
        // 次に書くときに古い印を落とす
        await setIn(A, true);
        expect(bookIn()).toEqual([A, B]);
    });
});

/** 送り直しで二重にしない鍵（2026-12-30）。同じ人の同じ `clientId` の通は1つ。鍵の無い回は今までどおり */
describe("会話の送り直し（clientId）", () => {
    const KEY1 = "client-key-0001";
    const post = (sub: string, body: unknown) => api(sub, "POST /trip-share/{planId}/chat", {}, body);
    const messagesOf = () => (store.get(`tripchat#${P}`)?.items ?? []) as Array<{ id: string; from: string; t: string; text?: string }>;
    const sentToday = (uid: string) => [...store.entries()].find(([k]) => k.startsWith(`dmday#${uid}#`))?.[1].tripSent;
    const chatWrites = () => mockSend.mock.calls.filter(([c]) => c.constructor.name === "PutCommand" && c.input.Item?.id === `tripchat#${P}`).length;
    const chatReads = () => mockSend.mock.calls.filter(([c]) => c.constructor.name === "GetCommand" && c.input.Key?.id === `tripchat#${P}`).length;

    it("🔴 同じ鍵で2回送ると、通は1つ・知らせは1回・1日の数も1つ。2回目は初めの通を返す", async () => {
        await sharedWithB();
        mockPush.mockClear();
        const first = await post(A, { text: "朝いち", clientId: KEY1 });
        expect(json(first).message).toMatchObject({ id: KEY1, mine: true, text: "朝いち" });
        const again = await post(A, { text: "朝いち", clientId: KEY1 });
        expect(again.statusCode).toBe(200);
        expect(json(again)).toEqual(json(first));
        expect(messagesOf()).toHaveLength(1);
        expect(store.get(`tripchat#${P}`)!.seq).toBe(1);
        expect(mockPush).toHaveBeenCalledTimes(1);
        expect(sentToday(A)).toBe(1);
        expect(chatWrites()).toBe(1);
    });

    it("🔴 同時に2回届いても1つ（知らせ1回・同じ通を返す）", async () => {
        await sharedWithB();
        mockPush.mockClear();
        const [x, y] = await Promise.all([post(A, { text: "朝いち", clientId: KEY1 }), post(A, { text: "朝いち", clientId: KEY1 })]);
        expect([x.statusCode, y.statusCode]).toEqual([200, 200]);
        expect(json(x)).toEqual(json(y));
        expect(messagesOf()).toHaveLength(1);
        expect(mockPush).toHaveBeenCalledTimes(1);
        expect(sentToday(A)).toBe(1);
    });

    it("🔴 ほかの人の同じ鍵とぶつかったら、新しい id で足す（人の通を返さない）", async () => {
        await sharedWithB();
        await post(B, { text: "Bの文", clientId: KEY1 });
        const r = json(await post(A, { text: "Aの文", clientId: KEY1 })).message;
        expect(r).toMatchObject({ mine: true, text: "Aの文" });
        expect(r.id).not.toBe(KEY1);
        expect(messagesOf().map((m) => m.text)).toEqual(["Bの文", "Aの文"]);
        expect(new Set(messagesOf().map((m) => m.id)).size).toBe(2);
    });

    it("上限ちょうどの1通の送り直しは 429 にせず、その通を返す。新しい通は 429", async () => {
        await sharedWithB();
        const { TRIP_CHAT_DAILY_SENT } = await import("../dm");
        await post(A, { text: "最後の1通", clientId: KEY1 });
        const key = [...store.keys()].find((k) => k.startsWith(`dmday#${A}#`))!;
        store.set(key, { ...store.get(key)!, tripSent: TRIP_CHAT_DAILY_SENT });
        const again = await post(A, { text: "最後の1通", clientId: KEY1 });
        expect(again.statusCode).toBe(200);
        expect(json(again).message.id).toBe(KEY1);
        expect((await post(A, { text: "越えた", clientId: "client-key-0002" })).statusCode).toBe(429);
        expect(messagesOf()).toHaveLength(1);
        expect(sentToday(A)).toBe(TRIP_CHAT_DAILY_SENT);
    });

    it("🔴 書けたのに応答だけ落ちて条件に外れた回は、二重にせず、知らせは出す", async () => {
        await sharedWithB();
        mockPush.mockClear();
        let lost = false;
        mockSend.mockImplementation(async (cmd) => {
            const res = fakeSend(cmd);
            if (!lost && cmd.constructor.name === "PutCommand" && cmd.input.Item?.id === `tripchat#${P}`) {
                lost = true;
                throw Object.assign(new Error("cond"), { name: "ConditionalCheckFailedException" });
            }
            return res;
        });
        expect((await post(A, { text: "朝いち", clientId: KEY1 })).statusCode).toBe(200);
        expect(lost).toBe(true);
        expect(messagesOf()).toHaveLength(1);
        expect(mockPush).toHaveBeenCalledTimes(1);
        expect(sentToday(A)).toBe(1);
    });

    it("送り直しは、そのあと届いた人の通を「読んだ」にしない", async () => {
        await sharedWithB();
        await post(A, { text: "朝いち", clientId: KEY1 });
        await post(B, { text: "いいね" });
        await post(A, { text: "朝いち", clientId: KEY1 });
        expect((store.get(`tripsjoined#${A}`)!.reads as Record<string, number>)[P]).toBe(1);
    });

    it("鍵の無い回・形の違う鍵は今までどおり（2回送れば2つ・会話を読む回数も増えない）", async () => {
        await sharedWithB();
        mockPush.mockClear();
        for (const extra of [{}, {}, { clientId: "short" }, { clientId: "bad#key#0001" }, { clientId: 12345678 }, { clientId: "x".repeat(65) }]) {
            mockSend.mockClear();
            const r = json(await post(A, { text: "同じ文", ...extra })).message;
            expect(r.id).toMatch(/^[0-9a-f-]{36}$/);
            expect([chatReads(), chatWrites()]).toEqual([1, 1]);
        }
        expect(messagesOf()).toHaveLength(6);
        expect(mockPush).toHaveBeenCalledTimes(6);
        mockSend.mockClear();
        await post(A, { text: "鍵つき", clientId: KEY1 });
        expect([chatReads(), chatWrites()], "鍵つきのふつうの1通で読み書きが増えた").toEqual([1, 1]);
    });

    it("🔴 鍵で送った通も通報できる", async () => {
        await sharedWithB();
        await post(B, { text: "いやな文", clientId: "Abc_def-1234" });
        const r = await api(A, "POST /trip-share/{planId}/report", {}, { messageId: "Abc_def-1234", reason: "harassment" });
        expect(r.statusCode).toBe(200);
        expect(store.has(`tripreport#${P}#Abc_def-1234#${A}`)).toBe(true);
    });
});
