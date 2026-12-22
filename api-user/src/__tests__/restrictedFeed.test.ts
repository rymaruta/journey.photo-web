import { describe, it, expect, vi, beforeEach } from "vitest";
import { readFileSync } from "node:fs";

vi.mock("../dynamodb", () => ({
    ddb: { send: vi.fn() },
    PHOTOS_TABLE: "photos-test",
    USER_INDEX: "userId-createdAt-index",
    STORY_INDEX: "storyFeed-expiresAt-index",
    STORY_FEED_KEY: "1",
}));

// **署名の中身を決められるようにする。** 署名は鍵ごとにでたらめな base64 で、
// たまたま「key」の3文字が入ることがある（本番の Deploy Site run 43678165012 の
// 1回目で `Signature=...Sn8IkeyHZ-...` になり、下の「key が漏れている」が落ちた）。
// `forced.signature` を入れた間だけ、`createSign().sign()` がその値を返す。
// 入れていない間は本物の署名のまま。
const forced = vi.hoisted(() => ({ signature: null as Buffer | null }));
vi.mock("node:crypto", async (importOriginal) => {
    const real = await importOriginal<typeof import("node:crypto")>();
    return {
        ...real,
        createSign: (algorithm: string) => {
            const signer = real.createSign(algorithm);
            if (!forced.signature) return signer;
            const signature = forced.signature;
            return Object.assign(signer, { sign: () => signature });
        },
    };
});

const { isVisiblePhoto, getRestrictedFeed, stripPrivate, MAX_ITEMS, MAX_SCANNED } = await import("../restrictedFeed");
const { ddb } = await import("../dynamodb");
const { sanitizeAudience } = await import("../sanitize");
const { PUBLIC_FEED_KEY, RESTRICTED_FEED_KEY } = await import("../publicFeed");

describe("絞った写真の見せ方", () => {
    const following = new Set(["owner"]);
    const close = new Set(["owner"]);

    it("フォロワーのみは、フォローしている人に見える", () => {
        expect(isVisiblePhoto({ userId: "owner", audience: "followers" }, "me", following, new Set()))
            .toBe(true);
    });

    it("フォロワーのみは、フォローしていない人には見えない", () => {
        expect(isVisiblePhoto({ userId: "owner", audience: "followers" }, "me", new Set(), new Set()))
            .toBe(false);
    });

    /// **フォローでは代用できない**（狭い方が勝つ）
    it("親しい友達は、フォローしていても選ばれていなければ見えない", () => {
        expect(isVisiblePhoto({ userId: "owner", audience: "closeFriends" }, "me", following, new Set()))
            .toBe(false);
        expect(isVisiblePhoto({ userId: "owner", audience: "closeFriends" }, "me", new Set(), close))
            .toBe(true);
    });

    it("本人には必ず見える", () => {
        expect(isVisiblePhoto({ userId: "me", audience: "closeFriends" }, "me", new Set(), new Set()))
            .toBe(true);
    });

    /// **印の無いものはここに来ない**（仕切りが違う）。来たら出さない
    it("印の無い行は出さない", () => {
        expect(isVisiblePhoto({ userId: "owner" }, "me", following, close)).toBe(false);
        expect(isVisiblePhoto({ audience: "followers" }, "me", following, close)).toBe(false);
    });
});

describe("仕切りと静的サイト", () => {
    /// **同じ索引の別の仕切り**。同じ値にすると `GET /photos` に混ざる
    it("公開と絞りの仕切りは別の値", () => {
        expect(RESTRICTED_FEED_KEY).not.toBe(PUBLIC_FEED_KEY);
    });

    /// **静的サイトに出さない。** 載せた時点で「フォロワーだけ」は守れない
    it("同期スクリプトが audience を持つ行を落とす", () => {
        const src = readFileSync("scripts/sync-photos-from-ddb.js", "utf8");
        expect(src).toMatch(/&&\s*!item\.audience/);
    });

    /// **行の名前を写さない。** 写すと、片方だけ直したときに
    /// 「フォローしている人が一人も出ない」という静かな壊れ方をする
    it("フォロー一覧の行の名前は followCheck.ts から借りる", () => {
        const feed = readFileSync("api-user/src/restrictedFeed.ts", "utf8");
        expect(feed, "自前で組み立てていない").not.toMatch(/`following#\$\{/);
        expect(feed).toMatch(/import \{[^}]*\bfollowingId\b[^}]*\} from "\.\/followCheck"/);
    });
});

/// もとは `storyAudience.test.ts` に在った。ストーリーの公開範囲は
/// owner の判断で無くなった（`storyVisibility.ts`）が、**関数は写真が
/// 使い続ける**ので、検査もこちらへ移す。
describe("sanitizeAudience", () => {
    it("受け取るのは followers と closeFriends だけ", () => {
        expect(sanitizeAudience("followers")).toBe("followers");
        expect(sanitizeAudience("closeFriends")).toBe("closeFriends");
    });

    /// **知らない値を「全体に公開」へ倒さない。**
    /// 倒すと、綴りを間違えた「フォロワーのみ」が全員に見える
    it("知らない値は undefined（属性を書かない＝全体に公開）", () => {
        expect(sanitizeAudience("public")).toBeUndefined();
        expect(sanitizeAudience("Followers")).toBeUndefined();
        expect(sanitizeAudience(undefined)).toBeUndefined();
        expect(sanitizeAudience(1)).toBeUndefined();
        expect(sanitizeAudience({ audience: "followers" })).toBeUndefined();
    });
});

/// **応答そのものを見る。** `stripPrivate` を単体で確かめるだけだと、
/// 「関数は在るのに `body` に通していない」という配線の抜けを誰も見ない
/// （このリポジトリが何度も踏んでいる形）。
describe("GET /feed/restricted の応答", () => {
    // **短い id を使わない。** `isUserId` は 8 文字以上しか通さないので、
    // `"owner"` のような名前だとフォロー一覧が空になり、**中身を見る前に
    // 0 件になって「出していない」に見える**（実際にそれで一度誤った）
    const OWNER = "owner-0001";
    const VIEWER = "viewer-0001";

    const ROW = {
        id: "uploads/a.jpg",
        userId: OWNER,
        audience: "followers",
        src: "https://journey-photo.com/uploads/a.jpg",
        title: "白鳥と湖",
        // ここから下は**外に出してはいけない**もの
        srcOriginal: "https://journey-photo.com/uploads/originals/a.jpg",
        key: `uploads/${OWNER}/a.jpg`,
        staticStale: true,
        publicFeed: "restricted",
        keptFrom: "story#1",
    };

    /** 写真の Query にはこの行を、`following#me` には owner を返す */
    function wireDdb(): void {
        (ddb.send as ReturnType<typeof vi.fn>).mockImplementation(async (cmd: { input: Record<string, unknown> }) => {
            const input = cmd.input;
            if (input.KeyConditionExpression) return { Items: [{ ...ROW }] };
            const key = input.Key as { id?: string } | undefined;
            if (key?.id === `following#${VIEWER}`) return { Item: { list: [OWNER] } };
            return {};
        });
    }

    const EVENT = { requestContext: { authorizer: { jwt: { claims: { sub: VIEWER } } } } };

    async function callFeed(): Promise<Record<string, unknown>[]> {
        wireDdb();
        const res = await getRestrictedFeed(EVENT as never, {} as never, (() => {}) as never);
        const http = res as { statusCode: number; body: string };
        expect(http.statusCode, "そもそも 200 を返していない").toBe(200);
        return JSON.parse(http.body) as Record<string, unknown>[];
    }

    // 付け忘れの見張り（2026-12-10）。見える写真は人で違うので、共有キャッシュに載せない
    it("応答は本人向け（private, no-store）", async () => {
        wireDdb();
        const res = await getRestrictedFeed(EVENT as never, {} as never, (() => {}) as never) as { statusCode: number; headers?: Record<string, string> };
        expect(res.statusCode).toBe(200);
        expect(res.headers).toStrictEqual({ "Content-Type": "application/json", "Cache-Control": "private, no-store" });
    });

    it("見える写真は返す（この判定が空回りしていないこと）", async () => {
        const body = await callFeed();
        expect(body).toHaveLength(1);
        expect(body[0].src).toBe(ROW.src);
        expect(body[0].title).toBe("白鳥と湖");
    });

    /// **原本（GPS 入り）の URL は、相手がフォロワーでも渡さない**
    it.each([
        ["srcOriginal", "EXIF を落とす前の原本（GPS 入り）の URL"],
        ["key", "S3 のオブジェクトキー"],
        ["staticStale", "静的ページの掃除が届いていないという内部の印"],
        ["publicFeed", "公開一覧の GSI に載せるための内部の印"],
        ["keptFrom", "ストーリーから残した写真に付く、元のストーリーのID"],
    ])("応答に %s を出さない（%s）", async (field) => {
        const body = await callFeed();
        expect(body[0], `${field} が応答に残っている`).not.toHaveProperty(field);
        expect(asText(body), `${field} が応答の本文に残っている`).not.toContain(field);
    });

    /// **元の行は触らない**（写しを返す）。触ると、同じ行を見る他の判定が狂う
    it("落とすのは写しで、元の行は変えない", async () => {
        const item = { ...ROW };
        expect(stripPrivate(item).srcOriginal).toBeUndefined();
        expect(item.srcOriginal, "元の行から消えている").toBe(ROW.srcOriginal);
    });
});

function asText(body: Record<string, unknown>[]): string {
    return JSON.stringify(body);
}

// ─────────────────────────────────────────────────────────────
// 🔴 **外したあと、本当に見えなくなるか**（2026-09-22 の指摘）
//
// ここまでのテストは `isVisiblePhoto` を**単体で**呼ぶものだった。
// 「フォローを外したら見えなくなる」は、その関数ではなく
// **口が毎回サーバーから読み直しているか**で決まる。控えを持っていたり、
// 起動時に一度だけ読んでいたら、外しても見え続ける。
//
// だから**ハンドラを実際に呼び**、保存されている一覧だけを書き換えて
// **同じ要求をもう一度**投げる。
describe("外したあと、次の要求から見えなくなる", () => {
    // 保存されている状態。テストの途中で書き換える
    let following: string[] = [];
    let closeFriendsOfOwner: string[] = [];
    let myBlocks: string[] = [];
    let blockedMe: string[] = [];
    let photos: Record<string, unknown>[] = [];

    const ME = "11111111-1111-1111-1111-111111111111";
    const OWNER = "22222222-2222-2222-2222-222222222222";

    const event = { requestContext: { authorizer: { jwt: { claims: { sub: ME } } } } };
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const call = (): Promise<{ statusCode: number; body: string }> => (getRestrictedFeed as any)(event);
    const idsFrom = async () => (JSON.parse((await call()).body) as { id: string }[]).map((p) => p.id);

    beforeEach(() => {
        following = [OWNER];
        closeFriendsOfOwner = [ME];
        myBlocks = [];
        blockedMe = [];
        photos = [];
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        (ddb.send as any).mockReset().mockImplementation((cmd: any) => {
            const input = cmd.input as Record<string, unknown>;
            if (input.KeyConditionExpression) return Promise.resolve({ Items: photos });
            const id = (input.Key as { id: string }).id;
            if (id === `following#${ME}`) return Promise.resolve({ Item: { list: following } });
            if (id === `closefriends#${OWNER}`) return Promise.resolve({ Item: { list: closeFriendsOfOwner } });
            if (id === `blocks#${ME}`) return Promise.resolve({ Item: { blockedIds: myBlocks } });
            if (id === `blockedby#${ME}`) return Promise.resolve({ Item: { blockerIds: blockedMe } });
            return Promise.resolve({});
        });
    });

    it("フォローを外すと、「フォロワーのみ」が次から見えない", async () => {
        photos = [{ id: "r1", src: "https://cdn/r1.jpg", userId: OWNER, audience: "followers" }];
        expect(await idsFrom()).toEqual(["r1"]);
        following = [];                       // ← 外した
        expect(await idsFrom()).toEqual([]);
    });

    it("「親しい友達」から外すと、次から見えない", async () => {
        photos = [{ id: "r2", src: "https://cdn/r2.jpg", userId: OWNER, audience: "closeFriends" }];
        expect(await idsFrom()).toEqual(["r2"]);
        closeFriendsOfOwner = [];             // ← 外した
        expect(await idsFrom()).toEqual([]);
    });

    // **フォローは残したまま**親しい友達だけ外す。フォローで代用されない
    it("親しい友達から外しても、フォローでは代用されない", async () => {
        photos = [{ id: "r3", src: "https://cdn/r3.jpg", userId: OWNER, audience: "closeFriends" }];
        closeFriendsOfOwner = [];
        expect(following).toEqual([OWNER]);
        expect(await idsFrom()).toEqual([]);
    });

    it("こちらがブロックすると、次から見えない", async () => {
        photos = [{ id: "r4", src: "https://cdn/r4.jpg", userId: OWNER, audience: "followers" }];
        expect(await idsFrom()).toEqual(["r4"]);
        myBlocks = [OWNER];                   // ← ブロックした
        expect(await idsFrom()).toEqual([]);
    });

    it("相手にブロックされると、次から見えない", async () => {
        photos = [{ id: "r5", src: "https://cdn/r5.jpg", userId: OWNER, audience: "followers" }];
        expect(await idsFrom()).toEqual(["r5"]);
        blockedMe = [OWNER];                  // ← 相手が私をブロックした
        expect(await idsFrom()).toEqual([]);
    });

    // 🔴 **ブロックの一覧を読めなかったら、何も返さない。** 空に倒すと
    // ブロックした相手に「親しい友達」の写真が渡る（2026-09-27 の監査 #27）
    it("ブロックの一覧を読めないときは、限定公開を1枚も返さない", async () => {
        photos = [{ id: "r7", src: "https://cdn/r7.jpg", userId: OWNER, audience: "closeFriends" }];
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const base = (ddb.send as any).getMockImplementation();
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        (ddb.send as any).mockImplementation((cmd: any) => {
            const id = (cmd.input.Key as { id?: string } | undefined)?.id;
            if (id === `blockedby#${ME}`) return Promise.reject(new Error("ProvisionedThroughputExceeded"));
            return base(cmd);
        });
        const res = await call();
        expect(res.statusCode).toBe(500);
        expect(res.body).not.toContain("r7");
    });

    // **自分のぶんは、誰を外しても残る**（外しすぎの見張り）
    it("自分の写真は、フォローもブロックも関係なく残る", async () => {
        photos = [{ id: "mine", src: "https://cdn/mine.jpg", userId: ME, audience: "closeFriends" }];
        following = [];
        closeFriendsOfOwner = [];
        expect(await idsFrom()).toEqual(["mine"]);
    });

    // **控えを持っていないこと。** 持っていたら上のどれかが緑のまま通る
    it("要求のたびに、保存されている一覧を読み直す", async () => {
        photos = [{ id: "r6", src: "https://cdn/r6.jpg", userId: OWNER, audience: "followers" }];
        await call();
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const before = (ddb.send as any).mock.calls.length;
        await call();
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        expect((ddb.send as any).mock.calls.length).toBeGreaterThan(before);
    });
});

// **配線の抜けを見る。** 署名の関数を単体で試すだけだと
// 「関数は在るのに `body` に通していない」を誰も見ない
// （#134 が `stripPrivate` でまったく同じ穴を指摘している）
// 2026-12-22: 全員ぶんの新しい 200 枚で切ってから絞っていたので、他人が投稿するたびに古い写真が見えなくなった
describe("ほかの人の写真がどれだけ多くても、見てよい写真を返す", () => {
    const ME = "11111111-1111-1111-1111-111111111111";
    const OWNER = "22222222-2222-2222-2222-222222222222";
    const CLOSE = "33333333-3333-3333-3333-333333333333";
    const STRANGER = "44444444-4444-4444-4444-444444444444";
    const event = { requestContext: { authorizer: { jwt: { claims: { sub: ME } } } } };
    let pages: Record<string, unknown>[][] = [];
    let queries = 0;
    let closeReads = 0;
    const row = (id: string, userId: string, audience = "followers") => ({ id, src: `https://cdn/${id}.jpg`, userId, audience });
    const strangers = (n: number, from = 0) => Array.from({ length: n }, (_, i) => row(`x${from + i}`, STRANGER));
    const ids = async () => {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const res = await (getRestrictedFeed as any)(event);
        expect(res.statusCode).toBe(200);
        return (JSON.parse(res.body) as { id: string }[]).map((p) => p.id);
    };

    beforeEach(() => {
        queries = 0;
        closeReads = 0;
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        (ddb.send as any).mockReset().mockImplementation((cmd: any) => {
            const input = cmd.input as Record<string, unknown>;
            if (input.KeyConditionExpression) {
                const at = Number((input.ExclusiveStartKey as { at?: number } | undefined)?.at ?? 0);
                queries += 1;
                return Promise.resolve({
                    Items: pages[at] ?? [],
                    ...(at + 1 < pages.length ? { LastEvaluatedKey: { at: at + 1 } } : {}),
                });
            }
            const id = (input.Key as { id: string }).id;
            if (id === `following#${ME}`) return Promise.resolve({ Item: { list: [OWNER] } });
            if (id === `closefriends#${CLOSE}`) { closeReads += 1; return Promise.resolve({ Item: { list: [ME] } }); }
            return Promise.resolve({});
        });
    });

    it("知らない人の写真が 200 枚より新しくても、同じ頁の古い写真が見える", async () => {
        pages = [[...strangers(MAX_ITEMS + 50), row("old", OWNER)]];
        expect(await ids()).toEqual(["old"]);
    });

    it("次の頁にある写真も見える（親しい友達かは1人1回だけ確かめる）", async () => {
        pages = [[...strangers(MAX_ITEMS), row("c1", CLOSE, "closeFriends")], [row("old", OWNER), row("c2", CLOSE, "closeFriends")]];
        expect(await ids()).toEqual(["c1", "old", "c2"]);
        expect(closeReads).toBe(1);
    });

    it("見てよい写真が上限に届いたら、そこで切って続きを読まない", async () => {
        pages = [Array.from({ length: MAX_ITEMS + 5 }, (_, i) => row(`o${i}`, OWNER)), [row("next", OWNER)]];
        const got = await ids();
        expect(got).toHaveLength(MAX_ITEMS);
        expect(got[0]).toBe("o0");
        expect(queries).toBe(1);
    });

    it("見てよい写真が無くても、読む量に終わりがある", async () => {
        pages = Array.from({ length: 50 }, (_, i) => strangers(500, i * 500));
        expect(await ids()).toEqual([]);
        expect(queries).toBe(MAX_SCANNED / 500);
    });
});

describe("一覧の本文に、署名が乗っているか", () => {
    const ME = "11111111-1111-1111-1111-111111111111";
    const event = { requestContext: { authorizer: { jwt: { claims: { sub: ME } } } } };

    it("鍵があれば、返す画像 URL に期限が付く", async () => {
        const { generateKeyPairSync } = await import("node:crypto");
        const { privateKey } = generateKeyPairSync("rsa", {
            modulusLength: 2048,
            privateKeyEncoding: { type: "pkcs1", format: "pem" },
            publicKeyEncoding: { type: "spki", format: "pem" },
        });
        vi.stubEnv("CLOUDFRONT_KEY_PAIR_ID", "K2EXAMPLE");
        vi.stubEnv("CLOUDFRONT_PRIVATE_KEY", privateKey as unknown as string);
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        (ddb.send as any).mockReset().mockImplementation((cmd: any) => {
            if ((cmd.input as Record<string, unknown>).KeyConditionExpression) {
                return Promise.resolve({ Items: [{
                    id: "r1", src: "https://cdn/r1.jpg", thumbSrc: "https://cdn/r1-t.jpg",
                    userId: ME, audience: "followers",
                }] });
            }
            return Promise.resolve({});
        });
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const res = await (getRestrictedFeed as any)(event);
        const body = JSON.parse(res.body) as { src: string; thumbSrc: string }[];
        expect(body[0].src, "src に署名が乗っていない").toContain("Signature=");
        expect(body[0].thumbSrc, "派生に署名が乗っていない").toContain("Signature=");
        vi.unstubAllEnvs();
    });

    // **鍵が無いいまの本番では、今までどおり**（機能を壊さない）
    it("鍵が無ければ、素の URL のまま返す", async () => {
        vi.unstubAllEnvs();
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        (ddb.send as any).mockReset().mockImplementation((cmd: any) => {
            if ((cmd.input as Record<string, unknown>).KeyConditionExpression) {
                return Promise.resolve({ Items: [{
                    id: "r1", src: "https://cdn/r1.jpg", userId: ME, audience: "followers",
                }] });
            }
            return Promise.resolve({});
        });
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const res = await (getRestrictedFeed as any)(event);
        expect((JSON.parse(res.body) as { src: string }[])[0].src).toBe("https://cdn/r1.jpg");
    });
});

/// **確かめたいのは「内部の項目（とくに S3 の object key・原本の URL）を返していないこと」。**
///
/// もとは返した文字列の全体に「key」の字が無いことを見ていた。それだと、署名付き URL の
/// 署名（毎回でたらめな base64）にたまたま「key」の3文字が入っただけで落ちる
/// （本番の Deploy Site run 43678165012 の1回目）。そこで次の2つを見る:
///  - 項目の名前: 返した各行（と2枚目以降の `extraImages`）に、その名前の欄が無い
///  - 項目の値: 内部の値（S3 の key・原本の URL・元のストーリー）が、文字列のどこにも無い
///    （別の名前の欄に写して返す形も捕まえる）
const LEAKED_FIELDS = ["srcOriginal", "key", "staticStale", "publicFeed", "keptFrom"] as const;
const LEAKED_VALUES = ["uploads/me/r1.jpg", "https://cdn/originals/r1.jpg", "story-1"] as const;

function expectNoPrivateFields(body: string) {
    const rows = JSON.parse(body) as Record<string, unknown>[];
    expect(rows.length, "行が1つも返っていない（何も確かめていない）").toBeGreaterThan(0);
    for (const row of rows) {
        const containers = [row, ...(Array.isArray(row.extraImages) ? row.extraImages : [])];
        for (const c of containers) {
            for (const field of LEAKED_FIELDS) {
                expect(Object.keys(c as object), `${field} が漏れている`).not.toContain(field);
            }
        }
    }
    for (const value of LEAKED_VALUES) {
        expect(body, `${value} が漏れている`).not.toContain(value);
    }
}

// 🔴 **落とすことと署名することは、どちらも要る。**
//
// この1行を2つの PR が別々に書き換えていた（#134 が `stripPrivate`・
// #136 が `signPhotoImages`）。機械任せのマージなら片方が黙って消え、
// **片側だけのテストは緑のまま通る**——だから両方を1本で縛る。
describe("落としてから署名する（両方が同時に効く）", () => {
    const ME = "11111111-1111-1111-1111-111111111111";
    const event = { requestContext: { authorizer: { jwt: { claims: { sub: ME } } } } };

    it("原本は消え、残った画像には期限が付く", async () => {
        const { generateKeyPairSync } = await import("node:crypto");
        const { privateKey } = generateKeyPairSync("rsa", {
            modulusLength: 2048,
            privateKeyEncoding: { type: "pkcs1", format: "pem" },
            publicKeyEncoding: { type: "spki", format: "pem" },
        });
        vi.stubEnv("CLOUDFRONT_KEY_PAIR_ID", "K2EXAMPLE");
        vi.stubEnv("CLOUDFRONT_PRIVATE_KEY", privateKey as unknown as string);
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        (ddb.send as any).mockReset().mockImplementation((cmd: any) => {
            if ((cmd.input as Record<string, unknown>).KeyConditionExpression) {
                return Promise.resolve({ Items: [{
                    id: "r1", userId: ME, audience: "followers",
                    src: "https://cdn/r1.jpg", thumbSrc: "https://cdn/r1-t.jpg",
                    // 外に出してはいけないもの（#134）
                    srcOriginal: "https://cdn/originals/r1.jpg",
                    key: "uploads/me/r1.jpg", staticStale: true,
                    publicFeed: "restricted", keptFrom: "story-1",
                }] });
            }
            return Promise.resolve({});
        });
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const res = await (getRestrictedFeed as any)(event);
        const body = res.body as string;

        // #134 の側: 内部の項目は1つも出ない
        expectNoPrivateFields(body);
        // #136 の側: 残った画像には期限が付く
        const rows = JSON.parse(body) as { src: string; thumbSrc: string }[];
        expect(rows[0].src, "src に署名が無い").toContain("Signature=");
        expect(rows[0].thumbSrc, "派生に署名が無い").toContain("Signature=");
        vi.unstubAllEnvs();
    });

    /// 署名に「key」の3文字が入っても、「key が漏れている」と言わない。
    /// 本番の Deploy Site（run 43678165012）の1回目で落ちたときの署名の値で再現する。
    it("署名に key の字が入っても、漏れとは言わない", async () => {
        const { generateKeyPairSync } = await import("node:crypto");
        const { privateKey } = generateKeyPairSync("rsa", {
            modulusLength: 2048,
            privateKeyEncoding: { type: "pkcs1", format: "pem" },
            publicKeyEncoding: { type: "spki", format: "pem" },
        });
        vi.stubEnv("CLOUDFRONT_KEY_PAIR_ID", "K2EXAMPLE");
        vi.stubEnv("CLOUDFRONT_PRIVATE_KEY", privateKey as unknown as string);
        // CloudFront の base64 では `+` が `-` になる → `Sn8IkeyHZ-AA`
        forced.signature = Buffer.from("Sn8IkeyHZ+AA", "base64");
        try {
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            (ddb.send as any).mockReset().mockImplementation((cmd: any) => {
                if ((cmd.input as Record<string, unknown>).KeyConditionExpression) {
                    return Promise.resolve({ Items: [{
                        id: "r1", userId: ME, audience: "followers",
                        src: "https://cdn/r1.jpg", thumbSrc: "https://cdn/r1-t.jpg",
                        srcOriginal: "https://cdn/originals/r1.jpg",
                        key: "uploads/me/r1.jpg", staticStale: true,
                        publicFeed: "restricted", keptFrom: "story-1",
                    }] });
                }
                return Promise.resolve({});
            });
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            const res = await (getRestrictedFeed as any)(event);
            const body = res.body as string;
            // 前提: 署名に「key」の字が入っている（入っていなければ、この試験は何も確かめていない）
            expect(body).toContain("Signature=Sn8IkeyHZ-AA");
            expectNoPrivateFields(body);
        } finally {
            forced.signature = null;
            vi.unstubAllEnvs();
        }
    });
});


