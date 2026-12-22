import { describe, it, expect, vi } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

/**
 * `likers#<写真ID>`（その写真にいいねした人）の埋め戻し（`scripts/backfill-likers.js`）。
 * 一覧の行は 2026-12-20 から書いているので、それより前のいいねは名前が出ない。ここで足す。
 *
 * データを書き換える作業なので `main()` にも当てる（`likesBackfill.test.ts` と同じ形）。
 */
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { buildLikers, mergeLikers, LIKERS_MAX, PHOTO_SKIP, main } = require("../backfill-likers.js");

const U1 = "11111111-1111-4111-8111-111111111111";
const U2 = "22222222-2222-4222-8222-222222222222";
const U3 = "33333333-3333-4333-8333-333333333333";
const P1 = "aaaaaaaa-0000-4000-8000-aaaaaaaaaaaa";
const P2 = "bbbbbbbb-0000-4000-8000-bbbbbbbbbbbb";

const mk = (p: string, u: string, createdAt?: string) => ({ id: `like#${p}#${u}`, like: true, ...(createdAt ? { createdAt } : {}) });

describe("いいねした人の埋め戻し（組み立て）", () => {
    it("写真ごとに、新しくいいねした順で並べる（createdAt の無い印は後ろ）", () => {
        const out = buildLikers([
            mk(P1, U1, "2026-01-01"),
            mk(P1, U2, "2026-03-01"),
            mk(P1, U3),
            mk(P2, U1, "2026-02-01"),
        ]);
        expect(out.get(P1)).toEqual([U2, U1, U3]);
        expect(out.get(P2)).toEqual([U1]);
    });

    it("いいねの印でない行は理由つきで飛ばす", () => {
        const out = buildLikers([{ id: `like#${P1}#${U1}` }, { id: `like#${P1}#nope`, like: true }, mk(P1, U2)]);
        expect(out.get(P1)).toEqual([U2]);
        expect([...out.skipped.values()].reduce((a: number, b: number) => a + b, 0)).toBe(2);
    });

    it("今ある並びは動かさず、足りない人だけ後ろへ足す", () => {
        expect(mergeLikers([U2], [U1, U2, U3])).toEqual({ list: [U2, U1, U3], added: [U1, U3] });
    });

    it("全員いれば何も足さない（冪等）", () => {
        expect(mergeLikers([U1, U2], [U2, U1]).added).toEqual([]);
    });

    it("今ある中身は形が違っても触らない", () => {
        expect(mergeLikers(["odd", U1], [U2]).list).toEqual(["odd", U1, U2]);
    });

    it("上限で止める", () => {
        const many = Array.from({ length: LIKERS_MAX + 5 }, (_, i) => `u${i}`);
        expect(mergeLikers([], many).list).toHaveLength(LIKERS_MAX);
        expect(mergeLikers(many.slice(0, LIKERS_MAX), [U1]).added).toEqual([]);
    });

    it("上限が api-user/src/likers.ts の LIKERS_MAX と一致する", () => {
        const src = readFileSync(join(process.cwd(), "api-user/src/likers.ts"), "utf8");
        const m = src.match(/const LIKERS_MAX = (\d+);/);
        expect(m, "api-user 側の LIKERS_MAX が見つからない").toBeTruthy();
        expect(Number(m![1])).toBe(LIKERS_MAX);
    });
});

type Sent = { kind: string; input: Record<string, unknown> };

/** 表を Map で持つ小さな模型。Put は rev 条件を本物と同じに評価する */
function setup(rows: Record<string, Record<string, unknown>>) {
    const table = new Map<string, Record<string, unknown>>(Object.entries(rows));
    const sent: Sent[] = [];
    const cls = (kind: string) => class { input: Record<string, unknown>; kind = kind; constructor(i: Record<string, unknown>) { this.input = i; } };
    const lib = { ScanCommand: cls("Scan"), GetCommand: cls("Get"), PutCommand: cls("Put") };
    const ddb = {
        send: vi.fn(async (c: Sent) => {
            sent.push({ kind: c.kind, input: c.input });
            if (c.kind === "Scan") {
                const items = [...table.values()].filter((r) => r.like === true);
                return { Items: items, ScannedCount: table.size, ConsumedCapacity: { CapacityUnits: 0.5 } };
            }
            if (c.kind === "Get") {
                const r = table.get((c.input.Key as { id: string }).id);
                return r ? { Item: { ...r } } : {};
            }
            if (c.kind === "Put") {
                const item = c.input.Item as Record<string, unknown>;
                const cur = table.get(item.id as string);
                const want = (c.input.ExpressionAttributeValues as Record<string, unknown>)[":rev"];
                const curRev = typeof cur?.rev === "number" ? cur.rev : 0;
                if (curRev !== want) throw Object.assign(new Error("cond"), { name: "ConditionalCheckFailedException" });
                table.set(item.id as string, item);
                return { ConsumedCapacity: { CapacityUnits: 1 } };
            }
            throw new Error(`unexpected ${c.kind}`);
        }),
    };
    return { lib, ddb, sent, table };
}

async function run(deps: { lib: unknown; ddb: unknown }, apply: boolean) {
    vi.stubEnv("PHOTOS_TABLE", "t");
    const argv = process.argv;
    process.argv = ["node", "backfill-likers.js", ...(apply ? ["--apply"] : [])];
    const logs: string[] = [];
    const spy = vi.spyOn(console, "log").mockImplementation((...a: unknown[]) => { logs.push(a.join(" ")); });
    try {
        await main(deps);
    } finally {
        spy.mockRestore();
        process.argv = argv;
        vi.unstubAllEnvs();
    }
    return logs.join("\n");
}

const photo = (extra: Record<string, unknown> = {}) => ({ src: "https://example.invalid/p.jpg", userId: U3, ...extra });

describe("backfill-likers の main()", () => {
    it("下見は1行も書かず、足す数と写真の数を出す", async () => {
        const t = setup({ [P1]: photo(), ...Object.fromEntries([mk(P1, U1), mk(P1, U2)].map((m) => [m.id, m])) });
        const log = await run(t, false);
        expect(t.sent.some((s) => s.kind === "Put"), "下見なのに書いている").toBe(false);
        expect(log).toContain("足す: 2 人ぶん / 写真 1 枚");
    });

    it("--apply で、#977 と同じ形の行を書く", async () => {
        const t = setup({ [P1]: photo(), [mk(P1, U1, "2026-01-01").id]: mk(P1, U1, "2026-01-01"), [mk(P1, U2, "2026-02-01").id]: mk(P1, U2, "2026-02-01") });
        await run(t, true);
        const row = t.table.get(`likers#${P1}`)!;
        expect(row).toMatchObject({ id: `likers#${P1}`, uid: P1, list: [U2, U1], rev: 1 });
        expect(typeof row.updatedAt).toBe("string");
        expect(Object.keys(row).sort()).toEqual(["id", "list", "rev", "uid", "updatedAt"]);
    });

    it("既にある行の並びは触らず、足りない人だけ後ろへ足す。rev を引き継ぐ", async () => {
        const t = setup({
            [P1]: photo(),
            [`likers#${P1}`]: { id: `likers#${P1}`, uid: P1, list: [U1], rev: 4, updatedAt: "x" },
            [mk(P1, U1).id]: mk(P1, U1),
            [mk(P1, U2).id]: mk(P1, U2),
        });
        await run(t, true);
        expect(t.table.get(`likers#${P1}`)).toMatchObject({ list: [U1, U2], rev: 5 });
        const put = t.sent.find((s) => s.kind === "Put")!;
        expect(put.input.ConditionExpression).toBe("rev = :rev");
    });

    it("2回流しても同じ（2回目は書かない）", async () => {
        const t = setup({ [P1]: photo(), [mk(P1, U1).id]: mk(P1, U1) });
        await run(t, true);
        const after1 = JSON.stringify(t.table.get(`likers#${P1}`));
        t.sent.length = 0;
        const log = await run(t, true);
        expect(t.sent.some((s) => s.kind === "Put"), "2回目も書いている").toBe(false);
        expect(JSON.stringify(t.table.get(`likers#${P1}`))).toBe(after1);
        expect(log).toContain("足す: 0 人ぶん / 写真 0 枚");
    });

    it("消えた写真・ストーリーには行を作らない（理由ごとに数える）", async () => {
        const t = setup({
            [P2]: photo({ story: true }),
            [mk(P1, U1).id]: mk(P1, U1),
            [mk(P2, U1).id]: mk(P2, U1),
            [mk(P2, U2).id]: mk(P2, U2),
        });
        const log = await run(t, true);
        expect(t.table.has(`likers#${P1}`)).toBe(false);
        expect(t.table.has(`likers#${P2}`)).toBe(false);
        expect(log).toContain(`飛ばした写真: 1 枚・いいね 1 件（${PHOTO_SKIP.GONE}）`);
        expect(log).toContain(`飛ばした写真: 1 枚・いいね 2 件（${PHOTO_SKIP.STORY}）`);
    });

    it("Scan のあとに解除された人は足さない", async () => {
        const t = setup({ [P1]: photo(), [mk(P1, U1).id]: mk(P1, U1), [mk(P1, U2).id]: mk(P1, U2) });
        const orig = t.ddb.send.getMockImplementation()!;
        t.ddb.send.mockImplementation(async (c: Sent) => {
            const r = await orig(c);
            if (c.kind === "Scan") t.table.delete(mk(P1, U2).id); // 走査の直後に U2 が解除
            return r;
        });
        await run(t, true);
        expect(t.table.get(`likers#${P1}`)!.list).toEqual([U1]);
    });

    it("読んでから書くまでに別のいいねが入ったら、読み直して両方残す", async () => {
        const t = setup({ [P1]: photo(), [mk(P1, U1).id]: mk(P1, U1) });
        const orig = t.ddb.send.getMockImplementation()!;
        let raced = false;
        t.ddb.send.mockImplementation(async (c: Sent) => {
            if (c.kind === "Put" && !raced) {
                raced = true; // 書く直前に、いいねの口が U2 を足した
                t.table.set(`likers#${P1}`, { id: `likers#${P1}`, uid: P1, list: [U2], rev: 1, updatedAt: "y" });
            }
            return orig(c);
        });
        await run(t, true);
        expect(t.table.get(`likers#${P1}`)).toMatchObject({ list: [U2, U1], rev: 2 });
    });

    it("ログに人の id も写真の id も出さない", async () => {
        const t = setup({ [P1]: photo(), [mk(P1, U1).id]: mk(P1, U1), [mk(P2, U2).id]: mk(P2, U2) });
        const log = (await run(t, false)) + (await run(t, true));
        for (const id of [U1, U2, U3, P1, P2]) expect(log).not.toContain(id);
    });
});
