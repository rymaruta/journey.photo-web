import { describe, it, expect, vi, beforeEach } from "vitest";
import { makeFakeDdb } from "./fixtures/fakeAiDdb";

/**
 * アプリ全体の月の止めの分け方（`aiQuota.ts`・2026-12-26）。固定したいこと:
 *
 *  1. 写真は、写真だけの月の合計が半分（200円）で止まる。日割りは無い
 *  2. 旅行プランと「AI に頼む」の日割りは、写真の分を除いて見る。写真が 0円なら前とまったく同じ判定
 *  3. 全部の合計が 400円に届いたら、どれも止まる
 *  4. 先に取る、直す、戻す、のどれでも、合計 = 写真 + それ以外、が崩れない
 */
const fake = vi.hoisted(() => ({ db: null as ReturnType<typeof import("./fixtures/fakeAiDdb").makeFakeDdb> | null }));
vi.mock("../dynamodb", () => ({ ddb: { send: (cmd: never) => fake.db!.send(cmd) }, PHOTOS_TABLE: "photos-test", USER_INDEX: "i" }));

const { globalAllowance, globalPhotoCap, readQuota, releaseUse, reserveUse, settleUse } = await import("../aiQuota");
const { GLOBAL_MONTH_COST_CAP, estimateCost, reserveCost, PHOTO_PLACE_MODEL } = await import("../tripAiConfig");
const { resetAiConfigForTest, setCurrentAiConfig, DEFAULT_AI_CONFIG } = await import("../aiConfig");
const { aiUseAllMonthKey, jstMonth } = await import("../tripAiKeys");
type Kind = "trip" | "ask" | "photo";

const at = (day: number) => Date.parse(`2026-12-${String(day).padStart(2, "0")}T03:00:00Z`);
const KEY = aiUseAllMonthKey("2026-12");
const all = () => fake.db!.items.get(KEY) as Record<string, number> | undefined;
const seed = (f: Record<string, unknown>) => fake.db!.items.set(KEY, { id: KEY, ...f });
let n = 0;
/** 毎回別の人として1回取る（1人の上限に当たらないように） */
const take = (kind: Kind, now: number) => reserveUse(`u${n++}`, "pro", kind, "server", now);
const sum = () => {
    const r = all()!;
    expect(r.costMilliYen).toBe((r.photoMilliYen ?? 0) + (r.restMilliYen ?? r.costMilliYen));
    return r;
};
/** 1枚の実際の額（測った80枚の平均） */
const PHOTO_ACTUAL = estimateCost(1262, 53, PHOTO_PLACE_MODEL.id);

beforeEach(() => { fake.db = makeFakeDdb(); resetAiConfigForTest(); n = 0; });

describe("写真の止め", () => {
    it("全体の止めの半分で、管理画面で全体を変えると一緒に動く", () => {
        expect(globalPhotoCap()).toBe(200_000);
        setCurrentAiConfig({ ...DEFAULT_AI_CONFIG, globalCapYen: 300 });
        expect(globalPhotoCap()).toBe(150_000);
    });
    it("月の初日から日割り無しで使え、200円で写真だけ止まる。旅行プランと「AI に頼む」は動く", async () => {
        let ok = 0;
        while (ok < 2000) {
            const r = await take("photo", at(1));
            if (!r.ok) { expect(r.reason).toBe("global"); break; }
            await settleUse(`u${n - 1}`, "photo", at(1), r.cost, PHOTO_ACTUAL);
            ok++;
        }
        expect(ok).toBe(Math.floor((200_000 - reserveCost("photo")) / PHOTO_ACTUAL) + 1);
        expect(sum().photoMilliYen).toBeLessThanOrEqual(200_000);
        expect((await take("trip", at(1))).ok).toBe(true);
        expect((await take("ask", at(1))).ok).toBe(true);
        const q = await readQuota("x", "pro", at(1));
        expect([q.photo.serverAllowed, q.trip.serverAllowed, q.ask.serverAllowed]).toEqual([false, true, true]);
    });
    it("止めちょうどまでは取れて、1 越えると取れない", async () => {
        const c = reserveCost("photo");
        seed({ costMilliYen: 200_000 - c, photoMilliYen: 200_000 - c, restMilliYen: 0 });
        expect((await take("photo", at(1))).ok).toBe(true);
        seed({ costMilliYen: 200_001 - c, photoMilliYen: 200_001 - c, restMilliYen: 0 });
        expect((await take("photo", at(1))).ok).toBe(false);
    });
});

describe("旅行プランと「AI に頼む」の止め", () => {
    it("月の初日に写真を100枚使っても、両方とも動く", async () => {
        for (let i = 0; i < 100; i++) {
            const r = await take("photo", at(1));
            expect(r.ok).toBe(true);
            await settleUse(`u${n - 1}`, "photo", at(1), reserveCost("photo"), PHOTO_ACTUAL);
        }
        // 前の形ならここで止まっていた（初日の分は 約12.9円）
        expect(sum().costMilliYen).toBeGreaterThan(globalAllowance(at(1)));
        expect((await take("trip", at(1))).ok).toBe(true);
        expect((await take("ask", at(1))).ok).toBe(true);
    });
    it("写真込みで全体が 400円に届いたら、どれも止まる（月の終わりでも、それぞれの分に余りがあっても）", async () => {
        seed({ costMilliYen: GLOBAL_MONTH_COST_CAP, photoMilliYen: 150_000, restMilliYen: 250_000 });
        for (const k of ["trip", "ask", "photo"] as const) expect(await take(k, at(31))).toMatchObject({ ok: false, reason: "global" });
        // 取れなかった回の全体の額は動かない
        expect(sum().costMilliYen).toBe(GLOBAL_MONTH_COST_CAP);
        const q = await readQuota("x", "pro", at(31));
        expect([q.photo.serverAllowed, q.trip.serverAllowed, q.ask.serverAllowed]).toEqual([false, false, false]);
    });
    it("全体の止めちょうどまでは取れる", async () => {
        for (const k of ["trip", "ask", "photo"] as const) {
            const base = GLOBAL_MONTH_COST_CAP - reserveCost(k);
            seed({ costMilliYen: base, photoMilliYen: 150_000, restMilliYen: base - 150_000 });
            expect((await take(k, at(31))).ok, k).toBe(true);
            seed({ costMilliYen: base + 1, photoMilliYen: 150_000, restMilliYen: base + 1 - 150_000 });
            expect((await take(k, at(31))).ok, k).toBe(false);
        }
    });
    it("写真が 0円なら、どの日でも、どの額でも、前の計算と同じ判定（昔の行、欄のある行、行の無い月）", async () => {
        // 前の計算: 合計 + 1回分 ≦ 400円 × 日 ÷ 月の日数
        const before = (cost: number, est: number, day: number) => cost + est <= Math.floor((GLOBAL_MONTH_COST_CAP * day) / 31);
        let checked = 0, passed = 0;
        for (let day = 1; day <= 31; day++) for (const kind of ["trip", "ask"] as const) {
            const est = reserveCost(kind), edge = globalAllowance(at(day)) - est;
            for (const cost of [0, 1, edge - 1, edge, edge + 1, 200_000, GLOBAL_MONTH_COST_CAP - est, GLOBAL_MONTH_COST_CAP]) {
                for (const row of [{ costMilliYen: cost }, { costMilliYen: cost, restMilliYen: cost }, { costMilliYen: cost, restMilliYen: cost, photoMilliYen: 0 }]) {
                    seed(row);
                    const want = before(cost, est, day);
                    expect((await readQuota("x", "pro", at(day)))[kind].serverAllowed).toBe(want);
                    expect((await take(kind, at(day))).ok, `${day}日 ${kind} ${cost}`).toBe(want);
                    expect(all()!.costMilliYen).toBe(want ? cost + est : cost);
                    checked++; if (want) passed++;
                }
            }
            fake.db!.items.delete(KEY);
            expect((await take(kind, at(day))).ok).toBe(before(0, est, day));
        }
        expect(passed).toBeGreaterThan(300);
        expect(checked - passed).toBeGreaterThan(300);
    });
});

describe("数えの崩れない守り", () => {
    it("昔の行（合計だけ）に写真が先に来ても、それまでの分は旅行プランと「AI に頼む」の分として残る", async () => {
        seed({ costMilliYen: 12_000 });
        await take("photo", at(1));
        expect(sum()).toMatchObject({ restMilliYen: 12_000, photoMilliYen: reserveCost("photo") });
        // 初日の分（約12.9円）の残りは約0.9円。写真の分を引いて見る
        const est = reserveCost("trip");
        expect((await take("trip", at(1))).ok).toBe(12_000 + est <= globalAllowance(at(1)));
    });
    it("先に取った額を、実際の額に直す（下がる、上がる）、戻す、のどれでも両方の数えが動く", async () => {
        for (const kind of ["photo", "trip", "ask"] as const) {
            fake.db = makeFakeDdb();
            const own = kind === "photo" ? "photoMilliYen" : "restMilliYen";
            const r = await take(kind, at(20));
            const uid = `u${n - 1}`;
            if (!r.ok) throw new Error("取れない");
            expect(sum()).toMatchObject({ costMilliYen: r.cost, [own]: r.cost });
            await settleUse(uid, kind, at(20), r.cost, 100);
            expect(sum()).toMatchObject({ costMilliYen: 100, [own]: 100 });
            await settleUse(uid, kind, at(20), 100, 5_000);
            expect(sum()).toMatchObject({ costMilliYen: 5_000, [own]: 5_000 });
            const r2 = await take(kind, at(20));
            if (!r2.ok) throw new Error("取れない");
            await releaseUse(`u${n - 1}`, kind, at(20), r2.cost);
            expect(sum()).toMatchObject({ costMilliYen: 5_000, [own]: 5_000 });
        }
    });
    it("実際の額が先取りを越えて止めを越えても、数えは両方に残る", async () => {
        const c = reserveCost("photo");
        seed({ costMilliYen: GLOBAL_MONTH_COST_CAP, photoMilliYen: 150_000, restMilliYen: 250_000 });
        await settleUse("u", "photo", at(31), c, c + 700);
        expect(sum()).toMatchObject({ costMilliYen: GLOBAL_MONTH_COST_CAP + 700, photoMilliYen: 150_700 });
    });
    it("3つを同時に取っても、写真は200円、全体は400円を越えない", async () => {
        const c = reserveCost("photo");
        seed({ costMilliYen: 200_000 - 3 * c, photoMilliYen: 200_000 - 3 * c, restMilliYen: 0 });
        const photos = await Promise.all(Array.from({ length: 10 }, () => take("photo", at(1))));
        expect(photos.filter((r) => r.ok)).toHaveLength(3);
        expect(sum().photoMilliYen).toBe(200_000);
        const left = 5_000;
        seed({ costMilliYen: GLOBAL_MONTH_COST_CAP - left, photoMilliYen: 100_000, restMilliYen: 300_000 - left });
        await Promise.all(Array.from({ length: 30 }, (_, i) => take((["trip", "ask", "photo"] as const)[i % 3], at(31))));
        expect(sum().costMilliYen).toBeLessThanOrEqual(GLOBAL_MONTH_COST_CAP);
        expect(sum().costMilliYen).toBeGreaterThan(GLOBAL_MONTH_COST_CAP - left);
    });
    it("管理画面が読む合計（costMilliYen）は、写真も含めた全部のまま", async () => {
        await take("photo", at(5));
        await take("ask", at(5));
        expect(all()!.costMilliYen).toBe(reserveCost("photo") + reserveCost("ask"));
        expect((await readQuota("x", "pro", at(5))).globalCost).toBe(all()!.costMilliYen);
        expect(jstMonth(at(5))).toBe("2026-12");
    });
});
