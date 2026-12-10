import { describe, it, expect, vi, beforeEach } from "vitest";
import { shaped, PROFILE_RULES } from "./fixtures/responseShape";
import { marshall } from "@aws-sdk/util-dynamodb";
import { evalCondition } from "./appleTestKit";

// プロフィールの保存は「読む → 全置換 Put」だった。書き手は2つある——
// プロフィール編集画面（app/user/profile/page.tsx）と、ピン留め・旅アルバムの
// 設定（app/users/UserProfileClient.tsx）。同時に走ると後勝ちで、
// **先の変更が黙って消える**。このファイルのコメントが挙げている過去2件の
// 事故（「ピン留めするだけで旅アルバムとひとことが消える」）と症状が同じ。
//
// follow.ts の updateFollowing と同じ rev 方式で直した。
// 競合したら読み直して、この呼び出しの変更を最新の上に重ね直す。

const mockSend = vi.hoisted(() => vi.fn());
const commands = vi.hoisted(() => [] as { type: string; input: Record<string, unknown> }[]);

vi.mock("@aws-sdk/client-dynamodb", () => {
    const make = (type: string) => class {
        input: Record<string, unknown>;
        constructor(input: Record<string, unknown>) { this.input = input; commands.push({ type, input }); }
    };
    return {
        DynamoDBClient: class { send = mockSend; },
        GetItemCommand: make("Get"),
        PutItemCommand: make("Put"),
        DeleteItemCommand: make("Delete"),
    };
});

const { updateMyProfile, getMyProfile } = await import("../userProfile");

type Result = { statusCode: number; body: string };
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const invoke = (body: unknown): Promise<Result> => (shaped(updateMyProfile, PROFILE_RULES) as any)({
    requestContext: { authorizer: { jwt: { claims: { sub: "u1" } } } },
    body: JSON.stringify(body),
});

const condFail = () => Object.assign(new Error("cond"), { name: "ConditionalCheckFailedException" });
const profileItem = (over: Record<string, unknown>) =>
    ({ Item: marshall({ userId: "u1", displayName: "旅人", ...over }, { removeUndefinedValues: true }) });

/** 実際に書き込まれたプロフィール（username# の予約は除く） */
const profilePuts = () => commands
    .filter((c) => c.type === "Put" && !String((c.input.Item as Record<string, { S?: string }>)?.userId?.S ?? "").startsWith("username#"))
    .map((c) => c.input);
const usernameDeletes = () => commands
    .filter((c) => c.type === "Delete")
    .map((c) => String((c.input.Key as Record<string, { S?: string }>)?.userId?.S ?? ""));

beforeEach(() => {
    commands.length = 0;
    mockSend.mockReset();
});

// sub 欠落の "" で進むと userId="" のプロフィールを読み書きする。
// E-5 の横展開（12f7fe7）でこの2ハンドラだけ漏れていた（PAIR レビューの指摘）。
describe("sub の無い呼び出しは 401", () => {
    it("getMyProfile / updateMyProfile とも DDB を触らない", async () => {
        const noSub = {
            requestContext: { authorizer: { jwt: { claims: { sub: "" } } } },
            body: JSON.stringify({}),
        };
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        expect((await (shaped(getMyProfile, PROFILE_RULES) as any)(noSub)).statusCode).toBe(401);
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        expect((await (shaped(updateMyProfile, PROFILE_RULES) as any)(noSub)).statusCode).toBe(401);
        expect(mockSend).not.toHaveBeenCalled();
    });
});

describe("同時保存で先の変更が消えない", () => {
    it("競合したら読み直して、自分の変更を最新の上に重ねる", async () => {
        // 1回目の Get: ひとことだけがある状態
        // 1回目の Put: 競合で落ちる
        // 2回目の Get: その間に**別の書き手がピン留めを入れていた**
        // 2回目の Put: 通る
        mockSend
            .mockResolvedValueOnce(profileItem({ statusText: "旅の途中", rev: 3 }))
            .mockImplementationOnce(() => Promise.reject(condFail()))
            .mockResolvedValueOnce(profileItem({ statusText: "旅の途中", pinnedPhotoIds: ["p9"], rev: 4 }))
            .mockResolvedValueOnce({});

        const res = await invoke({ displayName: "新しい名前" });
        expect(res.statusCode).toBe(200);

        const last = profilePuts().at(-1)!;
        const item = last.Item as Record<string, { S?: string; L?: unknown[]; N?: string }>;
        // 自分の変更が入っている
        expect(item.displayName.S).toBe("新しい名前");
        // **他の書き手の変更も残っている**（ここが肝）
        expect(item.pinnedPhotoIds.L).toHaveLength(1);
        expect(item.statusText.S).toBe("旅の途中");
    });

    it("読んだときの rev を条件にして、次の rev を書く", async () => {
        mockSend
            .mockResolvedValueOnce(profileItem({ rev: 7 }))
            .mockResolvedValueOnce({});
        expect((await invoke({ displayName: "旅人2" })).statusCode).toBe(200);

        const put = profilePuts().at(-1)!;
        expect(put.ConditionExpression).toBe("rev = :rev AND attribute_not_exists(deletedAt)");
        expect((put.ExpressionAttributeValues as Record<string, { N?: string }>)[":rev"].N).toBe("7");
        expect((put.Item as Record<string, { N?: string }>).rev.N).toBe("8");
    });

    it("rev を持たない既存データも書ける（後方互換）", async () => {
        mockSend
            .mockResolvedValueOnce(profileItem({}))   // rev なし
            .mockResolvedValueOnce({});
        expect((await invoke({ displayName: "旅人3" })).statusCode).toBe(200);
        expect(profilePuts().at(-1)!.ConditionExpression).toContain("attribute_not_exists(rev)");
    });

    // 諦めたことを黙って飲み込まない。200 を返すと
    // 「保存しましたと出るのに元どおり」になる。
    it("競合し続けたら 409（成功を装わない）", async () => {
        mockSend.mockImplementation(() =>
            commands[commands.length - 1]?.type === "Put"
                ? Promise.reject(condFail())
                : Promise.resolve(profileItem({ rev: 1 })));
        const res = await invoke({ displayName: "旅人4" });
        expect(res.statusCode).toBe(409);
        expect(JSON.parse(res.body).error).toContain("もう一度");
    });
});

// 部分更新で `{ songStart: 45 }` だけ送ると、songStart のサニタイズが
// `songUrl ? clampSec(...) : undefined` なので undefined に落ち、
// 「addressed かつ undefined = 削除」の規約により**保存済みの再生位置が
// 消えていた**。mergeProfile 側の性質は username.test.ts が固定している。
// こちらは配線（songTouched で apply を絞る）を、ハンドラを実際に呼んで測る。
describe("songUrl を触らない更新は再生位置を消さない", () => {
    const withSong = {
        songUrl: "https://embed.music.apple.com/jp/album/x?i=1",
        songStart: 30, songEnd: 60, rev: 1,
    };

    it("{ songStart } 単体では位置を触らない（曲なしの位置は意味を持たない）", async () => {
        mockSend
            .mockResolvedValueOnce(profileItem(withSong))
            .mockResolvedValueOnce({});
        expect((await invoke({ songStart: 45 })).statusCode).toBe(200);
        const item = profilePuts().at(-1)!.Item as Record<string, { N?: string }>;
        expect(item.songStart?.N).toBe("30");
        expect(item.songEnd?.N).toBe("60");
    });

    it("曲と一緒に送れば位置は書き換わる（正常系を壊していない）", async () => {
        mockSend
            .mockResolvedValueOnce(profileItem(withSong))
            .mockResolvedValueOnce({});
        const res = await invoke({ songUrl: withSong.songUrl, songStart: 45, songEnd: 90 });
        expect(res.statusCode).toBe(200);
        const item = profilePuts().at(-1)!.Item as Record<string, { N?: string }>;
        expect(item.songStart?.N).toBe("45");
        expect(item.songEnd?.N).toBe("90");
    });

    it("{ songUrl, songEnd: 20 } を保存済み songStart=30 と組ませない（E-8）", async () => {
        mockSend
            .mockResolvedValueOnce(profileItem(withSong))
            .mockResolvedValueOnce({});
        expect((await invoke({ songUrl: withSong.songUrl, songEnd: 20 })).statusCode).toBe(200);
        const item = profilePuts().at(-1)!.Item as Record<string, { N?: string }>;
        expect(item.songStart?.N).toBe("30");
        // 終了が開始より前の区間は再生されない死んだ値なので保存しない
        expect(item.songEnd).toBeUndefined();
    });

    it("songUrl を空で送れば位置も一緒に消える（曲を消す回）", async () => {
        mockSend
            .mockResolvedValueOnce(profileItem(withSong))
            .mockResolvedValueOnce({});
        expect((await invoke({ songUrl: "", songStart: 30, songEnd: 60 })).statusCode).toBe(200);
        const item = profilePuts().at(-1)!.Item as Record<string, { N?: string }>;
        expect(item.songUrl).toBeUndefined();
        expect(item.songStart).toBeUndefined();
        expect(item.songEnd).toBeUndefined();
    });
});

// ユーザー名の一意性は本体の保存より先に押さえる（他人に取られないため）。
// そのあと Put が落ちると、以前は `username#<handle>` の予約行だけが残った。
// 本人は付け直せるが、**そこで別の名前を選ぶと誰も取れないまま永久に残る**
// ——releaseUsername は保存済みの旧名しか解放せず、退会の掃除も拾えない。
describe("保存に失敗したらユーザー名の予約を戻す", () => {
    it("本体の書き込みが落ちたら、押さえた名前を解放する", async () => {
        mockSend
            .mockResolvedValueOnce(profileItem({ rev: 1 }))              // getProfile
            .mockResolvedValueOnce({})                                   // reserveUsername
            .mockImplementationOnce(() => Promise.reject(new Error("ddb down")))  // 本体の Put
            .mockResolvedValueOnce({});                                  // releaseUsername
        const res = await invoke({ username: "newname" });
        expect(res.statusCode).toBe(500);
        expect(usernameDeletes()).toContain("username#newname");
    });

    it("競合で諦めたときも解放する", async () => {
        let gets = 0;
        mockSend.mockImplementation(() => {
            const last = commands[commands.length - 1];
            if (last?.type === "Get") { gets++; return Promise.resolve(profileItem({ rev: 1 })); }
            if (last?.type === "Delete") return Promise.resolve({});
            // username# の予約は通し、本体の Put は落とす
            const item = last?.input.Item as Record<string, { S?: string }> | undefined;
            if (String(item?.userId?.S ?? "").startsWith("username#")) return Promise.resolve({});
            return Promise.reject(condFail());
        });
        const res = await invoke({ username: "newname2" });
        expect(res.statusCode).toBe(409);
        expect(usernameDeletes()).toContain("username#newname2");
        expect(gets).toBeGreaterThan(1);   // 読み直している
    });

    it("保存できたときは解放しない（付けた名前が消えない）", async () => {
        mockSend
            .mockResolvedValueOnce(profileItem({ rev: 1 }))
            .mockResolvedValueOnce({})    // reserveUsername
            .mockResolvedValueOnce({});   // 本体の Put
        expect((await invoke({ username: "keepme" })).statusCode).toBe(200);
        expect(usernameDeletes()).not.toContain("username#keepme");
    });
});


// PostConfirmation トリガーが失敗した人・トリガー導入前の人は USERS_TABLE に
// 行が無く、**誰からもフォローできなかった**（follow.ts の実在判定）。
// 本人が自分のプロフィールを開いた時点で行を作り、そこから回復させる。
describe("getMyProfile: 行が無ければ作る（トリガー失敗からの自己回復）", () => {
    const putsToUsers = () => commands.filter((c) => c.type === "Put").map((c) => c.input);

    it("行が無ければ作る（空でよい）", async () => {
        mockSend
            .mockResolvedValueOnce({})    // getProfile: 行なし
            .mockResolvedValueOnce({});   // createProfileIfMissing の Put
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const res = await (shaped(getMyProfile, PROFILE_RULES) as any)({
            requestContext: { authorizer: { jwt: { claims: { sub: "u1" } } } },
        });
        expect(res.statusCode).toBe(200);
        const put = putsToUsers().at(-1)!;
        expect(put.ConditionExpression).toBe("attribute_not_exists(userId)");
        expect((put.Item as Record<string, { S?: string }>).userId.S).toBe("u1");
    });

    it("行があれば書かない（毎回の遷移で無駄な書き込みをしない）", async () => {
        mockSend.mockResolvedValueOnce(profileItem({ displayName: "旅人" }));
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        await (shaped(getMyProfile, PROFILE_RULES) as any)({
            requestContext: { authorizer: { jwt: { claims: { sub: "u1" } } } },
        });
        expect(putsToUsers()).toHaveLength(0);
    });

    it("作成が競合しても 200（既にある＝正常）", async () => {
        mockSend
            .mockResolvedValueOnce({})
            .mockImplementationOnce(() => Promise.reject(condFail()));
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const res = await (shaped(getMyProfile, PROFILE_RULES) as any)({
            requestContext: { authorizer: { jwt: { claims: { sub: "u1" } } } },
        });
        expect(res.statusCode).toBe(200);
    });
});

describe("行が無い人の保存は createdAt を書く（2026-10-18・はじめての硬貨の判定②を新しい人に通さない）", () => {
    it("Get で行が無い → Put する行に createdAt（今の時刻）", async () => {
        mockSend.mockResolvedValueOnce({}).mockResolvedValueOnce({});
        const before = Date.now();
        const res = await invoke({ displayName: "はじめまして" });
        expect(res.statusCode).toBe(200);
        const item = profilePuts().at(-1)!.Item as Record<string, { S?: string }>;
        expect(item.displayName.S).toBe("はじめまして");
        const t = Date.parse(item.createdAt?.S ?? "");
        expect(t).toBeGreaterThanOrEqual(before - 1000);
        expect(t).toBeLessThanOrEqual(Date.now() + 1000);
    });

    it("既にある行の createdAt は変えない・無い古い行に足さない", async () => {
        mockSend.mockResolvedValueOnce(profileItem({ createdAt: "2026-08-20T00:00:00.000Z", rev: 1 })).mockResolvedValueOnce({});
        await invoke({ displayName: "a" });
        expect((profilePuts().at(-1)!.Item as Record<string, { S?: string }>).createdAt?.S).toBe("2026-08-20T00:00:00.000Z");
        commands.length = 0;
        mockSend.mockReset().mockResolvedValueOnce(profileItem({ rev: 1 })).mockResolvedValueOnce({});
        await invoke({ displayName: "b" });
        expect((profilePuts().at(-1)!.Item as Record<string, unknown>).createdAt).toBeUndefined();
    });
});

/**
 * 🔴 **退会の墓石を、同時のプロフィールの保存で上書きしない**（2026-12-04・札 journey.photo-ios#831）。
 * 墓石（`account.ts`）は rev を持たない Put で置かれる。保存の条件が rev だけだと、rev の無い行を読んだ保存は
 * `attribute_not_exists(rev)` で、rev=1 の行を読んだ保存は部分更新が墓石の rev を 1 にしたとき、墓石の上を通って
 * **生きたプロフィールで墓石を上書きし、退会を取り消していた**
 */
describe("保存の途中で退会しても、墓石を上書きしない", () => {
    const tomb = { userId: "u1", deletedAt: "2026-12-04T00:00:00.000Z" };

    it("置き直しの条件は、rev の有無どちらでも墓石の上を通らない", async () => {
        for (const rev of [undefined, 1, 7]) {
            commands.length = 0;
            mockSend.mockReset()
                .mockResolvedValueOnce(profileItem(rev === undefined ? {} : { rev }))
                .mockResolvedValueOnce({});
            expect((await invoke({ displayName: "旅人2" })).statusCode).toBe(200);
            const put = profilePuts().at(-1)!;
            const values = { ":rev": rev ?? 0 };
            // 読んだときの生きた行なら通る・墓石（同じ rev を持たせても）なら通らない
            expect(evalCondition(put.ConditionExpression as string, { userId: "u1", rev }, {}, values), `${rev}`).toBe(true);
            expect(evalCondition(put.ConditionExpression as string, tomb, {}, values), `${rev}`).toBe(false);
            expect(evalCondition(put.ConditionExpression as string, { ...tomb, rev: rev ?? 0 }, {}, values), `${rev}`).toBe(false);
        }
    });

    it("競合のあとの読み直しで墓石を見たら、410 で止めて置き直さない（読み直しは強い読み）", async () => {
        mockSend
            .mockResolvedValueOnce(profileItem({ rev: 1 }))
            .mockImplementationOnce(() => Promise.reject(condFail()))
            .mockResolvedValueOnce({ Item: marshall(tomb) });
        const res = await invoke({ displayName: "旅人2" });
        expect(res.statusCode).toBe(410);
        expect(profilePuts()).toHaveLength(1);
        const gets = commands.filter((c) => c.type === "Get");
        expect(gets).toHaveLength(2);
        expect(gets[0].input.ConsistentRead).toBeUndefined();
        expect(gets[1].input.ConsistentRead, "読み直しが結果整合だと古い rev を読んで外れ続ける").toBe(true);
    });
});
