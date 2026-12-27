import { describe, it, expect } from "vitest";
import {
    UNITS, readNameSide, nameSideChanges, readBadgeProgress, progressText, ownShelf, othersShelf,
    earlyMarkShown, hasEarlyMemberQualification, shelfSections,
    type NameSide,
} from "../badgeShelf";
import { BADGE_KEYS } from "../badges";
import { sanitizeProfile } from "../../utils/profileShape";

// 名前の横の設定とメダルの棚（2026-10-11 owner の決定。iOS と同じ）

const AT = "2026-10-01T00:00:00.000Z";

describe("readNameSide: 初期値は自分のプロフィールの生の値から", () => {
    it("🔴 印を外している人（proMarkStyle: none）は「外す」で開く（profileShape は iris に読み替える）", () => {
        const raw = { userId: "me", proMarkStyle: "none", pro: true };
        expect(readNameSide(raw)?.proMarkStyle).toBe("none");
        // 公開の形を整える関数を通すと iris になる——だから設定はこちらを通さない
        expect(sanitizeProfile<{ proMarkStyle: string }>(raw, "t")?.proMarkStyle).toBe("iris");
    });

    it("plate はそのまま、知らない値・無しは iris", () => {
        expect(readNameSide({ proMarkStyle: "plate" })?.proMarkStyle).toBe("plate");
        expect(readNameSide({ proMarkStyle: "gold" })?.proMarkStyle).toBe("iris");
        expect(readNameSide({})?.proMarkStyle).toBe("iris");
    });

    it("verifiedMarkOff は true のときだけ真（文字の \"true\" は読み替えない）", () => {
        expect(readNameSide({ verified: true, verifiedMarkOff: true })).toMatchObject({ verified: true, verifiedMarkOff: true });
        expect(readNameSide({ verified: true, verifiedMarkOff: "true" })?.verifiedMarkOff).toBe(false);
        expect(readNameSide({ verified: true })?.verifiedMarkOff).toBe(false);
    });

    it("飾るメダルは持っているものだけ（持っていない鍵は「選んでいない」）", () => {
        expect(readNameSide({ badges: { first: { tier: 1, at: AT } }, displayBadge: "first" })?.displayBadge).toBe("first");
        expect(readNameSide({ badges: { first: { tier: 1, at: AT } }, displayBadge: "wish" })?.displayBadge).toBeNull();
    });

    it("オブジェクトでない応答は null（取れなかった）", () => {
        expect(readNameSide(null)).toBeNull();
        expect(readNameSide([])).toBeNull();
    });
});

describe("nameSideChanges: 送るのは変わった項目だけ", () => {
    const base: NameSide = { displayBadge: "first", proMarkStyle: "iris", verifiedMarkOff: false, earlyMarkOn: null };

    it("何も変えていなければ空（送らない）", () => {
        expect(nameSideChanges(base, { ...base }, { verified: true })).toEqual({});
    });

    it("メダルを外すと displayBadge: null だけ", () => {
        expect(nameSideChanges(base, { ...base, displayBadge: null }, { verified: true })).toEqual({ displayBadge: null });
    });

    it("Pro の印を外すと proMarkStyle: \"none\" だけ", () => {
        expect(nameSideChanges(base, { ...base, proMarkStyle: "none" }, { verified: false })).toEqual({ proMarkStyle: "none" });
    });

    it("公式の印: 外す → true、付ける → false（真偽で送る）", () => {
        expect(nameSideChanges(base, { ...base, verifiedMarkOff: true }, { verified: true })).toEqual({ verifiedMarkOff: true });
        const off = { ...base, verifiedMarkOff: true };
        expect(nameSideChanges(off, { ...off, verifiedMarkOff: false }, { verified: true })).toEqual({ verifiedMarkOff: false });
    });

    it("公式でない人の verifiedMarkOff は送らない", () => {
        expect(nameSideChanges(base, { ...base, verifiedMarkOff: true }, { verified: false })).toEqual({});
    });
});

// 初期メンバーの印（2026-10-28 owner）。規則はサーバーの `showsEarlyMark` と同じ
// （`api-user/src/__tests__/profileBadges.test.ts` の「初期メンバーの印」と同じ場合を並べる）
describe("初期メンバーの印: 設定の下見", () => {
    const EARLY = { earlyUser: { tier: 1, at: AT } };
    const none: NameSide = { displayBadge: null, proMarkStyle: "iris", verifiedMarkOff: false, earlyMarkOn: null };
    const who = (over: Partial<{ pro: boolean; verified: boolean; badges: Record<string, { tier: number; at: string }> }> = {}) =>
        ({ pro: false, verified: false, badges: EARLY, ...over }) as Parameters<typeof earlyMarkShown>[0];

    it("readNameSide: earlyMarkOn は真偽だけ読み、無い・文字は null（既定）", () => {
        expect(readNameSide({ earlyMarkOn: false })?.earlyMarkOn).toBe(false);
        expect(readNameSide({ earlyMarkOn: true })?.earlyMarkOn).toBe(true);
        expect(readNameSide({ earlyMarkOn: "false" })?.earlyMarkOn).toBeNull();
        expect(readNameSide({})?.earlyMarkOn).toBeNull();
    });

    it("資格は初期ユーザー章", () => {
        expect(hasEarlyMemberQualification(EARLY)).toBe(true);
        expect(hasEarlyMemberQualification({ first: { tier: 1, at: AT } })).toBe(false);
        expect(hasEarlyMemberQualification(undefined)).toBe(false);
        expect(earlyMarkShown(who({ badges: {} }), { ...none, earlyMarkOn: true })).toBe(false);
    });

    it("既定: 名前の横に何も出ていなければ付く。公式・Pro・メダルのどれかが出ていれば付かない", () => {
        expect(earlyMarkShown(who(), none)).toBe(true);
        expect(earlyMarkShown(who({ verified: true }), none)).toBe(false);
        expect(earlyMarkShown(who({ pro: true }), none)).toBe(false);
        expect(earlyMarkShown(who(), { ...none, displayBadge: "earlyUser" })).toBe(false);
    });

    it("既定: 外した印・持っていないメダルは「出ていない」", () => {
        expect(earlyMarkShown(who({ verified: true }), { ...none, verifiedMarkOff: true })).toBe(true);
        expect(earlyMarkShown(who({ pro: true }), { ...none, proMarkStyle: "none" })).toBe(true);
        expect(earlyMarkShown(who(), { ...none, displayBadge: "first" })).toBe(true);
    });

    it("本人の設定が既定に勝つ", () => {
        expect(earlyMarkShown(who({ pro: true }), { ...none, earlyMarkOn: true })).toBe(true);
        expect(earlyMarkShown(who(), { ...none, earlyMarkOn: false })).toBe(false);
    });

    it("nameSideChanges: 資格のある人の変わった earlyMarkOn だけ送る", () => {
        expect(nameSideChanges(none, { ...none, earlyMarkOn: false }, { verified: false, early: true })).toEqual({ earlyMarkOn: false });
        expect(nameSideChanges(none, { ...none, earlyMarkOn: false }, { verified: false, early: false })).toEqual({});
        expect(nameSideChanges(none, { ...none }, { verified: false, early: true })).toEqual({});
    });
});

describe("棚の進み具合", () => {
    const progress = readBadgeProgress({
        first: { count: 3, tier: 1, next: null },
        prefectures: { count: 13, tier: 1, next: 20 },
        morning: { count: 25, tier: 1, next: 50 },
        night: { count: 5, tier: 0, next: 10 },
        books: { count: 7, tier: 1, next: 10 },
        countries: { count: "x", tier: 0, next: 3 },   // 形のおかしい行は落とす
        earlyUser: { count: 1, tier: 1, next: null },
    });

    it("形のおかしい行は落とす", () => {
        expect(progress.countries).toBeUndefined();
    });

    it("持っていて上がある → 「あと◯で銀」、上がない → 「達成」、まだ → 「あと◯枚」", () => {
        expect(progressText("prefectures", progress.prefectures, true, "ja")).toBe("あと7か所で銀");
        expect(progressText("morning", progress.morning, true, "ja")).toBe("あと25枚で銀");
        expect(progressText("books", progress.books, true, "ja")).toBe("あと3冊で銀");
        expect(progressText("first", progress.first, true, "ja")).toBe("達成");
        expect(progressText("night", progress.night, false, "ja")).toBe("あと5枚で銅");
        expect(progressText("morning", progress.morning, true, "en")).toBe("25 more photos for Silver");
        // 進み具合が無い（応答に載っていない）ときは「達成」と言い切らない
        expect(progressText("countries", undefined, true, "ja")).toBe("");
    });

    it("自分の棚: 持っているもの、まだの数えるメダルの順（それぞれの中は表の順）。Pro のメダル・初期ユーザーはまだなら並べない", () => {
        const badges = {
            first: { tier: 1, at: AT }, prefectures: { tier: 1, at: AT }, morning: { tier: 1, at: AT },
            books: { tier: 1, at: AT }, earlyUser: { tier: 1, at: AT },
        };
        const items = ownShelf(badges, progress, "ja");
        expect(items.filter((i) => i.owned).map((i) => i.key)).toEqual(["first", "books", "morning", "prefectures", "earlyUser"]);
        expect(items.filter((i) => !i.owned).map((i) => i.key)).toEqual([
            "photos", "spots", "wish", "evening", "night", "seasons", "months", "place",
            "countries", "ends", "mountain", "coast", "water", "island", "castle", "shrine"]);
        // 灰色の物を間に挟まない。まだの物の名前に段を付けると、持っているように読める
        expect(items.slice(0, 5).every((i) => i.owned)).toBe(true);
        expect(items.find((i) => i.key === "mountain")?.label).toBe("山");
        expect(items.find((i) => i.key === "prefectures")?.label).toBe("都道府県（銅）");
        expect(items.find((i) => i.key === "prefectures")?.sub).toBe("あと7か所で銀");
        expect(items.find((i) => i.key === "night")?.sub).toBe("あと5枚で銅");
        // 1段だけの章は中身の説明
        expect(items.find((i) => i.key === "earlyUser")?.sub).toBe("公開まもない頃に登録した");
        expect(items.some((i) => ["supporter", "supporterYear"].includes(i.key))).toBe(false);
    });

    it("人の棚: 持っているものだけ（まだのものは並べない）", () => {
        const items = othersShelf({ morning: { tier: 2, at: AT }, proAutumn2026: { tier: 1, at: AT, year: 2026 } }, "ja");
        expect(items.map((i) => [i.key, i.owned])).toEqual([["morning", true], ["proAutumn2026", true]]);
        expect(items[0].sub).toBe("日の出の前後に50枚");
        expect(othersShelf(undefined, "ja")).toEqual([]);
    });
});

describe("「あと◯」の単位", () => {
    const p = (count: number, next: number, tier = 1) => ({ count, tier, next });

    it("持っているものは次の段の名前を言う。場所の数は「か所」", () => {
        expect(progressText("photos", p(228, 500, 3), true, "ja")).toBe("あと272枚で虹");
        expect(progressText("spots", p(24, 30), true, "ja")).toBe("あと6か所で銀");
        expect(progressText("prefectures", p(12, 20), true, "ja")).toBe("あと8か所で銀");
        expect(progressText("countries", p(1, 3, 0), false, "ja")).toBe("あと2か所で銅");
        expect(progressText("wish", p(2, 3, 0), false, "ja")).toBe("あと1か所で銅");
        expect(progressText("months", p(5, 6), true, "ja")).toBe("あと1か月で銀");
        expect(progressText("ends", p(1, 2), true, "ja")).toBe("あと1か所で銀");
        expect(progressText("night", p(34, 50), true, "ja")).toBe("あと16枚で銀");
    });

    it("四季は季節の数で言う（サーバーの countSeasons）", () => {
        expect(progressText("seasons", p(1, 2, 0), false, "ja")).toBe("あと1つの季節で銅");
        expect(progressText("seasons", p(7, 12, 3), true, "ja")).toBe("あと5つの季節で虹");
    });

    it("続けた年は金属の段でないので「で次」のまま", () => {
        expect(progressText("supporterYear", p(13, 24), true, "ja")).toBe("あと11か月で次");
        expect(progressText("supporterYear", p(13, 24), true, "en")).toBe("11 more months to next");
    });

    it("英語: 1 のときは単数", () => {
        expect(progressText("night", p(9, 10, 0), false, "en")).toBe("1 more photo for Bronze");
        expect(progressText("books", p(7, 10), true, "en")).toBe("3 more books for Silver");
        expect(progressText("castle", p(19, 20, 2), true, "en")).toBe("1 more place for Gold");
    });

    it("英語: 都道府県は prefecture、国と地域と行けた場所は数だけ（アプリと同じ）", () => {
        expect(progressText("prefectures", p(13, 30), true, "en")).toBe("17 more prefectures for Silver");
        expect(progressText("countries", p(1, 3, 0), false, "en")).toBe("2 more for Bronze");
        expect(progressText("wish", p(2, 3, 0), false, "en")).toBe("1 more for Bronze");
    });

    it("場所を数えるメダルは、日本語では全部「か所」", () => {
        expect(BADGE_KEYS.filter((k) => UNITS[k].ja === "か所")).toEqual([
            "spots", "wish", "place", "prefectures", "countries", "ends", "mountain", "coast", "water", "island", "castle", "shrine"]);
    });

    it("全部の鍵に単位の欄がある", () => {
        expect(Object.keys(UNITS).sort()).toEqual([...BADGE_KEYS].sort());
    });
});

describe("棚の3つの棚板", () => {
    it("自分の棚: 投稿と旅、光と季節、行った場所。全部の鍵がどこか1つに入る", () => {
        const badges = { earlyUser: { tier: 1, at: AT }, supporter: { tier: 1, at: AT }, supporterYear: { tier: 1, at: AT }, proAutumn2026: { tier: 1, at: AT, year: 2026 } };
        const s = shelfSections(ownShelf(badges, {}, "ja"), "ja");
        expect(s.map((x) => [x.title, x.items.length])).toEqual([["投稿と旅", 8], ["光と季節", 7], ["行った場所", 9]]);
        expect(s[0].items.map((i) => i.key)).toEqual(["earlyUser", "supporter", "supporterYear", "first", "photos", "spots", "books", "wish"]);
        expect(s[1].items[0].key).toBe("proAutumn2026");
        expect(s.flatMap((x) => x.items).length).toBe(BADGE_KEYS.length + 1);
    });

    it("人の棚: 持っているものの無い棚板は出さない", () => {
        expect(shelfSections(othersShelf({ castle: { tier: 4, at: AT } }, "en"), "en").map((x) => x.title)).toEqual(["Places"]);
        expect(shelfSections([], "ja")).toEqual([]);
    });
});
