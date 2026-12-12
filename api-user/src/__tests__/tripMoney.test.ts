import { describe, it, expect, vi, beforeEach } from "vitest";
import { makeFakeSend } from "./tripFakeStore";

/**
 * 旅行プランのお金のメモ（`tripMoney.ts`）。
 *
 * ここで縛ること:
 *  1. **プランを読める人だけ**が読む、足す、直す、消すができる（共有したプランは仲間、共有していないプランは持ち主）。
 *     ほかの人には、プランが在るかどうかも教えない（404）
 *  2. 入力の決まり（名前 1〜40 文字、金額 1〜10,000,000 円の整数、払った人は今の仲間）
 *  3. 1つのプランに 100 件まで（超えたら断る）
 *  4. **同時に足しても項目が消えない**（`rev` の CAS で読み直してやり直す）
 *  5. 答えの形（`currency`・`items`・`members`）。抜けた人の項目も残る
 *  6. プランを消すと、メモの行も消える（本人のプラン、共有したプラン、退会）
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
vi.mock("../apns", async (orig) => ({ ...(await orig<typeof import("../apns")>()), apnsConfigured: () => false }));

const fakeSend = makeFakeSend(store, users);

const { handler, TRIP_EXPENSES_MAX, planAccess } = await import("../tripMoney");
const { deleteTrip, purgeOwnTripMoney } = await import("../tripPlans");
const { handler: shareHandler } = await import("../tripShare");

const A = "aaaaaaaa-0000-4000-8000-000000000001";
const B = "bbbbbbbb-0000-4000-8000-000000000002";
const C = "cccccccc-0000-4000-8000-000000000003";
const P = "11111111-2222-4333-8444-555555555555";
const Q = "99999999-2222-4333-8444-555555555555";

type Res = { statusCode: number; body: string };
const ev = (sub: string, routeKey: string, path: Record<string, string>, body?: unknown) =>
    ({
        routeKey,
        requestContext: { authorizer: { jwt: { claims: { sub } } }, http: { method: routeKey.split(" ")[0] } },
        pathParameters: path,
        ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    }) as never;
const call = async (h: unknown, e: unknown) => (await (h as (e: unknown, c: unknown, cb: unknown) => Promise<Res>)(e, {}, () => undefined));
const json = (r: Res) => JSON.parse(r.body);

const LIST = "GET /user/trips/{planId}/expenses";
const ADD = "POST /user/trips/{planId}/expenses";
const EDIT = "PUT /user/trips/{planId}/expenses/{expenseId}";
const DEL = "DELETE /user/trips/{planId}/expenses/{expenseId}";
const api = (sub: string, route: string, body?: unknown, path: Record<string, string> = {}) =>
    call(handler, ev(sub, route, { planId: P, ...path }, body));
const add = (sub: string, body: unknown, planId = P) => call(handler, ev(sub, ADD, { planId }, body));

/** A が本人だけのプラン P を持っている */
function seedOwnPlan(owner = A, planId = P) {
    const cur = (store.get(`trips#${owner}`)?.list as unknown[] | undefined) ?? [];
    store.set(`trips#${owner}`, {
        id: `trips#${owner}`, uid: owner, rev: 1,
        list: [...cur, { planId, ownerId: owner, title: "秋の金沢", days: [], visibility: "private",
            createdAt: "2026-11-01T00:00:00.000Z", updatedAt: "2026-11-01T00:00:00.000Z" }],
    });
}
/** 共有したプラン P（仲間は `members`） */
function seedShared(members: string[], owner = members[0]) {
    store.set(`trip#${P}`, {
        id: `trip#${P}`, uid: P, rev: 1, planId: P, ownerId: owner, title: "秋の金沢", days: [], visibility: "shared",
        memberIds: members, createdAt: "2026-11-01T00:00:00.000Z", updatedAt: "2026-11-01T00:00:00.000Z",
    });
    for (const m of members) store.set(`tripsjoined#${m}`, { id: `tripsjoined#${m}`, uid: m, rev: 1, list: [P], reads: {}, left: [] });
}
const moneyRow = () => store.get(`tripmoney#${P}`);
const items = () => (moneyRow()?.items as Array<Record<string, unknown>> | undefined) ?? [];

beforeEach(() => {
    store.clear();
    users.clear();
    for (const [id, name] of [[A, "あお"], [B, "べに"], [C, "しろ"]]) users.set(id, { userId: id, displayName: name });
    mockSend.mockReset();
    mockSend.mockImplementation(async (cmd) => fakeSend(cmd));
});

describe("足す、直す、消す（仲間）", () => {
    it("仲間が足すと、答えに項目と今の仲間が入る（払った人を省くと自分）", async () => {
        seedShared([A, B]);
        const r = await add(B, { title: "  宿（2泊）  ", amount: 34200 });
        expect(r.statusCode).toBe(200);
        const body = json(r);
        expect(body.currency).toBe("JPY");
        expect(body.members).toEqual([{ userId: A, name: "あお" }, { userId: B, name: "べに" }]);
        expect(body.items).toHaveLength(1);
        expect(body.items[0]).toMatchObject({ title: "宿（2泊）", amount: 34200, paidBy: B, createdBy: B });
        expect(body.items[0].id).toMatch(/^[A-Za-z0-9_-]{8}$/);
        expect(Date.parse(body.items[0].createdAt)).not.toBeNaN();
        expect(Object.keys(body.items[0]).sort()).toEqual(["amount", "createdAt", "createdBy", "id", "paidBy", "title"]);
        // 行に通貨を持つ。🔴 `userId` の欄を持たせない（`userId-createdAt-index` に載る）
        expect(moneyRow()).toMatchObject({ currency: "JPY", planId: P });
        expect(moneyRow()).not.toHaveProperty("userId");
    });

    it("払った人にほかの仲間を選べる。一覧の口も同じ形を返す", async () => {
        seedShared([A, B]);
        await add(A, { title: "宿", amount: 34200 });
        await add(A, { title: "レンタカー", amount: 12800, paidBy: B });
        const r = await api(A, LIST);
        expect(r.statusCode).toBe(200);
        expect(json(r).items.map((x: { title: string; paidBy: string }) => [x.title, x.paidBy])).toEqual([["宿", A], ["レンタカー", B]]);
        expect(json(r).members.map((m: { userId: string }) => m.userId)).toEqual([A, B]);
    });

    it("ほかの仲間が足した項目も直せる（送った欄だけ変わる）", async () => {
        seedShared([A, B]);
        const id = json(await add(A, { title: "宿", amount: 34200 })).items[0].id;
        const r = await api(B, EDIT, { amount: 36000, paidBy: B }, { expenseId: id });
        expect(r.statusCode).toBe(200);
        expect(json(r).items[0]).toMatchObject({ id, title: "宿", amount: 36000, paidBy: B, createdBy: A });
        const r2 = await api(B, EDIT, { title: "宿（3泊）" }, { expenseId: id });
        expect(json(r2).items[0]).toMatchObject({ title: "宿（3泊）", amount: 36000 });
    });

    it("消せる。もう無い項目を消しても 200（押し直しで困らない）", async () => {
        seedShared([A, B]);
        const id = json(await add(A, { title: "宿", amount: 34200 })).items[0].id;
        await add(A, { title: "夕食", amount: 9000 });
        const r = await api(B, DEL, undefined, { expenseId: id });
        expect(r.statusCode).toBe(200);
        expect(json(r).items.map((x: { title: string }) => x.title)).toEqual(["夕食"]);
        expect((await api(B, DEL, undefined, { expenseId: id })).statusCode).toBe(200);
        expect(items()).toHaveLength(1);
    });

    it("無い項目を直すと 404 expenseNotFound", async () => {
        seedShared([A, B]);
        const r = await api(A, EDIT, { amount: 1 }, { expenseId: "zzzzzzzz" });
        expect(r.statusCode).toBe(404);
        expect(json(r).code).toBe("expenseNotFound");
    });

    it("共有していないプランは持ち主だけが使える（仲間は持ち主1人）", async () => {
        seedOwnPlan();
        const r = await add(A, { title: "新幹線", amount: 14000 });
        expect(r.statusCode).toBe(200);
        expect(json(r).members).toEqual([{ userId: A, name: "あお" }]);
        // 持ち主でない人を払った人にはできない
        expect(json(await add(A, { title: "x", amount: 1, paidBy: B })).code).toBe("badPaidBy");
    });
});

describe("🔴 仲間でない人には、プランの有無も教えない（404）", () => {
    it("共有したプランの仲間でない人は、読む、足す、直す、消すのどれも 404 で、行も変わらない", async () => {
        seedShared([A, B]);
        const id = json(await add(A, { title: "宿", amount: 34200 })).items[0].id;
        const before = JSON.stringify(moneyRow());
        for (const r of [
            await api(C, LIST),
            await add(C, { title: "x", amount: 1 }),
            await api(C, EDIT, { amount: 1 }, { expenseId: id }),
            await api(C, DEL, undefined, { expenseId: id }),
        ]) {
            expect(r.statusCode).toBe(404);
            expect(json(r).code).toBe("notFound");
        }
        expect(JSON.stringify(moneyRow())).toBe(before);
    });

    it("他人の共有していないプランも 404（無いプランと同じ答え）", async () => {
        seedOwnPlan(A);
        expect((await api(B, LIST)).statusCode).toBe(404);
        expect((await add(B, { title: "x", amount: 1 })).statusCode).toBe(404);
        expect((await add(B, { title: "x", amount: 1 }, Q)).statusCode).toBe(404);
        expect(moneyRow()).toBeUndefined();
    });

    it("抜けた人は、前に自分が足した項目でも読めない", async () => {
        seedShared([A, B]);
        await add(B, { title: "宿", amount: 34200 });
        seedShared([A]);
        expect((await api(B, LIST)).statusCode).toBe(404);
    });

    it("共有の行が在れば、本人の一覧に古い写しが残っていても仲間かどうかで決める", async () => {
        seedOwnPlan(C);
        seedShared([A, B]);
        expect(await planAccess(C, P)).toBeNull();
        expect(await planAccess(B, P)).toEqual([A, B]);
    });

    it("planId の形でないものは 404", async () => {
        const r = await call(handler, ev(A, LIST, { planId: "trips#x" }));
        expect(r.statusCode).toBe(404);
    });
});

describe("入力の決まり", () => {
    beforeEach(() => seedShared([A, B]));

    it("名前は前後の空白を落として 1〜40 文字", async () => {
        expect(json(await add(A, { title: "   ", amount: 1 })).code).toBe("badTitle");
        expect(json(await add(A, { amount: 1 })).code).toBe("badTitle");
        expect(json(await add(A, { title: 12, amount: 1 })).code).toBe("badTitle");
        expect(json(await add(A, { title: "あ".repeat(41), amount: 1 })).code).toBe("badTitle");
        expect((await add(A, { title: ` ${"あ".repeat(40)} `, amount: 1 })).statusCode).toBe(200);
        // 制御文字は落とす（ほかのプランの文と同じ）
        expect(json(await add(A, { title: "夕\u0007食", amount: 1 })).items.at(-1).title).toBe("夕食");
    });

    it("金額は 1〜10,000,000 の整数（文字列、小数、0、負は断る）", async () => {
        for (const amount of [0, -1, 1.5, 10_000_001, "1000", null, undefined, Number.NaN]) {
            const r = await add(A, { title: "x", amount });
            expect(r.statusCode, String(amount)).toBe(400);
            expect(json(r).code).toBe("badAmount");
        }
        expect((await add(A, { title: "x", amount: 1 })).statusCode).toBe(200);
        expect((await add(A, { title: "x", amount: 10_000_000 })).statusCode).toBe(200);
    });

    it("払った人は今の仲間だけ（足すときも直すときも）", async () => {
        const r = await add(A, { title: "x", amount: 1, paidBy: C });
        expect(r.statusCode).toBe(400);
        expect(json(r).code).toBe("badPaidBy");
        expect(json(await add(A, { title: "x", amount: 1, paidBy: "not-a-user" })).code).toBe("badPaidBy");
        const id = json(await add(A, { title: "x", amount: 1 })).items[0].id;
        expect(json(await api(A, EDIT, { paidBy: C }, { expenseId: id })).code).toBe("badPaidBy");
        expect(items()).toHaveLength(1);
    });

    it("直す欄が無ければ 400、読めない値なら書かない", async () => {
        const id = json(await add(A, { title: "宿", amount: 100 })).items[0].id;
        expect(json(await api(A, EDIT, {}, { expenseId: id })).code).toBe("noChange");
        expect(json(await api(A, EDIT, { title: "新しい名前", amount: 0 }, { expenseId: id })).code).toBe("badAmount");
        expect(items()[0]).toMatchObject({ title: "宿", amount: 100 });
    });

    it("ひどい言葉は保存しない（ほかのプランの文と同じ見張り）", async () => {
        const { findBlockedTextIn } = await import("../contentFilter");
        // 見張りが止める語を1つ探す（語の一覧を試験に書き写さない）
        const word = ["死ね", "殺す", "ころす"].find((w) => findBlockedTextIn(w) !== null);
        expect(word).toBeDefined();
        const r = await add(A, { title: word, amount: 1 });
        expect(r.statusCode).toBe(400);
        expect(items()).toHaveLength(0);
    });
});

describe(`1つのプランに ${100} 件まで`, () => {
    it("上限に達したら 403 limit で断り、古い項目を落とさない", async () => {
        seedShared([A, B]);
        expect(TRIP_EXPENSES_MAX).toBe(100);
        store.set(`tripmoney#${P}`, {
            id: `tripmoney#${P}`, uid: P, rev: 5, planId: P, currency: "JPY",
            items: Array.from({ length: TRIP_EXPENSES_MAX }, (_, n) => ({
                id: `id${String(n).padStart(6, "0")}`, title: `項目${n}`, amount: 100, paidBy: A, createdBy: A, createdAt: "2026-11-01T00:00:00.000Z",
            })),
        });
        const r = await add(B, { title: "もう1つ", amount: 1 });
        expect(r.statusCode).toBe(403);
        expect(json(r).code).toBe("limit");
        expect(items()).toHaveLength(TRIP_EXPENSES_MAX);
        expect(items()[0].title).toBe("項目0");
        // 1つ消せば、また足せる
        await api(A, DEL, undefined, { expenseId: "id000000" });
        expect((await add(B, { title: "もう1つ", amount: 1 })).statusCode).toBe(200);
    });
});

describe("同時に足しても項目が消えない", () => {
    it("読んでから書くまでに別の人が足しても、読み直して両方残す", async () => {
        seedShared([A, B]);
        await add(A, { title: "宿", amount: 34200 });
        // A が足そうとして行を読んだ直後に、B の書き込みが先に入る
        let raced = false;
        mockSend.mockImplementation(async (cmd: { constructor: { name: string }; input: { Item?: Row } }) => {
            if (!raced && cmd.constructor.name === "PutCommand" && cmd.input.Item?.id === `tripmoney#${P}`) {
                raced = true;
                mockSend.mockImplementation(async (c) => fakeSend(c));
                const rb = await add(B, { title: "レンタカー", amount: 12800 });
                expect(rb.statusCode).toBe(200);
            }
            return fakeSend(cmd as never);
        });
        const ra = await add(A, { title: "夕食", amount: 9000 });
        expect(raced).toBe(true);
        expect(ra.statusCode).toBe(200);
        expect(items().map((x) => x.title)).toEqual(["宿", "レンタカー", "夕食"]);
        expect(json(ra).items).toHaveLength(3);
    });

    it("並べて 10 件足しても、10 件とも残る", async () => {
        seedShared([A, B]);
        // 書き込みの順を入れ替えるため、行を読むたびに一度だけ待つ
        mockSend.mockImplementation(async (cmd) => {
            await new Promise((r) => setTimeout(r, Math.random() * 3));
            return fakeSend(cmd);
        });
        const rs = await Promise.all(Array.from({ length: 10 }, (_, n) => add(n % 2 ? A : B, { title: `項目${n}`, amount: n + 1 })));
        // ぶつかり続けた回は 503（足したことにしない）。200 の回の分は必ず残る
        const okTitles = rs.map((r, n) => (r.statusCode === 200 ? `項目${n}` : null)).filter(Boolean);
        for (const r of rs) expect([200, 503]).toContain(r.statusCode);
        expect(items().map((x) => x.title).sort()).toEqual([...okTitles].sort());
        expect(okTitles.length).toBeGreaterThan(0);
    });
});

describe("抜けた人、プランが消えるとき", () => {
    it("払った人が抜けても項目は残り、仲間の一覧からは外れる", async () => {
        seedShared([A, B]);
        await add(B, { title: "宿", amount: 34200 });
        // B が抜ける（今の口）
        const r = await call(shareHandler, ev(B, "DELETE /trip-share/{planId}/members/{uid}", { planId: P, uid: B }, {}));
        expect(r.statusCode).toBe(200);
        const body = json(await api(A, LIST));
        expect(body.items).toHaveLength(1);
        expect(body.items[0].paidBy).toBe(B);
        expect(body.members.map((m: { userId: string }) => m.userId)).toEqual([A]);
        // 抜けた人の項目でも、払った人を送らなければ直せる
        const id = body.items[0].id;
        expect(json(await api(A, EDIT, { amount: 30000 }, { expenseId: id })).items[0]).toMatchObject({ paidBy: B, amount: 30000 });
    });

    it("最後の1人が抜けたら、プランと一緒にメモの行も消える", async () => {
        seedShared([A]);
        await add(A, { title: "宿", amount: 34200 });
        await call(shareHandler, ev(A, "DELETE /trip-share/{planId}/members/{uid}", { planId: P, uid: A }, {}));
        expect(store.has(`trip#${P}`)).toBe(false);
        expect(moneyRow()).toBeUndefined();
    });

    it("共有していないプランを消すと、メモの行も消える。他人が同じ planId で消そうとしても消えない", async () => {
        seedOwnPlan();
        await add(A, { title: "宿", amount: 34200 });
        const del = (sub: string) => call(deleteTrip, ev(sub, "DELETE /user/trips/{planId}", { planId: P }));
        expect((await del(B)).statusCode).toBe(200);
        expect(moneyRow()).toBeDefined();
        expect((await del(A)).statusCode).toBe(200);
        expect(moneyRow()).toBeUndefined();
    });

    it("持ち主が共有したプランを消すと、メモの行も消える", async () => {
        seedShared([A, B]);
        await add(B, { title: "宿", amount: 34200 });
        await call(deleteTrip, ev(A, "DELETE /user/trips/{planId}", { planId: P }));
        expect(moneyRow()).toBeUndefined();
    });

    it("退会: 共有していない自分のプランのメモは消し、共有したプランのメモは残す（仲間が使う）", async () => {
        seedShared([A, B]);
        seedOwnPlan(A, Q);
        await add(B, { title: "宿", amount: 34200 });
        await add(A, { title: "新幹線", amount: 14000 }, Q);
        expect(store.has(`tripmoney#${Q}`)).toBe(true);
        await purgeOwnTripMoney(A);
        expect(store.has(`tripmoney#${Q}`)).toBe(false);
        expect(moneyRow()).toBeDefined();
    });
});
