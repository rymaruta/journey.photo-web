import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

/**
 * 同じ写真を2か所から同時に直す（2026-12-30）。
 *
 * 書く中身（公開の一覧の印・画像の置き場）は読んだ行の公開範囲から決めるので、重なると
 * 「公開なのに画像は非公開の置き場」「絞ったのに画像は公開の置き場」が残った。
 * 手元の表と手元の S3 で、**片方が読んでから書くまでの間にもう片方を最後まで走らせ**、残った姿を見る
 */
type Row = Record<string, unknown>;
const store = vi.hoisted(() => new Map<string, Row>());
const objects = vi.hoisted(() => new Set<string>());
/** 次の「写真の行を書く」の直前・画像を写す直前・元の画像を消す直前に1回だけ走らせる物 */
const hooks = vi.hoisted(() => ({ beforeWrite: [] as Array<() => Promise<unknown>>, beforeCopy: [] as Array<() => Promise<unknown>>, beforeDrop: [] as Array<() => Promise<unknown>>, lostReply: false }));
const copies = vi.hoisted(() => [] as string[]);
const rebuild = vi.hoisted(() => vi.fn(async (...a: unknown[]) => { void a; return true; }));

const condFail = () => Object.assign(new Error("cond"), { name: "ConditionalCheckFailedException" });

/** `SET a = :x, #b = :y REMOVE #c` と、この口が使う条件だけを当てる */
function applyUpdate(i: { Key: { id: string }; UpdateExpression: string; ConditionExpression?: string; ExpressionAttributeNames?: Record<string, string>; ExpressionAttributeValues?: Row }) {
    const row = store.get(i.Key.id);
    const v = i.ExpressionAttributeValues ?? {};
    const name = (n: string) => i.ExpressionAttributeNames?.[n] ?? n;
    for (const c of (i.ConditionExpression ?? "").split(" AND ")) {
        const m = /^(attribute_exists|attribute_not_exists)\((\w+)\)$/.exec(c);
        const eq = /^(\w+) = (:\w+)$/.exec(c);
        if (m) { if ((row?.[m[2]] !== undefined) !== (m[1] === "attribute_exists")) throw condFail(); }
        else if (eq) { if (row?.[eq[1]] !== v[eq[2]]) throw condFail(); }
        else if (c) throw new Error(`知らない条件 ${c}`);
    }
    const next: Row = { ...(row ?? { id: i.Key.id }) };
    const [set, remove] = i.UpdateExpression.replace(/^SET /, "").split(/ ?REMOVE /);
    for (const part of set ? set.split(", ") : []) {
        const [l, r] = part.split(" = ");
        next[name(l)] = structuredClone(v[r]);
    }
    for (const n of remove ? remove.split(", ") : []) delete next[name(n)];
    store.set(i.Key.id, next);
}

vi.mock("../dynamodb", () => ({
    PHOTOS_TABLE: "photos-test",
    USER_INDEX: "userId-createdAt-index",
    ddb: {
        send: async (cmd: { constructor: { name: string }; input: Row }) => {
            const i = cmd.input as never as Parameters<typeof applyUpdate>[0];
            if (cmd.constructor.name === "GetCommand") return { Item: structuredClone(store.get(i.Key.id)) };
            if (cmd.constructor.name !== "UpdateCommand") throw new Error(`知らない命令 ${cmd.constructor.name}`);
            if (i.UpdateExpression.startsWith("SET updatedAt = :t")) {
                await hooks.beforeWrite.shift()?.();
                applyUpdate(i);
                // 応答だけ取り逃して SDK が同じ書き込みを送り直した回
                if (hooks.lostReply) { hooks.lostReply = false; applyUpdate(i); }
                return {};
            }
            applyUpdate(i);
            return {};
        },
    },
}));
vi.mock("../s3Move", () => ({
    copyAll: async (moves: Array<{ from: string; to: string }>) => {
        await hooks.beforeCopy.shift()?.();
        if (moves.some((m) => !objects.has(m.from))) return false;
        for (const m of moves) { objects.add(m.to); copies.push(m.to); }
        return true;
    },
    dropOld: async (moves: Array<{ from: string }>) => { for (const m of moves) objects.delete(m.from); return 0; },
}));
vi.mock("../s3Delete", () => ({ s3DeleteMany: async (keys: string[]) => { for (const k of keys) objects.delete(k); return 0; } }));
vi.mock("../ddb-photos", async (orig) => ({ ...(await orig<typeof import("../ddb-photos")>()), listMyMediaItems: async () => { await hooks.beforeDrop.shift()?.(); return []; } }));
vi.mock("../rebuild", () => ({ requestSiteRebuild: rebuild }));
vi.mock("../badgeStore", () => ({ refreshBadgesQuietly: async () => undefined }));
vi.mock("../trunk", () => ({
    grantLabelForPhotoQuietly: async () => undefined, revokeLabelQuietly: async () => undefined, refreshLabelPlaceQuietly: async () => undefined,
}));
vi.mock("../liveCaller", async (orig) => ({ ...(await orig<typeof import("../liveCaller")>()), assertLiveCaller: async () => null }));

const { updatePhotoVisibility } = await import("../photoUpdate");

const UID = "11111111-2222-4333-8444-555555555555";
const url = (place: string) => `https://cdn.example/${place}/${UID}/p.jpg`;
const PUB = `uploads/${UID}/p.jpg`;
const PRIV = `private/${UID}/p.jpg`;
const save = async (body: Row, claims: Row = { sub: UID }) => {
    const res = await (updatePhotoVisibility as unknown as (e: unknown) => Promise<{ statusCode: number; body: string }>)({
        requestContext: { authorizer: { jwt: { claims } } }, pathParameters: { id: "p1" }, body: JSON.stringify(body),
    });
    return { status: res.statusCode, body: JSON.parse(res.body) as Row };
};
/** 行が指す画像が本当に在り、公開範囲に合った置き場にあるか */
const expectOpens = () => {
    const row = store.get("p1")!;
    const key = decodeURIComponent(new URL(row.src as string).pathname.slice(1));
    expect(objects.has(key), `行の画像 ${key} が S3 に無い`).toBe(true);
    expect(key.split("/")[0], `公開範囲 ${String(row.audience ?? "全体")} の置き場`).toBe(row.audience ? "private" : "uploads");
    expect(row.publicFeed, "一覧の印が公開範囲と食い違う").toBe(row.audience ? "restricted" : "1");
};

beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-30T00:00:00.000Z") });
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    store.clear(); objects.clear(); copies.length = 0;
    hooks.beforeWrite = []; hooks.beforeCopy = []; hooks.beforeDrop = []; hooks.lostReply = false;
    rebuild.mockClear();
    objects.add(PUB);
    store.set("p1", {
        id: "p1", userId: UID, src: url("uploads"), title: "もとの題", published: true, publicFeed: "1",
        createdAt: "2026-12-01T00:00:00.000Z", updatedAt: "2026-12-01T00:00:00.000Z",
    });
});
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

/** 時計を進めてから、もう片方の保存を最後まで走らせる */
const other = (body: Row, out?: { status?: number }) => async () => {
    vi.setSystemTime(Date.now() + 5);
    const r = await save(body);
    if (out) out.status = r.status;
    vi.setSystemTime(Date.now() + 5);
};

describe("写真を同時に2か所で直す", () => {
    it("範囲と題: 題を直す保存の間に「フォロワーのみ」へ変わっても、範囲・画像・一覧の印がそろう", async () => {
        const o: { status?: number } = {};
        hooks.beforeWrite.push(other({ published: true, audience: "followers" }, o));
        // 編集画面は保存のたびに `published: true` を同梱する
        const r = await save({ title: "あたらしい題", published: true });
        expect([o.status, r.status]).toEqual([200, 200]);
        expect(store.get("p1")).toMatchObject({ title: "あたらしい題", audience: "followers", src: url("private") });
        expectOpens();
        expect(objects.has(PUB), "絞ったのに公開の置き場に残っている").toBe(false);
    });

    it("範囲と題: 「フォロワーのみ」へ変える保存の間に題が変わっても、両方が残る", async () => {
        hooks.beforeWrite.push(other({ title: "あたらしい題" }));
        const r = await save({ published: true, audience: "followers" });
        expect(r.status).toBe(200);
        expect(store.get("p1")).toMatchObject({ title: "あたらしい題", audience: "followers" });
        expectOpens();
        expect(objects.has(PUB)).toBe(false);
    });

    it("範囲と範囲: 「全体に公開」の間に「フォロワーのみ」へ変わったら、画像を失わずに 409 を返し、押し直せば公開になる", async () => {
        hooks.beforeWrite.push(other({ published: true, audience: "followers" }));
        const r = await save({ published: true, audience: null });
        expect(r.status).toBe(409);
        expect(r.body.error).toContain("もう一度");
        expectOpens();
        expect(store.get("p1")!.audience).toBe("followers");
        // 先に動かした側が元を消している最中かもしれないので、そこへは写さない
        expect(copies).toEqual([PRIV]);

        vi.setSystemTime(Date.now() + 1000);
        expect((await save({ published: true, audience: null })).status).toBe(200);
        expect(store.get("p1")!.audience).toBeUndefined();
        expectOpens();
    });

    it("範囲と範囲: 画像を写す前に、もう片方が先に移し終えていたら、読み直して自分の範囲で書く", async () => {
        hooks.beforeCopy.push(other({ published: true, audience: "followers" }));
        const r = await save({ published: true, audience: "closeFriends" });
        expect(r.status, "元が無いだけで 500 にしている").toBe(200);
        expect(store.get("p1")!.audience).toBe("closeFriends");
        expectOpens();
    });

    it("範囲と範囲: 絞った側が元の画像を消す前に全体へ戻されたら、戻した画像を消さない", async () => {
        const o: { status?: number } = {};
        hooks.beforeDrop.push(other({ published: true, audience: null }, o));
        expect((await save({ published: true, audience: "followers" })).status).toBe(200);
        expect(o.status).toBe(200);
        expect(store.get("p1")!.audience).toBeUndefined();
        expectOpens();
    });

    it("3回とも重なったら 409 を返す（いつまでもやり直さない）", async () => {
        for (let n = 0; n < 5; n++) {
            hooks.beforeWrite.push(async () => { store.set("p1", { ...store.get("p1")!, updatedAt: `2026-12-29T00:00:0${n}.000Z` }); });
        }
        expect((await save({ title: "とどかない" })).status).toBe(409);
        expect(hooks.beforeWrite.length).toBe(2);
        expect(store.get("p1")!.title).toBe("もとの題");
    });

    it("`updatedAt` を持たない古い行も直せる", async () => {
        const row = { ...store.get("p1")! };
        delete row.updatedAt;
        store.set("p1", row);
        expect((await save({ title: "あたらしい題" })).status).toBe(200);
        expect(store.get("p1")).toMatchObject({ title: "あたらしい題", updatedAt: expect.any(String) });
    });

    it("書けたのに応答だけ取り逃した回も、元の画像を消し、サイトの作り直しを頼む", async () => {
        hooks.lostReply = true;
        expect((await save({ published: true, audience: "followers" })).status).toBe(200);
        expectOpens();
        expect(objects.has(PUB), "絞ったのに公開の置き場に残っている").toBe(false);
        expect(rebuild).toHaveBeenCalledTimes(1);
    });
});

/** 運営が非公開にした印（`hiddenByAdmin`・2026-12-30 owner 承認・`hiddenByAdmin.ts`） */
describe("運営が非公開にした写真", () => {
    const REFUSED = { status: 403, body: { error: "運営が非公開にしました。お問い合わせください", code: "HIDDEN_BY_ADMIN" } };
    const hide = (over: Row = {}) => store.set("p1", { ...store.get("p1")!, published: false, publicFeed: undefined, hiddenByAdmin: true, ...over });

    it.each<[string, Row, Row]>([
        ["公開", { published: true }, {}],
        ["フォロワーに見せる", { published: true, audience: "followers" }, {}],
        ["親しい友達に見せる", { published: true, audience: "closeFriends" }, {}],
        ["題の直しと一緒に公開", { published: true, title: "直した題" }, {}],
        ["非公開のまま範囲だけ全体へ", { published: false, audience: null }, { audience: "followers", src: url("private") }],
        ["範囲だけ親しい友達からフォロワーへ", { audience: "followers" }, { audience: "closeFriends", src: url("private") }],
    ])("%sは 403 で、行も画像も動かさない", async (_, body, over) => {
        hide(over);
        const before = structuredClone(store.get("p1"));
        expect(await save(body)).toEqual(REFUSED);
        expect(store.get("p1")).toEqual(before);
        expect(copies).toEqual([]);
    });

    it("非公開のままの直しと、範囲を狭める直しは通り、印は残る（本文で消せない）", async () => {
        hide();
        expect((await save({ published: false, title: "直した題", hiddenByAdmin: null })).status).toBe(200);
        expect((await save({ title: "もう一度", audience: "followers" })).status).toBe(200);
        expect(store.get("p1")).toMatchObject({ published: false, title: "もう一度", audience: "followers", hiddenByAdmin: true });
    });

    it("本人が非公開にした写真は、本人が戻せる。本文に印を書いても付かない", async () => {
        await save({ published: false, hiddenByAdmin: true });
        expect(store.get("p1")).not.toHaveProperty("hiddenByAdmin");
        vi.setSystemTime(Date.now() + 5);
        expect((await save({ published: true })).status).toBe(200);
        expect(store.get("p1")!.published).toBe(true);
    });

    it("管理者は自分の写真を公開に戻せて、印も消える", async () => {
        hide();
        expect((await save({ published: true }, { sub: UID, "cognito:groups": "admin" })).status).toBe(200);
        expect(store.get("p1")).toMatchObject({ published: true, publicFeed: "1" });
        expect(store.get("p1")).not.toHaveProperty("hiddenByAdmin");
    });

    it("公開を書く直前に運営が非公開にしたら、上書きしない（時刻が同じでも）", async () => {
        store.set("p1", { ...store.get("p1")!, published: false });
        hooks.beforeWrite.push(async () => { hide(); });
        expect(await save({ published: true })).toEqual(REFUSED);
        expect(store.get("p1")).toMatchObject({ published: false, hiddenByAdmin: true });
    });
});
