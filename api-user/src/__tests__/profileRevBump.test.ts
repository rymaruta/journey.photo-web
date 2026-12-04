import { describe, it, expect, vi, beforeEach } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { fakeUsersTable } from "./appleTestKit";

/**
 * **プロフィールの行の部分更新は、版番号（rev）を上げる**（2026-12-04・札 journey.photo-ios#828・`profileRev.ts`）。
 *
 * 行をまるごと置き直す側（プロフィールの保存・メダル・Pro）は「読んだ rev のままなら置き直す」。
 * 部分更新が rev に触れないと、その間に書いた欄（外のアカウントの番号など）が古い姿で上書きされて消える。
 */
const db = vi.hoisted(() => ({ send: vi.fn() }));
const readUserList = vi.hoisted(() => vi.fn());
const pushNotification = vi.hoisted(() => vi.fn());
vi.mock("../dynamodb", () => ({ ddb: db, PHOTOS_TABLE: "photos-test", USER_INDEX: "userId-createdAt-index" }));
vi.mock("../userList", () => ({ readUserList }));
vi.mock("../notify", () => ({ pushNotification }));
vi.mock("../ddb-photos", () => ({ listMyPhotos: vi.fn(async () => []) }));

import { markProfile, unlinkAfterDelete } from "../federatedAccount";
import { refreshBadges } from "../badgeStore";
import { BUMP_REV } from "../profileRev";

const NOW = new Date("2026-12-04T00:00:00.000Z");
let users = fakeUsersTable();

beforeEach(() => {
    users = fakeUsersTable();
    db.send.mockReset().mockImplementation(users.send);
    readUserList.mockReset().mockResolvedValue([]);
    pushNotification.mockReset().mockResolvedValue(undefined);
});

describe("部分更新は rev を上げる", () => {
    it("外のアカウントの番号を書く（markProfile）", async () => {
        users.table.set("u1", { userId: "u1", displayName: "旅人", rev: 4 });
        await markProfile("apple", "u1", "001.apple", undefined);
        expect(users.table.get("u1")).toMatchObject({ appleSub: "001.apple", rev: 5 });
    });

    it("rev が無い古い行は 0 から数える（置き直す側の「無い＝0」と同じ読み）", async () => {
        users.table.set("u1", { userId: "u1" });
        await markProfile("google", "u1", "g1", "名前");
        expect(users.table.get("u1")).toMatchObject({ googleSub: "g1", displayName: "名前", rev: 1 });
    });

    it("条件で断られたときは rev も動かさない（書いていない）", async () => {
        users.table.set("u1", { userId: "u1", appleSub: "別の番号", rev: 2 });
        await markProfile("apple", "u1", "001.apple", undefined);
        expect(users.table.get("u1")).toMatchObject({ appleSub: "別の番号", rev: 2 });
    });

    it("同じ番号で、名前も入っているなら書かない（サインインのたびに版を上げない）", async () => {
        users.table.set("u1", { userId: "u1", appleSub: "001.apple", displayName: "旅人", rev: 4 });
        await markProfile("apple", "u1", "001.apple", "旅人");
        await markProfile("apple", "u1", "001.apple", undefined);
        expect(users.table.get("u1")).toMatchObject({ appleSub: "001.apple", displayName: "旅人", rev: 4 });
    });

    it("同じ番号で名前がまだ無ければ、名前だけ入れて版を上げる", async () => {
        users.table.set("u1", { userId: "u1", appleSub: "001.apple", rev: 4 });
        await markProfile("apple", "u1", "001.apple", "旅人");
        expect(users.table.get("u1")).toMatchObject({ appleSub: "001.apple", displayName: "旅人", rev: 5 });
    });

    // 🔴 墓石は rev を持たない Put で置かれる。ここで上げると rev=1 になり、rev=1 の生きた行を読んでいた
    // 保存の条件（`rev = :rev`）を通してしまう（2026-12-04 確かめ役の指摘）
    it("墓石から番号を消すとき（unlinkAfterDelete）は版を上げない", async () => {
        users.table.set("u1", { userId: "u1", deletedAt: "2026-12-01T00:00:00.000Z", googleSub: "g1" });
        await unlinkAfterDelete("u1", { googleSub: "g1" }, 1);
        const row = users.table.get("u1")!;
        expect(row.googleSub).toBeUndefined();
        expect(row).not.toHaveProperty("rev");
    });
});

describe("同時の置き直しに消されない", () => {
    it("メダルの保存が読んだあとに番号を書いても、保存は読み直して番号を残す", async () => {
        users.table.set("u1", { userId: "u1", displayName: "旅人", rev: 4 });
        let raced = false;
        db.send.mockImplementation(async (c: { constructor: { name: string }; input: { Key?: { userId?: string } } }) => {
            const res = await users.send(c);
            // メダルの保存がプロフィールの行を読んだ直後に、Apple のサインインが番号を書く
            if (!raced && c.constructor.name === "GetCommand" && c.input.Key?.userId === "u1") {
                raced = true;
                await markProfile("apple", "u1", "001.apple", undefined);
            }
            return res;
        });
        const photos = [{ id: "p1", src: "https://x/a.jpg", userId: "u1", location: "東京" }];
        await refreshBadges("u1", () => NOW, Promise.resolve(photos as never));
        const row = users.table.get("u1")!;
        expect(raced).toBe(true);
        expect(row.appleSub, "メダルの保存が古い姿で置き直して、番号が消えた").toBe("001.apple");
        expect(row.badges).toMatchObject({ first: { tier: 1 } });
        expect(row.rev).toBe(6);
    });
});

/**
 * **新しく足した部分更新も見張る。** users 表への `UpdateCommand` のうち、鍵がプロフィールの行
 * （`{ userId: uid }`・`{ userId: sub }`・`{ userId }`）のものは、`BUMP_REV` を使っていること
 * （墓石だけを書くものは逆に使わないこと）。
 * 鍵が別の行（`federatedKey(...)`・`username#…`・`key` など）のものは対象外。
 * 知らない鍵の形が出たら、どちらかに分けるまで落とす
 */
describe("users 表への部分更新を全部見る", () => {
    const SRC = join(__dirname, "..");
    const PROFILE_KEYS = [/^\{\s*userId:\s*(uid|sub|userId)\s*\}$/, /^\{\s*userId\s*\}$/];
    const OTHER_KEYS = [/^\{\s*userId:\s*(key|federatedKey\(.*\)|`[a-z]+#.*`|passwordKey\(.*\)|usernameKey\(.*\)|appStoreLinkKey\(.*\))\s*\}$/];

    const updates = readdirSync(SRC).filter((f) => f.endsWith(".ts")).flatMap((file) => {
        const text = readFileSync(join(SRC, file), "utf8");
        const out: { where: string; key: string; body: string }[] = [];
        for (const m of text.matchAll(/new Update(?:Item)?Command\(\{/g)) {
            const body = text.slice(m.index!, m.index! + 2000).split(/\}\)\)/)[0];
            if (!/TableName:\s*USERS_TABLE/.test(body)) continue;
            const key = body.match(/Key:\s*(\{[^}]*\})/)?.[1] ?? "";
            out.push({ where: `${file}:${text.slice(0, m.index!).split("\n").length}`, key, body });
        }
        return out;
    });

    it("見つけられている（signinMethods・federatedAccount）", () => {
        expect(updates.some((u) => u.where.startsWith("signinMethods.ts"))).toBe(true);
        expect(updates.some((u) => u.where.startsWith("federatedAccount.ts"))).toBe(true);
    });

    it("プロフィールの行の部分更新はすべて BUMP_REV を使う", () => {
        expect(BUMP_REV).toBe("rev = if_not_exists(rev, :revZero) + :revOne");
        for (const u of updates) {
            const isProfile = PROFILE_KEYS.some((r) => r.test(u.key));
            const isOther = OTHER_KEYS.some((r) => r.test(u.key));
            expect(isProfile || isOther, `${u.where} の鍵 ${u.key} がプロフィールの行か分からない（どちらかの一覧に足す）`).toBe(true);
            // 墓石だけを書く更新（条件が `attribute_exists(deletedAt)`）は、逆に版を上げてはいけない
            if (isProfile && /attribute_exists\(deletedAt\)/.test(u.body)) {
                expect(u.body, `${u.where} が墓石の版を上げている`).not.toContain("BUMP_REV");
            } else if (isProfile) {
                expect(u.body, `${u.where} が rev を上げていない`).toContain("BUMP_REV}");
                expect(u.body, `${u.where} の値に BUMP_REV_VALUES が無い`).toContain("...BUMP_REV_VALUES");
            }
        }
    });
});
