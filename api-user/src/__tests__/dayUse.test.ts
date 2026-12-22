import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

/** DynamoDB の代わり。条件式と更新式を、実際に使っている形だけ本物と同じ意味で評価する */
type Row = Record<string, string | number>;
const table = vi.hoisted(() => new Map<string, Record<string, string | number>>());
const state = vi.hoisted(() => ({ fail: "" }));
type Input = {
    Key: { id: string }; UpdateExpression: string; ConditionExpression: string;
    ExpressionAttributeNames: Record<string, string>; ExpressionAttributeValues: Record<string, string | number>;
};

vi.mock("../dynamodb", () => ({
    PHOTOS_TABLE: "photos-test",
    ddb: {
        send: async ({ input }: { input: Input }) => {
            if (state.fail) throw Object.assign(new Error(state.fail), { name: state.fail });
            const row: Row = table.get(input.Key.id) ?? {};
            const name = (k: string) => input.ExpressionAttributeNames[k];
            const val = (k: string) => {
                expect(k in input.ExpressionAttributeValues, `${k} の値が無い`).toBe(true);
                return input.ExpressionAttributeValues[k];
            };
            const holds = (c: string): boolean => {
                if (c.includes(" OR ")) return c.split(" OR ").some(holds);
                const none = /^attribute_not_exists\((#\w+)\)$/.exec(c);
                if (none) return row[name(none[1])] === undefined;
                const [, l, op, r] = /^(#\w+) (=|<>|<=) (:\w+)$/.exec(c)!;
                const a = row[name(l)];
                if (op === "=") return a === val(r);
                if (op === "<>") return a !== undefined && a !== val(r);
                return typeof a === "number" && a <= (val(r) as number);
            };
            if (!input.ConditionExpression.split(" AND ").every(holds)) {
                throw Object.assign(new Error("ccf"), { name: "ConditionalCheckFailedException" });
            }
            const next = { ...row };
            if (input.UpdateExpression.startsWith("ADD ")) {
                for (const part of input.UpdateExpression.slice(4).split(", ")) {
                    const [n, v] = part.split(" ");
                    next[name(n)] = ((next[name(n)] as number) ?? 0) + (val(v) as number);
                }
            } else {
                for (const part of input.UpdateExpression.slice(4).split(", ")) {
                    const [n, v] = part.split(" = ");
                    next[name(n)] = val(v);
                }
            }
            table.set(input.Key.id, next);
        },
    },
}));

const { reserveComment, reserveUpload, COMMENTS_PER_DAY, OWNER_COMMENTS_PER_DAY, UPLOADS_PER_DAY, UPLOAD_BYTES_PER_DAY, dayUseKey } =
    await import("../dayUse");
const { PHOTO_LIMIT_PER_USER } = await import("../photoLimit");

const at = (iso: string) => vi.setSystemTime(new Date(iso));
const times = async (n: number, f: () => Promise<boolean>) => {
    let ok = 0;
    for (let i = 0; i < n; i++) if (await f()) ok++;
    return ok;
};

beforeEach(() => { table.clear(); state.fail = ""; vi.useFakeTimers(); at("2026-12-22T03:00:00Z"); });
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

describe("1日の上限", () => {
    it("コメントは上限の数だけ通り、その次は断る。日本の0時を越えたら、また書ける", async () => {
        expect(await times(COMMENTS_PER_DAY + 5, () => reserveComment("u1", false))).toBe(COMMENTS_PER_DAY);
        at("2026-12-22T14:59:59Z");   // 日本 23:59:59
        expect(await reserveComment("u1", false)).toBe(false);
        at("2026-12-22T15:00:00Z");   // 日本 0:00
        expect(await reserveComment("u1", false)).toBe(true);
        expect(table.get(dayUseKey("u1"))).toMatchObject({ day: "2026-12-23", comments: 1, uploads: 0, uploadBytes: 0 });
    });

    it("行は1人1行のまま増えず、人ごとに数える", async () => {
        for (const day of ["22", "23", "24"]) {
            at(`2026-12-${day}T03:00:00Z`);
            await reserveComment("u1", false);
            await reserveUpload("u1", 10);
        }
        await reserveComment("u2", false);
        expect([...table.keys()].sort()).toEqual([dayUseKey("u1"), dayUseKey("u2")]);
    });

    it("写真の持ち主は、自分の写真へのお礼を多めに書ける", async () => {
        await times(COMMENTS_PER_DAY, () => reserveComment("u1", false));
        expect(await reserveComment("u1", false)).toBe(false);
        expect(await times(OWNER_COMMENTS_PER_DAY, () => reserveComment("u1", true))).toBe(OWNER_COMMENTS_PER_DAY - COMMENTS_PER_DAY);
    });

    it("送る口は、回数でも大きさでも止まる。断った分は数えない", async () => {
        expect(await times(UPLOADS_PER_DAY + 1, () => reserveUpload("u1", 1))).toBe(UPLOADS_PER_DAY);
        const big = UPLOAD_BYTES_PER_DAY / 2;
        expect(await times(3, () => reserveUpload("u2", big))).toBe(2);
        expect(table.get(dayUseKey("u2"))).toMatchObject({ uploads: 2, uploadBytes: UPLOAD_BYTES_PER_DAY });
        expect(await reserveUpload("u3", UPLOAD_BYTES_PER_DAY + 1)).toBe(false);
    });

    it("コメントを使い切っても写真は送れる（別々に数える）", async () => {
        await times(COMMENTS_PER_DAY, () => reserveComment("u1", false));
        expect(await reserveUpload("u1", 100)).toBe(true);
    });

    it("旅の写真をまとめて載せても届かない（1日に、載せられる枚数の半分。1枚で3回・5MB と見て）", () => {
        const photos = PHOTO_LIMIT_PER_USER / 2;
        expect(UPLOADS_PER_DAY).toBeGreaterThanOrEqual(photos * 3);
        expect(UPLOAD_BYTES_PER_DAY).toBeGreaterThanOrEqual(photos * 5 * 1024 * 1024);
    });

    it("日の変わり目に同時に来ても、両方を数える", async () => {
        await reserveComment("u1", false);
        at("2026-12-23T03:00:00Z");
        expect(await Promise.all([reserveComment("u1", false), reserveComment("u1", false)])).toEqual([true, true]);
        expect(table.get(dayUseKey("u1"))).toMatchObject({ day: "2026-12-23", comments: 2 });
    });

    it("数えられないとき（表の混雑）は通す。ふつうの人の投稿を止めない", async () => {
        const log = vi.spyOn(console, "error").mockImplementation(() => {});
        state.fail = "ProvisionedThroughputExceededException";
        expect(await reserveComment("u1", false)).toBe(true);
        expect(log).toHaveBeenCalled();
    });
});
