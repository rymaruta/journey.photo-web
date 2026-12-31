import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * 日常の写真（2026-12-31）。手元の表1つで、書く口（投稿・編集）と読む口を本物のまま通し、
 * **日常が旅の一覧に1つも漏れない**ことと、旅へ戻せることを見る
 */
type Row = Record<string, unknown>;
const store = vi.hoisted(() => new Map<string, Row>());
const queries = vi.hoisted(() => [] as Row[]);
const rebuild = vi.hoisted(() => vi.fn(async (...a: unknown[]) => { void a; return true; }));
const badges = vi.hoisted(() => vi.fn(async () => undefined));

const condFail = () => Object.assign(new Error("cond"), { name: "ConditionalCheckFailedException" });
function update(i: { Key: Row; UpdateExpression: string; ExpressionAttributeNames?: Record<string, string>; ExpressionAttributeValues?: Row }) {
    const id = String(i.Key.id);
    const next: Row = { ...store.get(id) };
    const name = (n: string) => i.ExpressionAttributeNames?.[n] ?? n;
    const [set, remove] = i.UpdateExpression.replace(/^SET /, "").split(/ ?REMOVE /);
    for (const part of set ? set.split(", ") : []) {
        const [l, r] = part.split(" = ");
        next[name(l)] = structuredClone(i.ExpressionAttributeValues?.[r]);
    }
    for (const n of remove ? remove.split(", ") : []) delete next[name(n)];
    store.set(id, next);
}
/** 索引を新しい順に読む（`Limit` と続きの印も本物と同じ） */
function query(i: { IndexName: string; ExpressionAttributeValues: Row; Limit?: number; ScanIndexForward?: boolean; ExclusiveStartKey?: Row }) {
    queries.push(i);
    const v = i.ExpressionAttributeValues;
    const byUser = i.IndexName.startsWith("userId");
    const hit = [...store.values()]
        .filter((r) => r.createdAt && (byUser ? r.userId === v[":uid"] : r.publicFeed === v[":k"]))
        .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
    const from = i.ExclusiveStartKey ? hit.findIndex((r) => r.id === i.ExclusiveStartKey!.id) + 1 : 0;
    const items = hit.slice(from, i.Limit ? from + i.Limit : undefined);
    const last = items[items.length - 1];
    return { Items: structuredClone(items), LastEvaluatedKey: from + items.length < hit.length ? { id: last.id } : undefined };
}
vi.mock("../dynamodb", () => ({
    PHOTOS_TABLE: "photos-test", USERS_TABLE: "users-test", USER_INDEX: "userId-createdAt-index",
    ddb: {
        send: async (cmd: { constructor: { name: string }; input: Row }) => {
            const i = cmd.input as never as { TableName: string; Key: Row; Item: Row };
            switch (cmd.constructor.name) {
                case "GetCommand":
                    if (i.TableName !== "photos-test") return { Item: { userId: i.Key.userId, displayName: `名前${String(i.Key.userId)}` } };
                    return { Item: structuredClone(store.get(String(i.Key.id))) };
                case "PutCommand":
                    if (store.has(String(i.Item.id))) throw condFail();
                    store.set(String(i.Item.id), structuredClone(i.Item));
                    return {};
                case "DeleteCommand": store.delete(String(i.Key.id)); return {};
                case "BatchGetCommand": {
                    const [table, req] = Object.entries((cmd.input as { RequestItems: Record<string, { Keys: Row[] }> }).RequestItems)[0];
                    return { Responses: { [table]: req.Keys.map((k) => store.get(String(k.id))).filter(Boolean) } };
                }
                case "QueryCommand": return query(cmd.input as never);
                case "UpdateCommand": update(cmd.input as never); return {};
                // 旅の投稿のラベル配り（中身は `trunk.test.ts`）
                case "TransactWriteCommand": store.set("trunk#", { id: "trunk#" }); return {};
                default: throw new Error(`知らない命令 ${cmd.constructor.name}`);
            }
        },
    },
}));
vi.mock("../s3Move", () => ({ copyAll: async () => true, dropOld: async () => 0 }));
vi.mock("../s3Delete", () => ({ s3DeleteMany: async () => 0 }));
vi.mock("../dropUnused", () => ({ dropUnusedKeys: async () => undefined }));
vi.mock("../userProfile", async (orig) => ({ ...(await orig<typeof import("../userProfile")>()), removePinnedPhoto: async () => true }));
vi.mock("../rebuild", () => ({ requestSiteRebuild: rebuild }));
vi.mock("../badgeStore", () => ({ refreshBadgesQuietly: badges }));
vi.mock("../liveCaller", () => ({ assertLiveCaller: async () => null, readLiveCaller: async () => ({ row: { displayName: "わたし" } }) }));
vi.mock("../photoLimit", () => ({ photoLimitError: async () => null, PHOTO_LIMIT_PER_USER: 1000 }));

vi.stubEnv("CLOUDFRONT_URL", "https://cdn.example.com");
const { savePhoto } = await import("../upload");
const { updatePhotoVisibility, deleteMyPhoto } = await import("../photoUpdate");
const { getMyPhotos } = await import("../userPhotos");
const { getFeed } = await import("../feed");
const { getRestrictedFeed } = await import("../restrictedFeed");
const { handler: daily } = await import("../dailyFeed");
const { listMyPhotos } = await import("../ddb-photos");
const { countBadges } = await import("../badges");
const { countPosts } = await import("../trunk");
const { countPublicPosts } = await import("../trunkPlace");
const { heroUsable } = await import("../siteHero");
const { readVisibleSource, getInspiredSource } = await import("../inspired");
const { groupAlbumPhotos } = await import("../groupAlbum");
const { checkSharedPhoto } = await import("../storyPhotoShare");
const { readVisiblePhoto } = await import("../photoVisibility");

const ME = "user-me-0001", MIO = "user-mio-001", KEN = "user-ken-001";
const FULL = {
    title: "題", location: "東京都渋谷区", coords: { lat: 35.6, lng: 139.7 }, geoApprox: true, category: "風景",
    tags: ["猫"], spotId: "sp_0123456789ab", spotAuto: "off", inspiredBy: "src-photo",
};
const HIDDEN = Object.keys(FULL);
let clock = 0;
const at = (n: number) => new Date(Date.UTC(2026, 11, 1, 0, n)).toISOString();
function put(id: string, o: Row = {}) {
    clock += 1;
    const row: Row = {
        id, src: `https://cdn.example.com/uploads/${String(o.userId ?? ME)}/${id}.jpg`, userId: ME, uploadedBy: ME, published: true,
        createdAt: at(clock), updatedAt: at(clock), description: "ひとこと", ...o,
    };
    if (row.published !== false && !("publicFeed" in o)) {
        row.publicFeed = row.kind === "daily" ? (row.audience ? "restricted-daily" : "daily") : (row.audience ? "restricted" : "1");
    }
    store.set(id, row);
    return row;
}
const ev = (o: Row, who = ME) => ({ requestContext: { authorizer: { jwt: { claims: { sub: who } } } }, ...o }) as never;
const call = async (fn: unknown, e: unknown) => {
    const r = await (fn as (e: unknown) => Promise<{ statusCode: number; body: string }>)(e);
    return { status: r.statusCode, body: JSON.parse(r.body) };
};
const edit = (id: string, body: Row, who = ME) => call(updatePhotoVisibility, ev({ pathParameters: { id }, body: JSON.stringify(body) }, who));
const home = (q: Row = {}, who = ME) => call(daily, ev({ routeKey: "GET /feed/daily", queryStringParameters: q }, who));
const person = (userId: string, q: Row = {}, who = ME) =>
    call(daily, ev({ routeKey: "GET /user/daily/{userId}", pathParameters: { userId }, queryStringParameters: q }, who));
const one = (id: string, who = ME) => call(daily, ev({ routeKey: "GET /user/photos/{id}", pathParameters: { id } }, who));
const idsOf = (b: unknown) => (Array.isArray(b) ? b : (b as { items: Row[] }).items).map((p: Row) => p.id);
const upload = (body: Row) => call(savePhoto, ev({
    body: JSON.stringify({ key: `uploads/${ME}/a.jpg`, publicUrl: `https://cdn.example.com/uploads/${ME}/a.jpg`, ...body }),
}));
const only = () => [...store.values()].find((r) => r.src && !String(r.id).includes("#"))!;

/** 旅の一覧の全部の口。どれかに出れば、その名前と id を返す */
async function tripLists(): Promise<Record<string, unknown[]>> {
    const rows = [...store.values()].filter((r) => r.src);
    const mine = rows.filter((r) => r.userId === ME) as never[];
    return {
        "GET /feed": idsOf((await call(getFeed, { queryStringParameters: {} })).body),
        "GET /feed/restricted": idsOf((await call(getRestrictedFeed, ev({}))).body),
        "GET /user/photos": idsOf((await call(getMyPhotos, ev({}))).body),
        listMyPhotos: idsOf(await listMyPhotos(ME)),
        メダル: Array(countBadges(mine, []).photos).fill("数"),
        投稿の数: Array(countPosts(mine) + countPublicPosts(mine)).fill("数"),
        トップの写真: rows.filter((r) => heroUsable({ ...r, srcAvif: "a" })).map((r) => r.id),
    };
}
const EMPTY = { "GET /feed": [], "GET /feed/restricted": [], "GET /user/photos": [], listMyPhotos: [], メダル: [], 投稿の数: [], トップの写真: [] };

beforeEach(() => {
    store.clear();
    queries.length = 0;
    rebuild.mockClear();
    rebuild.mockResolvedValue(true);
    badges.mockClear();
    clock = 0;
});

describe("日常は旅の一覧に1つも出ない", () => {
    it("公開・絞った・下書きの日常が、どの口にも出ない（印が旅のまま残っていても）", async () => {
        put("d1", { kind: "daily" });
        put("d2", { kind: "daily", audience: "followers" });
        put("d3", { kind: "daily", published: false });
        // 書き損ねた行（印だけ旅のもの）
        put("d4", { kind: "daily", publicFeed: "1" });
        put("d5", { kind: "daily", audience: "followers", publicFeed: "restricted" });
        expect(await tripLists()).toEqual(EMPTY);
        expect(await readVisibleSource("d1", [])).toBeNull();
    });

    it("旅は今までどおり出る", async () => {
        put("t1");
        put("t2", { audience: "followers" });
        const l = await tripLists();
        expect(l["GET /feed"]).toEqual(["t1"]);
        expect(l["GET /feed/restricted"]).toEqual(["t2"]);
        expect(l["GET /user/photos"]).toEqual(["t2", "t1"]);
    });

    it("自分の写真は、頼んだ時だけ日常を返す", async () => {
        put("t1");
        put("d1", { kind: "daily", published: false, ...FULL });
        const ask = async (kind: string) => (await call(getMyPhotos, ev({ queryStringParameters: { kind } }))).body;
        expect(idsOf(await ask("daily"))).toEqual(["d1"]);
        expect(idsOf(await ask("all"))).toEqual(["d1", "t1"]);
        expect(idsOf(await ask("dailyy"))).toEqual(["t1"]);
        for (const f of HIDDEN) expect((await ask("daily"))[0], f).not.toHaveProperty(f);
    });
});

describe("投稿", () => {
    it("日常は場所と題を受け取らず、日常の仕切りに入り、メダルもサイトの作り直しも動かさない", async () => {
        const r = await upload({ ...FULL, kind: "daily", description: "あさ" });
        expect(r.status).toBe(200);
        expect(r.body).toMatchObject({ photo: { kind: "daily", description: "あさ" }, label: null });
        const row = only();
        expect(row).toMatchObject({ kind: "daily", publicFeed: "daily", published: true });
        for (const f of HIDDEN) expect(row, f).not.toHaveProperty(f);
        expect([...store.keys()].filter((k) => k.startsWith("trunk"))).toEqual([]);
        expect(rebuild).not.toHaveBeenCalled();
        expect(badges).not.toHaveBeenCalled();
        expect(await tripLists()).toEqual(EMPTY);
    });

    it("EXIF の位置は旅と同じく残さない", async () => {
        await upload({ kind: "daily", exif: { cameraModel: "X", gpsLatitude: 35.1, gpsLongitude: 139.1 } });
        expect(JSON.stringify(only())).not.toContain("35.1");
    });

    it("絞った日常と下書きの印", async () => {
        await upload({ kind: "daily", audience: "followers" });
        expect(only().publicFeed).toBe("restricted-daily");
        store.clear();
        await upload({ kind: "daily", published: false });
        expect(only()).not.toHaveProperty("publicFeed");
    });

    it("kind が無い・trip・null は旅。読めない値は断る（旅に出さない）", async () => {
        for (const kind of [undefined, "trip", null, ""]) {
            store.clear();
            await upload({ kind, location: "東京都" });
            expect(only()).toMatchObject({ publicFeed: "1", location: "東京都" });
            expect(only()).not.toHaveProperty("kind");
        }
        store.clear();
        expect((await upload({ kind: "Daily" })).status).toBe(400);
        expect(store.size).toBe(0);
    });
});

describe("入れ替えと編集", () => {
    it("旅 → 日常 → 旅。日常の間は場所を返さず、戻すと元どおり。並び順は変わらない", async () => {
        put("p", { ...FULL, profileAt: at(50), inspiredNotified: "sent" });
        const before = { ...store.get("p") };
        expect(await edit("p", { kind: "daily" })).toEqual({ status: 200, body: { success: true } });
        expect(store.get("p")).toMatchObject({ kind: "daily", publicFeed: "daily", profileAt: at(50), createdAt: before.createdAt });
        expect(await tripLists()).toEqual(EMPTY);
        for (const got of [(await home()).body.items[0], (await person(ME)).body.items[0], (await one("p")).body, await readVisiblePhoto("p", MIO)]) {
            expect(got.id).toBe("p");
            for (const f of HIDDEN) expect(got, f).not.toHaveProperty(f);
        }
        expect(rebuild).toHaveBeenCalledWith("photo updated: p", { coalesce: true, cleanup: true });

        expect((await edit("p", { kind: "trip" })).status).toBe(200);
        expect({ ...store.get("p"), updatedAt: 0 }).toEqual({ ...before, updatedAt: 0 });
        expect(rebuild).toHaveBeenCalledTimes(2);
    });

    it("公開・非公開・公開範囲・題の保存のどれでも、旅の印に戻らない", async () => {
        put("p", { kind: "daily" });
        const mark = () => store.get("p")!.publicFeed;
        await edit("p", { published: false });
        expect(mark()).toBeUndefined();
        await edit("p", { published: true });
        expect(mark()).toBe("daily");
        await edit("p", { audience: "followers" });
        expect(mark()).toBe("restricted-daily");
        await edit("p", { published: true, description: "直した" });
        expect(mark()).toBe("restricted-daily");
        await edit("p", { audience: null, published: true });
        expect(mark()).toBe("daily");
        expect(await tripLists()).toEqual(EMPTY);
        // 静的な頁が無いので、サイトの作り直しは一度も頼まない
        expect(rebuild).not.toHaveBeenCalled();
    });

    it("下書きと絞った写真も入れ替えられる（下書きは下書きのまま）", async () => {
        put("draft", { published: false });
        put("near", { audience: "followers" });
        await edit("draft", { kind: "daily" });
        await edit("near", { kind: "daily" });
        expect(store.get("draft")).not.toHaveProperty("publicFeed");
        expect(store.get("near")!.publicFeed).toBe("restricted-daily");
        await edit("near", { kind: null });
        expect(store.get("near")!.publicFeed).toBe("restricted");
        expect(rebuild).not.toHaveBeenCalled();
    });

    it("運営が非公開にした写真は、入れ替えても公開にならない", async () => {
        put("p", { published: false, hiddenByAdmin: true });
        expect((await edit("p", { kind: "daily" })).status).toBe(200);
        expect(store.get("p")).not.toHaveProperty("publicFeed");
        expect((await edit("p", { kind: "trip", published: true })).status).toBe(403);
    });

    it("日常の編集は、古い版が全部の欄を送っても場所を受け取らない。旅へ移すのと同時なら受け取る", async () => {
        put("p", { kind: "daily" });
        const sent = { ...FULL, inspiredBy: "zz", spotAuto: "off", description: "x", published: true };
        expect((await edit("p", sent)).status).toBe(200);
        for (const f of HIDDEN) expect(store.get("p"), f).not.toHaveProperty(f);
        expect(store.get("p")!.description).toBe("x");
        await edit("p", { kind: "trip", location: "京都府" });
        expect(store.get("p")).toMatchObject({ location: "京都府", publicFeed: "1" });
    });

    it("差し替えの写真の位置も受け取らない", async () => {
        put("p", { kind: "daily" });
        const url = `https://cdn.example.com/uploads/${ME}/new.jpg`;
        const r = await edit("p", { replace: { key: `uploads/${ME}/new.jpg`, publicUrl: url, coords: { lat: 35.1, lng: 139.1 } } });
        expect(r.status).toBe(200);
        expect(store.get("p")).toMatchObject({ src: url });
        expect(store.get("p")).not.toHaveProperty("coords");
    });

    it("古い頁の掃除を頼めなかったら印を残し、次の保存で頼み直す", async () => {
        put("p");
        rebuild.mockResolvedValueOnce(false);
        expect((await edit("p", { kind: "daily" })).body).toEqual({ success: true, staticStale: true });
        expect(store.get("p")!.staticStale).toBe(true);
        await edit("p", { description: "直した" });
        expect(rebuild).toHaveBeenCalledTimes(2);
        expect(store.get("p")).not.toHaveProperty("staticStale");
    });

    it("人の写真と読めない値は断る", async () => {
        put("p");
        expect((await edit("p", { kind: "daily" }, MIO)).status).toBe(403);
        expect((await edit("p", { kind: "x" })).status).toBe(400);
        expect(store.get("p")).not.toHaveProperty("kind");
    });
});

describe("写真の行を返すほかの口と、削除", () => {
    it("アルバム、ストーリーでの紹介、「この写真を見て撮影」に、残してある題と場所を出さない", async () => {
        put("src-photo", { userId: MIO });
        put("p", { ...FULL, kind: "daily" });
        const { photos } = await groupAlbumPhotos({ photoIds: ["p"] }, ME, null);
        expect(photos.map((p) => p.id)).toEqual(["p"]);
        expect(JSON.stringify(photos)).not.toContain("題");
        expect((await call(getInspiredSource, ev({ pathParameters: { id: "p" } }))).body).toEqual({ inspiredBy: null });
        expect(await checkSharedPhoto("p", ME)).toEqual({ photoId: "p", ownerId: ME, thumb: store.get("p")!.src });
    });

    it("日常を消しても、サイトの作り直しは頼まない（掃除が残っている時だけ頼む）", async () => {
        put("p", { kind: "daily" });
        put("q", { kind: "daily", staticStale: true });
        expect((await call(deleteMyPhoto, ev({ pathParameters: { id: "p" } }))).status).toBe(200);
        expect(rebuild).not.toHaveBeenCalled();
        await call(deleteMyPhoto, ev({ pathParameters: { id: "q" } }));
        expect(rebuild).toHaveBeenCalledTimes(1);
        expect([store.has("p"), store.has("q")]).toEqual([false, false]);
    });
});

describe("GET /feed/daily", () => {
    beforeEach(() => {
        store.set(`following#${ME}`, { id: `following#${ME}`, list: [MIO] });
        store.set(`follow#${MIO}#${ME}`, { id: `follow#${MIO}#${ME}` });
    });

    it("自分とフォロー中の人だけ。見てよい範囲の絞った日常も、投稿の新しい順に混ぜる", async () => {
        put("a", { kind: "daily" });
        put("b", { kind: "daily", userId: MIO, audience: "followers" });
        put("c", { kind: "daily", userId: KEN });
        put("d", { kind: "daily", userId: MIO, audience: "closeFriends" });
        put("e", { kind: "daily", userId: MIO });
        put("trip", { userId: MIO });
        const { body } = await home();
        expect(idsOf(body)).toEqual(["e", "b", "a"]);
        expect(body.nextCursor).toBeNull();
        expect(body.items[0]).toMatchObject({ kind: "daily", displayName: `名前${MIO}` });
        expect(body.items[0]).not.toHaveProperty("publicFeed");
    });

    it("ブロックした人の日常は出ない", async () => {
        put("b", { kind: "daily", userId: MIO });
        store.set(`blocks#${ME}`, { id: `blocks#${ME}`, blockedIds: [MIO] });
        expect((await home()).body).toEqual({ items: [], nextCursor: null });
    });

    it("続きを読むと、抜けも重なりも無い", async () => {
        const want: string[] = [];
        for (let i = 0; i < 25; i++) {
            put(`p${i}`, { kind: "daily", userId: i % 3 ? MIO : ME, ...(i % 2 ? { audience: "followers" } : {}) });
            put(`x${i}`, { kind: "daily", userId: KEN });
            want.unshift(`p${i}`);
        }
        const got: unknown[] = [];
        let cursor: string | null | undefined;
        for (let n = 0; cursor !== null && n < 20; n++) {
            const { body } = await home({ limit: "4", ...(cursor ? { cursor } : {}) });
            got.push(...idsOf(body));
            cursor = body.nextCursor;
        }
        expect(got).toEqual(want);
    });

    it("1枚も無ければ空で終わり。形の違う続きの印は 400", async () => {
        expect((await home()).body).toEqual({ items: [], nextCursor: null });
        const bad = Buffer.from(JSON.stringify({ v: 1, at: [["2026-12-01T00:00:00Z", "notifs#x"], 0] })).toString("base64url");
        for (const q of [{ cursor: "あ" }, { cursor: "e30" }, { cursor: bad }, { limit: "x" }]) expect((await home(q)).status).toBe(400);
    });
});

describe("GET /user/daily/{userId}", () => {
    it("並べた順で返し、続きも同じ順", async () => {
        put("a", { kind: "daily", userId: MIO });
        put("b", { kind: "daily", userId: MIO });
        put("c", { kind: "daily", userId: MIO, profileAt: at(0) });
        put("draft", { kind: "daily", userId: MIO, published: false });
        put("near", { kind: "daily", userId: MIO, audience: "followers" });
        put("t", { userId: MIO });
        const p1 = (await person(MIO, { limit: "2" })).body;
        expect(idsOf(p1)).toEqual(["b", "a"]);
        const p2 = (await person(MIO, { limit: "2", cursor: p1.nextCursor })).body;
        expect(idsOf(p2)).toEqual(["c"]);
        expect(p2.nextCursor).toBeNull();
        expect(idsOf((await person(MIO, {}, MIO)).body)).toEqual(["near", "b", "a", "c"]);
    });

    it("ブロックの間柄なら空", async () => {
        put("a", { kind: "daily", userId: MIO });
        store.set(`block#${MIO}#${ME}`, { id: `block#${MIO}#${ME}` });
        expect((await person(MIO)).body).toEqual({ items: [], nextCursor: null });
    });
});

describe("GET /user/photos/{id}", () => {
    it("見てよい写真だけ。自分の下書きは返す", async () => {
        put("pub", { kind: "daily", userId: MIO });
        put("near", { kind: "daily", userId: MIO, audience: "followers" });
        put("theirs", { kind: "daily", userId: MIO, published: false });
        put("mine", { published: false, ...FULL });
        put("story", { published: false, story: true });
        expect((await one("pub")).body.kind).toBe("daily");
        expect((await one("mine")).body.location).toBe(FULL.location);
        for (const id of ["near", "theirs", "story", "none", "notifs#x"]) expect((await one(id)).status, id).toBe(404);
    });
});
