/**
 * 撮影スポットの本文を配る所が、全件を作り直さない（2026-12-22）。
 *
 * 1件返すたびに全件を作り直していて、本番のビルドが件数の2乗で遅くなっていた。
 * 時間ではなく**回数**で見る（混んだ CI で揺れない）
 */
import { describe, it, expect, vi } from "vitest";

const calls = vi.hoisted(() => ({ visible: 0 }));
vi.mock("@/lib/utils/spotGuide", async (importOriginal) => {
    const real = await importOriginal<typeof import("@/lib/utils/spotGuide")>();
    return {
        ...real,
        visibleSpots: (...args: Parameters<typeof real.visibleSpots>) => {
            calls.visible += 1;
            return real.visibleSpots(...args);
        },
    };
});

import { spotBodies, spotBodyJson } from "@/lib/data/spotBody";
import { visibleSpots } from "@/lib/utils/spotGuide";
import type { Spot } from "@/lib/data/spots";

describe("撮影スポットの本文", () => {
    it("何件返しても、全件の組み立ては1回だけ", () => {
        const some = spotBodies().slice(0, 20);
        expect(some.length).toBe(20);
        calls.visible = 0;
        for (const b of some) expect(spotBodyJson(`${b.slug}.json`)).toBe(JSON.stringify(b));
        expect(calls.visible).toBe(0);
        expect(spotBodyJson("無い綴り.json")).toBeUndefined();
        expect(spotBodyJson(some[0].slug)).toBeUndefined();
    });
});

describe("visibleSpots の控え", () => {
    /** `status` が読まれた回数を数える行 */
    const counted = (reads: { n: number }) =>
        ({ slug: "a", get status() { reads.n += 1; return "review"; } }) as unknown as Spot;

    it("同じ配列は1回だけ数える", () => {
        const reads = { n: 0 };
        const rows = [counted(reads)];
        visibleSpots(rows);
        const first = reads.n;
        expect(first).toBeGreaterThan(0);
        visibleSpots(rows);
        visibleSpots(rows);
        expect(reads.n).toBe(first);
    });

    it("返した並びを書き換えても、次の答えは変わらない。行を足した配列は数え直す", () => {
        const reads = { n: 0 };
        const rows = [counted(reads)];
        visibleSpots(rows).push(counted(reads));
        expect(visibleSpots(rows)).toEqual([]);
        const before = reads.n;
        rows.push(counted(reads));
        visibleSpots(rows);
        expect(reads.n).toBeGreaterThan(before);
    });

    it("下書きを含めるかどうかで、控えを取り違えない", () => {
        const reads = { n: 0 };
        const rows = [counted(reads)];
        visibleSpots(rows);
        const before = reads.n;
        visibleSpots(rows, { includeDrafts: true });
        expect(reads.n).toBeGreaterThan(before);
    });
});
